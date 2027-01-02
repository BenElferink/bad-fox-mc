// The chunk worker: builds chunks the streamer asks for, from its own copy of the county, and posts their arrays back
// with the buffers transferred, and the ground-cover map around the focus (cover/map.ts, cleared under the districts'
// footprints, cover/mask.ts), which goes first; then, when asked, the county's roads, water and horizon (scenery.ts),
// so the main thread never builds them. The roads come in two parts: those round the focus with the water and horizon,
// so the first view waits only for them, and the rest once the first view's finest ground is built (no finest chunk
// beyond it is built before then: its decks may be the rest's). Requests that are superseded before their turn are dropped. It reports how
// long each stage took ('timing'), so a slow start says where its time went.
import { horizonGround, roadMeshes, waterMeshes } from '../county/mesh';
import { redtail } from '../county/redtail';
import { buildCoverMap, COVER_RES, COVER_TEXEL, type CoverMap } from '../cover/map';
import { maskCover, type Footprint } from '../cover/mask';
import { binRoads, buildChunk, chunkBuffers, nearRoad, nearTile } from './build';
import { chunkGrid, TILE, type ChunkKey, type ChunkPlan } from './chunks';
import { sceneryBuffers, sceneryData, type MeshData } from './scenery';

export type ToChunkWorker =
  | { type: 'want'; plans: ChunkPlan[] }
  | { type: 'cover'; x: number; z: number }
  /** a chunk's footprints where no cover grows; an empty list clears them */
  | { type: 'mask'; key: ChunkKey; shapes: Footprint[] }
  /** the roads, water and horizon, once, the roads round (x, z) first */
  | { type: 'scenery'; x: number; z: number };
export type FromChunkWorker =
  | { type: 'chunk'; data: ReturnType<typeof buildChunk> }
  | { type: 'cover'; map: CoverMap }
  /** 'near': the roads round the focus, the water and the horizon; 'rest': the other roads */
  | { type: 'scenery'; part: 'near' | 'rest'; meshes: MeshData[] }
  /** how long a stage took in the worker, ms */
  | { type: 'timing'; stage: string; ms: number }
  | { type: 'error'; key: string; message: string };

const timing = (stage: string, ms: number) => postMessage({ type: 'timing', stage, ms } satisfies FromChunkWorker);
const t0 = performance.now();
const world = redtail();
timing('world', performance.now() - t0);
// (a worker's clock starts when it is made: up to its first line, it was loading and parsing its code and the data)
timing('load', t0);
let scenery: 'no' | 'asked' | 'near' | 'sent' = 'no';
/** where the scenery was asked for: the roads round it come first */
let sceneryAt: [number, number] = [0, 0];
let queue: ChunkPlan[] = [];
/** the first list of wanted chunks has come (an empty queue before it doesn't mean the near ground is built) */
let listed = false;
let cover: { x: number; z: number } | null = null;
/** the last cover map's centre, to build it again when a mask changes under it */
let coverAt: { x: number; z: number } | null = null;
const masks = new Map<ChunkKey, Footprint[]>();

/** the footprints of every chunk the map at (x, z) overlaps */
function* masksNear(x: number, z: number) {
  const half = (COVER_RES * COVER_TEXEL) / 2;
  for (const [key, shapes] of masks) {
    const [ix, iz] = key.split(',').map(Number), cx0 = ix * TILE, cz0 = iz * TILE;
    if (cx0 > x + half || cx0 + TILE < x - half || cz0 > z + half || cz0 + TILE < z - half) continue;
    yield* shapes;
  }
}
let busy = false;

function next() {
  if (cover) {
    const { x, z } = cover;
    cover = null;
    busy = true;
    coverAt = { x, z };
    const map = buildCoverMap(world, x, z);
    maskCover(map, masksNear(x, z));
    postMessage({ type: 'cover', map } satisfies FromChunkWorker, { transfer: [map.data.buffer as ArrayBuffer] });
    return void setTimeout(next, 0);
  }
  if (scenery === 'asked') {
    scenery = 'near';
    busy = true;
    try {
      const near = nearRoad(sceneryAt);
      let t = performance.now();
      const roads = roadMeshes(world, near);
      timing('roads', performance.now() - t);
      // (the finest chunks collide with the roads' triangles: bin them now, before the meshes are posted away)
      t = performance.now();
      binRoads(world, roads);
      timing('decks', performance.now() - t);
      t = performance.now();
      const water = waterMeshes(world);
      timing('water', performance.now() - t);
      t = performance.now();
      const { ix0, iz0, ix1, iz1 } = chunkGrid(world);
      const horizon = horizonGround(world, { x0: ix0 * TILE, z0: iz0 * TILE, x1: ix1 * TILE, z1: iz1 * TILE }, TILE);
      timing('horizon', performance.now() - t);
      const meshes = sceneryData([roads, water, horizon]);
      postMessage({ type: 'scenery', part: 'near', meshes } satisfies FromChunkWorker, { transfer: sceneryBuffers(meshes) });
    } catch (e) {
      scenery = 'sent';
      postMessage({ type: 'error', key: 'scenery', message: (e as Error).message } satisfies FromChunkWorker);
    }
    return void setTimeout(next, 0);
  }
  // the rest of the roads once no finest chunk round the focus is waiting (a finest chunk beyond it waits for them)
  if (scenery === 'near' && listed && !(queue[0]?.cells === 64 && nearTile(sceneryAt, queue[0].ix, queue[0].iz))) {
    scenery = 'sent';
    busy = true;
    try {
      const near = nearRoad(sceneryAt);
      const t = performance.now();
      const roads = roadMeshes(world, (r) => !near(r));
      binRoads(world, roads);
      timing('roadsRest', performance.now() - t);
      const meshes = sceneryData([roads]);
      postMessage({ type: 'scenery', part: 'rest', meshes } satisfies FromChunkWorker, { transfer: sceneryBuffers(meshes) });
    } catch (e) {
      postMessage({ type: 'error', key: 'scenery', message: (e as Error).message } satisfies FromChunkWorker);
    }
    return void setTimeout(next, 0);
  }
  const plan = queue.shift();
  if (!plan) return void (busy = false);
  busy = true;
  try {
    const data = buildChunk(world, plan);
    postMessage({ type: 'chunk', data } satisfies FromChunkWorker, { transfer: chunkBuffers(data) });
  } catch (e) {
    postMessage({ type: 'error', key: plan.key, message: (e as Error).message } satisfies FromChunkWorker);
  }
  // yield between chunks, so a newer request can replace the queue
  setTimeout(next, 0);
}

onmessage = (e: MessageEvent<ToChunkWorker>) => {
  // the streamer sends the whole wanted list, nearest first: it replaces whatever is still waiting
  const m = e.data;
  if (m.type === 'want') [queue, listed] = [m.plans.slice(), true];
  else if (m.type === 'cover') cover = { x: m.x, z: m.z };
  else if (m.type === 'scenery') {
    if (scenery === 'no') [scenery, sceneryAt] = ['asked', [m.x, m.z]];
  }
  else {
    if (m.shapes.length) masks.set(m.key, m.shapes);
    else masks.delete(m.key);
    // the grass shows the change at once if the map it reads is near
    if (coverAt && !cover) cover = coverAt;
  }
  if (!busy) next();
};
