// What stands along the streets: poles and their sagging wires, lamps, fences, signposts with a board per road, signs,
// and the clutter that makes a harbour town look lived in.
import { buildKit, flag, num, solidAt, solidBox, str, type Kit, type Kitting, type Params, type Solid } from './kit';
import { COAST } from './palette';
import { crate } from './buildings';
import { bench, ring, sag } from './harbour';
import { bounds, Random, seedOf, type V3 } from './shape';
import { SignSheet } from './signs';

const seedP = (p: Params, kit: string) => new Random(seedOf(kit) + num(p, 'seed', 1) * 101);

/** where a pole's wires hang, in its own frame (its arm lies along x): three on the arm, one lower for the phone line */
export const WIRE_POINTS: V3[] = [[-1.05, 8.72, 0], [0, 8.95, 0], [1.05, 8.72, 0], [0.16, 6.9, 0]];
export const pole: Kit = {
  id: 'pole',
  on: 'land', foundation: 0.8, clear: 0.3, instanced: true, range: [70, 220, 1400],
  size: () => ({ w: 0.5, d: 0.5, h: 9.2 }),
  solids: () => [{ half: [0.18, 4.5, 0.18], at: [0, 4.5, 0] }],
  build(m, p, lod) {
    const rnd = seedP(p, 'pole'), lean: V3 = [rnd.range(-0.12, 0.12), 9.1, rnd.range(-0.1, 0.1)];
    m.weather({ foot: 0.6, streak: 0.8, patch: 0.5, toward: '#4a4236' }, num(p, 'seed', 1));
    m.tube('timber', [[0, -0.8, 0], [lean[0] * 0.4, 4, lean[2] * 0.4], lean], (t) => 0.17 - 0.05 * t, lod === 0 ? 9 : 5, { tint: '#8f8070' });
    if (lod === 2) return;
    m.box('timber', 2.5, 0.13, 0.11, 0, 8.45, 0.12, { tint: '#83745f', skip: '' });
    for (const s of [-1, 1]) m.beam('steel', [s * 0.75, 8.45, 0.12], [0, 7.75, 0.1], 0.04, { tint: '#7b7f7e' });
    if (lod) return;
    for (const [x, y] of WIRE_POINTS.slice(0, 3)) { m.cyl('gloss', 0.055, 0.1, x, y - 0.14, x ? 0.12 : 0, 8, { tint: '#7c5a48' }); m.cyl('gloss', 0.035, 0.05, x, y - 0.04, x ? 0.12 : 0, 8, { tint: '#7c5a48' }); }
    if (flag(p, 'transformer')) {
      m.cyl('paint', 0.29, 0.95, 0.02, 6.95, 0.42, 14, { tint: '#9aa19f' });
      m.cyl('paint', 0.31, 0.06, 0.02, 7.9, 0.42, 14, { tint: '#8a918f' });
      for (const s of [-0.12, 0.12]) { m.cyl('gloss', 0.04, 0.2, 0.02 + s, 7.95, 0.42, 7, { tint: '#7c5a48' }); sag(m, [0.02 + s, 8.15, 0.42], [s * 8, 8.7, 0.12], 0.15, 0.01, '#222222'); }
      m.box('steel', 0.12, 0.6, 0.25, 0, 7.1, 0.16, { tint: '#7b7f7e', skip: '' });
    }
    m.box('steel', 0.24, 0.4, 0.14, 0, 1.6, 0.2, { tint: '#8f9691', skip: '' });
    m.tube('steel', [[0.02, 2, 0.19], [0.03, 6.5, 0.16]], 0.022, 5, { tint: '#8f9691' });
    if (rnd.chance(0.4)) m.at([0, 1.7, 0.18], { rz: rnd.range(-0.08, 0.08) }, () => m.sign({ text: rnd.pick(['LOST CAT', 'BOAT FOR SALE', 'HARBOR DAY', 'BAND NIGHT']), sub: rnd.pick(['ASK AT THE BAIT SHOP', 'SATURDAY 7 PM', 'GOOD CONDITION']), aspect: 0.75, bg: rnd.pick(['#f0ead8', '#e9d27a', '#cfe0dc']), fg: '#23282a', style: 'poster', px: 64 }, 0.26, 0.34, 0, 0.35, 0.05));
  },
};

/** the wires of one span: from the pole at the base to the next, `to` metres away in this frame, turned `turn` there */
export const wires: Kit = {
  id: 'wires',
  on: 'land', overhead: true, ghost: true, range: [120, 380, 700],
  size: () => ({ w: 0.2, d: 0.2, h: 9 }),
  build(m, p, lod) {
    const to = Array.isArray(p.to) ? p.to : [0, 0, 30], turn = num(p, 'turn', 0), L = Math.hypot(to[0], to[2]), c = Math.cos(turn), s = Math.sin(turn);
    WIRE_POINTS.forEach(([x, y, z], i) => {
      if (lod === 2 && i === 1) return;
      const drop = (L * L) / 1500 + (i === 3 ? 0.35 : 0) + 0.04 * i;
      sag(m, [x, y, z], [to[0] + x * c + z * s, to[1] + y, to[2] - x * s + z * c], drop, i === 3 ? 0.022 : 0.013, '#26292a', 'matte', lod ? 6 : 14, 3);
    });
  },
};

export const lamp: Kit = {
  id: 'lamp',
  on: 'land', foundation: 0.5, clear: 0.25, instanced: true, range: [60, 160, 700],
  size: () => ({ w: 0.5, d: 0.5, h: 5 }),
  solids: () => [{ half: [0.12, 2.3, 0.12], at: [0, 2.3, 0] }],
  build(m, p, lod) {
    const t = str(p, 'tint', '#2f4a4c'), seg = lod === 0 ? 10 : 6;
    m.weather({ foot: 0.5, patch: 0.4, streak: 0.3, toward: '#6e4a35' }, num(p, 'seed', 1));
    m.cyl('paint', 0.2, 0.45 + 0.4, 0, -0.4, 0, seg, { tint: t, rTop: 0.13 });
    m.cyl('paint', 0.085, 3.8, 0, 0.45, 0, seg, { tint: t, rTop: 0.055 });
    if (lod < 2) { m.beam('paint', [-0.5, 4.1, 0], [0.5, 4.1, 0], 0.05, { tint: t }); }
    m.cyl('lamp', 0.12, 0.42, 0, 4.3, 0, seg, { rTop: 0.18 });
    m.cyl('paint', 0.25, 0.22, 0, 4.72, 0, seg, { tint: t, rTop: 0.04 });
    if (lod === 0) { m.cyl('paint', 0.05, 0.15, 0, 4.94, 0, 6, { tint: t }); for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.78; m.beam('paint', [Math.cos(a) * 0.12, 4.28, Math.sin(a) * 0.12], [Math.cos(a) * 0.2, 4.74, Math.sin(a) * 0.2], 0.025, { tint: t }); } }
    if (flag(p, 'banner') && lod < 2) for (const s of [-1, 1]) m.quad('canvas', ...((s > 0 ? [[0.08, 3.0, 0.01], [0.5, 3.0, 0.01], [0.5, 4.05, 0.01], [0.08, 4.05, 0.01]] : [[-0.5, 3.0, 0.01], [-0.08, 3.0, 0.01], [-0.08, 4.05, 0.01], [-0.5, 4.05, 0.01]]) as [V3, V3, V3, V3]), { tint: str(p, 'bannerTint', '#2f5f9e'), uvs: [[0, 0], [0.12, 0], [0.12, 1], [0, 1]] });
  },
};

/** one panel of fence along x: picket, chainlink, rail (three timber rails) or board */
export const fence: Kit = {
  id: 'fence',
  on: 'land', foundation: 0.6, clear: 0.3, instanced: true, range: [50, 150, 500],
  size: (p) => ({ w: num(p, 'w', 3), d: 0.16, h: 1.2 }),
  solids: (p) => solidBox(num(p, 'w', 3), str(p, 'kind', 'picket') === 'chainlink' ? 2.2 : 1.1, 0.12),
  build(m, p, lod) {
    const kind = str(p, 'kind', 'picket'), w = num(p, 'w', 3), rnd = seedP(p, 'fence'), tint = str(p, 'tint', kind === 'picket' ? '#f0ece1' : '#a59680');
    m.weather({ foot: 0.8, footH: 0.5, streak: 0.4, patch: 0.6, toward: '#5e5b45' }, num(p, 'seed', 1));
    if (kind === 'chainlink') {
      for (const x of [-w / 2]) m.cyl('steel', 0.035, 2.35 + 0.5, x, -0.5, 0, lod ? 5 : 8, { tint: '#9da2a2' });
      for (const y of [0.08, 2.2]) m.beam('steel', [-w / 2, y, 0], [w / 2, y, 0], 0.035, { tint: '#9da2a2' });
      m.quad('chainlink', [-w / 2, 0.05, 0], [w / 2, 0.05, 0], [w / 2, 2.2, 0], [-w / 2, 2.2, 0], { tint: '#b9bdbc' });
      if (lod === 0) for (const y of [2.34, 2.46]) sag(m, [-w / 2, y, 0.05], [w / 2, y, 0.05], 0.02, 0.006, '#9da2a2', 'steel', 3, 3);
      return;
    }
    const post = (x: number, h: number, t = 0.1) => m.box('timber', t, h + 0.6, t, x, -0.6, 0, { tint });
    if (kind === 'rail') { post(-w / 2, 1.2, 0.13); for (const y of [0.35, 0.7, 1.05]) m.beam('timber', [-w / 2, y + rnd.range(-0.02, 0.02), 0.06], [w / 2, y + rnd.range(-0.02, 0.02), 0.06], 0.05, { tint, h: 0.12 }); return; }
    post(-w / 2, kind === 'board' ? 1.75 : 1.05);
    for (const y of kind === 'board' ? [0.3, 1.4] : [0.25, 0.8]) m.beam('timber', [-w / 2, y, -0.05], [w / 2, y, -0.05], 0.05, { tint, h: 0.08 });
    if (lod === 2) { // one panel, seen from both sides
      const h = kind === 'board' ? 1.7 : 0.95;
      m.quad('timber', [-w / 2, 0, 0.02], [w / 2, 0, 0.02], [w / 2, h, 0.02], [-w / 2, h, 0.02], { tint });
      return m.quad('timber', [w / 2, 0, 0], [-w / 2, 0, 0], [-w / 2, h, 0], [w / 2, h, 0], { tint });
    }
    const step = kind === 'board' ? 0.17 : 0.13, bw = kind === 'board' ? 0.155 : 0.07;
    for (let x = -w / 2 + step / 2; x < w / 2; x += step) {
      if (rnd.chance(0.012)) continue; // a missing one
      const h = (kind === 'board' ? 1.7 : 0.95) + rnd.range(-0.02, 0.02);
      m.at([x, 0.06, 0.01], { rz: rnd.range(-0.012, 0.012) }, () => {
        m.box('timber', bw, h, 0.022, 0, 0, 0, { tint, uv: [x * 3, x], skip: lod ? 'YxX' : 'Y', turn: true });
        if (kind === 'picket' && lod === 0) m.tri('timber', [-bw / 2, h, 0.011], [bw / 2, h, 0.011], [0, h + 0.06, 0.011], { tint });
      });
    }
  },
};

/** a length of W-beam guard rail on timber posts, along x */
export const guardrail: Kit = {
  id: 'guardrail',
  on: 'land', foundation: 0.8, clear: 0.2, instanced: true, range: [60, 180, 700],
  size: (p) => ({ w: num(p, 'w', 4), d: 0.4, h: 0.8 }),
  solids: (p) => solidBox(num(p, 'w', 4), 0.8, 0.2),
  build(m, p, lod) {
    const w = num(p, 'w', 4), prof: [number, number][] = lod === 2 ? [[0.42, 0.06], [0.74, 0.06]] : [[0.42, 0.02], [0.47, 0.09], [0.53, 0.09], [0.58, 0.02], [0.63, 0.09], [0.69, 0.09], [0.74, 0.02]];
    m.weather({ foot: 0.5, streak: 0.9, patch: 0.6, toward: '#7a4a30' }, num(p, 'seed', 1));
    for (let i = 0; i < prof.length - 1; i++) {
      const [a, b] = [prof[i], prof[i + 1]];
      m.quad('steel', [-w / 2, a[0], a[1] + 0.1], [w / 2, a[0], a[1] + 0.1], [w / 2, b[0], b[1] + 0.1], [-w / 2, b[0], b[1] + 0.1], { tint: '#b9bcbb', cell: lod ? 0 : 1.3 });
      m.quad('steel', [w / 2, a[0], a[1] + 0.09], [-w / 2, a[0], a[1] + 0.09], [-w / 2, b[0], b[1] + 0.09], [w / 2, b[0], b[1] + 0.09], { tint: '#8d908f' });
    }
    for (const x of lod === 2 ? [0] : [-w / 4, w / 4]) m.box('timber', 0.16, 0.75 + 0.8, 0.18, x, -0.8, 0, { tint: '#8d7d68' });
  },
};

/** a slim roadside guide post with its reflector */
export const guidepost: Kit = {
  id: 'guidepost',
  on: 'land', foundation: 0.4, clear: 0.2, instanced: true, range: [40, 120, 420],
  size: () => ({ w: 0.14, d: 0.14, h: 1 }),
  build(m, p, lod) {
    m.weather({ foot: 0.9, footH: 0.5, patch: 0.4, toward: '#6b5f48' }, num(p, 'seed', 1));
    m.at([0, 0, 0], { rz: num(p, 'lean', 0.02) }, () => {
      m.box('paint', 0.12, 1 + 0.4, 0.05, 0, -0.4, 0, { tint: '#efece2' });
      if (lod < 2) for (const s of [1, -1]) m.box('gloss', 0.07, 0.14, 0.01, 0, 0.76, s * 0.028, { tint: s > 0 ? '#d8452c' : '#f1e9c8', skip: '' });
    });
  },
};

/** what a junction signpost says: a board per road, pointing down it */
export interface BoardSpec { road: string; to: string; km: string; yaw: number }
/**
 * A county signpost: one board per road out of the junction, each turned to point down its road, with the road's name,
 * where it goes and how far. The layout works the boards out from the road graph; `boards` is their JSON.
 */
export const signpost: Kit = {
  id: 'signpost',
  on: 'land', foundation: 0.6, clear: 0.6, range: [90, 220, 900],
  size: () => ({ w: 0.5, d: 0.5, h: 4.4 }),
  solids: () => [{ half: [0.12, 2, 0.12], at: [0, 2, 0] }],
  build(m, p, lod) {
    const boards = JSON.parse(str(p, 'boards', '[]')) as BoardSpec[], step = 0.52, top = 2.35 + boards.length * step;
    m.weather({ foot: 0.7, streak: 0.4, patch: 0.4, toward: '#6b5f48' }, num(p, 'seed', 1));
    m.cyl('timber', 0.1, top + 0.8, 0, -0.6, 0, lod ? 6 : 10, { tint: '#8f7f6a', rTop: 0.085 });
    m.cyl('paint', 0.12, 0.16, 0, top + 0.2, 0, lod ? 6 : 10, { tint: '#c8502a', rTop: 0.02 });
    boards.forEach((b, i) => {
      // the board reaches out from the post toward its road, its text on both faces reading the right way round
      const y = 2.35 + i * step, L = 2.15, h = 0.42;
      m.at([0, y, 0], { ry: b.yaw - Math.PI / 2 }, () => {
        const pts: [number, number][] = [[0.05, 0], [L - 0.22, 0], [L, h / 2], [L - 0.22, h], [0.05, h]];
        m.extrude('timber', pts, 0.11, 0.155, { tint: '#e9e1cd' });
        if (lod === 2) return;
        const say = { text: b.to.toUpperCase(), sub: `${b.road.toUpperCase()}  ${b.km} KM`, aspect: 5, bg: '#22413f', fg: '#f2ead6', style: 'road' as const, px: 64 };
        m.sign({ ...say, arrow: 1 }, L - 0.34, 0.35, 0.07 + (L - 0.3) / 2, h / 2, 0.16);
        m.at([0.07 + (L - 0.3) / 2, h / 2, 0.106], { ry: Math.PI }, () => m.sign({ ...say, arrow: 3 }, L - 0.34, 0.35, 0, 0, 0));
      });
    });
  },
};

/** a stop sign, a speed plate or a street name on a steel post: `text`, `kind` stop | plate | street */
export const roadsign: Kit = {
  id: 'roadsign',
  on: 'land', foundation: 0.5, clear: 0.35, range: [60, 150, 500],
  size: () => ({ w: 0.4, d: 0.3, h: 2.9 }),
  solids: () => [{ half: [0.05, 1.3, 0.05], at: [0, 1.3, 0] }],
  build(m, p, lod) {
    const kind = str(p, 'kind', 'stop'), text = str(p, 'text', 'STOP');
    m.weather({ foot: 0.6, patch: 0.4, toward: '#6b5f48' }, num(p, 'seed', 1));
    m.box('steel', 0.06, 2.6 + 0.5, 0.045, 0, -0.5, 0, { tint: '#a3a8a6' });
    if (lod === 2 && kind === 'street') return;
    if (kind === 'stop') {
      const R = 0.4, pts = Array.from({ length: 8 }, (_, i): [number, number] => { const a = ((i + 0.5) / 8) * Math.PI * 2; return [Math.cos(a) * R, 2.3 + Math.sin(a) * R]; });
      m.extrude('paint', pts, 0.03, 0.045, { tint: '#b3261e' });
      m.sign({ text: 'STOP', aspect: 2, bg: '#b3261e', fg: '#ffffff', style: 'stop', px: 64 }, 0.62, 0.31, 0, 2.3, 0.05);
    } else if (kind === 'plate') m.sign({ text, sub: typeof p.sub === 'string' ? p.sub : undefined, aspect: 0.8, bg: '#f4f1e8', fg: '#1d2224', border: '#1d2224', style: 'plate' }, 0.62, 0.78, 0, 2.2, 0.04, true);
    else {
      m.sign({ text, aspect: 5, bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff', style: 'plate', px: 64 }, 1.1, 0.22, 0, 2.72, 0.04, true);
      if (typeof p.cross === 'string') m.at([0, 0, 0], { ry: Math.PI / 2 }, () => m.sign({ text: p.cross as string, aspect: 5, bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff', style: 'plate', px: 64 }, 1.1, 0.22, 0, 2.48, 0.04, true));
    }
  },
};

/** a painted roadside board on timber legs */
export const billboard: Kit = {
  id: 'billboard',
  on: 'land', foundation: 1.4, clear: 2, range: [120, 380, 2200],
  size: (p) => ({ w: num(p, 'w', 9), d: 1.6, h: 7 }),
  solids: (p) => solidBox(num(p, 'w', 9), 6, 0.6),
  build(m, p, lod) {
    const w = num(p, 'w', 9), h = w / 2.5, y = 2.2;
    m.weather({ foot: 0.6, streak: 0.8, patch: 0.5, toward: '#6b5f48' }, num(p, 'seed', 1));
    for (let x = -w / 2 + 0.6; x <= w / 2 - 0.5; x += (w - 1.2) / 3) {
      m.box('timber', 0.24, y + h + 1.4, 0.24, x, -1.4, -0.2, { tint: '#8f8070' });
      if (lod < 2) m.beam('timber', [x, y + h * 0.7, -0.3], [x, -0.6, -1.4], 0.18, { tint: '#8f8070' });
    }
    m.box('timber', w, h, 0.12, 0, y, 0, { tint: '#b9ab96', skip: '' });
    m.sign({ text: str(p, 'text', 'SALTMARSH POINT'), sub: str(p, 'sub', 'FRESH FISH · FAST BOATS'), aspect: 2.5, bg: str(p, 'bg', '#1f5a66'), fg: str(p, 'fg', '#f4e6c6'), border: '#f4e6c6', style: 'board', px: 256 }, w - 0.3, h - 0.3, 0, y + h / 2, 0.07);
    if (lod === 0) for (const x of [-w / 4, w / 4]) { m.tube('steel', [[x, y + h, 0.05], [x, y + h + 0.45, 0.4], [x, y + h + 0.4, 1.1]], 0.03, 5, { tint: '#5c6265' }); m.box('paint', 0.5, 0.12, 0.22, x, y + h + 0.32, 1.15, { tint: '#5c6265', skip: '' }); }
  },
};

type Prop = { w: number; d: number; h: number; far: number; solid?: boolean; draw: (m: Kitting, p: Params, rnd: Random, near: boolean) => void };
const DROP = 0.12; // small props reach a little into the ground, so none hovers on a slope

/** the clutter, by kind */
const PROPS: Record<string, Prop> = {
  crates: { w: 1.7, d: 1.2, h: 1, far: 160, solid: true, draw: (m, _p, rnd) => { const t = rnd.pick(['#2f6f8f', '#c9c4b4', '#b8483c', '#d8b13c']); for (let s = 0; s < 2; s++) for (let k = 0; k < rnd.int(1, 5); k++) crate(m, -0.42 + s * 0.86, k * 0.295 - (k ? 0 : 0.02), rnd.range(-0.05, 0.05), rnd.range(-0.06, 0.06), rnd.chance(0.75) ? t : '#e2ded0'); } },
  pots: {
    w: 2.1, d: 1.3, h: 1.4, far: 160, solid: true, draw: (m, _p, rnd, near) => {
      // lobster pots: a D-shaped cage of laths under net
      for (let i = 0; i < 5; i++) {
        const [x, y] = [[-0.55, 0], [0.45, 0], [-0.1, 0.46], [-0.58, 0.9], [0.5, 0.47]][i];
        if (i > 2 && rnd.chance(0.4)) continue;
        m.at([x, y - (i < 2 ? 0.03 : 0), rnd.range(-0.1, 0.1)], { ry: rnd.range(-0.12, 0.12) }, () => {
          m.box('timber', 0.62, 0.05, 0.95, 0, 0, 0, { tint: '#a3937c', skip: '' });
          const arch = Array.from({ length: 8 }, (_, k): V3 => { const a = (k / 7) * Math.PI; return [Math.cos(a) * 0.29, 0.05 + Math.sin(a) * 0.36, 0]; });
          for (const z of near ? [-0.44, 0, 0.44] : [-0.44, 0.44]) m.tube('timber', arch.map((q): V3 => [q[0], q[1], z]), 0.018, 4, { tint: '#a3937c' });
          m.patch('net', 6, 1, (u, v) => { const a = Math.PI * (1 - u); return [Math.cos(a) * 0.28, 0.05 + Math.sin(a) * 0.35, 0.46 - 0.92 * v]; }, { tint: '#567a63', uvOf: (u, v) => [u * 0.9, v * 0.92] });
          if (near) for (let k = 1; k < 7; k++) m.beam('timber', [arch[k][0], arch[k][1], -0.46], [arch[k][0], arch[k][1], 0.46], 0.022, { tint: '#b3a48c' });
        });
      }
    },
  },
  nets: { w: 2.4, d: 1.8, h: 0.7, far: 120, draw: (m, _p, rnd, near) => { const s = rnd.range(0, 9), t = rnd.pick(['#3f7a6b', '#4a6f8c', '#a8622f']); m.patch('matte', near ? 14 : 6, near ? 6 : 3, (u, v) => { const a = u * Math.PI * 2, r = (1 - v) * (1 + 0.16 * Math.sin(a * 3 + s) + 0.08 * Math.sin(a * 7 - s)); return [Math.cos(a) * 1.05 * r, -DROP + (0.55 + DROP) * v ** 0.6 + 0.05 * Math.sin(a * 5 + v * 9), -Math.sin(a) * 0.8 * r]; }, { tint: t }); if (near) for (let k = 0; k < 6; k++) m.at([rnd.range(-0.8, 0.8), 0.2 + rnd.range(0, 0.2), rnd.range(-0.5, 0.5)], { ry: rnd.range(0, 3) }, () => m.tube('gloss', [[-0.08, 0, 0], [0, 0, 0], [0.08, 0, 0]], (q) => 0.04 + 0.05 * Math.sin(Math.PI * q), 7, { tint: '#e08a3a' })); } },
  buoys: { w: 1.3, d: 1, h: 0.9, far: 140, draw: (m, _p, rnd, near) => { for (let k = 0; k < 6; k++) { const a = k * 1.05, r = k ? 0.38 : 0, R = rnd.range(0.17, 0.26); m.at([Math.cos(a) * r, k ? R * 0.9 : 0.42, Math.sin(a) * r], { rx: rnd.range(-0.5, 0.5), rz: rnd.range(-0.6, 0.6) }, () => m.tube('gloss', Array.from({ length: near ? 7 : 4 }, (_, i, A = near ? 6 : 3): V3 => [0, -R + (2.3 * R * i) / A, 0]), (t) => R * Math.sin(Math.PI * Math.min(0.97, 0.04 + t * 0.94)) ** 0.7, near ? 10 : 6, { tint: rnd.pick(['#e0632b', '#e0632b', '#f0ebdf', '#d8b13c', '#3a7f94']) })); } } },
  barrels: { w: 1.9, d: 1.2, h: 0.95, far: 160, solid: true, draw: (m, _p, rnd, near) => { for (let k = 0; k < rnd.int(2, 4); k++) { const x = -0.62 + (k % 3) * 0.62, z = k === 3 ? 0.5 : rnd.range(-0.12, 0.05), t = rnd.pick(['#2f5f7d', '#8c3a2c', '#5a615c', '#c98a2b']); m.cyl('paint', 0.29, 0.88 + DROP, x, -DROP, z, near ? 16 : 8, { tint: t }); if (near) for (const y of [0.28, 0.58, 0.85]) m.cyl('paint', 0.305, 0.03, x, y, z, 16, { tint: t }); } } },
  pallets: { w: 1.4, d: 1.2, h: 0.8, far: 140, solid: true, draw: (m, _p, rnd, near) => { for (let k = 0; k < rnd.int(2, 6); k++) m.at([rnd.range(-0.04, 0.04), k * 0.145 - (k ? 0 : 0.02), rnd.range(-0.04, 0.04)], { ry: rnd.range(-0.06, 0.06) }, () => { const t = rnd.pick(['#b7a288', '#a08d75', '#c4b196']); if (!near) return m.box('timber', 1.2, 0.14, 1, 0, 0, 0, { tint: t }); for (let i = 0; i < 6; i++) m.box('timber', 1.2, 0.022, 0.12, 0, 0.12, -0.44 + i * 0.176, { tint: t, skip: '', uv: [i, k] }); for (const x of [-0.55, 0, 0.55]) m.box('timber', 0.1, 0.1, 1, x, 0.02, 0, { tint: t, skip: '' }); }); } },
  skip: { w: 2.1, d: 1.5, h: 1.4, far: 220, solid: true, draw: (m, _p, rnd, near) => { const t = rnd.pick(['#2f5f4a', '#35566f', '#6b4a35']); m.at([0, 0.12, 0], {}, () => { m.extrude('paint', [[-1, 0], [1, 0], [1, 1.12], [-1, 1.25]], -0.62, 0.62, { tint: t }); for (const s of [-1, 1]) m.at([s * 0.5, 1.2, 0], { rx: s > 0 ? -0.14 : 0.02 }, () => m.box('matte', 0.97, 0.05, 1.32, 0, 0, 0, { tint: '#2a2f30', skip: '' })); }); for (const [x, z] of [[-0.8, -0.5], [0.8, -0.5], [-0.8, 0.5], [0.8, 0.5]]) m.cyl('matte', 0.08, 0.14 + DROP, x, -DROP, z, 6, { tint: '#26292a' }); if (near) for (let x = -0.7; x < 0.9; x += 0.47) for (const z of [-0.64, 0.64]) m.box('paint', 0.07, 1, 0.05, x, 0.16, z, { tint: t, shade: 0.8 }); } },
  bags: { w: 1.3, d: 0.9, h: 0.6, far: 90, draw: (m, _p, rnd, near) => { for (let k = 0; k < 4; k++) { const R = rnd.range(0.24, 0.34), s = rnd.range(0, 9); m.at([-0.4 + k * 0.27, k === 3 ? 0.36 : 0.18, rnd.range(-0.15, 0.2)], { ry: s }, () => m.tube('gloss', [[0, -0.24, 0], [0, -0.1, 0], [0.02, 0.1, 0], [0.03, 0.22, 0], [0.04, 0.3, 0.01]], (t) => R * [0.82, 1, 0.8, 0.22, 0.3][Math.round(t * 4)], near ? 9 : 6, { tint: rnd.pick(['#23282a', '#23282a', '#e8e6de']) })); } } },
  tyres: { w: 0.9, d: 0.9, h: 0.9, far: 120, draw: (m, _p, rnd) => { for (let k = 0; k < rnd.int(2, 5); k++) m.at([rnd.range(-0.05, 0.05), 0.08 + k * 0.2, rnd.range(-0.05, 0.05)], { rz: Math.PI / 2 }, () => ring(m, 0.27, 0.1, '#24282a')); } },
  rope: { w: 0.8, d: 0.8, h: 0.3, far: 80, draw: (m, _p, rnd, near) => { const t = rnd.pick(['#cdbf98', '#4a7f8f', '#d0813c']); for (let k = 0; k < (near ? 5 : 2); k++) m.at([rnd.range(-0.03, 0.03), 0.02 + k * 0.05, rnd.range(-0.03, 0.03)], { rz: Math.PI / 2 }, () => ring(m, 0.3 - (k % 2) * 0.05, 0.032, t)); } },
  bench: { w: 1.9, d: 0.8, h: 1, far: 140, draw: (m) => bench(m) },
  bin: { w: 0.6, d: 0.6, h: 0.95, far: 140, draw: (m, _p, _rnd, near) => { m.cyl('paint', 0.26, 0.85 + DROP, 0, -DROP, 0, near ? 14 : 7, { tint: '#2f5d5a', rTop: 0.29 }); m.cyl('matte', 0.25, 0.01, 0, 0.85, 0, near ? 14 : 7, { tint: '#1b1f1f' }); if (near) for (const y of [0.1, 0.8]) m.cyl('paint', 0.3, 0.05, 0, y, 0, 14, { tint: '#d9d2c0' }); } },
  cones: { w: 1.4, d: 0.6, h: 0.7, far: 100, draw: (m, _p, rnd, near) => { for (let k = 0; k < 3; k++) m.at([-0.45 + k * 0.45, 0, rnd.range(-0.1, 0.1)], { rz: k === 2 && rnd.chance(0.4) ? 1.4 : 0 }, () => { m.box('matte', 0.38, 0.05 + 0.03, 0.38, 0, -0.03, 0, { tint: '#d9552a' }); m.cyl('matte', 0.14, 0.62, 0, 0.04, 0, near ? 10 : 6, { tint: '#d9552a', rTop: 0.03 }); if (near) m.cyl('matte', 0.105, 0.14, 0, 0.26, 0, 10, { tint: '#f1eee4', rTop: 0.08 }); }); } },
  mailbox: { w: 0.4, d: 0.6, h: 1.3, far: 100, draw: (m, _p, rnd, near) => { const t = rnd.pick(COAST.doors); m.box('timber', 0.1, 1 + DROP, 0.1, 0, -DROP, 0, { tint: '#9a8b74' }); m.at([0, 1, 0], {}, () => { m.box('paint', 0.2, 0.14, 0.5, 0, 0, 0, { tint: t, skip: '' }); m.tube('paint', [[0, 0.14, -0.25], [0, 0.14, 0.25]], 0.1, near ? 12 : 6, { tint: t }); }); if (near) m.box('paint', 0.02, 0.18, 0.06, 0.11, 1.1, 0.05, { tint: '#d8452c' }); } },
  hydrant: { w: 0.5, d: 0.5, h: 0.8, far: 120, solid: true, draw: (m, _p, _rnd, near) => { const s = near ? 12 : 6, t = '#c23b2a'; m.cyl('paint', 0.16, 0.08 + DROP, 0, -DROP, 0, s, { tint: t }); m.cyl('paint', 0.11, 0.5, 0, 0.06, 0, s, { tint: t }); m.cyl('paint', 0.14, 0.14, 0, 0.54, 0, s, { tint: t, rTop: 0.05 }); m.cyl('paint', 0.03, 0.07, 0, 0.68, 0, 5, { tint: t }); m.tube('paint', [[-0.2, 0.42, 0], [0.2, 0.42, 0]], 0.055, s, { tint: '#d9d2c0' }); m.tube('paint', [[0, 0.36, 0], [0, 0.36, 0.2]], 0.075, s, { tint: '#d9d2c0' }); } },
  timber: { w: 4.2, d: 1.4, h: 1, far: 180, solid: true, draw: (m, _p, rnd, near) => { for (const x of [-1.3, 1.3]) m.box('timber', 0.14, 0.12 + DROP, 1.3, x, -DROP, 0, { tint: '#7f715e' }); for (let j = 0; j < 5; j++) for (let i = 0; i < (near ? 6 : 1); i++) m.box('timber', rnd.range(3.6, 4.1), 0.09, near ? 0.19 : 1.2, rnd.range(-0.06, 0.06), 0.12 + j * 0.115, near ? -0.5 + i * 0.2 : 0, { tint: rnd.pick(['#d2b48c', '#c4a57c', '#b99c78']), uv: [i, j], skip: '' }); } },
  umbrella: { w: 2.4, d: 2.4, h: 2.6, far: 220, draw: (m, _p, rnd, near) => { const t = rnd.pick(['#c23a2f', '#2e6e72', '#e2b13c', '#3b5f86']), n = near ? 8 : 6; m.cyl('timber', 0.03, 2.35 + DROP, 0, -DROP, 0, 6, { tint: '#d9c9a8' }); for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, R = 1.25; m.tri('canvas', [Math.cos(b) * R, 2.0, Math.sin(b) * R], [Math.cos(a) * R, 2.0, Math.sin(a) * R], [0, 2.5, 0], { tint: k % 2 ? '#f3ece0' : t }); } m.cyl('timber', 0.45, 0.04, 0, 0.7, 0, near ? 14 : 8, { tint: '#d9c9a8' }); if (near) for (let k = 0; k < 3; k++) { const a = k * 2.1 + rnd.range(-0.2, 0.2), x = Math.cos(a) * 0.85, z = Math.sin(a) * 0.85; m.box('timber', 0.36, 0.04, 0.36, x, 0.43, z, { tint: '#d9c9a8', skip: '', ry: a }); for (const [i, j] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) m.box('timber', 0.03, 0.43 + DROP, 0.03, x + i, -DROP, z + j, { tint: '#d9c9a8' }); } } },
  driftwood: { w: 3, d: 0.9, h: 0.5, far: 140, draw: (m, _p, rnd, near) => { const L = rnd.range(1.6, 3), b = rnd.range(-0.25, 0.25); m.tube('timber', [[-L / 2, 0.02, 0], [-L / 6, 0.1, b], [L / 5, 0.12, b * 0.4], [L / 2, 0.3, -b]], (t) => 0.15 * (1 - t * 0.75), near ? 8 : 5, { tint: '#d8cfc0' }); for (let k = 0; k < 3; k++) { const x = rnd.range(-L / 4, L / 3); m.tube('timber', [[x, 0.1, b * 0.5], [x + 0.25, 0.32, b + 0.25], [x + 0.34, 0.5, b + 0.5]], (t) => 0.045 * (1 - t * 0.8), 5, { tint: '#d8cfc0' }); } } },
  beachhut: {
    w: 2.4, d: 3, h: 3.4, far: 900, solid: true, draw: (m, _p, rnd, near) => {
      const t = rnd.pick(['#d98f77', '#7fb0bd', '#e6c46a', '#9cc0a0', '#efe9dc', '#c9718a']), W = 1.1, D = 1.25;
      m.box('timber', 2.4, 0.5 + 0.4, 3, 0, -0.4, 0, { tint: '#b7a68f' });
      m.at([0, 0.5, -0.15], {}, () => {
        m.extrude('boards', [[-W, 0], [W, 0], [W, 1.9], [0, 2.75], [-W, 1.9]], -D, D, { tint: t });
        for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => m.quad('timber', [W + 0.18, 1.82, D + 0.2], [W + 0.18, 1.82, -D - 0.2], [0, 2.86, -D - 0.2], [0, 2.86, D + 0.2], { tint: '#8f9ea3' }));
        for (const s of [-1, 1]) m.quad('paint', ...((s < 0 ? [[-0.82, 0.02, D + 0.02], [-0.01, 0.02, D + 0.02], [-0.01, 1.85, D + 0.02], [-0.82, 1.85, D + 0.02]] : [[0.01, 0.02, D + 0.02], [0.82, 0.02, D + 0.02], [0.82, 1.85, D + 0.02], [0.01, 1.85, D + 0.02]]) as [V3, V3, V3, V3]), { tint: '#f4f0e8' });
        if (near) { m.box('steel', 0.2, 0.05, 0.03, 0, 0.95, D + 0.04, { tint: '#8a7a50' }); m.sign({ text: String(rnd.int(1, 48)), aspect: 1, bg: t, fg: '#ffffff', style: 'plate', px: 64 }, 0.34, 0.34, 0, 2.15, D + 0.02); }
      });
      if (near) for (let k = 0; k < 2; k++) m.box('timber', 0.9, 0.2 * (2 - k), 0.26, 0, 0, 1.63 + k * 0.26, { tint: '#b7a68f' });
    },
  },
  lifeguard: {
    w: 3, d: 3, h: 5, far: 900, solid: true, draw: (m, _p, _rnd, near) => {
      for (const [x, z] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) m.beam('timber', [x * 1.15, -0.5, z * 1.15], [x, 2.1, z], 0.16, { tint: '#efe9dc' });
      m.box('timber', 3, 0.12, 3, 0, 2.05, 0, { tint: '#d8ccb6', skip: '' });
      m.box('boards', 2, 1.9, 1.7, 0, 2.17, -0.5, { tint: '#e6c46a' });
      m.quad('glass', [-0.8, 3.0, 0.36], [0.8, 3.0, 0.36], [0.8, 3.8, 0.36], [-0.8, 3.8, 0.36]);
      m.box('timber', 2.6, 0.1, 2.5, 0, 4.1, -0.3, { tint: '#c23a2f', skip: '', rx: 0.08 });
      if (near) { for (const s of [-1.45, 1.45]) m.beam('paint', [s, 3.1, -1.4], [s, 3.1, 1.4], 0.07, { tint: '#efe9dc' }); m.beam('paint', [-1.45, 3.1, 1.4], [0.4, 3.1, 1.4], 0.07, { tint: '#efe9dc' }); for (let k = 0; k < 8; k++) m.box('timber', 0.8, 0.05, 0.2, 1, 0.2 + k * 0.25, 2.9 - k * 0.2, { tint: '#d8ccb6', skip: '' }); m.at([-1.03, 2.9, -0.3], {}, () => ring(m, 0.3, 0.06, '#e0632b')); }
    },
  },
};
export const PROP_KINDS = Object.keys(PROPS);

const heaps = new Map<string, Solid[]>();
/** one box round a prop as it is drawn: how high a heap of pallets or crates is goes by its seed */
function asDrawn(p: Params): Solid[] {
  const key = `${str(p, 'kind', 'crates')} ${num(p, 'seed', 1)}`, had = heaps.get(key);
  if (had) return had;
  const [lo, hi] = bounds(buildKit(prop, p, 1, new SignSheet())), box = [solidAt(hi[0] - lo[0], lo[1], hi[1], hi[2] - lo[2], (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2)];
  heaps.set(key, box);
  return box;
}

/** clutter of one `kind` (PROP_KINDS); its seed says which arrangement */
export const prop: Kit = {
  id: 'prop',
  on: 'land', foundation: 0.35, instanced: true, range: [35, 110, 200],
  rangeOf: (p) => { const far = PROPS[str(p, 'kind', 'crates')].far; return [Math.min(45, far * 0.3), Math.min(160, far * 0.7), far]; },
  size: (p) => { const k = PROPS[str(p, 'kind', 'crates')]; return { w: k.w, d: k.d, h: k.h }; },
  solids: (p) => (PROPS[str(p, 'kind', 'crates')].solid ? asDrawn(p) : []),
  build(m, p, lod) {
    const kind = str(p, 'kind', 'crates'), k = PROPS[kind];
    if (lod === 2 && k.far < 300) return;
    m.weather({ foot: 0.7, footH: 0.4, streak: 0.4, patch: 0.5, toward: '#6d5f49' }, num(p, 'seed', 1));
    k.draw(m, p, seedP(p, `prop-${kind}`), lod === 0);
  },
};

/** paving laid over open ground, w × d: `mat` paving | concrete | asphalt | rock (packed gravel) */
export const apron: Kit = {
  id: 'apron',
  on: 'land', clear: 0.1, ghost: true, drape: true, lift: 0.05, range: [90, 260, 1800],
  size: (p) => ({ w: num(p, 'w', 20), d: num(p, 'd', 20), h: 0.1 }),
  build(m, p, lod) {
    const w = num(p, 'w', 20), d = num(p, 'd', 20), mat = str(p, 'mat', 'paving') as 'paving' | 'concrete' | 'asphalt' | 'rock', y = [0.05, 0.09, 0.2][lod];
    m.weather({ patch: 0.8, toward: '#6d6353' }, num(p, 'seed', 1));
    m.quad(mat, [-w / 2, y, d / 2], [w / 2, y, d / 2], [w / 2, y, -d / 2], [-w / 2, y, -d / 2], { tint: str(p, 'tint', '#ded5c6'), cell: [2, 4, 8][lod] });
    // its edge turns down into the ground
    for (const [L, ry, out] of [[w, 0, d], [w, Math.PI, d], [d, Math.PI / 2, w], [d, -Math.PI / 2, w]]) m.at([0, 0, 0], { ry }, () => m.quad(mat, [-L / 2, y - 0.4, out / 2], [L / 2, y - 0.4, out / 2], [L / 2, y, out / 2], [-L / 2, y, out / 2], { tint: '#a89f90', cell: [2, 4, 8][lod] }));
  },
};

/**
 * A length of raised sidewalk along x, its kerb toward the road (+z). Round a corner `cut` [at -x, at +x] draws its back
 * edge in, so the next length meets it on a mitre; `end` (-1 or 1) closes the end where the sidewalk stops.
 */
export const sidewalk: Kit = {
  id: 'sidewalk',
  on: 'land', clear: -0.35, ghost: true, drape: true, kerbside: true, lift: 0.2, range: [80, 220, 900],
  ridden: () => ({ surface: 'concrete', mats: ['paving', 'concrete'] }),
  size: (p) => ({ w: num(p, 'w', 6), d: num(p, 'd', 2.4), h: 0.2 }),
  build(m, p, lod) {
    const cut = Array.isArray(p.cut) ? p.cut : null, w = num(p, 'w', 6) + (cut ? 0 : 0.12), d = num(p, 'd', 2.4), y = 0.2, k = d / 2 - 0.18, cell = lod ? 6 : 1.5;
    // (its left and right edges at a depth z: straight, or drawn in toward the back)
    const l = (z: number) => -w / 2 + (cut?.[0] ?? 0) * (0.5 - z / d), r = (z: number) => w / 2 - (cut?.[1] ?? 0) * (0.5 - z / d), f = d / 2 - 0.02, b = -d / 2;
    m.weather({ patch: 0.7, foot: 0, toward: '#6d6353' }, num(p, 'seed', 1));
    m.quad('paving', [l(k), y, k], [r(k), y, k], [r(b), y, b], [l(b), y, b], { tint: '#d6cdbf', cell });
    m.quad('concrete', [l(f), y, f], [r(f), y, f], [r(k), y, k], [l(k), y, k], { tint: '#cfc8ba', cell });
    // (its faces go down past the land, which another road's grading can take 25 cm under the road's bed at a junction)
    m.quad('concrete', [l(d / 2), -0.4, d / 2], [r(d / 2), -0.4, d / 2], [r(f), y, f], [l(f), y, f], { tint: '#b7afa1', cell });
    m.quad('paving', [r(b), -0.4, b], [l(b), -0.4, b], [l(b), y, b], [r(b), y, b], { tint: '#b7afa1', cell });
    const end = num(p, 'end', 0);
    if (end > 0) m.quad('concrete', [r(f), -0.4, f], [r(b), -0.4, b], [r(b), y, b], [r(f), y, f], { tint: '#b7afa1', cell });
    if (end < 0) m.quad('concrete', [l(b), -0.4, b], [l(f), -0.4, f], [l(f), y, f], [l(b), y, b], { tint: '#b7afa1', cell });
  },
};

export const STREET: Kit[] = [apron, sidewalk, pole, wires, lamp, fence, guardrail, guidepost, signpost, roadsign, billboard, prop];
