// The coast's plants and stones: palms on the promenade, wind-bent pines and scrub behind the dunes, marram on the sand,
// reeds and cordgrass in the marsh, boulders along the shore. Leaves are cut-out cards with normals bent to a soft
// volume, so a clump is lit as one plant and never as flat cards.
import { num, str, type Kit, type Kitting, type Params } from './kit';
import { fbm } from '../../engine/noise';
import { Random, seedOf, unit, type V3 } from './shape';
import type { MatId } from './palette';

const seedP = (p: Params, kit: string) => new Random(seedOf(kit) + num(p, 'seed', 1) * 101);

/** a frond: a ribbon folded in a shallow V along its rib, rising then drooping, reaching along +z */
function frond(m: Kitting, mat: MatId, L: number, w: number, rise: number, droop: number, segs: number, tint: string) {
  for (const s of [-1, 1]) m.patch(mat, 1, segs, (a, t) => {
    const across = s > 0 ? 1 - a : a, wide = w * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.95)) * (1 - 0.35 * t);
    return [s * across * wide, rise * t - droop * t * t - across * wide * 0.38, L * t * (1 - 0.12 * t)];
  }, { tint, uvOf: (a, t) => [0.5 + s * 0.5 * (s > 0 ? 1 - a : a), t], normalOf: (_p, n) => (n[1] < 0 ? [-n[0], -n[1], -n[2]] : n) });
}

export const palm: Kit = {
  id: 'palm',
  on: 'land', foundation: 0.5, clear: 0.6, instanced: true, range: [70, 200, 2200],
  size: () => ({ w: 0.8, d: 0.8, h: 10 }),
  solids: () => [{ half: [0.22, 3, 0.22], at: [0, 3, 0] }],
  build(m, p, lod) {
    const rnd = seedP(p, 'palm'), h = num(p, 'h', 8.5), l = h * rnd.range(0.04, 0.16), tint = rnd.pick(['#ffffff', '#eef4d8', '#f6f0d6']);
    m.weather({ patch: 0.4, foot: 0.4, toward: '#5d5140' }, num(p, 'seed', 1));
    const curve = Array.from({ length: lod === 0 ? 24 : 7 }, (_, i, n = lod === 0 ? 23 : 6): V3 => { const t = i / n; return [l * t ** 1.8, -0.5 + (h + 0.5) * t, 0]; });
    // old leaf scars ring the trunk
    m.tube('timber', curve, (t) => (0.24 - 0.08 * t + 0.13 * Math.max(0, 1 - t * 8)) * (lod === 0 && Math.round(t * 23) % 2 ? 0.94 : 1.03), lod === 0 ? 10 : 6, { tint: '#b39c80' });
    m.weather(null);
    m.at([l, h, 0], {}, () => {
      const n = lod === 0 ? 19 : lod === 1 ? 13 : 8;
      for (let k = 0; k < n; k++) {
        const L = rnd.range(3.2, 4.4), tier = k % 3;
        m.at([0, 0, 0], { ry: (k / n) * Math.PI * 2 + rnd.range(0, 0.35), rx: -0.25 + tier * 0.24 + rnd.range(0, 0.1), rz: rnd.range(-0.2, 0.2) }, () => frond(m, 'frond', L, 0.66 * (lod === 2 ? 1.5 : 1), L * (0.42 - tier * 0.14), L * (0.55 + tier * 0.25), lod === 0 ? 9 : lod === 1 ? 5 : 3, tint));
      }
      if (lod === 2) return;
      for (let k = 0; k < 6; k++) m.at([0, -0.3, 0], { ry: rnd.range(0, 6.28), rx: rnd.range(0.8, 1.2) }, () => frond(m, 'deadfrond', 2.4, 0.42, 0.2, 1.4, 4, '#ffffff'));
      if (lod === 0) for (let k = 0; k < 6; k++) { const a = k * 1.05; m.at([Math.cos(a) * 0.26, -0.3 - (k % 2) * 0.12, Math.sin(a) * 0.26], {}, () => m.tube('gloss', [[0, 0.14, 0], [0, 0.06, 0], [0, -0.06, 0], [0, -0.14, 0]], (t) => [0.04, 0.12, 0.12, 0.03][Math.round(t * 3)], 7, { tint: '#8a7a3a' })); }
    });
  },
};

/** a tussock of blades drawn on crossing cards, leaning out from its middle; `mat` says which blades */
export function tussock(m: Kitting, mat: MatId, rnd: Random, r: number, h: number, cards: number, tints: string[]) {
  for (let k = 0; k < cards; k++) {
    const a = (k / cards) * Math.PI + rnd.range(-0.25, 0.25), w = r * rnd.range(0.85, 1.2), H = h * rnd.range(0.75, 1.15), lean = rnd.range(-0.22, 0.22), off = rnd.range(-0.2, 0.2) * r;
    m.at([Math.sin(a) * off, -0.06, Math.cos(a) * off], { ry: a }, () => m.patch(mat, 2, 2, (u, v) => [(u - 0.5) * 2 * w, H * v, (u - 0.5) ** 2 * 0.3 + lean * v * v * h], {
      tint: rnd.pick(tints), uvOf: (u, v) => [u, v],
      normalOf: (q) => unit([q[0] * 0.5, 1.1, q[2] * 0.5]),
    }));
  }
}

export const reeds: Kit = {
  id: 'reeds',
  on: 'land', foundation: 0.5, ghost: true, clear: 0.8, instanced: true, range: [45, 120, 420],
  size: () => ({ w: 1.6, d: 1.6, h: 2 }),
  build(m, p, lod) {
    const rnd = seedP(p, 'reeds'), tall = str(p, 'kind', 'reed') === 'reed';
    tussock(m, 'reeds', rnd, tall ? 0.95 : 0.8, tall ? 2 : 0.95, lod === 0 ? 7 : lod === 1 ? 4 : 2, tall ? ['#f3efcf', '#dfe6b4', '#cfd79a'] : ['#c4d28a', '#d8dfa2', '#b3c37c']);
  },
};

export const dunegrass: Kit = {
  id: 'dunegrass',
  on: 'land', foundation: 0.5, ghost: true, clear: 0.5, instanced: true, range: [40, 100, 320],
  size: () => ({ w: 1.2, d: 1.2, h: 0.9 }),
  build(m, p, lod) {
    const rnd = seedP(p, 'dunegrass');
    tussock(m, 'dunegrass', rnd, 0.72, 0.85, lod === 0 ? 7 : lod === 1 ? 4 : 2, ['#e3e2b4', '#cdd39a', '#f0e6bf']);
  },
};

/** a rounded, wind-clipped bush: twigs inside, leaf cards round a lumpy volume. kind: scrub (sea buckthorn, silvery),
 * hedge (deep green), rose (with hips) */
export const shrub: Kit = {
  id: 'shrub',
  on: 'land', foundation: 0.5, clear: 0.6, instanced: true, range: [50, 140, 700],
  size: (p) => ({ w: num(p, 'r', 1.1) * 1.8, d: num(p, 'r', 1.1) * 1.8, h: num(p, 'r', 1.1) * 1.7 }),
  build(m, p, lod) {
    const rnd = seedP(p, 'shrub'), r = num(p, 'r', 1.1), kind = str(p, 'kind', 'scrub'), tints = { scrub: ['#c9d2a8', '#aebc8b', '#dbe0bd'], hedge: ['#8fae62', '#7a9c52', '#a4bf74'], rose: ['#9fb870', '#8aa75f', '#b7c98a'] }[kind] ?? ['#aebc8b'];
    if (lod === 0) for (let k = 0; k < 6; k++) { const a = rnd.range(0, 6.28), t = r * rnd.range(0.5, 0.8); m.tube('timber', [[0, -0.3, 0], [Math.cos(a) * t * 0.4, r * 0.5, Math.sin(a) * t * 0.4], [Math.cos(a) * t, r * 1.1, Math.sin(a) * t]], (q) => 0.045 * (1 - q * 0.7), 5, { tint: '#8d7a62' }); }
    leafBall(m, rnd, [0, r * 0.75, 0], [r, r * 0.8, r], lod === 0 ? 60 : lod === 1 ? 22 : 8, r * (lod === 0 ? 0.42 : lod === 1 ? 0.62 : 1.05), tints);
    if (kind === 'rose' && lod === 0) for (let k = 0; k < 16; k++) { const a = rnd.range(0, 6.28), e = rnd.range(0.1, 1.2); m.at([Math.cos(a) * Math.cos(e) * r * 0.98, r * 0.75 + Math.sin(e) * r * 0.78, Math.sin(a) * Math.cos(e) * r * 0.98], {}, () => m.tube('gloss', [[0, -0.03, 0], [0, 0, 0], [0, 0.03, 0]], (t) => (t === 0.5 ? 0.035 : 0.012), 6, { tint: rnd.pick(['#d8452c', '#e27a9b']) })); }
  },
};

/** leaf cards scattered over an ellipsoid, darker toward its underside, lit by the volume's own normals */
function leafBall(m: Kitting, rnd: Random, c: V3, r: V3, n: number, size: number, tints: string[]) {
  for (let k = 0; k < n; k++) {
    // even spread over the ball (a Fibonacci spiral), ragged in and out
    const y = 1 - (2 * (k + 0.5)) / n, a = k * 2.399963 + rnd.range(-0.2, 0.2), q = Math.sqrt(1 - y * y), out = rnd.range(0.68, 1.02), s = size * rnd.range(0.75, 1.25);
    const p: V3 = [c[0] + Math.cos(a) * q * r[0] * out, c[1] + y * r[1] * out, c[2] + Math.sin(a) * q * r[2] * out];
    if (p[1] < 0.05) continue;
    // the card's own frame: any way up, but its normals are the ball's, so the clump is lit as one round thing
    const N = unit([Math.cos(a) * q, y * 0.8 + 0.45, Math.sin(a) * q]), g = rnd.range(0, 6.28), t1 = unit([Math.cos(g), rnd.range(-0.7, 0.7), Math.sin(g)]), t2 = unit([-Math.sin(g) * 0.5, 1, Math.cos(g) * rnd.range(-0.9, 0.9)]);
    m.patch('leaves', 1, 1, (u, v) => { const [i, j] = [(u - 0.5) * 2 * s, (v - 0.5) * 2 * s]; return [p[0] + t1[0] * i + t2[0] * j, p[1] + t1[1] * i + t2[1] * j, p[2] + t1[2] * i + t2[2] * j]; }, { tint: rnd.pick(tints), shade: 0.62 + 0.38 * Math.max(0, Math.min(1, 0.5 + y * 0.7)), uvOf: (u, v) => [u, v], normalOf: () => N });
  }
}

/** a coast pine: a leaning trunk, a few bare limbs and flat, wind-combed plates of foliage */
export const pine: Kit = {
  id: 'pine',
  on: 'land', foundation: 0.8, clear: 1.6, instanced: true, range: [80, 240, 3200],
  size: () => ({ w: 1.2, d: 1.2, h: 10 }),
  solids: () => [{ half: [0.28, 2.5, 0.28], at: [0, 2.5, 0] }],
  build(m, p, lod) {
    const rnd = seedP(p, 'pine'), h = num(p, 'h', 8), l = h * rnd.range(0.12, 0.3);
    m.weather({ patch: 0.5, foot: 0.5, toward: '#4d4234' }, num(p, 'seed', 1));
    const at = (t: number): V3 => [l * t ** 1.5, -0.8 + (h + 0.8) * t, Math.sin(t * 4) * 0.2];
    m.tube('timber', Array.from({ length: lod === 0 ? 11 : 5 }, (_, i, n = lod === 0 ? 10 : 4) => at(i / n)), (t) => 0.3 * (1 - t * 0.7) + 0.12 * Math.max(0, 1 - t * 7), lod === 0 ? 9 : 5, { tint: '#8c7358' });
    m.weather(null);
    const plates = lod === 2 ? 4 : 8;
    for (let k = 0; k < plates; k++) {
      const t = 0.5 + (0.5 * (k + 0.5)) / plates, a = k * 2.4 + rnd.range(-0.3, 0.3), reach = (1.15 - t) * h * 0.42 + 0.4, b = at(t), e: V3 = [b[0] + Math.cos(a) * reach + 0.5, b[1] + reach * 0.35, b[2] + Math.sin(a) * reach];
      if (lod < 2) m.tube('timber', [b, [(b[0] + e[0]) / 2, (b[1] + e[1]) / 2 - 0.1, (b[2] + e[2]) / 2], e], (q) => 0.09 * (1 - q * 0.6), 5, { tint: '#8c7358' });
      const w = rnd.range(1.1, 1.7) * (lod === 2 ? 1.35 : 1);
      m.at(e, { ry: a }, () => leafBall(m, rnd, [0, 0.3, 0], [w * 1.25, 0.5, w], lod === 0 ? 26 : lod === 1 ? 11 : 5, lod === 0 ? 0.55 : lod === 1 ? 0.85 : 1.35, ['#7d9a5a', '#6b8a4c', '#93ab6b']));
    }
    m.at(at(1), {}, () => leafBall(m, rnd, [0.3, 0.2, 0], [1.6, 0.6, 1.4], lod === 0 ? 30 : lod === 1 ? 12 : 6, lod === 0 ? 0.55 : lod === 1 ? 0.85 : 1.35, ['#7d9a5a', '#93ab6b']));
  },
};

/** a boulder: a sphere pushed about by noise, flattened under, bleached above and weedy below */
export const rock: Kit = {
  id: 'rock',
  on: 'land', foundation: 1, clear: 0.8, instanced: true, range: [70, 220, 1600],
  size: (p) => ({ w: num(p, 'r', 0.8) * 1.7, d: num(p, 'r', 0.8) * 1.5, h: num(p, 'r', 0.8) * 1.2 }),
  solids: (p) => { const r = num(p, 'r', 0.8); return r < 0.5 ? [] : [{ half: [r * 0.7, r * 0.55, r * 0.62], at: [0, r * 0.3, 0] }]; },
  build(m, p, lod) {
    const r = num(p, 'r', 0.8), s = num(p, 'seed', 1) * 3.7, n = lod === 0 ? 20 : lod === 1 ? 11 : 6;
    m.weather({ foot: 0.8, footH: r * 0.5, patch: 0.7, toward: '#4c5236' }, num(p, 'seed', 1));
    m.patch('rock', n, Math.ceil(n * 0.6), (u, v) => {
      const a = -u * Math.PI * 2, b = (v - 0.5) * Math.PI, d: V3 = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)];
      // facets: the noise is stepped a little, so faces break along edges instead of rolling like dough
      const q = fbm(d[0] * 1.6 + s + d[1], d[2] * 1.6 - s + d[1] * 0.7, 4), k = r * (0.88 + 0.55 * (Math.round(q * 5) / 5) * 0.6 + 0.22 * q);
      return [d[0] * k, r * 0.28 + d[1] * k * 0.74, d[2] * k * 0.88];
    }, { tint: str(p, 'tint', '#e4dccd'), uvOf: (u, v) => [u * r * 5, v * r * 3] });
  },
};

export const PLANTS: Kit[] = [palm, reeds, dunegrass, shrub, pine, rock];
