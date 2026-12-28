// Measures every armed Back part of the trait library into data/anim/weapons.json (AnimManifest.weapons; committed, so
// the viewer holds weapons before anything is uploaded):
// handle (where the palm sits), tip and edge per blade, in the Spine2 bone's space (rig units), and the two-handed
// support distance. Each back mesh is skinned 100 % to Spine2, so its bind-pose vertices in Spine2 space are the weapon.
//  - axis: the principal axis of the vertices; which end is the tip: the class default ('wide': the end with the larger
//    cross-section, as a bat's barrel, a sword's blade, a flag; 'narrow': a rifle's muzzle; 'up': the end higher on the
//    fox, as a sword's blade hanging hilt down), or 'flip' in weapons.json
//  - edge: the second principal axis (the blade's width), turned by 'roll'
//  - dual: the one mesh is split in two by k-means; the blade on the fox's left goes to the left hand
import path from 'node:path';
import { DATA, TOOL, TRAITS, readJSON, writeJSON, round } from './config.mjs';
import { readGLB, mul, apply } from './gltf.mjs';
import { canonical } from '../../../src/anim/rig.ts';

const CFG = readJSON(path.join(TOOL, 'src/weapons.json'));
const RIGS = readJSON(path.join(DATA, 'rigs.json'));
const parts = readJSON(TRAITS).parts;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const scale = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => scale(a, 1 / Math.hypot(...a));
const mean = (pts) => scale(pts.reduce(add, [0, 0, 0]), 1 / pts.length);

/** Principal axes of a point cloud (power iteration on the covariance, deflated). */
function axes(pts) {
  const c = mean(pts);
  const C = [0, 1, 2].map((i) => [0, 1, 2].map((j) => pts.reduce((s, p) => s + (p[i] - c[i]) * (p[j] - c[j]), 0) / pts.length));
  const out = [];
  for (let k = 0; k < 2; k++) {
    let v = k ? cross(out[0], [0.3, 0.5, 0.8]) : [1, 0.6, 0.3];
    for (let it = 0; it < 64; it++) {
      v = C.map((row) => dot(row, v));
      for (const u of out) v = sub(v, scale(u, dot(v, u)));
      v = unit(v);
    }
    out.push(v);
  }
  return { c, a1: out[0], a2: out[1] };
}

/** Rotates v about the unit axis k by deg degrees (Rodrigues). */
function rotate(v, k, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}

/** Two clusters (k-means from the two farthest-apart points). */
function split2(pts) {
  let a = pts[0], b = pts[0];
  for (const p of pts) if (Math.hypot(...sub(p, pts[0])) > Math.hypot(...sub(a, pts[0]))) a = p;
  for (const p of pts) if (Math.hypot(...sub(p, a)) > Math.hypot(...sub(b, a))) b = p;
  let groups;
  for (let it = 0; it < 20; it++) {
    groups = [[], []];
    for (const p of pts) groups[Math.hypot(...sub(p, a)) <= Math.hypot(...sub(p, b)) ? 0 : 1].push(p);
    a = mean(groups[0]); b = mean(groups[1]);
  }
  return { groups, a, b };
}

/** The Spine2 world matrix of a gender's rest rig (fox space up to scale), from rigs.json. */
function spine2World(g) {
  const rig = RIGS[g];
  const by = Object.fromEntries(rig.joints.map((j) => [j.name, j]));
  const local = (j) => {
    const [x, y, z, w] = j.r, [sx, sy, sz] = j.s;
    const m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, ...j.t, 1];
    for (let i = 0; i < 3; i++) { m[i] *= sx; m[4 + i] *= sy; m[8 + i] *= sz; }
    return m;
  };
  const chain = [];
  for (let j = by.Spine2; j; j = j.parent ? by[j.parent] : null) chain.unshift(j);
  return chain.reduce((m, j) => mul(m, local(j)), rig.root);
}

/** One blade from its Spine2-space points. */
function blade(pts, hand, def, o, s2w) {
  const { c, a1, a2 } = axes(pts);
  const proj = pts.map((p) => dot(sub(p, c), a1));
  const lo = Math.min(...proj), hi = Math.max(...proj), len = hi - lo;
  const width = (end) => {
    const near = pts.filter((_, i) => (end > 0 ? hi - proj[i] : proj[i] - lo) < 0.15 * len);
    const m = mean(near);
    return Math.max(...near.map((p) => Math.hypot(...sub(sub(p, m), scale(a1, dot(sub(p, m), a1))))));
  };
  // decide which end (+a1 or -a1) is the tip
  let tipSign;
  const tipRule = o.tip ?? def.tip;
  if (tipRule === 'up') tipSign = apply(s2w, add(c, a1))[1] - apply(s2w, c)[1] > 0 ? 1 : -1;
  else tipSign = (width(1) > width(-1)) === (tipRule === 'wide') ? 1 : -1;
  if (o.flip) tipSign = -tipSign;
  const dir = scale(a1, tipSign);
  const from = tipSign > 0 ? lo : -hi; // handle end along dir
  const end = add(c, scale(dir, from));
  const grip = o.grip ?? def.grip;
  return {
    hand,
    handle: round(add(end, scale(dir, grip * len)), 5),
    tip: round(add(end, scale(dir, len)), 5),
    edge: round(unit(rotate(a2, dir, o.roll ?? 0)), 5),
    len,
  };
}

const out = {};
for (const slug of Object.keys(parts).filter((s) => /^[FM]_Back_/.test(s)).sort()) {
  const g = slug[0];
  const value = Object.keys(CFG.class).find((v) => slug === `${g}_Back_${v.replace(/[^A-Za-z0-9]+/g, '_')}`);
  if (!value) throw new Error(`${slug}: not in weapons.json class (add it)`);
  const cls = CFG.class[value];
  if (cls === 'unarmed') continue;
  const def = CFG.defaults[cls], o = CFG.parts[slug] ?? {};
  const doc = await readGLB(parts[slug].full);
  const root = doc.getRoot();
  const node = root.listNodes().find((n) => n.getMesh() && n.getSkin());
  if (!node) throw new Error(`${slug}: no skinned mesh`);
  const skin = node.getSkin();
  const joints = skin.listJoints();
  const si = joints.findIndex((j) => canonical(j.getName()) === 'Spine2');
  if (si < 0) throw new Error(`${slug}: not skinned to Spine2`);
  const ibm = Array.from(skin.getInverseBindMatrices().getElement(si, []));
  // three.js binds a skinned mesh with its node's own matrix (GLTFLoader binds before the node joins the scene, so the
  // parents' transforms are not in it): Spine2 space = IBM · nodeLocal · v, as src/anim/weapons.ts computes from
  // boneInverses and bindMatrix. getElement hands back the dequantized (normalized) positions.
  const toS2 = mul(ibm, node.getMatrix());
  const pts = [];
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) pts.push(apply(toS2, pos.getElement(i, [])));
  }
  const s2w = spine2World(g);
  let blades;
  if (cls === 'dual') {
    const { groups, a, b } = split2(pts);
    const n = unit(sub(b, a)), d = dot(n, scale(add(a, b), 0.5));
    // the blade on the fox's left (+X in fox space) goes to the left hand
    const bLeft = apply(s2w, b)[0] > apply(s2w, a)[0];
    blades = [
      { ...blade(groups[1], bLeft ? 'L' : 'R', def, o, s2w), split: round([...n, d], 5) },
      { ...blade(groups[0], bLeft ? 'R' : 'L', def, o, s2w), split: round([...scale(n, -1), -d], 5) },
    ];
  } else blades = [blade(pts, 'R', def, o, s2w)];
  const support = o.support ?? def.support;
  out[slug] = {
    class: cls,
    mesh: node.getName(),
    blades: blades.map(({ len: _len, ...b }) => b),
    ...(support && { support: +(support * blades[0].len).toFixed(5) }),
  };
  console.log(`${slug}: ${cls}, ${blades.length} blade(s), ${blades[0].len.toFixed(3)} units long`);
}
writeJSON(path.join(DATA, 'weapons.json'), out);
