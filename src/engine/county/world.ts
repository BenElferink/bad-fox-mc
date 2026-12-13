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
import { fbm, smooth } from '../noise';
import { WATER } from './load';
import { cumulative, dist, polylineNearest, polySigned, segDist, SegmentGrid, smoothLine } from './geom';
import type { County, District, Road, RoadClass, Rules, SurfaceTable, Water, XZ } from './types';

/** sea level, metres */
export const SEA = 0;
/** how far the ground is graded to a road beyond its edge, metres */
const SHOULDER = 14;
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
  /** nearest road within `max` metres */
  nearestRoad(x: number, z: number, max?: number): { road: Roadway; d: number; s: number; i: number; y: number } | null;
  /** the district (x, z) is in, or the nearest one outside the county */
  districtAt(x: number, z: number): District;
  /** how much of each district's ground shows at (x, z), blended across borders (weights sum to 1) */
  districtWeights(x: number, z: number): [District, number][];
  /** the district whose ground shows most at (x, z): its offroad surface is the one under you */
  groundDistrict(x: number, z: number): District;
  /** how much beach (0..1) is at (x, z) */
  shore(x: number, z: number): number;
  /** the sea, carried on past the county's edge */
  seaPolygons: XZ[][];
  waterLevel(id: string, x?: number, z?: number): number;
}

/** interpolates a per-point array at `s` metres along a polyline */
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

export function buildWorld(county: County, rules: Rules, surfaces: SurfaceTable): CountyWorld {
  const districts = county.districts;
  const seed = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  const seeds = new Map(districts.map((d) => [d.id, seed(d.id)]));
  const mesas = county.landmarks.filter((l) => l.kind === 'mesa' && l.r && l.h);
  const pits = county.landmarks.filter((l) => l.kind === 'pit');

  // ---- 1. natural ground
  // district borders on the ground wander (a domain warp), so no blend runs along a ruler-straight polygon edge
  const warp = (x: number, z: number): XZ => [x + BORDER_WANDER * fbm(x / 700 + 3.1, z / 700, 3), z + BORDER_WANDER * fbm(x / 700, z / 700 - 5.7, 3)];
  function natural(x: number, z: number) {
    let h = 0;
    for (const [d, w] of districtWeights(x, z)) h += w * hills(d, x, z);
    for (const m of mesas) {
      const r = m.r! * (1 + 0.14 * fbm(x * 0.012 + m.x, z * 0.012, 3)), d = dist(x, z, m.x, m.z);
      if (d > r * 2.2) continue;
      // a flat cap on sheer walls, with a talus apron at the foot
      h += m.h! * (1 - smooth(r, r + Math.max(18, r * 0.18), d)) + m.h! * 0.18 * (1 - smooth(r, r * 2.1, d));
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
  const B = county.bounds, BEYOND = 14000;
  const pastEdge = (poly: XZ[]): XZ[] => poly.map(([x, z]) => [
    x <= B.minX ? x - BEYOND : x >= B.maxX ? x + BEYOND : x,
    z <= B.minZ ? z - BEYOND : z >= B.maxZ ? z + BEYOND : z,
  ]);
  const sea = county.water.filter((w) => w.kind === 'sea' && w.polygon).map((w) => ({ ...w, polygon: pastEdge(w.polygon!) }));
  const marsh = county.water.filter((w) => w.kind === 'marsh' && w.polygon);
  const reservoirs = county.water.filter((w) => w.kind === 'reservoir' && w.polygon).map((w) => {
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
    let run = Infinity;
    const raw = pts.map(([x, z]) => (run = Math.min(run, natural(x, z) - (w.kind === 'wash' ? 2.5 : 1.5))));
    let level = boxSmooth(raw, cum, 200);
    // monotone again after smoothing, and at sea level where it meets the sea
    for (let i = 1; i < level.length; i++) level[i] = Math.min(level[i], level[i - 1]);
    if (w.kind === 'river') level = level.map((v) => Math.max(SEA + 0.25, v));
    const grid = new SegmentGrid<number>(128);
    grid.add(0, pts, w.width! / 2 + 120);
    return { w, pts, cum, width: w.width!, level, grid };
  });
  const nearLine = (L: LineWater, x: number, z: number, reach: number) => {
    let bd = Infinity, bs = 0;
    for (const [, i] of reach <= L.width / 2 + 120 ? L.grid.at(x, z) : L.grid.near(x, z, reach)) {
      const a = L.pts[i], b = L.pts[i + 1], r = segDist(x, z, a[0], a[1], b[0], b[1]);
      if (r.d < bd) { bd = r.d; bs = L.cum[i] + r.u * (L.cum[i + 1] - L.cum[i]); }
    }
    return bd <= reach ? { d: bd, s: bs } : null;
  };

  function withWater(x: number, z: number, h: number) {
    for (const w of sea) {
      const s = polySigned(x, z, w.polygon!);
      if (s >= 0) h = Math.min(h, 0.6 - 12.6 * smooth(0, 160, s));
      else if (s > -320) h = 0.6 + -s * 0.025 + (h - 0.6 - -s * 0.025) * smooth(30, 300, -s); // the beach rises inland
    }
    for (const w of marsh) {
      const s = polySigned(x, z, w.polygon!);
      if (s > -40) h += (0.22 + 0.32 * fbm(x * 0.035, z * 0.035, 3) - h) * smooth(-40, 40, s);
    }
    for (const r of reservoirs) {
      const s = polySigned(x, z, r.w.polygon!);
      if (s > -70) h = Math.min(h, s >= 0 ? r.level - 1.2 - Math.min(9, s * 0.09) : r.level + 0.8 + -s * 0.45);
    }
    for (const L of lines) {
      const n = nearLine(L, x, z, L.width / 2 + 120);
      if (!n) continue;
      const lv = along(L.cum, L.level, n.s), half = L.width / 2;
      // a flat bed, then valley walls no steeper than the slope
      const bed = L.w.kind === 'wash' ? lv - 0.5 : lv - 2.5, slope = L.w.kind === 'wash' ? 0.32 : 0.45;
      h = Math.min(h, bed + Math.max(0, n.d - half + (L.w.kind === 'wash' ? 6 : 3)) * slope);
    }
    return h;
  }
  const baseHeight = (x: number, z: number) => withWater(x, z, natural(x, z));

  // open water at (x, z), with its level
  function waterAt(x: number, z: number): { id: string; level: number } | null {
    for (const w of sea) if (polySigned(x, z, w.polygon!) >= 0) return { id: w.id, level: SEA };
    for (const r of reservoirs) if (polySigned(x, z, r.w.polygon!) >= 0) return { id: r.w.id, level: r.level };
    for (const L of lines) {
      if (L.w.kind !== 'river') continue;
      const n = nearLine(L, x, z, L.width / 2);
      if (n) return { id: L.w.id, level: along(L.cum, L.level, n.s) };
    }
    return null;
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
  const shapes = county.roads.map((r: Road) => {
    const a = nodes.get(r.from)!, b = nodes.get(r.to)!, cls = rules.roadClasses[r.class];
    const pts = smoothLine([[a.x, a.z], ...(r.via ?? []), [b.x, b.z]]), cum = cumulative(pts);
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
  // Every road's segments are in the grid cells within its half width plus shoulder: the ground and the surface only
  // care about roads that close, so they read the one cell holding (x, z).
  const ROAD_REACH = SHOULDER + Math.max(...roads.map((r) => r.width / 2));
  const roadHere = (x: number, z: number) => nearestOf(roadGrid.at(x, z), x, z, ROAD_REACH);

  // The road bed sits just under the road surface and the shoulders grade back to the natural ground. Each road near
  // (x, z) asks for its own graded height, and the ground takes the lowest: where roads meet it stays under every
  // deck, so a climbing road's shoulder never comes up through the road it leaves.
  const BED = 0.12;
  // each road's nearest point to (x, z): its distance and its graded height there (reused, so height() allocates nothing)
  const nearD = new Map<Roadway, number>(), nearY = new Map<Roadway, number>();
  function height(x: number, z: number) {
    const h = baseHeight(x, z);
    nearD.clear();
    nearY.clear();
    for (const [r, i] of roadGrid.at(x, z)) {
      const a = r.pts[i], b = r.pts[i + 1], n = segDist(x, z, a[0], a[1], b[0], b[1]);
      const half = r.width / 2;
      if (n.d > half + SHOULDER || n.d >= (nearD.get(r) ?? Infinity)) continue;
      nearD.set(r, n.d);
      if (r.bridge[i] && r.bridge[i + 1]) {
        nearY.set(r, Infinity); // open water under a bridge stays open
        continue;
      }
      const bed = r.y[i] + (r.y[i + 1] - r.y[i]) * n.u - BED;
      nearY.set(r, bed + (h - bed) * smooth(half + 0.5, half + SHOULDER, n.d));
    }
    let y = Infinity;
    for (const v of nearY.values()) y = Math.min(y, v);
    return y === Infinity ? h : y;
  }

  function ground(x: number, z: number): Ground {
    const n = roadHere(x, z);
    if (n && n.d <= n.road.width / 2) return { y: n.y, surface: n.road.surface, road: n.road, water: null };
    const y = height(x, z);
    const water = waterAt(x, z);
    if (water && y < water.level) return { y, surface: WATER, road: null, water };
    for (const w of county.water) {
      if (!w.surface) continue;
      if (w.polygon && polySigned(x, z, w.polygon) >= 0) return { y, surface: w.surface, road: null, water: null };
      const L = lines.find((l) => l.w === w);
      if (L && nearLine(L, x, z, L.width / 2)) return { y, surface: w.surface, road: null, water: null };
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
    for (const w of sea) s = Math.max(s, polySigned(x, z, w.polygon!));
    return s >= 0 ? 1 : 1 - smooth(d.shore.width * 0.6, d.shore.width * 1.4, -s);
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

  return { county, rules, surfaces, roads, baseHeight, height, ground, nearestRoad, districtAt, districtWeights, groundDistrict, shore, seaPolygons: sea.map((w) => w.polygon!), waterLevel };
}

/** the level along a river or wash at each of its smoothed points (for drawing its water) */
export function lineLevels(world: CountyWorld, w: Water) {
  const pts = smoothLine(w.line!, 20);
  return { pts, levels: pts.map(([x, z]) => world.waterLevel(w.id, x, z)) };
}
