// Step 6: refit a minted mesh the raw FBX lacks (the female Iron Suit) onto the raw rig, at build time.
// The minted fox was exported from the same skeleton but in another bind pose and with every bone frame
// turned about its own X axis (the bone direction). We pose the minted joints onto the raw rest pose
// (raw joint world transform x frame correction), skin the vertices there, then bind them to the raw rig
// of a built part of the same gender, with the raw textures. The frame correction and the bind convention are
// picked by measuring how closely the refitted mesh hugs the minted fox's own raw body (median gap, cm).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { BUILD, DATA, TOOL, boneKey, readJSON, slugOf } from './config.mjs';
import { mul, invert, point, dir, unit, rigid, rotX } from './mat4.mjs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const spec = readJSON(path.join(BUILD, 'spec_tex.json'));
const minted = readJSON(path.join(TOOL, 'src/minted.json'));
const traits = readJSON(path.join(DATA, 'traits.json'));
const PARTS = path.join(BUILD, 'parts');
const traitOf = (n, c) => { const i = traits.cats.indexOf(c); const v = traits.foxes[n - 1][i]; return v < 0 ? null : traits.values[c][v]; };

function skinData(node) {
  const skin = node.getSkin(); const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices().getArray();
  return { joints, ibm: joints.map((_, i) => Array.from(ibm.slice(i * 16, i * 16 + 16))), world: joints.map(j => j.getWorldMatrix()) };
}
// rest-pose world positions of a skinned primitive: sum w * J * IBM * v (glTF skinning; the mesh node's own
// transform is ignored, as three.js's GLTFLoader also binds with an identity bind matrix)
function restWorld(node, prim) {
  const { ibm, world } = skinData(node);
  const K = world.map((J, i) => mul(J, ibm[i]));
  const pos = prim.getAttribute('POSITION'), J0 = prim.getAttribute('JOINTS_0'), W0 = prim.getAttribute('WEIGHTS_0');
  const out = []; const p = [], j = [], w = [];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, p); J0.getElement(i, j); W0.getElement(i, w);
    const acc = [0, 0, 0]; for (let k = 0; k < 4; k++) if (w[k]) { const q = point(K[j[k]], p); for (let d = 0; d < 3; d++) acc[d] += w[k] * q[d]; }
    out.push(acc);
  }
  return out;
}
function grid(points, cell) {
  const g = new Map(); const key = (x, y, z) => `${x},${y},${z}`;
  for (const p of points) { const k = key(...p.map(v => Math.floor(v / cell))); if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
  return q => { const c = q.map(v => Math.floor(v / cell)); let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const p of g.get(key(c[0] + dx, c[1] + dy, c[2] + dz)) ?? []) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    return best; };
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

async function webp(file) { return sharp(file).webp({ quality: 85 }).toBuffer(); }

for (const [slug, src] of Object.entries(minted.parts).filter(([, p]) => p.use === 'mesh')) {
  const e = spec[slug]; if (!e) throw new Error(`${slug} not in spec`);
  const g = e.g;
  // template: any built part of this gender with one skinned mesh node (gives the raw rig, its IBMs and node tree)
  const tplSlug = Object.keys(spec).find(s => spec[s].g === g && spec[s].c === 'Clothes' && !spec[s].source && !spec[s].borrow && spec[s].parts.length === 1 && fs.existsSync(path.join(PARTS, `${s}.glb`)));
  const bodySlug = slugOf(g, 'Skin', traitOf(src.fox, 'Skin'));
  const tpl = await io.read(path.join(PARTS, `${tplSlug}.glb`));
  const body = await io.read(path.join(PARTS, `${bodySlug}.glb`));
  const mdoc = await io.read(path.join(BUILD, 'minted', `${slug}.glb`));

  // raw rig: joint world matrices by bone key, plus the armature node for the minted root joint
  const tNode = tpl.getRoot().listNodes().find(n => n.getMesh() && n.getSkin());
  const A = skinData(tNode); const Aidx = new Map(A.joints.map((j, i) => [boneKey(j.getName()), i]));
  const armA = tpl.getRoot().listScenes()[0].listChildren().find(n => !n.getMesh());
  const Ktpl = mul(A.world[0], A.ibm[0]);
  for (let i = 1; i < A.joints.length; i++) { const k = mul(A.world[i], A.ibm[i]); if (k.some((v, x) => Math.abs(v - Ktpl[x]) > 1e-3)) throw new Error(`template ${tplSlug} rest pose is not its bind pose`); }

  // minted mesh
  const mNode = mdoc.getRoot().listNodes().find(n => n.getName() === src.node && n.getMesh() && n.getSkin());
  const B = skinData(mNode); const prims = mNode.getMesh().listPrimitives();
  if (prims.length !== 1) throw new Error(`${slug}: expected one primitive, got ${prims.length}`);
  const prim = prims[0];
  const bKeys = B.joints.map(j => boneKey(j.getName()));
  const unmatched = bKeys.filter(k => k && !Aidx.has(k)); if (unmatched.length) throw new Error(`${slug}: minted joints not on the raw rig: ${unmatched}`);
  // per vertex: top-4 influences over JOINTS_0/1 + WEIGHTS_0/1, minted root joint folded into Pelvis
  const n = prim.getAttribute('POSITION').getCount();
  const sets = prim.listSemantics().filter(s => /^JOINTS_\d$/.test(s)).map(s => [prim.getAttribute(s), prim.getAttribute(s.replace('JOINTS', 'WEIGHTS'))]);
  const infl = []; const t4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0]; let rootW = 0;
  for (let i = 0; i < n; i++) {
    const m = new Map();
    for (const [J, W] of sets) { J.getElement(i, t4); W.getElement(i, w4); for (let k = 0; k < 4; k++) if (w4[k] > 0) { if (!bKeys[t4[k]]) rootW += w4[k]; m.set(t4[k], (m.get(t4[k]) ?? 0) + w4[k]); } }
    const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4); const s = top.reduce((a, b) => a + b[1], 0);
    infl.push(top.map(([j, w]) => [j, w / s]));
  }
  const P = [], N = [], p = [0, 0, 0], nn = [0, 0, 0];
  const nAttr = prim.getAttribute('NORMAL');
  for (let i = 0; i < n; i++) { prim.getAttribute('POSITION').getElement(i, p); P.push([...p]); nAttr.getElement(i, nn); N.push([...nn]); }

  // body surface of the same fox, raw rig, for scoring
  const bodyPts = body.getRoot().listNodes().filter(x => x.getMesh() && x.getSkin()).flatMap(x => x.getMesh().listPrimitives().flatMap(pr => restWorld(x, pr)));
  const near = grid(bodyPts, 0.03);
  const Mb = mNode.getWorldMatrix(); const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const armW = armA.getWorldMatrix();
  let best = null;
  for (const deg of [0, 90, -90, 180]) for (const bind of ['node', 'spec']) {
    const C = rotX(deg);
    const S = B.joints.map((_, j) => { const Jw = bKeys[j] ? A.world[Aidx.get(bKeys[j])] : armW; return mul(mul(mul(rigid(Jw), C), B.ibm[j]), bind === 'node' ? Mb : I); });
    const V = P.map((v, i) => { const acc = [0, 0, 0]; for (const [j, w] of infl[i]) { const q = point(S[j], v); for (let d = 0; d < 3; d++) acc[d] += w * q[d]; } return acc; });
    const gap = median(V.filter((_, i) => i % 7 === 0).map(near).map(x => Math.min(x, 1)));
    const h = Math.max(...V.map(v => v[1])) - Math.min(...V.map(v => v[1]));
    console.log(`  ${slug} frame ${deg}° bind ${bind}: median gap ${(gap * 100).toFixed(2)} cm, height ${h.toFixed(3)} m`);
    if (!best || gap < best.gap) best = { gap, deg, bind, S, V };
  }
  if (best.gap > 0.03) throw new Error(`${slug}: refit does not sit on the body (median gap ${(best.gap * 100).toFixed(1)} cm)`);
  // normals with the same blend
  const Nw = N.map((v, i) => { const acc = [0, 0, 0]; for (const [j, w] of infl[i]) { const q = dir(best.S[j], v); for (let d = 0; d < 3; d++) acc[d] += w * q[d]; } return unit(acc); });

  // write: template doc, its mesh node now carries the refitted geometry bound to the raw rig
  const iK = invert(Ktpl);
  const out = tpl; const root = out.getRoot(); const buf = root.listBuffers()[0];
  for (const x of root.listNodes()) if (x.getMesh() && x !== tNode) { x.getMesh().dispose(); x.setMesh(null); x.setSkin(null); }
  tNode.getMesh().dispose(); tNode.setName(src.node);
  const acc = (type, arr) => out.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos.set(point(iK, best.V[i]), i * 3); nor.set(unit(dir(iK, Nw[i])), i * 3);
    infl[i].forEach(([j, w], k) => { joints[i * 4 + k] = Aidx.get(bKeys[j] || 'Pelvis'); weights[i * 4 + k] = w; });
  }
  const uv = prim.getAttribute('TEXCOORD_0');
  const np = out.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv.getArray())))
    .setAttribute('JOINTS_0', acc('VEC4', joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights))
    .setIndices(acc('SCALAR', new Uint32Array(prim.getIndices().getArray())));
  // material from the raw textures (texprep output), same channel layout as build_parts.py
  const o = e.parts[0].out ?? {};
  const mat = out.createMaterial(slug).setRoughnessFactor(1).setMetallicFactor(o.mr ? 1 : 0);
  const tex = async (f, name) => out.createTexture(name).setImage(await webp(f)).setMimeType('image/webp');
  if (o.base) mat.setBaseColorTexture(await tex(o.base, `${slug}_base`));
  if (o.mr) mat.setMetallicRoughnessTexture(await tex(o.mr, `${slug}_mr`));
  else mat.setRoughnessFactor(0.6);
  if (o.normal) mat.setNormalTexture(await tex(o.normal, `${slug}_normal`));
  if (o.emissive) mat.setEmissiveTexture(await tex(o.emissive, `${slug}_emissive`)).setEmissiveFactor([1, 1, 1]);
  np.setMaterial(mat);
  tNode.setMesh(out.createMesh(src.node).addPrimitive(np));
  for (const m of root.listMaterials()) if (m !== mat) m.dispose();
  await out.transform(prune({ keepLeaves: true }));
  await io.write(path.join(PARTS, `${slug}.glb`), out);
  console.log('refit', slug, `from minted #${src.fox}`, `frame ${best.deg}°`, `bind ${best.bind}`, `median gap ${(best.gap * 100).toFixed(2)} cm`, `root weight ${rootW.toFixed(1)}`, 'template', tplSlug);
}
