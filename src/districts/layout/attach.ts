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
import { kitMaterials, SignPainter, type KitMaterials } from '../kit/materials';
import { MATERIALS, type MatSpec } from '../kit/palette';
import type { Part } from '../kit/shape';
import { boxMesh, LEVELS, type BuiltCell, type BuiltChunk, type CellInfo, type Level, type Model } from './build';
import { Closeups } from './closeups';
import { ITEM, itemOf } from './choose';
import { coverBy } from './masks';
import type { CellWish, FromDistrict, ToDistrict } from './protocol';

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
  /** the district's own name: several may share one streamer, its instanced sets and the physics */
  id: string;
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
/** how long `ready()` waits before it says what is missing and goes on without it, seconds (/play gives up at 60) */
const READY_LIMIT = 50;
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

interface Waiter { chunks: ChunkKey[]; seen: boolean; done: () => void; timer: ReturnType<typeof setTimeout> }

export class District {
  /** items of the layout that found no place (a mistake in its data) */
  dropped: { id: string; why: string }[] = [];
  private o: DistrictOptions;
  private worker: Worker;
  private materials: Map<string, THREE.Material>;
  private drawn: THREE.Texture[];
  private painter: SignPainter;
  private library: Library;
  private closeups: Closeups;
  private cells = new Map<string, Cell>();
  private held = new Map<ChunkKey, Chunk>();
  private built = new Map<ChunkKey, BuiltChunk>();
  private asked = new Set<ChunkKey>();
  /** chunks the worker could not build: asked for again when they next load */
  private lost = new Set<ChunkKey>();
  /** cells that came in and are not in the scene yet: one goes in a frame, so a street coming near is not one long hitch */
  private inbox: BuiltCell[] = [];
  /** cell replies so far, errors too */
  private got = 0;
  private placed = new Set<ChunkKey>();
  private masked = new Set<ChunkKey>();
  private solids = new Map<ChunkKey, { statics: number[]; decks: string[] }>();
  private sets = new Map<string, InstanceSet[]>();
  private at: [number, number] | null = null;
  private dirty = true;
  private listed = false;
  /** why there is no district, or none any more */
  private failed = '';
  /** what could not be built, as the worker said it */
  private errors: string[] = [];
  /** who waits for `ready()`: the chunks held when it was called, and whether an `update` has chosen levels since */
  private waiters: Waiter[] = [];
  private off: (() => void)[];

  constructor(o: DistrictOptions, { by, drawn }: KitMaterials, painter: SignPainter, library: Library, worker: Worker) {
    this.o = o;
    this.materials = by;
    this.drawn = drawn;
    this.painter = painter;
    this.library = library;
    this.closeups = new Closeups(o.parent, o.tier.close.most);
    // (the vehicles' last level goes on as long as their cell is at level 0)
    for (const id of library.ids) if (id.startsWith('vehicle_')) this.closeups.define(id, 'vehicle', library.of({ model: id }), o.tier.close.vehicles, 2);
    this.worker = worker; // (it says nothing before it is sent `open`)
    worker.onmessage = (e: MessageEvent<FromDistrict>) => this.receive(e.data);
    worker.onerror = (e) => this.fail(workerError(e));
    this.send({ type: 'open', models: library.ids });
    this.off = [o.streamer.on('load', (c) => this.load(c)), o.streamer.on('unload', (c) => this.unload(c))];
    for (const c of o.streamer.chunks()) this.load(c);
  }

  /** there will be no district, or no more of it: what is drawn stays, and nobody waits for the rest */
  fail(why: string) {
    if (this.failed) return;
    this.failed = why;
    console.error(`district ${this.o.id}: ${why}`);
    this.settle();
  }

  /** once a frame: picks each cell's level by its distance and drops what has left */
  update(camera: THREE.Camera) {
    this.show();
    this.painter.flush();
    this.closeups.update(camera);
    const { x, z } = camera.position;
    if (!this.listed || (!this.dirty && this.at && Math.hypot(x - this.at[0], z - this.at[1]) < RELEVEL)) return;
    this.at = [x, z];
    this.dirty = false;
    // (here and not on `unload`: a chunk that only changes detail unloads and loads again, and keeps its mask)
    for (const k of this.masked) if (!this.held.has(k)) { this.masked.delete(k); coverBy(this.o.streamer, this.o.id, k, []); }
    const want: (CellWish & { d: number })[] = [];
    for (const c of this.cells.values()) {
      if (!this.held.has(c.chunk)) { this.clear(c); c.want = null; continue; }
      // to the nearest point of the cell, so what stands beside the rider is always at full detail
      const half = 64, d = Math.hypot(Math.max(0, Math.abs(x - c.x) - half), Math.max(0, Math.abs(z - c.z) - half)) / this.o.tier.reach;
      let level = 0 as Level;
      for (let k = 1; k < LEVELS.length; k++) if (d >= LEVELS[k] - (c.level !== null && c.level >= k ? HYSTERESIS : 0)) level = k as Level;
      c.want = level;
      if (c.level !== level && !this.inbox.some((b) => b.key === c.key && b.level === level)) want.push({ key: c.key, level, d });
    }
    want.sort((a, b) => a.d - b.d);
    this.send({ type: 'cells', want: want.map(({ key, level }) => ({ key, level })), got: this.got });
    for (const w of this.waiters) w.seen = true;
    this.settle();
  }

  /**
   * resolves once what stands on the chunks held now is in the scene, at the levels the next `update` picks. Chunks
   * that stream in while it waits don't hold it up: /play's first view asks for its near ring and no more. What fails or
   * never comes doesn't either: the console and `stats()` say what is missing.
   */
  ready() {
    this.dirty = true;
    return new Promise<void>((done) => {
      const w: Waiter = { chunks: [...this.held.keys()], seen: false, done, timer: setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        const { chunks, cells } = this.missing(w.chunks);
        console.error(`district ${this.o.id}: went on after ${READY_LIMIT} s without ${this.listed ? `${chunks} chunks and ${cells} cells` : 'its layout'}`);
        this.painter.flush(true);
        done();
      }, READY_LIMIT * 1000) };
      this.waiters.push(w);
      this.settle();
    });
  }

  stats() {
    let triangles = 0, meshes = 0;
    for (const c of this.cells.values()) for (const m of c.group?.children ?? []) { meshes++; triangles += ((m as THREE.Mesh).geometry.index?.count ?? 0) / 3; }
    return { cells: [...this.cells.values()].filter((c) => c.group).length, meshes, triangles, models: this.sets.size, instances: [...this.sets.values()].reduce((a, s) => a + (s[0]?.drawn ?? 0), 0), dropped: this.dropped, failed: this.failed, errors: this.errors, closeups: { ...this.closeups.stats(), models: `${this.library.ids.length} of ${CLOSEUPS.length}`, failed: this.library.failed } };
  }

  /** (its instanced sets stay, empty, until the engine's `Instances` go) */
  dispose() {
    this.failed ||= 'it was taken away';
    this.settle();
    for (const f of this.off) f();
    this.worker.terminate();
    for (const c of this.cells.values()) this.clear(c);
    for (const k of [...this.placed]) this.remove(k);
    for (const k of [...this.solids.keys()]) this.soften(k);
    for (const k of this.masked) coverBy(this.o.streamer, this.o.id, k, []);
    this.masked.clear();
    this.inbox = [];
    this.closeups.dispose();
    this.library.dispose();
    for (const m of this.materials.values()) m.dispose();
    for (const t of [this.painter.texture, ...this.drawn]) t.dispose();
  }

  private send(m: ToDistrict) { this.worker.postMessage(m); }

  private receive(m: FromDistrict) {
    if (m.type === 'error') {
      if (!m.chunk && !m.cell) return this.fail(m.message);
      console.error(`district ${this.o.id}: ${m.message}`);
      if (this.errors.length < 50) this.errors.push(m.message);
      if (m.chunk) { this.asked.delete(m.chunk); this.lost.add(m.chunk); }
      // (what was drawn of a cell stays, as if it were the level asked for, so it is not asked for again each step)
      if (m.cell) { this.got++; const c = this.cells.get(m.cell.key); if (c && c.want === m.cell.level) c.level = m.cell.level; }
      return this.settle();
    }
    if (m.type === 'ready') {
      for (const c of m.cells) this.cells.set(c.key, { ...c, level: null, want: null, group: null });
      this.dropped = m.dropped;
      this.listed = this.dirty = true;
      return;
    }
    this.painter.paint(m.signs);
    if (m.type === 'signs') return;
    if (m.type === 'chunk') {
      this.built.set(m.chunk.key, m.chunk);
      for (const d of m.chunk.models) this.define(d);
      const c = this.held.get(m.chunk.key);
      if (c) this.place(c);
    } else {
      this.got++;
      this.inbox.push(m.cell);
      if (this.waiters.length) this.show();
    }
    this.settle();
  }

  /** puts the next cell that came in into the scene; all of them while somebody waits for the view */
  private show() {
    while (this.inbox.length) {
      const b = this.inbox.shift()!, c = this.cells.get(b.key);
      if (!c || c.want !== b.level) continue;
      this.clear(c);
      const g = new THREE.Group();
      g.name = `district ${c.key} level ${b.level}`;
      g.position.set(b.x, 0, b.z);
      for (const p of b.parts) {
        const mesh = new THREE.Mesh(geometry(p), this.materials.get(p.mat)!);
        mesh.name = p.mat;
        mesh.castShadow = b.level < 2 && !spec(p.mat).flat;
        mesh.receiveShadow = true;
        g.add(mesh);
      }
      this.o.parent.add(g);
      // (in the same frame as the cell that leaves them out, and gone with it: never both, never neither)
      this.closeups.put(`cell ${c.key}`, b.close.map((l) => ({ key: l.model, items: l.items })));
      c.group = g;
      c.level = b.level;
      if (!this.waiters.length) return;
    }
  }

  private load(c: Chunk) {
    const key = c.plan.key;
    this.held.set(key, c);
    this.lost.delete(key);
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
    if (b.bare.length && !this.masked.has(key)) { this.masked.add(key); coverBy(this.o.streamer, this.o.id, key, b.bare); }
    if (c.heights && b.solids.length + b.ridden.length && this.o.physics && !this.solids.has(key)) this.harden(key, b, this.o.physics());
  }

  private remove(key: ChunkKey) {
    if (!this.placed.delete(key)) return;
    for (const i of this.built.get(key)!.items) for (const s of this.sets.get(i.model) ?? []) s.drop(key);
    this.closeups.drop(`chunk ${key}`);
  }

  /** what is ridden on goes in as decks, which carry a surface; the rest are plain boxes */
  private harden(key: ChunkKey, { solids, ridden }: BuiltChunk, physics: Physics) {
    const statics: number[] = [], decks: string[] = [];
    const deck = (name: string | number, vertices: Float32Array, indices: Uint32Array, surface: string) => {
      const id = `district/${this.o.id}/${key}/${name}`;
      physics.addDeck(id, vertices, indices, surface);
      decks.push(id);
    };
    solids.forEach((s, i) => {
      if (s.surface) deck(i, ...boxMesh(s), s.surface);
      else statics.push(physics.addStatic({ kind: 'box', half: s.half }, { p: s.at, q: s.q }));
    });
    // (copies: these are handed over to the physics worker, and the chunk may come back)
    for (const r of ridden) deck(r.surface, r.position.slice(), r.index.slice(), r.surface);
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
    c.level = null; // (also where nothing is drawn because it failed: coming back, it is asked for again)
    if (!c.group) return;
    this.o.parent.remove(c.group);
    for (const m of c.group.children) (m as THREE.Mesh).geometry.dispose();
    this.closeups.drop(`cell ${c.key}`);
    c.group = null;
  }

  /** how much of these chunks is not in yet: chunks not built, and cells not at their level */
  private missing(chunks: ChunkKey[]) {
    const of = new Set(chunks.filter((k) => this.held.has(k)));
    return {
      chunks: [...of].filter((k) => !this.built.has(k) && !this.lost.has(k)).length,
      cells: [...this.cells.values()].filter((c) => of.has(c.chunk) && c.want !== null && c.want !== c.level).length,
    };
  }

  private settle() {
    for (const w of [...this.waiters]) {
      if (!this.failed) {
        if (!w.seen) continue;
        const { chunks, cells } = this.missing(w.chunks);
        if (chunks + cells) continue;
      }
      this.waiters.splice(this.waiters.indexOf(w), 1);
      clearTimeout(w.timer);
      this.painter.flush(true);
      w.done();
    }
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

const workerError = (e: ErrorEvent) => `its worker failed: ${e.message || 'it did not load'}`;

/**
 * Loads the kits' materials and the close-up models there are, and attaches a district; call `update(camera)` once a
 * frame. Its worker starts first and works the layout out meanwhile. A download that fails or hangs is done without.
 */
export async function attachDistrict(o: DistrictOptions): Promise<District> {
  const worker = o.worker(), painter = new SignPainter(o.tier.signs);
  let crash = '';
  worker.onerror = (e) => { crash = workerError(e); };
  try {
    const making = kitMaterials(painter.texture), library = await new Library().load(making.then((m) => m.by));
    const d = new District(o, await making, painter, library, worker);
    if (crash) d.fail(crash);
    return d;
  } catch (e) {
    worker.terminate();
    throw e;
  }
}
