// The chunk worker: builds chunks the streamer asks for, from its own copy of the county, and posts their arrays back
// with the buffers transferred, and the ground-cover map around the focus (cover/map.ts), which goes first. Requests
// that are superseded before their turn are dropped.
import { redtail } from '../county/redtail';
import { buildCoverMap, type CoverMap } from '../cover/map';
import { buildChunk, chunkBuffers } from './build';
import type { ChunkPlan } from './chunks';

export type ToChunkWorker = { type: 'want'; plans: ChunkPlan[] } | { type: 'cover'; x: number; z: number };
export type FromChunkWorker =
  | { type: 'chunk'; data: ReturnType<typeof buildChunk> }
  | { type: 'cover'; map: CoverMap }
  | { type: 'error'; key: string; message: string };

const world = redtail();
let queue: ChunkPlan[] = [];
let cover: { x: number; z: number } | null = null;
let busy = false;

function next() {
  if (cover) {
    const { x, z } = cover;
    cover = null;
    busy = true;
    const map = buildCoverMap(world, x, z);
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
  if (e.data.type === 'want') queue = e.data.plans.slice();
  else cover = { x: e.data.x, z: e.data.z };
  if (!busy) next();
};
