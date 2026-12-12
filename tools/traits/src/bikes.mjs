// Guest bikes: every base bike model, no traits, built from BFMC_BIKES_DIR (the folder of base GLBs) by src/bikes.json.
//   node src/bikes.mjs [id ...]   -> build/bikes/{full,lod}/<id>.glb and build/bikes/rig.json
// Each bike is put in bike space (metres, +Y up, facing +Z like the foxes, rider's left +X, ground at y = 0, origin
// between the wheel contact points) at its real length times the common scale. The scene is rebuilt as
//   bike > body (static meshes), steer (pivot) > handlebar meshes, wheel_front / wheel_rear (pivot at the hub) > wheel mesh
// so the game can spin a wheel or turn the bars by rotating one pivot node (wheels spin about X).
//  full: textures WebP 1024, at most MAX_TRIS triangles; lod: a quarter of the triangles, textures 256. Both meshopt-compressed
//  (EXT_meshopt_compression: three.js needs GLTFLoader.setMeshoptDecoder).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Logger, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, meshopt, prune, simplify, textureCompress, transformMesh, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BUILD, TOOL, readJSON, writeJSON } from './config.mjs';
import { mul } from './mat4.mjs';

const CONF = readJSON(path.join(TOOL, 'src/bikes.json'));
const OUT = path.join(BUILD, 'bikes');
const MAX_TRIS = 80000, LOD_RATIO = 0.25, LOD_ERROR = 0.02, TEX = 1024, LOD_TEX = 256;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).setLogger(new Logger(Logger.Verbosity.WARN));
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

export function srcDir() {
  const d = process.env.BFMC_BIKES_DIR;
  const missing = d && Object.values(CONF.bikes).flatMap(b => [b.src, b.traited?.src].filter(Boolean)).filter(f => !fs.existsSync(path.join(d, f)));
  if (!d || missing.length) throw new Error(`Set BFMC_BIKES_DIR to the folder of base bike GLBs (${missing?.join(', ') || Object.values(CONF.bikes).map(b => b.src).join(', ')})`);
  return d;
}
const r3 = v => v.map(x => Math.round(x * 1000) / 1000);
const T = ([x, y, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const S = k => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
const ROT_Y = { '+z': 0, '-x': 90, '-z': 180, '+x': -90 }; // turns the model's front onto +Z
const rotY = deg => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const boxOf = nodes => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const n of nodes) { const b = getBounds(n); for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], b.min[i]); mx[i] = Math.max(mx[i], b.max[i]); } }
  return { min: mn, max: mx, center: mn.map((v, i) => (v + mx[i]) / 2), size: mx.map((v, i) => v - mn[i]) }; };
const trisOf = doc => doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);

// Read a source bike and rebuild it in bike space. Returns the document and its measured rig.
// A traited variant (b.traited) reads its own source, measures size and position from the base parts only, so it lines
// up exactly with the base bike, and keeps each trait mesh as trait_<category> under body (or under the bars' pivot).
async function normalise(id, b, dir) {
  const doc = await io.read(path.join(dir, b.src)); const root = doc.getRoot();
  await doc.transform(flatten());
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const nodes = root.listNodes().filter(n => n.getMesh());
  const byName = name => { const n = nodes.find(n => n.getName() === name); if (!n) throw new Error(`${id}: no mesh node "${name}" in ${b.src} (has ${nodes.map(n => n.getName())})`); return n; };
  const role = new Map(nodes.map(n => [n, 'body']));
  if (b.wheels) { role.set(byName(b.wheels.front), 'wheel_front'); role.set(byName(b.wheels.rear), 'wheel_rear'); }
  for (const s of b.steer) role.set(byName(s), 'steer');
  const traitOf = new Map((b.traits ?? []).filter(t => t.node).map(t => [byName(t.node), t]));
  for (const n of traitOf.keys()) role.set(n, 'trait');
  const base = nodes.filter(n => role.get(n) !== 'trait');
  // bake every node's world transform and the turn to +Z into its own copy of the mesh
  const R = rotY(ROT_Y[b.forward]);
  for (const n of nodes) {
    if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
    transformMesh(n.getMesh(), mul(R, n.getWorldMatrix()));
    n.setMatrix(T([0, 0, 0]));
  }
  // scale to length, then ground at y = 0 (lowest wheel point; the hull for the hover bike), centred between the wheels
  const all = boxOf(base); const k = b.length * CONF.scale / all.size[2];
  for (const n of nodes) transformMesh(n.getMesh(), S(k));
  const wheels = nodes.filter(n => role.get(n).startsWith('wheel'));
  const ground = boxOf(wheels.length ? wheels : nodes).min[1];
  const zc = wheels.length ? wheels.map(n => boxOf([n]).center[2]).reduce((a, v) => a + v) / wheels.length : boxOf(base).center[2];
  const shift = [-boxOf(base).center[0], -ground, -zc];
  for (const n of nodes) transformMesh(n.getMesh(), T(shift));
  // rebuild the scene: pivots for the wheels and the bars
  for (const n of [...scene.listChildren()]) scene.removeChild(n);
  const bike = doc.createNode('bike'); scene.addChild(bike);
  const body = doc.createNode('body'); bike.addChild(body);
  const rig = { wheels: {}, steer: null };
  let nb = 0;
  for (const n of nodes) if (role.get(n) === 'body') { n.setName(`body_${nb++}`); body.addChild(n); }
  const traitName = n => `trait_${traitOf.get(n).category.toLowerCase()}`;
  const pivot = (name, members, riders = []) => { // riders: trait meshes that move with this pivot, not measured
    const box = boxOf(members); const p = doc.createNode(name).setTranslation(box.center); bike.addChild(p);
    members.forEach((n, i) => { n.setName(`${name}_mesh${members.length > 1 ? '_' + i : ''}`); });
    for (const n of [...members, ...riders]) { transformMesh(n.getMesh(), T(box.center.map(v => -v))); p.addChild(n); }
    riders.forEach(n => n.setName(traitName(n)));
    return box;
  };
  for (const n of traitOf.keys()) if (traitOf.get(n).parent !== 'steer') { n.setName(traitName(n)); body.addChild(n); }
  for (const w of ['wheel_front', 'wheel_rear']) {
    const n = nodes.find(n => role.get(n) === w); if (!n) continue;
    const box = pivot(w, [n]);
    rig.wheels[w.slice(6)] = { node: w, center: r3(box.center), radius: +(Math.max(box.size[1], box.size[2]) / 2).toFixed(3), width: +box.size[0].toFixed(3), roundness: +(Math.min(box.size[1], box.size[2]) / Math.max(box.size[1], box.size[2])).toFixed(3) };
  }
  const steer = nodes.filter(n => role.get(n) === 'steer');
  if (steer.length) rig.steer = { node: 'steer', pivot: r3(pivot('steer', steer, [...traitOf.keys()].filter(n => traitOf.get(n).parent === 'steer')).center) };
  for (const n of root.listNodes()) if (!n.getMesh() && !n.listChildren().length && !['bike', 'body', 'steer'].includes(n.getName()) && !n.getName().startsWith('wheel')) n.dispose();
  const box = boxOf(root.listNodes().filter(n => n.getMesh()));
  if (traitOf.size) rig.traits = [...traitOf].map(([n, t]) => ({ category: t.category, value: t.value, node: traitName(n) }));
  Object.assign(rig, { length: +box.size[2].toFixed(3), width: +box.size[0].toFixed(3), height: +box.size[1].toFixed(3), bounds: { min: r3(box.min), max: r3(box.max) },
    wheelbase: rig.wheels.front ? +(rig.wheels.front.center[2] - rig.wheels.rear.center[2]).toFixed(3) : null,
    groundOffset: b.ride.hover ? b.ride.hover.height : 0, srcScale: +k.toFixed(5) });
  return { doc, rig };
}

async function squeeze(doc, { lod }) {
  const tris = trisOf(doc);
  const ratio = lod ? LOD_RATIO * Math.min(1, MAX_TRIS / tris) : Math.min(1, MAX_TRIS / tris);
  const steps = [prune({ keepLeaves: true }), dedup()];
  if (ratio < 1) steps.push(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: LOD_ERROR }));
  steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: lod ? 80 : 88, resize: [lod ? LOD_TEX : TEX, lod ? LOD_TEX : TEX] }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await doc.transform(...steps);
  return { tris, out: Math.round(trisOf(doc)) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = srcDir();
  const only = process.argv.slice(2);
  for (const d of ['full', 'lod']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  const rigFile = path.join(OUT, 'rig.json');
  const rigs = fs.existsSync(rigFile) ? readJSON(rigFile) : {};
  // every bike, plus <id>_traited for a bike with a traited variant (its own source, the base bike's wheels, bars and scale)
  const jobs = Object.entries(CONF.bikes).flatMap(([id, b]) => [[id, b], ...(b.traited ? [[`${id}_traited`, { ...b, ...b.traited }]] : [])]);
  for (const [id, b] of jobs) {
    if (only.length && !only.some(o => id === o || id.startsWith(o + '_'))) continue;
    const t = Date.now(); const sizes = {}; let rig, tris;
    for (const kind of ['full', 'lod']) { // one model in memory at a time: read and rebuild the source again for the lod
      const n = await normalise(id, b, dir); rig = n.rig;
      const q = await squeeze(n.doc, { lod: kind === 'lod' }); tris = { ...tris, src: Math.round(q.tris), [kind]: q.out };
      await io.write(path.join(OUT, kind, `${id}.glb`), n.doc); sizes[kind] = fs.statSync(path.join(OUT, kind, `${id}.glb`)).size;
    }
    rigs[id] = { ...rig, tris, bytes: sizes.full, lodBytes: sizes.lod };
    console.log(`${id}: ${rig.length} m long, wheelbase ${rig.wheelbase}, wheels r ${Object.values(rig.wheels).map(w => w.radius)}; ${tris.full} tris ${(sizes.full / 1e6).toFixed(2)} MB, lod ${tris.lod} tris ${(sizes.lod / 1e6).toFixed(2)} MB (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    writeJSON(rigFile, Object.fromEntries(jobs.map(([k]) => k).filter(k => rigs[k]).map(k => [k, rigs[k]])), true);
  }
}
