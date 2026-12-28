// The whole county as one scene graph: ground tiles (finer near a focus point, coarser away from it), the road
// network and the water, each mesh tagged with its Surface for the look to skin.
import * as THREE from 'three/webgpu';
import type { Surface } from '../look/surface';
import { groundSurface, groundTile, horizonGround, roadMeshes, waterMeshes } from './mesh';
import type { CountyWorld } from './world';
import { chunkGrid, DETAIL, planChunks, TILE } from '../stream/chunks';

export interface CountyScene {
  group: THREE.Group;
  surfaces: Surface[];
  tiles: number;
  ms: number;
}

/** `tiles: false` leaves the ground tiles out, for a page that streams them (stream/streamer.ts) */
export function countyScene(world: CountyWorld, focus: [number, number], detail = DETAIL, opts: { tiles?: boolean } = {}): CountyScene {
  const t = performance.now();
  const group = new THREE.Group(), ground = groundSurface(world);
  group.name = 'county';
  let tiles = 0;
  for (const c of opts.tiles === false ? [] : planChunks(world, focus, detail)) {
    const x = c.ix * TILE, z = c.iz * TILE;
    const m = new THREE.Mesh(groundTile(world, x, z, TILE, c.cells, c.coarser, c.outer));
    m.userData.surface = ground;
    m.receiveShadow = true;
    m.castShadow = c.cells >= 32; // far hills cast no shadow: the sun's shadow area never reaches them
    m.name = `ground ${x},${z}`;
    group.add(m);
    tiles++;
  }
  const { ix0, iz0, ix1, iz1 } = chunkGrid(world);
  const x0 = ix0 * TILE, z0 = iz0 * TILE, x1 = ix1 * TILE, z1 = iz1 * TILE;
  group.add(horizonGround(world, { x0, z0, x1, z1 }, TILE), roadMeshes(world), waterMeshes(world));
  const surfaces = new Map<string, Surface>();
  group.traverse((o) => {
    const s = o.userData.surface as Surface | undefined;
    if (s) surfaces.set(s.key, s);
  });
  return { group, surfaces: [...surfaces.values()], tiles, ms: performance.now() - t };
}

/** gives every tagged mesh under `root` its look's material, one material per surface (reusing those in `made`) */
export function skin(root: THREE.Object3D, material: (s: Surface) => THREE.Material, made = new Map<string, THREE.Material>()) {
  root.traverse((o) => {
    const m = o as THREE.Mesh, s = m.userData?.surface as Surface | undefined;
    if (!m.isMesh || !s) return;
    let mat = made.get(s.key);
    if (!mat) made.set(s.key, (mat = material(s)));
    m.material = mat;
  });
  return made;
}
