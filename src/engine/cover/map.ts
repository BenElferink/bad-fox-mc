// The ground-cover map: a small square of the county around the focus, one texel a metre, saying for each spot the
// ground's height (as the fine ground tile draws it), how dense and tall the cover is, and the land's own colour there
// (as the ground tile paints it), so each blade takes the colour of the ground it grows from. Built in the chunk worker
// (plain arrays, no three.js objects on screen), read by the grass shader (cover/grass.ts).
import * as THREE from 'three/webgpu';
import { fineGround, groundPaint, groundTextures } from '../county/mesh';
import type { CountyWorld } from '../county/world';
import { fbm, smooth } from '../noise';

/** texels a side, and metres a texel */
export const COVER_RES = 256, COVER_TEXEL = 1;

export interface CoverMap {
  /** its north-west corner, metres */
  x0: number;
  z0: number;
  res: number;
  texel: number;
  /**
   * RGBA per texel: ground height, density 0..1, blade height (m), and the land's linear colour packed as
   * r * 65536 + g * 256 + b, each channel 255 * sqrt(linear) (so the darks keep their steps)
   */
  data: Float32Array;
}

const byte = (v: number) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255);

/** the cover map centred on (cx, cz), snapped to whole texels so it never shifts by part of one */
export function buildCoverMap(world: CountyWorld, cx: number, cz: number, res = COVER_RES, texel = COVER_TEXEL): CoverMap {
  const x0 = Math.round(cx / texel) * texel - (res * texel) / 2, z0 = Math.round(cz / texel) * texel - (res * texel) / 2;
  const data = new Float32Array(res * res * 4), memo = new Map<number, number>(), S = world.surfaces.surfaces;
  const paint = groundPaint(world), c = new THREE.Color(), sw = groundTextures(world).map(() => 0);
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const x = x0 + (i + 0.5) * texel, z = z0 + (j + 0.5) * texel, k = (j * res + i) * 4;
      const g = world.ground(x, z), cov = !g.road && !g.water ? S[g.surface]?.cover : undefined;
      data[k] = fineGround(world, memo, x, z);
      // (thinning and shortening over the metre or two beside a road or track, along a wandering line, so a field never starts at
      // a hard edge beside the path)
      const nr = cov ? world.nearestRoad(x, z, 14) : null, e = nr ? nr.d - nr.road.width / 2 + 1.5 * fbm(x * 0.21, z * 0.21, 2) : 99;
      const near = smooth(-0.8, 1.6, e);
      data[k + 1] = (cov?.density ?? 0) * near;
      data[k + 2] = (cov?.height ?? 0) * (0.45 + 0.55 * near);
      // (everywhere, roads too: under a road the paint takes its surroundings' colour, so a blade at a road's edge that
      // reads its colour from the road's texel still gets the land's)
      paint(x, z, 1, c, sw);
      data[k + 3] = byte(c.r) * 65536 + byte(c.g) * 256 + byte(c.b);
    }
  return { x0, z0, res, texel, data };
}
