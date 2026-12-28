// The whole county as one scene graph: ground tiles (finer near a focus point, coarser away from it), the road
// network and the water, each mesh tagged with its Surface for the look to skin.
import * as THREE from 'three/webgpu';
import type { Surface } from '../look/surface';
import { groundSurface, groundTile, horizonGround, roadMeshes, waterMeshes } from './mesh';
import type { CountyWorld } from './world';

/** ground tile size, metres */
export const TILE = 256;
/** how far past the county's edge the ground goes on, metres (so the horizon isn't a cliff) */
export const MARGIN = 768;

/** detail rings around the focus: tiles whose centre is nearer than `within` get `cells` quads a side */
export interface Detail { within: number; cells: number }
export const DETAIL: Detail[] = [
  { within: 420, cells: 64 }, // 4 m
  { within: 1100, cells: 32 }, // 8 m
  { within: Infinity, cells: 16 }, // 16 m
];

export interface CountyScene {
  group: THREE.Group;
  surfaces: Surface[];
  tiles: number;
  ms: number;
}

export function countyScene(world: CountyWorld, focus: [number, number], detail = DETAIL): CountyScene {
  const t = performance.now();
  const B = world.county.bounds, group = new THREE.Group(), ground = groundSurface(world);
  group.name = 'county';
  let tiles = 0;
  const mesas = world.county.landmarks.filter((l) => l.kind === 'mesa' && l.r);
  const x0 = Math.floor((B.minX - MARGIN) / TILE) * TILE, z0 = Math.floor((B.minZ - MARGIN) / TILE) * TILE;
  const x1 = Math.ceil((B.maxX + MARGIN) / TILE) * TILE, z1 = Math.ceil((B.maxZ + MARGIN) / TILE) * TILE;
  const cellsAt = (x: number, z: number) => {
    const d = Math.hypot(x + TILE / 2 - focus[0], z + TILE / 2 - focus[1]);
    // tiles a mesa stands on are always fine, so its walls stay sheer from across the county
    const mesa = mesas.some((m) => Math.max(Math.abs(x + TILE / 2 - m.x), Math.abs(z + TILE / 2 - m.z)) < TILE / 2 + m.r! * 2.4);
    return Math.max(detail.find((r) => d < r.within)!.cells, mesa ? detail[0].cells : 0);
  };
  for (let z = z0; z < z1; z += TILE)
    for (let x = x0; x < x1; x += TILE) {
      const cells = cellsAt(x, z), step = (c: number) => (c < cells ? TILE / c : undefined);
      // the step of each coarser neighbour, so this tile's edge meets it without a step
      const coarser = { n: step(cellsAt(x, z - TILE)), s: step(cellsAt(x, z + TILE)), w: step(cellsAt(x - TILE, z)), e: step(cellsAt(x + TILE, z)) };
      const m = new THREE.Mesh(groundTile(world, x, z, TILE, cells, coarser));
      m.userData.surface = ground;
      m.receiveShadow = true;
      m.castShadow = cells >= 32; // far hills cast no shadow: the sun's shadow area never reaches them
      m.name = `ground ${x},${z}`;
      group.add(m);
      tiles++;
    }
  group.add(horizonGround(world, { x0, z0, x1, z1 }, TILE), roadMeshes(world), waterMeshes(world));
  const surfaces = new Map<string, Surface>();
  group.traverse((o) => {
    const s = o.userData.surface as Surface | undefined;
    if (s) surfaces.set(s.key, s);
  });
  return { group, surfaces: [...surfaces.values()], tiles, ms: performance.now() - t };
}

/** gives every tagged mesh under `root` its look's material, one material per surface */
export function skin(root: THREE.Object3D, material: (s: Surface) => THREE.Material) {
  const made = new Map<string, THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh, s = m.userData?.surface as Surface | undefined;
    if (!m.isMesh || !s) return;
    let mat = made.get(s.key);
    if (!mat) made.set(s.key, (mat = material(s)));
    m.material = mat;
  });
  return made;
}
