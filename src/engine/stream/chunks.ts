// Which ground chunks to hold around a focus point, and at what detail: a pure function of the county and the focus,
// shared by the one-shot scene (county/scene.ts), the streamer and the tests. A chunk is one 256 m ground tile.
import type { Coarser } from '../county/mesh';
import type { CountyWorld } from '../county/world';

/** chunk (ground tile) size, metres */
export const TILE = 256;
/** how far past the county's edge the ground goes on, metres (so the horizon isn't a cliff) */
export const MARGIN = 768;

/** detail rings around the focus: chunks whose centre is nearer than `within` get `cells` quads a side */
export interface Detail { within: number; cells: 16 | 32 | 64 }
export const DETAIL: Detail[] = [
  { within: 420, cells: 64 }, // 4 m
  { within: 1100, cells: 32 }, // 8 m
  { within: Infinity, cells: 16 }, // 16 m
];

/** the streamer makes its plan again once the focus has moved this far from the last plan's focus, metres */
export const REPLAN = 64;
/**
 * Half the width of the sun's shadow area in /play, metres, per tier; the area follows the rider. It is kept here, by the
 * rings, because the two are tied: the area must stay clear of every edge where the detail changes (there a skirt
 * hangs, and a tile of the last plan can meet one of the new plan out of step), or a thin shadow line shows along the
 * edge. The chunk tests check it, with the county's own sun and ground.
 */
export const SHADOW_EXTENT = { desktop: 70, phone: 45 } as const;

/** a chunk's key on the tile grid */
export type ChunkKey = string;
export interface ChunkPlan {
  key: ChunkKey;
  /** its north-west corner on the tile grid (metres = index * TILE) */
  ix: number;
  iz: number;
  cells: 16 | 32 | 64;
  /** the step of each coarser neighbour, so this chunk's edge meets it without a step */
  coarser: Coarser;
}

export const chunkKey = (ix: number, iz: number): ChunkKey => `${ix},${iz}`;

/** the tile grid's extent: the county's bounds plus the margin, in whole tiles */
export function chunkGrid(world: CountyWorld) {
  const B = world.county.bounds;
  return {
    ix0: Math.floor((B.minX - MARGIN) / TILE), iz0: Math.floor((B.minZ - MARGIN) / TILE),
    ix1: Math.ceil((B.maxX + MARGIN) / TILE), iz1: Math.ceil((B.maxZ + MARGIN) / TILE),
  };
}

/** every chunk of the county, its detail set by its distance from `focus` (mesa chunks always finest) */
export function planChunks(world: CountyWorld, focus: [number, number], detail: Detail[] = DETAIL): ChunkPlan[] {
  const mesas = world.county.landmarks.filter((l) => l.kind === 'mesa' && l.r);
  const cellsAt = (ix: number, iz: number) => {
    const cx = (ix + 0.5) * TILE, cz = (iz + 0.5) * TILE, d = Math.hypot(cx - focus[0], cz - focus[1]);
    // chunks a mesa stands on are always fine, so its walls stay sheer from across the county
    const mesa = mesas.some((m) => Math.max(Math.abs(cx - m.x), Math.abs(cz - m.z)) < TILE / 2 + m.r! * 2.4);
    return Math.max(detail.find((r) => d < r.within)!.cells, mesa ? detail[0].cells : 0) as 16 | 32 | 64;
  };
  const { ix0, iz0, ix1, iz1 } = chunkGrid(world), out: ChunkPlan[] = [];
  for (let iz = iz0; iz < iz1; iz++)
    for (let ix = ix0; ix < ix1; ix++) {
      const cells = cellsAt(ix, iz), step = (c: number) => (c < cells ? TILE / c : undefined);
      const coarser = { n: step(cellsAt(ix, iz - 1)), s: step(cellsAt(ix, iz + 1)), w: step(cellsAt(ix - 1, iz)), e: step(cellsAt(ix + 1, iz)) };
      out.push({ key: chunkKey(ix, iz), ix, iz, cells, coarser });
    }
  return out;
}
