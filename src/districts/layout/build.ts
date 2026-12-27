// Builds what a district shows, off the main thread: resolves its layout once, then hands out
//   - cells: everything that stands once or a few times, merged by material per 128 m cell, at a level of detail;
//   - chunks: the items of repeated models and scattered plants for the engine's instanced sets, and the solids;
//   - models: each repeated model's own geometry, sent the first time a chunk needs it;
//   - signs: what to paint on the district's sign sheet, as signs are first used.
// Plain arrays only (layout/worker.ts posts them), no three.js.
import type { CountyWorld } from '../../engine/county/world';
import { chunkKey, TILE, type ChunkKey } from '../../engine/stream/chunks';
import { kitOf } from '../kit';
import { buildKit, LODS, modelKey, rangeOf, type Params } from '../kit/kit';
import { hash, seedOf, type Part } from '../kit/shape';
import { SignSheet, type Booked } from '../kit/signs';
import { local, type Placement } from './place';
import { resolve, scatterChunk, type Resolved } from './resolve';
import type { Layout } from './types';

/** the side of a merged cell, metres: half a chunk, so detail steps down close to the camera and cells cull well */
export const CELL = TILE / 2;
/** cells at each level are drawn from this distance out; level 3 keeps only what is a landmark from afar */
export const LEVELS = [0, 110, 320, 900] as const;
export type Level = 0 | 1 | 2 | 3;
/** models used at least this often are instanced; rarer ones merge into their cell */
const REPEATS = 6;

export interface CellInfo { key: string; chunk: ChunkKey; x: number; z: number }
export interface BuiltCell { key: string; level: Level; /** the parts' origin */ x: number; z: number; parts: Part[] }
export interface Model { key: string; range: [number, number, number]; /** how many the layout places; 0: scattered, any number */ count: number; lods: Part[][] }
/** a box, by its centre; `surface`: what it is to ride on */
export interface SolidBox { half: [number, number, number]; at: [number, number, number]; yaw: number; surface?: string }
export interface BuiltChunk { key: ChunkKey; items: { model: string; data: Float32Array }[]; models: Model[]; solids: SolidBox[] }

const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

export class DistrictBuilder {
  readonly resolved: Resolved;
  readonly sheet = new SignSheet();
  private world: CountyWorld;
  private layout: Layout;
  private cells = new Map<string, Placement[]>();
  private repeated = new Map<string, number>();
  private sent = new Set<string>();
  private painted = 0;

  constructor(world: CountyWorld, layout: Layout) {
    this.world = world;
    this.layout = layout;
    this.resolved = resolve(world, layout);
    const count = new Map<string, number>();
    for (const p of this.resolved.placements) if (kitOf(p.kit).instanced) { const k = modelKey(p.kit, p.p); count.set(k, (count.get(k) ?? 0) + 1); }
    for (const [k, n] of count) if (n >= REPEATS) this.repeated.set(k, n);
    for (const p of this.resolved.placements) {
      if (this.isRepeated(p)) continue;
      const k = cellKey(p.x, p.z), c = this.cells.get(k);
      if (c) c.push(p); else this.cells.set(k, [p]);
    }
  }

  private isRepeated(p: Placement) { return kitOf(p.kit).instanced && this.repeated.has(modelKey(p.kit, p.p)); }

  /** the cells that hold something, with their centres */
  cellList(): CellInfo[] {
    return [...this.cells.keys()].map((key) => {
      const [i, j] = key.split(',').map(Number), x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      return { key, x, z, chunk: chunkKey(Math.floor(x / TILE), Math.floor(z / TILE)) };
    });
  }

  cell(key: string, level: Level): BuiltCell {
    const [i, j] = key.split(',').map(Number), x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, into = new Merge(x, z, this.world);
    for (const p of this.cells.get(key) ?? []) {
      const kit = kitOf(p.kit);
      if (rangeOf(kit, p.p)[2] <= LEVELS[level]) continue;
      into.add(buildKit(kit, p.p, Math.min(2, level) as 0 | 1 | 2, this.sheet), p);
    }
    return { key, level, x, z, parts: into.parts() };
  }

  chunk(ix: number, iz: number): BuiltChunk {
    const key = chunkKey(ix, iz), items = new Map<string, number[]>(), models: Model[] = [], solids: SolidBox[] = [];
    const put = (kitId: string, p: Params, x: number, y: number, z: number, yaw: number, scale: number, count: number) => {
      const k = modelKey(kitId, p), kit = kitOf(kitId);
      if (!this.sent.has(k)) {
        this.sent.add(k);
        models.push({ key: k, range: rangeOf(kit, p), count, lods: LODS.map((l) => buildKit(kit, p, l, this.sheet)) });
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
    return { key, items: [...items].map(([model, d]) => ({ model, data: Float32Array.from(d) })), models, solids };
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
        const drape = kitOf(at.kit).drape, c = Math.cos(at.yaw), s = Math.sin(at.yaw), dx = at.x - this.x, dz = at.z - this.z, n = q.position.length, shift = (hash(seedOf(at.id), 1) * 8);
        for (let k = 0; k < n; k += 3) {
          const [px, pz, nx, nz] = [q.position[k], q.position[k + 2], q.normal[k], q.normal[k + 2]];
          out.position[v + k] = px * c + pz * s + dx;
          out.position[v + k + 1] = q.position[k + 1] + (drape ? this.world.height(px * c + pz * s + at.x, pz * c - px * s + at.z) : at.y);
          out.position[v + k + 2] = pz * c - px * s + dz;
          out.normal[v + k] = nx * c + nz * s;
          out.normal[v + k + 1] = q.normal[k + 1];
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
