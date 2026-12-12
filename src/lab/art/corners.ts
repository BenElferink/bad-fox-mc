// The three street corners, one per district of Redtail County (docs/game/county.md): the same intersection layout
// (Gull St / Kiln St / Route 9 along x, the cross street along z), dressed for the coast, the river mill town and the
// desert. Each corner is built from the kit (kit.ts) and CC0 props, and lists its cast, lights and camera shots.
import * as THREE from 'three/webgpu';
import { prop } from './assets';
import type { CastSpec } from './cast';
import {
  LOOK, box, building, bake, canvasTex, cyl, flat, panel, reseed, rnd, sign, streets, stripes, type Surface,
} from './kit';

export type DistrictId = 'saltmarsh' | 'millrace' | 'drywash';
type V3 = [number, number, number];
/** a camera; `ride` is where the looping rider stands (0..1 of its loop) in stills */
export interface Shot { pos: V3; look: V3; fov: number; ride?: number }

export interface District {
  id: DistrictId;
  name: string;
  where: string;
  /** Poly Haven sky (assets.json) */
  sky: string;
  /** sun azimuth (degrees from +z toward +x), elevation, colour, intensity */
  sun: { az: number; el: number; color: string; i: number };
  /** hemisphere sky colour, ground colour, intensity */
  hemi: [string, string, number];
  env: number;
  fog: [string, number];
  exposure: number;
  /** painted sky for the flat styles: zenith, horizon, and the ink colour of the Ink style */
  paint: { top: string; horizon: string; glow: string; ink: string };
  cast: CastSpec;
  shots: { hero: Shot; phone: Shot; wide: Shot };
  build: () => Promise<Corner>;
}

export interface Corner {
  group: THREE.Group;
  /** point lights the corner needs (lamps, neon), position and colour */
  lights: { pos: V3; color: string; i: number; dist: number }[];
}

// ---------------------------------------------------------------- shared pieces

const interior = (key: string, warm: string, dark: string): Surface => ({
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

async function place(g: THREE.Group, id: string, x: number, y: number, z: number, ry = 0, s = 1, pick?: (n: string) => boolean) {
  const p = await prop(id, pick);
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.scale.setScalar(s);
  p.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.userData.kind = 'prop'; });
  g.add(p);
  return p;
}
const clean = (n: string) => !n.includes('aged') && !n.includes('rust');
const aged = (n: string) => n.includes('aged') || n.includes('rust');

/** A glowing lamp head (the props have no emissive bulbs of their own). */
const bulb = (s: Surface, x: number, y: number, z: number, r = 0.12) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8));
  m.userData.surface = s;
  m.position.set(x, y, z);
  return m;
};

function palm(g: THREE.Group, trunk: Surface, leaf: Surface, x: number, z: number, h = 7, lean = 0.12) {
  const p = new THREE.Group();
  p.position.set(x, 0.15, z);
  p.rotation.y = rnd() * Math.PI * 2;
  const segs = 7;
  let px = 0, py = 0;
  for (let i = 0; i < segs; i++) {
    const sh = h / segs, r = 0.2 - i * 0.012;
    const s = cyl(trunk, r, sh + 0.05, px, py, 0, 8, r - 0.012);
    s.rotation.z = -lean * (i / segs) * 1.5;
    p.add(s);
    px += Math.sin(lean * (i / segs) * 1.5) * sh;
    py += sh * Math.cos(lean * (i / segs));
  }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + rnd() * 0.3;
    const f = new THREE.Group();
    f.position.set(px, py, 0);
    f.rotation.y = a;
    // a frond: three tilted blades, drooping outward
    for (let j = 0; j < 3; j++) {
      const b = box(leaf, 0.42 - j * 0.08, 0.03, 1.2, 0, 0, 0, 0, 0);
      b.position.set(0, -j * 0.35, 0.55 + j * 1.05);
      b.rotation.x = 0.15 + j * 0.42;
      f.add(b);
    }
    p.add(f);
  }
  g.add(p);
}

function pine(g: THREE.Group, leaf: Surface, trunk: Surface, x: number, y: number, z: number, h: number) {
  g.add(cyl(trunk, h * 0.03, h * 0.3, x, y, z, 6));
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(h * (0.28 - i * 0.06), h * 0.45, 7));
    c.userData.surface = leaf;
    c.castShadow = true;
    c.position.set(x, y + h * (0.38 + i * 0.2), z);
    g.add(c);
  }
}

/** a mound of terrain for the backdrop */
function hill(s: Surface, x: number, z: number, r: number, h: number, seg = 18) {
  const geo = new THREE.SphereGeometry(1, seg, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const n = 1 + (Math.sin(pos.getX(i) * 7.1 + x) + Math.cos(pos.getZ(i) * 5.3 + z)) * 0.06;
    pos.setXYZ(i, pos.getX(i) * r * n, pos.getY(i) * h * n, pos.getZ(i) * r * n);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo);
  m.userData.surface = s;
  m.receiveShadow = true;
  m.position.set(x, -0.5, z);
  return m;
}

/** a flat-topped desert mesa: a jagged extruded outline with a cap */
function mesa(s: Surface, x: number, z: number, r: number, h: number) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, k = r * (0.75 + rnd() * 0.45);
    pts.push(new THREE.Vector2(Math.cos(a) * k * 1.6, Math.sin(a) * k));
  }
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: h, bevelEnabled: true, bevelThickness: h * 0.12, bevelSize: r * 0.18, bevelSegments: 2, steps: 3 });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo);
  m.userData.surface = s;
  m.position.set(x, -h * 0.05, z);
  return m;
}

/** a power line: wires sagging between pole tops */
function wires(s: Surface, a: THREE.Vector3, b: THREE.Vector3, sag: number) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y -= sag;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.018, 4));
  m.userData.surface = s;
  m.castShadow = true;
  return m;
}

function pole(g: THREE.Group, wood: Surface, metal: Surface, x: number, z: number, ry: number) {
  const p = new THREE.Group();
  p.position.set(x, 0, z);
  p.rotation.y = ry;
  p.add(cyl(wood, 0.13, 9, 0, 0, 0, 8, 0.1));
  p.add(box(wood, 2.4, 0.14, 0.14, 0, 8.2, 0));
  for (const ox of [-1.05, 0, 1.05]) p.add(cyl(metal, 0.05, 0.22, ox, 8.34, 0, 6));
  p.add(cyl(metal, 0.32, 0.9, 0.45, 6.6, 0.2, 10)); // transformer can
  g.add(p);
  return [-1.05, 0, 1.05].map((ox) => new THREE.Vector3(ox, 8.56, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, 0, z)));
}

function stopSign(g: THREE.Group, metal: Surface, face: Surface, x: number, z: number, ry: number) {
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

function streetSign(g: THREE.Group, metal: Surface, a: Surface, b: Surface, x: number, z: number) {
  g.add(cyl(metal, 0.04, 3.1, x, 0.15, z, 8));
  const s1 = panel(a, 1.1, 0.24, x, 3.05, z, 0);
  const s2 = panel(b, 1.1, 0.24, x, 2.8, z, Math.PI / 2);
  const back1 = panel(a, 1.1, 0.24, x, 3.05, z - 0.002, Math.PI);
  const back2 = panel(b, 1.1, 0.24, x - 0.002, 2.8, z, -Math.PI / 2);
  g.add(s1, s2, back1, back2);
}

// ---------------------------------------------------------------- Saltmarsh Point

async function saltmarsh(): Promise<Corner> {
  reseed(11);
  const g = new THREE.Group();
  const S = {
    road: { key: 'sm-road', color: '#55575a', tex: 'asphalt_02', tile: 5, rough: 1 },
    walk: { key: 'sm-walk', color: '#cdc3b4', tex: 'concrete_pavement', tile: 2.2 },
    curb: { key: 'sm-curb', color: '#c2b9ab', tex: 'brushed_concrete', tile: 1.2 },
    paint: { key: 'sm-paint', color: '#f1ede4', rough: 0.7, flat: true },
    yellow: { key: 'sm-yellow', color: '#e6b02e', rough: 0.7, flat: true },
    sand: { key: 'sm-sand', color: '#dcc49a', tex: 'coast_sand_01', tile: 3 },
    clap: { key: 'sm-clap', color: '#86aec2', tex: 'weathered_plank_siding', tile: 2.4, tint: '#d5e6ee' },
    boards: { key: 'sm-boards', color: '#4f86a9', tex: 'blue_painted_planks', tile: 2.4 },
    stucco: { key: 'sm-stucco', color: '#f2cfa8', tex: 'white_stucco', tile: 3, tint: '#f7dcc0' },
    stucco2: { key: 'sm-stucco2', color: '#f3ede2', tex: 'white_stucco', tile: 3, tint: '#fbf6ee' },
    trim: { key: 'sm-trim', color: '#f4f0e8', rough: 0.55 },
    teal: { key: 'sm-teal', color: '#2e6e72', rough: 0.5 },
    tile: { key: 'sm-tile', color: '#b65a3c', tex: 'clay_roof_tiles', tile: 2.2 },
    planks: { key: 'sm-planks', color: '#8b7763', tex: 'weathered_planks', tile: 2.2 },
    glass: { key: 'sm-glass', color: '#2c3b44', glass: true, flat: true, rough: 0.06 },
    lit: interior('sm-lit', '#ffcf8a', '#6a4a2c'),
    water: { key: 'sm-water', color: '#1f5260', water: true, flat: true, rough: 0.06 },
    metal: { key: 'sm-metal', color: '#3b3f43', metal: 0.7, rough: 0.45 },
    white: { key: 'sm-white', color: '#f2f2ee', rough: 0.5 },
    red: { key: 'sm-red', color: '#b5322b', rough: 0.5 },
    rock: { key: 'sm-rock', color: '#7d746a', rough: 0.9 },
    hill: { key: 'sm-hill', color: '#9a9a62', rough: 1 },
    trunk: { key: 'sm-trunk', color: '#8a7056', rough: 0.95 },
    leaf: { key: 'sm-leaf', color: '#5f8a3a', rough: 0.8 },
    hull: { key: 'sm-hull', color: '#e9e6df', rough: 0.4 },
    stop: { key: 'sm-stop', color: '#ffffff', flat: true, map: sign('sm-stop-map', 'STOP', 1, { bg: '#c8102e', fg: '#ffffff' }).map },
  } satisfies Record<string, Surface>;
  const awning = stripes('sm-awning', '#c23a2f', '#f3ece0', 10);
  const awning2 = stripes('sm-awning2', '#2e6e72', '#f3ece0', 8);
  const bait = sign('sm-sign-bait', 'GULL ST. BAIT & TACKLE', 9, { bg: '#f3ead4', fg: '#1f3b4d', border: '#1f3b4d', sub: 'LIVE BAIT · ICE · CHARTERS' });
  const coffee = sign('sm-sign-coffee', 'SALTMARSH COFFEE', 7, { bg: '#20484a', fg: '#f4d7a6' });
  const gull = sign('sm-gull', 'GULL ST', 4.6, { bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff' });
  const pier = sign('sm-pier', 'PIER RD', 4.6, { bg: '#1d6b3e', fg: '#ffffff', border: '#ffffff' });

  g.add(streets({ road: S.road, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 44 }));
  g.add(flat(S.sand, 600, 600, 0, -0.03, -40));

  // the hero corner: a clapboard bait shop, two floors, gabled clay roof
  g.add(building({
    x: -15.1, z: -14.1, w: 13, d: 11, floors: 2, wall: S.clap, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'gable-x', roofS: S.tile,
    facades: [
      { side: 'pz', cols: 4, ground: 'shop', signS: bait, awning, door: 'end', doorS: S.teal, lit: 0.25 },
      { side: 'px', cols: 3, ground: 'shop', door: 'start', doorS: S.teal, lit: 0.3 },
      { side: 'nz', cols: 3 }, { side: 'nx', cols: 2 },
    ],
  }));
  // across Pier Rd: the coffee shop, stucco with a flat roof
  g.add(building({
    x: 14.1, z: -13.9, w: 11, d: 11, floors: 2, wall: S.stucco, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'flat', roofS: S.planks,
    facades: [{ side: 'pz', cols: 3, ground: 'shop', signS: coffee, awning: awning2, door: 'start', doorS: S.teal, lit: 0.4 }, { side: 'nx', cols: 3, lit: 0.2 }],
  }));
  // houses down Pier Rd toward the water, and inland along Gull St
  const row: [number, number, number, number, Surface, 'flat' | 'gable-x' | 'gable-z'][] = [
    [13.6, -27, 10, 9, S.boards, 'gable-z'], [-14.6, -26.5, 11, 8, S.stucco2, 'flat'], [13.6, -37.5, 10, 8, S.stucco2, 'flat'],
    [-14.6, -37, 11, 9, S.stucco, 'gable-z'], [-29.5, -13.6, 11, 10, S.stucco2, 'flat'], [-42, -13.8, 10, 10, S.boards, 'gable-x'],
    [-15.2, 14.2, 12, 10, S.boards, 'gable-z'], [-29.5, 14, 11, 10, S.stucco, 'flat'], [28.6, -14, 11, 10, S.clap, 'gable-x'],
  ];
  for (const [x, z, w, d, wall, roof] of row)
    g.add(building({
      x, z, w, d, floors: 1 + (rnd() > 0.4 ? 1 : 0), wall, trim: S.trim, glass: S.glass, glassLit: S.lit, roof, roofS: S.tile,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 2 + Math.floor(rnd() * 2), lit: 0.15 })),
    }));
  // the seawall at the end of Pier Rd, the harbour beyond
  g.add(box(S.curb, 90, 1.0, 1.2, 0, -0.85, -45.4, 0, 0));
  for (let x = -40; x <= 40; x += 2.5) g.add(cyl(S.white, 0.05, 1.05, x, 0.15, -45.2, 6));
  g.add(box(S.white, 80, 0.06, 0.06, 0, 1.12, -45.2, 0, 0));
  g.add(flat(S.water, 900, 500, 0, -0.65, -296));
  // the pier: planks on posts
  g.add(box(S.planks, 4.2, 0.18, 60, 0, -0.1, -76, 0, 0));
  for (let z = -48; z > -106; z -= 4) for (const x of [-1.9, 1.9]) g.add(cyl(S.trunk, 0.14, 2.2, x, -2, z, 6));
  for (let z = -48; z > -106; z -= 2) for (const x of [-2.05, 2.05]) g.add(cyl(S.trunk, 0.04, 1.0, x, 0.08, z, 5));
  // lighthouse on the breakwater
  g.add(box(S.rock, 50, 1.6, 8, -60, -1.4, -150, 0.35, 0.5));
  const lx = -72, lz = -158;
  for (let i = 0; i < 6; i++) g.add(cyl(i % 2 ? S.red : S.white, 2.1 - i * 0.12, 2.6, lx, 0.2 + i * 2.6, lz, 20, 2.1 - (i + 1) * 0.12));
  g.add(cyl(S.metal, 1.5, 1.6, lx, 15.8, lz, 16));
  g.add(cyl(S.red, 1.7, 0.9, lx, 17.4, lz, 16, 0.2));
  // boats with masts
  for (const [bx, bz, r] of [[18, -70, 0.3], [27, -84, -0.2], [-18, -96, 0.6], [34, -110, 0.1]] as const) {
    const hull = box(S.hull, 2.4, 1.1, 8, bx, -0.9, bz, r, 0.4);
    g.add(hull, cyl(S.white, 0.07, 10, bx, 0.2, bz, 6), box(S.teal, 1.8, 0.5, 2.6, bx, 0.2, bz + 0.8, r, 0.15));
  }
  // headlands
  g.add(hill(S.hill, -330, -260, 160, 45), hill(S.hill, 360, -300, 190, 60), hill(S.hill, -260, 120, 200, 70), hill(S.hill, 300, 160, 220, 55));
  // palms along the sidewalks
  for (const [x, z] of [[7.8, -21], [7.8, -33], [-7.8, -21.5], [-7.8, -34], [-20, 7.8], [-33, 7.8], [20, -7.8], [33, -7.8], [22, 7.8]] as const)
    palm(g, S.trunk, S.leaf, x, z, 6.5 + rnd() * 2.5, 0.08 + rnd() * 0.12);
  streetSign(g, S.metal, gull, pier, 7.6, -7.6);
  stopSign(g, S.metal, S.stop, 7.4, -7.4, Math.PI / 2);
  stopSign(g, S.metal, S.stop, -7.5, -7.6, -Math.PI / 2);
  // bait-shop dressing
  await Promise.all([
    place(g, 'street_lamp_01', 7.9, 0.15, -10.5),
    place(g, 'street_lamp_01', -7.9, 0.15, -20, Math.PI),
    place(g, 'street_lamp_01', 7.9, 0.15, -28),
    place(g, 'fire_hydrant', 7.4, 0.15, -9.2, -Math.PI / 2, 1, clean),
    place(g, 'metal_trash_can', -9.6, 0.15, -6.0, 0, 1, (n) => !n.includes('rust') && !n.includes('lid')),
    place(g, 'wooden_crate_01', -12.2, 0.15, -8.25, 0.1),
    place(g, 'wooden_crate_01', -12.0, 0.5, -8.3, -0.15),
    place(g, 'plastic_crate_01', -13.1, 0.15, -8.1, 0.3),
    place(g, 'lifebuoy', -8.65, 1.6, -11.0, Math.PI / 2),
    place(g, 'painted_wooden_bench', 12.5, 0.15, -7.8, Math.PI),
    place(g, 'Barrel_01', -18.4, 0.15, -8.1),
    place(g, 'water_manhole_cover', 2.2, 0.0, -3.1, 0, 1, (n) => n === 'water_manhole_cover_frame' || n === 'water_manhole_cover'),
    place(g, 'utility_box_01', 13.5, 0.15, 7.9, Math.PI),
  ]);
  bake(g);
  return { group: g, lights: [] };
}

// ---------------------------------------------------------------- Millrace

async function millrace(): Promise<Corner> {
  reseed(23);
  const g = new THREE.Group();
  const S = {
    road: { key: 'mr-road', color: '#3e4043', tex: 'asphalt_02', tile: 5, rough: 0.55 },
    cobble: { key: 'mr-cobble', color: '#6d6862', tex: 'cobblestone_pavement', tile: 1.8, rough: 0.6 },
    walk: { key: 'mr-walk', color: '#8c5c4a', tex: 'brick_pavement_02', tile: 1.6, rough: 0.7 },
    curb: { key: 'mr-curb', color: '#8f8d88', tex: 'brushed_concrete', tile: 1.2 },
    paint: { key: 'mr-paint', color: '#e6e3da', rough: 0.6, flat: true },
    yellow: { key: 'mr-yellow', color: '#d9a92b', rough: 0.6, flat: true },
    brick: { key: 'mr-brick', color: '#8f4a36', tex: 'red_brick_03', tile: 2.2 },
    brick2: { key: 'mr-brick2', color: '#6b3a2e', tex: 'red_brick_03', tile: 2.2, tint: '#a8968e' },
    stone: { key: 'mr-stone', color: '#b5ad9f', tex: 'brushed_concrete', tile: 1.4, tint: '#d8d0c2' },
    iron: { key: 'mr-iron', color: '#463832', tex: 'rusty_metal_02', tile: 1.5, metal: 0.5 },
    black: { key: 'mr-black', color: '#22262a', metal: 0.6, rough: 0.5 },
    slate: { key: 'mr-slate', color: '#4a5056', tex: 'roof_slates_02', tile: 2 },
    shutter: { key: 'mr-shutter', color: '#5c7d71', tex: 'painted_metal_shutter', tile: 1.6, tint: '#9fc0b2' },
    planks: { key: 'mr-planks', color: '#7b6956', tex: 'weathered_planks', tile: 2 },
    glass: { key: 'mr-glass', color: '#283035', glass: true, flat: true, rough: 0.08 },
    lit: interior('mr-lit', '#ffd59a', '#5a3d26'),
    water: { key: 'mr-water', color: '#2c3a33', water: true, flat: true, rough: 0.05 },
    grass: { key: 'mr-grass', color: '#4c5e3a', rough: 1 },
    pine: { key: 'mr-pine', color: '#2f4a33', rough: 0.9 },
    trunk: { key: 'mr-trunk', color: '#4a3a30', rough: 0.95 },
    lamp: { key: 'mr-lamp', color: '#ffe2b0', glow: '#ffd59a', glowI: 6, flat: true },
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

  g.add(streets({ road: S.road, roadZ: S.cobble, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 46, centre: 'dashed' }));
  g.add(flat(S.cobble, 140, 140, 0, -0.03, 0));
  g.add(flat(S.grass, 900, 900, 0, -0.06, 0));
  // tram rails along Kiln St
  for (const z of [-2.9, -1.47]) g.add(box(S.black, 92, 0.03, 0.08, 0, 0, z, 0, 0));

  // the hero corner: a four-storey brick mill with roller doors and a water tower, and at the very corner a
  // three-storey engine house whose blank wall carries the ghost sign
  g.add(building({
    x: -21.9, z: -16.6, w: 13.4, d: 16, floors: 4, floorH: 3.6, groundH: 4.6, wall: S.brick, trim: S.stone, glass: S.glass, glassLit: S.lit,
    roof: 'flat', roofS: S.slate,
    facades: [
      { side: 'pz', cols: 4, winW: 1.5, winH: 2.2, bars: [3, 4], ground: 'blank', lit: 0.12 },
      { side: 'nz', cols: 4, winW: 1.5, winH: 2.2, bars: [3, 4] }, { side: 'nx', cols: 5, winW: 1.5, winH: 2.2, bars: [3, 4] },
    ],
  }));
  g.add(building({
    x: -11.9, z: -16.6, w: 6.6, d: 16, floors: 3, floorH: 3.6, groundH: 4.6, wall: S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit,
    roof: 'flat', roofS: S.slate,
    facades: [{ side: 'pz', cols: 2, winW: 1.3, winH: 2.0, bars: [2, 3], ground: 'blank', door: 'mid', doorS: S.black, lit: 0.3 }, { side: 'px', cols: 0 }],
  }));
  const mz = -16.6 + 8; // the mill's +z face
  for (const sx of [-25.4, -19.2]) {
    g.add(box(S.shutter, 3.4, 3.6, 0.12, sx, 0, mz + 0.06));
    g.add(box(S.stone, 3.9, 0.35, 0.3, sx, 3.6, mz + 0.12));
    g.add(bulb(S.lamp, sx, 3.15, mz + 1.05, 0.1));
  }
  const ghostSign = panel(ghost, 13, 3.25, -8.588, 7.4, -16.6, Math.PI / 2);
  g.add(ghostSign);
  // loading dock in front of the doors
  g.add(box(S.planks, 10, 1.0, 1.8, -22.3, 0, mz + 0.95, 0, 0));
  // water tower on the roof
  const roofY = 4.6 + 3.6 * 3 + 0.9, tx = -25, tz = -20;
  for (const [ox, oz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) g.add(box(S.iron, 0.18, 4.2, 0.18, tx + ox, roofY - 0.9, tz + oz, 0, 0));
  g.add(cyl(S.planks, 2.2, 3.6, tx, roofY + 3.3, tz, 20));
  for (let k = 0; k < 4; k++) g.add(cyl(S.iron, 2.24, 0.08, tx, roofY + 3.5 + k * 0.95, tz, 20));
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.6, 20));
  cone.userData.surface = S.slate;
  cone.position.set(tx, roofY + 7.7, tz);
  cone.castShadow = true;
  g.add(cone);
  // the smokestack
  g.add(cyl(S.brick2, 1.6, 30, -34, 0, -34, 16, 1.1), cyl(S.stone, 1.25, 0.8, -34, 29.6, -34, 16));
  // across Race Ln: the diner in a three-storey brick row
  g.add(building({
    x: 15.6, z: -14.6, w: 13, d: 12, floors: 3, wall: S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.slate,
    facades: [{ side: 'pz', cols: 4, ground: 'shop', signS: diner, door: 'mid', doorS: S.black, lit: 0.45 }, { side: 'nx', cols: 4, lit: 0.3 }],
  }));
  // the mill race: a stone channel along Kiln St on the near side, an iron railing, a footbridge
  const rz0 = 9.1, rz1 = 14.2;
  const rl = 52, rx = -8.6 - rl / 2;
  g.add(box(S.stone, rl, 0.8, 0.5, rx, -0.65, rz0 + 0.25, 0, 0));
  g.add(box(S.stone, rl, 0.8, 0.5, rx, -0.65, rz1 - 0.25, 0, 0));
  g.add(box(S.stone, 0.5, 0.8, rz1 - rz0, -8.85, -0.65, (rz0 + rz1) / 2, 0, 0));
  g.add(box(S.stone, rl, 0.1, rz1 - rz0, rx, -1.9, (rz0 + rz1) / 2, 0, 0));
  g.add(flat(S.water, rl, rz1 - rz0 - 1, rx, -0.9, (rz0 + rz1) / 2));
  for (let x = -60; x <= -9; x += 1.6) g.add(box(S.black, 0.05, 1.05, 0.05, x, 0.15, rz0 + 0.3, 0, 0));
  g.add(box(S.black, 51, 0.06, 0.08, -34.5, 1.16, rz0 + 0.3, 0, 0));
  g.add(box(S.iron, 2.2, 0.16, rz1 - rz0 + 1.2, -22, 0.1, (rz0 + rz1) / 2, 0, 0));
  // beyond the race: a warehouse; and a low row behind the camera
  g.add(building({
    x: -20, z: 22.5, w: 22, d: 14, floors: 3, floorH: 3.6, wall: S.brick, trim: S.stone, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.slate,
    facades: (['px', 'nz', 'pz', 'nx'] as const).map((side) => ({ side, cols: 5, winW: 1.4, winH: 2, bars: [2, 3] as [number, number], lit: 0.1 })),
  }));
  for (const [x, z, w, d, f] of [[14.5, 15, 11, 12, 2], [29, -15, 12, 12, 3], [-41, -15, 14, 14, 3], [15, -31, 13, 12, 3], [-17, -38, 16, 10, 2]] as const)
    g.add(building({
      x, z, w, d, floors: f, wall: rnd() > 0.5 ? S.brick : S.brick2, trim: S.stone, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.slate,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 3 + Math.floor(rnd() * 2), lit: 0.15 })),
    }));
  // pine hills all round, in the mist
  const hills = new THREE.Group();
  for (const [x, z, r, h] of [[-160, -220, 170, 70], [120, -260, 200, 90], [260, -40, 160, 60], [-260, 60, 180, 80], [40, 260, 220, 70], [-40, -380, 260, 120]] as const) {
    hills.add(hill(S.grass, x, z, r, h));
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2, k = Math.sqrt(rnd()) * r * 0.85;
      const px = x + Math.cos(a) * k, pz = z + Math.sin(a) * k;
      const t = 1 - (k / r) ** 2;
      pine(hills, S.pine, S.trunk, px, h * Math.sqrt(Math.max(0, t)) - 1.2, pz, 10 + rnd() * 8);
    }
  }
  g.add(hills);
  streetSign(g, S.black, kiln, race, 7.6, -7.6);
  stopSign(g, S.black, S.stop, 7.4, -7.4, Math.PI / 2);
  const lamps: V3[] = [[7.9, 5.6, -10.5], [-7.9, 5.6, -24], [7.9, 5.6, -24], [-24, 5.6, 7.9]];
  await Promise.all([
    ...lamps.map(([x, , z]) => place(g, 'street_lamp_01', x, 0.15, z, x > 0 ? Math.PI : 0)),
    place(g, 'modular_fire_escape', -21.4, 4.3, mz + 0.62, 0, 1),
    place(g, 'hanging_industrial_lamp', -25.4, 3.2, mz + 1.05),
    place(g, 'hanging_industrial_lamp', -19.2, 3.2, mz + 1.05),
    place(g, 'fire_hydrant', 7.4, 0.15, -9.6, -Math.PI / 2, 1, aged),
    place(g, 'Barrel_01', -26.6, 1.0, mz + 1.2),
    place(g, 'barrel_03', -25.9, 1.0, mz + 1.0, 0.6),
    place(g, 'wooden_crate_01', -17.9, 1.0, mz + 1.1, 0.2),
    place(g, 'wooden_crate_01', -18.1, 1.34, mz + 1.15, -0.25),
    place(g, 'concrete_road_barrier', -9.2, 0.15, 9.0, Math.PI / 2),
    place(g, 'trashbag', -9.4, 0.15, -9.9, 0.4),
    place(g, 'trashbag', -9.9, 0.15, -9.4, 1.4),
    place(g, 'metal_trash_can', 9.2, 0.15, -9.5, 0, 1, aged),
    place(g, 'water_manhole_cover', -2.4, 0.0, 2.6, 0.4, 1, (n) => n.startsWith('water_manhole')),
    place(g, 'exterior_aircon_unit', 9.4, 6.2, -12.0, Math.PI / 2, 1, (n) => n === 'exterior_aircon_unit_rusted'),
  ]);
  bake(g);
  return {
    group: g,
    lights: [
      ...lamps.map(([x, y, z]) => ({ pos: [x, y, z] as V3, color: '#ffd9a0', i: 18, dist: 16 })),
      { pos: [-22.3, 3.2, mz + 1.3], color: '#ffcf8a', i: 14, dist: 10 },
      { pos: [15.6, 3.4, -7.6], color: '#ff5a45', i: 10, dist: 9 },
    ],
  };
}

// ---------------------------------------------------------------- Dry Wash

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
    ground: { key: 'dw-ground', color: '#b4744f', tex: 'cracked_red_ground', tile: 5 },
    block: { key: 'dw-block', color: '#cbb9a3', tex: 'concrete_block_wall', tile: 2.4, tint: '#f2e2cd' },
    adobe: { key: 'dw-adobe', color: '#d49a73', tex: 'clay_plaster', tile: 3, tint: '#f0bf98' },
    tin: { key: 'dw-tin', color: '#8b6b56', tex: 'rusty_corrugated_iron', tile: 2 },
    trim: { key: 'dw-trim', color: '#eee3d2', rough: 0.6 },
    teal: { key: 'dw-teal', color: '#2a7a7b', rough: 0.45 },
    red: { key: 'dw-red', color: '#b4362c', rough: 0.4 },
    glass: { key: 'dw-glass', color: '#2a3036', glass: true, flat: true, rough: 0.06 },
    lit: interior('dw-lit', '#ffc78a', '#5c3a2a'),
    metal: { key: 'dw-metal', color: '#3c3f43', metal: 0.7, rough: 0.45 },
    wood: { key: 'dw-wood', color: '#5e4a3c', rough: 0.95 },
    wire: { key: 'dw-wire', color: '#1c1c1e', rough: 0.6 },
    mesa: { key: 'dw-mesa', color: '#a5583a', rough: 1 },
    canopyLight: { key: 'dw-canopy-light', color: '#ffffff', glow: '#fff6e8', glowI: 5, flat: true },
    lamp: { key: 'dw-lamp', color: '#ffe0b0', glow: '#ffcf96', glowI: 6, flat: true },
    stop: { key: 'dw-stop', color: '#ffffff', flat: true, map: sign('dw-stop-map', 'STOP', 1, { bg: '#c8102e', fg: '#ffffff' }).map },
    screen: { key: 'dw-screen', color: '#7cf0c8', glow: '#7cf0c8', glowI: 1.5, flat: true },
  } satisfies Record<string, Surface>;
  const motel = sign('dw-motel', 'MOTEL', 2.6, { bg: '#16121c', fg: '#ff5fa2', neon: true, border: '#5fd6ff', font: 'Georgia, "Times New Roman", serif', weight: 700 });
  const route9 = sign('dw-route9', 'ROUTE 9', 3, { bg: '#16121c', fg: '#5fd6ff', neon: true });
  const vacancy = sign('dw-vacancy', 'VACANCY', 3.4, { bg: '#120f14', fg: '#ff4a3d', neon: true });
  const office = sign('dw-office', 'OFFICE · ICE · COLOR TV', 7, { bg: '#f1e3cf', fg: '#7b2d26', border: '#7b2d26' });
  const fuel = sign('dw-fuel', 'DRY WASH FUEL', 6, { bg: '#b4362c', fg: '#fff3e0' });
  const price = sign('dw-price', 'GAS 3.89', 2.4, { bg: '#121212', fg: '#ffd060', neon: true, sub: 'DIESEL 4.19' });
  const r9 = sign('dw-r9', 'ROUTE 9', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const wash = sign('dw-wash', 'WASH RD', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });

  g.add(streets({ road: S.road, walk: S.walk, curb: S.curb, paint: S.paint, yellow: S.yellow, len: 60, noWalk: ['-+', '++', '--'], sw: 3 }));
  g.add(flat(S.ground, 1400, 1400, 0, -0.03, 0));
  // the motel lot (asphalt in front of the office and rooms)
  g.add(flat(S.lot, 44, 9.5, -27, 0.004, -9.8));
  for (let x = -12; x > -46; x -= 3.2) g.add(flat(S.paint, 0.12, 5, x, 0.012, -11.8));

  // the hero corner: the motel office (adobe) and a block wing of rooms
  g.add(building({
    x: -13.6, z: -19.6, w: 9, d: 8, floors: 1, groundH: 3.8, wall: S.adobe, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.trim,
    facades: [{ side: 'pz', cols: 2, ground: 'shop', signS: office, door: 'start', doorS: S.teal, lit: 1 }, { side: 'px', cols: 2, lit: 0.8 }],
  }));
  g.add(building({
    x: -32, z: -20.1, w: 28, d: 7, floors: 1, groundH: 3.2, wall: S.block, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.tin,
    facades: [{ side: 'pz', cols: 0, ground: 'blank' }, { side: 'nz', cols: 6 }, { side: 'nx', cols: 1 }],
  }));
  // rooms: teal doors, numbers, small windows, aircon units
  for (let i = 0; i < 6; i++) {
    const x = -20.6 - i * 4.4, zf = -20.1 + 3.5;
    g.add(box(S.teal, 1.0, 2.15, 0.08, x, 0.35, zf + 0.04));
    g.add(panel(sign(`dw-room-${i}`, `${i + 1}`, 1, { bg: '#eee3d2', fg: '#2a7a7b' }), 0.24, 0.24, x, 2.25, zf + 0.09));
    g.add(panel(rnd() > 0.5 ? S.lit : S.glass, 1.3, 1.0, x + 1.55, 1.8, zf + 0.02));
  }
  // covered walk on steel posts
  g.add(box(S.tin, 28, 0.12, 2.6, -32, 3.0, -15.3, 0, 0));
  for (let x = -18.5; x > -46.5; x -= 4.4) g.add(cyl(S.metal, 0.06, 3.0, x, 0, -14.2, 8));
  // the pole sign at the corner
  const sx = -8.8, sz = -9.2;
  for (const ox of [-1.1, 1.1]) g.add(cyl(S.metal, 0.14, 9.5, sx + ox, 0, sz, 10));
  g.add(box(S.red, 3.6, 1.6, 0.4, sx, 7.6, sz, 0, 0.08));
  g.add(panel(route9, 3.3, 1.2, sx, 8.4, sz + 0.21), panel(route9, 3.3, 1.2, sx, 8.4, sz - 0.21, Math.PI));
  g.add(box(S.metal, 4.8, 2.0, 0.45, sx, 5.4, sz, 0, 0.05));
  g.add(panel(motel, 4.5, 1.75, sx, 6.4, sz + 0.235), panel(motel, 4.5, 1.75, sx, 6.4, sz - 0.235, Math.PI));
  // the VACANCY box hangs in front of the poles, so they don't cut its letters
  g.add(box(S.metal, 2.9, 0.95, 0.3, sx, 4.275, sz, 0, 0.04));
  g.add(panel(vacancy, 2.8, 0.8, sx, 4.75, sz + 0.16), panel(vacancy, 2.8, 0.8, sx, 4.75, sz - 0.16, Math.PI));
  // across Wash Rd: the gas station, canopy lit from beneath
  const gx = 17, gz = -17;
  g.add(flat(S.lot, 26, 20, gx + 2, 0.004, gz - 1));
  g.add(box(S.trim, 13, 0.9, 9, gx, 4.6, gz, 0, 0.04));
  g.add(box(S.red, 13.1, 0.36, 9.1, gx, 5.0, gz, 0, 0.02));
  const under = flat(S.canopyLight, 12.4, 8.4, gx, 4.59, gz);
  under.rotation.x = Math.PI; // faces down
  g.add(under);
  for (const [ox, oz] of [[-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5]]) g.add(box(S.trim, 0.45, 4.6, 0.45, gx + ox, 0, gz + oz));
  for (const ox of [-3, 3]) {
    g.add(box(S.curb, 1.2, 0.18, 4.2, gx + ox, 0, gz, 0, 0.05));
    g.add(box(S.red, 0.7, 1.7, 0.5, gx + ox, 0.18, gz - 0.9, 0, 0.06));
    g.add(box(S.trim, 0.7, 0.35, 0.52, gx + ox, 1.88, gz - 0.9, 0, 0.06));
    g.add(panel(S.screen, 0.36, 0.22, gx + ox, 1.5, gz - 0.9 + 0.26));
    g.add(panel(S.screen, 0.36, 0.22, gx + ox, 1.5, gz - 0.9 - 0.26, Math.PI));
  }
  g.add(building({
    x: gx + 5, z: gz - 11, w: 10, d: 6, floors: 1, groundH: 3.6, wall: S.block, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: 'flat', roofS: S.tin,
    facades: [{ side: 'pz', cols: 2, ground: 'shop', signS: fuel, door: 'mid', doorS: S.metal, lit: 1 }],
  }));
  g.add(cyl(S.metal, 0.12, 6, 8.8, 0, -24, 8), box(S.metal, 2.6, 1.6, 0.25, 8.8, 5.2, -24, 0, 0));
  g.add(panel(price, 2.4, 1.4, 8.8, 6.0, -23.87));
  // a tin shed and junk on the desert lot across Route 9
  g.add(building({ x: -19, z: 17, w: 8, d: 6, floors: 1, groundH: 3.2, wall: S.tin, trim: S.wood, glass: S.glass, roof: 'gable-z', roofS: S.tin, facades: [{ side: 'px', cols: 0, ground: 'blank', door: 'mid', doorS: S.wood }] }));
  // power poles along Route 9 and Wash Rd, wired up
  const runs: THREE.Vector3[][] = [];
  for (let x = -100; x <= 100; x += 28) runs.push(pole(g, S.wood, S.metal, x, -8.9, 0));
  for (let i = 0; i < runs.length - 1; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, runs[i][k], runs[i + 1][k], 0.9));
  const zr: THREE.Vector3[][] = [];
  for (let z = 14; z <= 120; z += 28) zr.push(pole(g, S.wood, S.metal, 8.4, z, Math.PI / 2));
  for (let i = 0; i < zr.length - 1; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, zr[i][k], zr[i + 1][k], 0.9));
  // mesas on the horizon
  for (const [x, z, r, h] of [[-420, -380, 90, 70], [-150, -520, 120, 95], [260, -470, 100, 80], [520, -150, 110, 60], [-560, 80, 130, 85], [300, 420, 140, 70], [-200, 480, 100, 90]] as const)
    g.add(mesa(S.mesa, x, z, r, h));
  streetSign(g, S.metal, r9, wash, 7.4, -7.4);
  stopSign(g, S.metal, S.stop, 7.2, -7.2, Math.PI / 2);
  // the corner's street lights (on at dusk)
  const lampsAt: V3[] = [[7.6, 5.4, -10.5], [-7.6, 5.4, -7.6], [7.6, 5.4, -30]];
  for (const [x, , z] of lampsAt) g.add(bulb(S.lamp, x + (x > 0 ? -0.05 : 0.05), 3.72, z, 0.09));
  await Promise.all([
    ...lampsAt.map(([x, , z]) => place(g, 'street_lamp_01', x, x > 0 && z < 0 ? 0.15 : 0, z, x > 0 ? Math.PI : 0)),
    place(g, 'quiver_tree_01', -16, 0, 9.5, 0.4, 1.6),
    place(g, 'quiver_tree_01', -27, 0, 12, 2.1, 1.25),
    place(g, 'quiver_tree_01', 14, 0, 14, 1.2, 1.4),
    place(g, 'namaqualand_boulder_02', -11.5, 0, 12.5, 0.8, 1.2),
    place(g, 'namaqualand_boulder_02', 21, 0, 9.5, 2.2, 0.9),
    place(g, 'old_tyre', -13.4, 0.3, 14.6, 0.3),
    place(g, 'old_tyre', -14.1, 0.0, 14.1, 1.9, 1, () => true).then((t) => { t.rotation.x = Math.PI / 2; t.position.y = 0.08; }),
    place(g, 'propane_tank', 23.5, 0, -24.6),
    place(g, 'propane_tank', 24.0, 0, -24.4, 0.5),
    place(g, 'metal_jerrycan', 12.1, 0.18, -18.0, 0.3),
    place(g, 'exterior_aircon_unit', -24.9, 2.6, -16.3, 0, 0.7, (n) => n === 'exterior_aircon_unit'),
    place(g, 'exterior_aircon_unit', -38.1, 2.6, -16.3, 0, 0.7, (n) => n === 'exterior_aircon_unit_rusted'),
    place(g, 'metal_trash_can', -11.8, 0, -14.6, 0, 1, aged),
    place(g, 'utility_box_01', 9.0, 0.15, -9.0, -Math.PI / 2),
  ]);
  bake(g);
  return {
    group: g,
    lights: [
      { pos: [gx, 4.2, gz], color: '#fff3e0', i: 60, dist: 18 },
      { pos: [sx, 5.6, sz + 1.2], color: '#ff5fa2', i: 22, dist: 12 },
      { pos: [-24, 2.7, -15.6], color: '#ffcf96', i: 10, dist: 10 },
      ...lampsAt.map(([x, , z]) => ({ pos: [x, 3.6, z] as V3, color: '#ffcf96', i: 14, dist: 14 })),
    ],
  };
}

// ---------------------------------------------------------------- the districts

export const DISTRICTS: Record<DistrictId, District> = {
  saltmarsh: {
    id: 'saltmarsh', name: 'Saltmarsh Point', where: 'Gull St & Pier Rd, golden hour',
    sky: 'evening_road_01_puresky',
    sun: { az: 72, el: 13, color: '#ffb36b', i: 4.2 },
    hemi: ['#bcd3ff', '#7a6248', 0.35], env: 0.7, fog: ['#e2b98f', 0.0035], exposure: 1.0,
    paint: { top: '#5f8fc9', horizon: '#ffc58a', glow: '#ffe4b8', ink: '#22202a' },
    cast: {
      foxes: [
        { id: 4804, x: -7.1, z: -6.7, ry: 0.55, pose: 'hips' },
        { id: 1165, x: -8.5, z: -7.4, ry: 1.3 },
        { id: 77, x: -6.4, z: -8.2, ry: -0.2, pose: 'wave' },
      ],
      parked: [{ bike: 'vespa', x: -11.6, z: -4.2, ry: 0.6 }, { bike: 'scrambler', x: -14.4, z: -4.1, ry: 0.5 }],
      rider: { bike: 'chopper', fox: 911, from: [44, -2.4], to: [-44, -2.4], speed: 7 },
    },
    shots: {
      hero: { pos: [0.5, 1.55, 1.5], look: [-9, 2.6, -8], fov: 40, ride: 0.585 },
      phone: { pos: [-2.5, 1.5, -1.0], look: [-8.5, 2.6, -8.5], fov: 62, ride: 0.73 },
      wide: { pos: [20, 11, 18], look: [-6, 1.5, -12], fov: 50 },
    },
    build: saltmarsh,
  },
  millrace: {
    id: 'millrace', name: 'Millrace', where: 'Kiln St & Race Ln, misty morning',
    sky: 'kloofendal_28d_misty_puresky',
    sun: { az: 35, el: 24, color: '#ffe6cc', i: 1.8 },
    hemi: ['#c5d1dc', '#4a463e', 0.6], env: 0.9, fog: ['#b8bcb4', 0.012], exposure: 1.05,
    paint: { top: '#9fb0bd', horizon: '#dfe1d8', glow: '#f3efe2', ink: '#1d2124' },
    cast: {
      foxes: [
        { id: 3930, x: -9.2, z: -6.6, ry: 0.4, pose: 'point' },
        { id: 5150, x: -10.9, z: -7.1, ry: 0.9, pose: 'hips' },
        { id: 2650, x: -12.8, z: -6.9, ry: 0.3 },
      ],
      parked: [{ bike: 'steampunk', x: -16.2, z: -4.2, ry: 0.6 }, { bike: 'hog', x: -19.2, z: -4.1, ry: 0.5, rider: 2177 }],
      rider: { bike: 'dirt_bike', fox: 1, from: [46, -2.4], to: [-46, -2.4], speed: 8 },
    },
    shots: {
      hero: { pos: [-1, 1.6, 1.5], look: [-12.5, 3.4, -8.5], fov: 42, ride: 0.66 },
      phone: { pos: [-4.5, 1.5, -1.0], look: [-12, 3.4, -8.5], fov: 62, ride: 0.75 },
      wide: { pos: [18, 13, 20], look: [-12, 4, -12], fov: 52 },
    },
    build: millrace,
  },
  drywash: {
    id: 'drywash', name: 'Dry Wash', where: 'Route 9 & Wash Rd, dusk',
    sky: 'qwantani_dusk_2_puresky',
    sun: { az: 112, el: 4, color: '#ff8a5c', i: 2.2 },
    hemi: ['#a99ad8', '#6a4434', 0.55], env: 0.9, fog: ['#b293a2', 0.0028], exposure: 1.15,
    paint: { top: '#3d3f7a', horizon: '#f39a7a', glow: '#ffc79a', ink: '#1b1622' },
    cast: {
      foxes: [
        { id: 2177, x: -11.0, z: -6.9, ry: 0.6, pose: 'hips' },
        { id: 3930, x: -12.6, z: -7.6, ry: 1.2 },
        { id: 5150, x: -9.9, z: -6.3, ry: -0.1, pose: 'point' },
      ],
      parked: [{ bike: 'hog', x: -15.4, z: -10.2, ry: 0.15 }, { bike: 'lowrider', x: -18.6, z: -10.3, ry: 0.1, rider: 77 }],
      rider: { bike: 'tron', fox: 4804, from: [60, -2.4], to: [-60, -2.4], speed: 10 },
    },
    shots: {
      hero: { pos: [-1, 1.55, 2], look: [-13, 4.2, -9], fov: 44, ride: 0.62 },
      phone: { pos: [-5, 1.5, -1.5], look: [-11.5, 2.8, -7.5], fov: 62, ride: 0.75 },
      wide: { pos: [20, 12, 22], look: [-10, 2, -12], fov: 52 },
    },
    build: drywash,
  },
};

export const resetLook = (round: number) => { LOOK.round = round; };
