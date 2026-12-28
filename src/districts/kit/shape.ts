// Builds a kit's geometry as plain typed arrays, one part per material, with no three.js in it: the chunk worker, the
// tests and the page all run it as is. Positions are metres in the model's own frame (y up, its front toward +z, its base
// at y = 0), UVs are metres, so a texture's repeat is the same size on every piece. Paint and wear are vertex colours
// (linear, multiplied into the material's texture): one wood material serves every painted wall in town, and a whole
// street merges into a handful of draws.
import { hash2, noise } from '../../engine/noise';

export type V3 = [number, number, number];
export type V2 = [number, number];

/** one material's share of a model */
export interface Part {
  mat: string;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  /** linear rgb: paint × wear */
  color: Float32Array;
  index: Uint32Array;
}

interface Buf { p: number[]; n: number[]; u: number[]; c: number[]; i: number[] }
/** row-major 3 × 4 affine matrix */
type M34 = number[];
const IDENTITY: M34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const linear = new Map<string, V3>();
/** a #rrggbb colour in linear light */
export function rgb(hex: string): V3 {
  let c = linear.get(hex);
  if (!c) {
    const ch = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    linear.set(hex, (c = [ch(1), ch(3), ch(5)]));
  }
  return c;
}

/** a small seeded random stream: the same model comes out of the same seed everywhere */
export class Random {
  private s: number;
  constructor(seed: number) {
    // (never 0 or a multiple of the modulus, which would stick)
    this.s = (Math.imul(Math.trunc(seed) + 1, 48271) & 0x7ffffffe) % 2147483646 + 1;
    this.next();
  }
  next() {
    this.s = (this.s * 16807) % 2147483647;
    return (this.s - 1) / 2147483646;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  chance(p: number) { return this.next() < p; }
  pick<T>(list: readonly T[]): T { return list[Math.min(list.length - 1, Math.floor(this.next() * list.length))]; }
}

/** how the weather has treated a model: each number 0..1 */
export interface Wear {
  /** rising damp and splashed dirt over the first metre or so */
  foot?: number;
  /** rain streaks down upright faces */
  streak?: number;
  /** uneven fading in patches */
  patch?: number;
  /** rust or algae colour the worn spots lean toward */
  toward?: string;
  /** height the foot dirt climbs to, metres */
  footH?: number;
}

export interface Face {
  tint?: string;
  /** splits long faces into cells about this many metres a side, so vertex wear has something to land on */
  cell?: number;
  /** offsets the UVs, metres (so neighbouring planks and panels don't repeat the same knot) */
  uv?: V2;
  /** turns the UVs a quarter (grain along v instead of u) */
  turn?: boolean;
  /** UVs given outright for the corners a, b, c, d (signs, cards) */
  uvs?: [V2, V2, V2, V2];
  /** a flat multiplier on the colour, for pieces that sit in shade */
  shade?: number;
}
export interface BoxOpts extends Face {
  ry?: number;
  rx?: number;
  rz?: number;
  /** faces to leave out, any of 'x' (+x) 'X' (-x) 'y' (top) 'Y' (bottom) 'z' (+z) 'Z' (-z); default 'Y' */
  skip?: string;
}

export class Shape {
  private bufs = new Map<string, Buf>();
  private m: M34 = IDENTITY;
  private wear: Wear | null = null;
  private wearSeed = 0;

  /** weathers everything drawn from here on (null: factory fresh) */
  weather(w: Wear | null, seed = 0) {
    this.wear = w;
    this.wearSeed = seed;
    return this;
  }

  /** draws `fn` in a frame moved to (x, y, z), turned ry about y, then rx about x, then rz about z */
  at(p: V3, turn: { ry?: number; rx?: number; rz?: number; s?: number }, fn: () => void) {
    const old = this.m, { ry = 0, rx = 0, rz = 0, s = 1 } = turn;
    const [cy, sy, cx, sx, cz, sz] = [Math.cos(ry), Math.sin(ry), Math.cos(rx), Math.sin(rx), Math.cos(rz), Math.sin(rz)];
    // R = Ry · Rx · Rz
    const r = [
      cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
      cx * sz, cx * cz, -sx,
      -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
    ].map((v) => v * s);
    const t: M34 = [r[0], r[1], r[2], p[0], r[3], r[4], r[5], p[1], r[6], r[7], r[8], p[2]], o = old;
    const out: M34 = [];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++)
        out.push(o[i * 4] * t[j] + o[i * 4 + 1] * t[4 + j] + o[i * 4 + 2] * t[8 + j] + (j === 3 ? o[i * 4 + 3] : 0));
    this.m = out;
    fn();
    this.m = old;
  }

  private buf(mat: string) {
    let b = this.bufs.get(mat);
    if (!b) this.bufs.set(mat, (b = { p: [], n: [], u: [], c: [], i: [] }));
    return b;
  }

  private vertex(b: Buf, p: V3, n: V3, uv: V2, tint: V3, shade: number) {
    const m = this.m;
    const x = m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], y = m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], z = m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11];
    const N = unit([m[0] * n[0] + m[1] * n[1] + m[2] * n[2], m[4] * n[0] + m[5] * n[1] + m[6] * n[2], m[8] * n[0] + m[9] * n[1] + m[10] * n[2]]);
    const c: V3 = [tint[0] * shade, tint[1] * shade, tint[2] * shade], w = this.wear;
    if (w) {
      const s = this.wearSeed * 7.13;
      const upright = 1 - Math.abs(N[1]);
      const foot = (w.foot ?? 0) * Math.max(0, 1 - Math.max(0, y) / (w.footH ?? 1.1)) * (0.65 + 0.35 * noise(x * 0.9 + s, z * 0.9 - s));
      const streak = (w.streak ?? 0) * upright * Math.max(0, noise((x + z) * 1.7 + s, y * 0.12 + s)) * 0.8;
      const patch = (w.patch ?? 0) * (0.5 + 0.5 * noise(x * 0.33 + s, (y + z) * 0.33 - s));
      const k = Math.min(0.75, foot * 0.55 + streak * 0.5 + patch * 0.35), to = w.toward ? rgb(w.toward) : null;
      for (let i = 0; i < 3; i++) c[i] = to ? c[i] * (1 - k) + to[i] * k * 0.8 : c[i] * (1 - k);
    }
    b.p.push(x, y, z);
    b.n.push(...N);
    b.u.push(...uv);
    b.c.push(...c);
    return b.p.length / 3 - 1;
  }

  /** a flat four-sided face, corners anticlockwise from bottom left as seen from its front */
  quad(mat: string, a: V3, b: V3, c: V3, d: V3, o: Face = {}) {
    const B = this.buf(mat), n = unit(cross(sub(b, a), sub(d, a))), tint = rgb(o.tint ?? '#ffffff'), shade = o.shade ?? 1;
    const lu = len(sub(b, a)), lv = len(sub(d, a)), cell = o.cell ?? 0;
    const nu = cell ? Math.max(1, Math.ceil(lu / cell)) : 1, nv = cell ? Math.max(1, Math.ceil(lv / cell)) : 1;
    const [u0, v0] = o.uv ?? [0, 0], base = B.p.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const s = i / nu, t = j / nv, p = lerp3(lerp3(a, b, s), lerp3(d, c, s), t);
        let uv: V2 = o.turn ? [v0 + t * lv, u0 + s * lu] : [u0 + s * lu, v0 + t * lv];
        if (o.uvs) {
          const [A, Bq, C, D] = o.uvs, mix = (k: 0 | 1) => (A[k] * (1 - s) + Bq[k] * s) * (1 - t) + (D[k] * (1 - s) + C[k] * s) * t;
          uv = [mix(0), mix(1)];
        }
        this.vertex(B, p, n, uv, tint, shade);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = base + j * (nu + 1) + i;
        B.i.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1);
      }
  }

  /** a flat triangle, anticlockwise from its front */
  tri(mat: string, a: V3, b: V3, c: V3, o: Face = {}) {
    const B = this.buf(mat), n = unit(cross(sub(b, a), sub(c, a))), tint = rgb(o.tint ?? '#ffffff');
    const U = unit(sub(b, a)), V = cross(n, U), dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const k = [a, b, c].map((p) => this.vertex(B, p, n, [dot(sub(p, a), U), dot(sub(p, a), V)], tint, o.shade ?? 1));
    B.i.push(...k);
  }

  /** a box w (x) × h (y) × d (z) with its base centred on (x, y, z) */
  box(mat: string, w: number, h: number, d: number, x = 0, y = 0, z = 0, o: BoxOpts = {}) {
    const skip = o.skip ?? 'Y';
    const [x0, x1, y1, z0, z1] = [-w / 2, w / 2, h, -d / 2, d / 2];
    const draw = () => {
      if (!skip.includes('z')) this.quad(mat, [x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [x0, y1, z1], o);
      if (!skip.includes('Z')) this.quad(mat, [x1, 0, z0], [x0, 0, z0], [x0, y1, z0], [x1, y1, z0], o);
      if (!skip.includes('x')) this.quad(mat, [x1, 0, z1], [x1, 0, z0], [x1, y1, z0], [x1, y1, z1], o);
      if (!skip.includes('X')) this.quad(mat, [x0, 0, z0], [x0, 0, z1], [x0, y1, z1], [x0, y1, z0], o);
      if (!skip.includes('y')) this.quad(mat, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o);
      if (!skip.includes('Y')) this.quad(mat, [x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], o);
    };
    this.at([x, y, z], { ry: o.ry, rx: o.rx, rz: o.rz }, draw);
  }

  /** a square beam between two points */
  beam(mat: string, a: V3, b: V3, t: number, o: Face & { h?: number } = {}) {
    const d = sub(b, a), L = len(d);
    if (L < 1e-4) return;
    const ry = Math.atan2(d[0], d[2]), rx = -Math.asin(Math.max(-1, Math.min(1, d[1] / L)));
    this.at(a, { ry, rx }, () => this.box(mat, t, o.h ?? t, L, 0, -(o.h ?? t) / 2, L / 2, { ...o, skip: '' }));
  }

  /** a round tube through points; `r` is its radius, or the radius at t (0..1) along it */
  tube(mat: string, pts: V3[], r: number | ((t: number) => number), seg = 8, o: Face & { caps?: boolean } = {}) {
    const B = this.buf(mat), tint = rgb(o.tint ?? '#ffffff'), n = pts.length, base = B.p.length / 3, R = typeof r === 'number' ? () => r : r;
    let side: V3 | null = null, along = 0;
    const ends: { c: V3; t: V3; s: V3; r: number }[] = [];
    for (let i = 0; i < n; i++) {
      const T = unit(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
      // carry the ring's zero direction along the curve so it never twists
      let s: V3 = side ?? cross(Math.abs(T[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], T);
      const k = s[0] * T[0] + s[1] * T[1] + s[2] * T[2];
      s = unit(sub(s, scale(T, k)));
      side = s;
      const q = cross(T, s), rad = R(i / (n - 1 || 1));
      if (i) along += len(sub(pts[i], pts[i - 1]));
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2, N = add(scale(s, Math.cos(a)), scale(q, Math.sin(a)));
        this.vertex(B, add(pts[i], scale(N, rad)), N, o.turn ? [along, (j / seg) * Math.PI * 2 * rad] : [(j / seg) * Math.PI * 2 * rad, along], tint, o.shade ?? 1);
      }
      if (i === 0 || i === n - 1) ends.push({ c: pts[i], t: T, s, r: rad });
      if (i) for (let j = 0; j < seg; j++) {
        const a = base + (i - 1) * (seg + 1) + j, b = a + seg + 1;
        B.i.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
    if (o.caps !== false) ends.forEach((e, i) => {
      if (e.r < 1e-3) return;
      const N = i ? e.t : scale(e.t, -1), q = cross(e.t, e.s), c = this.vertex(B, e.c, N, [0, 0], tint, o.shade ?? 1);
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        this.vertex(B, add(e.c, add(scale(e.s, Math.cos(a) * e.r), scale(q, Math.sin(a) * e.r))), N, [Math.cos(a) * e.r, Math.sin(a) * e.r], tint, o.shade ?? 1);
      }
      for (let j = 0; j < seg; j++) B.i.push(...(i ? [c, c + 1 + j, c + 2 + j] : [c, c + 2 + j, c + 1 + j]));
    });
  }

  /** an upright cylinder (or cone: rTop) standing on (x, y, z) */
  cyl(mat: string, r: number, h: number, x = 0, y = 0, z = 0, seg = 10, o: Face & { rTop?: number; caps?: boolean } = {}) {
    const top = o.rTop ?? r;
    this.tube(mat, [[x, y, z], [x, y + h, z]], (t) => r + (top - r) * t, seg, o);
  }

  /** a convex outline (x, y), anticlockwise seen from +z, pushed out along z from z0 to z1 */
  extrude(mat: string, outline: V2[], z0: number, z1: number, o: Face & { caps?: boolean; sides?: boolean } = {}) {
    if (o.sides !== false) outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      this.quad(mat, [p[0], p[1], z1], [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], { ...o, turn: !o.turn });
    });
    if (o.caps !== false) for (let i = 1; i < outline.length - 1; i++) {
      const [a, b, c] = [outline[0], outline[i], outline[i + 1]];
      this.tri(mat, [a[0], a[1], z1], [b[0], b[1], z1], [c[0], c[1], z1], o);
      this.tri(mat, [a[0], a[1], z0], [c[0], c[1], z0], [b[0], b[1], z0], o);
    }
  }

  /** a smooth surface sampled on an (nu + 1) × (nv + 1) grid; its front is where ∂u × ∂v points */
  patch(mat: string, nu: number, nv: number, f: (u: number, v: number) => V3, o: Face & { uvOf?: (u: number, v: number, p: V3) => V2; tintOf?: (u: number, v: number, p: V3) => V3; normalOf?: (p: V3, n: V3) => V3 } = {}) {
    const P: V3[] = [], N: V3[] = [], at = (i: number, j: number) => j * (nu + 1) + i;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { P.push(f(i / nu, j / nv)); N.push([0, 0, 0]); }
    const idx: number[] = [];
    const face = (a: number, b: number, c: number) => {
      const n = cross(sub(P[b], P[a]), sub(P[c], P[a]));
      if (len(n) < 1e-10) return; // a pinched corner (a hull's stem, a leaf's tip)
      idx.push(a, b, c);
      for (const k of [a, b, c]) N[k] = add(N[k], n);
    };
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        face(at(i, j), at(i + 1, j), at(i + 1, j + 1));
        face(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      }
    const B = this.buf(mat), base = B.p.length / 3, tint = rgb(o.tint ?? '#ffffff');
    let su = 0;
    for (let j = 0; j <= nv; j++) {
      su = 0;
      for (let i = 0; i <= nu; i++) {
        const k = at(i, j), p = P[k];
        if (i) su += len(sub(p, P[k - 1]));
        const n = len(N[k]) > 1e-9 ? unit(N[k]) : ([0, 1, 0] as V3);
        this.vertex(B, p, o.normalOf ? o.normalOf(p, n) : n, o.uvOf ? o.uvOf(i / nu, j / nv, p) : [su, p[1]], o.tintOf ? o.tintOf(i / nu, j / nv, p) : tint, o.shade ?? 1);
      }
    }
    for (const k of idx) B.i.push(base + k);
  }

  /** the model so far, one part per material */
  parts(): Part[] {
    return [...this.bufs].filter(([, b]) => b.i.length).map(([mat, b]) => ({
      mat, position: Float32Array.from(b.p), normal: Float32Array.from(b.n), uv: Float32Array.from(b.u), color: Float32Array.from(b.c), index: Uint32Array.from(b.i),
    }));
  }
}

export const triangles = (parts: Part[]) => parts.reduce((a, p) => a + p.index.length / 3, 0);

/** the box a model fills: [min, max] */
export function bounds(parts: Part[]): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const { position: p } of parts)
    for (let i = 0; i < p.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], p[i]); hi[k] = Math.max(hi[k], p[i]); }
  return [lo, hi];
}

/** a stable number from a string (ids seed their own variation) */
export const seedOf = (s: string) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 17) & 0x7fffffff;
/** a hash of two integers in [0, 1) */
export const hash = (a: number, b: number) => Math.min(0.999999, hash2(a, b));
