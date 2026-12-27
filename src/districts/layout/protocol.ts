// What the page and the district worker say to each other.
import type { ChunkKey } from '../../engine/stream/chunks';
import type { Booked } from '../kit/signs';
import type { BuiltCell, BuiltChunk, CellInfo, Level } from './build';

export type ToDistrict =
  /** the cells wanted now, nearest first: replaces whatever is still waiting */
  | { type: 'cells'; want: { key: string; level: Level }[] }
  | { type: 'chunk'; key: ChunkKey; ix: number; iz: number };
export type FromDistrict =
  | { type: 'ready'; cells: CellInfo[]; dropped: { id: string; why: string }[] }
  | { type: 'cell'; cell: BuiltCell; signs: Booked[] }
  | { type: 'chunk'; chunk: BuiltChunk; signs: Booked[] }
  | { type: 'error'; message: string };
