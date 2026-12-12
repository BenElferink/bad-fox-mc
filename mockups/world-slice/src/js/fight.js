// Turf War brawling: back weapons taken into the hands, weapon stats, and procedural walk, guard, swing and knockdown poses.
import * as THREE from 'three';
import * as F from './fox.js';
import { V3, clamp, lerp } from './lib.js';

// Back weapons are sidegrades: reach (m), swing time (s), damage per hit. Wings and bare hands brawl with fists.
export const WEAPONS = {
  'Bare hands': { reach: 0.95, time: 0.42, dmg: 13, fists: true },
  'Angel Wings': { reach: 1.0, time: 0.45, dmg: 14, fists: true, label: 'Fists (Angel Wings)' },
  'Devil Wings': { reach: 1.0, time: 0.45, dmg: 14, fists: true, label: 'Fists (Devil Wings)' },
  'Baseball Bat': { reach: 1.45, time: 0.62, dmg: 24 },
  'Nail Bat': { reach: 1.45, time: 0.68, dmg: 27 },
  'Hockey Stick': { reach: 1.75, time: 0.66, dmg: 20 },
  'Machete': { reach: 1.25, time: 0.5, dmg: 21, hilt: true },
  'Big Sword': { reach: 1.85, time: 0.86, dmg: 32, hilt: true },
  'Samurai Swords': { reach: 1.45, time: 0.5, dmg: 19, dual: true, hilt: true },
  'Lightsabers': { reach: 1.5, time: 0.52, dmg: 20, dual: true },
  'Trident': { reach: 2.0, time: 0.8, dmg: 26 },
  'Scythe': { reach: 2.0, time: 0.92, dmg: 30 },
  'Rifle': { reach: 1.35, time: 0.72, dmg: 22, label: 'Rifle (butt swing)' },
  'Blue Flag': { reach: 1.9, time: 0.72, dmg: 16 },
  'White Flag': { reach: 1.9, time: 0.72, dmg: 16 },
  'Gara': { reach: 1.35, time: 0.68, dmg: 24 },
};
export const weaponOf = fox => { const t = fox.userData.traits; const name = t.Back ? F.plain(t.Back) : 'Bare hands'; const w = WEAPONS[name] || WEAPONS['Baseball Bat']; return { name, label: w.label || name, ...w }; };
// 1..5 bars for the HUD
export const bars = w => ({ reach: clamp(Math.round((w.reach - 0.8) / 0.3) + 1, 1, 5), speed: clamp(Math.round((1.0 - w.time) / 0.12), 1, 5), damage: clamp(Math.round((w.dmg - 8) / 5.5), 1, 5) });

const m4 = new THREE.Matrix4(), m4b = new THREE.Matrix4(), nm = new THREE.Matrix3(), v1 = new V3(), v2 = new V3();
// principal axis by power iteration on the covariance
function axisOf(P, idx) {
  const c = new V3(); for (const i of idx) c.add(v1.fromArray(P, i * 3)); c.divideScalar(idx.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const i of idx) { v1.fromArray(P, i * 3).sub(c); const a = [v1.x, v1.y, v1.z]; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r * 3 + k] += a[r] * a[k]; }
  let x = new V3(0.3, 1, 0.2).normalize();
  for (let it = 0; it < 40; it++) { x = new V3(C[0] * x.x + C[1] * x.y + C[2] * x.z, C[3] * x.x + C[4] * x.y + C[5] * x.z, C[6] * x.x + C[7] * x.y + C[8] * x.z).normalize(); }
  return { c, x };
}
// The weapon mesh is rigid on Spine2. Rebuild it in its own space (grip at the origin, blade along +Y) so a hand can hold it.
function heldGeometry(m, spine, tris, hilt) {
  const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, idx = g.index;
  const bi = g.attributes.skinIndex.getX(0), bone = m.skeleton.bones[bi];
  bone.updateWorldMatrix(true, false); m.updateWorldMatrix(true, false);
  // K: mesh vertex -> Spine2 local space
  m4.copy(spine.matrixWorld).invert().multiply(m.matrixWorld).multiply(m.bindMatrixInverse).multiply(m4b.multiplyMatrices(bone.matrixWorld, m.skeleton.boneInverses[bi])).multiply(m.bindMatrix);
  const used = new Set(); for (const t of tris) for (let k = 0; k < 3; k++) used.add(idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const list = [...used], P = new Float32Array(pos.count * 3);
  for (const i of list) v1.fromBufferAttribute(pos, i).applyMatrix4(m4).toArray(P, i * 3);
  const { c, x } = axisOf(P, list);
  let t0 = Infinity, t1 = -Infinity; for (const i of list) { const t = v1.fromArray(P, i * 3).sub(c).dot(x); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
  const L = t1 - t0, thick = end => { let s = 0, n = 0; for (const i of list) { v1.fromArray(P, i * 3).sub(c); const t = v1.dot(x); if (end ? t > t1 - L * 0.15 : t < t0 + L * 0.15) { s += v1.addScaledVector(x, -t).length(); n++; } } return n ? s / n : 0; };
  // handles are the thin end, except blades: there the hilt and guard are the wide end
  const gripLow = (thick(0) <= thick(1)) !== !!hilt, dir = gripLow ? x.clone() : x.clone().negate();
  const grip = c.clone().addScaledVector(x, gripLow ? t0 + L * 0.1 : t1 - L * 0.1);
  const q = new THREE.Quaternion().setFromUnitVectors(dir, new V3(0, 1, 0));
  const T = new THREE.Matrix4().compose(grip.clone().applyQuaternion(q).negate(), q, new V3(1, 1, 1)).multiply(m4);
  nm.getNormalMatrix(T);
  const remap = new Map(), outP = [], outN = [], outUV = [], uv = g.attributes.uv;
  for (const i of list) { remap.set(i, remap.size); v1.fromBufferAttribute(pos, i).applyMatrix4(T); outP.push(v1.x, v1.y, v1.z); if (nor) { v2.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); outN.push(v2.x, v2.y, v2.z); } if (uv) outUV.push(uv.getX(i), uv.getY(i)); }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  if (nor) ng.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));
  if (uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(outUV, 2));
  const ix = []; for (const t of tris) for (let k = 0; k < 3; k++) ix.push(remap.get(idx ? idx.getX(t * 3 + k) : t * 3 + k));
  ng.setIndex(ix); if (!nor) ng.computeVertexNormals();
  return { geo: ng, len: L };
}
// Dual weapons are crossed in an X on the back: split the mesh into its connected pieces, then give each piece to the blade whose line it sits on.
function splitX(m, spine) {
  const g = m.geometry, pos = g.attributes.position, idx = g.index, nt = (idx ? idx.count : pos.count) / 3;
  const vi = (t, k) => idx ? idx.getX(t * 3 + k) : t * 3 + k;
  // union-find over vertices; vertices at the same position are one
  const par = new Int32Array(pos.count).map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  const seen = new Map(); for (let i = 0; i < pos.count; i++) { const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`; if (seen.has(key)) join(i, seen.get(key)); else seen.set(key, i); }
  for (let t = 0; t < nt; t++) { join(vi(t, 0), vi(t, 1)); join(vi(t, 1), vi(t, 2)); }
  const comps = new Map(); for (let t = 0; t < nt; t++) { const r = find(vi(t, 0)); if (!comps.has(r)) comps.set(r, { tris: [], verts: new Set() }); const c = comps.get(r); c.tris.push(t); for (let k = 0; k < 3; k++) c.verts.add(vi(t, k)); }
  const P = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) v1.fromBufferAttribute(pos, i).toArray(P, i * 3);
  const list = [...comps.values()].map(c => { const ix = [...c.verts], { c: ctr, x } = axisOf(P, ix); let lo = Infinity, hi = -Infinity; for (const i of ix) { const t = v1.fromArray(P, i * 3).sub(ctr).dot(x); lo = Math.min(lo, t); hi = Math.max(hi, t); } return { ...c, ctr, x, len: hi - lo }; }).sort((a, b) => b.len - a.len);
  const A = list[0], B = list.find(c => Math.abs(c.x.dot(A.x)) < 0.85 && c.len > A.len * 0.4);
  if (!B) { const all = [...Array(nt).keys()]; return [all.filter(t => t % 2 === 0), []]; }
  const dLine = (L, p) => v1.copy(p).sub(L.ctr).addScaledVector(L.x, -v1.copy(p).sub(L.ctr).dot(L.x)).length();
  const ta = [], tb = []; for (const c of list) (c === A || (c !== B && dLine(A, c.ctr) <= dLine(B, c.ctr)) ? ta : tb).push(...c.tris);
  return [ta, tb];
}
// Take the back weapon into the hands. Returns holders to show on foot (the back copy hides then).
export function arm(fox) {
  const w = weaponOf(fox), B = fox.userData.bones, back = [];
  fox.traverse(o => { if (o.isSkinnedMesh && o.userData.trait === 'Back') back.push(o); });
  const held = [];
  if (!w.fists && back.length) {
    F.pose(fox, F.POSES.stand); fox.updateMatrixWorld(true);
    const spine = B.Spine2, m = back[0], g = m.geometry, nt = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const parts = w.dual ? splitX(m, spine) : [[...Array(nt).keys()]];
    const sScale = spine.getWorldScale(new V3()).x;
    // aim each blade from the guard pose: up and a little forward, in fox space
    brawl(fox, { atk: -1 }); fox.updateMatrixWorld(true);
    const hq = new THREE.Quaternion(), fq = fox.getWorldQuaternion(new THREE.Quaternion());
    parts.forEach((tris, k) => {
      const hand = B[k ? 'L_Hand' : 'R_Hand']; if (!hand || !tris.length) return;
      const { geo } = heldGeometry(m, spine, tris, w.hilt);
      const mesh = new THREE.Mesh(geo, m.material); mesh.castShadow = true;
      const holder = new THREE.Group(); holder.add(mesh); hand.add(holder);
      holder.scale.setScalar(sScale / hand.getWorldScale(new V3()).x);
      const want = new V3(k ? 0.2 : -0.2, 1, 0.45).normalize().applyQuaternion(fq).applyQuaternion(hand.getWorldQuaternion(hq).invert());
      holder.quaternion.setFromUnitVectors(new V3(0, 1, 0), want);
      holder.position.set(0.6 * (hand.children.find(c => c.isBone)?.position.length() || 0), 0, 0);
      holder.visible = false; held.push(holder);
    });
  }
  return { w, back, held };
}
export function holdWeapon(a, on) { for (const h of a.held) h.visible = on; for (const b of a.back) b.visible = !on || !a.held.length; }

// ---------- poses ----------
const L = (b, c, d) => [['L_' + b, 'L_' + c, d], ['R_' + b, 'R_' + c, [-d[0], d[1], d[2]]]];
const mix = (a, b, t) => { const v = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; return v; };
const ease = t => t * t * (3 - 2 * t);
// arms: guard -> wind-up -> strike -> guard, for the weapon hand (R) or both
const GUARD = { up: [0.35, -0.75, 0.45], fore: [0.05, 0.35, 1] };
const WIND = { up: [0.55, 0.75, -0.25], fore: [0.15, 1, -0.55] };
const STRIKE = { up: [-0.2, -0.25, 1], fore: [-0.55, -0.55, 0.65] };
const FIST_WIND = { up: [0.4, -0.4, -0.5], fore: [0.1, 0.3, 0.6] };
const FIST_HIT = { up: [0.05, 0.1, 1], fore: [0, 0.1, 1] };
function armAt(p, fists) {
  const wind = fists ? FIST_WIND : WIND, hit = fists ? FIST_HIT : STRIKE;
  if (p < 0) return GUARD;
  if (p < 0.38) { const t = ease(p / 0.38); return { up: mix(GUARD.up, wind.up, t), fore: mix(GUARD.fore, wind.fore, t) }; }
  if (p < 0.58) { const t = ease((p - 0.38) / 0.2); return { up: mix(wind.up, hit.up, t), fore: mix(wind.fore, hit.fore, t) }; }
  const t = ease(clamp((p - 0.58) / 0.42, 0, 1)); return { up: mix(hit.up, GUARD.up, t), fore: mix(hit.fore, GUARD.fore, t) };
}
// one frame of the on-foot pose: walk cycle (ph, amt 0..1), swing progress (atk 0..1, or -1), dual-wield alternates hands
export function brawl(fox, { ph = 0, amt = 0, atk = -1, dual = false, fists = false, hit = 0, t = 0 }) {
  const s = Math.sin(ph) * 0.55 * amt, k = Math.max(0, Math.sin(ph + 1.4)) * 0.6 * amt, k2 = Math.max(0, Math.sin(ph + 1.4 + Math.PI)) * 0.6 * amt;
  const list = [
    ['L_Thigh', 'L_Calf', [0.1, -1, s]], ['L_Calf', 'L_Foot', [0.06, -1, s - k]],
    ['R_Thigh', 'R_Calf', [-0.1, -1, -s]], ['R_Calf', 'R_Foot', [-0.06, -1, -s - k2]],
    ['Spine1', 'Neck', [0, 1, 0.12 + 0.12 * amt - hit * 0.4]],
  ];
  const R = armAt(atk, fists);
  const Lh = dual ? armAt(atk < 0 ? -1 : (atk + 0.45) % 1 < 0.45 ? -1 : atk, fists) : atk >= 0 ? GUARD : { up: [0.3, -1, -s * 0.8 + 0.05], fore: [0.12, -1, -s * 0.6 + 0.35] };
  const Rr = atk >= 0 || amt < 0.2 ? R : { up: [0.3, -1, s * 0.8 + 0.1], fore: [0.1, -0.6, 0.9] };
  list.push(['R_UpperArm', 'R_Forearm', [-Rr.up[0], Rr.up[1], Rr.up[2]]], ['R_Forearm', 'R_Hand', [-Rr.fore[0], Rr.fore[1], Rr.fore[2]]]);
  list.push(['L_UpperArm', 'L_Forearm', Lh.up], ['L_Forearm', 'L_Hand', Lh.fore]);
  F.pose(fox, list);
  // tail keeps moving
  const B = fox.userData.bones;
  for (let i = 0; i <= 7; i++) { const b = B[i ? 'Tail' + i : 'Tail']; if (b) b.rotation.y += Math.sin(t * 3 - i * 0.6) * 0.06; }
}
export { L as limbPair };
