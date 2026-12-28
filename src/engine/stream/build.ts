// A chunk's arrays, built off the main thread: the ground tile (county/mesh.ts's groundTile, the very mesh the one-shot
// scene draws) as plain typed arrays, and for the finest chunks what the physics collides with: the ground's heights and
// the road decks, verges and bridges (parapets and piers too) as they are drawn. Plain arrays only, so a worker can
// build them and transfer their buffers.
import * as THREE from 'three/webgpu';
import { polylineNearest } from '../county/geom';
import { groundTile, roadMeshes } from '../county/mesh';
import type { CountyWorld, Roadway } from '../county/world';
import { chunkKey, DETAIL, TILE, type ChunkKey, type ChunkPlan } from './chunks';

/** a fixed collider's triangles, in world space; surface: the road's surface key, 'verge' or 'bridge' */
export interface DeckData { surface: string; vertices: Float32Array; indices: Uint32Array }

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
  /** finest chunks only: the road decks, verges and bridges whose triangles' centres fall in it */
  decks?: DeckData[];
  /** how long the worker took to build it, ms */
  ms: number;
}

/** the county's road meshes, built once per county, per thread, until `releaseRoads` (the worker posts them away) */
const roadsOf = new WeakMap<CountyWorld, THREE.Group>();
export function countyRoads(world: CountyWorld) {
  let r = roadsOf.get(world);
  if (!r) roadsOf.set(world, (r = roadMeshes(world)));
  return r;
}
export const releaseRoads = (world: CountyWorld) => void roadsOf.delete(world);

// The worker builds the roads in two parts: first those the first view's finest ground collides with and shows, then,
// once that ground is built, the rest. The two parts together are the very meshes roadMeshes builds in one go (each road
// is built from the county alone, never from another road's mesh).
/** the first view's finest tiles: every point of them within this of the focus (a finest tile's centre is nearer than
 * the finest ring, its farthest corner half a diagonal farther) */
export const NEAR_TILES = DETAIL[0].within + (TILE / 2) * Math.SQRT2;
/** the farthest a road's triangles lie from its own line: its verges, and the junction plates it carries (built with the
 * widest road at the node, whose arcs end within 60 m of it) */
const ROAD_SPREAD = 80;
/** whether every point of the tile lies within NEAR_TILES of the focus */
export const nearTile = (focus: [number, number], ix: number, iz: number) => {
  const dx = Math.max(Math.abs(ix * TILE - focus[0]), Math.abs((ix + 1) * TILE - focus[0]));
  const dz = Math.max(Math.abs(iz * TILE - focus[1]), Math.abs((iz + 1) * TILE - focus[1]));
  return Math.hypot(dx, dz) <= NEAR_TILES;
};
/** the roads the first part builds: any triangle in a near tile is one of theirs */
export const nearRoad = (focus: [number, number]) => (r: Roadway) => polylineNearest(focus[0], focus[1], r.pts, r.cum).d < NEAR_TILES + ROAD_SPREAD;

/** every road mesh's triangles, binned by the chunk their centre falls in: built once per county, per thread */
const bins = new WeakMap<CountyWorld, Map<ChunkKey, Map<string, number[]>>>();
export function deckBins(world: CountyWorld) {
  let b = bins.get(world);
  if (b) return b;
  bins.set(world, (b = new Map()));
  addBins(b, countyRoads(world));
  return b;
}
/** bins a part of the roads as the worker builds it (deckBins then holds only the parts binned so far) */
export function binRoads(world: CountyWorld, roads: THREE.Group) {
  let b = bins.get(world);
  if (!b) bins.set(world, (b = new Map()));
  addBins(b, roads);
}
function addBins(b: Map<ChunkKey, Map<string, number[]>>, roads: THREE.Group) {
  roads.updateMatrixWorld(true);
  for (const o of roads.children) {
    const m = o as THREE.Mesh;
    // lane markings lie on the decks and add nothing to collide with
    const surface = m.name.startsWith('roads-') ? m.name.slice(6) : m.name === 'verges' ? 'verge' : m.name === 'bridge' ? 'bridge' : null;
    if (!surface || !m.isMesh) continue;
    const pos = m.geometry.getAttribute('position'), idx = m.geometry.getIndex(), n = idx ? idx.count : pos.count;
    const at = (k: number) => (idx ? idx.getX(k) : k);
    for (let k = 0; k + 2 < n; k += 3) {
      const a = at(k), c = at(k + 1), d = at(k + 2);
      const cx = (pos.getX(a) + pos.getX(c) + pos.getX(d)) / 3, cz = (pos.getZ(a) + pos.getZ(c) + pos.getZ(d)) / 3;
      const key = chunkKey(Math.floor(cx / TILE), Math.floor(cz / TILE));
      let bySurface = b.get(key);
      if (!bySurface) b.set(key, (bySurface = new Map()));
      let tri = bySurface.get(surface);
      if (!tri) bySurface.set(surface, (tri = []));
      for (const v of [a, c, d]) tri.push(pos.getX(v), pos.getY(v), pos.getZ(v));
    }
  }
}

/** the decks, verges and bridges a chunk collides with */
export function chunkDecks(world: CountyWorld, key: ChunkKey): DeckData[] {
  const out: DeckData[] = [];
  for (const [surface, tri] of deckBins(world).get(key) ?? []) {
    const vertices = Float32Array.from(tri);
    out.push({ surface, vertices, indices: Uint32Array.from({ length: vertices.length / 3 }, (_, k) => k) });
  }
  return out;
}

export function buildChunk(world: CountyWorld, plan: ChunkPlan): ChunkData {
  const t0 = performance.now();
  const g = groundTile(world, plan.ix * TILE, plan.iz * TILE, TILE, plan.cells, plan.coarser);
  const a = (name: string) => g.getAttribute(name).array as Float32Array;
  const position = a('position'), n = plan.cells + 1;
  let heights: Float32Array | undefined;
  if (plan.cells === 64) {
    // the first n * n vertices are the grid, row by row (the skirt follows them)
    heights = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) heights[k] = position[k * 3 + 1];
  }
  const decks = plan.cells === 64 ? chunkDecks(world, plan.key) : undefined;
  return { plan, position, normal: a('normal'), color: a('color'), uv: a('uv'), splat: a('splat'), index: Uint32Array.from(g.getIndex()!.array), heights, decks, ms: performance.now() - t0 };
}

/** the buffers to transfer when posting a chunk */
export const chunkBuffers = (d: ChunkData) =>
  [d.position, d.normal, d.color, d.uv, d.splat, d.index, ...(d.heights ? [d.heights] : []), ...(d.decks ?? []).flatMap((k) => [k.vertices, k.indices])]
    .map((t) => t.buffer as ArrayBuffer);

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
