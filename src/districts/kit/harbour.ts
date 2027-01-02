// The waterfront: decks on piles, the seawall and its promenade, container stacks, ship-to-shore cranes, ships and
// small craft, the boatyard's cradles and lift, freight wagons, the lighthouse and the old fort's walls.
import { flag, num, solidAt, solidBox, str, type Kit, type Kitting, type Lod, type Params, type Solid } from './kit';
import { COAST, type MatId } from './palette';
import { block, windows, type WallLook } from './buildings';
import { Random, seedOf, type V2, type V3 } from './shape';

const seedP = (p: Params, kit: string) => new Random(seedOf(kit) + num(p, 'seed', 1) * 101);

/** a white tubular railing along x from -L/2 to L/2 at z, its feet at y */
function railing(m: Kitting, L: number, y: number, z: number, lod: Lod, tint = '#eeeae0', step = 1.8) {
  if (lod === 2) return;
  for (const h of lod ? [1.05] : [0.4, 0.72, 1.05]) m.beam('paint', [-L / 2, y + h, z], [L / 2, y + h, z], h > 1 ? 0.06 : 0.035, { tint });
  const n = Math.max(1, Math.round(L / step));
  for (let i = 0; i <= n; i++) m.box('paint', 0.06, 1.08, 0.06, -L / 2 + (i * L) / n, y, z, { tint });
}

/** how far in from a deck's edge its railing stands */
const RAIL_IN = 0.12;
/** how high a railing's top rail is */
const RAIL = 1.08;

/**
 * A deck: a timber pier or a concrete quay, w along x and d along z (its seaward end is +z), its top at y = 0. `drop` is
 * how far the ground or the seabed lies below, so its piles always reach it. `rail` lists the sides with a railing.
 */
export const deck: Kit = {
  id: 'deck',
  on: 'land', foundation: 99, clear: 0.4, range: [90, 260, 3400],
  size: (p) => ({ w: num(p, 'w', 5), d: num(p, 'd', 40), h: 0.3 }),
  // (the piles under a timber deck are left out: nothing fits between them and the deck over them stops a rider first)
  solids: (p) => {
    const w = num(p, 'w', 5), d = num(p, 'd', 40), timber = str(p, 'mat', 'timber') === 'timber', rail = str(p, 'rail', '');
    const out: Solid[] = timber ? [solidAt(w, -0.6, 0, d, 0, 0, { surface: 'planks' })]
      // the slab, the wall under it, and the cope round its three seaward edges
      : [solidAt(w, -0.9, 0, d, 0, 0, { surface: 'concrete' }), solidAt(w - 0.5, -num(p, 'drop', 5) - 1.2, -0.9, d - 0.5), solidAt(w, 0, 0.24, 0.35, 0, d / 2 - 0.18), ...[-1, 1].map((s) => solidAt(0.35, 0, 0.24, d, s * (w / 2 - 0.18)))];
    for (const [side, s] of [['l', -1], ['r', 1]] as const) if (rail.includes(side)) out.push(solidAt(0.08, 0, RAIL, d, s * (w / 2 - RAIL_IN)));
    if (rail.includes('e')) out.push(solidAt(w, 0, RAIL, 0.08, 0, d / 2 - RAIL_IN));
    return out;
  },
  build(m, p, lod) {
    const w = num(p, 'w', 5), d = num(p, 'd', 40), drop = num(p, 'drop', 5), timber = str(p, 'mat', 'timber') === 'timber', rnd = seedP(p, 'deck'), rail = str(p, 'rail', '');
    m.weather({ patch: 0.6, streak: 0.5, toward: '#5a5344' }, num(p, 'seed', 1));
    if (timber) {
      if (lod === 0) {
        // real boards across the deck: each its own shade, now and then one sprung or missing its neighbour's line
        const bw = 0.19;
        for (let z = -d / 2 + bw / 2, k = 0; z < d / 2; z += bw + 0.012, k++) {
          const lift = rnd.chance(0.03) ? 0.02 : 0, out = rnd.range(-0.05, 0.05);
          m.box('timber', w + out, 0.055, bw, out / 2, -0.055 + lift, z, { tint: rnd.pick(['#cbbfae', '#b9ab98', '#d6ccbd', '#a89a87']), uv: [k * 0.37, k * 0.19], skip: 'YZ' });
        }
        m.box('timber', w - 0.3, 0.02, d, 0, -0.1, 0, { tint: '#3f372e', skip: 'xXzZ' }); // the dark under the gaps
      } else m.box('timber', w, 0.1, d, 0, -0.1, 0, { tint: '#bfb2a0', cell: lod === 1 ? 2.5 : 0 });
      for (const s of [-1, 1]) m.box('timber', 0.2, 0.32, d, s * (w / 2 - 0.12), -0.42, 0, { tint: '#8d7d6a', skip: '' });
      const bays = Math.max(1, Math.round(d / 4.2)), across = Math.max(2, Math.round(w / 3.2) + 1);
      for (let j = 0; j <= bays; j++) {
        const z = -d / 2 + 0.3 + (j * (d - 0.6)) / bays;
        if (lod < 2) m.box('timber', w, 0.28, 0.26, 0, -0.62, z, { tint: '#83735f', skip: '' });
        for (let i = 0; i < across; i++) {
          if (lod === 2 && i > 0 && i < across - 1) continue;
          const x = -w / 2 + 0.25 + (i * (w - 0.5)) / (across - 1), lean = lod ? 0 : rnd.range(-0.12, 0.12);
          // weed and wet to the tide line, dry and grey over it
          m.tube('timber', [[x + lean, -drop - 1.2, z], [x + lean * 0.4, -drop * 0.45, z]], 0.17, lod ? 5 : 9, { tint: '#5c5a43', caps: false });
          m.tube('timber', [[x + lean * 0.4, -drop * 0.45, z], [x, -0.1, z]], 0.165, lod ? 5 : 9, { tint: '#94836d', caps: false });
        }
        if (lod === 0 && j && j % 2 === 0) m.beam('timber', [-w / 2 + 0.25, -0.8, z], [w / 2 - 0.25, -Math.min(drop, 3.2), z], 0.12, { tint: '#75674f' });
      }
    } else {
      m.box('concrete', w, 0.9, d, 0, -0.9, 0, { tint: '#cfc8ba', cell: lod === 0 ? 3 : lod === 1 ? 8 : 0 });
      m.box('concrete', w - 0.5, drop + 1.2, d - 0.5, 0, -drop - 1.2, 0, { tint: '#9d968a', cell: lod ? 0 : 4 });
      if (lod < 2) {
        // the cope: a heavy steel-edged kerb with rubber fenders hung down the face
        for (const [L, x, z, ry] of [[w, 0, d / 2, 0], [d, w / 2, 0, Math.PI / 2], [d, -w / 2, 0, -Math.PI / 2]] as const) m.at([x, 0, z], { ry }, () => {
          m.box('paint', L, 0.24, 0.35, 0, 0, -0.18, { tint: '#d8b13c', cell: lod ? 0 : 1.6 });
          if (ry === 0) for (let k = -L / 2 + 4; k < L / 2 - 2; k += 8) {
            m.box('matte', 0.9, Math.min(2.6, drop), 0.4, k, -Math.min(2.6, drop) - 0.1, 0.2, { tint: '#25282a' });
            if (lod === 0) for (const q of [-0.3, 0.3]) m.tube('rust', [[k + q, -0.1, 0.42], [k + q * 0.6, 0.05, 0.02]], 0.03, 5, { tint: '#b59a86' });
          }
        });
        // expansion joints
        if (lod === 0) for (let z = -d / 2 + 8; z < d / 2; z += 8) m.box('matte', w, 0.012, 0.05, 0, 0, z, { tint: '#6e685e', skip: 'YxXzZ' });
      }
    }
    if (rail.includes('l')) m.at([-w / 2 + RAIL_IN, 0, 0], { ry: -Math.PI / 2 }, () => railing(m, d, 0, 0, lod));
    if (rail.includes('r')) m.at([w / 2 - RAIL_IN, 0, 0], { ry: Math.PI / 2 }, () => railing(m, d, 0, 0, lod));
    if (rail.includes('e')) railing(m, w, 0, d / 2 - RAIL_IN, lod);
  },
};

/**
 * A ramp onto a deck, `mat` as the deck's: its top edge (+z) lies against the deck's back edge at y = 0 and its foot (-z)
 * goes into the ground `fall` lower, which the resolver measures. Without one a rider meets the deck as a step.
 */
export const ramp: Kit = {
  id: 'ramp',
  on: 'land', foundation: 99, clear: 0.4, range: [90, 260, 3400],
  size: (p) => ({ w: num(p, 'w', 5), d: num(p, 'd', 6), h: 0.3 }),
  ridden: (p) => (str(p, 'mat', 'timber') === 'timber' ? { surface: 'planks', mats: ['timber'] } : { surface: 'concrete', mats: ['concrete'] }),
  build(m, p, lod) {
    const w = num(p, 'w', 5), d = num(p, 'd', 6), fall = num(p, 'fall', 0.5), timber = str(p, 'mat', 'timber') === 'timber', rnd = seedP(p, 'ramp'), x = w / 2, e = d / 2, low = -fall - 1.2;
    const y = (z: number) => -fall * (0.5 - z / d), mat: MatId = timber ? 'timber' : 'concrete', edge = { tint: timber ? '#8d7d6a' : '#b7afa1', cell: lod ? 0 : 1.5 };
    m.weather({ patch: 0.6, streak: 0.5, toward: '#5a5344' }, num(p, 'seed', 1));
    const top = (z0: number, z1: number, tint: string, cell: number, uv: V2 = [0, 0]) => m.quad(mat, [-x, y(z1), z1], [x, y(z1), z1], [x, y(z0), z0], [-x, y(z0), z0], { tint, cell, uv });
    if (timber && lod === 0) { const n = Math.round(d / 0.2); for (let k = 0; k < n; k++) top(-e + (k * d) / n, -e + ((k + 1) * d) / n, rnd.pick(['#cbbfae', '#b9ab98', '#d6ccbd', '#a89a87']), 0, [k * 0.37, k * 0.19]); }
    else top(-e, e, timber ? '#bfb2a0' : '#cfc8ba', [3, 4, 0][lod]);
    m.quad(mat, [x, low, e], [x, low, -e], [x, -fall, -e], [x, 0, e], edge);
    m.quad(mat, [-x, low, -e], [-x, low, e], [-x, 0, e], [-x, -fall, -e], edge);
    m.quad(mat, [-x, low, e], [x, low, e], [x, 0, e], [-x, 0, e], edge);
    m.quad(mat, [x, low, -e], [-x, low, -e], [-x, -fall, -e], [x, -fall, -e], edge);
  },
};

/**
 * One bay of the seawall, L along x: the promenade's paving on the land side (-z), a battered concrete wall with a
 * rounded cope on the sea side (+z), stained to the tide line. Its top is the promenade at y = 0.
 */
export const seawall: Kit = {
  id: 'seawall',
  on: 'land', foundation: 3, clear: 0.4, range: [90, 260, 3400],
  size: (p) => ({ w: num(p, 'w', 8), d: 7.4, h: 1 }),
  solids: (p) => { const w = num(p, 'w', 8); return [solidAt(w, -3, 0, 7.35, 0, -0.075, { surface: 'concrete' }), solidAt(w, 0, 0.9, 0.6, 0, 3.3)]; },
  build(m, p, lod) {
    const w = num(p, 'w', 8), rnd = seedP(p, 'seawall');
    m.weather({ foot: 1, footH: 0.2, streak: 0.9, patch: 0.5, toward: '#4f5a45' }, num(p, 'seed', 1));
    m.quad('paving', [-w / 2, 0, 3], [w / 2, 0, 3], [w / 2, 0, -3.7], [-w / 2, 0, -3.7], { tint: '#d9cfbf', cell: lod ? 0 : 1.6 });
    m.box('concrete', w, 3.1, 0.3, 0, -3, -3.6, { tint: '#c4bcae', skip: 'YxX' }); // kerb, down to the land
    // the wall's section, swept along the bay
    const s: V2[] = [[3, 0], [3, 0.74], [3.06, 0.86], [3.2, 0.92], [3.4, 0.92], [3.54, 0.86], [3.6, 0.74], [3.62, 0.2], [3.95, -3]];
    for (let i = 0; i < s.length - 1; i++) {
      const [a, b] = [s[i], s[i + 1]];
      m.quad('concrete', [-w / 2, a[1], a[0]], [-w / 2, b[1], b[0]], [w / 2, b[1], b[0]], [w / 2, a[1], a[0]], { tint: '#cbc3b4', cell: lod ? 0 : 1.2, turn: true });
    }
    for (const q of [1, -1]) {
      const x = (q * w) / 2;
      for (let i = 1; i < s.length - 1; i++) {
        const f = (k: number): V3 => [x, s[k][1], s[k][0]];
        if (q > 0) m.tri('concrete', f(0), f(i), f(i + 1), { tint: '#b9b1a3' }); else m.tri('concrete', f(0), f(i + 1), f(i), { tint: '#b9b1a3' });
      }
    }
    if (lod) return;
    m.box('matte', 0.04, 3.7, 0.02, w / 2 - 0.02, -3, 3.64, { tint: '#5f594e' }); // construction joint
    if (rnd.chance(0.5)) { // a drain through the wall, with its stain
      m.cyl('rust', 0.12, 0.1, rnd.range(-2, 2), -0.6, 3.62, 8, { tint: '#a08a78' });
    }
    if (rnd.chance(0.35)) m.at([rnd.range(-2, 2), 0, 2.2], {}, () => bench(m));
    if (rnd.chance(0.3)) m.at([rnd.range(-3, 3), 0, -3.0], {}, () => { m.cyl('paint', 0.28, 0.85, 0, 0, 0, 12, { tint: '#2f5d5a' }); m.cyl('matte', 0.2, 0.02, 0, 0.85, 0, 12, { tint: '#1f2422' }); });
  },
};

/** a slatted timber bench on cast-iron ends, its back to -z */
export function bench(m: Kitting) {
  for (const s of [-0.75, 0.75]) {
    m.tube('steel', [[s, 0, 0.28], [s, 0.42, 0.24], [s, 0.44, -0.2], [s, 0.95, -0.36]], 0.03, 5, { tint: '#2f3a3a' });
    m.beam('steel', [s, 0.42, -0.18], [s, 0, -0.32], 0.05, { tint: '#2f3a3a' });
  }
  for (let k = 0; k < 4; k++) m.box('timber', 1.8, 0.035, 0.1, 0, 0.45, 0.24 - k * 0.13, { tint: '#c2a27c', skip: '', uv: [k, k] });
  for (let k = 0; k < 3; k++) m.box('timber', 1.8, 0.1, 0.03, 0, 0.56 + k * 0.14, -0.23 - k * 0.045, { tint: '#c2a27c', skip: '', uv: [k * 1.3, k] });
}

/** a shipping container, 20 or 40 ft: corrugated sides, corner posts and castings, locking bars on its doors (+z) */
function containerAt(m: Kitting, long: boolean, tint: string, lod: Lod, seed: number) {
  const L = long ? 12.19 : 6.06, W = 2.44, H = 2.59, t = 0.045;
  m.weather({ foot: 0.35, streak: 1, patch: 0.7, toward: '#7a4326', footH: 0.6 }, seed);
  if (lod === 0) {
    // the corrugation, as real folds: ribs every 0.28 m along the sides
    const n = Math.round((L - 0.3) / 0.28), step = (L - 0.3) / n;
    for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? Math.PI / 2 : -Math.PI / 2 }, () => {
      for (let i = 0; i < n; i++) {
        const x = -L / 2 + 0.15 + i * step, z = W / 2 - 0.02, a = step * 0.3, b = step * 0.5, c = step * 0.8;
        const strip = (x0: number, z0: number, x1: number, z1: number) => m.quad('paint', [x0, 0.16, z0], [x1, 0.16, z1], [x1, H - 0.1, z1], [x0, H - 0.1, z0], { tint, cell: 1.3 });
        strip(x, z, x + a, z); strip(x + a, z, x + b, z - t); strip(x + b, z - t, x + c, z - t); strip(x + c, z - t, x + step, z);
      }
    });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      m.box('paint', 0.16, H, 0.16, sx * (W / 2 - 0.08), 0, sz * (L / 2 - 0.08), { tint, shade: 0.9 });
      for (const y of [0, H - 0.12]) m.box('steel', 0.18, 0.12, 0.18, sx * (W / 2 - 0.08), y, sz * (L / 2 - 0.08), { tint: '#77706a', skip: '' });
    }
    for (const s of [-1, 1]) for (const y of [0, H - 0.13]) m.box('paint', 0.1, y ? 0.12 : 0.16, L, s * (W / 2 - 0.05), y, 0, { tint, shade: 0.85, skip: '' });
    m.quad('paint', [-W / 2, H - 0.02, L / 2], [W / 2, H - 0.02, L / 2], [W / 2, H - 0.02, -L / 2], [-W / 2, H - 0.02, -L / 2], { tint, cell: 1.5 });
    m.quad('paint', [W / 2 - 0.1, 0.1, -L / 2 + 0.05], [-W / 2 + 0.1, 0.1, -L / 2 + 0.05], [-W / 2 + 0.1, H - 0.1, -L / 2 + 0.05], [W / 2 - 0.1, H - 0.1, -L / 2 + 0.05], { tint, cell: 1.2 });
    // the doors
    const z = L / 2 - 0.05;
    m.quad('paint', [-W / 2 + 0.1, 0.1, z], [W / 2 - 0.1, 0.1, z], [W / 2 - 0.1, H - 0.1, z], [-W / 2 + 0.1, H - 0.1, z], { tint, cell: 1.2 });
    m.box('matte', 0.03, H - 0.25, 0.02, 0, 0.12, z + 0.01, { tint: '#1d1d1d' });
    for (const x of [-0.85, -0.35, 0.35, 0.85]) {
      m.cyl('steel', 0.022, H - 0.2, x, 0.1, z + 0.05, 6, { tint: '#b7b4ab' });
      m.box('steel', 0.3, 0.05, 0.05, x + (x < 0 ? 0.12 : -0.12), 1.05, z + 0.06, { tint: '#b7b4ab', skip: '' });
    }
    m.box('paint', 0.4, 0.28, 0.01, 0.6, 1.75, z + 0.01, { tint: '#e8e4da' });
  } else m.box('paint', W, H, L, 0, 0, 0, { tint, cell: lod === 1 ? 1.5 : 0 });
  m.weather(null);
}

/** a stack of containers, `high` of them, each its own colour, now and then set down a hand's breadth out of line */
export const containers: Kit = {
  id: 'containers',
  on: 'land', foundation: 0.35, clear: 2, instanced: true, range: [80, 240, 3400],
  size: (p) => ({ w: 2.6, d: flag(p, 'long', true) ? 12.3 : 6.2, h: 2.59 * num(p, 'high', 2) }),
  solids: (p) => { const s = containers.size(p); return solidBox(s.w, s.h, s.d, 'steel_deck'); },
  build(m, p, lod) {
    const rnd = seedP(p, 'containers'), n = num(p, 'high', 2), long = flag(p, 'long', true);
    for (let k = 0; k < n; k++) m.at([k ? rnd.range(-0.07, 0.07) : 0, k * 2.6, k ? rnd.range(-0.1, 0.1) : 0], { ry: rnd.chance(0.5) ? Math.PI : 0 }, () => containerAt(m, long, rnd.pick(COAST.containers), lod, num(p, 'seed', 1) * 7 + k));
    if (lod < 2) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m.box('timber', 0.35, 0.36, 0.35, x, -0.35, z * (long ? 5.8 : 2.8), { tint: '#8d7d6a' });
  },
};

/**
 * A ship-to-shore crane standing on its rails: +z is the sea. Two portal frames 16 m apart on bogies, the boom out over
 * the ship, its apex and stays, the machinery house, the trolley with its cab, and a box on the spreader.
 */
export const stscrane: Kit = {
  id: 'stscrane',
  on: 'land', foundation: 0.5, clear: 2, instanced: true, range: [160, 520, 6000],
  size: () => ({ w: 20, d: 21, h: 62 }),
  solids: () => [[-8, -8], [8, -8], [-8, 8], [8, 8]].map(([x, z]) => ({ half: [2.6, 1.6, 1] as V3, at: [x, 1.6, z] as V3 })),
  build(m, p, lod) {
    const tint = str(p, 'tint', '#2f6b8f'), G = 8, W = 8, H = 34, apex = 58, sea = 52, land = 20;
    m.weather({ foot: 0.5, footH: 6, streak: 0.9, patch: 0.5, toward: '#6e4a35' }, num(p, 'seed', 1));
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
      const x = sx * W, z = sz * G;
      if (lod === 0) for (let k = -2; k <= 2; k++) if (k) { // the bogie's wheels on the rail
        m.at([x + k * 1.1, 0.45, z], { ry: 0 }, () => m.tube('steel', [[0, 0, -0.16], [0, 0, 0.16]], 0.42, 12, { tint: '#55585a' }));
      }
      m.box('paint', 5.4, 1.1, 0.9, x, 0.6, z, { tint: '#d9a92f', cell: lod ? 0 : 1.2, skip: '' });
      if (lod === 0) for (let k = 0; k < 5; k++) m.box('matte', 0.35, 1.12, 0.92, x - 2.2 + k * 1.1, 0.59, z, { tint: '#26282a', rz: 0 });
      m.beam('paint', [x, 1.7, z], [x * 0.82, H, z], 1.25, { tint, cell: lod ? 0 : 2.5 });
    }
    for (const sz of [-1, 1]) {
      m.beam('paint', [-W, 11, sz * G], [W, 11, sz * G], 1.1, { tint, cell: lod ? 0 : 3 });
      m.beam('paint', [-W * 0.82, H - 0.6, sz * G], [W * 0.82, H - 0.6, sz * G], 1.3, { tint, cell: lod ? 0 : 3 });
      if (lod < 2) for (const sx of [-1, 1]) m.beam('paint', [sx * W * 0.95, 11.4, sz * G], [0, H - 1, sz * G], 0.45, { tint });
    }
    for (const sx of [-1, 1]) {
      m.beam('paint', [sx * W * 0.94, 12, -G], [sx * W * 0.94, 12, G], 0.95, { tint });
      m.beam('paint', [sx * W * 0.94, 12.4, -G], [sx * W * 0.84, H - 1, G], 0.5, { tint });
    }
    // the bridge and boom: twin box girders with walkways, 34 m up
    for (const s of [-1, 1]) {
      m.box('paint', 0.9, 1.7, sea + land + G * 2, s * 3.2, H, (sea - land) / 2, { tint, skip: '', cell: lod ? 0 : 4 });
      if (lod === 0) {
        m.box('steel', 0.9, 0.05, sea + land + G * 2, s * 4.2, H + 1.2, (sea - land) / 2, { tint: '#8a8e90', skip: '' });
        for (const y of [1.75, 2.25]) m.beam('paint', [s * 4.6, H + y, -land - G], [s * 4.6, H + y, sea + G], 0.05, { tint: '#e2c04a' });
        for (let z = -land - G; z <= sea + G; z += 3) m.box('paint', 0.05, 1.05, 0.05, s * 4.6, H + 1.2, z, { tint: '#e2c04a' });
      }
    }
    if (lod < 2) for (let z = -land - G + 1; z < sea + G; z += lod ? 12 : 6) m.box('paint', 6.4, 0.5, 0.5, 0, H + 0.6, z, { tint, skip: '' });
    // the apex frame and the stays that carry the boom
    for (const s of [-1, 1]) {
      m.beam('paint', [s * W * 0.82, H + 1, G], [s * 1.2, apex, G - 3], 0.85, { tint });
      m.beam('paint', [s * 3.2, H + 1.6, -G], [s * 1.2, apex, G - 3], 0.6, { tint });
      for (const z of [sea * 0.45, sea * 0.92]) m.beam('steel', [s * 1.2, apex - 0.3, G - 3], [s * 3.2, H + 1.7, z + G * 0.6], lod ? 0.22 : 0.16, { tint: '#6b6f70' });
      m.beam('steel', [s * 1.2, apex - 0.3, G - 3], [s * 3.2, H + 1.7, -land - G + 2], lod ? 0.22 : 0.16, { tint: '#6b6f70' });
    }
    m.beam('paint', [-1.4, apex, G - 3], [1.4, apex, G - 3], 0.9, { tint });
    m.box('paint', 7, 4.4, 11, 0, H + 1.7, -land + 1, { tint: '#d9d5c9', skip: '', cell: lod ? 0 : 2.5 });
    if (lod < 2) for (const s of [-1, 1]) m.at([s * 3.51, H + 3, -land + 1], { ry: (s * Math.PI) / 2 }, () => m.sign({ text: str(p, 'name', 'REDTAIL 1'), aspect: 5, bg: '#d9d5c9', fg: '#2a4a5c', style: 'board' }, 8, 1.6, 0, 0.9, 0));
    // the trolley, its cab, the hoist ropes and a box on the spreader
    const tz = num(p, 'trolley', 24), hang = num(p, 'hang', 14);
    m.box('paint', 5.4, 1, 5, 0, H - 1, tz, { tint: '#b9b5a9', skip: '' });
    m.box('paint', 2.2, 2.3, 2.4, 2.4, H - 3.4, tz + 1.6, { tint: '#e2ddcf', skip: '' });
    m.quad('glass', [1.4, H - 3.2, tz + 2.82], [3.4, H - 3.2, tz + 2.82], [3.4, H - 1.6, tz + 2.82], [1.4, H - 1.6, tz + 2.82]);
    for (const [x, z] of [[-1, -2], [1, -2], [-1, 2], [1, 2]]) m.beam('matte', [x, H - 1, tz + z], [x, H - hang, tz + z], lod ? 0.12 : 0.05, { tint: '#2b2d2e' });
    m.box('paint', 2.5, 0.5, 12.2, 0, H - hang - 0.5, tz, { tint: '#d9a92f', skip: '', ry: Math.PI / 2 });
    if (flag(p, 'load', true)) m.at([0, H - hang - 3.1, tz], { ry: Math.PI / 2 }, () => containerAt(m, true, '#a13a2b', lod === 0 ? 1 : lod, 5));
    if (lod === 0) { // the stair tower up one leg
      for (let k = 0; k < 13; k++) {
        const y = 1.8 + k * 2.4, f = k % 2 ? 1 : -1;
        m.beam('steel', [W + 1.2, y, -G + f * 1.2], [W + 1.2, y + 2.4, -G - f * 1.2], 0.12, { tint: '#8a8e90', h: 0.5 });
        m.box('steel', 1, 0.05, 1, W + 1.2, y + 2.4, -G - f * 1.4, { tint: '#8a8e90', skip: '' });
      }
    }
  },
};

/** a hull as a lofted skin: length along z (bow at +z), beam, depth below and height above the water at y = 0 */
function hull(m: Kitting, L: number, beam: number, below: number, above: number, tint: string, boot: string, lod: Lod, o: { sheer?: number; transom?: number; rake?: number; mat?: MatId } = {}) {
  const nu = lod === 0 ? 22 : lod === 1 ? 12 : 7, nv = lod === 0 ? 7 : 4, { sheer = 0.35, transom = 0.72, rake = 0.09, mat = 'paint' } = o;
  /** the half breadth at u (0 stern .. 1 bow) and v (0 keel .. 1 gunwale) */
  const half = (u: number, v: number) => {
    const fore = u > 0.55 ? Math.sqrt(Math.max(0, 1 - ((u - 0.55) / 0.45) ** 2)) : 1, aft = u < 0.25 ? transom + (1 - transom) * Math.sin((u / 0.25) * Math.PI / 2) : 1;
    const fill = Math.min(1, 0.25 + 1.05 * Math.sqrt(v)); // round bilges, a flared bow
    return (beam / 2) * Math.min(aft, fore ** (1.35 - 0.6 * v)) * fill;
  };
  const top = (u: number) => above * (1 + sheer * Math.max(0, u - 0.35) ** 2 * 2.4 + sheer * 0.25 * Math.max(0, 0.2 - u));
  const at = (u: number, v: number, s: number): V3 => {
    const y = -below + (below + top(u)) * v;
    return [s * half(u, v), y, -L / 2 + L * u + (u > 0.8 ? ((u - 0.8) / 0.2) * L * rake * (v - 0.55) : 0)];
  };
  const waterline = below / (below + above);
  for (const s of [1, -1]) for (const [v0, v1, c] of [[0, waterline * 1.12, boot], [waterline * 1.12, 1, tint]] as const) m.patch(mat, nu, nv, (a, v) => {
    const u = s > 0 ? 1 - a : a; // both sides face outward
    return at(u, v0 + (v1 - v0) * v, s);
  }, { tint: c });
  // the transom
  m.patch(mat, 2, nv, (a, v) => { const h = half(0, v); return [h - 2 * h * a, -below + (below + top(0)) * v, -L / 2]; }, { tint });
  return { half, top, at };
}

/** the ship at the berth: a lofted hull, hatches stacked with boxes, the bridge aft, masts, lines to the quay (-x side) */
export const ship: Kit = {
  id: 'ship',
  on: 'water', draft: 0.6, range: [220, 700, 9000],
  size: (p) => ({ w: num(p, 'beam', 22), d: num(p, 'L', 150), h: 34 }),
  solids: (p) => [{ half: [num(p, 'beam', 22) / 2, 6, num(p, 'L', 150) * 0.46], at: [0, 3, 0] }],
  build(m, p, lod) {
    const L = num(p, 'L', 150), B = num(p, 'beam', 22), rnd = seedP(p, 'ship'), tint = str(p, 'tint', '#23394d'), F = 7.5;
    m.weather({ foot: 0.8, footH: 3, streak: 1, patch: 0.5, toward: '#6e3f2a' }, num(p, 'seed', 1));
    const h = hull(m, L, B, 5, F, tint, '#8c3528', lod, { sheer: 0.5, transom: 0.86 });
    const nd = lod === 2 ? 6 : 16;
    m.patch('paint', 1, nd, (a, v) => { const w = h.half(v * 0.985, 1) - 0.1; return [w - 2 * w * a, h.top(v) - 1.1, -L / 2 + L * v * 0.985]; }, { tint: '#7c4a3a', normalOf: () => [0, 1, 0] });
    const deckY = F - 1.1;
    // boxes on the hatch covers, six bays between the bridge and the forecastle
    const bays = 6, z0 = -L * 0.19, dz = 13.4;
    for (let b = 0; b < bays; b++) {
      const z = z0 + b * dz;
      m.box('paint', B - 3.5, 1.4, dz - 0.8, 0, deckY, z, { tint: '#6d7577', skip: '' });
      const across = 7;
      for (let i = 0; i < across; i++) {
        const high = Math.max(0, Math.round(3.2 - Math.abs(b - 2.6) * 0.5 + rnd.range(-1, 1)));
        for (let k = 0; k < high; k++) m.at([(i - (across - 1) / 2) * 2.6, deckY + 1.45 + k * 2.62, z], {}, () => containerAt(m, true, rnd.pick(COAST.containers), lod === 0 ? 1 : 2, b * 31 + i * 7 + k));
      }
    }
    m.weather({ foot: 0, streak: 0.7, patch: 0.35, toward: '#7a5a40' }, 3);
    // the accommodation block and bridge, aft
    const az = -L * 0.36, white = '#e9e5da';
    m.box('paint', B - 5, 15, 11, 0, deckY, az, { tint: white, cell: lod ? 0 : 3 });
    m.box('paint', B + 1.5, 2.7, 6, 0, deckY + 15, az + 1.5, { tint: white, skip: '' });
    for (const s of [1, -1]) m.at([0, 0, az + 1.5], { ry: s > 0 ? 0 : Math.PI }, () => m.quad('glass', [-B / 2 - 0.4, deckY + 16.1, 3.03], [B / 2 + 0.4, deckY + 16.1, 3.03], [B / 2 + 0.4, deckY + 17.3, 3.03], [-B / 2 - 0.4, deckY + 17.3, 3.03]));
    if (lod < 2) for (let f = 0; f < 5; f++) for (const s of [1, -1]) m.at([0, deckY + 1.2 + f * 2.8, az], { ry: s > 0 ? 0 : Math.PI }, () => {
      for (let i = 0; i < 6; i++) m.quad('glass', [-6.6 + i * 2.4, 0, 5.53], [-5.7 + i * 2.4, 0, 5.53], [-5.7 + i * 2.4, 0.9, 5.53], [-6.6 + i * 2.4, 0.9, 5.53]);
      if (lod === 0) m.at([0, 1.5, 5.6], {}, () => railing(m, B - 5, 0, 0.6, 0, white, 2.4));
      if (lod === 0) m.box('paint', B - 5, 0.12, 1.2, 0, 1.4, 6.1, { tint: white, skip: '' });
    });
    m.box('paint', 5, 7, 6, 0, deckY + 11, az - 7.5, { tint: '#c04a35', skip: '' }); // funnel
    m.box('matte', 5.1, 1.4, 6.1, 0, deckY + 16.8, az - 7.5, { tint: '#22282b', skip: '' });
    m.beam('paint', [0, deckY + 17.7, az + 1], [0, deckY + 27, az + 1], 0.5, { tint: white });
    m.beam('paint', [0, F + 2, L * 0.44], [0, F + 14, L * 0.44], 0.45, { tint: white });
    if (lod < 2) {
      for (const s of [-1, 1]) {
        m.box('paint', 2.6, 2.2, 8, s * (B / 2 - 1.8), deckY + 6, az, { tint: '#df6a2d', skip: '' }); // lifeboats
        m.at([s * (h.half(0.93, 0.8) * 0.55 + 0.5), F * 0.72, L * 0.43], { ry: s * 1.15 }, () => m.sign({ text: str(p, 'name', 'REDTAIL EXPRESS'), aspect: 9, bg: tint, fg: '#efe9dc', style: 'board' }, 12, 1.33, 0, 0, 0.6));
      }
      for (const [z, q] of [[L * 0.42, 9], [L * 0.3, -14], [-L * 0.3, 14], [-L * 0.44, -9]]) sag(m, [-B / 2 + 1, deckY + 0.6, z], [-B / 2 - 3.2, num(p, 'quay', 2), z + q], 0.6, 0.07, '#c9c0a8');
    }
  },
};

/** a rope or cable hanging between two points */
export function sag(m: Kitting, a: V3, b: V3, drop: number, r: number, tint: string, mat: MatId = 'matte', n = 10, seg = 4) {
  m.tube(mat, Array.from({ length: n + 1 }, (_, i): V3 => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; }), r, seg, { tint, caps: false });
}

/**
 * Small craft, bow at +z, floating at y = 0 (or standing on its keel in a cradle: `ashore`). kind: skiff (open, an
 * outboard), trawler (wheelhouse, gantry, nets), sloop (a sailing yacht).
 */
export const boat: Kit = {
  id: 'boat',
  on: 'water', draft: 0.25, instanced: true, range: [70, 220, 3000],
  size: (p) => { const L = num(p, 'L', 9); return { w: L * (str(p, 'kind', 'trawler') === 'sloop' ? 0.31 : 0.36), d: L * 1.05, h: str(p, 'kind', 'trawler') === 'sloop' ? L * 1.3 : L * 0.6 }; },
  solids: (p) => { const s = boat.size(p); return [{ half: [s.w * 0.42, 0.8, s.d * 0.42], at: [0, 0.3, 0] }]; },
  build(m, p, lod) {
    const kind = str(p, 'kind', 'trawler'), L = num(p, 'L', 9), rnd = seedP(p, 'boat'), tint = str(p, 'tint', rnd.pick(COAST.hulls)), second = rnd.pick(['#f0ede4', '#1f4d74', '#b03a2e', '#e2b13c']);
    const B = L * (kind === 'sloop' ? 0.29 : 0.34), free = L * (kind === 'trawler' ? 0.13 : 0.09), below = L * 0.07;
    m.weather({ foot: 0.7, footH: 0.5, streak: 0.8, patch: 0.4, toward: '#6f5c43' }, num(p, 'seed', 1));
    const h = hull(m, L, B, below, free, tint, rnd.pick(['#7c2f27', '#24443f', '#25313a']), lod, { sheer: 1.1, transom: kind === 'sloop' ? 0.6 : 0.82, mat: 'gloss' });
    const y = kind === 'skiff' ? -below * 0.3 : free * 0.72;
    m.patch('timber', 1, lod === 2 ? 4 : 12, (a, v) => { const u = 0.02 + v * 0.93, w = h.half(u, 0.9) * 0.93; return [w - 2 * w * a, y + (h.top(u) - free) * 0.8, -L / 2 + L * u]; }, { tint: '#c9b79c', normalOf: () => [0, 1, 0], uvOf: (_u, _v, q) => [q[2], q[0]] });
    if (lod < 2) {
      // the gunwale, a painted rubbing strake
      for (const s of [1, -1]) {
        m.tube('paint', Array.from({ length: 13 }, (_, i): V3 => { const q = h.at(0.01 + (i / 12) * 0.97, 1, s); return [q[0], q[1], q[2]]; }), L * 0.007 + 0.02, 5, { tint: second });
        if (lod === 0) m.tube('paint', Array.from({ length: 13 }, (_, i): V3 => { const q = h.at(0.01 + (i / 12) * 0.95, 0.8, s); return [q[0] * 1.02, q[1], q[2]]; }), 0.035, 5, { tint: second });
      }
    }
    if (kind === 'skiff') {
      for (const u of [0.3, 0.6]) m.box('timber', h.half(u, 0.8) * 1.85, 0.05, 0.3, 0, free * 0.45, -L / 2 + L * u, { tint: '#b89f7f', skip: '' });
      m.box('matte', 0.34, 0.5, 0.5, 0, free * 0.8, -L / 2 - 0.12, { tint: '#2b3033', skip: '' });
      m.box('steel', 0.12, 0.9, 0.16, 0, -0.45, -L / 2 - 0.16, { tint: '#8b8f90', skip: '' });
      if (lod === 0) { crateAt(m, 0.1, y, L * 0.12, rnd); sag(m, [0, h.top(0.97), L * 0.46], [0.3, y + 0.05, L * 0.2], 0.1, 0.02, '#d8cfb4'); }
      return;
    }
    if (kind === 'sloop') {
      const mast = L * 1.18, mz = L * 0.08;
      m.box('gloss', B * 0.5, free * 0.6, L * 0.34, 0, y, L * 0.03, { tint: '#f3f0e8' });
      if (lod < 2) for (const s of [-1, 1]) m.at([s * B * 0.251, y + free * 0.28, L * 0.03], { ry: (s * Math.PI) / 2 }, () => m.quad('glass', [-L * 0.12, -0.08, 0.005], [L * 0.12, -0.08, 0.005], [L * 0.12, 0.09, 0.005], [-L * 0.12, 0.09, 0.005]));
      m.cyl('steel', 0.07, mast, 0, y, mz, lod ? 5 : 8, { tint: '#dcdcd6' });
      m.beam('steel', [0, y + 1.3, mz], [0, y + 1.25, mz - L * 0.42], 0.09, { tint: '#dcdcd6' });
      m.tube('canvas', [[0, y + 1.45, mz - 0.1], [0, y + 1.5, mz - L * 0.2], [0, y + 1.4, mz - L * 0.41]], (t) => 0.16 - 0.05 * t, 7, { tint: '#2d567c' }); // the furled main in its cover
      if (lod === 0) {
        for (const [x, z] of [[0, L * 0.48], [0, -L * 0.48], [B * 0.45, mz - 0.2], [-B * 0.45, mz - 0.2]]) m.beam('steel', [0, y + mast * 0.97, mz], [x, h.top(0.5) + 0.05, z], 0.015, { tint: '#9a9d9e' });
        m.box('steel', B * 0.5, 0.04, 0.05, 0, y + mast * 0.55, mz, { tint: '#dcdcd6', skip: '' });
      }
      return;
    }
    // the trawler: a wheelhouse forward of midships, a gantry aft with a net on its drum, booms, rigging, clutter
    const wz = L * 0.1, wh = L * 0.2, ww = B * 0.56, wl = L * 0.24;
    m.box('gloss', ww, wh, wl, 0, y, wz, { tint: '#f0ece1', cell: lod ? 0 : 1 });
    m.box('gloss', ww + 0.35, 0.09, wl + 0.45, 0, y + wh, wz, { tint: second, skip: '' });
    for (const s of [1, -1]) {
      m.at([0, y, wz], { ry: s > 0 ? 0 : Math.PI }, () => m.quad('glass', [-ww * 0.42, wh * 0.52, wl / 2 + 0.01], [ww * 0.42, wh * 0.52, wl / 2 + 0.01], [ww * 0.42, wh * 0.88, wl / 2 + 0.01], [-ww * 0.42, wh * 0.88, wl / 2 + 0.01]));
      m.at([0, y, wz], { ry: (s * Math.PI) / 2 }, () => m.quad('glass', [-wl * 0.38, wh * 0.52, ww / 2 + 0.01], [wl * 0.38, wh * 0.52, ww / 2 + 0.01], [wl * 0.38, wh * 0.86, ww / 2 + 0.01], [-wl * 0.38, wh * 0.86, ww / 2 + 0.01]));
    }
    const gz = -L * 0.34, gh = L * 0.34;
    for (const s of [-1, 1]) m.beam('paint', [s * B * 0.36, y, gz], [s * B * 0.3, y + gh, gz], 0.12, { tint: second });
    m.beam('paint', [-B * 0.34, y + gh, gz], [B * 0.34, y + gh, gz], 0.13, { tint: second });
    m.cyl('paint', 0.06, L * 0.42, 0, y + wh, wz - wl * 0.3, 6, { tint: '#f0ece1' });
    m.beam('paint', [0, y + wh + 0.4, wz - wl * 0.35], [0, y + gh * 1.15, gz - 0.5], 0.09, { tint: '#f0ece1' });
    if (lod) return;
    m.at([-B * 0.3, y + 0.55, gz + 0.5], { ry: Math.PI / 2 }, () => m.tube('net', [[0, 0, 0], [0, 0, B * 0.6]], 0.42, 12, { tint: '#3f7a6b' }));
    m.at([-B * 0.32, y + 0.55, gz + 0.5], { ry: Math.PI / 2 }, () => { for (const z of [0, B * 0.63]) m.tube('steel', [[0, 0, z - 0.02], [0, 0, z + 0.02]], 0.55, 14, { tint: '#6d6f6c' }); });
    for (const s of [-1, 1]) m.beam('steel', [0, y + wh + L * 0.4, wz - wl * 0.3], [s * B * 0.44, free, wz - wl * 0.6], 0.018, { tint: '#8d8f8e' });
    m.beam('steel', [0, y + wh + L * 0.4, wz - wl * 0.3], [0, h.top(0.97), L * 0.47], 0.018, { tint: '#8d8f8e' });
    for (let k = 0; k < 4; k++) m.at([rnd.range(-0.3, 0.3) * B, y, gz + L * rnd.range(0.12, 0.26)], {}, () => crateAt(m, 0, 0, 0, rnd));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const q = h.at(0.3 + k * 0.17, 0.75, s); m.at([q[0] + s * 0.12, q[1] - 0.2, q[2]], { ry: Math.PI / 2 }, () => ring(m, 0.26, 0.09, '#24282a')); }
    m.at([ww / 2 + 0.03, y + wh * 0.3, wz], { ry: 0 }, () => ring(m, 0.26, 0.05, '#df6a2d'));
    m.box('paint', 0.5, 0.08, 0.2, 0, y + wh + 0.35, wz + wl * 0.2, { tint: '#d9d6cc', skip: '' }); // radar
    m.cyl('paint', 0.06, 0.3, 0, y + wh + 0.08, wz + wl * 0.2, 6, { tint: '#d9d6cc' });
  },
};

/** a torus standing upright in the frame's x = 0 plane: tyres, lifebuoys */
export function ring(m: Kitting, R: number, r: number, tint: string, mat: MatId = 'matte') {
  m.patch(mat, 14, 6, (u, v) => { const a = u * Math.PI * 2, b = -v * Math.PI * 2, k = R + r * Math.cos(b); return [r * Math.sin(b), k * Math.sin(a), k * Math.cos(a)]; }, { tint });
}
function crateAt(m: Kitting, x: number, y: number, z: number, rnd: Random) {
  const tint = rnd.pick(['#2f6f8f', '#c9c4b4', '#b8483c', '#d8b13c']);
  m.at([x, y, z], { ry: rnd.range(-0.5, 0.5) }, () => { m.box('paint', 0.75, 0.28, 0.5, 0, 0, 0, { tint, skip: 'Yy' }); m.box('paint', 0.7, 0.02, 0.45, 0, 0.05, 0, { tint, shade: 0.5 }); });
}

/** a boat out of the water on a steel cradle, or on trestles, for the boatyard */
export const cradled: Kit = {
  id: 'cradled',
  on: 'land', foundation: 0.8, clear: 1, instanced: true, range: [70, 220, 2600],
  size: (p) => { const s = boat.size(p); return { w: s.w + 0.8, d: s.d, h: s.h + 1.6 }; },
  solids: (p) => { const s = boat.size(p); return solidBox(s.w, 2.4, s.d); },
  build(m, p, lod) {
    const L = num(p, 'L', 9), y = 0.75 + L * 0.07, B = boat.size(p).w;
    m.at([0, y, 0], {}, () => boat.build(m, p, lod));
    if (lod === 2) return;
    for (const z of [-L * 0.27, L * 0.18]) {
      m.box('rust', B + 0.5, 0.18, 0.2, 0, 0.12, z, { tint: '#b99a86', skip: '' });
      for (const s of [-1, 1]) {
        m.beam('rust', [s * (B / 2 + 0.15), 0.2, z], [s * B * 0.42, y + 0.1, z], 0.11, { tint: '#b99a86' });
        m.beam('rust', [s * B * 0.2, 0.2, z], [s * B * 0.42, y + 0.05, z], 0.08, { tint: '#b99a86' });
      }
      // blocks under the keel and both rails, down to the ground where the yard falls away
      m.box('timber', 0.4, y - L * 0.07 - 0.02 + 0.8, 0.35, 0, -0.8, z, { tint: '#9c8a72' });
      for (const s of [-1, 1]) m.box('timber', 0.34, 0.8, 0.5, s * (B / 2 + 0.1), -0.8, z, { tint: '#8f7d66' });
    }
    for (const s of [-1, 1]) m.box('rust', 0.16, 0.16, L * 0.55, s * (B / 2 + 0.1), 0, -L * 0.05, { tint: '#b99a86', skip: '' });
  },
};

/** the boatyard's travel lift: a blue four-legged gantry on tyres with slings */
export const travellift: Kit = {
  id: 'travellift',
  on: 'land', foundation: 0.4, clear: 1, range: [100, 300, 2600],
  size: () => ({ w: 7, d: 9, h: 8 }),
  // its four legs on their pairs of tyres, and the beams low between them, front to back
  solids: () => [...[[-3, -3.6], [3, -3.6], [-3, 3.6], [3, 3.6]].flatMap(([x, z]) => [solidAt(0.5, 0, 7, 0.5, x, z), solidAt(0.44, 0, 1.1, 2, x, z)]), ...[-3, 3].map((x) => solidAt(0.35, 1.32, 1.68, 6, x))],
  build(m, p, lod) {
    const t = str(p, 'tint', '#2a6fa8');
    m.weather({ foot: 0.6, footH: 2, streak: 0.8, patch: 0.4, toward: '#6e4a35' }, num(p, 'seed', 1));
    for (const x of [-3, 3]) {
      for (const z of [-3.6, 3.6]) {
        m.box('paint', 0.42, 6.4, 0.42, x, 0.9, z, { tint: t, cell: lod ? 0 : 1.2 });
        for (const q of lod ? [0] : [-0.45, 0.45]) m.at([x, 0.55, z + q], {}, () => { m.tube('matte', [[-0.2, 0, 0], [0.2, 0, 0]], 0.55, lod ? 8 : 14, { tint: '#24282a' }); m.tube('steel', [[-0.22, 0, 0], [0.22, 0, 0]], 0.22, 8, { tint: '#b7b4ab' }); });
      }
      m.beam('paint', [x, 7.2, -4.2], [x, 7.2, 4.2], 0.5, { tint: t });
      m.beam('paint', [x, 1.5, -3.6], [x, 1.5, 3.6], 0.35, { tint: t });
    }
    m.beam('paint', [-3, 7.4, -3.6], [3, 7.4, -3.6], 0.5, { tint: t });
    if (lod === 2) return;
    for (const z of [-1.8, 1.8]) { for (const x of [-1.6, 1.6]) m.beam('matte', [x * 1.8, 7, z], [x, 2.4, z], 0.06, { tint: '#d9c25a' }); sag(m, [-1.6, 2.4, z], [1.6, 2.4, z], 0.9, 0.05, '#d9c25a'); }
    m.box('paint', 1.1, 1.4, 1.4, 3.1, 1.7, 0.6, { tint: '#e2ddcf', skip: '' });
  },
};

/** the wagon itself, its wheels' rims at y = 0.45 */
function wagonBody(m: Kitting, p: Params, lod: Lod, flat: boolean, tint: string, L: number) {
  for (const z of [-4.8, 4.8]) {
    m.box('steel', 2.1, 0.35, 2.6, 0, 0.75, z, { tint: '#3a3d3e', skip: '' });
    for (const dz of [-0.9, 0.9]) for (const s of [-0.72, 0.72]) m.at([s, 0.88, z + dz], {}, () => m.tube('steel', [[-0.07, 0, 0], [0.07, 0, 0]], 0.43, lod ? 8 : 14, { tint: '#5d5651' }));
  }
  m.box('paint', 2.9, 0.35, L, 0, 1.15, 0, { tint: '#3f4445', skip: '' });
  if (flat) return void m.at([0, 1.52, 0], {}, () => containerAt(m, true, str(p, 'box', '#24507a'), lod, num(p, 'seed', 1)));
  m.box('paint', 2.9, 2.75, L - 0.3, 0, 1.5, 0, { tint, cell: lod ? 0 : 1.4 });
  m.quad('steel', [-1.6, 4.25, 7], [0, 4.55, 7], [0, 4.55, -7], [-1.6, 4.25, -7], { tint: '#8c8b86' });
  m.quad('steel', [0, 4.55, 7], [1.6, 4.25, 7], [1.6, 4.25, -7], [0, 4.55, -7], { tint: '#8c8b86' });
  if (lod) return;
  for (const s of [1, -1]) m.at([0, 1.5, 0], { ry: (s * Math.PI) / 2 }, () => {
    for (let x = -6.6; x <= 6.6; x += 0.94) m.box('paint', 0.08, 2.7, 0.06, x, 0, 1.47, { tint, shade: 0.8 });
    m.box('paint', 2.6, 2.5, 0.08, 0.6, 0.05, 1.5, { tint, shade: 1.1 });
    for (const y of [0, 2.6]) m.box('steel', 6, 0.08, 0.12, 1, y, 1.5, { tint: '#5d5a55', skip: '' });
    m.sign({ text: `RCF ${4100 + (num(p, 'seed', 1) * 37) % 900}`, sub: 'REDTAIL COUNTY FREIGHT', aspect: 3.5, bg: tint, fg: '#e9e2d0', style: 'poster', px: 64 }, 2.6, 0.74, -3.8, 1.9, 1.5);
  });
}

/** a freight wagon, standing on a `track` (its wheels at y = 0, along z): a boxcar, or a flat with a container */
export const wagon: Kit = {
  id: 'wagon',
  on: 'land', foundation: 0.8, clear: 1.2, tilt: true, range: [90, 260, 3000],
  size: () => ({ w: 3.2, d: 15.4, h: 4.6 }),
  solids: () => [{ half: [1.5, 2.1, 7], at: [0, 2.1, 0] }],
  build(m, p, lod) {
    const flat = flag(p, 'flat'), tint = str(p, 'tint', flat ? '#6a6f70' : '#7d3b2e'), L = 14;
    m.weather({ foot: 0.6, footH: 1.5, streak: 1, patch: 0.7, toward: '#5e3e2c' }, num(p, 'seed', 1));
    m.at([0, -0.45, 0], {}, () => wagonBody(m, p, lod, flat, tint, L));
  },
};

/** a length of siding along z, laid on the ground: rails on sleepers in a low bank of ballast; its lift is the rail heads' height */
export const track: Kit = {
  id: 'track',
  on: 'land', foundation: 1.2, clear: 1.2, ghost: true, drape: true, lift: 0.3, range: [60, 180, 900],
  size: (p) => ({ w: 3, d: num(p, 'd', 15.4), h: 0.1 }),
  ridden: () => ({ surface: 'ballast', mats: ['rock'] }),
  build(m, p, lod) {
    const d = num(p, 'd', 15.4), rnd = seedP(p, 'track');
    m.weather({ patch: 0.6, toward: '#5a4a3a' }, num(p, 'seed', 1));
    const top = 0.13, foot = -0.8, cell = [1.4, 4, 8][lod];
    m.quad('rock', [-1.35, top, d / 2], [1.35, top, d / 2], [1.35, top, -d / 2], [-1.35, top, -d / 2], { tint: '#b9ab98', cell });
    for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => m.quad('rock', [1.35, top, d / 2], [2.3, foot, d / 2], [2.3, foot, -d / 2], [1.35, top, -d / 2], { tint: '#a89a87', cell }));
    if (lod < 2) for (let z = -d / 2 + 0.35; z < d / 2; z += 0.7) m.box('timber', 2.5, 0.15, 0.24, rnd.range(-0.03, 0.03), 0.03, z, { tint: '#6d5c4a', ry: rnd.range(-0.02, 0.02), skip: lod ? 'YxX' : 'Y' });
    for (const s of [-1, 1]) { m.box('rust', 0.07, 0.15, d, s * 0.75, 0.15, 0, { tint: '#8d6a55', cell }); if (lod === 0) m.box('steel', 0.055, 0.006, d, s * 0.75, 0.3, 0, { tint: '#b9b2aa', cell, skip: 'YxXzZ' }); }
  },
};

/** an upright prism of eight sides, `r` from its middle to each: four boxes across each other */
const octagon = (r: number, y0: number, y1: number) => [0, 1, 2, 3].map((k) => solidAt(r * 2 * Math.tan(Math.PI / 8), y0, y1, r * 2, 0, 0, { ry: (k * Math.PI) / 4 }));

/** Saltmarsh Light: a tapered masonry tower with painted bands, its gallery, the lantern room and its dome */
export const lighthouse: Kit = {
  id: 'lighthouse',
  on: 'land', foundation: 2.5, clear: 6, range: [220, 800, 12000],
  size: () => ({ w: 13, d: 13, h: 38 }),
  // the plinth, the tower in three lengths, the door's surround and the steps up to it
  solids: () => [...octagon(5.95, -2.5, 0.7), ...octagon(4.15, 0.7, 3), ...octagon(3.6, 3, 12), ...octagon(2.6, 12, 30), solidAt(2.2, 0.6, 3.6, 0.7, 0, 4.55), ...[0, 1, 2, 3].map((k) => solidAt(2.6, 0, 0.18 * (4 - k), 0.4, 0, 6.2 + k * 0.4))],
  build(m, p, lod) {
    const H = 29, seg = lod === 0 ? 28 : lod === 1 ? 18 : 12, r = (t: number) => 4.3 - 1.7 * t + 0.35 * Math.max(0, 1 - t * 8), band = str(p, 'tint', '#a8372c');
    m.weather({ foot: 0.7, footH: 3, streak: 0.8, patch: 0.45, toward: '#6f6250' }, num(p, 'seed', 1));
    m.cyl('stone', 6.4, 3.2, 0, -2.5, 0, seg, { rTop: 6.1 });
    const bands = 7;
    for (let b = 0; b < bands; b++) {
      const [t0, t1] = [b / bands, (b + 1) / bands];
      m.patch('stucco', seg, lod ? 1 : 4, (u, v) => { const a = -u * Math.PI * 2, t = t0 + (t1 - t0) * v; return [Math.cos(a) * r(t), 0.6 + H * t, Math.sin(a) * r(t)]; }, { tint: b % 2 ? band : '#f3efe4', uvOf: (u, v) => [u * 22, (t0 + (t1 - t0) * v) * H], normalOf: (q, n) => { const k = Math.hypot(q[0], q[2]) || 1; return [q[0] / k, Math.max(0, n[1]), q[2] / k]; } });
    }
    const y = 0.6 + H;
    m.cyl('concrete', 3.0, 0.7, 0, y - 0.6, 0, seg, { rTop: 3.9, tint: '#e6e0d2' });
    m.cyl('concrete', 3.9, 0.18, 0, y + 0.1, 0, seg, { tint: '#d9d2c3' });
    m.cyl('paint', 2.05, 0.9, 0, y + 0.28, 0, seg, { tint: band });
    m.cyl('glass', 1.85, 2.4, 0, y + 1.18, 0, 12, { caps: false });
    m.cyl('lamp', 0.55, 1.4, 0, y + 1.6, 0, 10);
    m.patch('paint', seg, 5, (u, v) => { const a = -u * Math.PI * 2, b = (v * Math.PI) / 2, R = 2.4 * Math.cos(b); return [Math.cos(a) * R, y + 3.55 + 1.5 * Math.sin(b), Math.sin(a) * R]; }, { tint: '#3b4448' });
    m.cyl('paint', 0.18, 1.6, 0, y + 5, 0, 8, { tint: '#3b4448', rTop: 0.02 });
    if (lod === 2) return;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, b = ((k + 1) / 16) * Math.PI * 2, R = 3.75;
      m.box('paint', 0.06, 1.1, 0.06, Math.cos(a) * R, y + 0.28, Math.sin(a) * R, { tint: '#2f3a3d' });
      for (const h of [0.6, 1.1]) m.beam('paint', [Math.cos(a) * R, y + 0.28 + h, Math.sin(a) * R], [Math.cos(b) * R, y + 0.28 + h, Math.sin(b) * R], 0.045, { tint: '#2f3a3d' });
    }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; m.box('paint', 0.08, 2.4, 0.08, Math.cos(a) * 1.9, y + 1.18, Math.sin(a) * 1.9, { tint: '#3b4448' }); }
    for (let k = 0; k < 5; k++) { // slit windows climbing the stair
      const a = 0.6 + k * 1.15, t = 0.12 + k * 0.18, R = r(t);
      m.at([Math.sin(a) * (R - 0.04), 0.6 + H * t, Math.cos(a) * (R - 0.04)], { ry: a }, () => { m.box('concrete', 1.1, 1.7, 0.24, 0, -0.1, 0, { tint: '#e6e0d2' }); m.quad('glass', [-0.35, 0.05, 0.125], [0.35, 0.05, 0.125], [0.35, 1.45, 0.125], [-0.35, 1.45, 0.125]); });
    }
    m.at([0, 0.6, r(0.03)], {}, () => { m.box('concrete', 2.2, 3, 0.7, 0, 0, 0, { tint: '#e6e0d2' }); m.quad('paint', [-0.6, 0.02, 0.36], [0.6, 0.02, 0.36], [0.6, 2.3, 0.36], [-0.6, 2.3, 0.36], { tint: '#274a6d' }); });
    for (let k = 0; k < 4; k++) m.box('stone', 2.6, 0.18 * (4 - k), 0.4, 0, 0, 6.2 + k * 0.4, {});
  },
};

/** the Kings' Boathouse: a tall boarded hall on the seawall with its great doors to the water, a clubroom loft over the
 * forecourt, a slipway, the club's blue on everything; `name` and `sub` are what its boards say */
export const boathouse: Kit = {
  id: 'boathouse',
  on: 'land', foundation: 3, clear: 4, range: [110, 320, 4000],
  size: () => ({ w: 21, d: 25, h: 14 }),
  // the hall and the posts under the loft's balcony
  solids: () => [solidAt(20, -0.6, 12, 24), ...[-9, -3, 3, 9].map((x) => solidAt(0.24, 0, 4.5, 0.24, x, -13.8))],
  build(m, p, lod) {
    const rnd = seedP(p, 'boathouse'), w = 20, d = 24, h = 7.6, blue = str(p, 'tint', '#2f5f9e');
    m.weather({ foot: 0.9, footH: 1.8, streak: 0.7, patch: 0.6, toward: '#5d5646' }, num(p, 'seed', 1));
    const look: WallLook = { mat: 'boards', tint: '#5f84a6', trim: '#efe9da', door: blue, glassBars: [3, 3] };
    block(m, {
      w, d, h, look, foundation: 3,
      front: [{ kind: 'roller', x: -4.6, y: 0.1, w: 6.4, h: 5.6 }, { kind: 'roller', x: 4.6, y: 0.1, w: 6.4, h: 5.6 }],
      back: [{ kind: 'roller', x: 0, y: 0.1, w: 5, h: 4.2 }, { kind: 'door', x: -6.6, y: 0.12, w: 1.2, h: 2.3 }, { kind: 'window', x: 6.4, y: 1.2, w: 2.4, h: 1.7, lit: true }, ...windows(w, 5, 5.1, 1.6, 1.5, { lit: true })],
      left: [...windows(d, 5, 1.6, 1.8, 1.8), ...windows(d, 5, 5.1, 1.6, 1.4)], right: [...windows(d, 5, 1.6, 1.8, 1.8), ...windows(d, 5, 5.1, 1.6, 1.4)],
      roof: { kind: 'gable-z', mat: 'slate', tint: '#ffffff', pitch: 0.58, over: 0.7 },
    }, lod, rnd);
    const apex = h + (w / 2) * 0.58;
    for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => m.sign({ text: str(p, 'name', 'DOCKSIDE KINGS'), sub: str(p, 'sub', 'SALTMARSH POINT'), aspect: 5.5, bg: '#1c2f4a', fg: '#e8e2d0', border: '#e8e2d0', style: 'board' }, 8.8, 1.6, 0, h + 1.3, d / 2 + 0.08));
    if (lod === 2) return;
    // the hoist beam over the water doors, a balcony on the loft, banners, a flag
    m.beam('timber', [0, apex - 1.4, d / 2 - 1], [0, apex - 1.4, d / 2 + 2.2], 0.32, { tint: '#8c7a62' });
    m.beam('matte', [0, apex - 1.6, d / 2 + 1.9], [0, 3, d / 2 + 1.9], 0.05, { tint: '#2b2d2e' });
    m.at([0, 0, 0], { ry: Math.PI }, () => {
      m.box('timber', w - 2, 0.2, 2, 0, 4.45, d / 2 + 1, { tint: '#a5937b', skip: '' });
      m.at([0, 4.65, d / 2 + 1.9], {}, () => railing(m, w - 2, 0, 0, lod, '#efe9da'));
      for (const x of [-9, -3, 3, 9]) { m.box('timber', 0.24, 4.5, 0.24, x, 0, d / 2 + 1.8, { tint: '#94836d' }); if (lod === 0) m.beam('timber', [x, 3.4, d / 2 + 1.8], [x, 4.4, d / 2 + 0.6], 0.14, { tint: '#94836d' }); }
      for (const x of [-7.5, 7.5]) m.quad('canvas', [x - 0.55, 2.0, d / 2 + 0.12], [x + 0.55, 2.0, d / 2 + 0.12], [x + 0.55, 4.3, d / 2 + 0.12], [x - 0.55, 4.3, d / 2 + 0.12], { tint: blue, uvs: [[0, 0], [0.12, 0], [0.12, 1], [0, 1]] });
    });
    m.cyl('paint', 0.07, 5, 0, apex + 0.1, -d / 2 + 0.5, 6, { tint: '#efe9da', rTop: 0.03 });
    m.patch('canvas', 6, 2, (u, v) => [0.05 + u * 1.9, apex + 3.7 + v * 1.2 - u * 0.15, -d / 2 + 0.5 + Math.sin(u * 5) * 0.14 * u], { tint: blue, uvOf: () => [0.05, 0.5] });
    if (lod === 0) for (let k = 0; k < 9; k++) m.at([-w / 2 - 0.12, 1.1 + (k % 3) * 0.85, -9 + Math.floor(k / 3) * 9], {}, () => ring(m, 0.33, 0.12, '#24282a')); // tyres hung along the wall as fenders
  },
};

/** a fort wall as its seed has it: its height at each joint along it, and the stones fallen at its foot where it is broken */
function ruins(p: Params) {
  const rnd = seedP(p, 'fortwall'), w = num(p, 'w', 12), ruin = num(p, 'ruin', 0.3), n = Math.max(3, Math.round(w / 1.5));
  const H = Array.from({ length: n + 1 }, (_, i) => 4.6 * (1 - ruin * Math.max(0, Math.sin((i / n) * 5 + num(p, 'seed', 1))) * rnd.range(0.7, 1))), stones: { w: number; h: number; d: number; x: number; z: number; ry: number; rx: number }[] = [];
  for (let i = 0; i < n; i++) if (Math.min(H[i], H[i + 1]) < 3.6) for (let k = 0; k < 2; k++) stones.push({ w: rnd.range(0.4, 0.9), h: rnd.range(0.3, 0.6), d: rnd.range(0.4, 0.8), x: rnd.range(-w / 2 + (i * w) / n, -w / 2 + ((i + 1) * w) / n), z: 2.3 + rnd.range(0, 0.7), ry: rnd.range(0, 3), rx: rnd.range(-0.2, 0.2) });
  return { w, n, H, stones };
}

/** a run of the old fort's wall along x: battered stone with a parapet cut by embrasures, broken where `ruin` says */
export const fortwall: Kit = {
  id: 'fortwall',
  on: 'land', foundation: 3, clear: 3, range: [110, 320, 4000],
  size: (p) => ({ w: num(p, 'w', 12), d: 4.2, h: 6 }),
  solids: (p) => { const { w, n, H, stones } = ruins(p); return [...Array.from({ length: n }, (_, i) => solidAt(w / n, -3, (H[i] + H[i + 1]) / 2, 3.4, -w / 2 + ((i + 0.5) * w) / n)), ...stones.map((s) => solidAt(s.w, -0.1, s.h - 0.1, s.d, s.x, s.z, { ry: s.ry }))]; },
  build(m, p, lod) {
    const { w, n, H, stones } = ruins(p);
    m.weather({ foot: 0.8, footH: 1.6, streak: 0.7, patch: 0.7, toward: '#55603f' }, num(p, 'seed', 1));
    for (let i = 0; i < n; i++) {
      const [x0, x1] = [-w / 2 + (i * w) / n, -w / 2 + ((i + 1) * w) / n], [a, b] = [H[i], H[i + 1]], o = { cell: lod ? 0 : 1.4 };
      m.quad('stone', [x0, -3, 2.1], [x1, -3, 2.1], [x1, b, 1.4], [x0, a, 1.4], o);
      m.quad('stone', [x1, -3, -1.9], [x0, -3, -1.9], [x0, a, -1.5], [x1, b, -1.5], o);
      m.quad('stone', [x0, a, 1.4], [x1, b, 1.4], [x1, b, -1.5], [x0, a, -1.5], o);
      if (i % 2 === 0 && Math.min(a, b) > 4.1) m.box('stone', x1 - x0, 0.95, 0.9, (x0 + x1) / 2, Math.min(a, b) - 0.1, 0.9, {});
    }
    if (lod === 0) for (const s of stones) m.box('stone', s.w, s.h, s.d, s.x, -0.1, s.z, { ry: s.ry, rx: s.rx });
    for (const q of [1, -1]) {
      const x = (q * w) / 2, t = q > 0 ? H[n] : H[0], c: [V3, V3, V3, V3] = q > 0 ? [[x, -3, 2.1], [x, -3, -1.9], [x, t, -1.5], [x, t, 1.4]] : [[x, -3, -1.9], [x, -3, 2.1], [x, t, 1.4], [x, t, -1.5]];
      m.quad('stone', ...c, {});
    }
  },
};

/** a mooring bollard, a quay's furniture */
export const bollard: Kit = {
  id: 'bollard',
  on: 'land', foundation: 0.4, instanced: true, range: [50, 120, 320],
  size: () => ({ w: 0.7, d: 0.7, h: 0.7 }),
  solids: () => solidBox(0.5, 0.6, 0.5),
  build(m, p, lod) {
    m.weather({ foot: 0.6, footH: 0.4, patch: 0.6, toward: '#7a4a30' }, num(p, 'seed', 1));
    m.cyl('paint', 0.34, 0.08, 0, 0, 0, lod ? 8 : 16, { tint: '#2b3033' });
    m.tube('paint', [[0, 0.05, 0], [0, 0.3, 0], [0, 0.46, 0], [0, 0.56, 0], [0, 0.62, 0]], (t) => [0.22, 0.17, 0.2, 0.29, 0.2][Math.round(t * 4)], lod ? 8 : 16, { tint: '#2b3033' });
  },
};

export const HARBOUR: Kit[] = [deck, ramp, seawall, containers, stscrane, ship, boat, cradled, travellift, wagon, track, lighthouse, boathouse, fortwall, bollard];
