// The chunk worker: builds chunks the streamer asks for, from its own copy of the county, and posts their arrays back
// with the buffers transferred. Requests that are superseded before their turn are dropped by key.
import { redtail } from '../county/redtail';
import { buildChunk, chunkBuffers } from './build';
import type { ChunkPlan } from './chunks';

export type ToChunkWorker = { type: 'want'; plans: ChunkPlan[] };
export type FromChunkWorker = { type: 'chunk'; data: ReturnType<typeof buildChunk> } | { type: 'error'; key: string; message: string };

const world = redtail();
let queue: ChunkPlan[] = [];
let busy = false;

function next() {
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
  if (e.data.type !== 'want') return;
  // the streamer sends the whole wanted list, nearest first: it replaces whatever is still waiting
  queue = e.data.plans.slice();
  if (!busy) next();
};
