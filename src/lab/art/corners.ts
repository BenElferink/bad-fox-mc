// The three street corners, one per district of Redtail County (docs/game/county.md), each dressed so it reads as its
// place at a glance: Saltmarsh Point on the harbour front, Millrace on its mill race under wooded hills in the morning
// mist, Dry Wash on Route 9 among the mesas. Built from the kit (kit.ts), procedural nature (nature.ts) and CC0
// props, with the cast, lights and camera shots of each corner.
import * as THREE from 'three/webgpu';
import { prop } from './assets';
import type { CastSpec } from './cast';
import type { StyleId } from './styles';
import {
  LOOK, box, building, bake, canvasTex, cyl, flat, panel, reseed, rnd, sign, streets, stripes, type Surface,
} from './kit';
import { agave, bush, fbm, firTex, frondTex, leafTex, mist, mistSurface, noise, palm, pines, ramp, ringTex, saguaro, smooth, terrain, trees, type PalmLook } from './nature';

export type DistrictId = 'saltmarsh' | 'millrace' | 'drywash';
export type V3 = [number, number, number];
/** a camera; `ride` is where the looping rider stands (0..1 of its loop) in stills */
export interface Shot { pos: V3; look: V3; fov: number; ride?: number }

export interface District {
  id: string;
  name: string;
  where: string;
  /** the light, after the place in the info panel (a style may name its own) */
  light: string;
  /** Poly Haven sky (assets.json), and the turn (degrees about y) that puts its sun where `sun` says */
  sky: string;
  skyTurn: number;
  /** sun azimuth (degrees from +z toward +x), elevation, colour, intensity */
  sun: { az: number; el: number; color: string; i: number };
  /** hemisphere sky colour, ground colour, intensity */
  hemi: [string, string, number];
  env: number;
  fog: [string, number];
  exposure: number;
  /** painted sky for the flat styles: zenith, horizon, the glow low on the horizon, and the Ink style's ink */
  paint: { top: string; horizon: string; glow: string; ink: string };
  cast: CastSpec;
  shots: { hero: Shot; phone: Shot; wide: Shot };
  /** builds the corner; the style may swap in style-specific dressing (Grit's realistic trees) */
  build: (style: StyleId) => Promise<Corner>;
}

export interface Corner {
  group: THREE.Group;
  /** point lights the corner needs (lamps, neon), position and colour */
  lights: { pos: V3; color: string; i: number; dist: number }[];
  /** the corner's own motion, by seconds */
  update?: (t: number) => void;
}

// ---------------------------------------------------------------- shared pieces

export const interior = (key: string, warm: string, dark: string): Surface => ({
  key, color: warm, glass: true, flat: true, glow: '#ffffff', glowI: 0.9,
  map: canvasTex(128, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, dark);
    g.addColorStop(0.55, warm);
    g.addColorStop(1, dark);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.35)'; // blinds, half drawn
    for (let y = 0; y < h * 0.4; y += 7) c.fillRect(0, y, w, 4);
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(w * 0.15, h * 0.6, w * 0.25, h * 0.4); // furniture silhouettes
    c.fillRect(w * 0.6, h * 0.7, w * 0.3, h * 0.3);
  }),
});

export async function place(g: THREE.Group, id: string, x: number, y: number, z: number, ry = 0, s = 1, pick?: (n: string) => boolean) {
  const p = await prop(id, pick);
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.scale.setScalar(s);
  p.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.userData.kind = 'prop'; });
  g.add(p);
  return p;
}
export const clean = (n: string) => !n.includes('aged') && !n.includes('rust');
export const aged = (n: string) => n.includes('aged') || n.includes('rust');
export const only = (...names: string[]) => (n: string) => names.some((k) => n.includes(k));

/** A glowing lamp head (the props have no emissive bulbs of their own). */
export const bulb = (s: Surface, x: number, y: number, z: number, r = 0.12) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8));
  m.userData.surface = s;
  m.position.set(x, y, z);
  return m;
};

/** a power line: wires sagging between pole tops */
export function wires(s: Surface, a: THREE.Vector3, b: THREE.Vector3, sag: number) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.018, 4));
  m.userData.surface = s;
  m.castShadow = true;
  return m;
}

export function pole(g: THREE.Group, wood: Surface, metal: Surface, x: number, z: number, ry: number, y = 0) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.add(cyl(wood, 0.13, 9, 0, 0, 0, 8, 0.1));
  p.add(box(wood, 2.4, 0.14, 0.14, 0, 8.2, 0));
  for (const ox of [-1.05, 0, 1.05]) p.add(cyl(metal, 0.05, 0.22, ox, 8.34, 0, 6));
  p.add(cyl(metal, 0.32, 0.9, 0.45, 6.6, 0.2, 10)); // transformer can
  g.add(p);
  return [-1.05, 0, 1.05].map((ox) => new THREE.Vector3(ox, 8.56, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, y, z)));
}

export function stopSign(g: THREE.Group, metal: Surface, face: Surface, x: number, z: number, ry: number) {
  const p = new THREE.Group();
  p.position.set(x, 0.15, z);
  p.rotation.y = ry;
  p.add(cyl(metal, 0.035, 2.6, 0, 0, 0, 8));
  const oct = new THREE.Mesh(new THREE.CircleGeometry(0.38, 8));
  oct.rotation.z = Math.PI / 8;
  oct.position.set(0, 2.35, 0.05);
  oct.userData.surface = face;
  p.add(oct);
  g.add(p);
}

export function streetSign(g: THREE.Group, metal: Surface, a: Surface, b: Surface, x: number, z: number) {
  g.add(cyl(metal, 0.04, 3.1, x, 0.15, z, 8));
  g.add(panel(a, 1.1, 0.24, x, 3.05, z, 0), panel(b, 1.1, 0.24, x, 2.8, z, Math.PI / 2));
  g.add(panel(a, 1.1, 0.24, x, 3.05, z - 0.002, Math.PI), panel(b, 1.1, 0.24, x - 0.002, 2.8, z, -Math.PI / 2));
}

/** a railing from (x0, z0) to (x1, z1): posts every `step`, a top rail and a mid rail */
/** painted cinderblock as a greyscale detail map, 1.6 × 1.6 m: running-bond courses of 40 × 20 cm blocks, recessed
 * mortar joints, a little variation from block to block, pits and chips */
function blockTex() {
  const t = canvasTex(512, 512, (c, w, h) => {
    const bw = w / 4, bh = h / 8;
    c.fillStyle = '#7a7a7a';
    c.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) for (let k = -1; k < 5; k++) {
      const x = k * bw + (r % 2 ? bw / 2 : 0), y = r * bh, v = 228 + Math.round((hash(r * 7 + k * 13) - 0.5) * 22);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      c.fillStyle = 'rgba(255,255,255,0.35)'; // the lit top edge of each block
      c.fillRect(x + 3, y + 3, bw - 6, 2);
    }
    for (let i = 0; i < 500; i++) {
      c.fillStyle = `rgba(60,55,50,${0.12 + hash(i * 3.1) * 0.2})`;
      c.beginPath();
      c.arc(hash(i * 1.7) * w, hash(i * 2.3) * h, 0.6 + hash(i * 5.9) * 1.6, 0, 7);
      c.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 1.6, 1 / 1.6);
  return t;
}
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export function railing(g: THREE.Group, s: Surface, x0: number, z0: number, x1: number, z1: number, y = 0.15, h = 1.05, step = 1.6) {
  const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / step));
  for (let i = 0; i <= n; i++) g.add(box(s, 0.07, h, 0.07, x0 + ((x1 - x0) * i) / n, y, z0 + ((z1 - z0) * i) / n, ry, 0));
  for (const k of [1, 0.5]) g.add(box(s, 0.06, 0.06, len, (x0 + x1) / 2, y + h * k - 0.06, (z0 + z1) / 2, ry, 0));
}

/** a cast-iron street lamp: fluted post, arm, lantern with a lit globe */
export function lamp(g: THREE.Group, iron: Surface, light: Surface, x: number, z: number, ry = 0, h = 4.2, y = 0.15) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.add(cyl(iron, 0.16, 0.5, 0, 0, 0, 12, 0.11), cyl(iron, 0.075, h, 0, 0.5, 0, 10, 0.055));
  p.add(cyl(iron, 0.12, 0.12, 0, h + 0.45, 0, 10));
  p.add(cyl(iron, 0.2, 0.08, 0, h + 0.55, 0, 12, 0.05), bulb(light, 0, h + 0.88, 0, 0.24), cyl(iron, 0.05, 0.25, 0, h + 1.1, 0, 8, 0.22));
  g.add(p);
  return [x, y + h + 0.88, z] as V3;
}

/** a traffic signal on a mast arm reaching along local +x, its heads facing +z */
function signal(g: THREE.Group, iron: Surface, head: Surface, lens: [Surface, Surface, Surface], x: number, z: number, ry: number, arm = 5) {
  const p = new THREE.Group();
  p.position.set(x, 0.15, z);
  p.rotation.y = ry;
  p.add(cyl(iron, 0.14, 6.4, 0, 0, 0, 12, 0.1), box(iron, arm, 0.14, 0.14, arm / 2, 6.0, 0, 0, 0));
  for (const ax of [arm * 0.5, arm * 0.92]) {
    p.add(box(head, 0.44, 1.24, 0.3, ax, 4.6, 0, 0, 0.05), box(iron, 0.04, 0.8, 0.04, ax, 5.8, 0, 0, 0));
    lens.forEach((ls, i) => {
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16));
      c.userData.surface = ls;
      c.position.set(ax, 5.62 - i * 0.38, 0.16);
      p.add(c, box(head, 0.3, 0.04, 0.2, ax, 5.76 - i * 0.38, 0.22, 0, 0)); // visor
    });
  }
  g.add(p);
}

/** a decal lying on the ground (oil, a puddle) or on a wall */
export const blob = (key: string, rgba: string, glossy = false): Surface => ({
  key, color: '#ffffff', flat: true, rough: glossy ? 0.05 : 0.9,
  map: canvasTex(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = rgba;
    for (let i = 0; i < 7; i++) {
      c.beginPath();
      c.ellipse(w * (0.3 + rnd() * 0.4), h * (0.3 + rnd() * 0.4), w * (0.12 + rnd() * 0.18), h * (0.08 + rnd() * 0.14), rnd() * 3, 0, Math.PI * 2);
      c.fill();
    }
  }),
});
const ground = (s: Surface, w: number, d: number, x: number, z: number, ry = 0, y = 0.006) => flat(s, w, d, x, y, z, ry);

/** a wall poster, painted with a title and a line */
const poster = (key: string, title: string, sub: string, bg: string, fg: string) => sign(key, title, 0.72, { bg, fg, sub, border: fg });

/** spray-painted tags on a transparent ground */
const graffiti = (key: string, words: string[], colors: string[]): Surface => ({
  key, color: '#ffffff', flat: true, rough: 0.8,
  map: canvasTex(1024, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    words.forEach((t, i) => {
      c.save();
      c.translate(w * (0.18 + i * 0.32), h * (0.55 + (rnd() - 0.5) * 0.2));
      c.rotate((rnd() - 0.5) * 0.25);
      c.font = `italic 900 ${110 + rnd() * 40}px "Arial Black", Arial, sans-serif`;
      c.textAlign = 'center';
      c.lineJoin = 'round';
      c.lineWidth = 14;
      c.strokeStyle = '#111';
      c.strokeText(t, 0, 0);
      c.fillStyle = colors[i % colors.length];
      c.fillText(t, 0, 0);
      c.restore();
    });
  }),
});

/** bunting: little triangular flags on a sagging line from a to b */
function bunting(g: THREE.Group, line: Surface, flags: Surface[], a: THREE.Vector3, b: THREE.Vector3, sag = 0.6) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  const c = new THREE.QuadraticBezierCurve3(a, mid, b);
  g.add(Object.assign(new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.01, 3)), { userData: { surface: line } }));
  const n = Math.round(a.distanceTo(b) / 0.55);
  const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.17, 0, 0), new THREE.Vector3(0.17, 0, 0), new THREE.Vector3(0, -0.36, 0)]);
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  tri.computeVertexNormals();
  const dir = b.clone().sub(a).setY(0).normalize();
  for (let i = 1; i < n; i++) {
    const f = new THREE.Mesh(tri);
    f.position.copy(c.getPoint(i / n));
    f.rotation.y = Math.atan2(dir.x, dir.z) + Math.PI / 2;
    f.userData.surface = flags[i % flags.length];
    g.add(f);
  }
}

/** a small boat: a tapered hull, deck, wheelhouse, and a mast with a boom */
function boat(g: THREE.Group, s: { hull: Surface; stripe: Surface; deck: Surface; cabin: Surface; glass: Surface; mast: Surface }, x: number, z: number, ry: number, len = 8, y = -1.8) {
  const b = new THREE.Group();
  b.position.set(x, y, z);
  b.rotation.y = ry;
  const w = len * 0.32, hh = len * 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, len / 2);
  shape.lineTo(w / 2, len / 2);
  shape.bezierCurveTo(w / 2, len * 0.05, w * 0.42, -len * 0.3, 0, -len / 2);
  shape.bezierCurveTo(-w * 0.42, -len * 0.3, -w / 2, len * 0.05, -w / 2, len / 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: hh, bevelEnabled: false, curveSegments: 10 });
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const yy = pos.getY(i), k = yy / hh, zz = -pos.getZ(i) / (len / 2); // zz: 1 at the bow
    const taper = 0.45 + 0.55 * Math.min(1, k * 1.6);
    pos.setXYZ(i, pos.getX(i) * taper, yy - hh * 0.55 + (k > 0.9 ? Math.max(0, zz) ** 2 * hh * 0.35 : 0), pos.getZ(i));
  }
  geo.computeVertexNormals();
  const hull = new THREE.Mesh(geo);
  hull.userData.surface = s.hull;
  hull.castShadow = true;
  b.add(hull);
  b.add(box(s.stripe, w * 0.97, 0.12, len * 0.62, 0, hh * 0.3, len * 0.06, 0, 0));
  b.add(box(s.deck, w * 0.86, 0.06, len * 0.78, 0, hh * 0.4, len * 0.08, 0, 0));
  const cz = len * 0.12;
  b.add(box(s.cabin, w * 0.6, len * 0.16, len * 0.22, 0, hh * 0.45, cz));
  b.add(panel(s.glass, w * 0.5, len * 0.06, 0, hh * 0.45 + len * 0.12, cz - len * 0.111, Math.PI));
  b.add(box(s.cabin, w * 0.68, 0.06, len * 0.26, 0, hh * 0.45 + len * 0.16, cz, 0, 0));
  b.add(cyl(s.mast, 0.06, len * 0.9, 0, hh * 0.45, -len * 0.1, 6), box(s.mast, 0.06, 0.06, len * 0.45, 0, hh * 0.45 + len * 0.18, len * 0.12, 0, 0));
  g.add(b);
}

// ---------------------------------------------------------------- Saltmarsh Point

/** the bay: a beach under the promenade, two green headlands with rock faces, open sea beyond */
function bayHeight(x: number, z: number) {
  const ax = Math.abs(x), dz = -z;
  if (z > -12.2 && ax < 82) return -0.6; // the town, under the street meshes
  if (ax < 82 && dz < 34) return -1.45 - (dz - 12.2) * 0.045 + fbm(x * 0.08, z * 0.08, 2) * 0.08; // the beach
  const W = 30 + 0.35 * Math.max(0, dz - 12) + 12 * fbm(z * 0.012, x > 0 ? 3 : 7, 3);
  const tip = 230 + 60 * fbm(x * 0.006, 1.3, 3);
  let inland = ax - W;
  if (dz > tip) inland = Math.min(inland, (tip - dz) * 1.4);
  if (z > -12.2) inland = Math.max(inland, ax - 82);
  if (inland < 0) return -5 + Math.max(-6, inland * 0.15);
  const cliff = smooth(0, 10, inland);
  const top = 14 + 34 * smooth(10, 180, inland) + 12 * fbm(x * 0.01, z * 0.01, 4);
  return -2.2 + cliff * (top + 2.2) + fbm(x * 0.05, z * 0.05, 3) * 1.2 * cliff;
}

async function saltmarsh(): Promise<Corner> {
  reseed(11);
  const g = new THREE.Group();
  const S = {
    road: { key: 'sm-road', color: '#55575a', tex: 'asphalt_02', tile: 5, rough: 1 },
    walk: { key: 'sm-walk', color: '#d8cdbd', tex: 'concrete_pavement', tile: 2.2 },
    curb: { key: 'sm-curb', color: '#c2b9ab', tex: 'brushed_concrete', tile: 1.2 },
    paint: { key: 'sm-paint', color: '#f1ede4', rough: 0.7, flat: true },
    yellow: { key: 'sm-yellow', color: '#e6b02e', rough: 0.7, flat: true },
    land: { key: 'sm-land', color: '#ffffff', vcol: true, rough: 1, strata: ['#8f877b', '#a99f8e', '#77706a'] },
    seawall: { key: 'sm-seawall', color: '#a59d90', tex: 'brushed_concrete', tile: 2, tint: '#d9d1c4', grime: 0.6 },
    clap: { key: 'sm-clap', color: '#86aec2', tex: 'weathered_plank_siding', tile: 2.4, tint: '#d5e6ee', grime: 0.3 },
    boards: { key: 'sm-boards', color: '#4f86a9', tex: 'blue_painted_planks', tile: 2.4, grime: 0.25 },
    stucco: { key: 'sm-stucco', color: '#f2cfa8', tex: 'white_stucco', tile: 3, tint: '#f7dcc0', grime: 0.25 },
    stucco2: { key: 'sm-stucco2', color: '#f3ede2', tex: 'white_stucco', tile: 3, tint: '#fbf6ee', grime: 0.2 },
    trim: { key: 'sm-trim', color: '#f4f0e8', rough: 0.55 },
    teal: { key: 'sm-teal', color: '#2e6e72', rough: 0.5 },
    tile: { key: 'sm-tile', color: '#b65a3c', tex: 'clay_roof_tiles', tile: 2.2 },
    planks: { key: 'sm-planks', color: '#8b7763', tex: 'weathered_planks', tile: 2.2 },
    pile: { key: 'sm-pile', color: '#5d4b3b', tex: 'weathered_planks', tile: 1.5, tint: '#8a7a6a' },
    glass: { key: 'sm-glass', color: '#2c3b44', glass: true, flat: true, rough: 0.06 },
    lit: interior('sm-lit', '#ffcf8a', '#6a4a2c'),
    water: { key: 'sm-water', color: '#1d6273', water: true, flat: true, rough: 0.06 },
    metal: { key: 'sm-metal', color: '#3b3f43', metal: 0.7, rough: 0.45 },
    white: { key: 'sm-white', color: '#f2f2ee', rough: 0.5 },
    red: { key: 'sm-red', color: '#b5322b', rough: 0.5 },
    navy: { key: 'sm-navy', color: '#1f3b57', rough: 0.45 },
    yellowHull: { key: 'sm-hull-y', color: '#e9b934', rough: 0.4 },
    hull: { key: 'sm-hull', color: '#ece8df', rough: 0.4 },
    grate: { key: 'sm-grate', color: '#2b2d2f', metal: 0.6, rough: 0.6 },
    shutter: { key: 'sm-shutter', color: '#3f7f8c', rough: 0.6 },
    flowers: { key: 'sm-flowers', color: '#e2584f', rough: 0.8 },
    hedge: { key: 'sm-hedge', color: '#5c8a3c', rough: 0.9, veg: true },
    globe: { key: 'sm-globe', color: '#fff4dc', glow: '#ffe7b8', glowI: 2.5, flat: true },
    stop: { key: 'sm-stop', color: '#ffffff', flat: true, map: sign('sm-stop-map', 'STOP', 1, { bg: '#c8102e', fg: '#ffffff' }).map },
  } satisfies Record<string, Surface>;
  const P: PalmLook = {
    trunk: ringTex('sm-palm-trunk', '#9a8266', '#6e5a45'),
    leaf: frondTex('sm-palm-leaf', '#6f9a3a', '#4c7a2c'),
    dead: frondTex('sm-palm-dead', '#a88a55', '#8a6c3e', true),
    nut: { key: 'sm-nut', color: '#6b5a2e', rough: 0.7 },
  };
  const awning = stripes('sm-awning', '#c23a2f', '#f3ece0', 10);
  const awning2 = stripes('sm-awning2', '#2e6e72', '#f3ece0', 8);
  const bait = sign('sm-sign-bait', 'BAIT & TACKLE', 12.4, { bg: '#f3ead4', fg: '#1f3b4d', border: '#1f3b4d', sub: 'LIVE BAIT · ICE · CHARTERS' });
  const clams = sign('sm-sign-clams', 'CLAM SHACK', 8.2, { bg: '#20484a', fg: '#f4d7a6', sub: 'CHOWDER · FRIED CLAMS · COFFEE' });
  const harbour = sign('sm-sign-harbour', 'HARBOR MASTER', 6, { bg: '#f2f2ee', fg: '#1f3b57', border: '#1f3b57' });
  const gull = sign('sm-gull', 'GULL ST', 4.6, { bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff' });
  const pier = sign('sm-pier', 'PIER RD', 4.6, { bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff' });
  const boats = { hull: S.hull, stripe: S.navy, deck: S.planks, cabin: S.white, glass: S.glass, mast: S.white };

  g.add(streets({ road: S.road, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 70, tee: true, noWalk: ['+-', '--'] }));
  // the promenade along the sea side of Gull St, the seawall and its railing
  g.add(box(S.walk, 164, 0.15, 6.6, 0, 0, -8.3, 0, 0));
  g.add(box(S.curb, 164, 0.17, 0.2, 0, 0, -5.1, 0, 0));
  g.add(box(S.seawall, 164, 2.6, 0.7, 0, -2.45, -11.95, 0, 0));
  g.add(box(S.seawall, 164, 0.3, 0.9, 0, 0, -11.75, 0, 0));
  for (const [a, b] of [[-80, -18.6], [-3.4, 7.6], [12.4, 17.2], [29.8, 80]]) railing(g, S.white, a, -11.4, b, -11.4, 0.3, 1.0);
  for (const x of [-40, -29, 4.6, 16, 33, 46]) {
    g.add(box(S.grate, 1.3, 0.02, 1.3, x, 0.15, -9.6, 0, 0));
    g.add(palm(P, x, -9.6, 7.5 + rnd() * 3, 0.06 + rnd() * 0.14, rnd() * 6.28, 0.15));
  }
  // the land: a beach below the wall, green headlands either side of the bay
  g.add(terrain(S.land, {
    x: 0, z: -180, size: 1500, cells: 300, height: bayHeight,
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.06, z * 0.06) * 0.5 + 0.5;
      if (y < -0.8 && z < -11) return new THREE.Color('#d9c49a').lerp(new THREE.Color('#b8a27a'), smooth(-1.9, -2.3, y) + n * 0.2);
      const grass = ramp([[0, '#6f8f3e'], [0.5, '#8fa652'], [1, '#b2b56e']])(n);
      const rock = new THREE.Color('#8f877b').lerp(new THREE.Color('#6d655b'), n);
      return grass.lerp(rock, smooth(0.35, 0.6, slope));
    },
  }));
  g.add(flat(S.water, 2400, 1600, 0, -1.8, -820));
  // shore rocks where the beach meets the headlands
  await Promise.all([
    place(g, 'coast_rocks_01', -78, -2.4, -32, 0.6, 0.9),
    place(g, 'coast_rocks_01', 80, -2.4, -34, 2.7, 0.9),
  ]);

  // the hero corner, on the sea side: the bait shop on its deck over the beach (left), the clam shack (right)
  g.add(box(S.planks, 14.4, 0.25, 12.4, -11, -0.1, -18.2, 0, 0));
  for (let x = -17.5; x <= -4.5; x += 2.6) for (let z = -13; z >= -24; z -= 2.75) g.add(cyl(S.pile, 0.16, 4.2, x, -4.2, z, 8));
  g.add(building({
    x: -11, z: -18.6, w: 12, d: 10, floors: 2, base: 0.15, wall: S.clap, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'gable-x', roofS: S.tile, pipe: S.white, chimney: S.stucco,
    facades: [
      { side: 'pz', cols: 4, ground: 'shop', signS: bait, awning, door: 'end', doorS: S.teal, lit: 0.3, shutters: S.shutter, boxes: S.white, flowers: S.flowers },
      { side: 'px', cols: 3, shutters: S.shutter, lit: 0.2 }, { side: 'nz', cols: 3 }, { side: 'nx', cols: 2 },
    ],
  }));
  g.add(building({
    x: 23.5, z: -17.4, w: 10, d: 8, floors: 1, groundH: 3.8, base: 0.15, wall: S.boards, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'gable-x', roofS: S.tile, pipe: S.white,
    facades: [{ side: 'pz', cols: 2, ground: 'shop', signS: clams, awning: awning2, door: 'start', doorS: S.trim, lit: 0.5 }, { side: 'nx', cols: 2, lit: 0.3 }],
  }));
  g.add(box(S.planks, 12, 0.25, 9.4, 23.5, -0.1, -17.4, 0, 0));
  for (let x = 18.5; x <= 28.5; x += 2.5) for (let z = -13; z >= -21.5; z -= 2.8) g.add(cyl(S.pile, 0.15, 4.2, x, -4.2, z, 8));
  // the pier: a deck on piles out into the bay, railings, lamps, a T-head with the harbour master's hut
  const px = 10, pz0 = -11.4, pz1 = -92;
  g.add(box(S.planks, 4.4, 0.26, pz0 - pz1, px, -0.11, (pz0 + pz1) / 2, 0, 0));
  g.add(box(S.planks, 18, 0.26, 10, px, -0.11, pz1 - 4, 0, 0));
  for (let z = pz0 - 2; z > pz1 - 8; z -= 4) for (const ox of [-2.1, 2.1]) g.add(cyl(S.pile, 0.17, 5.2, px + ox, -5.1, z, 8));
  railing(g, S.white, px - 2.15, pz0, px - 2.15, pz1, 0.15);
  railing(g, S.white, px + 2.15, pz0, px + 2.15, pz1, 0.15);
  const lit: V3[] = [];
  for (let z = -22; z > pz1; z -= 14) lit.push(lamp(g, S.navy, S.globe, px + 2.0, z, 0, 3.4));
  // the pier gate, and bunting strung from it along the lamps
  const gate = sign('sm-sign-pier', 'SALTMARSH PIER', 6.2, { bg: '#1f3b57', fg: '#f4ead2', border: '#f4ead2', sub: 'EST. 1902 · FISHING · BOATS' });
  for (const ox of [-2.5, 2.5]) g.add(cyl(S.navy, 0.14, 4.6, px + ox, 0.15, -11.9, 10), cyl(S.white, 0.2, 0.25, px + ox, 4.75, -11.9, 10));
  g.add(box(S.navy, 5.3, 1.05, 0.16, px, 3.55, -11.9, 0, 0.03), panel(gate, 5.0, 0.8, px, 4.075, -11.81), panel(gate, 5.0, 0.8, px, 4.075, -11.99, Math.PI));
  const flagS = ['#c23a2f', '#f4ead2', '#2e6e72', '#e9b934'].map((c, i) => ({ key: `sm-flag-${i}`, color: c, rough: 0.8, flat: true }) as Surface);
  const tops = [new THREE.Vector3(px + 2.5, 4.6, -11.9), ...[-22, -36, -50].map((z) => new THREE.Vector3(px + 2.0, 4.4, z))];
  for (let i = 0; i < tops.length - 1; i++) bunting(g, S.navy, flagS, tops[i], tops[i + 1]);
  bunting(g, S.navy, flagS, new THREE.Vector3(px - 2.5, 4.6, -11.9), new THREE.Vector3(px + 2.0, 4.4, -22));
  g.add(building({
    x: px + 4, z: pz1 - 5, w: 7, d: 5, floors: 1, groundH: 3.2, base: 0.15, wall: S.stucco2, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'gable-z', roofS: S.tile, facades: [{ side: 'pz', cols: 1, ground: 'shop', signS: harbour, door: 'start', doorS: S.navy, lit: 0.4 }],
  }));
  // boats moored along the pier and out in the bay
  const moored: [number, number, number, number, Surface][] = [
    [px - 5.2, -30, 0.05, 9, S.hull], [px + 5.4, -40, -0.04, 10, S.navy], [px - 5.4, -52, 0.1, 9, S.yellowHull], [px + 5.6, -64, 0, 11, S.hull],
    [px - 5.6, -76, -0.06, 10, S.red], [-14, -44, 0.9, 10, S.hull], [-30, -66, 0.5, 12, S.navy], [-6, -84, 2.4, 11, S.yellowHull],
    [26, -96, 2.2, 12, S.hull], [-40, -112, -0.5, 13, S.red], [-12, -150, 1.2, 14, S.hull], [44, -150, 0.4, 12, S.navy], [-60, -175, 2.8, 12, S.hull],
  ];
  for (const [x, z, ry, len, hullS] of moored) boat(g, { ...boats, hull: hullS, stripe: hullS === S.hull ? S.navy : S.white }, x, z, ry, len);
  // the lighthouse on the left headland's point
  const lx = -116, lz = -214, ly = bayHeight(lx, lz) - 0.5;
  for (let i = 0; i < 6; i++) g.add(cyl(i % 2 ? S.red : S.white, 2.4 - i * 0.14, 3, lx, ly + i * 3, lz, 20, 2.4 - (i + 1) * 0.14));
  g.add(cyl(S.metal, 1.6, 1.8, lx, ly + 18, lz, 16), bulb(S.globe, lx, ly + 18.9, lz, 0.9), cyl(S.red, 1.9, 1.1, lx, ly + 19.8, lz, 16, 0.25));
  g.add(building({ x: lx + 7, z: lz + 4, w: 7, d: 6, floors: 1, base: ly, wall: S.stucco2, trim: S.trim, glass: S.glass, roof: 'gable-x', roofS: S.tile, facades: [{ side: 'px', cols: 2 }] }));
  // white cottages along the headlands
  for (const [x, z] of [[-100, -160], [-122, -186], [-88, -128], [90, -150], [110, -185], [102, -128], [124, -160], [-70, -96]] as const) {
    const y = bayHeight(x, z);
    g.add(building({
      x, z, w: 7 + rnd() * 3, d: 6 + rnd() * 2, floors: 1 + (rnd() > 0.5 ? 1 : 0), base: y - 0.4, wall: rnd() > 0.3 ? S.stucco2 : S.boards, trim: S.trim,
      glass: S.glass, roof: rnd() > 0.5 ? 'gable-x' : 'gable-z', roofS: S.tile, clutter: false,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 2 })),
    }));
    g.add(bush(S.hedge, x + 5, y, z + 3, 1.6), bush(S.hedge, x - 4, y, z - 3.5, 1.3));
  }
  // town houses inland along Pier Rd and Gull St
  const row: [number, number, number, number, Surface, 'flat' | 'gable-x' | 'gable-z'][] = [
    [-15.2, 14.2, 12, 10, S.boards, 'gable-z'], [-29.5, 14, 11, 10, S.stucco, 'flat'], [14.1, 13.9, 11, 11, S.stucco, 'flat'], [28.6, 14, 11, 10, S.clap, 'gable-x'],
    [-15, 27, 10, 9, S.stucco2, 'gable-x'], [14.6, 27.5, 11, 8, S.boards, 'gable-z'], [-43, 14, 10, 10, S.clap, 'gable-x'], [42, 14, 10, 9, S.stucco2, 'flat'],
  ];
  for (const [x, z, w, d, wall, roof] of row)
    g.add(building({
      x, z, w, d, floors: 1 + (rnd() > 0.4 ? 1 : 0), wall, trim: S.trim, glass: S.glass, glassLit: S.lit, roof, roofS: S.tile, pipe: S.white,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 2 + Math.floor(rnd() * 2), lit: 0.15, shutters: rnd() > 0.5 ? S.shutter : undefined })),
    }));
  streetSign(g, S.metal, gull, pier, 7.6, 7.6);
  stopSign(g, S.metal, S.stop, 7.4, 7.4, Math.PI / 2);
  // promenade dressing: lamps, benches facing the sea, bins, bollards, a lifebuoy at the pier gate
  for (const x of [-30, -20, 4, 32, 44]) lit.push(lamp(g, S.navy, S.globe, x, -10.7, 0, 3.6));
  for (const x of [-44, -2.5, 6.5, 14, 56]) g.add(cyl(S.navy, 0.12, 0.85, x, 0.15, -5.6, 10), cyl(S.white, 0.125, 0.12, x, 0.85, -5.6, 10));
  for (const [x, z] of [[-11.5, -12.6], [-6.4, -12.7], [19.6, -12.4]] as const) g.add(bush(S.hedge, x, 0.15, z, 0.55, 0.8));
  await Promise.all([
    place(g, 'painted_wooden_bench', -34, 0.15, -10.4, Math.PI),
    place(g, 'painted_wooden_bench', 24, 0.15, -10.4, Math.PI),
    place(g, 'painted_wooden_bench', 36, 0.15, -10.4, Math.PI),
    place(g, 'metal_trash_can', -8.2, 0.15, -6.0, 0, 1, (n) => !n.includes('rust') && !n.includes('lid')),
    place(g, 'lifebuoy', px - 2.25, 0.85, -12.2, Math.PI / 2),
    place(g, 'wooden_crate_01', -14.4, 0.15, -12.8, 0.1),
    place(g, 'wooden_crate_01', -14.2, 0.5, -12.85, -0.15),
    place(g, 'plastic_crate_01', -15.4, 0.15, -12.7, 0.3),
    place(g, 'Barrel_01', -16.4, 0.15, -12.9),
    place(g, 'wooden_bucket_01', -13.3, 0.15, -12.5, 0.6, 1.2),
    place(g, 'potted_plant_02', -6.2, 0.15, -13.0, 0.3, 1.3),
    place(g, 'potted_plant_02', 19.0, 0.15, -12.8, 1.2, 1.2),
    place(g, 'fire_hydrant', 7.4, 0.15, 9.2, Math.PI / 2, 1, clean),
    place(g, 'water_manhole_cover', 2.2, 0.0, 3.1, 0, 1, (n) => n === 'water_manhole_cover_frame' || n === 'water_manhole_cover'),
    place(g, 'utility_box_01', 13.5, 0.15, 7.9, Math.PI),
    place(g, 'cheiridopsis_succulent', -9.6, 0.15, -9.6, 0, 1.6),
  ]);
  bake(g);
  return { group: g, lights: lit.map((pos) => ({ pos, color: '#ffe2b0', i: 6, dist: 9 })) };
}

// ---------------------------------------------------------------- Millrace

const riverZ = (x: number) => -0.25 * x - 100 + 18 * Math.sin(x * 0.012);
/** the valley: river meadows, wooded hills rising on every side */
/** `crags`: Grit and Sunlit break the high ground into ridges and rock faces */
function valleyHeight(x: number, z: number, crags = false) {
  const r = Math.hypot(x, z);
  if (r < 70) return -0.8;
  const river = Math.abs(z - riverZ(x)); // the river runs down the valley, west of town
  const floor = smooth(70, 160, r);
  const hills = (40 + 70 * (fbm(x * 0.004, z * 0.004, 4) * 0.5 + 0.5)) * smooth(110, 420, r) + 22 * fbm(x * 0.012, z * 0.012, 4) * smooth(90, 260, r)
    + (30 + 80 * (1 - Math.abs(fbm(x * 0.004 + 3, z * 0.004, 5))) ** 2) * smooth(460, 680, r); // ridged peaks ringing the valley
  const h = -0.8 + floor * (Math.max(0, hills) * smooth(14, 70, river) + 1.2 * fbm(x * 0.03, z * 0.03, 2)) - floor * 2.4 * (1 - smooth(8, 16, river));
  if (!crags) return h;
  // ridged noise at two scales, growing with height: spurs, gullies and crags above the treeline
  const ridge = (1 - Math.abs(fbm(x * 0.014 + 7, z * 0.014 - 3, 4))) ** 2, crag = (1 - Math.abs(fbm(x * 0.045 - 2, z * 0.045 + 5, 3))) ** 3;
  return h + (34 * ridge + 12 * crag) * smooth(60, 150, h);
}

async function millrace(style: StyleId): Promise<Corner> {
  reseed(23);
  const grit = style === 'grit' || style === 'sunlit'; // Sunlit is Grit's world in other light
  const g = new THREE.Group();
  const S = {
    road: { key: 'mr-road', color: '#3e4043', tex: 'asphalt_02', tile: 5, rough: 0.5 },
    cobble: { key: 'mr-cobble', color: '#6d6862', tex: 'cobblestone_pavement', tile: 1.8, rough: 0.55 },
    walk: { key: 'mr-walk', color: '#8c5c4a', tex: 'brick_pavement_02', tile: 1.6, rough: 0.65 },
    curb: { key: 'mr-curb', color: '#8f8d88', tex: 'brushed_concrete', tile: 1.2 },
    paint: { key: 'mr-paint', color: '#e6e3da', rough: 0.6, flat: true },
    yellow: { key: 'mr-yellow', color: '#d9a92b', rough: 0.6, flat: true },
    brick: { key: 'mr-brick', color: '#8f4a36', tex: 'red_brick_03', tile: 2.2, grime: 0.8 },
    brick2: { key: 'mr-brick2', color: '#6b3a2e', tex: 'red_brick_03', tile: 2.2, tint: '#a8968e', grime: 0.8 },
    stone: { key: 'mr-stone', color: '#b5ad9f', tex: 'brushed_concrete', tile: 1.4, tint: '#d8d0c2', grime: 0.5 },
    raceWall: { key: 'mr-race-wall', color: '#7d7a6e', tex: 'mossy_stone_wall', tile: 2.4, grime: 0.4 },
    raceBed: { key: 'mr-race-bed', color: '#5e5a50', tex: 'river_small_rocks', tile: 2 },
    iron: { key: 'mr-iron', color: '#463832', tex: 'rusty_metal_02', tile: 1.5, metal: 0.5, tint: '#7a6a60' },
    black: { key: 'mr-black', color: '#22262a', metal: 0.6, rough: 0.5 },
    green: { key: 'mr-green', color: '#2e4a3c', metal: 0.4, rough: 0.5 },
    slate: { key: 'mr-slate', color: '#4a5056', tex: 'roof_slates_02', tile: 2 },
    shutter: { key: 'mr-shutter', color: '#5c7d71', tex: 'painted_metal_shutter', tile: 1.6, tint: '#9fc0b2' },
    planks: { key: 'mr-planks', color: '#7b6956', tex: 'weathered_planks', tile: 2 },
    wheel: { key: 'mr-wheel', color: '#5a4636', tex: 'weathered_planks', tile: 1.2, tint: '#a08a76' },
    glass: { key: 'mr-glass', color: '#283035', glass: true, flat: true, rough: 0.08 },
    lit: interior('mr-lit', '#ffd59a', '#5a3d26'),
    water: { key: 'mr-water', color: '#2e4a44', water: true, flat: true, rough: 0.05 },
    // Grit and Sunlit band the rock faces with grey strata
    land: { key: 'mr-land', color: '#ffffff', vcol: true, rough: 1, strata: grit ? ['#5c5e5b', '#74746e', '#4a4c4b'] as [string, string, string] : undefined },
    verge: { key: 'mr-verge', color: '#5f7a3e', tex: 'leafy_grass', tile: 3, veg: true },
    pine: { key: 'mr-pine', color: '#2f5236', rough: 0.9 },
    trunk: { key: 'mr-trunk', color: '#4a3a30', rough: 0.95 },
    hedge: { key: 'mr-hedge', color: '#46703a', rough: 0.9, veg: true },
    flowers: { key: 'mr-flowers', color: '#d9a43a', rough: 0.8 },
    lamp: { key: 'mr-lamp', color: '#ffe2b0', glow: '#ffd59a', glowI: 4, flat: true },
    sigHead: { key: 'mr-sig', color: '#2b2f1e', rough: 0.5 },
    sigR: { key: 'mr-sig-r', color: '#ff3b2f', glow: '#ff3b2f', glowI: 3, flat: true },
    sigA: { key: 'mr-sig-a', color: '#3a2a10', rough: 0.3, flat: true },
    sigG: { key: 'mr-sig-g', color: '#10301e', rough: 0.3, flat: true },
    puddle: blob('mr-puddle', 'rgba(20,24,26,0.55)', true),
    foam: blob('mr-foam', 'rgba(238,242,238,0.78)'),
    // the overshot water pouring down the wheel: streaks running along the flow, the sheet's edges thinning out
    fall: {
      key: 'mr-fall', color: '#e4efef', mist: true, flat: true, opacity: 0.8,
      map: canvasTex(256, 64, (c, w, h) => {
        c.clearRect(0, 0, w, h);
        for (let i = 0; i < 90; i++) {
          const y = rnd() * h, edge = Math.min(y, h - y) / (h / 2);
          c.strokeStyle = `rgba(255,255,255,${(0.25 + rnd() * 0.6) * Math.min(1, edge * 2.2)})`;
          c.lineWidth = 1 + rnd() * 3;
          const x0 = rnd() * w * 0.4;
          c.beginPath();
          c.moveTo(x0, y);
          c.lineTo(x0 + w * (0.5 + rnd() * 0.6), y + (rnd() - 0.5) * 3);
          c.stroke();
        }
      }),
    } satisfies Surface,
    spray: mistSurface('mr-spray', '#ffffff', 0.75),
    oil: blob('mr-oil', 'rgba(10,10,10,0.35)'),
    stop: { key: 'mr-stop', color: '#ffffff', flat: true, map: sign('mr-stop-map', 'STOP', 1, { bg: '#c8102e', fg: '#ffffff' }).map },
  } satisfies Record<string, Surface>;
  const ghost: Surface = {
    key: 'mr-ghost', color: '#ffffff', flat: true, rough: 0.9,
    map: canvasTex(2048, 512, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.globalAlpha = 0.62;
      c.fillStyle = '#efe6d0';
      c.font = '900 220px "Arial Black", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('MILLRACE IRONWORKS', w / 2, h * 0.38, w * 0.95);
      c.font = '700 96px "Arial Black", Arial, sans-serif';
      c.fillText('CASTINGS · FORGINGS · EST. 1887', w / 2, h * 0.8, w * 0.8);
    }),
  };
  const diner = sign('mr-diner', 'KILN ST. DINER', 6, { bg: '#1b1b1f', fg: '#ff4a3d', neon: true, border: '#ff4a3d', sub: 'OPEN 5 AM · COFFEE · PIE' });
  const kiln = sign('mr-kiln', 'KILN ST', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const race = sign('mr-race', 'RACE LN', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const fair = poster('mr-poster-fair', 'MILL DAY', 'SAT · RIVER FAIR', '#e9dcc0', '#8a2b22');
  const bikeNight = poster('mr-poster-bike', 'BIKE NIGHT', 'FRI · KILN ST', '#1f2a33', '#ffb347');
  const tags = graffiti('mr-tags', ['FOX', 'RACE', 'MR'], ['#ff7a2f', '#ffd23f', '#6ad1ff']);

  g.add(streets({ road: S.road, roadZ: S.cobble, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 52, centre: 'dashed' }));
  // the cobbled ground, open over the mill race (x -90..-9, z -12.8..-8.6) so its water shows
  g.add(flat(S.cobble, 150, 83.6, 0, -0.03, 33.2), flat(S.cobble, 150, 62.2, 0, -0.03, -43.9), flat(S.cobble, 84, 4.2, 33, -0.03, -10.7));
  g.add(terrain(S.land, {
    x: 0, z: 0, size: 1400, cells: 280, height: (x, z) => valleyHeight(x, z, grit),
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.05, z * 0.05) * 0.5 + 0.5, m = noise(x * 0.012 + 5, z * 0.012) * 0.5 + 0.5;
      const meadow = ramp([[0, '#5b7a35'], [0.5, '#7a9748'], [1, '#9aaa5a']])(n);
      const forest = new THREE.Color('#2f4a2c').lerp(new THREE.Color('#3f5d34'), n);
      const c = meadow.lerp(forest, (grit ? smooth(2, 9, y) : smooth(6, 22, y)) * (0.85 + m * 0.15)).lerp(new THREE.Color('#434b3b'), smooth(140, 200, y) * 0.75);
      const r = c.lerp(new THREE.Color('#5b5d55'), smooth(0.45, 0.7, slope)).lerp(new THREE.Color('#585a54'), smooth(190, 240, y) * smooth(0.3, 0.55, slope));
      // Sunlit's clear air shows the peaks as bare grey rock above the treeline
      return style === 'sunlit' ? r.lerp(new THREE.Color('#6f7275'), smooth(70, 150, y) * 0.85) : r;
    },
  }));
  // the river, winding down the valley past the town
  const riverPts: THREE.Vector3[] = [];
  for (let x = -700; x <= 700; x += 20) riverPts.push(new THREE.Vector3(x, -1.6, riverZ(x)));
  const river = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(riverPts), 140, 10, 6).scale(1, 0.02, 1));
  river.userData.surface = S.water;
  river.userData.nobake = true;
  g.add(river);
  // tram rails along Kiln St
  for (const z of [-2.9, -1.47]) g.add(box(S.black, 104, 0.03, 0.08, 0, 0, z, 0, 0));

  // the mill race: a stone channel in front of the mill, between the sidewalk and the mill wall
  const r0 = -8.6, r1 = -12.8, rx0 = -9.0, rx1 = -90;
  const rl = rx0 - rx1, rcx = (rx0 + rx1) / 2;
  g.add(box(S.raceWall, rl, 2.35, 0.5, rcx, -2.35, r0 - 0.25, 0, 0));
  g.add(box(S.raceWall, 0.5, 2.35, r0 - r1, rx0 + 0.25, -2.35, (r0 + r1) / 2, 0, 0));
  g.add(box(S.raceBed, rl, 0.1, r0 - r1, rcx, -2.4, (r0 + r1) / 2, 0, 0));
  const raceY = -0.12; // the race runs brim-full, just under the coping, so its water reads from the street
  g.add(flat(S.water, rl, r0 - r1, rcx, raceY, (r0 + r1) / 2));
  g.add(box(S.stone, rl, 0.2, 0.62, rcx, 0, r0 - 0.2, 0, 0)); // coping
  railing(g, S.black, rx0, r0 + 0.05, rx1, r0 + 0.05, 0.2, 1.1, 1.4);
  // the mill: four storeys of brick standing in the race, the engine house at the corner with the ghost sign
  const mz = r1 - 8.6;
  g.add(building({
    x: -30, z: mz, w: 26, d: 17.2, floors: 4, floorH: 3.6, groundH: 4.2, base: -1.25, wall: S.brick, trim: S.stone, glass: S.glass, glassLit: S.lit,
    roof: 'flat', roofS: S.slate, pipe: S.black,
    facades: [
      { side: 'pz', cols: 7, winW: 1.5, winH: 2.2, bars: [3, 4], lit: 0.12 },
      { side: 'nz', cols: 7, winW: 1.5, winH: 2.2, bars: [3, 4] }, { side: 'nx', cols: 5, winW: 1.5, winH: 2.2, bars: [3, 4] },
    ],
  }));
  g.add(building({
    x: -12.6, z: mz, w: 8.4, d: 17.2, floors: 3, floorH: 3.6, groundH: 4.2, base: -1.25, wall: S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit,
    roof: 'flat', roofS: S.slate, pipe: S.black,
    facades: [{ side: 'pz', cols: 0 }, { side: 'px', cols: 4, winW: 1.3, winH: 2.0, bars: [2, 3], lit: 0.3 }],
  }));
  const engineFace = -12.6 + 4.2;
  // the ghost sign high on the engine house's blank front, over the race
  g.add(panel(ghost, 4.6, 1.15, -14.4, 6.2, r1 + 0.012));
  // posters and tags at street level on the engine house's corner, by Race Ln
  g.add(panel(fair, 0.9, 1.25, engineFace + 0.014, 1.6, -13.7, Math.PI / 2), panel(bikeNight, 0.9, 1.25, engineFace + 0.014, 1.6, -14.9, Math.PI / 2));
  g.add(panel(tags, 4.4, 1.1, engineFace + 0.013, 0.2, -18.4, Math.PI / 2));
  // the waterwheel, turning in the race against the mill wall
  const wheel = new THREE.Group();
  const wx = -22, wy = 1.2, wz = (r0 + r1) / 2 - 0.2, R = 3.6;
  wheel.position.set(wx, wy, wz);
  const rim = (z: number) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(R, 0.13, 6, 40));
    t.position.z = z;
    t.userData.surface = S.iron;
    t.castShadow = true;
    return t;
  };
  wheel.add(rim(-0.75), rim(0.75));
  for (let k = 0; k < 8; k++) for (const z of [-0.75, 0.75]) {
    const holder = new THREE.Group();
    holder.rotation.z = (k / 8) * Math.PI;
    holder.add(box(S.iron, 0.12, R * 2, 0.12, 0, -R, z, 0, 0));
    wheel.add(holder);
  }
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const p = box(S.wheel, 0.9, 0.08, 1.6, 0, 0, 0, 0, 0);
    p.position.set(Math.cos(a) * (R - 0.35), Math.sin(a) * (R - 0.35) - 0.04, 0);
    p.rotation.z = a;
    wheel.add(p);
  }
  const axle = cyl(S.iron, 0.28, 2.6, 0, -1.3, 0, 12);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(0, 0, -0.4);
  wheel.add(axle);
  wheel.traverse((o) => { o.userData.nobake = true; });
  g.add(wheel);
  g.add(box(S.stone, 1.2, 2.4, 1.2, wx, -1.25, r1 + 0.2), box(S.stone, 0.8, 0.5, 0.8, wx, 0.95, r1 + 0.2)); // the bearing pier
  // the head race: a timber flume on trestles brings water in over the top of the wheel; it churns white where the wheel dips in
  const fl = 11.6, fx = wx - 0.4 - fl / 2, fy = wy + R + 0.15;
  g.add(box(S.planks, fl, 0.12, 1.5, fx, fy, wz, 0, 0));
  for (const sz of [-0.7, 0.7]) g.add(box(S.planks, fl, 0.6, 0.1, fx, fy, wz + sz, 0, 0));
  g.add(flat(S.water, fl, 1.3, fx, fy + 0.42, wz));
  for (const px of [wx - 4.6, wx - 9.2]) for (const sz of [-0.62, 0.62]) g.add(box(S.planks, 0.22, fy + 2.4, 0.22, px, -2.4, wz + sz, 0, 0));
  for (const [ox, w, d] of [[0.4, 4.6, 2.6], [-3.2, 3.4, 2.2], [3.6, 3.2, 1.8], [7.2, 2.6, 1.2]] as const) g.add(flat(S.foam, w, d, wx + ox, raceY + 0.012, wz + (rnd() - 0.5) * 0.6));
  // the water itself: a sheet spilling off the flume over the top of the wheel and down its street side, spray where it lands
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 1.3, 36, 1, true, 1.1, Math.PI - 0.95).rotateX(Math.PI / 2));
  fall.position.set(wx, wy, wz);
  fall.userData.surface = S.fall;
  fall.userData.nobake = true;
  g.add(fall);
  for (const [ox, w, h, oz] of [[1.6, 3.4, 1.3, 0.5], [3.4, 2.6, 0.8, 0.2], [0.2, 2.4, 0.9, 0.7]] as const) {
    const puff = new THREE.Mesh(new THREE.PlaneGeometry(w, h));
    puff.position.set(wx + ox, raceY + h * 0.4, wz + oz);
    puff.rotation.y = 1.19; // square to the street
    puff.userData.surface = S.spray;
    puff.userData.nobake = true;
    g.add(puff);
  }
  // iron footbridges from the sidewalk over the race to the mill doors
  for (const bx of [-15.5, -33]) {
    g.add(box(S.green, 1.8, 0.14, r0 - r1 + 1, bx, 0.05, (r0 + r1) / 2, 0, 0));
    railing(g, S.green, bx - 0.85, r0, bx - 0.85, r1, 0.19, 1.0, 1.4);
    railing(g, S.green, bx + 0.85, r0, bx + 0.85, r1, 0.19, 1.0, 1.4);
    g.add(box(S.shutter, 2.6, 3.0, 0.12, bx, 0.15, r1 + 0.07));
  }
  // water tower on the mill roof, the smokestack behind
  const roofY = -1.25 + 4.2 + 3.6 * 3 + 0.9, tx = -36, tz = mz - 3;
  for (const [ox, oz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) g.add(box(S.iron, 0.18, 4.2, 0.18, tx + ox, roofY - 0.9, tz + oz, 0, 0));
  g.add(cyl(S.planks, 2.2, 3.6, tx, roofY + 3.3, tz, 20));
  for (let k = 0; k < 4; k++) g.add(cyl(S.iron, 2.24, 0.08, tx, roofY + 3.5 + k * 0.95, tz, 20));
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.6, 20));
  cone.userData.surface = S.slate;
  cone.position.set(tx, roofY + 7.7, tz);
  cone.castShadow = true;
  g.add(cone);
  g.add(cyl(S.brick2, 1.6, 32, -48, 0, -40, 16, 1.1), cyl(S.stone, 1.25, 0.8, -48, 31.6, -40, 16));
  // across Race Ln: the diner; brick rows along Kiln St; a low warehouse behind
  g.add(building({
    x: 15.6, z: -14.6, w: 13, d: 12, floors: 3, wall: S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.slate, pipe: S.black,
    facades: [{ side: 'pz', cols: 4, ground: 'shop', signS: diner, door: 'mid', doorS: S.black, lit: 0.45, boxes: S.planks, flowers: S.flowers }, { side: 'nx', cols: 4, lit: 0.3 }],
  }));
  for (const [x, z, w, d, f] of [[14.5, 15, 11, 12, 2], [29, -15, 12, 12, 3], [-14, 15, 12, 12, 3], [-28, 15.5, 13, 13, 2], [-42, 15, 12, 12, 3], [15, -31, 13, 12, 3], [-62, -15, 14, 14, 3], [-60, 15, 12, 12, 2]] as const)
    g.add(building({
      x, z, w, d, floors: f, wall: rnd() > 0.5 ? S.brick : S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit, roof: rnd() > 0.5 ? 'flat' : 'gable-x', roofS: S.slate,
      pipe: S.black, chimney: S.brick2,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 3 + Math.floor(rnd() * 2), lit: 0.15, boxes: rnd() > 0.6 ? S.planks : undefined, flowers: S.flowers })),
    }));
  // grass verges and bushes along the race beyond the mill
  g.add(flat(S.verge, 60, 6, -75, 0.01, -5.6));
  // forest across the hills up to a treeline, a few big trees close by, and mist lying in the valley.
  // Grit (and Sunlit) get realistic firs with broadleaf on the low slopes; Ink and Toy keep their stylised cone pines.
  const conifers: [number, number, number, number][] = [], broad: [number, number, number, number][] = [];
  // Grit's forest is dense and thickest on the near slopes, where it reads as stands of trees rather than single ones
  for (let i = 0; i < (grit ? 7000 : 3600); i++) {
    const a = rnd() * Math.PI * 2, r = grit ? 105 + rnd() * 535 : 120 + Math.sqrt(rnd()) * 520;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, y = valleyHeight(x, z, grit);
    if (y < 4 || y > 150 + 30 * noise(x * 0.02, z * 0.02) || noise(x * 0.01, z * 0.01) < -0.35) continue;
    if (grit && rnd() < smooth(70, 150, y) ** 0.7) continue; // the forest thins out up to the treeline, leaving bare rock
    const h = 12 + rnd() * 12;
    if (grit && y < 45 && noise(x * 0.006 + 9, z * 0.006) > 0.1) broad.push([x, y - 0.5, z, h * 0.8]);
    else conifers.push([x, y - 0.5, z, h]);
  }
  for (const [x, z, b] of [[-70, -30, 0], [-78, -24, 1], [-86, -34, 0], [-64, 26, 1], [-90, 30, 0], [60, -40, 1], [72, -30, 0]] as const) {
    if (grit && b) broad.push([x, 0, z, 12 + rnd() * 4]);
    else conifers.push([x, 0, z, 14 + rnd() * 6]);
  }
  if (grit) {
    g.add(trees('fir', firTex('mr-fir', '#5b7a4c', '#24361f'), S.trunk, conifers));
    g.add(trees('broad', leafTex('mr-leaf', '#7d9450', '#3d5426'), S.trunk, broad));
  } else g.add(pines(S.pine, S.trunk, conifers));
  // Sunlit's clear morning keeps only a trace of it
  const haze = mistSurface('mr-mist', '#f2f3ee', style === 'sunlit' ? 0.12 : 0.38);
  const banks: [number, number, number, number][] = [];
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 240; // in the valley, short of the peaks
    banks.push([Math.cos(a) * r, 2 + rnd() * 14, Math.sin(a) * r, 40 + rnd() * 70]);
  }
  for (let x = -80; x >= -420; x -= 40) banks.push([x, 1 + rnd() * 3, riverZ(x) + (rnd() - 0.5) * 30, 35 + rnd() * 25]); // along the river, in frame
  g.add(mist(haze, banks));
  streetSign(g, S.black, kiln, race, 7.6, -7.6);
  stopSign(g, S.black, S.stop, 7.4, 7.4, -Math.PI / 2);
  signal(g, S.green, S.sigHead, [S.sigR, S.sigA, S.sigG], 7.4, 7.6, Math.PI, 5.5);
  const lamps: V3[] = [];
  for (const [x, z] of [[-4.2, -8.0], [-24, -8.0], [-42, -8.0], [7.9, -24], [-24, 7.9], [7.9, 20]] as const) lamps.push(lamp(g, S.green, S.lamp, x, z, 0, 3.9));
  for (const x of [-11, -13, -29, -31, -37]) g.add(cyl(S.black, 0.11, 0.9, x, 0.15, -7.9, 10), cyl(S.black, 0.15, 0.1, x, 0.95, -7.9, 10)); // bollards
  g.add(ground(S.puddle, 2.6, 1.6, -3.8, -3.6, 0.3), ground(S.puddle, 1.8, 1.1, 2.5, 1.2, 1.2), ground(S.puddle, 3.2, 1.8, -12, 2.8, 0.1), ground(S.oil, 1.6, 1.0, -9.5, -3.9, 0.5));
  for (const [x, z] of [[-48, -6.4], [-52, -6.6], [-58, -6.2]] as const) g.add(bush(S.hedge, x, 0.15, z, 0.9));
  await Promise.all([
    place(g, 'fire_hydrant', -20.2, 0.15, -5.7, 0.5, 1, aged),
    place(g, 'Barrel_01', -18.4, 0.15, -6.0),
    place(g, 'barrel_03', -17.6, 0.15, -5.7, 0.6),
    place(g, 'wooden_crate_01', -28.4, 0.15, -7.6, 0.2),
    place(g, 'wooden_crate_01', -28.3, 0.49, -7.65, -0.25),
    place(g, 'trashbag', -26.6, 0.15, -7.9, 0.4),
    place(g, 'trashbag', -27.1, 0.15, -7.4, 1.4),
    place(g, 'metal_trash_can', 9.2, 0.15, -9.5, 0, 1, aged),
    place(g, 'water_manhole_cover', -2.4, 0.0, 2.6, 0.4, 1, (n) => n.startsWith('water_manhole')),
    place(g, 'exterior_aircon_unit', 9.4, 6.2, -12.0, Math.PI / 2, 1, (n) => n === 'exterior_aircon_unit_rusted'),
    place(g, 'rock_moss_set_01', -70, -1.9, -10.6, 0.3, 0.6, only('rock01', 'rock03')),
    place(g, 'grass_medium_01', -6.8, 0.15, -8.3, 0, 2.2),
    place(g, 'covered_car', -40, 0.0, 3.2, Math.PI / 2 + 0.03),
  ]);
  bake(g);
  return {
    group: g,
    lights: [
      ...lamps.map((pos) => ({ pos, color: '#ffd9a0', i: 8, dist: 10 })),
      { pos: [15.6, 3.4, -7.6], color: '#ff5a45', i: 10, dist: 9 },
    ],
    update: (t) => { wheel.rotation.z = t * 0.5; },
  };
}

// ---------------------------------------------------------------- Dry Wash

const MESAS: [number, number, number, number, number][] = [ // x, z, radius, height, stretch
  [-220, -300, 70, 70, 1.6], [-40, -420, 95, 95, 1.3], [210, -330, 80, 82, 1.5], [380, -120, 90, 60, 1.2], [-420, -60, 110, 85, 1.4], [260, 360, 120, 70, 1.4], [-260, 380, 90, 90, 1.2],
];
/** desert: flats with low dunes, a dry wash winding across, and mesas with talus slopes */
function desertHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r < 75) return -0.7;
  let h = (fbm(x * 0.01, z * 0.01, 3) * 2.2 + Math.sin(x * 0.05 + z * 0.02) * 0.4) * smooth(75, 140, r);
  const wash = Math.abs(x - 46 - 30 * Math.sin(z * 0.008));
  h -= 2.2 * (1 - smooth(6, 16, wash)) * smooth(60, 110, r);
  for (const [mx, mz, mr, mh, st] of MESAS) {
    const dx = (x - mx) / st, dz = z - mz, d = (Math.hypot(dx, dz) / mr) * (1 + 0.16 * fbm(x * 0.02, z * 0.02, 3));
    const cap = smooth(1.04, 0.96, d), talus = 0.42 * smooth(1.7, 1.0, d) ** 1.4;
    h = Math.max(h, mh * Math.max(cap, talus) + (cap > 0.5 ? fbm(x * 0.04, z * 0.04, 2) * 2 : 0));
  }
  return h;
}

async function drywash(): Promise<Corner> {
  reseed(37);
  const g = new THREE.Group();
  const S = {
    road: { key: 'dw-road', color: '#5c5550', tex: 'worn_asphalt', tile: 6 },
    lot: { key: 'dw-lot', color: '#58524d', tex: 'asphalt_02', tile: 6, tint: '#d8cdc4' },
    walk: { key: 'dw-walk', color: '#bba895', tex: 'concrete_pavement', tile: 2.2, tint: '#f0e2d2' },
    curb: { key: 'dw-curb', color: '#b9ab9b', tex: 'brushed_concrete', tile: 1.2 },
    paint: { key: 'dw-paint', color: '#efe9dc', rough: 0.7, flat: true },
    yellow: { key: 'dw-yellow', color: '#e3ad2c', rough: 0.7, flat: true },
    ground: { key: 'dw-ground', color: '#c08158', tex: 'cracked_red_ground', tile: 5, tint: '#f2d2b8' },
    sand: { key: 'dw-sand', color: '#d6a87a', tex: 'red_sand', tile: 3, tint: '#f4dcc0' },
    washBed: { key: 'dw-wash', color: '#b9a089', tex: 'dry_riverbed_rock', tile: 3 },
    land: { key: 'dw-land', color: '#ffffff', vcol: true, rough: 1, strata: ['#b0603e', '#cf8d62', '#e2bb92'] },
    // painted cinderblock: coursing drawn as a detail map (the scanned block texture went near-black in shade)
    block: { key: 'dw-block', color: '#d6c5ad', rough: 0.85, detail: blockTex(), grime: 0.4 },
    adobe: { key: 'dw-adobe', color: '#d49a73', tex: 'clay_plaster', tile: 3, tint: '#f0bf98', grime: 0.35 },
    tin: { key: 'dw-tin', color: '#8b6b56', tex: 'rusty_corrugated_iron', tile: 2 },
    trim: { key: 'dw-trim', color: '#eee3d2', rough: 0.6 },
    teal: { key: 'dw-teal', color: '#2a7a7b', rough: 0.45 },
    red: { key: 'dw-red', color: '#b4362c', rough: 0.4 },
    glass: { key: 'dw-glass', color: '#2a3036', glass: true, flat: true, rough: 0.06 },
    lit: interior('dw-lit', '#ffc78a', '#5c3a2a'),
    pool: { key: 'dw-pool', color: '#2fb3c4', water: true, flat: true, rough: 0.04 },
    poolTile: { key: 'dw-pool-tile', color: '#7fd3dc', rough: 0.3 },
    metal: { key: 'dw-metal', color: '#3c3f43', metal: 0.7, rough: 0.45 },
    wood: { key: 'dw-wood', color: '#5e4a3c', rough: 0.95 },
    wire: { key: 'dw-wire', color: '#1c1c1e', rough: 0.6 },
    cactus: { key: 'dw-cactus', color: '#5b7a43', rough: 0.75, veg: true },
    agave: { key: 'dw-agave', color: '#7f9a7a', rough: 0.7 },
    scrub: { key: 'dw-scrub', color: '#8a8a52', rough: 0.95 },
    canopyLight: { key: 'dw-canopy-light', color: '#ffffff', glow: '#fff6e8', glowI: 3, flat: true },
    lamp: { key: 'dw-lamp', color: '#ffe0b0', glow: '#ffcf96', glowI: 3, flat: true },
    umbrella: stripes('dw-umbrella', '#e0533a', '#f4ead8', 12),
    oil: blob('dw-oil', 'rgba(10,8,6,0.35)'),
    stop: { key: 'dw-stop', color: '#ffffff', flat: true, map: sign('dw-stop-map', 'STOP', 1, { bg: '#c8102e', fg: '#ffffff' }).map },
    screen: { key: 'dw-screen', color: '#7cf0c8', glow: '#7cf0c8', glowI: 1.5, flat: true },
  } satisfies Record<string, Surface>;
  const motel = sign('dw-motel', 'MOTEL', 2.6, { bg: '#16121c', fg: '#ff5fa2', neon: true, border: '#5fd6ff', font: 'Georgia, "Times New Roman", serif', weight: 700 });
  const route9 = sign('dw-route9', 'ROUTE 9', 3, { bg: '#16121c', fg: '#5fd6ff', neon: true });
  const vacancy = sign('dw-vacancy', 'VACANCY', 3.4, { bg: '#120f14', fg: '#ff4a3d', neon: true });
  const office = sign('dw-office', 'OFFICE', 3.4, { bg: '#f1e3cf', fg: '#7b2d26', border: '#7b2d26', sub: 'ICE · COLOR TV' });
  const fuel = sign('dw-fuel', 'DRY WASH FUEL', 6, { bg: '#b4362c', fg: '#fff3e0' });
  const price = sign('dw-price', 'GAS 3.89', 2.4, { bg: '#121212', fg: '#ffd060', neon: true, sub: 'DIESEL 4.19' });
  const r9 = sign('dw-r9', 'ROUTE 9', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const wash = sign('dw-wash', 'WASH RD', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });

  g.add(streets({ road: S.road, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 70, noWalk: ['-+', '++', '--'], sw: 3 }));
  g.add(flat(S.ground, 160, 160, 0, -0.03, 0));
  g.add(terrain(S.land, {
    x: 0, z: 0, size: 1500, cells: 300, height: desertHeight,
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.07, z * 0.07) * 0.5 + 0.5;
      // the mesas' strata: bands of cream, rust and red up the cliffs
      const band = Math.sin(y * 0.55 + noise(x * 0.01, z * 0.01) * 2.5) * 0.5 + 0.5;
      const strata = ramp([[0, '#9c4a30'], [0.35, '#c06a3e'], [0.6, '#d99a68'], [0.8, '#e8c49a'], [1, '#b2593a']])(band);
      const flats = ramp([[0, '#c98d62'], [0.5, '#d9a477'], [1, '#e3b98c']])(n);
      const c = flats.lerp(strata, smooth(0.25, 0.55, slope) + smooth(8, 30, y) * 0.5);
      return c.lerp(new THREE.Color('#9d8a72'), y < -1 ? 0.6 : 0); // the wash's bed
    },
  }));
  // the dry wash where it passes near town, under a culvert bridge on Route 9
  g.add(flat(S.washBed, 16, 120, 46, -1.4, -80, 0.08), flat(S.washBed, 16, 70, 46, -1.4, 40, -0.1));
  g.add(box(S.curb, 4, 2.2, 10.6, 46, -2.2, 0, 0, 0), box(S.curb, 4, 2.2, 10.6, 52, -2.2, 0, 0, 0));
  railing(g, S.metal, 40, 5.4, 56, 5.4, 0.0, 0.9, 2);
  railing(g, S.metal, 40, -5.4, 56, -5.4, 0.0, 0.9, 2);
  // the motel lot (asphalt in front of the office and rooms), sand drifting over its edges
  g.add(flat(S.lot, 48, 9.5, -29, 0.004, -9.8));
  for (let x = -26; x > -52; x -= 3.2) g.add(flat(S.paint, 0.12, 5, x, 0.012, -11.8));
  g.add(ground(S.oil, 1.8, 1.1, -30, -11.5, 0.4), ground(S.oil, 1.4, 0.9, -36.2, -12, 1.2), ground(S.oil, 2, 1.2, 6.4, -2.4, 0.3, 0.012));
  for (const [x, z, r] of [[-53.5, -6, 2.4], [-2.0, -6.0, 1.6], [-45, -5.2, 1.8], [-8.4, 6.8, 2.2], [12, 6.4, 1.8], [-22, 6.2, 2.6], [30, -6.2, 2.2]] as const)
    g.add(bush(S.sand, x, -0.02, z, r, 0.16));

  // the hero corner: the motel office (adobe) with its sign raised on the parapet, and a block wing of rooms
  g.add(building({
    x: -14.6, z: -19.6, w: 9, d: 8, floors: 1, groundH: 3.8, wall: S.adobe, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.trim, pipe: S.teal,
    facades: [{ side: 'pz', cols: 2, ground: 'shop', door: 'start', doorS: S.teal, lit: 1 }, { side: 'px', cols: 2, lit: 0.8 }],
  }));
  g.add(box(S.adobe, 5.4, 1.7, 0.3, -14.6, 4.7, -15.45), panel(office, 4.8, 1.41, -14.6, 5.55, -15.29));
  g.add(building({
    x: -34, z: -20.1, w: 30, d: 7, floors: 1, groundH: 3.2, wall: S.block, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.tin, pipe: S.teal,
    facades: [{ side: 'pz', cols: 0, ground: 'blank' }, { side: 'nz', cols: 6 }, { side: 'nx', cols: 1 }],
  }));
  for (let i = 0; i < 6; i++) {
    const x = -21.6 - i * 4.6, zf = -20.1 + 3.5;
    g.add(box(S.teal, 1.0, 2.15, 0.08, x, 0.35, zf + 0.04));
    g.add(panel(sign(`dw-room-${i}`, `${i + 1}`, 1, { bg: '#eee3d2', fg: '#2a7a7b' }), 0.24, 0.24, x, 2.25, zf + 0.09));
    g.add(panel(rnd() > 0.5 ? S.lit : S.glass, 1.3, 1.0, x + 1.55, 1.8, zf + 0.02));
  }
  g.add(box(S.tin, 30, 0.12, 2.6, -34, 3.0, -15.3, 0, 0));
  for (let x = -19.5; x > -49.5; x -= 4.6) g.add(cyl(S.metal, 0.06, 3.0, x, 0, -14.2, 8));
  // the pool, fenced, between the lot and the rooms
  const qx = -44, qz = -11.4;
  g.add(box(S.trim, 9.4, 0.2, 5.4, qx, 0, qz, 0, 0), box(S.poolTile, 8, 0.2, 4, qx, -0.05, qz, 0, 0), flat(S.pool, 7.8, 3.8, qx, 0.12, qz));
  railing(g, S.metal, qx - 4.8, qz + 2.8, qx + 4.8, qz + 2.8, 0, 1.2, 1.2);
  g.add(cyl(S.metal, 0.04, 2.4, qx + 3, 0, qz - 1.6, 6));
  const brolly = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.5, 12));
  brolly.position.set(qx + 3, 2.5, qz - 1.6);
  brolly.userData.surface = S.umbrella;
  g.add(brolly);
  for (const ox of [-2, 0.6]) g.add(box(S.trim, 0.7, 0.35, 1.9, qx + ox, 0.2, qz - 3.4, 0.1, 0.05));
  // the motel's pole sign out on the lot frontage, kept low so the whole sign shows
  const sx = -27, sz = -6.4;
  for (const ox of [-1.1, 1.1]) g.add(cyl(S.metal, 0.13, 7.4, sx + ox, 0, sz - 0.4, 10));
  g.add(box(S.red, 3.6, 1.3, 0.4, sx, 6.2, sz - 0.4, 0, 0.08));
  g.add(panel(route9, 3.3, 1.0, sx, 6.85, sz - 0.19), panel(route9, 3.3, 1.0, sx, 6.85, sz - 0.61, Math.PI));
  g.add(box(S.metal, 4.6, 1.9, 0.45, sx, 4.1, sz - 0.4, 0, 0.05));
  g.add(panel(motel, 4.3, 1.65, sx, 5.05, sz - 0.165), panel(motel, 4.3, 1.65, sx, 5.05, sz - 0.635, Math.PI));
  g.add(box(S.metal, 2.9, 0.95, 0.3, sx, 2.9, sz - 0.4, 0, 0.04));
  g.add(panel(vacancy, 2.8, 0.8, sx, 3.37, sz - 0.24), panel(vacancy, 2.8, 0.8, sx, 3.37, sz - 0.56, Math.PI));
  // across Wash Rd: the gas station, its canopy lit from beneath
  const gx = 18, gz = -17;
  g.add(flat(S.lot, 26, 20, gx + 2, 0.004, gz - 1));
  g.add(box(S.trim, 13, 0.9, 9, gx, 4.6, gz, 0, 0.04));
  g.add(box(S.red, 13.1, 0.36, 9.1, gx, 5.0, gz, 0, 0.02));
  const under = flat(S.canopyLight, 12.4, 8.4, gx, 4.59, gz);
  under.rotation.x = Math.PI;
  g.add(under);
  for (const [ox, oz] of [[-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5]]) g.add(box(S.trim, 0.45, 4.6, 0.45, gx + ox, 0, gz + oz));
  for (const ox of [-3, 3]) {
    g.add(box(S.curb, 1.2, 0.18, 4.2, gx + ox, 0, gz, 0, 0.05));
    g.add(box(S.red, 0.7, 1.7, 0.5, gx + ox, 0.18, gz - 0.9, 0, 0.06));
    g.add(box(S.trim, 0.7, 0.35, 0.52, gx + ox, 1.88, gz - 0.9, 0, 0.06));
    g.add(panel(S.screen, 0.36, 0.22, gx + ox, 1.5, gz - 0.9 + 0.26), panel(S.screen, 0.36, 0.22, gx + ox, 1.5, gz - 0.9 - 0.26, Math.PI));
  }
  g.add(building({
    x: gx + 5, z: gz - 11, w: 10, d: 6, floors: 1, groundH: 3.6, wall: S.block, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.tin, pipe: S.red,
    facades: [{ side: 'pz', cols: 2, ground: 'shop', signS: fuel, door: 'mid', doorS: S.metal, lit: 1 }],
  }));
  g.add(cyl(S.metal, 0.12, 6, 10.2, 0, -26, 8), box(S.metal, 2.6, 1.6, 0.25, 10.2, 5.2, -26, 0, 0));
  g.add(panel(price, 2.4, 1.4, 10.2, 6.0, -25.87));
  // a tin shed on the desert lot across Route 9
  g.add(building({ x: -19, z: 17, w: 8, d: 6, floors: 1, groundH: 3.2, wall: S.tin, trim: S.wood, glass: S.glass, roof: 'gable-z', roofS: S.tin, facades: [{ side: 'px', cols: 0, ground: 'blank', door: 'mid', doorS: S.wood }] }));
  // power line down Wash Rd's far side and along Route 9 behind the camera, clear of the motel sign
  const runs: THREE.Vector3[][] = [];
  for (let z = -14; z >= -420; z -= 30) runs.push(pole(g, S.wood, S.metal, 10.6, z, Math.PI / 2, Math.max(0, desertHeight(10.6, z))));
  for (let i = 0; i < runs.length - 1; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, runs[i][k], runs[i + 1][k], 0.9));
  const xr: THREE.Vector3[][] = [];
  for (let x = -110; x <= 110; x += 30) xr.push(pole(g, S.wood, S.metal, x, 10.2, 0));
  for (let i = 0; i < xr.length - 1; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, xr[i][k], xr[i + 1][k], 0.9));
  // the desert: saguaros, agaves and scrub, thick near the corner and thinning out to the mesas
  const plantAt = (x: number, z: number) => Math.hypot(x, z) > 9 && !(x < -4 && x > -56 && z < -3 && z > -26) && !(x > 4 && x < 34 && z < -3 && z > -32) && Math.abs(z) > 6.5 && Math.abs(x) > 6.5;
  let k = 0;
  while (k < 70) {
    const a = rnd() * Math.PI * 2, r = 12 + rnd() ** 1.6 * 240;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!plantAt(x, z)) continue;
    const y = Math.max(0, desertHeight(x, z));
    const s = saguaro(S.cactus, x, z, 4 + rnd() * 5, Math.floor(rnd() * 4));
    s.position.y = y - 0.1;
    g.add(s);
    k++;
  }
  for (const [x, z, h, n] of [[-58, -4, 7.5, 3], [-50, -27, 6, 2], [-8, -30, 5.5, 1], [-62, 12, 8, 3], [36, -12, 6.5, 2]] as const) g.add(saguaro(S.cactus, x, z, h, n));
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = 9 + rnd() ** 1.4 * 110;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!plantAt(x, z)) continue;
    if (rnd() < 0.45) g.add(agave(S.agave, x, z, 0.7 + rnd() * 0.6));
    else g.add(bush(S.scrub, x, 0, z, 0.5 + rnd() * 0.7, 0.6));
  }
  streetSign(g, S.metal, r9, wash, 7.4, -7.4);
  stopSign(g, S.metal, S.stop, 7.2, -7.2, Math.PI / 2);
  const lampsAt: V3[] = [[7.6, 5.4, -10.5], [-52, 5.4, -5.6], [7.6, 5.4, -32]];
  for (const [x, , z] of lampsAt) g.add(bulb(S.lamp, x + (x > 0 ? -0.05 : 0.05), 3.72, z, 0.09));
  await Promise.all([
    ...lampsAt.map(([x, , z]) => place(g, 'street_lamp_01', x, x > 0 && z < 0 ? 0.15 : 0, z, x > 0 ? Math.PI : 0)),
    place(g, 'quiver_tree_01', -16, 0, 9.5, 0.4, 1.6),
    place(g, 'quiver_tree_01', -31, 0, 12, 2.1, 1.25),
    place(g, 'quiver_tree_01', 14, 0, 14, 1.2, 1.4),
    place(g, 'namaqualand_boulder_02', -11.5, 0, 12.5, 0.8, 1.2),
    place(g, 'namaqualand_boulder_02', 21, 0, 9.5, 2.2, 0.9),
    place(g, 'namaqualand_boulder_03', -60, 0, -18, 0.6, 1.4),
    place(g, 'namaqualand_boulder_03', 36, -0.2, 14, 2.6, 1.8),
    place(g, 'namaqualand_boulder_02', -4.5, 0, -27, 1.4, 1.5),
    place(g, 'namaqualand_rocks_01', -55, 0, -9, 1.1, 3),
    place(g, 'wild_rooibos_bush', -57, 0, -14, 0.5, 1.6),
    place(g, 'wild_rooibos_bush', -4.8, 0, -23, 2.1, 1.4),
    place(g, 'wild_rooibos_bush', 31, 0, -2.4 - 4.5, 1.2, 1.5),
    place(g, 'cheiridopsis_succulent', -12.8, 0, -15.0, 0, 1.6),
    place(g, 'cheiridopsis_succulent', -40, 0, -15.6, 1.4, 1.6),
    place(g, 'old_tyre', -13.4, 0.3, 14.6, 0.3),
    place(g, 'old_tyre', -14.1, 0.0, 14.1, 1.9, 1, () => true).then((t) => { t.rotation.x = Math.PI / 2; t.position.y = 0.08; }),
    place(g, 'propane_tank', 24.5, 0, -24.6),
    place(g, 'propane_tank', 25.0, 0, -24.4, 0.5),
    place(g, 'metal_jerrycan', 13.1, 0.18, -18.0, 0.3),
    place(g, 'covered_car', -33.4, 0.0, -11.6, 0.04),
    place(g, 'exterior_aircon_unit', -26.4, 2.6, -16.3, 0, 0.7, (n) => n === 'exterior_aircon_unit'),
    place(g, 'exterior_aircon_unit', -40.2, 2.6, -16.3, 0, 0.7, (n) => n === 'exterior_aircon_unit_rusted'),
    place(g, 'metal_trash_can', -19.4, 0, -14.8, 0, 1, aged),
    place(g, 'utility_box_01', 9.0, 0.15, -9.0, -Math.PI / 2),
  ]);
  bake(g);
  return {
    group: g,
    lights: [
      { pos: [gx, 4.2, gz], color: '#fff3e0', i: 30, dist: 16 },
      { pos: [sx, 4.6, sz + 1.2], color: '#ff5fa2', i: 10, dist: 10 },
      ...lampsAt.map(([x, , z]) => ({ pos: [x, 3.6, z] as V3, color: '#ffcf96', i: 6, dist: 12 })),
    ],
  };
}

// ---------------------------------------------------------------- the districts

export const DISTRICTS: Record<DistrictId, District> = {
  saltmarsh: {
    id: 'saltmarsh', name: 'Saltmarsh Point', where: 'Gull St & Pier Rd, on the harbor', light: 'sunny afternoon',
    sky: 'kloofendal_48d_partly_cloudy_puresky', skyTurn: -18,
    sun: { az: 38, el: 48, color: '#fff1dc', i: 3.4 },
    hemi: ['#bcd6ff', '#8a7a5c', 0.45], env: 0.9, fog: ['#c9dcea', 0.0016], exposure: 0.95,
    paint: { top: '#3f86c9', horizon: '#a9d2ee', glow: '#eaf3f4', ink: '#1d2430' },
    cast: {
      foxes: [
        { id: 4804, x: -2.7, z: 0.9, ry: 0.28, pose: 'hips', phone: [-2.3, 1.0, 0.15] },
        { id: 1165, x: -1.3, z: 0.3, ry: 0.12, phone: [-1.3, 1.0, 0.05] },
        { id: 77, x: 0.1, z: 0.9, ry: -0.06, pose: 'wave', phone: [-0.3, 1.0, -0.05] },
      ],
      parked: [{ bike: 'vespa', x: -4.9, z: -0.6, ry: 1.25 }, { bike: 'scrambler', x: 2.4, z: -1.0, ry: -1.1 }],
      rider: { bike: 'chopper', fox: 911, from: [60, -2.6], to: [-60, -2.6], speed: 7 },
    },
    shots: {
      hero: { pos: [0.2, 2.3, 7.6], look: [-1.2, 1.1, -30], fov: 42, ride: 0.455 },
      phone: { pos: [-1.3, 1.8, 8.25], look: [-1.3, 7.55, -19], fov: 58, ride: 0.1 },
      wide: { pos: [32, 16, 22], look: [0, 0, -30], fov: 52 },
    },
    build: saltmarsh,
  },
  millrace: {
    id: 'millrace', name: 'Millrace', where: 'Kiln St & Race Ln, on the mill race', light: 'misty morning',
    sky: 'qwantani_morning_puresky', skyTurn: -34,
    sun: { az: 20, el: 20, color: '#ffe0b4', i: 3.2 },
    hemi: ['#c9daea', '#5c5a44', 0.6], env: 1.0, fog: ['#c3ccd0', 0.0028], exposure: 1.05,
    paint: { top: '#6e9ccc', horizon: '#dfe6e6', glow: '#fbf0dc', ink: '#1d2124' },
    cast: {
      foxes: [
        { id: 3930, x: -7.2, z: -6.5, ry: 0.5, pose: 'point', phone: [-7.98, -7.01, 0.65] },
        { id: 5150, x: -8.8, z: -7.1, ry: 0.75, pose: 'hips', phone: [-8.96, -6.63, 0.65] },
        { id: 2650, x: -10.4, z: -6.6, ry: 0.65, phone: [-10.02, -6.19, 0.65] },
      ],
      parked: [{ bike: 'steampunk', x: -13.4, z: -4.2, ry: 0.5 }, { bike: 'hog', x: -23.5, z: -3.6, ry: 0.45, rider: 2177 }],
      rider: { bike: 'dirt_bike', fox: 1, from: [52, 2.4], to: [-52, 2.4], speed: 8 },
    },
    shots: {
      hero: { pos: [-3.4, 1.9, -1.8], look: [-20, 2.6, -9.6], fov: 46, ride: 0.62 },
      phone: { pos: [-4.67, 1.8, -1.35], look: [-20.94, 6.3, -22.63], fov: 60, ride: 0.9 },
      wide: { pos: [4, 30, 30], look: [-30, 0, -36], fov: 52 },
    },
    build: millrace,
  },
  drywash: {
    id: 'drywash', name: 'Dry Wash', where: 'Route 9 & Wash Rd', light: 'late afternoon',
    sky: 'qwantani_late_afternoon_puresky', skyTurn: 16,
    sun: { az: 70, el: 19, color: '#ffd2a0', i: 3.4 },
    hemi: ['#a9c4ec', '#a5714e', 0.55], env: 0.9, fog: ['#e8d2bc', 0.0018], exposure: 1.0,
    paint: { top: '#4f8fd0', horizon: '#f0d2b2', glow: '#ffe3bf', ink: '#2a1a16' },
    cast: {
      foxes: [
        { id: 2177, x: -8.7, z: -8.3, ry: 0.55, pose: 'hips', phone: [-8.9, -7.5, 0.64] },
        { id: 3930, x: -9.4, z: -6.7, ry: 0.68, phone: [-9.7, -6.9, 0.64] },
        { id: 5150, x: -11.0, z: -5.6, ry: 0.85, pose: 'point', phone: [-10.5, -6.3, 0.64] },
      ],
      parked: [{ bike: 'hog', x: -13.6, z: -8.4, ry: 0.45, phone: [-16.0, -4.4, 0.45] }, { bike: 'lowrider', x: -12.6, z: -11.6, ry: 0.3, rider: 77, phone: [-17.4, -8.0, 0.3] }],
      rider: { bike: 'tron', fox: 4804, from: [70, 2.4], to: [-70, 2.4], speed: 10 },
    },
    shots: {
      hero: { pos: [-4.4, 1.35, -1.8], look: [-17, 3.6, -13], fov: 44, ride: 0.55 },
      phone: { pos: [-5.8, 1.8, -1.7], look: [-21.7, 6.8, -22.9], fov: 60, ride: 0.9 },
      wide: { pos: [22, 14, 24], look: [-14, 2, -12], fov: 52 },
    },
    build: drywash,
  },
};

export const resetLook = (round: number) => { LOOK.round = round; };
