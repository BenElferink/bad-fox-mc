// What the page and the district worker say to each other.
import type { ChunkKey } from '../../engine/stream/chunks';
import type { Booked } from '../kit/signs';
import type { BuiltCell, BuiltChunk, CellInfo, Level } from './build';

export interface CellWish { key: string; level: Level }

export type ToDistrict =
  /** first, once: the close-up models the page has loaded, by id */
  | { type: 'open'; models: string[] }
  /** the cells wanted now, nearest first: replaces whatever is still waiting. `got`: how many cell replies (errors too)
   *  the page has had, so that one still on its way is not built again */
  | { type: 'cells'; want: CellWish[]; got: number }
  | { type: 'chunk'; key: ChunkKey; ix: number; iz: number };
export type FromDistrict =
  | { type: 'ready'; cells: CellInfo[]; dropped: { id: string; why: string }[] }
  | { type: 'cell'; cell: BuiltCell; signs: Booked[] }
  | { type: 'chunk'; chunk: BuiltChunk; signs: Booked[] }
  /** signs no cell has shown yet, booked while there was nothing else to do */
  | { type: 'signs'; signs: Booked[] }
  /** `chunk` or `cell`: only that one could not be built; neither: there will be no district */
  | { type: 'error'; message: string; chunk?: ChunkKey; cell?: CellWish };

/** the cells to build: those wanted that are not among the replies the page has yet to get */
export function toBuild(want: CellWish[], onTheWay: readonly CellWish[]): CellWish[] {
  const coming = new Map(onTheWay.map((c) => [c.key, c.level]));
  return want.filter((w) => coming.get(w.key) !== w.level);
}
