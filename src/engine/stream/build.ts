// A chunk's arrays, built off the main thread: the ground tile (county/mesh.ts's groundTile, the very mesh the one-shot
// scene draws) as plain typed arrays, and for the finest chunks the heights its collider uses. Plain arrays only, so a
// worker can build them and transfer their buffers.
import * as THREE from 'three/webgpu';
import { groundTile } from '../county/mesh';
import type { CountyWorld } from '../county/world';
import { TILE, type ChunkPlan } from './chunks';

export interface ChunkData {
  plan: ChunkPlan;
  position: Float32Array;
  normal: Float32Array;
  /** rgb from the surface table, alpha how much of the ground has rock strata */
  color: Float32Array;
  uv: Float32Array;
  /** the ground textures' weights (county/mesh.ts groundTextures) */
  splat: Float32Array;
  index: Uint32Array;
  /** finest chunks only: (cells + 1)^2 heights, row by row from the north-west corner, for the collider */
  heights?: Float32Array;
}

export function buildChunk(world: CountyWorld, plan: ChunkPlan): ChunkData {
  const g = groundTile(world, plan.ix * TILE, plan.iz * TILE, TILE, plan.cells, plan.coarser);
  const a = (name: string) => g.getAttribute(name).array as Float32Array;
  const position = a('position'), n = plan.cells + 1;
  let heights: Float32Array | undefined;
  if (plan.cells === 64) {
    // the first n * n vertices are the grid, row by row (the skirt follows them)
    heights = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) heights[k] = position[k * 3 + 1];
  }
  return { plan, position, normal: a('normal'), color: a('color'), uv: a('uv'), splat: a('splat'), index: Uint32Array.from(g.getIndex()!.array), heights };
}

/** the buffers to transfer when posting a chunk */
export const chunkBuffers = (d: ChunkData) =>
  [d.position, d.normal, d.color, d.uv, d.splat, d.index, ...(d.heights ? [d.heights] : [])].map((t) => t.buffer as ArrayBuffer);

/** the chunk's ground as a geometry again, on the main thread */
export function chunkGeometry(d: ChunkData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(d.color, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
  g.setAttribute('splat', new THREE.BufferAttribute(d.splat, 4));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingSphere();
  return g;
}
