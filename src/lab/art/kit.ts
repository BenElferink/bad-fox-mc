// The building kit of the street corners: every piece is tagged with a Surface (what it is made of), and each art
// style turns surfaces into its own materials (styles.ts). Geometry is in metres; box UVs are in metres too, so a
// texture's `tile` (metres per repeat) is the same on every piece. LOOK.round bevels every box (the Toy style).
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface Surface {
  /** unique per corner: materials are cached by it */
  key: string;
  /** base colour: the whole look in the flat styles, a tint on the texture in Grit (default white) */
  color: string;
  /** Poly Haven texture id (Grit only) and metres per repeat */
  tex?: string;
  tile?: number;
  tint?: string;
  rough?: number;
  metal?: number;
  /** emissive colour and intensity (signs, lit windows, lamps) */
  glow?: string;
  glowI?: number;
  /** a canvas texture every style shows (signs, stripes) */
  map?: THREE.Texture;
  /** Grit and Sunlit: a canvas detail map (plate seams, weld lines, rust streaks) multiplied into the colour; the flat
   * styles leave it out. Its UVs are in metres, like the boxes'. */
  detail?: THREE.Texture;
  glass?: boolean;
  water?: boolean;
  /** no shadow casting (decals, glass, water) */
  flat?: boolean;
  /** the map's alpha cuts the shape out (leaves): alpha-tested, two-sided, not blended */
  cut?: boolean;
  /** a plant (hedge, verge, cactus): Sunlit gives it Toy's greens, as it does leaves and terrain */
  veg?: boolean;
  /** the geometry carries vertex colours (terrain) */
  vcol?: boolean;
  /** a soft, blended bank of mist (map alpha × opacity), unlit, no depth writes */
  mist?: boolean;
  opacity?: number;
  /** vertex-coloured terrain: rock strata (three colours) painted up its steep faces */
  strata?: [string, string, string];
  /** Grit: how much weathering (rising damp, streaks under sills, soot) to add to the texture, 0..1 */
  grime?: number;
}

export const LOOK = { round: 0 };

let seed = 1;
export const reseed = (s: number) => { seed = s; };
/** deterministic random in [0, 1) */
export const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export function metricUV(g: THREE.BoxGeometry, w: number, h: number, d: number) {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry faces in order px, nx, py, ny, pz, nz, 4 vertices each
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0], uv.getY(k) * dims[f][1]);
    }
  return g;
}

function tag(m: THREE.Mesh, s: Surface) {
  m.userData.surface = s;
  m.castShadow = !s.flat;
  m.receiveShadow = true;
  return m;
}

/** A box of w (x) × h (y) × d (z), its base centred at (x, y, z), turned ry about y. */
export function box(s: Surface, w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, round = LOOK.round) {
  const r = Math.min(round, Math.min(w, h, d) / 2 - 0.002);
  const g = r > 0.005 ? new RoundedBoxGeometry(w, h, d, 2, r) : metricUV(new THREE.BoxGeometry(w, h, d), w, h, d);
  const m = tag(new THREE.Mesh(g), s);
  m.position.set(x, y + h / 2, z);
  m.rotation.y = ry;
  return m;
}

/** A horizontal rectangle (ground, markings), centred at (x, y, z), w along x and d along z. */
export function flat(s: Surface, w: number, d: number, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.PlaneGeometry(w, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
  g.rotateX(-Math.PI / 2);
  const m = tag(new THREE.Mesh(g), s);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = false;
  return m;
}

/** An upright rectangle facing +z (signs, glass), its centre at (x, y, z), turned ry. UVs 0..1 (for canvas maps). */
export function panel(s: Surface, w: number, h: number, x = 0, y = 0, z = 0, ry = 0) {
  const m = tag(new THREE.Mesh(new THREE.PlaneGeometry(w, h)), s);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = false;
  return m;
}

/** A cylinder standing on (x, y, z). */
export function cyl(s: Surface, r: number, h: number, x = 0, y = 0, z = 0, seg = 16, rTop = r) {
  const m = tag(new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, seg)), s);
  m.position.set(x, y + h / 2, z);
  return m;
}

/** A triangular prism: a gable end. Base w along x at y, apex at y + h, depth d along z, centred on (x, z). */
export function gable(s: Surface, w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0) {
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  const m = tag(new THREE.Mesh(g), s);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  return m;
}

// ---------------------------------------------------------------- signs and canvas textures

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface SignOpts {
  bg: string; fg: string; font?: string; sub?: string; border?: string; neon?: boolean; weight?: number; align?: 'center' | 'left';
}
/** A painted or neon sign as a surface (canvas map); aspect is w / h in metres. */
export function sign(key: string, text: string, aspect: number, o: SignOpts): Surface {
  const H = 256, W = Math.round(H * aspect);
  const map = canvasTex(W, H, (c) => {
    c.fillStyle = o.bg;
    c.fillRect(0, 0, W, H);
    if (o.border) {
      c.strokeStyle = o.border;
      c.lineWidth = H * 0.05;
      c.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H - H * 0.1);
    }
    const font = o.font ?? '"Arial Black", "Helvetica Neue", Arial, sans-serif';
    const size = o.sub ? H * 0.46 : H * 0.62;
    c.font = `${o.weight ?? 900} ${size}px ${font}`;
    c.textAlign = o.align ?? 'center';
    c.textBaseline = 'middle';
    const x = o.align === 'left' ? H * 0.2 : W / 2;
    const fit = (t: string, max: number) => {
      const m = c.measureText(t).width;
      if (m > max) c.font = `${o.weight ?? 900} ${size * (max / m)}px ${font}`;
    };
    fit(text, W * 0.88);
    if (o.neon) {
      c.shadowColor = o.fg;
      c.shadowBlur = H * 0.12;
    }
    c.fillStyle = o.fg;
    c.fillText(text, x, o.sub ? H * 0.4 : H * 0.53);
    if (o.sub) {
      c.font = `700 ${H * 0.2}px ${font}`;
      fit(o.sub, W * 0.8);
      c.fillText(o.sub, x, H * 0.78);
    }
  });
  return { key, color: '#ffffff', map, rough: 0.6, flat: true, ...(o.neon ? { glow: '#ffffff', glowI: 2.2 } : {}) };
}

/** Awning canvas: stripes of two colours. */
export function stripes(key: string, a: string, b: string, n = 8): Surface {
  const map = canvasTex(256, 64, (c, w, h) => {
    for (let i = 0; i < n; i++) {
      c.fillStyle = i % 2 ? b : a;
      c.fillRect((i * w) / n, 0, w / n + 1, h);
    }
  });
  return { key, color: '#ffffff', map, rough: 0.85 };
}

// ---------------------------------------------------------------- buildings

export type Side = 'px' | 'nx' | 'pz' | 'nz';
const SIDE: Record<Side, { ry: number; n: [number, number] }> = {
  pz: { ry: 0, n: [0, 1] },
  px: { ry: Math.PI / 2, n: [1, 0] },
  nz: { ry: Math.PI, n: [0, -1] },
  nx: { ry: -Math.PI / 2, n: [-1, 0] },
};

export interface Facade {
  side: Side;
  /** windows per floor across the face (0: blank wall) */
  cols: number;
  winW?: number;
  winH?: number;
  /** a grid of glazing bars in each window (industrial) */
  bars?: [number, number];
  /** what the ground floor is: windows like the floors above, a shop front, or a blank wall with a door */
  ground?: 'windows' | 'shop' | 'blank';
  /** shop front: sign surface over it, awning surface, door at 'start' | 'end' | 'mid' */
  signS?: Surface;
  awning?: Surface;
  door?: 'start' | 'end' | 'mid';
  doorS?: Surface;
  /** share of windows lit from inside */
  lit?: number;
  /** louvred shutters beside the upper windows */
  shutters?: Surface;
  /** window boxes under the upper windows, planted with `flowers` */
  boxes?: Surface;
  flowers?: Surface;
}
export interface BuildingSpec {
  x: number; z: number; w: number; d: number;
  floors: number; floorH?: number; groundH?: number; base?: number;
  wall: Surface; trim: Surface; glass: Surface; glassLit?: Surface;
  roof: 'flat' | 'gable-x' | 'gable-z';
  roofS?: Surface;
  facades: Facade[];
  /** cornice band at the top of the wall */
  cornice?: boolean;
  /** gutters and downpipes (default: trim) */
  pipe?: Surface;
  /** rooftop kit on flat roofs: vents, an aircon box, a hatch (default on) */
  clutter?: boolean;
  /** a brick chimney stack on gable roofs */
  chimney?: Surface;
}

const RECESS = 0.22;

/**
 * A building: a core box recessed by RECESS, wrapped by a skin of piers, spandrels and lintels around each window
 * (so windows sit in real reveals that catch shadow and AO), sills, glass, a shop front with sign and awning.
 */
export function building(b: BuildingSpec): THREE.Group {
  const g = new THREE.Group();
  g.position.set(b.x, b.base ?? 0, b.z);
  const fh = b.floorH ?? 3.2, gh = b.groundH ?? fh + 0.4;
  const H = gh + fh * (b.floors - 1);
  // core: the windows' back plane is its face
  g.add(box(b.wall, b.w - RECESS * 2, H, b.d - RECESS * 2));
  const faces = new Map(b.facades.map((f) => [f.side, f]));
  for (const side of ['pz', 'px', 'nz', 'nx'] as Side[]) {
    const len = side === 'pz' || side === 'nz' ? b.w : b.d;
    const off = side === 'pz' || side === 'nz' ? b.d / 2 : b.w / 2;
    const face = new THREE.Group();
    face.rotation.y = SIDE[side].ry;
    face.position.set(SIDE[side].n[0] * (off - RECESS / 2), 0, SIDE[side].n[1] * (off - RECESS / 2));
    g.add(face);
    facade(face, faces.get(side), len, H, fh, gh, b);
  }
  // corners: piers that close the skin
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
    g.add(box(b.wall, RECESS, H, RECESS, sx * (b.w / 2 - RECESS / 2), 0, sz * (b.d / 2 - RECESS / 2)));
  if (b.cornice !== false) g.add(box(b.trim, b.w + 0.24, 0.3, b.d + 0.24, 0, H - 0.3, 0));
  g.add(box(b.trim, b.w + 0.08, 0.35, b.d + 0.08, 0, 0, 0)); // plinth
  roof(g, b, H);
  drainage(g, b, H);
  return g;
}

/** gutters along the eaves and downpipes at the corners; on flat roofs, scuppers and rooftop kit */
function drainage(g: THREE.Group, b: BuildingSpec, H: number) {
  const p = b.pipe ?? b.trim;
  const top = b.roof === 'flat' ? H + 0.6 : H;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = sx * (b.w / 2 + 0.07), z = sz * (b.d / 2 - 0.35);
    g.add(cyl(p, 0.055, top - 0.2, x, 0.2, z, 8));
    g.add(cyl(p, 0.07, 0.25, x, 0.08, z + sz * 0.05, 8)); // the shoe
  }
  if (b.roof === 'gable-x') for (const s of [1, -1]) g.add(box(p, b.w + 0.7, 0.12, 0.14, 0, H - 0.02, s * (b.d / 2 + 0.38)));
  else if (b.roof === 'gable-z') for (const s of [1, -1]) g.add(box(p, 0.14, 0.12, b.d + 0.7, s * (b.w / 2 + 0.38), H - 0.02, 0));
  if (b.roof === 'flat' && b.clutter !== false) {
    const k = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < k; i++) {
      const vx = (rnd() - 0.5) * (b.w - 3), vz = (rnd() - 0.5) * (b.d - 3);
      if (i === 0) {
        g.add(box(p, 1.4, 0.9, 1.0, vx, H, vz)); // aircon box
        g.add(cyl(b.trim, 0.32, 0.06, vx, H + 0.9, vz, 12));
      } else g.add(cyl(p, 0.18, 0.9, vx, H, vz, 10), cyl(p, 0.26, 0.12, vx, H + 0.9, vz, 10)); // vent
    }
    g.add(box(b.trim, 1.1, 0.4, 1.1, (rnd() - 0.5) * (b.w - 3), H, (rnd() - 0.5) * (b.d - 3))); // hatch
  }
  if (b.chimney && b.roof !== 'flat') {
    const cx = (rnd() - 0.5) * b.w * 0.5, cz = (rnd() - 0.5) * b.d * 0.3;
    const rise = (b.roof === 'gable-x' ? b.d : b.w) * 0.38;
    g.add(box(b.chimney, 0.8, rise + 1.4, 0.6, cx, H, cz), box(b.trim, 0.95, 0.12, 0.75, cx, H + rise + 1.4, cz));
  }
}

function facade(face: THREE.Group, f: Facade | undefined, len: number, H: number, fh: number, gh: number, b: BuildingSpec) {
  const T = RECESS, wall = b.wall;
  if (!f || f.cols === 0) {
    face.add(box(wall, len - T * 2, H, T));
    return;
  }
  const ww = f.winW ?? 1.1, wh = f.winH ?? 1.6;
  const cols = f.cols, bay = (len - T * 2) / cols;
  const lit = f.lit ?? 0.15;
  const row = (y0: number, h: number, sill: number, winH: number) => {
    // spandrel under the windows, lintel over them, piers between
    face.add(box(wall, len - T * 2, sill, T, 0, y0));
    const top = y0 + sill + winH;
    face.add(box(wall, len - T * 2, y0 + h - top, T, 0, top));
    for (let i = 0; i <= cols; i++) {
      const pw = i === 0 || i === cols ? (bay - ww) / 2 : bay - ww;
      const cx = i === 0 ? -len / 2 + T + pw / 2 : i === cols ? len / 2 - T - pw / 2 : -len / 2 + T + i * bay;
      face.add(box(wall, pw, winH, T, cx, y0 + sill));
    }
    for (let i = 0; i < cols; i++) {
      const cx = -len / 2 + T + bay * (i + 0.5);
      const on = rnd() < lit && b.glassLit;
      face.add(panel(on ? b.glassLit! : b.glass, ww, winH, cx, y0 + sill + winH / 2, -T / 2 + 0.02));
      face.add(box(b.trim, ww + 0.16, 0.07, 0.16, cx, y0 + sill - 0.07, T / 2 - 0.02)); // sill
      face.add(box(b.trim, ww, 0.05, 0.05, cx, y0 + sill + winH - 0.05, -T / 2 + 0.05)); // head frame
      const upper = y0 > 0.5;
      if (upper && f.shutters) for (const s of [-1, 1]) face.add(box(f.shutters, ww * 0.5, winH + 0.06, 0.05, cx + s * (ww * 0.75 + 0.06), y0 + sill - 0.03, T / 2 + 0.03));
      if (upper && f.boxes) {
        face.add(box(f.boxes, ww + 0.1, 0.24, 0.26, cx, y0 + sill - 0.3, T / 2 + 0.13));
        if (f.flowers) for (let k = 0; k < 4; k++) face.add(box(f.flowers, ww * 0.22, 0.16 + rnd() * 0.08, 0.2, cx - ww * 0.36 + k * ww * 0.24, y0 + sill - 0.08, T / 2 + 0.13, rnd(), 0.06));
      }
      if (f.bars) {
        const [nx, ny] = f.bars;
        for (let k = 1; k < nx; k++) face.add(box(b.trim, 0.035, winH, 0.04, cx - ww / 2 + (k * ww) / nx, y0 + sill, -T / 2 + 0.05));
        for (let k = 1; k < ny; k++) face.add(box(b.trim, ww, 0.035, 0.04, cx, y0 + sill + (k * winH) / ny, -T / 2 + 0.05));
      }
    }
  };
  // ground floor
  const ground = f.ground ?? 'windows';
  if (ground === 'windows') row(0, gh, 0.9, Math.min(wh, gh - 1.4));
  else if (ground === 'blank') {
    face.add(box(wall, len - T * 2, gh, T));
    if (f.door) door(face, f, len, b);
  } else shop(face, f, len, gh, b);
  for (let k = 1; k < b.floors; k++) row(gh + (k - 1) * fh, fh, 0.95, wh);
}

function door(face: THREE.Group, f: Facade, len: number, b: BuildingSpec) {
  const dx = f.door === 'start' ? -len / 2 + 1.4 : f.door === 'end' ? len / 2 - 1.4 : 0;
  face.add(box(f.doorS ?? b.trim, 1.0, 2.2, 0.08, dx, 0, RECESS / 2 + 0.03));
  face.add(box(b.trim, 1.25, 0.12, 0.14, dx, 2.2, RECESS / 2 + 0.05));
  face.add(box(b.trim, 1.5, 0.16, 0.55, dx, 0, RECESS / 2 + 0.28)); // step
}

function shop(face: THREE.Group, f: Facade, len: number, gh: number, b: BuildingSpec) {
  const T = RECESS, inner = len - T * 2;
  const bulk = 0.55, signH = 0.9, glassTop = gh - signH - 0.15;
  // pilasters at the ends, sign band, bulkhead
  face.add(box(b.trim, 0.45, gh, T + 0.08, -inner / 2 + 0.22, 0, 0.04));
  face.add(box(b.trim, 0.45, gh, T + 0.08, inner / 2 - 0.22, 0, 0.04));
  face.add(box(b.trim, inner, gh - glassTop, T + 0.06, 0, glassTop, 0.03));
  face.add(box(b.trim, inner - 0.9, bulk, T, 0, 0, 0.0));
  const glassW = inner - 0.9;
  const shopGlass = b.glassLit ?? b.glass;
  // mullions every ~1.6 m, a door in one bay
  const bays = Math.max(2, Math.round(glassW / 1.6));
  const bw = glassW / bays;
  const doorBay = f.door === 'start' ? 0 : f.door === 'mid' ? Math.floor(bays / 2) : bays - 1;
  for (let i = 0; i < bays; i++) {
    const cx = -glassW / 2 + bw * (i + 0.5);
    if (i === doorBay) {
      face.add(box(f.doorS ?? b.trim, bw - 0.2, 2.25, 0.06, cx, 0, -T / 2 + 0.05));
      face.add(panel(shopGlass, bw - 0.5, 1.2, cx, 1.45, -T / 2 + 0.09));
      face.add(panel(shopGlass, bw - 0.1, glassTop - 2.35, cx, 2.3 + (glassTop - 2.35) / 2, -T / 2 + 0.02));
    } else face.add(panel(shopGlass, bw, glassTop - bulk, cx, bulk + (glassTop - bulk) / 2, -T / 2 + 0.02));
    if (i > 0) face.add(box(b.trim, 0.08, glassTop - bulk, 0.1, -glassW / 2 + bw * i, bulk, -T / 2 + 0.06));
  }
  face.add(box(b.trim, glassW, 0.08, 0.12, 0, glassTop - 0.08, -T / 2 + 0.06));
  if (f.signS) face.add(panel(f.signS, inner - 1.4, signH * 0.78, 0, glassTop + 0.15 + signH / 2, T / 2 + 0.075));
  if (f.awning) {
    // a sloped canvas awning on two arms
    const aw = new THREE.Group();
    aw.position.set(0, glassTop + 0.1, T / 2);
    const depth = 1.5, drop = 0.55, tilt = Math.atan2(drop, depth), lenA = Math.hypot(depth, drop);
    const sheet = box(f.awning, inner - 0.6, 0.04, lenA, 0, 0, 0, 0, 0);
    sheet.rotation.x = tilt;
    sheet.position.set(0, -drop / 2, depth / 2);
    aw.add(sheet);
    const valance = box(f.awning, inner - 0.6, 0.3, 0.03, 0, -drop - 0.3, depth, 0, 0);
    aw.add(valance);
    face.add(aw);
  }
}

function roof(g: THREE.Group, b: BuildingSpec, H: number) {
  const rs = b.roofS ?? b.trim;
  if (b.roof === 'flat') {
    g.add(box(rs, b.w - 0.3, 0.05, b.d - 0.3, 0, H - 0.05, 0, 0, 0));
    // parapet
    const p = 0.9, t = 0.25;
    g.add(box(b.wall, b.w, p, t, 0, H, b.d / 2 - t / 2));
    g.add(box(b.wall, b.w, p, t, 0, H, -b.d / 2 + t / 2));
    g.add(box(b.wall, t, p, b.d - t * 2, b.w / 2 - t / 2, H, 0));
    g.add(box(b.wall, t, p, b.d - t * 2, -b.w / 2 + t / 2, H, 0));
    g.add(box(b.trim, b.w + 0.1, 0.12, b.d + 0.1, 0, H + p, 0));
    return;
  }
  // gable: ridge along x ('gable-x') or z
  const alongX = b.roof === 'gable-x';
  const span = alongX ? b.d : b.w, run = alongX ? b.w : b.d;
  const rise = span * 0.38, over = 0.35;
  const ang = Math.atan2(rise, span / 2);
  const reach = span / 2 + over, slope = reach / Math.cos(ang);
  for (const s of [1, -1]) {
    // a slab from the ridge to the eave, its centre halfway down
    const slab = alongX ? box(rs, run + over * 2, 0.14, slope, 0, 0, 0, 0, 0) : box(rs, slope, 0.14, run + over * 2, 0, 0, 0, 0, 0);
    const cy = H + rise - (reach / 2) * Math.tan(ang);
    if (alongX) {
      slab.rotation.x = s * ang;
      slab.position.set(0, cy, (s * reach) / 2);
    } else {
      slab.rotation.z = -s * ang;
      slab.position.set((s * reach) / 2, cy, 0);
    }
    g.add(slab);
  }
  // gable ends and ridge
  if (alongX) {
    g.add(gable(b.wall, b.d - 0.02, rise, 0.2, b.w / 2 - 0.12, H, 0, Math.PI / 2));
    g.add(gable(b.wall, b.d - 0.02, rise, 0.2, -b.w / 2 + 0.12, H, 0, Math.PI / 2));
    g.add(box(b.trim, run + over * 2, 0.16, 0.22, 0, H + rise - 0.02, 0));
  } else {
    g.add(gable(b.wall, b.w - 0.02, rise, 0.2, 0, H, b.d / 2 - 0.12));
    g.add(gable(b.wall, b.w - 0.02, rise, 0.2, 0, H, -b.d / 2 + 0.12));
    g.add(box(b.trim, 0.22, 0.16, run + over * 2, 0, H + rise - 0.02, 0));
  }
}

// ---------------------------------------------------------------- streets

export interface StreetSpec {
  road: Surface; roadZ?: Surface; walk: Surface; curb: Surface; paint: Surface; yellow: Surface;
  /** half road width, sidewalk width, how far the streets run */
  rw?: number; sw?: number; len?: number;
  /** quadrants without a raised sidewalk (a dirt shoulder instead): '++', '+-', '-+', '--' (sign of x, z) */
  noWalk?: string[];
  crosswalks?: boolean;
  centre?: 'double-yellow' | 'dashed' | 'none';
  /** a T: the z-road only runs to +z */
  tee?: boolean;
}

/** Two crossing roads (along x and along z) with sidewalks, curbs and paint; the intersection at the origin. */
export function streets(s: StreetSpec): THREE.Group {
  const g = new THREE.Group();
  const rw = s.rw ?? 5, sw = s.sw ?? 3.4, L = s.len ?? 60, ch = 0.15;
  g.add(flat(s.road, L * 2, rw * 2, 0, 0, 0));
  if (!s.tee) g.add(flat(s.roadZ ?? s.road, rw * 2, L - rw, 0, 0.002, -(L + rw) / 2));
  g.add(flat(s.roadZ ?? s.road, rw * 2, L - rw, 0, 0.002, (L + rw) / 2));
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const q = `${sx > 0 ? '+' : '-'}${sz > 0 ? '+' : '-'}`;
    if (s.noWalk?.includes(q)) continue;
    // L-shaped slab: one arm along the x-road, one along the z-road, meeting at the corner
    const armL = L - rw;
    g.add(box(s.walk, armL, ch, sw, sx * (rw + armL / 2), 0, sz * (rw + sw / 2), 0, 0));
    g.add(box(s.walk, sw, ch, armL - sw, sx * (rw + sw / 2), 0, sz * (rw + sw + (armL - sw) / 2), 0, 0));
    // curbs
    g.add(box(s.curb, armL, ch + 0.02, 0.2, sx * (rw + armL / 2), 0, sz * (rw + 0.1), 0, 0));
    g.add(box(s.curb, 0.2, ch + 0.02, armL - 0.2, sx * (rw + 0.1), 0, sz * (rw + 0.2 + (armL - 0.2) / 2), 0, 0));
  }
  // paint: stop lines, crosswalks, centre lines
  const stripe = (w: number, d: number, x: number, z: number, sfc = s.paint) => g.add(flat(sfc, w, d, x, 0.012, z));
  for (const k of [1, -1]) {
    const zArm = !(s.tee && k < 0);
    if (s.crosswalks !== false) {
      for (let i = -rw + 0.5; i < rw - 0.3; i += 0.9) {
        if (zArm) stripe(0.5, 2.6, i + 0.25, k * (rw + 2.0)); // zebra across the z-road
        stripe(2.6, 0.5, k * (rw + 2.0), i + 0.25); // and across the x-road
      }
    }
    // stop lines across the lane that drives into the intersection (right-hand traffic)
    if (zArm) stripe(rw - 0.4, 0.35, (k * (rw - 0.4)) / 2, k * (rw + 3.8));
    stripe(0.35, rw - 0.4, k * (rw + 3.8), (-k * (rw - 0.4)) / 2);
  }
  const centre = s.centre ?? 'double-yellow';
  if (centre !== 'none')
    for (const k of [1, -1]) {
      const from = rw + 4.4, to = L;
      if (centre === 'double-yellow') {
        for (const o of [-0.12, 0.12]) {
          stripe(to - from, 0.12, k * (from + to) / 2, o, s.yellow);
          if (!(s.tee && k < 0)) stripe(0.12, to - from, o, k * (from + to) / 2, s.yellow);
        }
      } else
        for (let p = from; p < to; p += 6) {
          stripe(3, 0.14, k * (p + 1.5), 0);
          if (!(s.tee && k < 0)) stripe(0.14, 3, 0, k * (p + 1.5));
        }
    }
  return g;
}

// ---------------------------------------------------------------- baking

/**
 * Merges every tagged mesh under `root` into one mesh per surface (and shadow flag): hundreds of kit pieces become a
 * few dozen draw calls, added back under `root`. Untagged objects (props, foxes, bikes) are left alone.
 */
export function bake(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { s: Surface; cast: boolean; geos: THREE.BufferGeometry[] }>();
  const drop: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const s = m.userData?.surface as Surface | undefined;
    if (!m.isMesh || !s || m.userData.nobake || (m as THREE.InstancedMesh).isInstancedMesh) return;
    let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
    if (!geo.getAttribute('uv')) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((geo.getAttribute('position').count) * 2), 2));
    geo = geo.applyMatrix4(m.matrixWorld);
    geo.clearGroups();
    const key = `${s.key}|${m.castShadow}`;
    let e = groups.get(key);
    if (!e) groups.set(key, (e = { s, cast: m.castShadow, geos: [] }));
    e.geos.push(geo);
    drop.push(m);
  });
  for (const m of drop) m.removeFromParent();
  const out = new THREE.Group();
  out.name = 'baked';
  for (const { s, cast, geos } of groups.values()) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged);
    mesh.userData.surface = s;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    out.add(mesh);
    for (const gg of geos) gg.dispose();
  }
  root.add(out);
  return out;
}
