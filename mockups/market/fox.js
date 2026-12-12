// Copied from the seed prototype (fox.js); composeFox also takes a traits object.
// Compose a Bad Fox from its on-chain traits, using the trait library built from the raw FBX files.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const loader = new GLTFLoader();
export const CATS = ['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back'];
let TR = null, PARTS = {};
export const setTraits = t => (TR = t);
export const setParts = m => (PARTS = m);
export const traitCount = () => TR.foxes.length;

export function traitsOf(n) {
  const row = TR.foxes[n - 1]; const o = { id: n };
  TR.cats.forEach((c, i) => { if (row[i] >= 0) o[c] = TR.values[c][row[i]]; });
  o.g = o.Gender[0];
  return o;
}
export const slugOf = (g, c, v) => `${g}_${c}_${v.replace(/^\(\w\)\s*/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
export const plain = v => v.replace(/^\(\w\)\s*/, '');
// Raw FBX gaps: the female hockey stick reuses the male mesh on the female bones.
const ALIAS = { F_Back_Hockey_Stick: 'M_Back_Hockey_Stick' };
const MISSING_RAW = { F_Clothes_Iron_Suit: 'Iron Suit mesh is missing from Female.fbx' };

const cache = new Map();
export const net = { loaded: 0, total: 0, listeners: new Set() };
function fetchPart(slug) {
  if (!cache.has(slug)) {
    const url = PARTS[slug]; if (!url) return Promise.reject(new Error('no part ' + slug));
    net.total++;
    cache.set(slug, loader.loadAsync(url).then(g => { net.loaded++; net.listeners.forEach(f => f()); return g; }));
  }
  return cache.get(slug);
}
export const partURL = s => PARTS[s];
export const hasPart = s => !!PARTS[s] || !!ALIAS[s];

export const boneKey = n => n.replace(/^(Female_?Fox_*|MaleFox_*)/, '');

export const FOX_H = 1.75;

// t: a traits object { id, g: 'F'|'M', Skin, Clothes, ... } (a value of 'None' means an empty slot)
export async function composeFox(t, { height = FOX_H } = {}) {
  if (typeof t === 'number') t = traitsOf(t);
  const n = t.id;
  const missing = [];
  const skinSlug = slugOf(t.g, 'Skin', t.Skin);
  const others = CATS.slice(1).filter(c => t[c] && t[c] !== 'None').map(c => {
    const s = slugOf(t.g, c, t[c]);
    if (MISSING_RAW[s]) { missing.push({ c, v: t[c], why: MISSING_RAW[s] }); return null; }
    return { c, s: PARTS[s] ? s : ALIAS[s], remap: (!PARTS[s] && !!ALIAS[s]) };
  }).filter(Boolean);
  const [skin, ...parts] = await Promise.all([fetchPart(skinSlug), ...others.map(o => fetchPart(o.s))]);
  const root = SkeletonUtils.clone(skin.scene);
  const bones = {}; let body = null;
  root.traverse(o => { if (o.isBone) bones[boneKey(o.name)] = o; if (o.isSkinnedMesh && !body) body = o; });
  const arm = body.parent;
  parts.forEach((p, i) => {
    const sc = SkeletonUtils.clone(p.scene); const meshes = [];
    sc.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const m of meshes) {
      // a remapped part may carry helper bones the target rig lacks: hang them on their parent
      const near = b => { for (let p = b; p; p = p.parent) if (p.isBone && bones[boneKey(p.name)]) return bones[boneKey(p.name)]; return bones.Pelvis; };
      const nb = m.skeleton.bones.map(b => bones[boneKey(b.name)] || (others[i].remap ? near(b) : null));
      if (nb.some(b => !b)) { missing.push({ c: others[i].c, v: t[others[i].c], why: 'bone mismatch' }); continue; }
      const bm = m.bindMatrix.clone();
      arm.add(m);
      m.bind(new THREE.Skeleton(nb, m.skeleton.boneInverses), bm);
      m.userData.trait = others[i].c;
    }
  });
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(mt => { if (mt.map) mt.map.anisotropy = 4; }); } });
  // normalise: feet on the ground, pelvis on the axis, facing -Z, fixed height
  const inner = new THREE.Group(); inner.add(root);
  const fox = new THREE.Group(); fox.add(inner);
  const rest = {}; for (const k in bones) rest[k] = bones[k].quaternion.clone();
  fox.userData = { traits: t, bones, rest, missing, inner, root, n };
  inner.rotation.y = FACING.y;
  fox.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const s = height / (box.max.y - box.min.y); inner.scale.setScalar(s); fox.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root, true);
  const pv = bones.Pelvis.getWorldPosition(new THREE.Vector3());
  inner.position.set(-pv.x, -box2.min.y, -pv.z);
  fox.userData.scale = s;
  return fox;
}
export const FACING = { y: 0 };

// ---------- procedural poses (raw rig rests in an A-pose; bones point along local X) ----------
// A pose is a list of [bone, child, direction in fox space] aims, applied parent-first.
// Fox space: +Y up, +Z forward (the way the fox faces), +X the fox's left.
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
const limbs = (s, side) => side.flatMap(([b, c, d]) => [['L_' + b, 'L_' + c, [d[0], d[1], d[2]]], ['R_' + b, 'R_' + c, [-d[0], d[1], d[2]]]]);
export const POSES = {
  stand: limbs(1, [['UpperArm', 'Forearm', [0.3, -1, 0.04]], ['Forearm', 'Hand', [0.14, -1, 0.32]]]),
  hips: limbs(1, [['UpperArm', 'Forearm', [0.75, -0.65, -0.12]], ['Forearm', 'Hand', [-0.75, -0.55, 0.25]]]),
  sit: [...limbs(1, [['Thigh', 'Calf', [0.2, -0.05, 1]], ['Calf', 'Foot', [0.06, -1, 0.3]], ['UpperArm', 'Forearm', [0.32, -0.7, 0.75]], ['Forearm', 'Hand', [0.12, -0.15, 1]]]), ['Spine1', 'Neck', [0, 1, 0.28]]],
  wave: [...limbs(1, [['UpperArm', 'Forearm', [0.3, -1, 0.04]], ['Forearm', 'Hand', [0.14, -1, 0.32]]]).slice(1), ['L_UpperArm', 'L_Forearm', [0.9, 0.35, 0.15]], ['L_Forearm', 'L_Hand', [0.25, 1, 0.1]]],
};
function aim(fox, bk, ck, d) {
  const B = fox.userData.bones, b = B[bk], c = B[ck]; if (!b || !c) return;
  b.updateWorldMatrix(true, true);
  const cur = c.getWorldPosition(v2).sub(b.getWorldPosition(v1)).normalize();
  const tgt = v1.set(d[0], d[1], d[2]).normalize().transformDirection(fox.matrixWorld);
  q3.setFromUnitVectors(cur, tgt);
  b.getWorldQuaternion(q1); b.parent.getWorldQuaternion(q2);
  b.quaternion.copy(q2.invert().multiply(q3.multiply(q1)));
}
// rotate a bone about a fox-space axis (keeps the rest of the pose)
function turn(fox, bk, axis, ang) {
  const b = fox.userData.bones[bk]; if (!b) return;
  b.updateWorldMatrix(true, false);
  v1.set(...axis).transformDirection(fox.matrixWorld);
  q3.setFromAxisAngle(v1, ang); b.getWorldQuaternion(q1); b.parent.getWorldQuaternion(q2);
  b.quaternion.copy(q2.invert().multiply(q3.multiply(q1)));
}
export function pose(fox, list = POSES.stand) {
  const { bones, rest } = fox.userData;
  for (const k in rest) bones[k].quaternion.copy(rest[k]);
  fox.updateMatrixWorld(true);
  for (const [b, c, d] of list) aim(fox, b, c, d);
}
// idle: breathing, a head that looks around, a tail that never stops
export function idle(fox, t, base = POSES.stand, amt = 1, look = null) {
  pose(fox, base);
  const ph = fox.userData.n * 1.7;
  turn(fox, 'Spine1', [1, 0, 0], Math.sin(t * 1.6 + ph) * 0.02 * amt);
  turn(fox, 'Head', [0, 1, 0], look ?? Math.sin(t * 0.45 + ph) * 0.35 * amt);
  turn(fox, 'Head', [1, 0, 0], Math.sin(t * 0.8 + ph) * 0.05 * amt);
  for (let i = 0; i <= 7; i++) turn(fox, i ? 'Tail' + i : 'Tail', [0, 1, 0], Math.sin(t * 2.2 - i * 0.55 + ph) * 0.12 * amt);
}
export const pelvisY = fox => { fox.updateMatrixWorld(true); return fox.worldToLocal(fox.userData.bones.Pelvis.getWorldPosition(new THREE.Vector3())).y; };
