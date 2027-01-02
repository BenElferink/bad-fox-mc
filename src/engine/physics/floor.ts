// What is under a point: the ground and every deck the physics has (the roads' and the districts' alike), for game code
// on the main thread, and the one rule for what a surface is that the physics' wheels use too. No three.js and no Rapier.
import type { CountyWorld } from '../county/world';

/** a point this far under a surface is still on it, metres: a pressed spring, a step; lower than that it is under it */
const STEP_UP = 0.5;
/** steeper than this (the up part of a triangle's normal) is a wall, no floor; one facing down is an underside */
const WALL = 0.2;
/** the side of the squares a deck's triangles are sorted into, and of those the decks are, metres */
const CELL = 8, BUCKET = 32;

/** what it asks of the county */
export type County = Pick<CountyWorld, 'ground' | 'land' | 'surfaces'>;

export interface Made { surface: string; /** a road or a deck: a bike's offroadGrip doesn't lower its grip */ made: boolean; water: { id: string; level: number } | null }
/**
 * What is ridden on at (x, z). `on`: the surface of the deck there; null for the ground itself, which under a bridge is
 * the land, not the bridge's road; undefined for anything else. A deck whose surface is no key of data/surfaces.json
 * (the roads' own 'verge' and 'bridge') is what the county says is there.
 */
export function madeOf(world: County, x: number, z: number, on: string | null | undefined): Made {
  if (on && world.surfaces.surfaces[on]) return { surface: on, made: true, water: null };
  const g = on === null ? world.land(x, z) : world.ground(x, z);
  return { surface: g.surface, made: !!g.road, water: g.water };
}

interface Patch { key: string; x0: number; z0: number; size: number; cells: number; heights: Float32Array }
interface Deck {
  key: string;
  surface: string;
  vertices: Float32Array;
  indices: Uint32Array;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** squares across (x) */
  nx: number;
  /** square c (row by row) holds the triangles tris[start[c]] to tris[start[c + 1] - 1] */
  start: Uint32Array;
  tris: Uint32Array;
}

/** the solid ground and decks as the physics has them: physics/client.ts keeps it, from the same calls */
export class Solids {
  /** the finest chunks: a dozen or two */
  private patches: Patch[] = [];
  private decks = new Map<string, Deck>();
  private buckets = new Map<number, Deck[]>();
  /** the deck the last deckUnder() found */
  found: Deck | null = null;

  /** keeps `heights` as they are (no copy) */
  addChunk(key: string, x0: number, z0: number, size: number, cells: number, heights: Float32Array) {
    this.removeChunk(key);
    this.patches.push({ key, x0, z0, size, cells, heights });
  }
  removeChunk(key: string) {
    const k = this.patches.findIndex((p) => p.key === key);
    if (k >= 0) this.patches.splice(k, 1);
  }

  /** keeps the arrays as they are (no copy) and sorts the triangles that face up (anticlockwise from above, as what is
   *  drawn from above is) by where they lie */
  addDeck(key: string, vertices: Float32Array, indices: Uint32Array, surface: string) {
    this.removeDeck(key);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < vertices.length; k += 3) {
      x0 = Math.min(x0, vertices[k]);
      x1 = Math.max(x1, vertices[k]);
      z0 = Math.min(z0, vertices[k + 2]);
      z1 = Math.max(z1, vertices[k + 2]);
    }
    if (x0 > x1) return;
    const nx = Math.floor((x1 - x0) / CELL) + 1, nz = Math.floor((z1 - z0) / CELL) + 1;
    const each = (fn: (cell: number, tri: number) => void) => {
      for (let t = 0; t * 3 + 2 < indices.length; t++) {
        const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
        const ax = vertices[a], az = vertices[a + 2], bx = vertices[b], bz = vertices[b + 2], cx = vertices[c], cz = vertices[c + 2];
        const ux = bx - ax, uy = vertices[b + 1] - vertices[a + 1], uz = bz - az, vx = cx - ax, vy = vertices[c + 1] - vertices[a + 1], vz = cz - az;
        const up = uz * vx - ux * vz;
        if (up < 1e-9 || up < WALL * Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx)) continue;
        const i0 = Math.floor((Math.min(ax, bx, cx) - x0) / CELL), i1 = Math.floor((Math.max(ax, bx, cx) - x0) / CELL);
        const j0 = Math.floor((Math.min(az, bz, cz) - z0) / CELL), j1 = Math.floor((Math.max(az, bz, cz) - z0) / CELL);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * nx + i, t);
      }
    };
    // counted, then filled: two flat arrays, however many squares
    const start = new Uint32Array(nx * nz + 1);
    each((c) => { start[c + 1]++; });
    for (let c = 0; c < nx * nz; c++) start[c + 1] += start[c];
    const next = start.slice(), tris = new Uint32Array(start[nx * nz]);
    each((c, t) => { tris[next[c]++] = t; });
    if (!tris.length) return;
    const deck: Deck = { key, surface, vertices, indices, x0, z0, x1, z1, nx, start, tris };
    this.decks.set(key, deck);
    this.over(deck, (b) => {
      const l = this.buckets.get(b);
      if (l) l.push(deck);
      else this.buckets.set(b, [deck]);
    });
  }
  removeDeck(key: string) {
    const deck = this.decks.get(key);
    if (!deck) return;
    this.decks.delete(key);
    if (this.found === deck) this.found = null;
    this.over(deck, (b) => {
      const l = this.buckets.get(b)!;
      l.splice(l.indexOf(deck), 1);
      if (!l.length) this.buckets.delete(b);
    });
  }

  /** the solid ground's height at (x, z), by the triangles it is drawn with; NaN where no chunk is solid */
  land(x: number, z: number): number {
    for (let k = 0; k < this.patches.length; k++) {
      const { x0, z0, size, cells, heights: h } = this.patches[k];
      if (x < x0 || z < z0 || x > x0 + size || z > z0 + size) continue;
      const u = ((x - x0) / size) * cells, v = ((z - z0) / size) * cells;
      const i = Math.min(cells - 1, Math.floor(u)), j = Math.min(cells - 1, Math.floor(v)), fx = u - i, fz = v - j;
      const o = j * (cells + 1) + i, e = h[o + 1], s = h[o + cells + 1];
      // (each square is split from its east corner to its south one, as county/mesh.ts groundTile splits it)
      return fx + fz <= 1 ? h[o] + (e - h[o]) * fx + (s - h[o]) * fz : h[o + cells + 2] + (s - h[o + cells + 2]) * (1 - fx) + (e - h[o + cells + 2]) * (1 - fz);
    }
    return NaN;
  }

  /** the height of the highest deck over (x, z) that is no higher than `top` (`found` is that deck), or -Infinity */
  deckUnder(x: number, z: number, top: number): number {
    let best = -Infinity;
    this.found = null;
    const l = this.buckets.get(bucket(Math.floor(x / BUCKET), Math.floor(z / BUCKET)));
    if (!l) return best;
    for (let k = 0; k < l.length; k++) {
      const d = l[k];
      if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1) continue;
      const cell = Math.floor((z - d.z0) / CELL) * d.nx + Math.floor((x - d.x0) / CELL), v = d.vertices;
      for (let n = d.start[cell]; n < d.start[cell + 1]; n++) {
        const t = d.tris[n] * 3, a = d.indices[t] * 3, b = d.indices[t + 1] * 3, c = d.indices[t + 2] * 3;
        const cx = v[c], cz = v[c + 2], ax = v[a] - cx, az = v[a + 2] - cz, bx = v[b] - cx, bz = v[b + 2] - cz, px = x - cx, pz = z - cz;
        const den = bz * ax - bx * az, wa = (bz * px - bx * pz) / den, wb = (ax * pz - az * px) / den;
        if (wa < -1e-6 || wb < -1e-6 || wa + wb > 1 + 1e-6) continue;
        const y = v[c + 1] + (v[a + 1] - v[c + 1]) * wa + (v[b + 1] - v[c + 1]) * wb;
        if (y > best && y <= top) { best = y; this.found = d; }
      }
    }
    return best;
  }

  private over(d: Deck, fn: (bucket: number) => void) {
    for (let j = Math.floor(d.z0 / BUCKET); j <= Math.floor(d.z1 / BUCKET); j++)
      for (let i = Math.floor(d.x0 / BUCKET); i <= Math.floor(d.x1 / BUCKET); i++) fn(bucket(i, j));
  }
}
/** a square's number: small whole numbers out to 65 km, so a lookup makes nothing */
const bucket = (i: number, j: number) => (j + 2048) * 4096 + i + 2048;

/** what is under a point */
export interface Under {
  /** the height of what it stands on or is over */
  y: number;
  /** a key into data/surfaces.json */
  surface: string;
  /** the open water there, whose level the ground lies under; null on a deck */
  water: { id: string; level: number } | null;
}

/**
 * What is under a point of the county, for a point at a given height: on a pier the pier, under it the bed and the water.
 * A point up to STEP_UP below a surface still counts as on it. Where the physics has no ground yet, it is the county's.
 */
export class Floor {
  private world: County;
  private solids: Solids;
  private y = 0;
  /** as madeOf takes it */
  private on: string | null | undefined;
  private out: Under = { y: 0, surface: '', water: null };

  constructor(world: County, physics: { solids: Solids }) {
    this.world = world;
    this.solids = physics.solids;
  }

  /** the height alone: as many times a frame as you like, it makes nothing and never asks the county on solid ground */
  height(x: number, y: number, z: number): number {
    this.look(x, y, z);
    return this.y;
  }

  /** all of it, in one object used again by the next call: read it at once, don't keep it. On a deck with a
   *  surface of its own it makes nothing; elsewhere it costs a world.ground() */
  at(x: number, y: number, z: number): Readonly<Under> {
    this.look(x, y, z);
    const { on, out } = this;
    out.y = this.y;
    if (on && this.world.surfaces.surfaces[on]) {
      out.surface = on;
      out.water = null;
      return out;
    }
    const m = madeOf(this.world, x, z, on);
    out.surface = m.surface;
    out.water = typeof on === 'string' ? null : m.water;
    return out;
  }

  private look(x: number, y: number, z: number) {
    const s = this.solids, land = s.land(x, z), deck = s.deckUnder(x, z, y + STEP_UP);
    if (Number.isNaN(land)) {
      const g = this.world.ground(x, z), under = g.y > y + STEP_UP;
      this.y = under ? this.world.land(x, z).y : g.y;
      this.on = under ? null : undefined;
    } else {
      this.y = land;
      this.on = null;
    }
    if (s.found && deck > this.y) {
      this.y = deck;
      this.on = s.found.surface;
    }
  }
}
