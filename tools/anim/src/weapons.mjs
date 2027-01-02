// Measures every armed Back part of the trait library into data/anim/weapons.json (AnimManifest.weapons; committed, so
// the viewer holds weapons before anything is uploaded):
// handle (where the palm sits), tip and edge per blade, in the Spine2 bone's space (rig units), and the two-handed
// support distance. Each back mesh is skinned 100 % to Spine2, so its bind-pose vertices in Spine2 space are the weapon.
//  - axis: fitted through the shaft (the narrowest third of the length: prongs, guards, cloth and curved blades don't
//    skew it); with `shaft: "piece"`, on the most elongated connected piece (a flag's pole under its cloth)
//  - handle end: declared per part in weapons.json (`handle`: up or down as the part hangs on the back, per hand for a
//    pair), checked in a close-up: no shape rule held (a sword's guard and pommel make its hilt end the wide one)
//  - palm: centred in the shaft's cross-section at the grip (the plane's cut through the triangles near the axis point)
//  - check: the bake fails when the centred palm is more than 3 % of the length from the surface, when centring had to
//    move it more than 4 % across the axis (a wrong axis or split), or when a pair splits into blades of unequal length
//  - edge: the second principal axis (the blade's width), turned by 'roll'
//  - dual: the one mesh is split by its connected pieces, each to the nearer blade's line (a pair can hang crossed);
//    the blade on the fox's left goes to the left hand
import path from 'node:path';
import { BUILD, DATA, TOOL, TRAITS, readJSON, writeJSON, round } from './config.mjs';
import { readGLB, mul, apply } from './gltf.mjs';
import { canonical } from '../../../src/anim/rig.ts';
import { pieces, piecesNearA } from '../../../src/anim/split.ts';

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

/** The point of triangle abc closest to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, scale(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, scale(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, scale(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  if (!(va + vb + vc > 0)) return a; // a degenerate (zero-area) triangle
  const den = 1 / (va + vb + vc);
  return add(a, add(scale(ab, vb * den), scale(ac, vc * den)));
}

/** Rotates v about the unit axis k by deg degrees (Rodrigues). */
function rotate(v, k, deg) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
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
/** The weapon's axis through its shaft: the principal axis is pulled off the shaft by a trident's prongs, a flag's cloth
 *  or a curved blade, so refit it through the middles of the narrower stretches (where a hand can hold it). */
function shaftAxis(pts) {
  let { c, a1, a2 } = axes(pts);
  for (let it = 0; it < 3; it++) {
    const proj = pts.map((p) => dot(sub(p, c), a1));
    const lo = Math.min(...proj), len = Math.max(...proj) - lo;
    const bins = Array.from({ length: 20 }, () => []);
    pts.forEach((p, i) => bins[Math.min(19, Math.floor(((proj[i] - lo) / len) * 20))].push(p));
    const mid = (q) => [0, 1, 2].map((k) => { const v = q.map((p) => p[k]).sort((x, y) => x - y); return v[v.length >> 1]; });
    const rows = bins.filter((q) => q.length).map((q) => { const m = mid(q); return { m, r: Math.max(...q.map((p) => Math.hypot(...sub(sub(p, m), scale(a1, dot(sub(p, m), a1)))))) }; });
    const cut = rows.map((x) => x.r).sort((x, y) => x - y)[Math.floor(rows.length * 0.35)]; // the narrowest third
    const keep = rows.filter((x) => x.r <= cut).map((x) => x.m);
    if (keep.length < 2) break;
    const fit = axes(keep);
    c = fit.c;
    a1 = dot(fit.a1, a1) < 0 ? scale(fit.a1, -1) : fit.a1;
  }
  a2 = unit(sub(a2, scale(a1, dot(a2, a1))));
  return { c, a1, a2 };
}

/** the furthest the palm may sit from the weapon's surface, as a fraction of its length (the 6 % this started with let a
 * palm beside a scythe's stick through) */
const SHAFT_GAP = 0.03;
/** the furthest the palm may move across the fitted axis to reach the shaft's centre, as a fraction of the length */
const AXIS_MISS = 0.04;
/** half a hand's width, metres: how far the palm must stay from a sword's guard, or below a flag's cloth */
const HALF_HAND = 0.045;
/** classes whose hilt may end at a guard (a crossguard, a tsuba): the palm goes to the middle of the hilt below it */
const GUARDED = new Set(['blade', 'heavy', 'dual']);

/** Up to n of the points, evenly picked (the checks' shapes in build/weapon-shapes.json). */
const sample = (pts, n) => (pts.length <= n ? pts : Array.from({ length: n }, (_, i) => pts[Math.floor((i * pts.length) / n)])).map((p) => round(p, 4));

/**
 * One blade from its Spine2-space points. `cls` its class, `head` the points of what a shaft carries (a flag's cloth,
 * a scythe's blade; parts with `shaft: "piece"`), `metres` the length of a Spine2 unit.
 */
function blade(slug, pts, tris, hand, def, o, s2w, cls, head, metres) {
  const { c, a1, a2 } = shaftAxis(pts);
  const proj = pts.map((p) => dot(sub(p, c), a1));
  const lo = Math.min(...proj), hi = Math.max(...proj), len = hi - lo;
  // which end (+a1 or -a1) is the tip: the part's verified handle end as it hangs on the back ('up' or 'down', per hand
  // for a pair), seen in a close-up. Width alone misleads: a sword's guard and pommel make its hilt end the wider one.
  const handleEnd = typeof o.handle === 'object' ? o.handle?.[hand] : o.handle;
  if (handleEnd !== 'up' && handleEnd !== 'down') throw new Error(`${slug}: weapons.json parts needs "handle": "up" or "down"${typeof o.handle === 'object' ? ` for ${hand}` : ''} (the handle end as it hangs on the back)`);
  const plusUp = apply(s2w, add(c, a1))[1] - apply(s2w, c)[1] > 0;
  const tipSign = plusUp === (handleEnd === 'down') ? 1 : -1;
  const dir = scale(a1, tipSign);
  const from = tipSign > 0 ? lo : -hi; // handle end along dir
  const end = add(c, scale(dir, from));
  const along = (p) => dot(sub(p, end), dir) / len; // 0 at the handle end, 1 at the tip
  const radial = (p) => { const v = sub(p, end); return Math.hypot(...sub(v, scale(dir, dot(v, dir)))); };
  // a sword's guard: the first place up the hilt (6..45 % of the length) where the weapon gets much wider than its hilt.
  // The palm goes to the middle of the hilt below it: at a fixed fraction it sat above the F Samurai Sword's tsuba, on
  // the blade (the close-up showed the guard on the little-finger side of the hand).
  let guard = null;
  if (GUARDED.has(cls)) {
    const bins = new Array(50).fill(0);
    for (const p of pts) { const b = Math.min(49, Math.max(0, Math.floor(along(p) * 50))); bins[b] = Math.max(bins[b], radial(p)); }
    const hilt = bins.slice(1, 11).filter((r) => r > 0).sort((x, y) => x - y);
    const hiltR = hilt[hilt.length >> 1] ?? 0;
    for (let b = 3; b <= 22 && hiltR > 0; b++) if (bins[b] > 1.8 * hiltR) { guard = b / 50; break; }
  }
  const grip = o.grip ?? (guard !== null ? guard / 2 : def.grip);
  // the palm goes to the middle of the shaft at the grip: the fitted axis can run beside a thin shaft (a scythe's stick
  // next to its long blade), so the handle point moves across the axis to the centre of the nearest piece of surface's
  // cross-section there (the plane's cut through the triangles, near the closest surface point), the whole line with it
  const near = (p) => {
    let best = Infinity, q = null;
    for (const [a, b, c] of tris) { const x = closestOnTriangle(p, a, b, c), d = Math.hypot(...sub(x, p)); if (d < best) { best = d; q = x; } }
    return { d: best, q };
  };
  let handlePt = add(end, scale(dir, grip * len));
  const { q } = near(handlePt);
  // the cross-section: where the triangles cut the plane across the axis at the grip (a long cylinder has vertices only
  // at its ends), kept near the closest surface point so a blade alongside stays out of it
  const slab = [];
  for (const tri of tris) {
    const h = tri.map((v) => dot(sub(v, handlePt), dir));
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if ((h[i] < 0) === (h[j] < 0) || h[i] === h[j]) continue;
      const x = add(tri[i], scale(sub(tri[j], tri[i]), h[i] / (h[i] - h[j])));
      if (Math.hypot(...sub(x, q)) < 0.025 * len) slab.push(x);
    }
  }
  const shift = slab.length >= 3 ? (() => { const d = sub(mean(slab), handlePt); return sub(d, scale(dir, dot(d, dir))); })() : [0, 0, 0];
  handlePt = add(handlePt, shift);
  // the check: the centred palm sits on the shaft (within SHAFT_GAP of the length from its surface), and centring moved
  // it at most AXIS_MISS (further means a wrong axis or split, not a thin shaft beside the line). Which end is the
  // handle the geometry cannot tell (a wrong end gives as thin a grip: a machete's tip is thinner than its handle), so
  // that stays the declaration, checked in the close-ups (stills.mjs 11-handles)
  const gap = near(handlePt).d, moved = Math.hypot(...shift);
  const problems = [];
  if (!(gap < SHAFT_GAP * len && moved < AXIS_MISS * len)) problems.push('not on the shaft');
  // ...and on the hilt's side of a guard, half a hand clear of it
  const half = HALF_HAND / (metres * len);
  if (guard !== null && grip > guard - half) problems.push(`on the blade side of the guard (palm at ${(grip * 100).toFixed(0)} %, guard at ${(guard * 100).toFixed(0)} %)`);
  // what a shaft carries: the edge points at it (a thin pole's own width says nothing), and both hands stay below it
  let edge = a2, carried = null;
  if (head?.length) {
    const toward = sub(mean(head), end);
    const across = sub(toward, scale(dir, dot(toward, dir)));
    if (Math.hypot(...across) > 1e-6) edge = unit(across);
    carried = Math.min(...head.map(along));
  }
  return {
    problems, gap, moved, guard, carried, grip,
    hand,
    handle: round(handlePt, 5),
    tip: round(add(add(end, shift), scale(dir, len)), 5),
    edge: round(unit(rotate(edge, dir, o.roll ?? 0)), 5),
    len,
  };
}

const out = {};
const shapes = {};
const offGrip = [];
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
  const pts = [], raw = [], index = [];
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), base = pts.length;
    for (let i = 0; i < pos.getCount(); i++) { const p = pos.getElement(i, []); raw.push(...p); pts.push(apply(toS2, p)); }
    const idx = prim.getIndices()?.getArray() ?? Array.from({ length: pos.getCount() }, (_, i) => i);
    for (const i of idx) index.push(base + i);
  }
  const s2w = spine2World(g);
  const metres = Math.hypot(s2w[0], s2w[1], s2w[2]) * RIGS[g].unitM; // one Spine2 unit
  let nearA = null, piece = null;
  // the triangles (Spine2 space) of one weapon of a pair (true: the pieces near line A), or of all (null)
  const trisOf = (a) => {
    const out = [];
    for (let t = 0; t + 2 < index.length; t += 3) if (a === null || nearA.get(piece[index[t]]) === a) out.push([pts[index[t]], pts[index[t + 1]], pts[index[t + 2]]]);
    return out;
  };
  let blades;
  if (cls === 'dual') {
    // the pair may hang crossed: seed one line on each of the two largest pieces (the blades), then give every piece
    // to the nearer line (src/anim/split.ts, which the runtime uses to split the mesh the same way)
    piece = pieces(raw, index);
    const size = new Map();
    for (const k of piece) size.set(k, (size.get(k) ?? 0) + 1);
    const [pa, pb] = [...size].sort((x, y) => y[1] - x[1]).map(([k]) => k);
    const lineOf = (k) => { const q = pts.filter((_, i) => piece[i] === k); const { c, a1 } = axes(q); return { at: c, dir: a1 }; };
    nearA = piecesNearA(pts, piece, lineOf(pa), lineOf(pb));
    const groups = [pts.filter((_, i) => nearA.get(piece[i])), pts.filter((_, i) => !nearA.get(piece[i]))];
    // the blade on the fox's left (+X in fox space) goes to the left hand
    const aLeft = apply(s2w, mean(groups[0]))[0] > apply(s2w, mean(groups[1]))[0];
    blades = [blade(slug, groups[0], trisOf(true), aLeft ? 'L' : 'R', def, o, s2w, cls, null, metres), blade(slug, groups[1], trisOf(false), aLeft ? 'R' : 'L', def, o, s2w, cls, null, metres)];
    shapes[slug] = { blades: blades.map((b, i) => ({ hand: b.hand, points: sample(groups[i], 300) })) };
  } else if (o.shaft === 'piece') {
    // the axis from the shaft's own piece: a flag's cloth is wider than its pole is long, and pulls any fit off the pole
    piece = pieces(raw, index);
    const by = new Map();
    pts.forEach((p, i) => { if (!by.has(piece[i])) by.set(piece[i], []); by.get(piece[i]).push(p); });
    const extent = (q) => { const { c, a1, a2 } = axes(q); const e = (d) => Math.max(...q.map((p) => dot(sub(p, c), d))) - Math.min(...q.map((p) => dot(sub(p, c), d))); return e(a1) / Math.max(e(a2), 1e-6); };
    const pole = [...by].filter(([, q]) => q.length >= 20).sort((x, y) => extent(y[1]) - extent(x[1]))[0][0];
    nearA = new Map([...by.keys()].map((k) => [k, k === pole]));
    const head = pts.filter((_, i) => piece[i] !== pole);
    blades = [blade(slug, by.get(pole), trisOf(true), 'R', def, o, s2w, cls, head, metres)];
    shapes[slug] = { blades: [{ hand: 'R', points: sample(pts, 300) }], head: sample(head, 300) };
  } else {
    blades = [blade(slug, pts, trisOf(null), 'R', def, o, s2w, cls, null, metres)];
    shapes[slug] = { blades: [{ hand: 'R', points: sample(pts, 300) }] };
  }
  // the support hand's distance up the shaft: metres (supportM: the same spacing on every length, so both hands reach
  // from the guard), or a fraction of the length (support)
  const supportM = o.supportM ?? def.supportM, frac = o.support ?? def.support;
  const support = supportM ? supportM / metres : frac ? frac * blades[0].len : 0;
  out[slug] = {
    class: cls,
    mesh: node.getName(),
    blades: blades.map(({ len: _len, problems: _p, gap: _g, moved: _m, guard: _gd, carried: _c, grip: _gr, ...b }) => b),
    ...(support && { support: +support.toFixed(5) }),
  };
  for (const b of blades) {
    // a shaft that carries something (cloth, a blade): the palm and the support hand half a hand below where it starts
    if (b.carried !== null) {
      const top = b.grip + support / b.len + HALF_HAND / (metres * b.len);
      if (top > b.carried) b.problems.push(`a hand on what the shaft carries (hands up to ${(top * 100).toFixed(0)} %, it starts at ${(b.carried * 100).toFixed(0)} %)`);
    }
    if (b.problems.length) offGrip.push(`${slug} ${b.hand} (${b.problems.join('; ')})`);
    console.log(`${slug} ${b.hand}: ${cls}, ${b.len.toFixed(3)} units long, handle ${typeof o.handle === 'object' ? o.handle[b.hand] : o.handle}, palm at ${(b.grip * 100).toFixed(0)} %${b.guard !== null ? ` (guard at ${(b.guard * 100).toFixed(0)} %)` : ''}${b.carried !== null ? ` (carries from ${(b.carried * 100).toFixed(0)} %)` : ''}, ${(b.gap / b.len * 100).toFixed(1)} % of the length from the surface, centred ${(b.moved / b.len * 100).toFixed(1)} % across the axis${b.problems.length ? ' NOT ON THE HANDLE' : ''}`);
  }
  if (blades.length === 2 && Math.abs(blades[0].len - blades[1].len) > 0.25 * Math.max(blades[0].len, blades[1].len)) offGrip.push(`${slug}: the pair splits into unequal blades (${blades[0].len.toFixed(2)} and ${blades[1].len.toFixed(2)})`);
}
if (offGrip.length) throw new Error(`the palm is not on the handle for: ${offGrip.join(', ')}`);
writeJSON(path.join(DATA, 'weapons.json'), out);
// the weapons' shapes for check.mjs (where a held weapon's muzzle points, whether a flag's cloth reaches the face)
writeJSON(path.join(BUILD, 'weapon-shapes.json'), shapes, false);
