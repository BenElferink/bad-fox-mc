// The main thread's side of ground streaming: asks the chunk worker for what the plan around the focus needs, nearest
// first, swaps built chunks into the scene within a per-frame budget, and tells listeners (districts attach their props
// and colliders per chunk, #23). It never builds geometry itself.
import * as THREE from 'three/webgpu';
import type { Surface } from '../look/surface';
import type { CountyWorld } from '../county/world';
import { chunkGeometry, type ChunkData, type DeckData } from './build';
import { DETAIL, planChunks, REPLAN, TILE, type ChunkKey, type ChunkPlan, type Detail } from './chunks';
import type { FromChunkWorker, ToChunkWorker } from './worker';
import type { CoverMap } from '../cover/map';
import type { Footprint } from '../cover/mask';
import type { MeshData } from './scenery';

export interface Chunk {
  plan: ChunkPlan;
  ground: THREE.Mesh;
  /** finest chunks only: the collider's heights (stream/build.ts) */
  heights?: Float32Array;
  /** finest chunks only: the road decks, verges and bridges to collide with (stream/build.ts) */
  decks?: DeckData[];
}
type Listener = (c: Chunk) => void;

const same = (a: ChunkPlan, b: ChunkPlan) =>
  a.cells === b.cells && a.coarser.n === b.coarser.n && a.coarser.s === b.coarser.s && a.coarser.w === b.coarser.w && a.coarser.e === b.coarser.e;

export interface StreamerOptions {
  /** the ground's Surface and the material the look gives it */
  surface: Surface;
  material: THREE.Material;
  parent: THREE.Object3D;
  detail?: Detail[];
  /** made by the page, so the bundler sees the worker's URL: new Worker(new URL('…/worker.ts', import.meta.url), { type: 'module' }) */
  worker: Worker;
  /** a new ground-cover map around the focus (cover/map.ts), for the grass */
  onCover?: (map: CoverMap) => void;
  /**
   * asks the worker for the county's roads, water and horizon, once, at the first focus (scenery.ts's sceneryMeshes
   * makes them meshes): first the roads round it with the water and horizon ('near'), then the other roads ('rest'),
   * once the finest ground round it is built; null and the worker's message if it couldn't build them
   */
  onScenery?: (meshes: MeshData[] | null, error?: string, part?: 'near' | 'rest') => void;
}

/** where the worker's time went, ms: its stages (load, world, roads, decks, water, horizon) and the chunks it built */
export interface StreamStats { stages: Record<string, number>; chunks: number; chunkMs: number }

export class Streamer {
  private held = new Map<ChunkKey, Chunk>();
  private wanted = new Map<ChunkKey, ChunkPlan>();
  private built: ChunkData[] = [];
  private focus: [number, number] | null = null;
  private listeners = { load: new Set<Listener>(), unload: new Set<Listener>() };
  private waiters: { done: () => void; within: number }[] = [];
  readonly stats: StreamStats = { stages: {}, chunks: 0, chunkMs: 0 };

  private world: CountyWorld;
  private o: StreamerOptions;

  constructor(world: CountyWorld, o: StreamerOptions) {
    this.world = world;
    this.o = o;
    o.worker.onmessage = (e: MessageEvent<FromChunkWorker>) => {
      const m = e.data;
      if (m.type === 'error' && m.key === 'scenery') return this.o.onScenery?.(null, m.message);
      if (m.type === 'error') return console.error(`chunk ${m.key}: ${m.message}`);
      if (m.type === 'cover') return this.o.onCover?.(m.map);
      if (m.type === 'scenery') return this.o.onScenery?.(m.meshes, undefined, m.part);
      if (m.type === 'timing') return void (this.stats.stages[m.stage] = m.ms);
      this.stats.chunks++;
      this.stats.chunkMs += m.data.ms;
      const want = this.wanted.get(m.data.plan.key);
      // a chunk the plan has moved on from is dropped
      if (want && same(want, m.data.plan)) this.built.push(m.data);
    };
  }

  /** the rider, or the camera's target; says whether the plan was made again (and a new cover map asked for) */
  setFocus(x: number, z: number): boolean {
    if (this.focus && Math.hypot(x - this.focus[0], z - this.focus[1]) < REPLAN) return false;
    // (the roads round the first focus come first)
    if (!this.focus && this.o.onScenery) this.o.worker.postMessage({ type: 'scenery', x, z } satisfies ToChunkWorker);
    this.focus = [x, z];
    this.wanted.clear();
    const d = (p: ChunkPlan) => Math.hypot((p.ix + 0.5) * TILE - x, (p.iz + 0.5) * TILE - z);
    const plans = planChunks(this.world, [x, z], this.o.detail ?? DETAIL).filter((p) => {
      const h = this.held.get(p.key);
      return !h || !same(h.plan, p);
    });
    plans.sort((a, b) => d(a) - d(b));
    for (const p of plans) this.wanted.set(p.key, p);
    this.built = this.built.filter((b) => { const w = this.wanted.get(b.plan.key); return w && same(w, b.plan); });
    this.o.worker.postMessage({ type: 'want', plans } satisfies ToChunkWorker);
    if (this.o.onCover) this.o.worker.postMessage({ type: 'cover', x, z } satisfies ToChunkWorker);
    this.settle();
    return true;
  }

  /** once a frame: swaps in built chunks for at most `budgetMs` */
  update(budgetMs: number) {
    const t0 = performance.now();
    while (this.built.length && performance.now() - t0 < budgetMs) {
      const d = this.built.shift()!, key = d.plan.key;
      const mesh = new THREE.Mesh(chunkGeometry(d), this.o.material);
      mesh.userData.surface = this.o.surface;
      mesh.receiveShadow = true;
      mesh.castShadow = d.plan.cells >= 32;
      mesh.name = `ground ${d.plan.ix * TILE},${d.plan.iz * TILE}`;
      const old = this.held.get(key);
      this.o.parent.add(mesh);
      if (old) {
        this.o.parent.remove(old.ground);
        old.ground.geometry.dispose();
        for (const fn of this.listeners.unload) fn(old);
      }
      const c: Chunk = { plan: d.plan, ground: mesh, heights: d.heights, decks: d.decks };
      this.held.set(key, c);
      this.wanted.delete(key);
      for (const fn of this.listeners.load) fn(c);
    }
    this.settle();
  }

  /** asks for a new ground-cover map centred on (x, z) now, whether or not the plan moved */
  coverAround(x: number, z: number) {
    if (this.o.onCover) this.o.worker.postMessage({ type: 'cover', x, z } satisfies ToChunkWorker);
  }

  /** where no ground cover grows in a chunk (decks, buildings, paving), from the district that places them; [] clears */
  setCoverMask(key: ChunkKey, shapes: Footprint[]) {
    this.o.worker.postMessage({ type: 'mask', key, shapes } satisfies ToChunkWorker);
  }

  on(e: 'load' | 'unload', fn: Listener) {
    this.listeners[e].add(fn);
    return () => void this.listeners[e].delete(fn);
  }

  /**
   * Resolves once every chunk the plan wants is in the scene; with `within`, once every one whose centre lies within
   * that many metres of the focus is (the first view needs only those: the rest streams in while it shows).
   */
  ready(within = Infinity) {
    return new Promise<void>((done) => { this.waiters.push({ done, within }); this.settle(); });
  }

  chunks() {
    return [...this.held.values()];
  }

  dispose() {
    this.o.worker.terminate();
    for (const c of this.held.values()) { this.o.parent.remove(c.ground); c.ground.geometry.dispose(); }
    this.held.clear();
  }

  private settle() {
    const f = this.focus;
    if (!f || !this.waiters.length) return;
    // the nearest chunk still to come (one the plan wants is wanted until it is swapped in, built or not)
    let near = Infinity;
    for (const p of this.wanted.values()) near = Math.min(near, Math.hypot((p.ix + 0.5) * TILE - f[0], (p.iz + 0.5) * TILE - f[1]));
    this.waiters = this.waiters.filter((w) => {
      if (near < w.within) return true;
      w.done();
      return false;
    });
  }
}
