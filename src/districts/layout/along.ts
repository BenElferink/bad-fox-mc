import type { XZ } from '../../engine/county/types';

/** a point `s` metres along a road, with its direction */
export function along(r: { pts: XZ[]; cum: number[]; length: number }, s: number) {
  let i = 0;
  while (i < r.pts.length - 2 && r.cum[i + 1] < s) i++;
  const [a, b] = [r.pts[i], r.pts[i + 1]], L = r.cum[i + 1] - r.cum[i] || 1, u = (s - r.cum[i]) / L;
  return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L };
}
