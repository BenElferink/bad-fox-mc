// The ground-cover map: a small square of the county around the focus, one texel a metre, saying for each spot the
// ground's height (as the fine ground tile draws it), how dense and tall the cover is and its colour. Built in the
// chunk worker (plain arrays, no three.js), read by the grass shader (cover/grass.ts).
import { fineGround } from '../county/mesh';
import type { CountyWorld } from '../county/world';

/** texels a side, and metres a texel */
export const COVER_RES = 256, COVER_TEXEL = 1;

export interface CoverMap {
  /** its north-west corner, metres */
  x0: number;
  z0: number;
  res: number;
  texel: number;
  /** RGBA per texel: ground height, density 0..1, blade height (m), colour packed as r * 65536 + g * 256 + b */
  data: Float32Array;
}

const pack = (hex: string) => parseInt(hex.slice(1, 7), 16);

/** the cover map centred on (cx, cz), snapped to whole texels so it never shifts by part of one */
export function buildCoverMap(world: CountyWorld, cx: number, cz: number, res = COVER_RES, texel = COVER_TEXEL): CoverMap {
  const x0 = Math.round(cx / texel) * texel - (res * texel) / 2, z0 = Math.round(cz / texel) * texel - (res * texel) / 2;
  const data = new Float32Array(res * res * 4), memo = new Map<number, number>(), S = world.surfaces.surfaces;
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const x = x0 + (i + 0.5) * texel, z = z0 + (j + 0.5) * texel, k = (j * res + i) * 4;
      const g = world.ground(x, z), c = !g.road && !g.water ? S[g.surface]?.cover : undefined;
      data[k] = fineGround(world, memo, x, z);
      data[k + 1] = c?.density ?? 0;
      data[k + 2] = c?.height ?? 0;
      data[k + 3] = c ? pack(c.color) : 0;
    }
  return { x0, z0, res, texel, data };
}
