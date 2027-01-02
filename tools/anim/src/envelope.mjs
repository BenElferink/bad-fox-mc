// Measures how far the body and its clothes reach round each torso bone, per gender, into build/envelope.json, so
// check.mjs can tell when a held weapon pose puts a hand inside the fox or its coat, a rifle's muzzle at its own head,
// or a flag's cloth through its face.
//  - shapes: one Skin part (every skin shares the body; the head and snout come from it) and every Clothes part (LOD
//    meshes: the outline is all this needs). Any fox can wear any coat with any weapon, so the envelope is the union:
//    a pose must clear the widest coat.
//  - per bone (Pelvis, Spine, Spine1, Spine2, Neck, Head, both thighs): each vertex goes to the joint with the most
//    weight, in that joint's bind space (IBM x node matrix x position, as three.js skins it). Round the bone's axis (to
//    its child joint) the points are binned in 24 slices along it and 16 sectors round it, keeping the furthest radius.
//    A point is inside when, in its slice and sector, it is nearer the axis than the surface.
// Rig units throughout (the bone's local space); check.mjs turns its margins into them with the bone's world scale.
import path from 'node:path';
import { BUILD, DATA, GENDERS, TRAITS, readJSON, writeJSON, round } from './config.mjs';
import { readGLB, mul, apply } from './gltf.mjs';
import { canonical } from '../../../src/anim/rig.ts';

export const ENVELOPE_BONES = { Pelvis: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: 'HeadNub', 'L Thigh': 'L Calf', 'R Thigh': 'R Calf' };
const SLICES = 24, SECTORS = 16;
const RIGS = readJSON(path.join(DATA, 'rigs.json'));
const parts = readJSON(TRAITS).parts;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

/** Every skinned vertex of a part, in the bind space of its heaviest joint: { bone: [[x, y, z], ...] }. */
async function pointsOf(url, into) {
  const doc = await readGLB(url);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(), skin = node.getSkin();
    if (!mesh || !skin) continue;
    const joints = skin.listJoints().map((j) => canonical(j.getName()));
    const ibm = skin.getInverseBindMatrices();
    const toJoint = joints.map((name, k) => (name in ENVELOPE_BONES ? mul(Array.from(ibm.getElement(k, [])), node.getMatrix()) : null));
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
      if (!pos || !J || !W) continue;
      const j = [], w = [];
      for (let i = 0; i < pos.getCount(); i++) {
        J.getElement(i, j); W.getElement(i, w);
        let best = 0;
        for (let k = 1; k < 4; k++) if (w[k] > w[best]) best = k;
        const m = toJoint[j[best]];
        if (!m) continue;
        (into[joints[j[best]]] ??= []).push(apply(m, pos.getElement(i, [])));
      }
    }
  }
}

const out = {};
for (const g of GENDERS) {
  const byName = Object.fromEntries(RIGS[g].joints.map((j) => [j.name, j]));
  const pts = {};
  const skin = Object.keys(parts).filter((s) => s.startsWith(`${g}_Skin_`)).sort()[0];
  const clothes = Object.keys(parts).filter((s) => s.startsWith(`${g}_Clothes_`)).sort();
  await pointsOf(parts[skin].full, pts);
  for (const slug of clothes) await pointsOf(parts[slug].lod ?? parts[slug].full, pts);
  out[g] = {};
  for (const [bone, child] of Object.entries(ENVELOPE_BONES)) {
    const list = pts[bone];
    if (!list?.length) throw new Error(`${g} ${bone}: no vertices weighted to it`);
    const axis = unit(byName[child].t);
    const u = unit(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(axis, u);
    const hs = list.map((p) => dot(p, axis));
    const h0 = Math.min(...hs), dh = (Math.max(...hs) - h0) / SLICES || 1e-6;
    const r = Array.from({ length: SLICES }, () => new Array(SECTORS).fill(0));
    list.forEach((p, i) => {
      const s = Math.min(SLICES - 1, Math.floor((hs[i] - h0) / dh));
      const q = sub(p, axis.map((a) => a * hs[i]));
      const k = Math.floor(((Math.atan2(dot(q, v), dot(q, u)) / (2 * Math.PI)) + 1) * SECTORS) % SECTORS;
      r[s][k] = Math.max(r[s][k], Math.hypot(...q));
    });
    out[g][bone] = { axis: round(axis, 5), u: round(u, 5), v: round(v, 5), h0: +h0.toFixed(5), dh: +dh.toFixed(5), r: r.map((row) => round(row, 4)) };
  }
  console.log(`${g}: ${skin} and ${clothes.length} clothes, ${Object.entries(pts).filter(([b]) => b in ENVELOPE_BONES).map(([b, l]) => `${b} ${l.length}`).join(', ')} vertices`);
}
writeJSON(path.join(BUILD, 'envelope.json'), out, false);
