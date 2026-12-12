// Headless check of the published library.
//  1. every trait of all 6,000 foxes resolves to a manifest part with full and lod files
//  2. composes every one of the 6,000 foxes, full and lod, one at a time (queued, never in parallel):
//     fails on a missing part, a joint the skin's rig lacks, or a part whose bind pose is not the raw rest pose
//     (each part joint's skin-bone x inverse-bind must place the mesh exactly where the skin's own bind does).
// usage: node src/check.mjs [--local]   (--local reads build/out instead of the Blob URLs)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BUILD, CATS, DATA, boneKey, readJSON, slugOf } from './config.mjs';
import { mul, point } from './mat4.mjs';

const LOCAL = process.argv.includes('--local');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const tr = readJSON(path.join(DATA, 'traits.json'));
const man = readJSON(path.join(DATA, 'manifest.json'));
const errs = [];
const traitsOf = n => { const row = tr.foxes[n - 1]; const o = {}; tr.cats.forEach((c, i) => { if (row[i] >= 0) o[c] = tr.values[c][row[i]]; }); o.g = o.Gender[0]; return o; };
const slugsOf = n => { const t = traitsOf(n); return CATS.filter(c => t[c]).map(c => slugOf(t.g, c, t[c])); };

// 1. resolution
let resolved = 0; const used = new Set();
for (let n = 1; n <= tr.foxes.length; n++) {
  const miss = slugsOf(n).filter(s => { used.add(s); return !man.parts[s]?.full || !man.parts[s]?.lod; });
  if (miss.length) errs.push(`#${n}: no part for ${miss.join(', ')}`); else resolved++;
}
const unused = Object.keys(man.parts).filter(s => !used.has(s));
console.log(`resolve: ${resolved}/${tr.foxes.length} foxes resolve every trait; ${Object.keys(man.parts).length} parts, unused ${unused.length ? unused : 'none'}`);

// 2. composition of every fox
const cache = new Map();
async function load(slug, kind) {
  const k = `${slug}:${kind}`;
  if (!cache.has(k)) cache.set(k, (async () => {
    let buf;
    if (LOCAL) buf = fs.readFileSync(path.join(BUILD, 'out', kind, `${slug}.glb`));
    else { const r = await fetch(man.parts[slug][kind]); if (!r.ok) throw new Error(`${slug} ${kind}: HTTP ${r.status}`); buf = Buffer.from(await r.arrayBuffer()); }
    return io.readBinary(new Uint8Array(buf));
  })());
  return cache.get(k);
}
// glTF skinning: world = sum w * J * IBM * v. At the raw rest pose every joint of a mesh must give the same J * IBM
// (the mesh sits still, only its quantization transform remains); a different bind pose shows up as a spread.
const bindCache = new WeakMap();
function binds(doc) {
  if (bindCache.has(doc)) return bindCache.get(doc);
  const r = doc.getRoot().listNodes().filter(x => x.getMesh() && x.getSkin()).map(x => {
    const s = x.getSkin(); const ibm = s.getInverseBindMatrices().getArray();
    const pos = x.getMesh().listPrimitives().map(p => p.getAttribute('POSITION'));
    return { node: x, pos, joints: s.listJoints().map((j, i) => ({ key: boneKey(j.getName()), ibm: Array.from(ibm.slice(i * 16, i * 16 + 16)) })) };
  });
  bindCache.set(doc, r); return r;
}
const boneCache = new WeakMap();
function bonesOf(skin) {
  if (!boneCache.has(skin)) { const m = new Map(); skin.getRoot().listNodes().forEach(x => m.set(boneKey(x.getName()), x.getWorldMatrix())); boneCache.set(skin, m); }
  return boneCache.get(skin);
}
const bbox = (K, pos) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const a of pos) for (const c of [a.getMin([]), a.getMax([])]) { const q = point(K, c); for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], q[i]); mx[i] = Math.max(mx[i], q[i]); } }
  return { mn, mx }; };
let composed = 0; const total = tr.foxes.length; const t0 = Date.now();
for (let n = 1; n <= total; n++) for (const kind of ['full', 'lod']) {
  if (kind === 'full' && n % 500 === 0) console.log(`  ${n}/${total} foxes (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  const [skinSlug, ...partSlugs] = slugsOf(n);
  let skin; try { skin = await load(skinSlug, kind); } catch (e) { errs.push(`#${n} ${kind}: ${e.message}`); continue; }
  const bones = bonesOf(skin);
  let body = null; let ok = true;
  for (const slug of [skinSlug, ...partSlugs]) {
    let doc; try { doc = await load(slug, kind); } catch (e) { errs.push(`#${n} ${kind}: ${e.message}`); ok = false; continue; }
    const bs = binds(doc); if (!bs.length) { errs.push(`#${n} ${kind} ${slug}: no skinned mesh`); ok = false; }
    for (const b of bs) {
      const lost = b.joints.find(j => !bones.has(j.key));
      if (lost) { errs.push(`#${n} ${kind} ${slug}: bone mismatch, rig has no ${lost.key}`); ok = false; continue; }
      const Ks = b.joints.map(j => mul(bones.get(j.key), j.ibm)); const K = Ks[0];
      const size = Math.max(...[0, 1, 2].map(c => Math.hypot(K[c * 4], K[c * 4 + 1], K[c * 4 + 2]))) * Math.max(...b.pos.map(a => Math.max(...a.getMax([]).map(Math.abs), ...a.getMin([]).map(Math.abs))));
      const spread = Math.max(...Ks.map(k => Math.max(...b.pos.flatMap(a => [a.getMin([]), a.getMax([])]).map(c => Math.hypot(...point(k, c).map((v, i) => v - point(K, c)[i]))))));
      if (spread > 0.002 * Math.max(size, 1e-9) + 1e-6) { errs.push(`#${n} ${kind} ${slug} (${b.node.getName()}): bind pose differs from the raw rest pose (spread ${(spread / size * 100).toFixed(1)}% of its size)`); ok = false; continue; }
      const bb = bbox(K, b.pos);
      const vol = bb.mx.reduce((a, v, i) => a * (v - bb.mn[i]), 1);
      if (slug === skinSlug) { if (!body || vol > body.vol) body = { ...bb, vol }; continue; }
      const c = bb.mn.map((v, i) => (v + bb.mx[i]) / 2), pad = Math.max(...body.mx.map((v, i) => v - body.mn[i])) * 0.25;
      if (c.some((v, i) => v < body.mn[i] - pad || v > body.mx[i] + pad)) { errs.push(`#${n} ${kind} ${slug}: sits off the body`); ok = false; }
    }
  }
  if (ok) composed++;
}
console.log(`compose: ${composed}/${total * 2} foxes (all ${total}, full + lod) compose cleanly from ${LOCAL ? 'build/out' : 'Vercel Blob'}`);
if (errs.length) { console.error(`FAIL ${errs.length}\n` + errs.slice(0, 40).join('\n')); process.exit(1); }
console.log('OK');
