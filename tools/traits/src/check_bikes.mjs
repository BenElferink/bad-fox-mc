// Headless check of the guest bikes in data/traits/manifest.json.
//  1. every bike in src/bikes.json is in the manifest as a guest bike (never for sale), with a rig, anchors and a ride profile
//  2. its full and lod files load from Vercel Blob and have the rig's nodes: bike, body, a pivot per wheel (and the bars)
//  3. scale next to a 1.75 m fox: length, seat height and wheel size in range; the wheels stand on the ground with their
//     hubs at their radius (the hover bike's hull floats at its hover height); the measured bounds match the rig
//  4. a fox mounts it: the male and female rest rigs (from the trait library, at 1.75 m) seated at the anchors reach the
//     grips and pegs (preview/ride.js planMount, the same maths the contact sheet poses the fox with)
// usage: node src/check_bikes.mjs [--local]   (--local reads build/bikes and build/bikes/rig.json instead of the Blob URLs)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BUILD, DATA, TOOL, boneKey, readJSON } from './config.mjs';
import { mul, point } from './mat4.mjs';
import { anchorPoints, planMount } from '../preview/ride.js';
import { bikeEntries, traitedRide } from '../preview/bikes.js';

const LOCAL = process.argv.includes('--local');
const FOX_H = 1.75;
const RANGE = { length: [1.0, 2.3], seat: [0.3, 0.75], radius: [0.12, 0.35], tol: 0.015 };
const RIDE = { topSpeedKmh: [20, 400], accel: [0.5, 15], handling: [1, 10], weightKg: [10, 500], offroadGrip: [0, 1] };
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const conf = readJSON(path.join(TOOL, 'src/bikes.json')).bikes;
const man = readJSON(path.join(DATA, 'manifest.json'));
const errs = []; const fail = (id, m) => errs.push(`${id}: ${m}`);
const within = (v, [a, b]) => v >= a && v <= b;

let bikes = man.bikes;
if (LOCAL) bikes = bikeEntries({ bikes: conf }, readJSON(path.join(BUILD, 'bikes/rig.json')), (fid, kind) => path.join(BUILD, 'bikes', kind, `${fid}.glb`));
const load = async u => io.readBinary(new Uint8Array(LOCAL ? fs.readFileSync(u) : await (async () => { const r = await fetch(u); if (!r.ok) throw new Error(`HTTP ${r.status} ${u}`); return r.arrayBuffer(); })()));

// rest-pose metrics of a 1.75 m fox, relative to its pelvis (as preview/ride.js foxMetrics measures a composed fox)
async function foxMetrics(slug) {
  const r = await fetch(man.parts[slug].full); if (!r.ok) throw new Error(`${slug}: HTTP ${r.status}`);
  const doc = await io.readBinary(new Uint8Array(await r.arrayBuffer()));
  const nodes = doc.getRoot().listNodes(); const byKey = new Map(nodes.map(n => [boneKey(n.getName()), n]));
  let lo = Infinity, hi = -Infinity;
  for (const n of nodes.filter(n => n.getMesh() && n.getSkin())) {
    const s = n.getSkin(); const K = mul(s.listJoints()[0].getWorldMatrix(), Array.from(s.getInverseBindMatrices().getArray().slice(0, 16)));
    for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'), v = []; for (let i = 0; i < a.getCount(); i++) { const y = point(K, a.getElement(i, v))[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); } }
  }
  const k = FOX_H / (hi - lo); const w = n => { const m = n.getWorldMatrix(); return [m[12] * k, m[13] * k, m[14] * k]; };
  const at = key => w(byKey.get(key)), pel = at('Pelvis'), rel = p => p.map((v, i) => v - pel[i]), d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const thigh = byKey.get('L Calf').getParentNode(), upper = byKey.get('L Forearm').getParentNode(); // male rigs name the left thigh "Bone"
  return { slug, hip: rel(w(thigh)), shoulder: rel(w(upper)), spine: rel(at('Spine')), thigh: d(w(thigh), at('L Calf')), shin: d(at('L Calf'), at('L Foot')),
    upperArm: d(w(upper), at('L Forearm')), forearm: d(at('L Forearm'), at('L Hand')), pelvisY: (pel[1] - lo * k) };
}
const foxes = await Promise.all(['M_Skin_Fox', 'F_Skin_Fox'].map(foxMetrics));
console.log('foxes:', foxes.map(f => `${f.slug} hips ${f.pelvisY.toFixed(2)} m, legs ${((f.thigh + f.shin) * 100).toFixed(0)} cm, arms ${((f.upperArm + f.forearm) * 100).toFixed(0)} cm`).join('; '));

const rows = [];
for (const [id, c] of Object.entries(conf)) {
  const b = bikes[id]; if (!b) { fail(id, 'not in the manifest'); continue; }
  // 1. guest bike, data present
  if (b.guest !== true || 'price' in b || 'policyId' in b || 'asset' in b) fail(id, 'must be a guest bike (guest: true), with nothing that offers it for sale');
  const { rig, ride } = b;
  if (!rig?.anchors?.seat || !rig.anchors.grip || !rig.anchors.peg) { fail(id, 'no anchors'); continue; }
  for (const [k, r] of Object.entries(RIDE)) if (typeof ride?.[k] !== 'number' || !within(ride[k], r)) fail(id, `ride.${k} ${ride?.[k]} not in ${r}`);
  if (!ride?.class) fail(id, 'ride.class missing');
  if ((ride?.class === 'hover') !== !!ride?.hover) fail(id, 'hover data only and always for the hover class');
  // 2. files load, nodes are there (every variant: a traited one must line up with the base bike and hold its trait nodes)
  const variants = b.variants ? Object.entries(b.variants) : [['base', b]];
  if (c.traited && !b.variants?.traited) fail(id, 'no traited variant');
  if (b.variants) {
    const vt = b.variants.traited, want = traitedRide(c.ride, c.traited.traits);
    if (JSON.stringify(b.variants.base.ride) !== JSON.stringify(b.ride) || b.variants.base.full !== b.full) fail(id, 'variants.base differs from the bike');
    if (JSON.stringify(vt.ride) !== JSON.stringify(want)) fail(id, 'traited ride is not the base ride plus its traits');
    if (!(vt.ride.topSpeedKmh > b.ride.topSpeedKmh)) fail(id, 'the traited variant should be faster than the base');
    if (!vt.traits.length || vt.traits.some(t => !t.category || !t.value)) fail(id, 'traited variant lists no traits');
  }
  for (const [vname, vb] of variants) for (const kind of ['full', 'lod']) {
    const tag = `${vname} ${kind}`;
    let doc; try { doc = await load(vb[kind]); } catch (e) { fail(id, `${tag}: ${e.message}`); continue; }
    const node = name => doc.getRoot().listNodes().find(n => n.getName() === name);
    const want = ['bike', 'body', ...Object.values(rig.wheels).map(w => w.node), ...(rig.steer ? [rig.steer.node] : []), ...(vb.traits ?? []).map(t => t.node).filter(Boolean)];
    for (const n of want) if (!node(n)) fail(id, `${tag}: no node ${n}`);
    if (vname === 'base' && doc.getRoot().listNodes().some(n => n.getName().startsWith('trait_'))) fail(id, `${tag}: the base bike carries a trait`);
    for (const w of Object.values(rig.wheels)) { const n = node(w.node); if (!n) continue;
      if (!n.listChildren().some(ch => ch.getMesh())) fail(id, `${tag}: ${w.node} has no wheel mesh`);
      const t = n.getTranslation(); if (Math.hypot(...t.map((v, i) => v - w.center[i])) > RANGE.tol) fail(id, `${tag}: ${w.node} pivot ${t.map(v => v.toFixed(3))} is not the hub ${w.center}`);
      const wb = getBounds(n); if (Math.abs(wb.min[1]) > RANGE.tol) fail(id, `${tag}: ${w.node} does not touch the ground (lowest point ${wb.min[1].toFixed(3)} m)`);
      if (Math.abs(w.center[1] - w.radius) > RANGE.tol) fail(id, `${tag}: ${w.node} hub height ${w.center[1]} is not its radius ${w.radius}`); }
    // 3. scale and ground
    const bb = getBounds(doc.getRoot().listScenes()[0]);
    if (Math.abs(bb.min[1]) > (rig.wheels.front ? 0.03 : RANGE.tol)) fail(id, `${tag}: lowest point ${bb.min[1].toFixed(3)} m, expected the ground (0)`);
    if (vname === 'base' && bb.min.concat(bb.max).some((v, i) => Math.abs(v - rig.bounds[i < 3 ? 'min' : 'max'][i % 3]) > 0.02)) fail(id, `${tag}: bounds ${bb.min.map(v => v.toFixed(2))}..${bb.max.map(v => v.toFixed(2))} differ from the rig`);
  }
  if (!within(rig.length, RANGE.length)) fail(id, `length ${rig.length} m out of ${RANGE.length}`);
  const seatH = rig.anchors.seat[1] + rig.groundOffset;
  if (!within(rig.anchors.seat[1], RANGE.seat)) fail(id, `seat ${rig.anchors.seat[1]} m above the bike's base, out of ${RANGE.seat}`);
  for (const w of Object.values(rig.wheels)) if (!within(w.radius, RANGE.radius)) fail(id, `wheel radius ${w.radius} m out of ${RANGE.radius}`);
  if (c.ride.hover && !(rig.groundOffset > 0 && Object.keys(rig.wheels).length === 0)) fail(id, 'hover bike must float (groundOffset > 0) and have no wheels');
  if (!c.ride.hover && (rig.groundOffset !== 0 || Object.keys(rig.wheels).length !== 2)) fail(id, 'wheeled bike needs two wheels and groundOffset 0');
  const pts = anchorPoints(rig.anchors);
  for (const [k, p] of Object.entries(pts)) if (p.some((v, i) => v < rig.bounds.min[i] - 0.05 || v > rig.bounds.max[i] + 0.05)) fail(id, `anchor ${k} ${p} lies outside the bike`);
  // 4. mount
  const plans = foxes.map(f => ({ f, p: planMount(rig.anchors, f) }));
  for (const { f, p } of plans) for (const m of p.problems) fail(id, `${f.slug}: ${m}`);
  const p = plans[0].p;
  rows.push(`  ${id.padEnd(11)} ${variants.map(v => v[0]).join(' + ')}, ${rig.length.toFixed(2)} m long, seat ${seatH.toFixed(2)} m, wheels r ${Object.values(rig.wheels).map(w => w.radius).join('/') || '-'}, lean ${p.lean}°, legs ${Math.round(p.legs * 100)} %, arms ${Math.round(p.arms * 100)} %`);
}
for (const id of Object.keys(bikes)) if (!conf[id]) fail(id, 'in the manifest but not in src/bikes.json');
console.log(rows.join('\n'));
console.log(`bikes: ${Object.keys(conf).length - new Set(errs.map(e => e.split(':')[0])).size}/${Object.keys(conf).length} load from ${LOCAL ? 'build/bikes' : 'Vercel Blob'} (full + lod), stand at scale and mount a fox`);
if (errs.length) { console.error(`FAIL ${errs.length}\n` + errs.join('\n')); process.exit(1); }
console.log('OK');
