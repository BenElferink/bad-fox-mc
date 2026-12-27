// The chunk worker: builds chunks the streamer asks for, from its own copy of the county, and posts their arrays back
// with the buffers transferred, and the ground-cover map around the focus (cover/map.ts, cleared under the districts'
// footprints, cover/mask.ts), which goes first. Requests that are superseded before their turn are dropped.
import { redtail } from '../county/redtail';
import { buildCoverMap, COVER_RES, COVER_TEXEL, type CoverMap } from '../cover/map';
import { maskCover, type Footprint } from '../cover/mask';
import { buildChunk, chunkBuffers } from './build';
import { TILE, type ChunkKey, type ChunkPlan } from './chunks';

export type ToChunkWorker =
  | { type: 'want'; plans: ChunkPlan[] }
  | { type: 'cover'; x: number; z: number }
  /** a chunk's footprints where no cover grows; an empty list clears them */
  | { type: 'mask'; key: ChunkKey; shapes: Footprint[] };
export type FromChunkWorker =
  | { type: 'chunk'; data: ReturnType<typeof buildChunk> }
  | { type: 'cover'; map: CoverMap }
  | { type: 'error'; key: string; message: string };

const world = redtail();
let queue: ChunkPlan[] = [];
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
  if (m.type === 'want') queue = m.plans.slice();
  else if (m.type === 'cover') cover = { x: m.x, z: m.z };
  else {
    if (m.shapes.length) masks.set(m.key, m.shapes);
    else masks.delete(m.key);
    // the grass shows the change at once if the map it reads is near
    if (coverAt && !cover) cover = coverAt;
  }
  if (!busy) next();
};
