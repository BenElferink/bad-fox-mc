// Plane geometry on the county's ground (x east, z south, metres): polygons, polylines, distances and a
// Catmull-Rom smoothing for roads and rivers. No three.js.
import type { XZ } from './types';

export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az);

export function pointInPoly(x: number, z: number, poly: XZ[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** distance from (x, z) to segment a-b, and how far along it (0..1) the nearest point is */
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return { d: dist(x, z, ax + u * dx, az + u * dz), u };
}

/** signed distance to a polygon's edge: positive inside, negative outside */
export function polySigned(x: number, z: number, poly: XZ[]) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(x, z, poly[j][0], poly[j][1], poly[i][0], poly[i][1]).d);
  return pointInPoly(x, z, poly) ? d : -d;
}

/** nearest point on a polyline: distance, and metres along it (`cum` from `cumulative`) */
export function polylineNearest(x: number, z: number, pts: XZ[], cum: number[]) {
  let best = { d: Infinity, s: 0, i: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const r = segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (r.d < best.d) best = { d: r.d, s: cum[i] + r.u * (cum[i + 1] - cum[i]), i };
  }
  return best;
}

export function cumulative(pts: XZ[]) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return cum;
}

function densify(ctrl: XZ[], step: number) {
  const out: XZ[] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [a, b] = [ctrl[i], ctrl[i + 1]], n = Math.max(1, Math.ceil(dist(a[0], a[1], b[0], b[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

/** Centripetal Catmull-Rom through the control points, sampled about every `step` metres (as the greybox does). */
export function smoothLine(ctrl: XZ[], step = 6, before?: XZ, after?: XZ): XZ[] {
  if (ctrl.length < 3 && !before && !after) return densify(ctrl, step);
  const P = [before ?? ctrl[0], ...ctrl, after ?? ctrl[ctrl.length - 1]], out: XZ[] = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t01 = Math.max(1e-3, Math.sqrt(dist(...p0, ...p1))), t12 = Math.sqrt(dist(...p1, ...p2)), t23 = Math.max(1e-3, Math.sqrt(dist(...p2, ...p3)));
    const n = Math.max(2, Math.ceil(dist(...p1, ...p2) / step));
    for (let k = 0; k < n; k++) {
      const u = k / n;
      const m = [0, 1].map((c) => {
        const m1 = p2[c] - p1[c] + t12 * ((p1[c] - p0[c]) / t01 - (p2[c] - p0[c]) / (t01 + t12));
        const m2 = p2[c] - p1[c] + t12 * ((p3[c] - p2[c]) / t23 - (p3[c] - p1[c]) / (t12 + t23));
        const a = 2 * (p1[c] - p2[c]) + m1 + m2, b = -3 * (p1[c] - p2[c]) - 2 * m1 - m2;
        return a * u ** 3 + b * u ** 2 + m1 * u + p1[c];
      });
      out.push([m[0], m[1]]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

/** A spatial hash of polyline segments, for "what is near (x, z)" queries. */
export class SegmentGrid<T> {
  private cells = new Map<number, [T, number][]>();
  readonly cell: number;
  constructor(cell = 64) {
    this.cell = cell;
  }
  private key = (i: number, j: number) => i * 100003 + j;
  add(item: T, pts: XZ[], pad = 0) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      for (let gi = Math.floor((Math.min(x0, x1) - pad) / this.cell); gi <= Math.floor((Math.max(x0, x1) + pad) / this.cell); gi++)
        for (let gj = Math.floor((Math.min(z0, z1) - pad) / this.cell); gj <= Math.floor((Math.max(z0, z1) + pad) / this.cell); gj++) {
          const k = this.key(gi, gj);
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push([item, i]);
        }
    }
  }
  /**
   * Segments that may lie within `r` metres of (x, z): [item, segment index]. Segments were added padded by `pad`, so
   * for r <= pad the cell holding (x, z) has them all.
   */
  *near(x: number, z: number, r: number): Generator<[T, number]> {
    for (let gi = Math.floor((x - r) / this.cell); gi <= Math.floor((x + r) / this.cell); gi++)
      for (let gj = Math.floor((z - r) / this.cell); gj <= Math.floor((z + r) / this.cell); gj++) {
        const l = this.cells.get(this.key(gi, gj));
        if (l) yield* l;
      }
  }
  /** segments added padded by at least the query distance: only the cell holding (x, z) */
  at(x: number, z: number): [T, number][] {
    return this.cells.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) ?? [];
  }
}
