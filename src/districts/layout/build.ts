// Builds what a district shows, off the main thread: resolves its layout once, then hands out
//   - cells: everything that stands once or a few times, merged by material per 128 m cell, at a level of detail;
//   - chunks: the items of repeated models and scattered plants for the engine's instanced sets, the solids, and the
//     footprints no ground cover grows in;
//   - models: each repeated model's own geometry, sent the first time a chunk needs it;
//   - close: at level 0, the vehicles whose modelled close-ups the page has: it draws those, and the cell leaves them out;
//   - signs: what to paint on the district's sign sheet, as signs are first used.
// Plain arrays only (the district's worker posts them).
import type { CountyWorld } from '../../engine/county/world';
import { MASK_EDGE, type Footprint } from '../../engine/cover/mask';
import { chunkKey, TILE, type ChunkKey } from '../../engine/stream/chunks';
import { kitOf } from '../kit';
import { buildKit, dressing, LODS, modelKey, rangeOf, type Closeup, type Params } from '../kit/kit';
import { PLANTS } from '../kit/plants';
import { hash, seedOf, type Part } from '../kit/shape';
import { SignSheet, type Booked } from '../kit/signs';
import { itemOf } from './choose';
import { local, roadBed, type Placement } from './place';
import { resolve, scatterChunk, type Resolved } from './resolve';
import type { Layout } from './types';

/** the side of a merged cell, metres: half a chunk, so detail steps down close to the camera and cells cull well */
export const CELL = TILE / 2;
/** cells at each level are drawn from this distance out; level 3 keeps only what is a landmark from afar */
export const LEVELS = [0, 80, 260, 900] as const;
export type Level = 0 | 1 | 2 | 3;
/** models used at least this often are instanced; rarer ones merge into their cell */
const REPEATS = 6;

export interface CellInfo { key: string; chunk: ChunkKey; x: number; z: number }
export interface BuiltCell { key: string; level: Level; /** the parts' origin */ x: number; z: number; parts: Part[]; /** modelled close-ups to draw beside the parts: items (layout/choose.ts) by the model's id */ close: { model: string; items: Float32Array }[] }
export interface Model { key: string; range: [number, number, number]; /** how many the layout places; 0: scattered, any number */ count: number; lods: Part[][]; /** the page has this model to draw instead of the first level */ closeup?: Closeup }
/** a box, by its centre; `surface`: what it is to ride on */
export interface SolidBox { half: [number, number, number]; at: [number, number, number]; yaw: number; surface?: string }
export interface BuiltChunk { key: ChunkKey; items: { model: string; data: Float32Array }[]; models: Model[]; solids: SolidBox[]; /** where no ground cover grows in this chunk, whichever chunk the thing itself is in */ bare: Footprint[] }

const GROWN = new Set(PLANTS.map((k) => k.id));
/** whether the ground under it is bare: decks, walls, buildings, paving, track and anything wide that stands on the land */
function bares(p: Placement) {
  const kit = kitOf(p.kit);
  return !p.deck && kit.on === 'land' && !kit.overhead && !GROWN.has(p.kit) && (!!kit.drape || (!kit.ghost && Math.min(p.w, p.d) >= 0.9));
}

const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

export class DistrictBuilder {
  readonly resolved: Resolved;
  readonly sheet = new SignSheet();
  private world: CountyWorld;
  private layout: Layout;
  private cells = new Map<string, Placement[]>();
  private bare = new Map<ChunkKey, Footprint[]>();
  private repeated = new Map<string, number>();
  private models: ReadonlySet<string>;
  private sent = new Set<string>();
  private painted = 0;

  /** `models`: the ids of the close-up models the page has loaded (kit/closeups.ts) */
  constructor(world: CountyWorld, layout: Layout, models: ReadonlySet<string> = new Set()) {
    this.world = world;
    this.models = models;
    this.layout = layout;
    this.resolved = resolve(world, layout);
    const count = new Map<string, number>();
    // (one with a close-up is drawn by itself however rare it is: merged into a cell, it could not change levels alone)
    const alone = new Set<string>();
    for (const p of this.resolved.placements) if (kitOf(p.kit).instanced) { const k = modelKey(p.kit, p.p); count.set(k, (count.get(k) ?? 0) + 1); if (this.closeup(p.kit, p.p)) alone.add(k); }
    for (const [k, n] of count) if (n >= REPEATS || alone.has(k)) this.repeated.set(k, n);
    for (const p of this.resolved.placements) if (bares(p)) {
      // the cover map reads only the masks of the chunks it overlaps, so a footprint is listed under every one it touches
      const c = Math.abs(Math.cos(p.yaw)), s = Math.abs(Math.sin(p.yaw)), ex = (p.w * c + p.d * s) / 2 + MASK_EDGE, ez = (p.w * s + p.d * c) / 2 + MASK_EDGE;
      const f: Footprint = { kind: 'rect', x: p.x, z: p.z, halfW: p.w / 2, halfD: p.d / 2, yaw: p.yaw };
      for (let i = Math.floor((p.x - ex) / TILE); i <= Math.floor((p.x + ex) / TILE); i++)
        for (let j = Math.floor((p.z - ez) / TILE); j <= Math.floor((p.z + ez) / TILE); j++) {
          const k = chunkKey(i, j), l = this.bare.get(k);
          if (l) l.push(f); else this.bare.set(k, [f]);
        }
    }
    for (const p of this.resolved.placements) {
      if (this.isRepeated(p)) continue;
      const k = cellKey(p.x, p.z), c = this.cells.get(k);
      if (c) c.push(p); else this.cells.set(k, [p]);
    }
  }

  private isRepeated(p: Placement) { return kitOf(p.kit).instanced && this.repeated.has(modelKey(p.kit, p.p)); }

  /** the model the page has for it, if any */
  private closeup(kit: string, p: Params): Closeup | undefined {
    const c = kitOf(kit).closeup?.(p);
    return c && this.models.has(c.model) ? c : undefined;
  }

  /** the cells that hold something, with their centres */
  cellList(): CellInfo[] {
    return [...this.cells.keys()].map((key) => {
      const [i, j] = key.split(',').map(Number), x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      return { key, x, z, chunk: chunkKey(Math.floor(x / TILE), Math.floor(z / TILE)) };
    });
  }

  cell(key: string, level: Level): BuiltCell {
    const [i, j] = key.split(',').map(Number), x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, into = new Merge(x, z, this.world), close = new Map<string, number[]>();
    for (const p of this.cells.get(key) ?? []) {
      const kit = kitOf(p.kit);
      if (rangeOf(kit, p.p)[2] <= LEVELS[level]) continue;
      const c = level === 0 ? this.closeup(p.kit, p.p) : undefined;
      if (c) {
        const l = close.get(c.model);
        if (l) l.push(...itemOf(p, c.tint)); else close.set(c.model, itemOf(p, c.tint));
        into.add(dressing(kit, p.p, this.sheet), p);
      } else into.add(buildKit(kit, p.p, Math.min(2, level) as 0 | 1 | 2, this.sheet), p);
    }
    return { key, level, x, z, parts: into.parts(), close: [...close].map(([model, l]) => ({ model, items: Float32Array.from(l) })) };
  }

  chunk(ix: number, iz: number): BuiltChunk {
    const key = chunkKey(ix, iz), items = new Map<string, number[]>(), models: Model[] = [], solids: SolidBox[] = [];
    const put = (kitId: string, p: Params, x: number, y: number, z: number, yaw: number, scale: number, count: number) => {
      const k = modelKey(kitId, p), kit = kitOf(kitId);
      if (!this.sent.has(k)) {
        this.sent.add(k);
        const closeup = this.closeup(kitId, p);
        models.push({ key: k, range: rangeOf(kit, p), count, lods: LODS.map((l) => buildKit(kit, p, l, this.sheet)), ...(closeup ? { closeup } : {}) });
      }
      let list = items.get(k);
      if (!list) items.set(k, (list = []));
      list.push(x, y, z, yaw, scale, hash(Math.round(x * 10), Math.round(z * 10)));
    };
    const solid = (kitId: string, p: Params, at: { x: number; z: number; yaw: number }, y: number, k = 1) => {
      for (const s of kitOf(kitId).solids?.(p) ?? []) {
        const [x, z] = local(at, s.at[0] * k, s.at[2] * k);
        solids.push({ half: [s.half[0] * k, s.half[1] * k, s.half[2] * k], at: [x, y + s.at[1] * k, z], yaw: at.yaw + (s.ry ?? 0), ...(s.surface ? { surface: s.surface } : {}) });
      }
    };
    for (const p of this.resolved.byChunk.get(key) ?? []) {
      if (this.isRepeated(p)) put(p.kit, p.p, p.x, p.y, p.z, p.yaw, 1, this.repeated.get(modelKey(p.kit, p.p))!);
      solid(p.kit, p.p, p, p.y);
    }
    for (const s of scatterChunk(this.world, this.layout, this.resolved, ix, iz)) {
      put(s.kit, s.p, s.x, s.y, s.z, s.yaw, s.scale, 0);
      solid(s.kit, s.p, s, s.y, s.scale);
    }
    return { key, items: [...items].map(([model, d]) => ({ model, data: Float32Array.from(d) })), models, solids, bare: this.bare.get(key) ?? [] };
  }

  /** the signs booked since the last call */
  newSigns(): Booked[] {
    const s = this.sheet.booked.slice(this.painted);
    this.painted = this.sheet.booked.length;
    return s;
  }
}

/** gathers models into one buffer per material, about an origin */
class Merge {
  private x: number;
  private z: number;
  private by = new Map<string, { part: Part; at: Placement }[]>();
  private world: CountyWorld;
  constructor(x: number, z: number, world: CountyWorld) { this.x = x; this.z = z; this.world = world; }
  add(parts: Part[], at: Placement) {
    for (const part of parts) { const l = this.by.get(part.mat); if (l) l.push({ part, at }); else this.by.set(part.mat, [{ part, at }]); }
  }
  parts(): Part[] {
    return [...this.by].map(([mat, list]) => {
      const nv = list.reduce((a, l) => a + l.part.position.length, 0), ni = list.reduce((a, l) => a + l.part.index.length, 0);
      const out: Part = { mat, position: new Float32Array(nv), normal: new Float32Array(nv), uv: new Float32Array((nv / 3) * 2), color: new Float32Array(nv), index: new Uint32Array(ni) };
      let v = 0, i = 0;
      for (const { part: q, at } of list) {
        const kit = kitOf(at.kit), laid = kit.kerbside ? roadBed : kit.drape ? (w: CountyWorld, x: number, z: number) => w.height(x, z) : null, c = Math.cos(at.yaw), s = Math.sin(at.yaw), dx = at.x - this.x, dz = at.z - this.z, [tx, tz] = at.tilt ?? [0, 0], n = q.position.length, shift = (hash(seedOf(at.id), 1) * 8);
        for (let k = 0; k < n; k += 3) {
          const px = q.position[k], pz = q.position[k + 2], ny = q.normal[k + 1];
          let nx = q.normal[k], nz = q.normal[k + 2], up = 1;
          if (at.tilt) { nx -= tx * ny; nz -= tz * ny; up = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= up; nz *= up; }
          out.position[v + k] = px * c + pz * s + dx;
          out.position[v + k + 1] = q.position[k + 1] + (laid ? laid(this.world, px * c + pz * s + at.x, pz * c - px * s + at.z) : at.y + px * tx + pz * tz);
          out.position[v + k + 2] = pz * c - px * s + dz;
          out.normal[v + k] = nx * c + nz * s;
          out.normal[v + k + 1] = ny * up;
          out.normal[v + k + 2] = nz * c - nx * s;
        }
        // each piece starts its texture somewhere else, except where the UVs mean something (signs, leaves, cloth)
        const slide = TILED.has(mat) ? shift : 0;
        for (let k = 0; k < (n / 3) * 2; k++) out.uv[(v / 3) * 2 + k] = q.uv[k] + slide;
        out.color.set(q.color, v);
        for (let k = 0; k < q.index.length; k++) out.index[i + k] = q.index[k] + v / 3;
        v += n;
        i += q.index.length;
      }
      return out;
    });
  }
}
const TILED = new Set(['siding', 'boards', 'stucco', 'brick', 'block', 'stone', 'corrugated', 'concrete', 'paving', 'timber', 'rust', 'rock', 'slate', 'rooftile']);

export const partBuffers = (parts: Part[]) => parts.flatMap((p) => [p.position, p.normal, p.uv, p.color, p.index].map((a) => a.buffer as ArrayBuffer));
