// Where ground cover must not grow although the surface would grow it: under decks, buildings, paving and yards. The
// districts (#23-#25) hand their footprints per chunk to the streamer (Streamer.setCoverMask); the chunk worker clears
// them out of the cover map before the grass reads it. Plain data, no three.js.
import type { CoverMap } from './map';

export type Footprint =
  /** a rectangle centred on (x, z), half its width along its own x and half its depth along its own z, turned by yaw */
  | { kind: 'rect'; x: number; z: number; halfW: number; halfD: number; yaw: number }
  | { kind: 'circle'; x: number; z: number; r: number }
  /** any simple polygon, either winding */
  | { kind: 'poly'; pts: [number, number][] };

/** cover stops this far short of a footprint, metres, so no blade pokes through a wall or a kerb */
export const MASK_EDGE = 0.3;

function bounds(f: Footprint, e: number): [number, number, number, number] {
  if (f.kind === 'circle') return [f.x - f.r - e, f.z - f.r - e, f.x + f.r + e, f.z + f.r + e];
  if (f.kind === 'rect') {
    const c = Math.abs(Math.cos(f.yaw)), s = Math.abs(Math.sin(f.yaw));
    const hx = f.halfW * c + f.halfD * s + e, hz = f.halfW * s + f.halfD * c + e;
    return [f.x - hx, f.z - hz, f.x + hx, f.z + hz];
  }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of f.pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0 - e, z0 - e, x1 + e, z1 + e];
}

function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  const x = ax + dx * t - px, z = az + dz * t - pz;
  return x * x + z * z;
}

/** whether (x, z) is inside the footprint or within `e` of it */
export function covered(f: Footprint, x: number, z: number, e = MASK_EDGE) {
  if (f.kind === 'circle') return Math.hypot(x - f.x, z - f.z) <= f.r + e;
  if (f.kind === 'rect') {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw), dx = x - f.x, dz = z - f.z;
    // into the rectangle's own axes (yaw turns its x toward -z, as three.js turns about +Y)
    const u = dx * c - dz * s, v = dx * s + dz * c;
    return Math.abs(u) <= f.halfW + e && Math.abs(v) <= f.halfD + e;
  }
  const P = f.pts;
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    if (segDist2(x, z, xi, zi, xj, zj) <= e * e) return true;
  }
  return inside;
}

/** zeroes the cover's density on every texel the footprints cover */
export function maskCover(map: CoverMap, shapes: Iterable<Footprint>, e = MASK_EDGE) {
  const { x0, z0, res, texel, data } = map;
  for (const f of shapes) {
    const [bx0, bz0, bx1, bz1] = bounds(f, e);
    const i0 = Math.max(0, Math.floor((bx0 - x0) / texel)), i1 = Math.min(res - 1, Math.floor((bx1 - x0) / texel));
    const j0 = Math.max(0, Math.floor((bz0 - z0) / texel)), j1 = Math.min(res - 1, Math.floor((bz1 - z0) / texel));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (covered(f, x0 + (i + 0.5) * texel, z0 + (j + 0.5) * texel, e)) data[(j * res + i) * 4 + 1] = 0;
  }
}
