// Buildings, from one wall that knows how to hold windows, doors, shop fronts and roller shutters: harbour shops with
// flats over them, cottages, sheds and halls. Every one is a function of its parameters and its seed, so a street of
// `shop`s is a street of different shops. Near models have real reveals, frames, sills, gutters, roof clutter and
// service boxes; mid ones keep the openings; far ones keep the silhouette, the colours and the window rhythm.
import { flag, num, solidAt, solidBox, str, type Kit, type Kitting, type Lod, type Params, type Solid } from './kit';
import { COAST, type MatId } from './palette';
import { Random, seedOf, type V3 } from './shape';
import type { SignSpec } from './signs';

export interface Opening {
  kind: 'window' | 'shop' | 'door' | 'roller' | 'void';
  /** centre along the face, bottom, width, height */
  x: number; y: number; w: number; h: number;
  lit?: boolean;
  shutters?: string;
  box?: boolean;
}
export interface WallLook { mat: MatId; tint: string; trim: string; door: string; glassBars?: [number, number] }

const REVEAL = 0.2;

/** a wall L long and H high standing in the plane z = 0, facing +z, its foot carried down `drop` below y = 0 */
export function wall(m: Kitting, L: number, H: number, drop: number, look: WallLook, holes: Opening[], lod: Lod, rnd: Random) {
  const o = { tint: look.tint, cell: lod === 0 ? 1.6 : lod === 1 ? 3.5 : 0 };
  if (lod === 0 && holes.length) {
    const inside = (x: number, y: number) => holes.some((h) => Math.abs(x - h.x) < h.w / 2 && y > h.y && y < h.y + h.h);
    const xs = [...new Set([-L / 2, L / 2, ...holes.flatMap((h) => [h.x - h.w / 2, h.x + h.w / 2])])].sort((a, b) => a - b);
    const ys = [...new Set([-drop, H, ...holes.flatMap((h) => [h.y, h.y + h.h])])].sort((a, b) => a - b);
    for (let j = 0; j < ys.length - 1; j++) {
      const [y0, y1] = [ys[j], ys[j + 1]];
      if (y1 - y0 < 1e-4) continue;
      // runs of solid wall between the holes of this course
      let from: number | null = null;
      for (let i = 0; i < xs.length; i++) {
        const solid = i < xs.length - 1 && !inside((xs[i] + xs[i + 1]) / 2, (y0 + y1) / 2);
        if (solid && from === null) from = xs[i];
        if (!solid && from !== null) {
          m.quad(look.mat, [from, y0, 0], [xs[i], y0, 0], [xs[i], y1, 0], [from, y1, 0], { ...o, uv: [from, y0] });
          from = null;
        }
      }
    }
  } else m.quad(look.mat, [-L / 2, -drop, 0], [L / 2, -drop, 0], [L / 2, H, 0], [-L / 2, H, 0], o);

  for (const h of holes) {
    const [x0, x1, y0, y1] = [h.x - h.w / 2, h.x + h.w / 2, h.y, h.y + h.h];
    const pane: MatId = h.kind === 'roller' ? 'shutter' : h.kind === 'door' ? 'paint' : h.lit ? 'room' : 'glass';
    const paneTint = h.kind === 'roller' || h.kind === 'door' ? look.door : '#ffffff';
    if (lod > 0) {
      if (h.kind !== 'void') m.quad(pane, [x0, y0, 0.02], [x1, y0, 0.02], [x1, y1, 0.02], [x0, y1, 0.02], { tint: paneTint, uvs: h.kind === 'roller' ? undefined : [[0, 0], [1, 0], [1, 1], [0, 1]] });
      if (lod === 1 && h.kind === 'window') m.box('paint', h.w + 0.16, 0.08, 0.1, h.x, y0 - 0.08, 0.05, { tint: look.trim });
      continue;
    }
    const z = -REVEAL, side = { tint: look.tint, shade: 0.72 };
    // the reveal: the wall's own thickness round the hole
    m.quad(look.mat, [x0, y0, 0], [x0, y0, z], [x0, y1, z], [x0, y1, 0], side);
    m.quad(look.mat, [x1, y0, z], [x1, y0, 0], [x1, y1, 0], [x1, y1, z], side);
    m.quad(look.mat, [x0, y1, z], [x1, y1, z], [x1, y1, 0], [x0, y1, 0], { ...side, shade: 0.5 });
    m.quad(look.mat, [x0, y0, 0], [x1, y0, 0], [x1, y0, z], [x0, y0, z], side);
    if (h.kind === 'void') continue;
    const face = (mat: MatId, a: number, b: number, c: number, d: number, zz: number, tint = '#ffffff', unitUv = true) =>
      m.quad(mat, [a, c, zz], [b, c, zz], [b, d, zz], [a, d, zz], { tint, uvs: unitUv ? [[0, 0], [1, 0], [1, 1], [0, 1]] : undefined });
    const T = look.trim, frame = (x: number, y: number, w: number, hh: number, zz = z + 0.03, t = 0.06) => m.box('paint', w, hh, t, x, y, zz, { tint: T });
    if (h.kind === 'window') {
      face(pane, x0, x1, y0, y1, z + 0.01);
      const f = 0.07;
      frame(h.x, y0, h.w, f); frame(h.x, y1 - f, h.w, f);
      frame(x0 + f / 2, y0, f, h.h); frame(x1 - f / 2, y0, f, h.h);
      const [bx, by] = look.glassBars ?? (h.h > h.w * 1.2 ? [1, 2] : [2, 1]);
      for (let k = 1; k < bx; k++) frame(x0 + (k * h.w) / bx, y0, 0.045, h.h);
      for (let k = 1; k < by; k++) frame(h.x, y0 + (k * h.h) / by - 0.025, h.w, 0.05, z + 0.05);
      m.box('concrete', h.w + 0.22, 0.09, 0.2, h.x, y0 - 0.09, 0.05, { tint: '#d8d2c6', skip: 'Z' }); // sill
      m.box('paint', h.w + 0.22, 0.12, 0.07, h.x, y1, 0.035, { tint: T, skip: 'Z' }); // head
      if (h.shutters) for (const s of [-1, 1]) {
        // a louvred shutter; now and then one hangs crooked
        const tilt = rnd.chance(0.06) ? s * 0.05 : 0;
        m.at([h.x + s * (h.w * 0.75 + 0.05), y0, 0.04], { rz: tilt }, () => {
          m.box('paint', h.w * 0.48, h.h, 0.04, 0, 0, 0, { tint: h.shutters, skip: 'YZ' });
          for (let k = 0; k < 6; k++) m.box('paint', h.w * 0.38, 0.05, 0.03, 0, 0.12 + (k * (h.h - 0.2)) / 6, 0.03, { tint: h.shutters, shade: 0.8, rx: 0.4 });
        });
      }
      if (h.box) {
        m.box('timber', h.w + 0.1, 0.22, 0.24, h.x, y0 - 0.34, 0.14, { tint: '#b09a80', skip: 'Z' });
        for (let k = 0; k < 5; k++) m.quad('leaves', [h.x - h.w / 2 + (k * h.w) / 5, y0 - 0.16, 0.18], [h.x - h.w / 2 + ((k + 1.2) * h.w) / 5, y0 - 0.16, 0.12 + 0.1 * rnd.next()], [h.x - h.w / 2 + ((k + 1.2) * h.w) / 5, y0 + 0.2, 0.2], [h.x - h.w / 2 + (k * h.w) / 5, y0 + 0.2 + 0.1 * rnd.next(), 0.1], { tint: rnd.pick(['#d8574e', '#e7b64a', '#7fa24c']), uvs: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]] });
      }
    } else if (h.kind === 'door') {
      const top = Math.min(h.h, 2.15);
      face('paint', x0, x1, y0, y0 + top, z + 0.02, look.door);
      if (h.h > top + 0.15) face('glass', x0, x1, y0 + top + 0.06, y1, z + 0.02);
      frame(x0 + 0.04, y0, 0.08, h.h, z + 0.05, 0.1); frame(x1 - 0.04, y0, 0.08, h.h, z + 0.05, 0.1); frame(h.x, y1 - 0.08, h.w, 0.08, z + 0.05, 0.1);
      for (const py of [0.25, 1.15]) m.box('paint', h.w * 0.6, py > 1 ? 0.75 : 0.7, 0.03, h.x, y0 + py, z + 0.04, { tint: look.door, shade: 0.82 });
      m.box('steel', 0.05, 0.14, 0.07, x1 - 0.17, y0 + 1.0, z + 0.07, { tint: '#c9b27a' });
      m.box('concrete', h.w + 0.5, 0.16, 0.6, h.x, y0 - 0.16, 0.3, { tint: '#c9c3b6' });
    } else if (h.kind === 'roller') {
      face('shutter', x0, x1, y0, y1, z + 0.03, look.door, false);
      m.box('steel', h.w + 0.2, 0.32, 0.3, h.x, y1 - 0.1, 0.02, { tint: '#7d8385', skip: 'Z' });
      for (const s of [-1, 1]) m.box('rust', 0.12, h.h, 0.12, h.x + s * (h.w / 2 + 0.02), y0, 0.03, { tint: '#a8a296' });
      m.box('paint', h.w, 0.1, 0.06, h.x, y0, z + 0.06, { tint: '#33383b' });
    } else {
      // a shop front: a panelled stall riser, tall panes between mullions, a recessed door
      const riser = 0.5, bays = Math.max(2, Math.round(h.w / 1.5)), bw = h.w / bays, doorBay = rnd.int(0, bays - 1);
      for (let k = 0; k < bays; k++) {
        const c = x0 + bw * (k + 0.5), [a, b] = [c - bw / 2, c + bw / 2];
        if (k === doorBay) {
          face('glass', a, b, y0, y1, z - 0.35);
          m.box('paint', bw * 0.86, 0.3, 0.05, c, y0, z - 0.31, { tint: look.door });
          for (const s of [-1, 1]) m.box('paint', 0.09, y1 - y0, 0.06, c + s * bw * 0.4, y0, z - 0.31, { tint: look.door });
          m.box('paint', bw * 0.86, 0.09, 0.06, c, y0 + 2.1, z - 0.31, { tint: look.door });
          m.box('steel', 0.04, 0.5, 0.06, c + bw * 0.28, y0 + 0.85, z - 0.27, { tint: '#c9b27a' });
          for (const s of [-1, 1]) m.quad('paint', ...((s < 0 ? [[a, y0, z], [a, y0, z - 0.35], [a, y1, z - 0.35], [a, y1, z]] : [[b, y0, z - 0.35], [b, y0, z], [b, y1, z], [b, y1, z - 0.35]]) as [V3, V3, V3, V3]), { tint: T, shade: 0.7 });
          m.quad('paving', [a, y0 + 0.01, z], [b, y0 + 0.01, z], [b, y0 + 0.01, z - 0.35], [a, y0 + 0.01, z - 0.35], {});
        } else {
          face(rnd.chance(0.45) ? 'room' : 'glass', a, b, y0 + riser, y1, z + 0.01);
          m.quad('paint', [a, y0, z + 0.06], [b, y0, z + 0.06], [b, y0 + riser, z + 0.06], [a, y0 + riser, z + 0.06], { tint: look.door });
          m.box('paint', bw - 0.3, riser - 0.22, 0.03, c, y0 + 0.1, z + 0.08, { tint: look.door, shade: 0.8 });
          m.box('paint', bw, 0.07, 0.14, c, y0 + riser, z + 0.08, { tint: T });
        }
        if (k) frame(a, y0, 0.09, h.h, z + 0.06, 0.12);
      }
      frame(h.x, y0 + 2.35, h.w, 0.07, z + 0.05); // transom
      frame(h.x, y1 - 0.1, h.w, 0.1, z + 0.06, 0.12);
    }
  }
}

export interface Block {
  w: number; d: number;
  /** wall height to the eaves */
  h: number;
  look: WallLook;
  front: Opening[]; back?: Opening[]; left?: Opening[]; right?: Opening[];
  roof: { kind: 'flat' | 'gable' | 'gable-z' | 'shed'; mat: MatId; tint: string; pitch?: number; over?: number };
  /** how far the walls go on below the base */
  foundation: number;
  corners?: boolean;
}

/** four walls, their corners and a roof; the front is +z. The base plate sits a little proud as a plinth */
export function block(m: Kitting, b: Block, lod: Lod, chance: Random) {
  const rnd = new Random(chance.int(0, 1e6)); // (its own: it draws more up close, and what the caller picks next must not change with distance)
  const { w, d, h } = b, side = (len: number, holes: Opening[], ry: number, x: number, z: number) => m.at([x, 0, z], { ry }, () => wall(m, len, h, b.foundation, b.look, holes, lod, rnd));
  side(w, b.front, 0, 0, d / 2);
  side(w, b.back ?? [], Math.PI, 0, -d / 2);
  side(d, b.right ?? [], Math.PI / 2, w / 2, 0);
  side(d, b.left ?? [], -Math.PI / 2, -w / 2, 0);
  if (lod === 0) {
    // a dark core, so nothing shows through a hole or a hairline between wall panels
    m.box('matte', w - 1.2, h - 0.1, d - 1.2, 0, 0, 0, { tint: '#2a2622', skip: 'Yy' });
    m.box('concrete', w + 0.12, 0.28 + b.foundation, d + 0.12, 0, -b.foundation, 0, { tint: '#b9b2a5', cell: 2.2 });
    if (b.corners !== false) for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) m.box('paint', 0.16, h, 0.16, sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05), { tint: b.look.trim });
  }
  roof(m, b, lod, rnd);
}

function roof(m: Kitting, b: Block, lod: Lod, rnd: Random) {
  const { w, d, h, look } = b, r = b.roof;
  if (r.kind === 'flat') {
    const p = 0.8, t = 0.22;
    m.quad(r.mat, [-w / 2, h, d / 2], [w / 2, h, d / 2], [w / 2, h, -d / 2], [-w / 2, h, -d / 2], { tint: r.tint, cell: lod ? 0 : 3 });
    for (const [bw, bd, x, z] of [[w, t, 0, d / 2 - t / 2], [w, t, 0, -d / 2 + t / 2], [t, d - 2 * t, w / 2 - t / 2, 0], [t, d - 2 * t, -w / 2 + t / 2, 0]]) {
      m.box(look.mat, bw, p, bd, x, h, z, { tint: look.tint });
      if (lod < 2) m.box('concrete', bw + 0.1, 0.1, bd + 0.1, x, h + p, z, { tint: '#cfc8bb', skip: '' });
    }
    if (lod === 0) m.box('paint', w + 0.16, 0.22, d + 0.16, 0, h - 0.35, 0, { tint: look.trim, skip: '' }); // string course
    if (lod < 2) clutter(m, w, d, h, lod, rnd);
    return;
  }
  const over = r.over ?? 0.4;
  if (r.kind === 'shed') {
    const rise = d * (r.pitch ?? 0.14);
    m.quad(r.mat, [-w / 2 - over, h - 0.02, d / 2 + over], [w / 2 + over, h - 0.02, d / 2 + over], [w / 2 + over, h + rise, -d / 2 - over], [-w / 2 - over, h + rise, -d / 2 - over], { tint: r.tint, cell: lod ? 0 : 2.4 });
    m.quad(r.mat, [-w / 2 - over, h + rise - 0.08, -d / 2 - over], [w / 2 + over, h + rise - 0.08, -d / 2 - over], [w / 2 + over, h - 0.1, d / 2 + over], [-w / 2 - over, h - 0.1, d / 2 + over], { tint: r.tint, shade: 0.4 });
    for (const s of [-1, 1]) {
      const a: V3 = [s * w / 2, h, d / 2], c: V3 = [s * w / 2, h, -d / 2], e: V3 = [s * w / 2, h + rise, -d / 2];
      if (s > 0) m.tri(look.mat, a, c, e, { tint: look.tint }); else m.tri(look.mat, c, a, e, { tint: look.tint });
    }
    m.quad(look.mat, [w / 2, h, -d / 2], [-w / 2, h, -d / 2], [-w / 2, h + rise, -d / 2], [w / 2, h + rise, -d / 2], { tint: look.tint });
    return;
  }
  // a gable: the ridge along x ('gable'), or along z with the gable end to the street ('gable-z')
  const alongX = r.kind === 'gable';
  m.at([0, h, 0], { ry: alongX ? 0 : Math.PI / 2 }, () => {
    const run = alongX ? w : d, span = alongX ? d : w, half = span / 2, k = r.pitch ?? 0.62, rise = half * k;
    const X = run / 2 + over, Z = half + over, drop = over * k, T = 0.14;
    for (const s of [1, -1]) {
      // the slope: from its eave up to the ridge, with a thick edge and a dark soffit under the overhang
      const e = (x: number, y: number, z: number): V3 => [s * x, y, s * z];
      m.quad(r.mat, e(-X, -drop + T, Z), e(X, -drop + T, Z), e(X, rise + T, 0), e(-X, rise + T, 0), { tint: r.tint, cell: lod ? 0 : 1.8 });
      if (lod === 2) continue;
      m.quad('paint', e(-X, -drop, Z), e(X, -drop, Z), e(X, -drop + T, Z), e(-X, -drop + T, Z), { tint: look.trim }); // fascia
      m.quad('timber', e(X, -drop, Z), e(-X, -drop, Z), e(-X, rise, 0), e(X, rise, 0), { tint: '#8c8073', shade: 0.45 }); // soffit
      for (const q of [1, -1]) { // barge boards on both gable ends
        const a: V3 = [q * X, -drop - 0.08, s * Z], c: V3 = [q * X, rise - 0.08, 0], up = 0.24 + T;
        const A: V3 = [a[0], a[1] + up, a[2]], C: V3 = [c[0], c[1] + up, c[2]];
        if (q * s > 0) m.quad('paint', a, c, C, A, { tint: look.trim }); else m.quad('paint', c, a, A, C, { tint: look.trim });
      }
      if (lod === 0) {
        m.tube('paint', [e(-X, -drop - 0.03, Z + 0.07), e(X, -drop - 0.06, Z + 0.07)], 0.065, 6, { tint: look.trim }); // gutter
        const px = X - over - 0.12;
        m.tube('paint', [e(px, -drop - 0.06, Z + 0.05), e(px, -drop - 0.35, half + 0.08), e(px, -h + 0.25, half + 0.08), e(px, -h + 0.08, half + 0.3)], 0.045, 6, { tint: look.trim }); // downpipe
      }
    }
    for (const q of [1, -1]) {
      const x = (q * run) / 2, a: V3 = [x, 0, half], c: V3 = [x, 0, -half], top: V3 = [x, rise, 0];
      if (q > 0) m.tri(look.mat, a, c, top, { tint: look.tint }); else m.tri(look.mat, c, a, top, { tint: look.tint });
    }
    if (lod < 2) m.box(r.mat, X * 2, 0.12, 0.3, 0, rise + T - 0.03, 0, { tint: r.tint, shade: 0.85 }); // ridge
  });
}

/** what collects on a flat roof: plant, vents, a hatch, a tank, an aerial */
function clutter(m: Kitting, w: number, d: number, h: number, lod: Lod, rnd: Random) {
  const spot = (): [number, number] => [rnd.range(-w / 2 + 1.4, w / 2 - 1.4), rnd.range(-d / 2 + 1.4, d / 2 - 1.4)];
  const n = Math.max(1, Math.round((w * d) / 55));
  for (let i = 0; i < n; i++) {
    const [x, z] = spot(), ry = rnd.pick([0, Math.PI / 2]);
    m.at([x, h, z], { ry }, () => {
      m.box('timber', 1.5, 0.12, 0.9, 0, 0, 0, { tint: '#8b8478' });
      m.box('paint', 1.35, 0.95, 0.8, 0, 0.12, 0, { tint: '#c3c6c2' });
      if (lod === 0) {
        m.cyl('matte', 0.32, 0.03, 0, 1.07, 0, 14, { tint: '#2e3133' });
        for (let k = 0; k < 7; k++) m.box('paint', 1.2, 0.03, 0.03, 0, 0.25 + k * 0.1, 0.41, { tint: '#8d918f' });
        m.tube('steel', [[0.6, 0.3, -0.42], [0.6, 0.06, -0.7], [0.6, 0.06, -1.6]], 0.04, 5, { tint: '#9a9d9b' });
      }
    });
  }
  if (lod) return;
  for (let i = 0; i < 3; i++) {
    const [x, z] = spot(), t = rnd.range(0.5, 1.1);
    m.cyl('steel', 0.09, t, x, h, z, 8, { tint: '#8f928f' });
    m.cyl('steel', 0.16, 0.1, x, h + t, z, 8, { tint: '#8f928f', rTop: 0.05 });
  }
  const [hx, hz] = spot();
  m.box('steel', 1, 0.35, 1, hx, h, hz, { tint: '#8d8a80' });
  if (rnd.chance(0.5)) {
    const [x, z] = spot(), a = rnd.range(1.8, 3.2);
    m.cyl('steel', 0.025, a, x, h, z, 5, { tint: '#6f7270' });
    for (let k = 0; k < 5; k++) m.box('steel', 1.1 - k * 0.15, 0.02, 0.02, x, h + a - 0.1 - k * 0.22, z, { tint: '#6f7270' });
  }
}

/** an evenly spaced row of windows across a face `L` long */
export const windows = (L: number, n: number, y: number, w: number, h: number, extra: Partial<Opening> = {}): Opening[] =>
  Array.from({ length: Math.max(0, n) }, (_, i) => ({ kind: 'window' as const, x: -L / 2 + (L * (i + 0.5)) / n, y, w, h, ...extra }));

/** a wall lantern on a bracket */
function lantern(m: Kitting, x: number, y: number, z: number) {
  m.tube('steel', [[x, y, z], [x, y + 0.25, z + 0.15], [x, y + 0.22, z + 0.42], [x, y + 0.1, z + 0.46]], 0.018, 5, { tint: '#2c3133' });
  m.cyl('paint', 0.15, 0.12, x, y - 0.02, z + 0.46, 10, { tint: '#2c4a50', rTop: 0.04 });
  m.cyl('lamp', 0.06, 0.06, x, y - 0.07, z + 0.46, 6);
}

/** a sloping canvas awning over (x, y), `L` wide */
export function awning(m: Kitting, L: number, x: number, y: number, z: number, tint: string, lod: Lod, out = 1.5) {
  const drop = 0.5, h = L / 2;
  m.quad('canvas', [x - h, y - drop, z + out], [x + h, y - drop, z + out], [x + h, y, z], [x - h, y, z], { tint, uvs: [[0, 0], [L / 1.2, 0], [L / 1.2, 1], [0, 1]], cell: lod ? 0 : 1.2 });
  m.quad('canvas', [x + h, y - drop - 0.02, z + out], [x - h, y - drop - 0.02, z + out], [x - h, y - 0.02, z], [x + h, y - 0.02, z], { tint, shade: 0.5, uvs: [[0, 0], [L / 1.2, 0], [L / 1.2, 1], [0, 1]] });
  m.quad('canvas', [x - h, y - drop - 0.26, z + out], [x + h, y - drop - 0.26, z + out], [x + h, y - drop, z + out], [x - h, y - drop, z + out], { tint, uvs: [[0, 0], [L / 1.2, 0], [L / 1.2, 0.2], [0, 0.2]] });
  if (lod) return;
  for (const s of [-1, 1]) {
    m.beam('steel', [x + s * (h - 0.05), y - 0.9, z], [x + s * (h - 0.05), y - drop, z + out], 0.03, { tint: '#c9c9c4' });
    m.tri('canvas', ...((s > 0 ? [[x + h, y - drop, z], [x + h, y - drop, z + out], [x + h, y, z]].reverse() : [[x - h, y - drop, z], [x - h, y - drop, z + out], [x - h, y, z]]) as [V3, V3, V3]), { tint });
  }
}

const palette = (p: Params, rnd: Random): WallLook => ({
  mat: str(p, 'wall', rnd.pick(['siding', 'siding', 'stucco', 'stucco', 'boards', 'brick'])) as MatId,
  tint: str(p, 'tint', rnd.pick(COAST.walls)), trim: str(p, 'trim', rnd.pick(COAST.trims)), door: str(p, 'door', rnd.pick(COAST.doors)),
});
/** bricks keep their scanned colour, only a little lightened or darkened */
const honest = (l: WallLook, rnd: Random): WallLook => (l.mat === 'brick' ? { ...l, tint: rnd.pick(['#ffffff', '#e8dcd2', '#d9cfc8']) } : l);

const seedP = (p: Params, kit: string) => new Random(seedOf(kit) + num(p, 'seed', 1) * 101);
const FOUNDATION = 1.6;

/** a harbour shop: a glazed front with its sign and awning, one or two floors of flats over it */
export const shop: Kit = {
  id: 'shop',
  on: 'land', foundation: FOUNDATION, clear: 1.6, range: [70, 200, 2600],
  size: (p) => ({ w: num(p, 'w', 11), d: num(p, 'd', 10), h: 4 + 3.1 * (num(p, 'floors', 2) - 1) + 2 }),
  solids: (p) => { const s = shop.size(p); return solidBox(s.w, s.h, s.d, undefined, FOUNDATION); },
  build(m, p, lod) {
    const rnd = seedP(p, 'shop'), w = num(p, 'w', 11), d = num(p, 'd', 10), floors = num(p, 'floors', 2), g = 3.9, fh = 3.1, h = g + fh * (floors - 1);
    m.weather({ foot: 0.8, streak: 0.55, patch: 0.45, toward: '#6d6455' }, num(p, 'seed', 1));
    const look = honest(palette(p, rnd), rnd), cols = Math.max(2, Math.round(w / 2.9)), shutters = rnd.chance(0.55) ? rnd.pick(COAST.doors) : undefined, boxes = rnd.chance(0.45);
    const upper = (L: number, n: number): Opening[] => Array.from({ length: floors - 1 }, (_, f) => windows(L, n, g + fh * f + 0.95, 1.1, 1.55).map((o) => ({ ...o, lit: rnd.chance(0.18), shutters, box: boxes && rnd.chance(0.7) }))).flat();
    block(m, {
      w, d, h, look, foundation: FOUNDATION,
      front: [{ kind: 'shop', x: 0, y: 0.12, w: w - 1.3, h: 2.85 }, ...upper(w, cols)],
      back: [{ kind: 'door', x: -w / 2 + 1.5, y: 0.12, w: 1, h: 2.2 }, { kind: 'window', x: w / 4, y: 1.3, w: 1.2, h: 1.1 }, ...upper(w, Math.max(1, cols - 1)).map((o) => ({ ...o, box: false, shutters: undefined }))],
      left: upper(d, 2).map((o) => ({ ...o, box: false })), right: upper(d, 2).map((o) => ({ ...o, box: false })),
      roof: str(p, 'roof', rnd.pick(['flat', 'flat', 'gable', 'gable-z'])) === 'flat'
        ? { kind: 'flat', mat: 'asphalt', tint: '#b8b3aa' }
        : { kind: rnd.chance(0.5) ? 'gable' : 'gable-z', mat: rnd.pick(['rooftile', 'slate'] as MatId[]), tint: '#ffffff', pitch: rnd.range(0.55, 0.8) },
    }, lod, rnd);
    const z = d / 2, sign: SignSpec = { text: str(p, 'name', 'HARBOR STORES'), sub: typeof p.sub === 'string' ? p.sub : undefined, aspect: Math.round(((w - 1.6) / 0.72) * 4) / 4, bg: look.door, fg: '#f4ead2', border: '#f4ead2', style: 'board', px: 64 };
    if (lod < 2) m.box('paint', w - 1.3, 0.8, 0.12, 0, 3.02, z + 0.06, { tint: look.door, skip: 'Z' });
    m.sign(sign, w - 1.6, 0.72, 0, 3.42, z + 0.13);
    if (flag(p, 'awning', rnd.chance(0.65))) awning(m, w - 1.4, 0, 2.98, z + 0.05, rnd.pick(['#b8443a', '#2e6e72', '#d9a94a', '#3b5f86']), lod);
    if (lod === 0) {
      for (let x = -w / 2 + 1.6; x <= w / 2 - 1.5; x += 2.6) lantern(m, x, 3.88, z);
      // the service side: an air conditioner, a meter box, a cable run
      m.at([w / 2, 0, -d / 4], { ry: Math.PI / 2 }, () => {
        m.box('paint', 0.9, 0.62, 0.35, 0, 2.6, 0.2, { tint: '#d9d8d0', skip: '' });
        m.beam('steel', [-0.35, 2.6, 0.35], [-0.35, 2.25, 0.02], 0.04, { tint: '#8d8f8c' });
        m.beam('steel', [0.35, 2.6, 0.35], [0.35, 2.25, 0.02], 0.04, { tint: '#8d8f8c' });
        m.box('steel', 0.45, 0.65, 0.18, 1.6, 1.0, 0.09, { tint: '#8f9691' });
        m.tube('steel', [[1.6, 1.65, 0.06], [1.6, h - 0.3, 0.06]], 0.025, 5, { tint: '#8f9691' });
        m.tube('matte', [[0.3, 2.9, 0.05], [0.5, 1.4, 0.05], [0.5, 0.3, 0.05]], 0.02, 4, { tint: '#ded9cc' });
      });
      if (floors > 1 && rnd.chance(0.5)) { // a hanging sign on its bracket
        const x = -w / 2 + 0.7;
        m.beam('steel', [x, 4.6, z], [x, 4.6, z + 1.1], 0.045, { tint: '#2c3133' });
        m.at([x, 4.15, z + 0.62], { ry: Math.PI / 2 }, () => { m.box('paint', 0.86, 0.66, 0.05, 0, -0.33, 0, { tint: look.door, skip: '' }); m.sign({ ...sign, sub: undefined, aspect: 1.25 }, 0.78, 0.6, 0, 0, 0.03, true); });
      }
    }
  },
};

/** how far back of its footprint's middle a cottage's house stands: its porch is in front */
const HOUSE_Z = -1.1;
/** a cottage's porch, in the house's frame: how wide and deep, where it starts, and half the gap in its railing */
const porchOf = (w: number, d: number) => ({ pw: w * 0.62, pd: 2, pz: d / 2, gate: 0.85 });

/** a coastal cottage: a gabled house with a porch, a chimney, shutters and a lean-to */
export const cottage: Kit = {
  id: 'cottage',
  on: 'land', foundation: FOUNDATION, clear: 2.5, range: [70, 200, 2600],
  size: (p) => ({ w: num(p, 'w', 9.5), d: num(p, 'd', 8) + 2.2, h: 3 * num(p, 'floors', 1) + 4 }),
  solids: (p) => {
    const w = num(p, 'w', 9.5), d = num(p, 'd', 8), { pw, pd, pz, gate } = porchOf(w, d), rail = pw / 2 - 0.1 - gate, z = pz + HOUSE_Z;
    return [
      solidAt(w, -FOUNDATION, 3 * num(p, 'floors', 1) + 2, d, 0, HOUSE_Z), solidAt(pw, -FOUNDATION, 0.5, pd, 0, z + pd / 2),
      ...[-1, 1].map((s) => solidAt(rail, 0.5, 1.41, 0.12, s * (gate + rail / 2), z + pd - 0.1)),
      ...[0, 1, 2].map((k) => solidAt(1.5, 0, 0.17 * (3 - k), 0.3, 0, z + pd + 0.15 + k * 0.3)),
    ];
  },
  build(m, p, lod) {
    const rnd = seedP(p, 'cottage'), w = num(p, 'w', 9.5), d = num(p, 'd', 8), floors = num(p, 'floors', 1), h = 0.5 + 2.8 * floors;
    m.weather({ foot: 0.7, streak: 0.4, patch: 0.45, toward: '#6f6a58' }, num(p, 'seed', 1));
    const base = palette(p, rnd), look: WallLook = { ...base, mat: str(p, 'wall', rnd.pick(['siding', 'siding', 'boards', 'stucco'])) as MatId }, shutters = rnd.chance(0.7) ? look.door : undefined;
    const row = (L: number, n: number): Opening[] => Array.from({ length: floors }, (_, f) => windows(L, n, 0.5 + 2.8 * f + 0.85, 1.05, 1.35).map((o) => ({ ...o, lit: rnd.chance(0.12), shutters, box: rnd.chance(0.3) }))).flat();
    m.at([0, 0, HOUSE_Z], {}, () => {
      const front = row(w, 3).map((o, i): Opening => (i === 1 ? { kind: 'door', x: 0, y: 0.5, w: 1.1, h: 2.15 } : o));
      const roofMat = rnd.pick(['slate', 'rooftile', 'slate'] as MatId[]);
      block(m, { w, d, h, look, foundation: FOUNDATION, front, back: row(w, 2), left: row(d, 2), right: row(d, 1), roof: { kind: rnd.chance(0.7) ? 'gable' : 'gable-z', mat: roofMat, tint: '#ffffff', pitch: rnd.range(0.7, 0.95), over: 0.45 } }, lod, rnd);
      const cx = rnd.pick([-1, 1]) * w * 0.28, top = h + d * 0.4 + 0.9;
      m.box('brick', 0.85, top - h * 0.6, 0.6, cx, h * 0.6, -d * 0.12, {});
      if (lod < 2) m.box('concrete', 1.0, 0.12, 0.75, cx, top, -d * 0.12, { tint: '#c4bdb0', skip: '' });
      if (lod === 0) for (const s of [-0.18, 0.18]) m.cyl('rooftile', 0.12, 0.4, cx + s, top + 0.12, -d * 0.12, 8);
      // the porch: a deck, posts, a railing with balusters, its own roof
      const { pw, pd, pz, gate } = porchOf(w, d);
      m.box('timber', pw, 0.5 + FOUNDATION, pd, 0, -FOUNDATION, pz + pd / 2, { tint: '#b7a68f', cell: lod ? 0 : 1.5 });
      m.quad(roofMat, [-pw / 2 - 0.2, 2.75, pz + pd + 0.3], [pw / 2 + 0.2, 2.75, pz + pd + 0.3], [pw / 2 + 0.2, 3.25, pz], [-pw / 2 - 0.2, 3.25, pz], {});
      if (lod === 2) return;
      m.quad('timber', [pw / 2 + 0.2, 2.72, pz + pd + 0.3], [-pw / 2 - 0.2, 2.72, pz + pd + 0.3], [-pw / 2 - 0.2, 3.2, pz], [pw / 2 + 0.2, 3.2, pz], { shade: 0.5 });
      m.box('paint', pw + 0.4, 0.16, 0.08, 0, 2.62, pz + pd + 0.26, { tint: look.trim, skip: '' });
      for (const x of [-pw / 2 + 0.1, -0.85, 0.85, pw / 2 - 0.1]) m.box('paint', 0.12, 2.2, 0.12, x, 0.5, pz + pd - 0.1, { tint: look.trim });
      for (const s of [-1, 1]) {
        const a = gate, b = pw / 2 - 0.1;
        for (const y of [0.65, 1.38]) m.beam('paint', [s * a, y, pz + pd - 0.1], [s * b, y, pz + pd - 0.1], 0.06, { tint: look.trim });
        if (lod === 0) for (let x = a + 0.15; x < b; x += 0.16) m.box('paint', 0.035, 0.7, 0.035, s * x, 0.66, pz + pd - 0.1, { tint: look.trim });
      }
      for (let k = 0; k < 3; k++) m.box('timber', 1.5, 0.17 * (3 - k), 0.3, 0, 0, pz + pd + 0.15 + k * 0.3, { tint: '#b7a68f' });
      if (lod === 0) lantern(m, 0.85, 2.35, pz);
    });
  },
};

/** a shed's roller doors: where each is along the front, and their size */
function bays(p: Params) {
  const w = num(p, 'w', 18), h = num(p, 'h', 5.5), n = num(p, 'doors', Math.max(1, Math.round(w / 9)));
  return { xs: Array.from({ length: n }, (_, i) => -w / 2 + (w * (i + 0.5)) / n), dw: Math.min(4.2, w / n - 1.4), dh: Math.min(h - 1, 4), d: num(p, 'd', 12), h };
}
/** the bollards by a shed's doors: this far out from the door's edge and from the wall */
const POST_X = 0.4, POST_Z = 0.6;

/** a working shed: corrugated or boarded walls, roller doors, a low roof, high windows */
export const shed: Kit = {
  id: 'shed',
  on: 'land', foundation: FOUNDATION, clear: 1.5, range: [90, 260, 3000],
  size: (p) => ({ w: num(p, 'w', 18), d: num(p, 'd', 12), h: num(p, 'h', 5.5) + 3 }),
  solids: (p) => {
    const { xs, dw, d, h } = bays(p); // the shed, and the bollards either side of each door
    return [...solidBox(num(p, 'w', 18), h + 1, d, undefined, FOUNDATION), ...xs.flatMap((x) => [-1, 1].map((s) => solidAt(0.18, 0, 0.95, 0.18, x + s * (dw / 2 + POST_X), d / 2 + POST_Z)))];
  },
  build(m, p, lod) {
    const rnd = seedP(p, 'shed'), w = num(p, 'w', 18), { xs, dw, dh, d, h } = bays(p);
    m.weather({ foot: 0.9, streak: 0.8, patch: 0.6, toward: '#7a4a30', footH: 1.6 }, num(p, 'seed', 1));
    const look: WallLook = { mat: str(p, 'wall', rnd.pick(['corrugated', 'corrugated', 'boards', 'block'])) as MatId, tint: str(p, 'tint', rnd.pick(COAST.sheds)), trim: str(p, 'trim', '#d8d3c5'), door: str(p, 'door', rnd.pick(COAST.doors)), glassBars: [3, 2] };
    const doors: Opening[] = xs.map((x) => ({ kind: 'roller' as const, x, y: 0.12, w: dw, h: dh }));
    const high = (L: number) => windows(L, Math.max(1, Math.round(L / 4.5)), h - 1.5, 1.9, 0.85);
    const pitch = str(p, 'roof', 'gable-z');
    block(m, {
      w, d, h, look, foundation: FOUNDATION, front: doors, back: high(w), left: high(d), right: [{ kind: 'door', x: d / 2 - 1.6, y: 0.12, w: 1, h: 2.1 }, ...high(d)],
      roof: { kind: pitch as Block['roof']['kind'], mat: 'corrugated', tint: str(p, 'roofTint', rnd.pick(['#a9aca8', '#8a5a48', '#6d7f86'])), pitch: 0.32, over: 0.3 },
    }, lod, rnd);
    if (typeof p.name === 'string') {
      const sw = Math.min(w * 0.7, 9);
      const y = pitch === 'gable-z' ? h + 0.35 : h - 0.35;
      m.sign({ text: p.name, sub: typeof p.sub === 'string' ? p.sub : undefined, aspect: Math.round((sw / 1.1) * 4) / 4, bg: '#efe8d6', fg: look.door, style: 'board', px: 64 }, sw, 1.1, 0, y, d / 2 + 0.08);
    }
    if (lod) return;
    for (const o of doors) lantern(m, o.x, dh + 0.75, d / 2);
    // bollards by the doors, a vent row on the ridge line
    for (const o of doors) for (const s of [-1, 1]) m.cyl('paint', 0.09, 0.95, o.x + s * (dw / 2 + POST_X), 0, d / 2 + POST_Z, 8, { tint: '#d9b13a' });
  },
};

/** the stalls of a market hall: where each stands and its own seed (the first things the hall's seed draws) */
function stallsOf(p: Params) {
  const rnd = seedP(p, 'markethall'), w = num(p, 'w', 36), d = num(p, 'd', 18), out: { x: number; z: number; seed: number }[] = [];
  for (let x = -w / 2 + 3.5; x < w / 2 - 2; x += 4.6) for (const z of [-d / 5, d / 5]) { const seed = rnd.int(0, 1e6); if (rnd.chance(0.88)) out.push({ x, z, seed }); }
  return out;
}

/** an open market hall: steel columns on concrete feet, trusses, a long double roof, stalls and ice under it */
export const markethall: Kit = {
  id: 'markethall',
  on: 'land', foundation: FOUNDATION, clear: 3, range: [90, 260, 3000],
  size: (p) => ({ w: num(p, 'w', 36), d: num(p, 'd', 18), h: 10 }),
  solids: (p) => {
    const w = num(p, 'w', 36), d = num(p, 'd', 18), n = Math.round(w / 6), out: Solid[] = [solidAt(w, -FOUNDATION, 0.18, d, 0, 0, { surface: 'concrete' })];
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) out.push({ half: [0.2, 2.4, 0.2], at: [-w / 2 + 0.6 + (i * (w - 1.2)) / n, 2.4, s * (d / 2 - 0.6)] }, solidAt(0.6, 0.18, 0.78, 0.6, -w / 2 + 0.6 + (i * (w - 1.2)) / n, s * (d / 2 - 0.6)));
    for (const s of stallsOf(p)) out.push(solidAt(3, 0.18, 1.2, 1.2, s.x, s.z));
    return out;
  },
  build(m, p, lod) {
    const w = num(p, 'w', 36), d = num(p, 'd', 18), H = 4.8, n = Math.round(w / 6), rise = 2.6, green = '#2f5d5a';
    m.weather({ foot: 0.7, streak: 0.5, patch: 0.5, toward: '#6f5a48' }, num(p, 'seed', 1));
    m.box('concrete', w, 0.18 + FOUNDATION, d, 0, -FOUNDATION, 0, { tint: '#c7c1b4', cell: lod ? 0 : 2.5 });
    for (const s of [1, -1]) {
      const e = (x: number, y: number, z: number): V3 => [s * x, y, s * z], X = w / 2 + 0.8, Z = d / 2 + 1.2;
      m.quad('corrugated', e(-X, H - 0.3, Z), e(X, H - 0.3, Z), e(X, H + rise, 1.6), e(-X, H + rise, 1.6), { tint: '#8fa7a5', cell: lod ? 0 : 3 });
      m.quad('corrugated', e(X, H - 0.36, Z), e(-X, H - 0.36, Z), e(-X, H + rise - 0.06, 1.6), e(X, H + rise - 0.06, 1.6), { tint: '#8fa7a5', shade: 0.45 });
      // the lantern roof over the ridge, glazed up its side
      m.quad('glass', e(-X, H + rise, 1.6), e(X, H + rise, 1.6), e(X, H + rise + 0.9, 1.6), e(-X, H + rise + 0.9, 1.6), {});
      m.quad('corrugated', e(-X, H + rise + 0.8, 2.1), e(X, H + rise + 0.8, 2.1), e(X, H + rise + 1.4, 0), e(-X, H + rise + 1.4, 0), { tint: '#8fa7a5' });
    }
    if (lod < 2) for (let i = 0; i <= n; i++) {
      const x = -w / 2 + 0.6 + (i * (w - 1.2)) / n;
      for (const s of [-1, 1]) {
        m.box('concrete', 0.6, 0.6, 0.6, x, 0.18, s * (d / 2 - 0.6), { tint: '#b9b2a5' });
        m.box('steel', 0.22, H - 0.6, 0.22, x, 0.7, s * (d / 2 - 0.6), { tint: green });
        if (lod === 0) m.beam('steel', [x, H - 1.2, s * (d / 2 - 0.6)], [x, H - 0.1, s * (d / 2 - 2)], 0.1, { tint: green });
      }
      m.beam('steel', [x, H - 0.15, -d / 2 - 0.6], [x, H - 0.15, d / 2 + 0.6], 0.16, { tint: green });
      if (lod === 0) {
        for (const s of [-1, 1]) {
          m.beam('steel', [x, H - 0.1, s * (d / 2 + 0.6)], [x, H + rise - 0.2, s * 1.6], 0.12, { tint: green });
          for (const k of [0.3, 0.6]) m.beam('steel', [x, H - 0.1, s * (d / 2) * (1 - k)], [x, H + rise * k, s * (d / 2) * (1 - k * 1.05)], 0.07, { tint: green });
        }
        if (i < n) for (const z of [-d / 4, d / 4]) { m.beam('steel', [x + 3, H - 0.2, z], [x + 3, H - 1.1, z], 0.02, { tint: '#444444' }); m.cyl('paint', 0.28, 0.22, x + 3, H - 1.35, z, 10, { tint: '#e8e4d8', rTop: 0.06 }); m.cyl('lamp', 0.1, 0.08, x + 3, H - 1.42, z, 8); }
      }
    }
    if (lod < 2) for (const { x, z, seed } of stallsOf(p)) m.at([x, 0.18, z], { ry: z < 0 ? Math.PI : 0 }, () => stallTable(m, new Random(seed), lod));
    for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => m.sign({ text: str(p, 'name', 'SALTMARSH FISH MARKET'), aspect: 12, bg: '#f1ead8', fg: '#1f4d5a', border: '#1f4d5a', style: 'board' }, 12, 1, 0, H + 0.35, d / 2 + 1.25));
  },
};

/** a fishmonger's table: crushed ice, the catch, crates under it, scales and a price board */
export function stallTable(m: Kitting, rnd: Random, lod: Lod) {
  m.box('steel', 3, 0.08, 1.2, 0, 0.82, 0, { tint: '#b9bebf', skip: '' });
  for (const [x, z] of [[-1.4, -0.5], [1.4, -0.5], [-1.4, 0.5], [1.4, 0.5]]) m.box('steel', 0.06, 0.82, 0.06, x, 0, z, { tint: '#8f9596' });
  m.box('gloss', 2.8, 0.12, 1.0, 0, 0.9, 0, { tint: '#eaf2f4' });
  if (lod) return;
  for (let k = 0; k < 18; k++) {
    const x = rnd.range(-1.25, 1.25), z = rnd.range(-0.38, 0.38), L = rnd.range(0.2, 0.42), tint = rnd.pick(['#8fa0a8', '#b7564a', '#c9b089', '#6f7f8a']);
    m.at([x, 1.04, z], { ry: rnd.range(1.2, 1.9) }, () => m.tube('gloss', [[0, 0, -L / 2], [0, 0.01, -L * 0.2], [0, 0.01, L * 0.2], [0, 0, L / 2]], (t) => 0.012 + 0.045 * Math.sin(Math.PI * Math.min(1, t * 1.1)), 6, { tint }));
  }
  for (let k = 0; k < 3; k++) crate(m, -1 + k * 0.95, 0.0, 0.1, rnd.range(-0.1, 0.1), rnd.pick(['#2f6f8f', '#c9c4b4', '#b8483c']));
  m.box('paint', 0.28, 0.32, 0.28, 1.15, 1.0, -0.3, { tint: '#d8d5ca' });
  m.box('timber', 0.04, 0.9, 0.04, -1.35, 0.9, -0.45, { tint: '#8d7a63' });
  m.sign({ text: rnd.pick(['HERRING', 'CRAB', 'CLAMS', 'COD', 'MACKEREL', 'SQUID']), sub: 'FRESH TODAY', aspect: 1.6, bg: '#22302f', fg: '#f3efe2', style: 'poster', px: 64 }, 0.7, 0.44, -1.35, 1.9, -0.42, true);
}

/** a slatted plastic fish crate */
export function crate(m: Kitting, x: number, y: number, z: number, ry: number, tint: string) {
  m.at([x, y, z], { ry }, () => {
    for (const s of [-1, 1]) {
      m.box('paint', 0.8, 0.13, 0.03, 0, 0.02, s * 0.26, { tint, skip: '' });
      m.box('paint', 0.8, 0.09, 0.03, 0, 0.2, s * 0.26, { tint, skip: '' });
      m.box('paint', 0.03, 0.29, 0.52, s * 0.39, 0, 0, { tint, skip: '' });
    }
    m.box('paint', 0.76, 0.03, 0.5, 0, 0.02, 0, { tint, shade: 0.7 });
  });
}

/** the filling station's canopy: columns, a deep fascia, pumps on their islands */
export const canopy: Kit = {
  id: 'canopy',
  on: 'land', foundation: 0.9, clear: 3, range: [90, 260, 2600],
  size: (p) => ({ w: num(p, 'w', 15), d: num(p, 'd', 9), h: 5.6 }),
  // the forecourt's slab, and each island: its kerb, its pumps and the column between them
  solids: (p) => { const w = num(p, 'w', 15); return [solidAt(w + 1, -0.9, 0.06, num(p, 'd', 9) + 1, 0, 0, { surface: 'concrete' }), ...[-1, 1].map((s) => solidAt(4, 0, 1.9, 1.1, s * w * 0.25))]; },
  build(m, p, lod) {
    const w = num(p, 'w', 15), d = num(p, 'd', 9), H = 4.5, a = str(p, 'tint', '#1f6f73'), rnd = seedP(p, 'canopy');
    m.weather({ foot: 0.6, streak: 0.6, patch: 0.4, toward: '#6b5647' }, num(p, 'seed', 1));
    m.box('concrete', w + 1, 0.06 + 0.9, d + 1, 0, -0.9, 0, { tint: '#bdb7ab', cell: lod ? 0 : 2 });
    m.box('paint', w, 0.85, d, 0, H, 0, { tint: '#efe9dc', skip: '', cell: lod ? 0 : 2.5 });
    m.box('paint', w + 0.06, 0.24, d + 0.06, 0, H + 0.12, 0, { tint: a, skip: '' });
    for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => m.sign({ text: str(p, 'name', 'MARSH BAIT & FUEL'), aspect: 14, bg: '#efe9dc', fg: a, style: 'board', px: 64 }, 6.3, 0.45, 0, H + 0.6, d / 2 + 0.04));
    for (const s of [-1, 1]) {
      const x = s * w * 0.25;
      m.box('steel', 0.3, H, 0.3, x, 0, 0, { tint: '#dcd7ca' });
      m.box('concrete', 4, 0.2, 1.1, x, 0, 0, { tint: '#d1cabd' });
      for (const q of [-1.1, 1.1]) m.at([x + q, 0.2, 0], {}, () => pump(m, a, lod));
      if (lod === 0) {
        for (const q of [-1.9, 1.9]) for (const z of [-0.4, 0.4]) m.cyl('paint', 0.07, 0.9, x + q, 0.2, z, 8, { tint: '#d9b13a' });
        for (const z of [-d / 4, d / 4]) m.box('lamp', 1.2, 0.04, 0.4, x, H - 0.04, z, { skip: '' });
        m.box('paint', 0.5, 0.75, 0.4, x, 0.2, 0.32, { tint: rnd.pick(['#3a5f4a', '#54606a']) });
      }
    }
  },
};
function pump(m: Kitting, tint: string, lod: Lod) {
  m.box('paint', 0.62, 1.55, 0.44, 0, 0, 0, { tint });
  m.box('paint', 0.66, 0.35, 0.48, 0, 1.55, 0, { tint: '#efe9dc' });
  if (lod) return;
  for (const s of [1, -1]) m.at([0, 0, 0], { ry: s > 0 ? 0 : Math.PI }, () => {
    m.box('gloss', 0.44, 0.3, 0.02, 0, 1.1, 0.225, { tint: '#1a2422', skip: 'Z' });
    m.box('paint', 0.44, 0.16, 0.02, 0, 0.86, 0.225, { tint: '#efe9dc', skip: 'Z' });
    m.box('matte', 0.07, 0.3, 0.1, 0.36, 0.95, 0.1, { tint: '#22272a' });
    m.tube('matte', [[0.36, 1.2, 0.12], [0.52, 1.0, 0.2], [0.5, 0.35, 0.24], [0.36, 0.3, 0.18], [0.33, 0.6, 0.14]], 0.018, 5, { tint: '#1d2022' });
  });
}

export const BUILDINGS: Kit[] = [shop, cottage, shed, markethall, canopy];
