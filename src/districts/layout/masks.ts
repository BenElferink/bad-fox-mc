// Where no ground cover grows, chunk by chunk. The streamer keeps one mask a chunk and a new one replaces it whole, so
// where two districts meet on a chunk each one's footprints go in together with the other's.
import type { Footprint } from '../../engine/cover/mask';
import type { ChunkKey } from '../../engine/stream/chunks';

/** the streamer's part that is used here */
export interface Masked { setCoverMask(key: ChunkKey, shapes: Footprint[]): void }

const masks = new WeakMap<Masked, Map<ChunkKey, Map<string, Footprint[]>>>();

/** sets what district `owner` covers on a chunk ([]: nothing any more) and sends the chunk's whole mask */
export function coverBy(streamer: Masked, owner: string, key: ChunkKey, shapes: Footprint[]) {
  let chunks = masks.get(streamer);
  if (!chunks) masks.set(streamer, (chunks = new Map()));
  const by = chunks.get(key) ?? new Map<string, Footprint[]>();
  if (shapes.length) by.set(owner, shapes); else by.delete(owner);
  if (by.size) chunks.set(key, by); else chunks.delete(key);
  streamer.setCoverMask(key, [...by.values()].flat());
}
