// Puts a district into the running world: listens to the streamer's chunks, asks the district's worker for what stands
// on them, draws it (merged cells by distance, repeats through the engine's instanced sets), keeps the grass off it
// and gives the physics its solids on the finest chunks. Leaving a chunk frees all of it.
import * as THREE from 'three/webgpu';
import { ITEM_STRIDE, type InstanceSet, type Instances } from '../../engine/instance/instances';
import type { Physics } from '../../engine/physics/client';
import type { Chunk, Streamer } from '../../engine/stream/streamer';
import type { ChunkKey } from '../../engine/stream/chunks';
import { CLOSE_TIERS, CLOSEUPS, type CloseTier } from '../kit/closeups';
import { Library, type CloseLevel } from '../kit/library';
import { kitMaterials, SignPainter } from '../kit/materials';
import { MATERIALS, type MatSpec } from '../kit/palette';
import type { Part } from '../kit/shape';
import { LEVELS, type BuiltChunk, type CellInfo, type Level, type Model, type SolidBox } from './build';
import { Closeups } from './closeups';
import { ITEM, itemOf } from './choose';
import type { FromDistrict, ToDistrict } from './protocol';

export interface DistrictTier {
  /** most of one scattered model drawn at once */
  scatter: number;
  /** scales the distances detail steps down at */
  reach: number;
  /** the sign sheet's scale (1: 4096 × 4096) */
  signs: number;
  /** instanced things cast shadows this far out, metres */
  shadowUntil: number;
  /** the modelled close-ups */
  close: CloseTier;
}
export const DISTRICT_TIERS: Record<'desktop' | 'phone', DistrictTier> = {
  desktop: { scatter: 2500, reach: 1, signs: 1, shadowUntil: 70, close: CLOSE_TIERS.desktop },
  phone: { scatter: 900, reach: 0.55, signs: 0.5, shadowUntil: 35, close: CLOSE_TIERS.phone },
};

const spec = (mat: string) => (MATERIALS as Record<string, MatSpec>)[mat];

export interface DistrictOptions {
  streamer: Streamer;
  instances: Instances;
  parent: THREE.Object3D;
  tier: DistrictTier;
  /** starts the district's own worker (made in the district's index.ts, so the bundler sees its URL) */
  worker: () => Worker;
  /** asked for when the first solid goes in (it starts the physics worker); without it nothing is solid */
  physics?: () => Physics;
}

interface Cell extends CellInfo { level: Level | null; want: Level | null; group: THREE.Group | null }

/** cells choose their level again when the camera has moved this far, metres */
const RELEVEL = 6;
/** a cell steps back up only this much nearer than it stepped down, so it never flickers between two */
const HYSTERESIS = 12;

function geometry(p: Part) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 3));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  return g;
}
/** how far a model reaches from where it stands, upward too: its shadow falls into view from behind the camera */
const reachOf = (parts: Part[]) => {
  let r = 0;
  for (const { position: p } of parts) for (let i = 0; i < p.length; i += 3) r = Math.max(r, Math.hypot(p[i], p[i + 1], p[i + 2]));
  return r;
};
/** a level at which a model has nothing of some material: one triangle of no size */
const nothing = (mat: string) => geometry({ mat, position: new Float32Array(9), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uv: new Float32Array(6), color: new Float32Array(9), index: new Uint32Array([0, 1, 2]) });

export class District {
  /** items of the layout that found no place (a mistake in its data) */
  dropped: { id: string; why: string }[] = [];
  private o: DistrictOptions;
  private worker: Worker;
  private materials: Map<string, THREE.Material>;
  private painter: SignPainter;
  private library: Library;
  private closeups: Closeups;
  private cells = new Map<string, Cell>();
  private held = new Map<ChunkKey, Chunk>();
  private built = new Map<ChunkKey, BuiltChunk>();
  private asked = new Set<ChunkKey>();
  private placed = new Set<ChunkKey>();
  private masked = new Set<ChunkKey>();
  private solids = new Map<ChunkKey, { statics: number[]; decks: string[] }>();
  private sets = new Map<string, InstanceSet[]>();
  private at: [number, number] | null = null;
  private dirty = true;
  private listed = false;
  private failed: Error | null = null;
  /** who waits for `ready()`: the chunks held when it was called, and whether an `update` has chosen levels since */
  private waiters: { chunks: ChunkKey[]; seen: boolean; done: () => void; fail: (e: Error) => void }[] = [];
  private off: (() => void)[];

  constructor(o: DistrictOptions, materials: Map<string, THREE.Material>, painter: SignPainter, library: Library) {
    this.o = o;
    this.materials = materials;
    this.painter = painter;
    this.library = library;
    this.closeups = new Closeups(o.parent, o.tier.close.most);
    // (the vehicles' last level goes on as long as their cell is at level 0)
    for (const id of library.ids) if (id.startsWith('vehicle_')) this.closeups.define(id, 'vehicle', library.of({ model: id }), o.tier.close.vehicles, 2);
    this.worker = o.worker(); // (started here, not before the materials: its first message must find us listening)
    this.worker.onmessage = (e: MessageEvent<FromDistrict>) => this.receive(e.data);
    this.worker.onerror = (e) => { this.failed = new Error(`the district's worker failed: ${e.message || 'it did not load'}`); console.error(this.failed.message); this.settle(); };
    this.send({ type: 'open', models: library.ids });
    this.off = [o.streamer.on('load', (c) => this.load(c)), o.streamer.on('unload', (c) => this.unload(c))];
    for (const c of o.streamer.chunks()) this.load(c);
  }

  /** once a frame: picks each cell's level by its distance and drops what has left */
  update(camera: THREE.Camera) {
    this.painter.flush();
    this.closeups.update(camera);
    const { x, z } = camera.position;
    if (!this.listed || (!this.dirty && this.at && Math.hypot(x - this.at[0], z - this.at[1]) < RELEVEL)) return;
    this.at = [x, z];
    this.dirty = false;
    // (here and not on `unload`: a chunk that only changes detail unloads and loads again, and keeps its mask)
    for (const k of this.masked) if (!this.held.has(k)) { this.masked.delete(k); this.o.streamer.setCoverMask(k, []); }
    const want: { key: string; level: Level; d: number }[] = [];
    for (const c of this.cells.values()) {
      if (!this.held.has(c.chunk)) { this.clear(c); c.want = null; continue; }
      // to the nearest point of the cell, so what stands beside the rider is always at full detail
      const half = 64, d = Math.hypot(Math.max(0, Math.abs(x - c.x) - half), Math.max(0, Math.abs(z - c.z) - half)) / this.o.tier.reach;
      let level = 0 as Level;
      for (let k = 1; k < LEVELS.length; k++) if (d >= LEVELS[k] - (c.level !== null && c.level >= k ? HYSTERESIS : 0)) level = k as Level;
      c.want = level;
      if (c.level !== level) want.push({ key: c.key, level, d });
    }
    want.sort((a, b) => a.d - b.d);
    this.send({ type: 'cells', want: want.map(({ key, level }) => ({ key, level })) });
    for (const w of this.waiters) w.seen = true;
    this.settle();
  }

  /**
   * resolves once what stands on the chunks held now is in the scene, at the levels the next `update` picks. Chunks
   * that stream in while it waits don't hold it up: /play's first view asks for its near ring and no more.
   */
  ready() {
    this.dirty = true;
    return new Promise<void>((done, fail) => { this.waiters.push({ chunks: [...this.held.keys()], seen: false, done, fail }); this.settle(); });
  }

  stats() {
    let triangles = 0, meshes = 0;
    for (const c of this.cells.values()) for (const m of c.group?.children ?? []) { meshes++; triangles += ((m as THREE.Mesh).geometry.index?.count ?? 0) / 3; }
    return { cells: [...this.cells.values()].filter((c) => c.group).length, meshes, triangles, models: this.sets.size, instances: [...this.sets.values()].reduce((a, s) => a + (s[0]?.drawn ?? 0), 0), dropped: this.dropped, closeups: { ...this.closeups.stats(), models: `${this.library.ids.length} of ${CLOSEUPS.length}`, failed: this.library.failed } };
  }

  /** (its instanced sets stay, empty, until the engine's `Instances` go) */
  dispose() {
    this.failed ??= new Error('the district was taken away');
    this.settle();
    for (const f of this.off) f();
    this.worker.terminate();
    for (const c of this.cells.values()) this.clear(c);
    for (const k of [...this.placed]) this.remove(k);
    for (const k of [...this.solids.keys()]) this.soften(k);
    for (const k of this.masked) this.o.streamer.setCoverMask(k, []);
    this.masked.clear();
    this.closeups.dispose();
  }

  private send(m: ToDistrict) { this.worker.postMessage(m); }

  private receive(m: FromDistrict) {
    if (m.type === 'error') {
      console.error(`district: ${m.message}`);
      this.failed = new Error(m.message);
      return this.settle();
    }
    if (m.type === 'ready') {
      for (const c of m.cells) this.cells.set(c.key, { ...c, level: null, want: null, group: null });
      this.dropped = m.dropped;
      this.listed = this.dirty = true;
      return;
    }
    this.painter.paint(m.signs);
    if (m.type === 'chunk') {
      this.built.set(m.chunk.key, m.chunk);
      for (const d of m.chunk.models) this.define(d);
      const c = this.held.get(m.chunk.key);
      if (c) this.place(c);
    } else {
      const c = this.cells.get(m.cell.key);
      if (c && c.want === m.cell.level) {
        this.clear(c);
        const g = new THREE.Group();
        g.name = `district ${c.key} level ${m.cell.level}`;
        g.position.set(m.cell.x, 0, m.cell.z);
        for (const p of m.cell.parts) {
          const mesh = new THREE.Mesh(geometry(p), this.materials.get(p.mat)!);
          mesh.name = p.mat;
          mesh.castShadow = m.cell.level < 2 && !spec(p.mat).flat;
          mesh.receiveShadow = true;
          g.add(mesh);
        }
        this.o.parent.add(g);
        // (in the same frame as the cell that leaves them out, and gone with it: never both, never neither)
        this.closeups.put(`cell ${c.key}`, m.cell.close.map((l) => ({ key: l.model, items: l.items })));
        c.group = g;
        c.level = m.cell.level;
      }
    }
    this.settle();
  }

  private load(c: Chunk) {
    const key = c.plan.key;
    this.held.set(key, c);
    this.dirty = true;
    if (this.built.has(key)) this.place(c);
    else if (!this.asked.has(key)) { this.asked.add(key); this.send({ type: 'chunk', key, ix: c.plan.ix, iz: c.plan.iz }); }
  }

  private unload(c: Chunk) {
    this.held.delete(c.plan.key);
    this.remove(c.plan.key);
    this.soften(c.plan.key);
    this.dirty = true; // (its cells go at the next update, unless the same chunk came back at another detail)
  }

  private place(c: Chunk) {
    const key = c.plan.key, b = this.built.get(key)!;
    if (!this.placed.has(key)) {
      this.placed.add(key);
      for (const i of b.items) for (const s of this.sets.get(i.model) ?? []) s.add(key, i.data);
      this.closeups.put(`chunk ${key}`, b.items.filter((i) => this.closeups.has(i.model)).map((i) => ({ key: i.model, items: standing(i.data) })));
    }
    if (b.bare.length && !this.masked.has(key)) { this.masked.add(key); this.o.streamer.setCoverMask(key, b.bare); }
    if (c.heights && b.solids.length && this.o.physics && !this.solids.has(key)) this.harden(key, b.solids, this.o.physics());
  }

  private remove(key: ChunkKey) {
    if (!this.placed.delete(key)) return;
    for (const i of this.built.get(key)!.items) for (const s of this.sets.get(i.model) ?? []) s.drop(key);
    this.closeups.drop(`chunk ${key}`);
  }

  /** solids that are ridden on go in as decks, which carry a surface; the rest are plain boxes */
  private harden(key: ChunkKey, list: SolidBox[], physics: Physics) {
    const statics: number[] = [], decks: string[] = [];
    list.forEach((s, i) => {
      if (s.surface) {
        const id = `district/${key}/${i}`, [vertices, indices] = boxMesh(s);
        physics.addDeck(id, vertices, indices, s.surface);
        decks.push(id);
      } else statics.push(physics.addStatic({ kind: 'box', half: s.half }, { p: s.at, q: [0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)] }));
    });
    this.solids.set(key, { statics, decks });
  }

  private soften(key: ChunkKey) {
    const s = this.solids.get(key);
    if (!s || !this.o.physics) return;
    const physics = this.o.physics();
    for (const id of s.statics) physics.remove(id);
    for (const id of s.decks) physics.removeDeck(id);
    this.solids.delete(key);
  }

  /** a repeated model: one instanced set per material, its levels those of the model */
  private define(d: Model) {
    if (d.closeup) return this.defineClose(d, this.library.of(d.closeup));
    const k = d.count ? 1 : this.o.tier.reach, budget = d.count || this.o.tier.scatter;
    const until = d.range.map((r) => r * k), mats = [...new Set(d.lods.flatMap((l) => l.map((p) => p.mat)))];
    const radius = reachOf(d.lods[0]) * (d.count ? 1 : 1.5); // (scattered ones are scaled up to half as big again)
    this.sets.set(d.key, mats.map((mat) => {
      const parts = d.lods.map((l) => l.find((p) => p.mat === mat)), last = parts.findLastIndex(Boolean);
      return this.o.instances.define({
        key: `${d.key} ${mat}`, budget, radius,
        lods: parts.slice(0, last + 1).map((p, i) => ({ geometry: p ? geometry(p) : nothing(mat), material: this.materials.get(mat)!, until: until[i] })),
        castShadow: !spec(mat).flat, shadowUntil: this.o.tier.shadowUntil,
      });
    }));
  }

  /** one with a model from a file: that up close, then the kit's own second and third levels */
  private defineClose(d: Model, near: CloseLevel[]) {
    const code = d.lods.slice(1).map((parts, k): CloseLevel => ({
      looks: parts.map((p) => ({ geometry: geometry(p), material: this.materials.get(p.mat)!, tinted: true, casts: k === 0 && !spec(p.mat).flat })),
      triangles: parts.reduce((a, p) => a + p.index.length / 3, 0),
    }));
    this.closeups.define(d.key, 'thing', [...near, ...code], d.range.map((r) => r * this.o.tier.reach), 1);
  }

  private clear(c: Cell) {
    if (!c.group) return;
    this.o.parent.remove(c.group);
    for (const m of c.group.children) (m as THREE.Mesh).geometry.dispose();
    this.closeups.drop(`cell ${c.key}`);
    c.group = null;
    c.level = null;
  }

  private settle() {
    if (!this.waiters.length) return;
    if (this.failed) { for (const w of this.waiters.splice(0)) w.fail(this.failed); return; }
    const missing = new Set<ChunkKey>(); // chunks with a cell that is not at its level yet
    for (const c of this.cells.values()) if (c.want !== null && c.want !== c.level) missing.add(c.chunk);
    this.waiters = this.waiters.filter((w) => {
      if (!w.seen || w.chunks.some((k) => this.held.has(k) && (!this.built.has(k) || missing.has(k)))) return true;
      this.painter.flush(true);
      w.done();
      return false;
    });
  }
}

/** the engine's instanced items (engine/instance: x y z, yaw, scale, a step of brightness) as the close-ups' */
function standing(data: Float32Array) {
  const out = new Float32Array((data.length / ITEM_STRIDE) * ITEM);
  for (let i = 0, j = 0; i < data.length; i += ITEM_STRIDE, j += ITEM) {
    const b = 0.82 + 0.18 * data[i + 5];
    out.set(itemOf({ x: data[i], y: data[i + 1], z: data[i + 2], yaw: data[i + 3] }, '#ffffff', data[i + 4]), j);
    out.fill(b, j + 7, j + ITEM);
  }
  return out;
}

function boxMesh(s: SolidBox): [Float32Array, Uint32Array] {
  const v = new Float32Array(24), c = Math.cos(s.yaw), n = Math.sin(s.yaw);
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? 1 : -1) * s.half[0], y = (i & 2 ? 1 : -1) * s.half[1], z = (i & 4 ? 1 : -1) * s.half[2];
    v.set([s.at[0] + x * c + z * n, s.at[1] + y, s.at[2] - x * n + z * c], i * 3);
  }
  return [v, new Uint32Array([2, 6, 7, 2, 7, 3, 0, 1, 5, 0, 5, 4, 4, 5, 7, 4, 7, 6, 1, 0, 2, 1, 2, 3, 5, 1, 3, 5, 3, 7, 0, 4, 6, 0, 6, 2])];
}

/** loads the kits' materials and the close-up models there are, and attaches a district; call `update(camera)` once a frame */
export async function attachDistrict(o: DistrictOptions): Promise<District> {
  const painter = new SignPainter(o.tier.signs);
  const materials = await kitMaterials(painter.texture);
  return new District(o, materials, painter, await new Library().load(materials));
}
