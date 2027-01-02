// The rules of standing somewhere: footprints, what they may touch, and the height they stand at. The resolver places by
// these rules and the check (check.ts) reads the result back with them.
import { polySigned } from '../../engine/county/geom';
import { junctions } from '../../engine/county/mesh';
import { BED, type CountyWorld } from '../../engine/county/world';
import { TILE } from '../../engine/stream/chunks';
import { clearOf, type Kit, type Params } from '../kit/kit';

/** a footprint: w along its own x, d along its z, turned yaw (radians) */
export interface Foot { x: number; z: number; yaw: number; w: number; d: number }

export interface Placement extends Foot {
  id: string;
  kit: string;
  p: Params;
  y: number;
  h: number;
  /** how it leans, for kits that do: the rise per metre along its own x and z */
  tilt?: [number, number];
  /** the deck it stands on */
  deck?: string;
}

/** a point in a footprint's frame, in the world */
export const local = (f: { x: number; z: number; yaw: number }, lx: number, lz: number): [number, number] => {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  return [f.x + lx * c + lz * s, f.z - lx * s + lz * c];
};
/** a world point in a footprint's frame */
export const inside = (f: Foot, x: number, z: number): [number, number] => {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw), dx = x - f.x, dz = z - f.z;
  return [dx * c - dz * s, dx * s + dz * c];
};
export const contains = (f: Foot, x: number, z: number, grow = 0) => {
  const [a, b] = inside(f, x, z);
  return Math.abs(a) <= f.w / 2 + grow && Math.abs(b) <= f.d / 2 + grow;
};

/** points over a footprint, its corners among them, at most `step` apart */
export function samples(f: Foot, step = 2): [number, number][] {
  const nx = Math.max(1, Math.ceil(f.w / step)), nz = Math.max(1, Math.ceil(f.d / step)), out: [number, number][] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) out.push(local(f, (i / nx - 0.5) * f.w, (j / nz - 0.5) * f.d));
  return out;
}

/** two footprints touch (separating axes) by more than `slack` metres */
export function touch(a: Foot, b: Foot, slack = 0.02) {
  const axes = [a, b].flatMap((f) => [[Math.cos(f.yaw), -Math.sin(f.yaw)], [Math.sin(f.yaw), Math.cos(f.yaw)]]);
  const reach = (f: Foot, ax: number, az: number) => {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    return (Math.abs(c * ax - s * az) * f.w + Math.abs(s * ax + c * az) * f.d) / 2;
  };
  return axes.every(([ax, az]) => Math.abs((b.x - a.x) * ax + (b.z - a.z) * az) < reach(a, ax, az) + reach(b, ax, az) - slack);
}

/** metres from a point to the nearest road's edge (negative on the road), up to `max`; a junction's plate, out to its kerb arcs, is road too */
export function roadEdge(world: CountyWorld, x: number, z: number, max = 24) {
  let best = max;
  for (const r of world.roadsNear(x, z, max + 8)) best = Math.min(best, r.d - r.road.width / 2);
  for (const j of junctions(world).apronsNear(x, z)) best = Math.min(best, -polySigned(x, z, j.poly));
  return best;
}

/** what a placement belongs to: the site, row or line in its id */
export const owner = (id: string) => id.slice(0, id.lastIndexOf('/'));
/** lengths of one wall, fence or rail meet at their ends and overlap a little on the inside of a bend */
const LENGTHS = new Set(['seawall', 'fence', 'guardrail', 'fortwall']);
export const joined = (a: { id: string; kit: string }, b: { id: string; kit: string }) => a.kit === b.kit && LENGTHS.has(a.kit) && owner(a.id) === owner(b.id);

/** footprints by 16 m cell */
const CELL = 16;
export class Occupancy {
  private cells = new Map<string, Placement[]>();
  private *keys(f: Foot) {
    const r = Math.abs(Math.cos(f.yaw)), q = Math.abs(Math.sin(f.yaw)), ex = (f.w * r + f.d * q) / 2, ez = (f.w * q + f.d * r) / 2;
    for (let i = Math.floor((f.x - ex) / CELL); i <= Math.floor((f.x + ex) / CELL); i++)
      for (let j = Math.floor((f.z - ez) / CELL); j <= Math.floor((f.z + ez) / CELL); j++) yield `${i},${j}`;
  }
  add(p: Placement) {
    for (const k of this.keys(p)) { const c = this.cells.get(k); if (c) c.push(p); else this.cells.set(k, [p]); }
  }
  /** what a footprint would stand in (things on a deck only meet what is on the same deck) */
  hit(f: Foot & { id: string; kit: string; deck?: string }): Placement | null {
    for (const k of this.keys(f)) for (const o of this.cells.get(k) ?? []) if (o.id !== f.id && o.id !== f.deck && o.deck === f.deck && !joined(f, o) && touch(f, o)) return o;
    return null;
  }
  /** the first thing covering a point */
  over(x: number, z: number) {
    return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)?.find((o) => contains(o, x, z));
  }
  /** whether a point is within `grow` of anything standing on the ground, decks included */
  covered(x: number, z: number, grow = 0) {
    for (const o of this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) if (contains(o, x, z, grow)) return true;
    return false;
  }
}

/** the step up onto a deck or a building's floor that still reads as built: a kerb and a bit */
export const LIP = 0.03;
/** a road's drawn surface is this much over its height (county/mesh.ts LIFT) */
export const ROAD_TOP = 0.05;

/** the finest ground tiles' cells (stream/chunks.ts DETAIL[0]): between their corners the land is drawn flat */
const CELL_DRAWN = TILE / 64;
/** the land's height as its finest tile draws it, so small things stand on what is seen: on a slope the two differ by up to 20 cm */
export function land(world: CountyWorld, x: number, z: number) {
  const C = CELL_DRAWN, i = Math.floor(x / C), j = Math.floor(z / C), u = x / C - i, v = z / C - j, h = (a: number, b: number) => world.height(a * C, b * C);
  // (each cell is split from its north-east corner to its south-west one, as county/mesh.ts's fineGround reads it)
  return u + v <= 1
    ? h(i, j) * (1 - u - v) + h(i + 1, j) * u + h(i, j + 1) * v
    : h(i + 1, j + 1) * (u + v - 1) + h(i, j + 1) * (1 - u) + h(i + 1, j) * (1 - v);
}

/**
 * What a sidewalk is laid on: the bed of the road beside it. Along a road the land is graded to that very height; at a
 * junction another road's grading takes it up to 25 cm lower, and the sidewalk would dip under the plate's edge.
 */
export function roadBed(world: CountyWorld, x: number, z: number) {
  const r = world.nearestRoad(x, z, 12);
  return r ? r.y - BED : world.height(x, z);
}
/** the top of the paving a small thing stands on */
export const pavingTop = (world: CountyWorld, kit: Kit, x: number, z: number) => (kit.kerbside ? roadBed(world, x, z) : land(world, x, z)) + (kit.lift ?? 0);

/** the plane under a footprint's corners: its height in the middle, its slopes, and how far a corner is off it */
export function plane(world: CountyWorld, f: Foot) {
  const [a, b, c, d] = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => {
    const g = world.ground(...local(f, (i * f.w) / 2, (j * f.d) / 2));
    return g.y + (g.road ? ROAD_TOP : 0);
  });
  const tilt: [number, number] = [(b + d - a - c) / 2 / f.w, (c + d - a - b) / 2 / f.d];
  return { y: (a + b + c + d) / 4, tilt, off: Math.abs(a - b - c + d) / 4 };
}

/** what is built up from the ground or the seabed to a height of its own, rather than standing on it */
export const BUILT: ReadonlySet<string> = new Set(['deck', 'ramp', 'seawall']);

export interface Stand { y: number; /** the lowest ground under it */ low: number; tilt?: [number, number] }
/**
 * Where a kit stands with this footprint: its height, or why it can't. Land kits stand on the highest ground under them
 * (their foundations reach down to the rest), small ones on the ground at their middle, ones that tilt on the plane
 * under their four corners; water kits float.
 */
export function stand(world: CountyWorld, kit: Kit, p: Params, f: Foot, minY = -Infinity): Stand | string {
  const built = BUILT.has(kit.id), clear = clearOf(kit, p), big = Math.max(f.w, f.d);
  const pts = samples(f, Math.max(2, big / 30));
  let hi = -Infinity, low = Infinity, wet = 0, level = 0;
  for (const [x, z] of pts) {
    if (!kit.overhead) {
      const e = roadEdge(world, x, z, Math.max(4, clear + 1));
      if (e < clear) return `${(clear - e).toFixed(1)} m too near a road`;
    }
    const g = world.ground(x, z);
    if (g.water) { wet++; level = g.water.level; }
    hi = Math.max(hi, g.y);
    low = Math.min(low, g.y);
  }
  if (kit.on === 'water') {
    if (wet < pts.length) return 'partly on dry land';
    if (hi > level - (kit.draft ?? 0.3)) return `aground: the bed is ${(level - hi).toFixed(1)} m down and it draws ${kit.draft ?? 0.3}`;
    return { y: level, low };
  }
  if (kit.drape) return wet ? 'in water' : { y: world.height(f.x, f.z), low };
  if (built) return { y: Math.max(minY, hi + LIP), low }; // (their piles and walls go down into the water)
  if (wet) return 'in water';
  if (kit.tilt) {
    const { y, tilt, off } = plane(world, f);
    if (off > 0.12) return `one corner is ${off.toFixed(2)} m off the ground`;
    if (Math.hypot(...tilt) > 0.14) return `on a slope of ${(Math.hypot(...tilt) * 100).toFixed(0)}%`;
    return { y, low, tilt };
  }
  const y = big > 4 ? hi + LIP : land(world, f.x, f.z) - 0.02;
  if (y - low > (kit.foundation ?? 0.3)) return `floats: the ground falls ${(y - low).toFixed(1)} m under it and its foundation is ${kit.foundation ?? 0.3}`;
  if (hi - y > 0.5) return `sunk ${(hi - y).toFixed(1)} m into a slope`;
  return { y, low };
}
