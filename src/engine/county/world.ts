// A county as the engine rides it, built from its data: the height of the ground anywhere, the roads with their own
// smoothed height profiles (embankments, cuttings, bridges), the water levels, and the surface under any point.
// Pure functions of the data: the renderer, the physics colliders and the tests all ask the same questions here.
//
// Height, in three layers:
//   1. natural: each district's own hills (its `terrain` in county.json), blended across district borders, plus
//      the mesas and the quarry pit from the landmarks;
//   2. water: the sea floor and its beaches, the river's valley and channel, the reservoir, the marsh flats and the
//      dry wash, each carved to its own water level;
//   3. roads: every road gets a height profile, smoothed per road class, pinned to its junctions and lifted over
//      open water (bridges); the ground is graded to it across the road and its shoulders.
import { fbm, noise, smooth } from '../noise';
import { WATER } from './load';
import { cumulative, dist, polylineNearest, polySigned, segDist, SegmentGrid, smoothLine } from './geom';
import type { County, District, Road, RoadClass, Rules, SurfaceTable, Water, XZ } from './types';

/** sea level, metres */
export const SEA = 0;
/** how far the ground is graded to a road beyond its edge, metres */
export const SHOULDER = 14;
/** the road bed sits this far under the road surface (the deck's own lift above it is the mesh's) */
export const BED = 0.06;
/** the ground stays flat at the bed this far past a road's edge: its verge */
export const VERGE = 2.5;
/** how far a river's valley reaches from its edge into the hills */
const VALLEY_REACH = 260;
/** height of a bridge deck above the water under it */
const BRIDGE_CLEARANCE = 4;
/** metres over which one district's hills blend into the next */
const DISTRICT_BLEND = 300;
/** how far district borders wander either side of their polygon edges, on the ground */
const BORDER_WANDER = 160;
/** road profile smoothing radius (metres) per class: highways are the smoothest */
const PROFILE_SMOOTH: Record<string, number> = { highway: 90, main: 70, street: 40, back: 45, dirt: 25, rail: 120 };

export interface Roadway {
  id: string;
  name: string;
  class: string;
  cls: RoadClass;
  width: number;
  surface: string;
  from: string;
  to: string;
  pts: XZ[];
  cum: number[];
  length: number;
  /** road surface height at each point */
  y: number[];
  /** the point is on a bridge (open water under it: the ground is not graded to the road there) */
  bridge: boolean[];
}

export interface Ground {
  /** height of what you stand or ride on: a road (bridges included) or the ground */
  y: number;
  surface: string;
  road: Roadway | null;
  /** open water you'd sink in (sea, river, reservoir), with its level */
  water: { id: string; level: number } | null;
}

interface LineWater { w: Water; pts: XZ[]; cum: number[]; width: number; level: number[]; grid: SegmentGrid<number> }

export interface CountyWorld {
  county: County;
  rules: Rules;
  surfaces: SurfaceTable;
  roads: Roadway[];
  /** natural and water layers only (what roads are built over) */
  baseHeight(x: number, z: number): number;
  /** the ground's height, roads graded in */
  height(x: number, z: number): number;
  /** what is under (x, z): road deck or ground, its surface and any open water */
  ground(x: number, z: number): Ground;
  /** the same with no bridges: the land or the water under them */
  land(x: number, z: number): Ground;
  /** nearest road within `max` metres */
  nearestRoad(x: number, z: number, max?: number): { road: Roadway; d: number; s: number; i: number; y: number } | null;
  /** every road within `max` of (x, z): its nearest point's distance, surface height and segment */
  roadsNear(x: number, z: number, max: number): { road: Roadway; d: number; i: number; y: number }[];
  /** the district (x, z) is in, or the nearest one outside the county */
  districtAt(x: number, z: number): District;
  /** how much of each district's ground shows at (x, z), blended across borders (weights sum to 1) */
  districtWeights(x: number, z: number): [District, number][];
  /** the district whose ground shows most at (x, z): its offroad surface is the one under you */
  groundDistrict(x: number, z: number): District;
  /** how much beach (0..1) is at (x, z) */
  shore(x: number, z: number): number;
  /** how wet the ground is (0..1) just above open water */
  wetness(x: number, z: number): number;
  /** the sea, carried on past the county's edge */
  seaPolygons: XZ[][];
  /** the natural shoreline of a lake or marsh from the data (its polygon rounded off and wandering in coves) */
  shoreline(id: string): XZ[] | undefined;
  /** how much of a mesa's flat cap is at (x, z), 0..1 */
  mesaCap(x: number, z: number): number;
  /** 0..1: how much (x, z) lies on a mesa's walls or ledges, inside the foot of its talus */
  mesaWall(x: number, z: number): number;
  waterLevel(id: string, x?: number, z?: number): number;
  /** the level of a river whose water lies within `reach` metres of (x, z) (the lowest, if several), else null */
  riverNear(x: number, z: number, reach: number): number | null;
}

/** like smooth(), but with no jump in curvature where it starts and ends (6t⁵ - 15t⁴ + 10t³) */
function smoother(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** a smooth minimum: like Math.min, but rounding the crease where a and b cross over about `k` metres */
function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** interpolates a per-point array at `s` metres along a polyline */
/**
 * How much of a river's or wash's width it has `s` metres along it (`len` long): a river rises from a spring over its
 * first 260 m, a wash narrows and shallows into the land over 160 m at both ends, so neither starts or stops in a cut.
 */
export function lineTaper(kind: Water['kind'], s: number, len: number) {
  if (kind === 'wash') return smooth(0, 160, s) * smooth(0, 160, len - s);
  return smooth(0, 260, s);
}

function along(cum: number[], v: number[], s: number) {
  if (s <= 0) return v[0];
  const n = cum.length - 1;
  if (s >= cum[n]) return v[n];
  let lo = 0, hi = n;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= s) lo = m; else hi = m;
  }
  const u = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return v[lo] + (v[hi] - v[lo]) * u;
}

/**
 * Moving average over `r` metres (points are about evenly spaced). The window stays centred and narrows toward the
 * ends, which are kept, so the smoothed line runs into them without a step.
 */
function boxSmooth(v: number[], cum: number[], r: number) {
  if (v.length < 3) return v.slice();
  const step = cum[cum.length - 1] / (v.length - 1) || 1, K = Math.max(1, Math.round(r / step)), last = v.length - 1;
  const pre = [0];
  for (const x of v) pre.push(pre[pre.length - 1] + x);
  const out = v.slice();
  for (let i = 1; i < last; i++) {
    const k = Math.min(K, i, last - i);
    out[i] = (pre[i + k + 1] - pre[i - k]) / (2 * k + 1);
  }
  return out;
}

/**
 * A natural shoreline round a polygon: its corners rounded off (three passes of corner cutting), points every 20 m,
 * then each pushed out or in by up to `wander` metres of smooth noise, so the shore runs in coves and headlands and
 * never along a straight polygon edge.
 */
export function shoreline(poly: XZ[], seed: number, wander: number): XZ[] {
  let p = poly;
  for (let k = 0; k < 3; k++)
    p = p.flatMap((a, i) => {
      const b = p[(i + 1) % p.length];
      return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]] as XZ[];
    });
  const ring = [...p, p[0]], cum = cumulative(ring), L = cum[cum.length - 1], n = Math.max(12, Math.round(L / 20));
  // which way is out: the sign of the outline's area
  const area = p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0);
  const out: XZ[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const s = (k / n) * L;
    while (cum[i + 1] < s) i++;
    const a = ring[i], b = ring[i + 1], u = (s - cum[i]) / (cum[i + 1] - cum[i] || 1), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u;
    const nx = ((b[1] - a[1]) / len) * Math.sign(area), nz = (-(b[0] - a[0]) / len) * Math.sign(area);
    const d = wander * (1.3 * fbm(x / 240 + seed * 0.37, z / 240 - seed * 0.21, 4) + 0.35 * fbm(x / 60 - seed, z / 60 + seed, 2));
    out.push([x + nx * d, z + nz * d]);
  }
  return out;
}

export function buildWorld(county: County, rules: Rules, surfaces: SurfaceTable): CountyWorld {
  const districts = county.districts;
  const seed = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  const seeds = new Map(districts.map((d) => [d.id, seed(d.id)]));
  const mesas = county.landmarks.filter((l) => l.kind === 'mesa' && l.r && l.h);
  // a mesa's outline: its radius, stretched along a bearing and ragged, as a fraction (1 at the rim). The bearing is
  // the one that keeps it farthest from every road, so no road runs up its talus or along its cliff foot
  const nodeAt = new Map(county.nodes.map((n) => [n.id, [n.x, n.z] as XZ]));
  const roadPoints = county.roads.flatMap((r) => {
    const ctrl = [nodeAt.get(r.from)!, ...(r.via ?? []), nodeAt.get(r.to)!].filter(Boolean);
    return ctrl.slice(1).flatMap((b, i) => {
      const a = ctrl[i], n = Math.ceil(dist(a[0], a[1], b[0], b[1]) / 10);
      return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n] as XZ);
    });
  });
  const STRETCH = 1.35;
  const reachAt = (m: (typeof mesas)[number], bearing: number, stretch: number, x: number, z: number) => {
    const c = Math.cos(bearing), s = Math.sin(bearing), dx = x - m.x, dz = z - m.z;
    const u = (dx * c + dz * s) / stretch, v = -dx * s + dz * c;
    // the plan wanders (bays and buttresses), and erosion cuts narrow gullies back into the wall along its fractures
    const gully = (1 - Math.abs(noise(x * 0.055 + seed(m.id), z * 0.055))) ** 4;
    return (Math.hypot(u, v) / m.r!) * (1 + 0.16 * fbm(x * 0.012 + seed(m.id), z * 0.012, 3) + 0.05 * gully);
  };
  const bearings = new Map(mesas.map((m) => {
    const near = roadPoints.filter(([x, z]) => dist(x, z, m.x, m.z) < m.r! * STRETCH * 2.6);
    let best = 0, clear = -Infinity;
    for (let k = 0; k < 16; k++) {
      const b = (k / 16) * Math.PI, c = Math.min(Infinity, ...near.map(([x, z]) => reachAt(m, b, STRETCH, x, z)));
      if (c > clear) [best, clear] = [b, c];
    }
    // (where no bearing clears its roads, it stays round)
    return [m.id, clear >= 1.9 ? { bearing: best, stretch: STRETCH } : { bearing: 0, stretch: 1 }];
  }));
  const mesaReach = (m: (typeof mesas)[number], x: number, z: number) => {
    const o = bearings.get(m.id)!;
    return reachAt(m, o.bearing, o.stretch, x, z);
  };
  /** how much of a mesa's flat cap is at (x, z), 0..1 */
  const mesaCap = (x: number, z: number) => mesas.reduce((a, m) => Math.max(a, smooth(1.02, 0.9, mesaReach(m, x, z))), 0);
  const mesaWall = (x: number, z: number) => mesas.reduce((a, m) => Math.max(a, smooth(1.3, 1.17, mesaReach(m, x, z))), 0);
  const pits = county.landmarks.filter((l) => l.kind === 'pit');

  // ---- 1. natural ground
  // district borders on the ground wander (a domain warp), so no blend runs along a ruler-straight polygon edge
  const warp = (x: number, z: number): XZ => [x + BORDER_WANDER * fbm(x / 700 + 3.1, z / 700, 3), z + BORDER_WANDER * fbm(x / 700, z / 700 - 5.7, 3)];
  function natural(x: number, z: number) {
    let h = 0;
    for (const [d, w] of districtWeights(x, z)) h += w * hills(d, x, z);
    for (const m of mesas) {
      const d = mesaReach(m, x, z);
      if (d > 1.8) continue;
      // a flat cap (a little uneven) on sheer walls, standing on a talus apron of fallen rock: the lab's Dry Wash mesas
      // (the wall's band is wide enough, about 30 m across for Table Mesa, that a 4 m ground grid follows its curve
      // without folding it into pleats)
      const cap = smooth(1.08, 0.92, d), talus = 0.42 * smooth(1.8, 1.02, d) ** 1.4;
      // a ledge part way down, where a harder layer stands out as a bench before the lower wall drops to the talus; it
      // comes and goes round the mesa
      const ledge = (0.48 + 0.1 * fbm(x * 0.02, z * 0.02, 2)) * smooth(1.22, 1.12, d) * smooth(-0.05, 0.25, fbm(x * 0.006 + 3.1, z * 0.006, 2));
      // (smooth maxima: the cliff's foot meets the talus in a curve, not a crease the grid would saw into teeth)
      h += m.h! * -smin(smin(-cap, -talus, 0.08), -ledge, 0.05) + cap * 2 * fbm(x * 0.04, z * 0.04, 2);
    }
    for (const p of pits) h -= 16 * (1 - smooth(45, 110, dist(x, z, p.x, p.z)));
    return h;
  }
  function hills(d: District, x: number, z: number) {
    const t = d.terrain, k = seeds.get(d.id)!;
    const n = Math.max(0, fbm(x / t.scale + k, z / t.scale - k, 5) + 0.5);
    return t.base + t.relief * Math.pow(Math.min(1.4, n), 1.4) + 1.5 * fbm(x * 0.02, z * 0.02, 2);
  }
  /** how much of each district's ground shows at (x, z): weights summing to 1, blended across the borders */
  function districtWeights(x: number, z: number): [District, number][] {
    const out: [District, number][] = [];
    const [wx, wz] = warp(x, z);
    const sd = districts.map((d) => polySigned(wx, wz, d.polygon));
    // past the county's edge (outside every district) the borders carry on outward: distances count from the nearest
    // district, so the blend never snaps from one district to the next
    const lift = Math.min(0, Math.max(...sd));
    let sum = 0;
    districts.forEach((d, i) => {
      const w = smooth(-DISTRICT_BLEND / 2, DISTRICT_BLEND / 2, sd[i] - lift);
      if (w > 0) { out.push([d, w]); sum += w; }
    });
    return out.map(([d, w]) => [d, w / sum]);
  }
  /** the district whose ground shows most at (x, z) (its surface is the one under your wheels) */
  const groundDistrict = (x: number, z: number) => districtWeights(x, z).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const districtAt = (x: number, z: number) => {
    let best = districts[0], bestS = -Infinity;
    for (const d of districts) {
      const s = polySigned(x, z, d.polygon);
      if (s > bestS) { bestS = s; best = d; }
    }
    return best;
  };

  // ---- 2. water
  // a water polygon that touches the county's edge carries on past it (the sea runs out to the horizon)
  const B = county.bounds, BEYOND = 36000;
  const pastEdge = (poly: XZ[]): XZ[] => poly.map(([x, z]) => [
    x <= B.minX ? x - BEYOND : x >= B.maxX ? x + BEYOND : x,
    z <= B.minZ ? z - BEYOND : z >= B.maxZ ? z + BEYOND : z,
  ]);
  const sea = county.water.filter((w) => w.kind === 'sea' && w.polygon).map((w) => ({ ...w, polygon: pastEdge(w.polygon!) }));
  // past the county's edge the data's coast runs on ruler-straight; there it wanders in bays and headlands instead
  const seaSigned = (poly: XZ[], x: number, z: number) => {
    const out = Math.max(B.minX - x, x - B.maxX, B.minZ - z, z - B.maxZ, 0);
    const s = polySigned(x, z, poly);
    return out > 0 ? s + smooth(0, 900, out) * 320 * fbm(x / 1100 + 2.3, z / 1100 - 4.1, 4) : s;
  };
  // lakes and marshes keep the data's outline only as a guide: their shores are rounded off and wander in coves and
  // headlands, and a bounding box keeps the long outlines cheap to test against
  const shores = new Map(county.water.filter((w) => (w.kind === 'reservoir' || w.kind === 'marsh') && w.polygon).map((w) => [w.id, shoreline(w.polygon!, seed(w.id), w.kind === 'marsh' ? 45 : 70)]));
  const boxed = (w: Water) => {
    const polygon = shores.get(w.id)!, xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1]);
    return { ...w, polygon, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const };
  };
  /** signed distance into a lake's or marsh's shore (positive inside); -Infinity farther than `reach` outside its box */
  const lakeSigned = (w: ReturnType<typeof boxed>, x: number, z: number, reach: number) =>
    x < w.box[0] - reach || x > w.box[2] + reach || z < w.box[1] - reach || z > w.box[3] + reach ? -Infinity : polySigned(x, z, w.polygon);
  const marsh = county.water.filter((w) => w.kind === 'marsh' && w.polygon).map(boxed);
  const reservoirs = county.water.filter((w) => w.kind === 'reservoir' && w.polygon).map(boxed).map((w) => {
    // the water stands a little below the lowest ground round its shore
    const ring = w.polygon!.flatMap((p, i, a) => {
      const q = a[(i + 1) % a.length];
      return [0, 0.25, 0.5, 0.75].map((u) => natural(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u));
    });
    return { w, level: Math.min(...ring) - 1.5 };
  });
  // rivers and washes: their level falls steadily from the first point (upstream) to the last
  const lines: LineWater[] = county.water.filter((w) => w.line && w.width).map((w) => {
    const pts = smoothLine(w.line!, 20), cum = cumulative(pts);
    // the lower of the two banks (the sea and the marsh already carved in), which the water must stay under
    const bank = pts.map(([x, z], i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, o = w.width! / 2 + 4;
      return Math.min(withWater(x + nx * o, z + nz * o, natural(x + nx * o, z + nz * o), false), withWater(x - nx * o, z - nz * o, natural(x - nx * o, z - nz * o), false)) - 0.4;
    });
    let run = Infinity;
    const raw = pts.map(([x, z], i) => (run = Math.min(run, natural(x, z) - (w.kind === 'wash' ? 2.5 : 1.5), bank[i])));
    let level = boxSmooth(raw, cum, 200);
    // under both banks and monotone again after smoothing, and at sea level where it meets the sea
    for (let i = 0; i < level.length; i++) level[i] = Math.min(level[i], bank[i], i ? level[i - 1] : Infinity);
    if (w.kind === 'river') level = level.map((v) => Math.max(SEA + 0.05, v));
    const grid = new SegmentGrid<number>(128);
    grid.add(0, pts, w.width! / 2 + VALLEY_REACH);
    return { w, pts, cum, width: w.width!, level, grid };
  });
  const nearLine = (L: LineWater, x: number, z: number, reach: number) => {
    let bd = Infinity, bs = 0;
    for (const [, i] of reach <= L.width / 2 + VALLEY_REACH ? L.grid.at(x, z) : L.grid.near(x, z, reach)) {
      const a = L.pts[i], b = L.pts[i + 1], r = segDist(x, z, a[0], a[1], b[0], b[1]);
      if (r.d < bd) { bd = r.d; bs = L.cum[i] + r.u * (L.cum[i + 1] - L.cum[i]); }
    }
    return bd <= reach ? { d: bd, s: bs } : null;
  };

  // A river's cross-section at `d` metres from its centre line, `s` metres along it: a channel deepest in the middle
  // that shelves up to the water's edge, a low bank, a floodplain whose width wanders along the river, then valley sides
  // that start gentle and steepen into the hills.
  function riverProfile(lv: number, half: number, d: number, s: number) {
    // (a narrow river, toward its source, is shallow too; the bed shelves up to the water's edge at about 1 in 3, so the
    // ground meets the water at a slant the ground's mesh follows evenly)
    if (d < half) return Math.max(lv - 3.2 * Math.min(1, half / 8) * Math.pow(1 - (d / half) ** 2, 0.7), lv - (half - d) * 0.3);
    const plain = 18 + 30 * (fbm(s / 260, 7.3, 2) + 0.5), e = d - half;
    // the bank rises from the water's edge with no step: a step there let each ground triangle cut the waterline its own
    // way, into a sawtooth along both banks
    const bank = lv + 0.35 * smooth(0, 4, e) + 1.1 * smooth(0, 7, e);
    if (e < plain) return bank;
    const out = e - plain;
    return bank + out * 0.14 + out * out * 0.0016;
  }

  function withWater(x: number, z: number, h: number, rivers = true) {
    for (const w of sea) {
      const s = seaSigned(w.polygon!, x, z);
      if (s >= 0) h = Math.min(h, 0.6 - 12.6 * smooth(0, 160, s));
      else if (s > -320) h = 0.6 + -s * 0.025 + (h - 0.6 - -s * 0.025) * smooth(30, 300, -s); // the beach rises inland
    }
    for (const w of marsh) {
      const s = lakeSigned(w, x, z, 45);
      // mud flats a little above and below the pools' level, in broad shapes: their finest bumps (once 7 m across) were
      // finer than a far ground tile's cells, which sampled them into ragged dark patches standing in the water
      if (s > -40) h += (0.22 + 0.32 * fbm(x * 0.012, z * 0.012, 2) - h) * smooth(-40, 40, s);
    }
    for (const r of reservoirs) {
      // the bed shelves gently down from the shore, which stands just above the water and eases up into the land
      const s = lakeSigned(r.w, x, z, 75);
      if (s > -75) h = Math.min(h, s >= 0 ? r.level + 0.5 - Math.min(10, s * 0.1) : r.level + 0.5 + -s * 0.4);
    }
    if (!rivers) return h; // (while the rivers' own levels are being worked out)
    for (const L of lines) {
      const n = nearLine(L, x, z, L.width / 2 + VALLEY_REACH);
      if (!n) continue;
      const t = lineTaper(L.w.kind, n.s, L.cum[L.cum.length - 1]), lv = along(L.cum, L.level, n.s), half = (L.width / 2) * t;
      if (L.w.kind === 'wash') {
        // a dry wash: a flat gravel bed and low cut banks, easing out into the land toward its ends
        const bed = lv - 0.5 + Math.max(0, n.d - half + 6) * 0.32;
        if (bed < h) h += (bed - h) * Math.min(1, t * 1.5);
        continue;
      }
      // (the crease with the land is rounded over a metre, and hardly at all at the water's edge, so the rounding never
      // takes the bank down under the river's level there; a wider rounding growing outward dug a hollow behind the bank)
      const hw = Math.max(0.6, half), k = n.d < hw ? 0.1 : 0.1 + 0.9 * smooth(0, 10, n.d - hw);
      h = smin(h, riverProfile(lv, hw, n.d, n.s), k);
    }
    return h;
  }
  const baseHeight = (x: number, z: number) => withWater(x, z, natural(x, z));

  // open water at (x, z), with its level
  function waterAt(x: number, z: number): { id: string; level: number } | null {
    for (const w of sea) if (seaSigned(w.polygon!, x, z) >= 0) return { id: w.id, level: SEA };
    for (const r of reservoirs) if (lakeSigned(r.w, x, z, 0) >= 0 && baseHeight(x, z) < r.level) return { id: r.w.id, level: r.level };
    for (const L of lines) {
      if (L.w.kind !== 'river') continue;
      const n = nearLine(L, x, z, L.width / 2);
      if (n && n.d < Math.max(0.6, (L.width / 2) * lineTaper('river', n.s, L.cum[L.cum.length - 1]))) return { id: L.w.id, level: along(L.cum, L.level, n.s) };
    }
    return null;
  }

  // the level of a river whose water's edge lies within `reach` of (x, z): a coarse ground tile keeps its corners under
  // it, or its cells, wider than the channel, would draw land over the water in patches
  function riverNear(x: number, z: number, reach: number): number | null {
    let lv = Infinity;
    for (const L of lines) {
      if (L.w.kind !== 'river') continue;
      const n = nearLine(L, x, z, L.width / 2 + reach);
      if (n && n.d < Math.max(0.6, (L.width / 2) * lineTaper('river', n.s, L.cum[L.cum.length - 1])) + reach) lv = Math.min(lv, along(L.cum, L.level, n.s));
    }
    return lv < Infinity ? lv : null;
  }

  // ---- 3. roads
  // Junction heights first: each starts at its ground (or bridge-deck) height, then pairs joined by a road are pulled
  // together until no road would need more than its class's grade between them.
  const nodes = new Map(county.nodes.map((n) => [n.id, n]));
  const minY = new Map(county.nodes.map((n) => {
    const w = waterAt(n.x, n.z);
    return [n.id, w ? w.level + BRIDGE_CLEARANCE : -Infinity];
  }));
  const nodeY = new Map(county.nodes.map((n) => [n.id, Math.max(baseHeight(n.x, n.z), minY.get(n.id)!)]));
  // a road bends through a node along the line of the road that carries on from it (the only other road there, or,
  // where tracks join a pair of paved roads, the other of the pair unless it turns back on it), so the two join with one
  // tangent instead of at a corner
  const ctrlOf = (r: Road): XZ[] => [[nodes.get(r.from)!.x, nodes.get(r.from)!.z], ...(r.via ?? []), [nodes.get(r.to)!.x, nodes.get(r.to)!.z]];
  const roadsAt = new Map<string, Road[]>();
  for (const r of county.roads) for (const id of [r.from, r.to]) roadsAt.set(id, [...(roadsAt.get(id) ?? []), r]);
  const next = (r: Road, node: string) => { const c = ctrlOf(r); return r.from === node ? c[1] : c[c.length - 2]; };
  const unpaved = (r: Road) => ['dirt', 'gravel'].includes(rules.roadClasses[r.class].surface ?? '');
  const ahead = (r: Road, node: string): Road | undefined => {
    const at = roadsAt.get(node)!;
    if (at.length === 2) return at.find((q) => q !== r);
    if (unpaved(r) || at.filter((q) => !unpaved(q)).length !== 2) return undefined; // (a junction of paved roads keeps its corners)
    const n = nodes.get(node)!, [ax, az] = next(r, node), a = Math.atan2(az - n.z, ax - n.x);
    let best: Road | undefined, bend = Infinity;
    for (const q of at) {
      if (q === r || unpaved(q)) continue;
      const [bx, bz] = next(q, node), d = Math.abs(Math.PI - Math.abs(((Math.atan2(bz - n.z, bx - n.x) - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
      if (d < bend) { bend = d; best = q; }
    }
    return bend < (5 * Math.PI) / 9 ? best : undefined; // (a turn of more than 100° stays a corner)
  };
  const onward = (r: Road, node: string): XZ | undefined => {
    const o = ahead(r, node);
    if (!o) return undefined;
    if (roadsAt.get(node)!.length > 2 && ahead(o, node) !== r) return undefined;
    return next(o, node);
  };
  const shapes = county.roads.map((r: Road) => {
    const cls = rules.roadClasses[r.class];
    const pts = smoothLine(ctrlOf(r), 6, onward(r, r.from), onward(r, r.to)), cum = cumulative(pts);
    return { r, cls, pts, cum, length: cum[cum.length - 1], grade: cls.grade ?? 0.1 };
  });
  for (let it = 0; it < 400; it++) {
    let worst = 0;
    for (const e of shapes) {
      const ya = nodeY.get(e.r.from)!, yb = nodeY.get(e.r.to)!, lim = e.grade * e.length, d = ya - yb;
      const over = Math.abs(d) - lim;
      if (over <= 1e-9) continue;
      worst = Math.max(worst, over);
      // meet in the middle, unless one end may not go lower (a deck over water)
      const sgn = Math.sign(d);
      let da = -sgn * over / 2, db = sgn * over / 2;
      if (ya + da < minY.get(e.r.from)!) { da = minY.get(e.r.from)! - ya; db = sgn * over + da; }
      if (yb + db < minY.get(e.r.to)!) { db = minY.get(e.r.to)! - yb; da = -sgn * over + db; }
      nodeY.set(e.r.from, ya + da);
      nodeY.set(e.r.to, yb + db);
    }
    if (worst < 1e-6) break;
  }

  // Each road's profile: the ground under it, decks over open water, smoothed per class, then held inside its grade:
  // within reach of both junctions (a cone from each end) and of the point before it.
  const roads: Roadway[] = shapes.map(({ r, cls, pts, cum, length, grade }) => {
    const ford = /ford/i.test(r.bridges ?? '');
    const water = pts.map(([x, z]) => (ford ? null : waterAt(x, z)));
    const deck = (i: number, v: number) => (water[i] ? Math.max(v, water[i]!.level + BRIDGE_CLEARANCE) : v);
    let y = pts.map(([x, z], i) => deck(i, baseHeight(x, z)));
    const R = PROFILE_SMOOTH[r.class] ?? 50;
    for (let k = 0; k < 3; k++) y = boxSmooth(y, cum, R).map((v, i) => deck(i, v));
    const ya = nodeY.get(r.from)!, yb = nodeY.get(r.to)!, last = y.length - 1;
    y[0] = ya;
    y[last] = yb;
    for (let i = 1; i < last; i++) {
      const lo = Math.max(ya - grade * cum[i], yb - grade * (length - cum[i])), hi = Math.min(ya + grade * cum[i], yb + grade * (length - cum[i]));
      y[i] = lo > hi ? ya + ((yb - ya) * cum[i]) / length : Math.min(hi, Math.max(lo, y[i]));
    }
    for (let i = 1; i < last; i++) {
      const run = cum[i] - cum[i - 1];
      y[i] = Math.min(y[i - 1] + grade * run, Math.max(y[i - 1] - grade * run, y[i]));
    }
    return {
      id: r.id, name: r.name, class: r.class, cls, width: cls.width!, surface: cls.surface!, from: r.from, to: r.to,
      pts, cum, length, y, bridge: water.map((w) => !!w),
    };
  });
  const roadGrid = new SegmentGrid<Roadway>(64);
  for (const r of roads) roadGrid.add(r, r.pts, r.width / 2 + SHOULDER);

  type Near = { road: Roadway; d: number; s: number; i: number; y: number };
  /** nearest road edge among `cands` within `max` metres (at a junction the wider road keeps its full width) */
  function nearestOf(cands: Iterable<[Roadway, number]>, x: number, z: number, max: number): Near | null {
    let best: (Near & { edge: number }) | null = null;
    for (const [r, i] of cands) {
      const a = r.pts[i], b = r.pts[i + 1], n = segDist(x, z, a[0], a[1], b[0], b[1]);
      if (n.d > max) continue;
      const edge = n.d - r.width / 2;
      if (best && edge >= best.edge) continue;
      best = { road: r, d: n.d, s: r.cum[i] + n.u * (r.cum[i + 1] - r.cum[i]), i, y: r.y[i] + (r.y[i + 1] - r.y[i]) * n.u, edge };
    }
    return best && { road: best.road, d: best.d, s: best.s, i: best.i, y: best.y };
  }
  const nearestRoad = (x: number, z: number, max = 160) => nearestOf(roadGrid.near(x, z, max), x, z, max);
  const roadsNear = (x: number, z: number, max: number) => {
    const best = new Map<Roadway, { road: Roadway; d: number; i: number; y: number }>();
    for (const [r, i] of roadGrid.near(x, z, max)) {
      const a = r.pts[i], b = r.pts[i + 1], n = segDist(x, z, a[0], a[1], b[0], b[1]);
      if (n.d > max || n.d >= (best.get(r)?.d ?? Infinity)) continue;
      best.set(r, { road: r, d: n.d, i, y: r.y[i] + (r.y[i + 1] - r.y[i]) * n.u });
    }
    return [...best.values()];
  };
  // Every road's segments are in the grid cells within its half width plus shoulder: the ground and the surface only
  // care about roads that close, so they read the one cell holding (x, z).
  const ROAD_REACH = SHOULDER + Math.max(...roads.map((r) => r.width / 2));
  const roadHere = (x: number, z: number) => nearestOf(roadGrid.at(x, z), x, z, ROAD_REACH);

  // The road bed sits just under the road surface and the shoulders grade back to the natural ground. Each road near
  // (x, z) pulls the ground toward its bed, by a weight that is 1 across the road and its verge and falls to 0 at the
  // shoulder's edge; where shoulders overlap the pulls blend, so the land is continuous (taking the lowest road's
  // graded height instead left a step of a metre or more where a low road's shoulder ended beside a road on fill).
  // Then each road caps the ground: at its bed across the road and verge, so where roads meet the land stays under
  // every deck and a climbing road's shoulder never comes up through the road it leaves; rising gently past that.

  // Each road's distance from (x, z) and its bed there, as a soft nearest over its segments: each segment's distance and
  // bed weighted by exp(-(its distance - the nearest's) / SOFT), a segment past either end weighing less as it gets
  // farther past it. Where the nearest point jumps from one segment to another (on the inside of a bend, along the line
  // where two of its segments are equally near) the plain nearest left a crease in the graded land: a ridge in a
  // cutting, a notch beside the road's corner (beside Three Forks' back road); the soft one rounds it over a few metres.
  // Along a straight road the two segments at a point weigh 1 between them, so it is the plain distance there.
  // (Running sums rescaled as a nearer segment turns up, in maps reused, so height() allocates nothing.)
  const SOFT = 1.5, ENDS = 1;
  const nearD = new Map<Roadway, number>(), nearB = new Map<Roadway, number>(), underB = new Map<Roadway, number>();
  const sumW = new Map<Roadway, number>(), sumD = new Map<Roadway, number>(), sumBW = new Map<Roadway, number>(), sumB = new Map<Roadway, number>();
  function height(x: number, z: number) {
    const h = baseHeight(x, z);
    nearD.clear();
    nearB.clear();
    underB.clear();
    sumW.clear();
    sumD.clear();
    sumBW.clear();
    sumB.clear();
    for (const [r, i] of roadGrid.at(x, z)) {
      const a = r.pts[i], b = r.pts[i + 1], n = segDist(x, z, a[0], a[1], b[0], b[1]), half = r.width / 2;
      if (n.d > half + SHOULDER) continue;
      // open water under a bridge stays open
      const bed = r.bridge[i] && r.bridge[i + 1] ? NaN : r.y[i] + (r.y[i + 1] - r.y[i]) * n.u - BED;
      // (on the inside of a bend the deck's cross-sections overlap: the ground stays under the lowest one over it)
      if (n.d <= half && n.u > 0 && n.u < 1 && !Number.isNaN(bed)) underB.set(r, Math.min(underB.get(r) ?? Infinity, bed));
      // how far (x, z) lies along the segment inside its nearer end, metres (negative past it)
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L;
      const ends = 1e-6 + smooth(-ENDS, ENDS, Math.min(t, L - t));
      let m = nearD.get(r);
      if (m === undefined || n.d < m) {
        // a new nearest: it sets the scale, the sums so far shrink to it
        const k = m === undefined ? 0 : Math.exp(-(m - n.d) / SOFT);
        sumW.set(r, (sumW.get(r) ?? 0) * k);
        sumD.set(r, (sumD.get(r) ?? 0) * k);
        sumBW.set(r, (sumBW.get(r) ?? 0) * k);
        sumB.set(r, (sumB.get(r) ?? 0) * k);
        nearD.set(r, (m = n.d));
        nearB.set(r, bed);
      }
      const w = ends * Math.exp(-(n.d - m) / SOFT);
      sumW.set(r, sumW.get(r)! + w);
      sumD.set(r, sumD.get(r)! + w * n.d);
      if (!Number.isNaN(bed)) {
        sumBW.set(r, sumBW.get(r)! + w);
        sumB.set(r, sumB.get(r)! + w * bed);
      }
    }
    let W = 0, pull = 0, cap = Infinity;
    for (const r of nearD.keys()) {
      // (a road whose nearest point is on a bridge leaves the ground alone, as before)
      if (Number.isNaN(nearB.get(r)!) || !sumBW.get(r)) continue;
      const d = sumD.get(r)! / sumW.get(r)!, bed = Math.min(sumB.get(r)! / sumBW.get(r)!, underB.get(r) ?? Infinity);
      // (a smootherstep: a smoothstep's curvature jumps where it starts and ends, a fold in the land along the verge)
      const half = r.width / 2, s = smoother(half + VERGE, half + SHOULDER, d), w = 1 - s;
      W += w;
      pull += w * bed;
      // (rising past the verge at up to 1 in 2, eased in over 2 m: a sudden change of slope is a fold in the land)
      const u = Math.max(0, d - half - VERGE);
      cap = Math.min(cap, bed + (h - bed) * s + (u < 2 ? (u * u) / 8 : u / 2 - 0.5));
    }
    if (W === 0) return h;
    return Math.min(W <= 1 ? h + pull - W * h : pull / W, cap);
  }

  function ground(x: number, z: number): Ground {
    return onRoad(roadHere(x, z)) ?? offRoad(x, z);
  }
  function land(x: number, z: number): Ground {
    // (a road whose nearest point is on a bridge is left out whole, as height() leaves it: the rounded end of its first
    // stretch on land would reach back under the bridge)
    const roads = roadsNear(x, z, ROAD_REACH).filter((n) => !(n.road.bridge[n.i] && n.road.bridge[n.i + 1]));
    return onRoad(nearestOf(roads.map((n): [Roadway, number] => [n.road, n.i]), x, z, ROAD_REACH)) ?? offRoad(x, z);
  }
  const onRoad = (n: Near | null): Ground | null => (n && n.d <= n.road.width / 2 ? { y: n.y, surface: n.road.surface, road: n.road, water: null } : null);
  function offRoad(x: number, z: number): Ground {
    const y = height(x, z);
    const water = waterAt(x, z);
    if (water && y < water.level) return { y, surface: WATER, road: null, water };
    for (const w of county.water) {
      if (!w.surface) continue;
      if (w.polygon && polySigned(x, z, w.polygon) >= 0) return { y, surface: w.surface, road: null, water: null };
      const L = lines.find((l) => l.w === w);
      // (its bed is as wide as its channel there, so it narrows out with it)
      const n = L ? nearLine(L, x, z, L.width / 2) : null;
      if (n && n.d <= (L!.width / 2) * lineTaper(w.kind, n.s, L!.cum[L!.cum.length - 1])) return { y, surface: w.surface, road: null, water: null };
    }
    const d = groundDistrict(x, z);
    if (d.shore && shore(x, z) > 0.5) return { y, surface: d.shore.surface, road: null, water: null };
    return { y, surface: d.offroad, road: null, water: null };
  }

  /** the beach: 1 at the sea's edge, fading to 0 at the district's shore width and a half */
  function shore(x: number, z: number) {
    const d = groundDistrict(x, z);
    if (!d.shore) return 0;
    let s = -Infinity;
    for (const w of sea) s = Math.max(s, seaSigned(w.polygon!, x, z));
    return s >= 0 ? 1 : 1 - smooth(d.shore.width * 0.6, d.shore.width * 1.4, -s);
  }

  /** how wet the ground is (0..1): dark, damp ground just above the water's edge of the river, the reservoir and the sea */
  function wetness(x: number, z: number) {
    const h = baseHeight(x, z);
    let level = -Infinity;
    for (const L of lines) {
      if (L.w.kind !== 'river') continue;
      const n = nearLine(L, x, z, L.width / 2 + 30);
      if (n) level = Math.max(level, along(L.cum, L.level, n.s));
    }
    for (const r of reservoirs) if (lakeSigned(r.w, x, z, 60) > -60) level = Math.max(level, r.level);
    for (const w of sea) if (seaSigned(w.polygon!, x, z) > -40) level = Math.max(level, SEA + 0.6);
    return level === -Infinity ? 0 : 1 - smooth(0.15, 1.1, h - level);
  }

  function waterLevel(id: string, x = 0, z = 0) {
    if (sea.some((w) => w.id === id)) return SEA;
    const r = reservoirs.find((r) => r.w.id === id);
    if (r) return r.level;
    if (marsh.some((w) => w.id === id)) return 0.3;
    const L = lines.find((l) => l.w.id === id);
    if (L) {
      const n = polylineNearest(x, z, L.pts, L.cum);
      return along(L.cum, L.level, n.s);
    }
    throw new Error(`no water ${id}`);
  }

  return { county, rules, surfaces, roads, baseHeight, height, ground, land, nearestRoad, roadsNear, districtAt, districtWeights, groundDistrict, shore, wetness, seaPolygons: sea.map((w) => w.polygon!), shoreline: (id) => shores.get(id), mesaCap, mesaWall, waterLevel, riverNear };
}

/** the level along a river or wash at each of its smoothed points (for drawing its water) */
export function lineLevels(world: CountyWorld, w: Water) {
  const pts = smoothLine(w.line!, 20);
  return { pts, levels: pts.map(([x, z]) => world.waterLevel(w.id, x, z)) };
}
