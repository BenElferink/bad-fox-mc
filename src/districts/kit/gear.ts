// The scanned things and plants (kit/closeups.ts) as kits: what a layout places, and what is drawn of them in code
// beyond the distance their models are drawn to, or everywhere while a model isn't there. Same size, same place.
import { GEAR, WILD, type Thing } from './closeups';
import { solidBox, str, num, type Kit, type Kitting, type Lod, type Params } from './kit';
import { tussock } from './plants';
import { Random, seedOf } from './shape';

const FAR = 200;
const seedP = (p: Params, kit: string) => new Random(seedOf(kit) + num(p, 'seed', 1) * 101);
const thing = (all: Record<string, Thing>, p: Params, first: string): [string, Thing] => {
  const id = str(p, 'model', first), t = all[id];
  if (!t) throw new Error(`no model "${id}": ${Object.keys(all).join(', ')}`);
  return [id, t];
};
const common = (all: Record<string, Thing>, first: string) => ({
  size: (p: Params) => { const [w, d, h] = thing(all, p, first)[1].size; return { w, d, h }; },
  // (only what is seen from afar has a third level; the rest keep their second until they are gone)
  rangeOf: (p: Params): [number, number, number] => { const { near, far } = thing(all, p, first)[1]; return [near, all === WILD && far >= FAR ? near + (far - near) * 0.6 : far - 1, far]; },
  // (a file that holds one thing: seeds would only make copies of it, each with meshes of its own)
  single: (p: Params) => !thing(all, p, first)[1].split,
  closeup: (p: Params) => { const [model, t] = thing(all, p, first); return { model, ...(t.split ? { piece: num(p, 'seed', 1) - 1 } : {}) }; },
});
const DROP = 0.08; // they reach a little into the ground, so none hovers on a slope

const SHAPES: Record<string, (m: Kitting, w: number, d: number, h: number, near: boolean, rnd: Random) => void> = {
  ocean_buoy(m, w, _d, h, near) {
    const s = near ? 14 : 8;
    m.cyl('paint', w * 0.46, h * 0.26 + DROP, 0, -DROP, 0, s, { tint: '#b4472e' });
    m.cyl('paint', w * 0.4, h * 0.1, 0, h * 0.26, 0, s, { tint: '#b4472e', rTop: w * 0.2 });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m.beam('paint', [x * w * 0.26, h * 0.3, z * w * 0.26], [x * w * 0.09, h * 0.86, z * w * 0.09], 0.05, { tint: '#b4472e' });
    m.cyl('paint', w * 0.13, h * 0.13, 0, h * 0.85, 0, s, { tint: '#d8cdb8' });
  },
  hand_truck(m, w, d, h, near) {
    const z = -d * 0.12;
    for (const x of [-w * 0.32, w * 0.32]) {
      m.beam('paint', [x, 0.06, z + 0.08], [x, h - 0.02, z - 0.16], 0.035, { tint: '#8f3a2c' });
      m.tube('matte', [[x * 1.12 - 0.035, 0.13, z - 0.06], [x * 1.12 + 0.035, 0.13, z - 0.06]], 0.13, near ? 12 : 7, { tint: '#1d2021' });
    }
    for (const t of near ? [0.25, 0.5, 0.75, 0.98] : [0.5, 0.98]) m.box('paint', w * 0.64, 0.035, 0.03, 0, h * t - 0.03, z + 0.08 - 0.24 * t, { tint: '#8f3a2c', skip: '' });
    m.box('steel', w * 0.8, 0.02 + DROP, d * 0.4, 0, -DROP, z + 0.08 + d * 0.2, { tint: '#7d8284' });
  },
  plastic_crate_03(m, w, d, h, near) {
    const t = { tint: '#3d6d86', skip: '' }, e = 0.02;
    m.box('matte', w, 0.02 + 0.02, d, 0, -0.02, 0, t);
    for (const s of [-1, 1]) { m.box('matte', w, h, e, 0, 0, s * (d - e) / 2, t); m.box('matte', e, h, d, s * (w - e) / 2, 0, 0, t); }
    if (near) for (const s of [-1, 1]) m.box('matte', w + 0.02, 0.03, 0.03, 0, h - 0.035, s * d / 2, t);
  },
  wooden_crate_02(m, w, d, h, near) {
    m.box('timber', w - 0.03, h - 0.02 + DROP, d - 0.03, 0, -DROP, 0, { tint: '#a58c69' });
    if (near) for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) for (const s of [-1, 1]) m.box('timber', 0.08, h, 0.02, x, 0, s * (d / 2 - 0.005), { tint: '#8f7859', skip: '' });
  },
  wooden_barrels_01(m, w, _d, h, near) {
    const R = w / 2;
    m.tube('timber', [0, 0.25, 0.5, 0.75, 1].map((t) => [0, -DROP + (h + DROP) * t, 0]), (t) => R * (0.8 + 0.2 * Math.sin(Math.PI * t)), near ? 16 : 8, { tint: '#8d6f4d' });
    if (near) for (const [y, k] of [[0.12, 0.88], [0.34, 0.985], [0.64, 0.985], [0.86, 0.88]]) m.cyl('rust', R * k + 0.008, 0.045, 0, h * y, 0, 16, { tint: '#6d6660' });
  },
  outdoor_table_chair_set_01(m, w, d, h, near) {
    const t = { tint: '#4a5558', skip: '' };
    m.cyl('paint', w * 0.45, 0.03, 0, h * 0.84, 0, near ? 18 : 8, { tint: '#4a5558' });
    m.cyl('paint', 0.03, h * 0.84 + DROP, 0, -DROP, 0, 6, { tint: '#4a5558' });
    for (const s of [-1, 1]) {
      const z = s * d * 0.36;
      m.box('timber', 0.4, 0.03, 0.38, 0, 0.45, z, { tint: '#9b7f5b', skip: '' });
      m.box('timber', 0.4, 0.2, 0.025, 0, h - 0.21, z + s * 0.2, { tint: '#9b7f5b', skip: '' });
      for (const x of [-0.18, 0.18]) for (const q of [-0.17, 0.19]) m.box('paint', 0.025, (q > 0 ? h - 0.02 : 0.45) + 0.03, 0.025, x, -0.03, z + s * q, t);
    }
  },
  wooden_picnic_table(m, w, d, h, near) {
    const t = { tint: '#a08a6c', skip: '' }, planks = near ? 5 : 1;
    // (the boards run along its depth, the longer side)
    for (let k = 0; k < planks; k++) m.box('timber', (w * 0.36) / planks - (near ? 0.012 : 0), 0.045, d - 0.05, (k - (planks - 1) / 2) * ((w * 0.36) / planks), h - 0.045, 0, { ...t, turn: true, uv: [k, 0] });
    for (const s of [-1, 1]) m.box('timber', w * 0.14, 0.045, d - 0.05, s * w * 0.41, h * 0.58, 0, { ...t, turn: true });
    for (const z of [-d * 0.33, d * 0.33]) {
      m.box('timber', w * 0.92, 0.09, 0.045, 0, h * 0.58 - 0.09, z, t);
      for (const s of [-1, 1]) m.beam('timber', [s * w * 0.34, -DROP, z], [s * w * 0.13, h - 0.05, z], 0.08, t);
    }
  },
  concrete_road_barrier_02(m, w, d, h) {
    m.at([0, 0, 0], { ry: Math.PI / 2 }, () => m.extrude('concrete', [[-d / 2, -DROP], [d / 2, -DROP], [d / 2, h * 0.1], [d * 0.24, h * 0.36], [d * 0.16, h], [-d * 0.16, h], [-d * 0.24, h * 0.36], [-d / 2, h * 0.1]], -w / 2, w / 2, { tint: '#bdb6a8' }));
  },
  portable_generator(m, w, d, h, near) {
    m.box('paint', w * 0.82, h * 0.62, d * 0.7, 0, h * 0.14, 0, { tint: '#a53a2b', skip: '' });
    m.box('matte', w * 0.6, h * 0.12, d * 0.5, 0, h * 0.76, 0, { tint: '#24282a' });
    const n = near ? 0.035 : 0.045;
    for (const z of [-d / 2 + 0.03, d / 2 - 0.03]) {
      for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) m.box('paint', n, h + DROP, n, x, -DROP, z, { tint: '#24282a' });
      for (const y of near ? [0.06, h - 0.04] : [h - 0.04]) m.box('paint', w - 0.03, n, n, 0, y, z, { tint: '#24282a', skip: '' });
    }
  },
  wooden_ladder(m, w, d, h, near) {
    const t = { tint: '#b09468', skip: '' };
    for (const s of [-1, 1]) for (const x of [-1, 1]) m.beam('timber', [x * w * 0.44, -0.03, s * d * 0.45], [x * w * 0.34, h - 0.02, s * 0.03], 0.05, t);
    for (let k = 1; k <= (near ? 5 : 3); k++) { const u = k / (near ? 5.2 : 3.2); m.box('timber', w * (0.86 - 0.18 * u), 0.03, 0.09, 0, h * u, d * 0.45 * (1 - u) + 0.03 * u, t); }
  },
};

/** a thing of its own: `model` names it (kit/closeups.ts) */
export const gear: Kit = {
  id: 'gear',
  on: 'land', foundation: 0.35, instanced: true, range: [26, 90, 150], ...common(GEAR, 'wooden_crate_02'),
  solids: (p) => { const [w, d, h] = thing(GEAR, p, 'wooden_crate_02')[1].size; return Math.max(w, d) < 0.6 ? [] : solidBox(w * 0.9, h * 0.95, d * 0.9); },
  build(m, p, lod) {
    const [id, { size: [w, d, h] }] = thing(GEAR, p, 'wooden_crate_02');
    if (lod === 2) return;
    m.weather({ foot: 0.7, footH: 0.4, streak: 0.4, patch: 0.5, toward: '#6d5f49' }, num(p, 'seed', 1));
    SHAPES[id](m, w, d, h, lod === 0, seedP(p, id));
  },
};

/** leaves, by plant: what its cards are drawn with, their tints, and how many up close */
const LEAVES: Record<string, { mat: 'leaves' | 'dunegrass'; cards: number; tints: string[] }> = {
  shrub_02: { mat: 'leaves', cards: 9, tints: ['#8fae62', '#7a9c52', '#a4bf74'] },
  shrub_03: { mat: 'leaves', cards: 4, tints: ['#9fb870', '#8aa75f'] },
  shrub_04: { mat: 'leaves', cards: 4, tints: ['#97b066', '#84a058'] },
  shrub_sorrel_01: { mat: 'leaves', cards: 2, tints: ['#8fae62', '#a98f5e'] },
  weed_plant_02: { mat: 'leaves', cards: 3, tints: ['#8aa75f', '#9fb870'] },
  nettle_plant: { mat: 'leaves', cards: 3, tints: ['#6f9450', '#7fa35c'] },
  grass_bermuda_01: { mat: 'dunegrass', cards: 5, tints: ['#b9cf83', '#c8d690', '#a8c076'] },
  dandelion_01: { mat: 'leaves', cards: 3, tints: ['#86ab58', '#98b866'] },
};

/** a plant, a loose stone or a trunk: `model` names it (kit/closeups.ts); it blocks nothing */
export const wild: Kit = {
  id: 'wild',
  on: 'land', foundation: 0.5, ghost: true, clear: 0.25, instanced: true, range: [14, 40, 60], ...common(WILD, 'shrub_03'),
  build(m, p, lod: Lod) {
    const [id, { size: [w, d, h], far }] = thing(WILD, p, 'shrub_03'), rnd = seedP(p, id), leaf = LEAVES[id];
    if (lod === 2 && far < FAR) return;
    if (leaf) return tussock(m, leaf.mat, rnd, Math.max(w, d) / 2, h + 0.06, Math.max(2, Math.round(leaf.cards / (lod + 1))), leaf.tints);
    m.weather({ foot: 0.6, footH: h * 0.6, patch: 0.6, toward: '#5c5a44' }, num(p, 'seed', 1));
    if (id === 'dead_tree_trunk') {
      const b = rnd.range(-0.05, 0.05);
      return m.tube('timber', [[-w / 2, h * 0.35, 0], [-w / 6, h * 0.4, b], [w / 5, h * 0.42, -b], [w / 2, h * 0.5, b]], (t) => (d / 2) * (1 - t * 0.5), lod ? 5 : 9, { tint: '#cfc4b2' });
    }
    const n = lod ? 5 : 9;
    m.patch('rock', n, Math.ceil(n * 0.6), (u, v) => { const a = -u * Math.PI * 2, b = (v - 0.5) * Math.PI; return [Math.cos(a) * Math.cos(b) * w * 0.5, h * 0.38 + Math.sin(b) * h * 0.6, Math.sin(a) * Math.cos(b) * d * 0.5]; }, { tint: '#d9d0c0' });
  },
};

export const THINGS: Kit[] = [gear, wild];
