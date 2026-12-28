// Parked vehicles, built in code: a saloon, a hatchback, a pickup and a van, of no real make. They are what stands at
// the kerb from a street's length away; up close the modelled ones (kit/closeups.ts) stand in for them, on
// the same footprint, in the same paint, with the same lettering and load.
// The front is +z. They tilt with the road (`tilt`), so all four wheels stand on it.
import { VEHICLE_MODELS } from './closeups';
import { flag, num, solidBox, str, type Kit, type Kitting, type Lod, type Params } from './kit';
import { hash, Random, seedOf, type V2, type V3, type Wear } from './shape';

type Kind = 'car' | 'hatch' | 'pickup' | 'van';
/** a slice across the body at z: half its width, the sill, the shoulder, and the middle of the top */
type Slice = [z: number, hw: number, sill: number, shoulder: number, top: number];
/** a slice across the glasshouse: half its width at the belt and at the roof, the belt, the roof's edge, its middle */
type Cab = [z: number, belt: number, roof: number, y0: number, y1: number, top: number];

interface Spec { w: number; d: number; h: number; wheel: number; axles: [number, number]; body: Slice[]; cab: Cab[] }
const SPECS: Record<Kind, Spec> = {
  car: {
    w: 1.84, d: 4.5, h: 1.46, wheel: 0.33, axles: [-1.36, 1.38],
    body: [[-2.22, 0.72, 0.42, 0.62, 0.66], [-2.12, 0.84, 0.32, 0.78, 0.9], [-1.7, 0.89, 0.28, 0.84, 0.98], [-1, 0.9, 0.26, 0.86, 0.96], [0.9, 0.9, 0.26, 0.84, 0.94], [1.5, 0.89, 0.27, 0.78, 0.88], [2, 0.84, 0.3, 0.68, 0.76], [2.2, 0.72, 0.4, 0.56, 0.6]],
    cab: [[-1.65, 0.74, 0.7, 0.8, 0.9, 0.96], [-0.95, 0.77, 0.6, 0.8, 1.33, 1.41], [0.25, 0.77, 0.6, 0.8, 1.35, 1.43], [1.15, 0.74, 0.7, 0.8, 0.86, 0.92]],
  },
  hatch: {
    w: 1.8, d: 4, h: 1.52, wheel: 0.31, axles: [-1.24, 1.24],
    body: [[-1.97, 0.74, 0.4, 0.7, 0.76], [-1.88, 0.83, 0.3, 0.88, 0.98], [-1.4, 0.88, 0.27, 0.92, 1.0], [0.75, 0.88, 0.26, 0.88, 0.98], [1.3, 0.87, 0.27, 0.8, 0.9], [1.76, 0.82, 0.3, 0.7, 0.78], [1.96, 0.7, 0.4, 0.56, 0.61]],
    cab: [[-1.86, 0.74, 0.68, 0.86, 0.95, 1.0], [-1.45, 0.76, 0.6, 0.86, 1.38, 1.46], [0.1, 0.76, 0.6, 0.86, 1.41, 1.5], [1, 0.73, 0.69, 0.84, 0.9, 0.95]],
  },
  pickup: {
    w: 1.98, d: 5.3, h: 1.84, wheel: 0.38, axles: [-1.62, 1.68],
    body: [[-0.42, 0.95, 0.4, 1.02, 1.08], [0.95, 0.95, 0.38, 1.02, 1.1], [1.6, 0.94, 0.38, 0.98, 1.08], [2.35, 0.9, 0.4, 0.92, 1.0], [2.58, 0.82, 0.5, 0.78, 0.84]],
    cab: [[-0.4, 0.82, 0.76, 0.98, 1.06, 1.1], [-0.28, 0.82, 0.68, 0.98, 1.7, 1.78], [0.5, 0.82, 0.68, 0.98, 1.72, 1.81], [1.2, 0.8, 0.74, 0.98, 1.05, 1.1]],
  },
  van: {
    w: 2, d: 5, h: 2.14, wheel: 0.34, axles: [-1.55, 1.62],
    body: [[-2.46, 0.88, 0.45, 1.72, 1.96], [-2.38, 0.94, 0.32, 1.86, 2.1], [0.9, 0.95, 0.3, 1.86, 2.12], [1.25, 0.94, 0.3, 1.72, 1.95], [1.75, 0.93, 0.3, 1.02, 1.15], [2.28, 0.86, 0.32, 0.86, 0.98], [2.46, 0.74, 0.42, 0.65, 0.7]],
    cab: [],
  },
};
/** the ten paints a parked vehicle may have */
export const PAINTS = ['#d9dcd8', '#e6e2d6', '#b8bcbd', '#2c3336', '#8f2f27', '#27496b', '#5b7f86', '#c7b48c', '#3f5a45', '#c77a35'];

const rng = (p: Params, what: string) => new Random(seedOf(what) + num(p, 'seed', 1) * 977);
/** its `kind`, or one its seed picks */
const kindOf = (p: Params): Kind => {
  const k = str(p, 'kind', '');
  if (k in SPECS) return k as Kind;
  const u = hash(seedOf('vehicle-kind'), num(p, 'seed', 1));
  return u < 0.38 ? 'car' : u < 0.65 ? 'hatch' : u < 0.86 ? 'pickup' : 'van';
};

/** its paint: the first thing its seed picks, so the load it carries comes out the same whoever asks */
const paintOf = (p: Params, kind: Kind, rnd: Random) => str(p, 'tint', kind === 'van' && rnd.chance(0.6) ? '#e6e2d6' : rnd.pick(PAINTS));
/** road dirt over the wheels and sills; the modelled ones get the same (kit/library.ts) */
export const ROAD_DIRT: Wear = { foot: 0.55, footH: 0.7, patch: 0.25, streak: 0.15, toward: '#7a6a52' };

/** boxes in a pickup's bed, on some */
function load(m: Kitting, rnd: Random) {
  if (rnd.chance(0.6)) for (let k = 0; k < 3; k++) m.box('boards', 0.52, 0.34, 0.46, -0.5 + k * 0.5, 0.78, -1 - rnd.range(0, 0.9), { tint: rnd.pick(['#2f6f8f', '#c9c4b4', '#d8b13c']), ry: rnd.range(-0.2, 0.2) });
}
/** a van's name on both flanks, x out from its middle, its top leaning in by `lean` radians */
function lettering(m: Kitting, name: string, bg: string, x: number, lean = 0) {
  for (const k of [1, -1]) m.at([k * x, 1.28, -0.95], { ry: (k * Math.PI) / 2, rx: -lean }, () => m.sign({ text: name, aspect: 3.4, bg, fg: '#274a6d', style: 'poster', px: 64 }, 2.2, 0.65, 0, 0, 0));
}

const mirror = (half: V2[], mid: number): V2[] => [...half, [0, mid], ...half.slice().reverse().map(([x, y]): V2 => [-x, y])];
const bodySlice = ([, hw, sill, sh, top]: Slice, lod: Lod): V2[] => {
  const half: V2[] = [[hw * 0.9, sill], [hw, sill + 0.14], [hw, sill + (sh - sill) * 0.62], [hw * 0.95, sh], [hw * 0.78, sh + (top - sh) * 0.75], [hw * 0.4, top]];
  return mirror(lod ? [half[0], half[2], half[3], half[4]] : half, top);
};
const cabSlice = ([, belt, roof, y0, y1, top]: Cab): V2[] => mirror([[belt, y0], [roof + 0.04, y1 - 0.05], [roof - 0.08, y1 + (top - y1) * 0.7]], top);

/** a skin over slices from back to front (each from the right-hand sill over the top to the left), closed at both ends */
function loft(m: Kitting, mat: string, slices: { z: number; pts: V2[] }[], tint: string, ends = true) {
  const nu = slices[0].pts.length - 1, nv = slices.length - 1;
  m.patch(mat, nu, nv, (u, v) => { const s = slices[Math.round(v * nv)], [x, y] = s.pts[Math.round(u * nu)]; return [x, y, s.z]; }, { tint });
  if (ends) for (const [s, front] of [[slices[0], false], [slices[nv], true]] as const) {
    const c: V3 = [0, (s.pts[0][1] + s.pts[nu / 2][1]) / 2, s.z];
    s.pts.forEach(([x, y], i) => { const [x2, y2] = s.pts[(i + 1) % s.pts.length], a: V3 = [x, y, s.z], b: V3 = [x2, y2, s.z]; m.tri(mat, c, front ? a : b, front ? b : a, { tint }); });
  }
}
/** an upright pane or panel on a flank: `side` 1 is +x, from z0 (back) to z1 (front) */
const flank = (m: Kitting, mat: string, side: number, x: number, y0: number, y1: number, z0: number, z1: number, tint = '#ffffff') =>
  side > 0 ? m.quad(mat, [x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], { tint }) : m.quad(mat, [-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0], { tint });

function wheels(m: Kitting, s: Spec, hw: number, lod: Lod) {
  const R = s.wheel, seg = [14, 9, 6][lod];
  for (const z of s.axles) for (const k of [1, -1]) {
    const x0 = k * (hw - 0.2), x1 = k * (hw + 0.02);
    m.tube('matte', [[x0, R, z], [x1, R, z]], R, seg, { tint: '#1d2021' });
    if (lod === 2) continue;
    m.tube('steel', [[x1 - k * 0.02, R, z], [x1 + k * 0.012, R, z]], R * 0.62, seg, { tint: '#a9adad' });
    // the arch: a dark half disc on the flank behind the tyre
    const A = R + 0.07, n = lod ? 5 : 9, x = k * (hw + 0.008), at = (i: number): V3 => { const a = (i / n) * Math.PI; return [x, R + Math.sin(a) * A, z - k * Math.cos(a) * A]; };
    for (let i = 0; i < n; i++) m.tri('matte', [x, R, z], at(i), at(i + 1), { tint: '#141718' });
  }
}

export const vehicle: Kit = {
  id: 'vehicle',
  on: 'land', foundation: 0.3, tilt: true, range: [60, 200, 850],
  // at the kerb it stands on the road's edge, as parked cars do; anywhere else it keeps off roads like everything
  clearOf: (p) => (flag(p, 'kerb') ? -2.2 : 0.4),
  size: (p) => { const s = SPECS[kindOf(p)]; return { w: s.w, d: s.d, h: s.h }; },
  solids: (p) => { const s = SPECS[kindOf(p)]; return solidBox(s.w * 0.94, s.h * 0.92, s.d * 0.96); },
  closeup: (p) => { const kind = kindOf(p); return { model: VEHICLE_MODELS[kind], tint: paintOf(p, kind, rng(p, 'vehicle')) }; },
  dress(m, p) {
    const kind = kindOf(p), rnd = rng(p, 'vehicle'), tint = paintOf(p, kind, rnd);
    m.weather(ROAD_DIRT, num(p, 'seed', 1));
    if (kind === 'pickup') load(m, rnd);
    // (the modelled van's flank leans in above the belt, from 0.95 m out at the lettering's foot to 0.88 at its top)
    if (kind === 'van' && typeof p.name === 'string') lettering(m, p.name, tint, 0.94, 0.108);
  },
  build(m, p, lod) {
    const kind = kindOf(p), s = SPECS[kind], rnd = rng(p, 'vehicle'), tint = paintOf(p, kind, rnd), L = s.d, hw = Math.max(...s.body.map((b) => b[1]));
    m.weather(ROAD_DIRT, num(p, 'seed', 1));
    if (lod === 2) {
      // two blocks and four dark corners
      const back = kind === 'pickup' ? 1.0 : s.body[1][4], roof = s.h - 0.03;
      m.at([0, 0, 0], { ry: -Math.PI / 2 }, () => {
        if (kind === 'van') m.extrude('gloss', [[-L / 2, 0.32], [L / 2, 0.36], [L / 2, 0.7], [L * 0.35, 1.1], [L * 0.24, roof], [-L / 2, roof]], -hw, hw, { tint });
        else {
          m.extrude('gloss', [[-L / 2, 0.32], [L / 2, 0.36], [L / 2, 0.66], [L * 0.24, 0.96], [-L / 2, back]], -hw, hw, { tint });
          const c = s.cab;
          m.extrude('glass', [[c[0][0], 0.9], [c[3][0], 0.9], [c[2][0], roof], [c[1][0], roof]], -0.7, 0.7);
          m.extrude('gloss', [[c[1][0] - 0.05, roof - 0.03], [c[2][0] + 0.05, roof - 0.03], [c[2][0], roof + 0.03], [c[1][0], roof + 0.03]], -0.66, 0.66, { tint });
        }
      });
      for (const z of s.axles) for (const k of [-1, 1]) m.box('matte', 0.22, s.wheel * 1.8, s.wheel * 1.9, k * (hw - 0.09), 0, z, { tint: '#1d2021' });
      return;
    }
    const near = lod === 0, [zb, zf] = [s.body[0][0], s.body[s.body.length - 1][0]];
    loft(m, 'gloss', s.body.map((b) => ({ z: b[0], pts: bodySlice(b, lod) })), tint);
    m.box('matte', hw * 1.6, 0.16, L * 0.84, 0, 0.2, 0, { tint: '#1a1d1e', skip: '' });
    if (kind === 'van') {
      m.quad('glass', [-0.78, 1.15, 1.79], [0.78, 1.15, 1.79], [0.68, 1.81, 1.35], [-0.68, 1.81, 1.35]);
      for (const k of [1, -1]) {
        flank(m, 'glass', k, 0.965, 1.18, 1.72, 0.4, 1.2);
        if (near) for (const z of [0.28, 1.28]) flank(m, 'matte', k, 0.968, 0.42, 1.8, z - 0.008, z + 0.008, '#2a2d2e');
      }
      if (typeof p.name === 'string') lettering(m, p.name, tint, 0.972);
      for (const x of [-0.4, 0.4]) m.quad('glass', [x + 0.3, 1.2, zb - 0.03], [x - 0.3, 1.2, zb - 0.03], [x - 0.3, 1.66, zb - 0.03], [x + 0.3, 1.66, zb - 0.03]);
      if (near) m.quad('matte', [0.008, 0.5, zb - 0.02], [-0.008, 0.5, zb - 0.02], [-0.008, 1.8, zb - 0.02], [0.008, 1.8, zb - 0.02], { tint: '#2a2d2e' });
    } else {
      const c = s.cab, lid = (q: Cab, z: number) => ({ z, pts: mirror([[q[2] + 0.055, q[4] - 0.08], [q[2] - 0.06, q[4] + (q[5] - q[4]) * 0.7 + 0.015]], q[5] + 0.02) });
      loft(m, 'glass', c.map((q) => ({ z: q[0], pts: cabSlice(q) })), '#ffffff');
      loft(m, 'gloss', [lid(c[1], c[1][0] - 0.04), lid(c[2], c[2][0] + 0.04)], tint, false);
      for (const k of [1, -1]) {
        // the pillars: front, middle, back
        const post = (a: Cab, b: Cab, dz = 0) => m.beam('gloss', [k * (a[1] + 0.005), a[3] + 0.06, a[0] + dz], [k * (b[2] + 0.045), b[4] - 0.05, b[0] + dz], near ? 0.07 : 0.09, { tint });
        post(c[3], c[2]);
        post(c[0], c[1]);
        const mid = (c[1][0] + c[2][0]) / 2, M: Cab = [mid, c[1][1], c[1][2], c[1][3], c[1][4], c[1][5]];
        if (kind !== 'pickup') post(M, M);
        if (near) for (const z of kind === 'pickup' ? [-0.3, 0.98] : [c[1][0] + 0.02, mid, c[2][0] + 0.7]) flank(m, 'matte', k, hw + 0.004, 0.4, 0.82, z - 0.007, z + 0.007, '#2a2d2e');
      }
    }
    if (kind === 'pickup') {
      // the open bed behind the cab, sometimes with something in it
      for (const k of [1, -1]) m.box('gloss', 0.09, 0.62, 2.18, k * 0.905, 0.42, -1.5, { tint, skip: '' });
      m.box('gloss', 1.9, 0.6, 0.08, 0, 0.42, -2.6, { tint, skip: '' });
      m.box('matte', 1.74, 0.06, 2.16, 0, 0.72, -1.5, { tint: '#2b2f30', skip: '' });
      m.box('steel', 1.86, 0.14, 0.12, 0, 0.42, -2.68 + 0.05, { tint: '#9a9d9c', skip: '' });
      load(m, rnd);
    }
    wheels(m, s, hw, lod);
    // lights, bumpers, plates and mirrors
    const tail = kind === 'pickup' ? -2.65 : zb - 0.01, lx = hw * 0.68, ly = kind === 'car' || kind === 'hatch' ? 0.62 : 0.76;
    for (const k of [1, -1]) {
      m.box('gloss', 0.32, 0.13, 0.1, k * lx, ly - 0.08, zf - 0.03, { tint: '#f1efe4', skip: '' });
      m.box('gloss', kind === 'van' ? 0.14 : 0.3, kind === 'van' ? 0.34 : 0.13, 0.08, k * (kind === 'van' ? 0.8 : lx), kind === 'van' ? 0.8 : 0.68, tail + 0.02, { tint: '#8f2219', skip: '' });
      if (near) m.box('matte', 0.16, 0.12, 0.08, k * (hw + 0.06), kind === 'van' ? 1.22 : s.cab[3][3] + 0.14, (kind === 'van' ? 1.3 : s.cab[3][0] - 0.3), { tint: '#1f2324', skip: '' });
    }
    m.box('matte', hw * 1.62, 0.13, 0.12, 0, 0.36, zf - 0.02, { tint: '#23282a', skip: '' });
    if (kind !== 'pickup') m.box('matte', hw * 1.62, 0.13, 0.12, 0, 0.38, zb + 0.02, { tint: '#23282a', skip: '' });
    if (near) {
      m.box('matte', hw * 0.8, 0.1, 0.05, 0, ly - 0.06, zf + 0.005, { tint: '#141718', skip: '' });
      m.box('paint', 0.5, 0.12, 0.02, 0, 0.38, zf + 0.05, { tint: '#efe9d8', skip: '' });
      m.box('paint', 0.5, 0.12, 0.02, 0, 0.5, tail - 0.06, { tint: '#efe9d8', skip: '' });
    }
  },
};

export const VEHICLES: Kit[] = [vehicle];
