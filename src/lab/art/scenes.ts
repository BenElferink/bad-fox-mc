// The county tour: seven more places in Redtail County (data/county/county.json), built like the corners so every
// style renders them: the Bad Fox MC clubhouse at Three Forks, the Container Docks and the Marsh Causeway at Saltmarsh
// Point, the Iron Bridge over the Tallow River and Pine Ridge above Redtail Dam at Millrace, Route 9 between the Twin
// Mesas and the Old Mine in Dry Wash. Each borrows its district's light, so the camera looks away from the sun.
import * as THREE from 'three/webgpu';
import {
  DISTRICTS, aged, blob, clean, interior, lamp, place, pole, railing, streetSign, wires, type Corner, type District, type V3,
} from './corners';
import { box, building, bake, canvasTex, cyl, flat, panel, reseed, rnd, sign, type Surface } from './kit';
import { fbm, firTex, leafTex, noise, pines, ramp, saguaro, agave, bush, smooth, terrain, trees } from './nature';
import type { StyleId } from './styles';

export type SceneId = 'forks' | 'docks' | 'causeway' | 'ironbridge' | 'pineridge' | 'route9' | 'oldmine';

const real = (st: StyleId) => st === 'grit' || st === 'sunlit';

/** a straight member from a to b, t × t2 in section (girders, truss members, legs) */
function beam(s: Surface, a: V3, b: V3, t = 0.3, t2 = t) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const m = new THREE.Mesh(new THREE.BoxGeometry(t, t2, va.distanceTo(vb)));
  m.position.copy(va).lerp(vb, 0.5);
  m.lookAt(vb);
  m.userData.surface = s;
  m.castShadow = !s.flat;
  m.receiveShadow = true;
  return m;
}

/** a two-lane road along local z, centred on (x, z), turned ry: asphalt, white edge lines, a yellow centre */
function road(g: THREE.Group, S: { road: Surface; paint: Surface; yellow: Surface }, len: number, x = 0, z = 0, ry = 0, centre: 'double' | 'dashed' = 'double', y = 0) {
  const r = new THREE.Group();
  r.position.set(x, y, z);
  r.rotation.y = ry;
  r.add(flat(S.road, 7.6, len, 0, 0, 0));
  for (const s of [-1, 1]) r.add(flat(S.paint, 0.13, len, s * 3.55, 0.012, 0));
  if (centre === 'double') for (const s of [-1, 1]) r.add(flat(S.yellow, 0.11, len, s * 0.1, 0.012, 0));
  else for (let k = -len / 2 + 2; k < len / 2; k += 12) r.add(flat(S.yellow, 0.12, 4, 0, 0.012, k));
  g.add(r);
}

/** container corrugation: the box's colour with vertical ribs, a little rust and grime (1 m per repeat) */
function ribs(key: string, color: string): Surface {
  const map = canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = (i / 4) * w;
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(x, 0, w * 0.06, h);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(x + w * 0.12, 0, w * 0.05, h);
    }
    for (let i = 0; i < 6; i++) {
      c.fillStyle = `rgba(90,50,30,${0.08 + rnd() * 0.12})`;
      c.fillRect(rnd() * w, rnd() * h * 0.6, 2 + rnd() * 3, h * (0.2 + rnd() * 0.5));
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { key, color: '#ffffff', map, rough: 0.6 };
}

/** firs for Grit and Sunlit, stylised cone pines for Ink and Toy */
function forest(g: THREE.Group, st: StyleId, key: string, at: [number, number, number, number][], trunk: Surface, shadows = false) {
  if (!at.length) return;
  if (real(st)) g.add(trees('fir', firTex(`${key}-fir`, '#5b7a4c', '#24361f'), trunk, at, shadows));
  else g.add(pines({ key: `${key}-pine`, color: '#3f6b3a', rough: 0.9, veg: true }, trunk, at, shadows));
}
function oaks(g: THREE.Group, st: StyleId, key: string, at: [number, number, number, number][], trunk: Surface) {
  if (!at.length) return;
  if (real(st)) g.add(trees('broad', leafTex(`${key}-leaf`, '#7d9450', '#3d5426'), trunk, at, true));
  else for (const [x, y, z, h] of at) g.add(bushTree(key, x, y, z, h));
}
/** a round-crowned tree out of the kit, for the flat styles */
function bushTree(key: string, x: number, y: number, z: number, h: number) {
  const t = new THREE.Group();
  t.add(cyl({ key: `${key}-oak-trunk`, color: '#5a4636', rough: 0.95 }, 0.25, h * 0.45, x, y, z, 8, 0.18));
  t.add(bush({ key: `${key}-oak-crown`, color: '#5f8a3e', rough: 0.85, veg: true }, x, y + h * 0.62, z, h * 0.32, 0.8));
  return t;
}

/** a warning or place sign on two posts, its face toward +z of ry */
function postSign(g: THREE.Group, post: Surface, face: Surface, w: number, h: number, x: number, z: number, ry: number, lift = 1.4, y = 0) {
  const s = new THREE.Group();
  s.position.set(x, y, z);
  s.rotation.y = ry;
  for (const o of [-w * 0.32, w * 0.32]) s.add(box(post, 0.12, lift + h, 0.12, o, 0, -0.08, 0, 0));
  s.add(box(post, w + 0.1, h + 0.1, 0.06, 0, lift - 0.05, -0.04, 0, 0));
  s.add(panel(face, w, h, 0, lift + h / 2, 0.0, 0));
  g.add(s);
}

/** desert light, borrowed from the Dry Wash corner */
const light = (id: 'saltmarsh' | 'millrace' | 'drywash') => {
  const d = DISTRICTS[id];
  return { sky: d.sky, skyTurn: d.skyTurn, sun: d.sun, hemi: d.hemi, env: d.env, fog: d.fog, exposure: d.exposure, paint: d.paint };
};

// ---------------------------------------------------------------- Three Forks: the clubhouse

async function forks(st: StyleId): Promise<Corner> {
  reseed(51);
  const g = new THREE.Group();
  const S = {
    road: { key: 'tf-road', color: '#45474a', tex: 'asphalt_02', tile: 5, rough: 0.55 },
    lot: { key: 'tf-lot', color: '#5e5a55', tex: 'worn_asphalt', tile: 5, tint: '#d9d0c6' },
    gravel: { key: 'tf-gravel', color: '#9a8a74', tex: 'river_small_rocks', tile: 2.5, tint: '#d8c8b0' },
    paint: { key: 'tf-paint', color: '#ece8de', rough: 0.7, flat: true },
    yellow: { key: 'tf-yellow', color: '#dfa92a', rough: 0.7, flat: true },
    land: { key: 'tf-land', color: '#ffffff', vcol: true, rough: 1 },
    board: { key: 'tf-board', color: '#6f5a48', tex: 'weathered_plank_siding', tile: 2.4, tint: '#b89a80', grime: 0.4 },
    block: { key: 'tf-block', color: '#c4bcb0', tex: 'concrete_block_wall', tile: 2.4, tint: '#f0e8dc', grime: 0.4 },
    tin: { key: 'tf-tin', color: '#7d6555', tex: 'rusty_corrugated_iron', tile: 2 },
    trim: { key: 'tf-trim', color: '#2b2622', rough: 0.6 },
    glass: { key: 'tf-glass', color: '#22272c', glass: true, flat: true, rough: 0.06 },
    lit: interior('tf-lit', '#ffc27a', '#4a2c1e'),
    red: { key: 'tf-red', color: '#9e2a22', rough: 0.5 },
    metal: { key: 'tf-metal', color: '#3a3d40', metal: 0.7, rough: 0.45 },
    wood: { key: 'tf-wood', color: '#5e4a3c', rough: 0.95 },
    wire: { key: 'tf-wire', color: '#1c1c1e', rough: 0.6 },
    trunk: { key: 'tf-trunk', color: '#4f3f31', rough: 0.95 },
    bulb: { key: 'tf-bulb', color: '#ffe2b0', glow: '#ffcf96', glowI: 3, flat: true },
    oil: blob('tf-oil', 'rgba(10,8,6,0.35)'),
  } satisfies Record<string, Surface>;
  const club = sign('tf-club', 'BAD FOX MC', 3.6, { bg: '#16120f', fg: '#f26a1b', border: '#f26a1b', sub: 'THREE FORKS · EST. 2021' });
  const pole9 = sign('tf-r9', 'ROUTE 9', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const forksRd = sign('tf-forks', 'FORKS RD', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });
  const members = sign('tf-members', 'MEMBERS ONLY', 3.2, { bg: '#e9e2d4', fg: '#7a1c16', border: '#7a1c16' });

  // Route 9 along x in front, Forks Rd running off north at the T
  road(g, S, 900, 0, 6, Math.PI / 2);
  road(g, S, 400, -40, -196, 0);
  g.add(flat(S.gravel, 140, 70, -8, -0.02, -18));
  g.add(flat(S.lot, 34, 13, -4, 0.006, -4.5));
  const hills = (x: number, z: number) => {
    const r = Math.hypot(x + 8, z + 18);
    return smooth(70, 160, r) * (14 + 26 * (fbm(x * 0.006, z * 0.006, 4) * 0.5 + 0.5)) + smooth(55, 120, r) * fbm(x * 0.03, z * 0.03, 3) * 2.5 - 0.06;
  };
  g.add(terrain(S.land, {
    x: 0, z: 0, size: 1400, cells: 280, height: (x, z) => (Math.abs(z - 6) < 9 || (Math.abs(x + 40) < 9 && z < 6) ? Math.min(-0.06, hills(x, z)) : hills(x, z)),
    paint: (x, z, _y, slope) => {
      const n = noise(x * 0.05, z * 0.05) * 0.5 + 0.5;
      const grass = ramp([[0, '#8d8a4a'], [0.5, '#a59c5a'], [1, '#6f7a3c']])(n); // summer grass, gold and green
      return grass.lerp(new THREE.Color('#7a6a52'), smooth(0.4, 0.7, slope));
    },
  }));
  // the clubhouse: a timber roadhouse with a block workshop on its flank
  g.add(building({
    x: -4, z: -16, w: 20, d: 10, floors: 1, groundH: 4.2, base: 0.2, wall: S.board, trim: S.trim, glass: S.glass, glassLit: S.lit,
    roof: 'gable-x', roofS: S.tin, pipe: S.metal,
    facades: [{ side: 'pz', cols: 4, ground: 'shop', door: 'mid', doorS: S.red, lit: 0.6 }, { side: 'px', cols: 2, lit: 0.4 }, { side: 'nx', cols: 1 }],
  }));
  g.add(building({
    x: 14.5, z: -17, w: 10, d: 12, floors: 1, groundH: 4.8, base: 0.2, wall: S.block, trim: S.trim, glass: S.glass,
    roof: 'flat', facades: [{ side: 'pz', cols: 2, door: 'mid', doorS: S.metal, lit: 0.3 }, { side: 'px', cols: 2 }, { side: 'nx', cols: 2 }],
  }));
  // a roadhouse false front rising past the eave, the club's sign on it
  g.add(box(S.board, 20.8, 3.0, 0.3, -4, 3.2, -10.75, 0, 0), box(S.trim, 21, 0.16, 0.42, -4, 6.2, -10.75, 0, 0));
  g.add(box(S.trim, 7.9, 2.3, 0.08, -4, 3.6, -10.57, 0, 0), panel(club, 7.6, 2.11, -4, 4.75, -10.52, 0));
  postSign(g, S.metal, members, 1.6, 0.5, 9.6, -10.6, 0, 1.0);
  // the pole sign at the lot entrance
  g.add(cyl(S.metal, 0.14, 7.2, 13.5, 0, 0.6, 10), cyl(S.metal, 0.14, 7.2, 17.3, 0, 0.6, 10));
  g.add(box(S.trim, 4.4, 1.3, 0.24, 15.4, 5.8, 0.6, 0, 0));
  g.add(panel(club, 4.2, 1.16, 15.4, 6.45, 0.73, 0), panel(club, 4.2, 1.16, 15.4, 6.45, 0.47, Math.PI));
  streetSign(g, S.metal, pole9, forksRd, -32.5, 1.2);
  // power line along Route 9's far side
  const tops: THREE.Vector3[][] = [];
  for (let x = -150; x <= 150; x += 34) tops.push(pole(g, S.wood, S.metal, x, 12.4, Math.PI / 2));
  for (let i = 1; i < tops.length; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, tops[i - 1][k], tops[i][k], 0.7));
  const lampsAt = [lamp(g, S.metal, S.bulb, -15, -2.4, 0, 4.6, 0), lamp(g, S.metal, S.bulb, 7, -2.4, 0, 4.6, 0)];
  // oaks round the lot, and scattered over the hills
  const oak: [number, number, number, number][] = [[-26, 0, -20, 9], [-31, 0, -9, 7.5], [26, 0, -26, 10], [34, 0, -12, 8]];
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 380, x = -8 + Math.cos(a) * r, z = -18 + Math.sin(a) * r;
    if (z > -10 && z < 20) continue;
    oak.push([x, hills(x, z) - 0.3, z, 7 + rnd() * 5]);
  }
  oaks(g, st, 'tf', oak, S.trunk);
  g.add(flat(S.oil, 2, 1.4, -3, 0.012, -6.5), flat(S.oil, 1.6, 1.2, 4.5, 0.012, -7.2));
  await Promise.all([
    place(g, 'barrel_03', -12.4, 0.2, -10.6, 0.4),
    place(g, 'barrel_03', -11.6, 0.2, -10.2, 1.2),
    place(g, 'wooden_crate_01', -9.6, 0.2, -10.4, 0.2),
    place(g, 'painted_wooden_bench', 2.6, 0.2, -10.4, 0),
    place(g, 'metal_trash_can', 5.2, 0.2, -10.6, 0, 1, aged),
    place(g, 'old_tyre', 9.6, 0.2, -11.4, 0.3),
    place(g, 'old_tyre', 10.3, 0.2, -11.1, 1.3),
    place(g, 'propane_tank', 19.2, 0.2, -10.6, 0.3),
    place(g, 'exterior_aircon_unit', -12.6, 2.4, -10.75, 0, 0.7, (n) => n === 'exterior_aircon_unit_rusted'),
    place(g, 'metal_jerrycan', -8.4, 0.2, -10.3, 0.6),
    place(g, 'utility_box_01', 21.6, 0.2, -10.8, 0),
    place(g, 'wild_rooibos_bush', -20, 0, -9, 0.4, 1.4),
    place(g, 'grass_medium_01', -22, 0, -3, 0.3, 1.6),
    place(g, 'grass_medium_01', 24, 0, -4, 1.3, 1.6),
  ]);
  bake(g);
  return { group: g, lights: lampsAt.map((pos) => ({ pos, color: '#ffcf96', i: 6, dist: 12 })) };
}

// ---------------------------------------------------------------- Saltmarsh: the Container Docks

async function docks(): Promise<Corner> {
  reseed(53);
  const g = new THREE.Group();
  const S = {
    quay: { key: 'cd-quay', color: '#8f8b84', tex: 'concrete_pavement', tile: 3, tint: '#d4cec4' },
    wall: { key: 'cd-wall', color: '#7d7a72', tex: 'brushed_concrete', tile: 2, grime: 0.6 },
    paint: { key: 'cd-paint', color: '#ece8de', rough: 0.7, flat: true },
    yellow: { key: 'cd-yellow', color: '#e2b12c', rough: 0.7, flat: true },
    water: { key: 'cd-water', color: '#1d6273', water: true, flat: true, rough: 0.06 },
    crane: { key: 'cd-crane', color: '#c2402e', metal: 0.4, rough: 0.5 },
    crane2: { key: 'cd-crane2', color: '#2f6fa3', metal: 0.4, rough: 0.5 },
    white: { key: 'cd-white', color: '#e8e6e0', rough: 0.5 },
    dark: { key: 'cd-dark', color: '#26292c', metal: 0.6, rough: 0.5 },
    rail: { key: 'cd-rail', color: '#5a5650', metal: 0.8, rough: 0.35 },
    hull: { key: 'cd-hull', color: '#1f2d3d', rough: 0.55, grime: 0.5 },
    bottom: { key: 'cd-bottom', color: '#8e2a22', rough: 0.6 },
    glass: { key: 'cd-glass', color: '#24313a', glass: true, flat: true, rough: 0.06 },
    land: { key: 'cd-land', color: '#ffffff', vcol: true, rough: 1, strata: ['#8f877b', '#a99f8e', '#77706a'] as [string, string, string] },
    bulb: { key: 'cd-bulb', color: '#fff3e0', glow: '#fff3e0', glowI: 3, flat: true },
    oil: blob('cd-oil', 'rgba(10,8,6,0.3)'),
  } satisfies Record<string, Surface>;
  const boxes = ['#b5432f', '#2f5f8a', '#d08a2a', '#3d7a55', '#8a8f94', '#6a3d6e', '#c9c2b4', '#a83232'].map((c, i) => ribs(`cd-box${i}`, c));
  const portSign = sign('cd-port', 'SALTMARSH CONTAINER TERMINAL', 7, { bg: '#1e3a5a', fg: '#ffffff', sub: 'BERTH 2 · HARD HATS ON' });

  // the quay: concrete apron to the edge at z = -30, the harbour beyond
  g.add(flat(S.quay, 260, 140, 0, 0, 40));
  g.add(box(S.wall, 260, 3.2, 1.2, 0, -3.2, -30.6, 0, 0));
  g.add(flat(S.water, 3000, 2000, 0, -2.4, -1030));
  for (const x of [-60, -40, -20, 0, 20, 40, 60]) g.add(cyl(S.dark, 0.32, 0.7, x, 0, -29.4, 12, 0.26)); // bollards
  // crane rails and lane paint
  for (const z of [-27.5, -9.5]) g.add(box(S.rail, 260, 0.08, 0.16, 0, 0, z, 0, 0));
  for (const x of [-3.6, 3.6]) g.add(flat(S.yellow, 0.15, 120, x, 0.012, 40));
  for (let z = -20; z < 90; z += 8) g.add(flat(S.paint, 0.15, 3.5, 0, 0.012, z));
  // two ship-to-shore cranes straddling the rails: legs, portal beams, the boom over the water, the A-frame and house
  const crane = (cx: number, s: Surface) => {
    for (const x of [cx - 9, cx + 9]) {
      for (const z of [-27.5, -9.5]) g.add(box(s, 1.3, 1.0, 2.6, x, 0, z, 0, 0), beam(s, [x, 0.9, z], [x, 34, z], 1.2));
      g.add(beam(s, [x, 2, -27.5], [x, 2, -9.5], 0.9), beam(s, [x, 33.5, -27.5], [x, 33.5, -9.5], 1.4));
      g.add(beam(s, [x, 6, -27.5], [x, 30, -9.5], 0.6));
    }
    for (const z of [-27.5, -9.5]) g.add(beam(s, [cx - 9, 34, z], [cx + 9, 34, z], 1.6));
    for (const x of [cx - 3.5, cx + 3.5]) g.add(beam(s, [x, 37, 22], [x, 37, -78], 1.6, 2.4));
    for (let z = 18; z > -76; z -= 6) g.add(beam(s, [cx - 3.5, 37.9, z], [cx + 3.5, 37.9, z], 0.3));
    for (const x of [cx - 3.5, cx + 3.5]) g.add(beam(s, [x, 34, -10], [x, 54, -16], 1.2), beam(s, [x, 34, -27], [x, 54, -16], 1.2));
    g.add(beam(s, [cx - 3.5, 54, -16], [cx + 3.5, 54, -16], 1));
    for (const x of [cx - 3.5, cx + 3.5]) g.add(beam(S.dark, [x, 54, -16], [x, 38.2, -70], 0.12), beam(S.dark, [x, 54, -16], [x, 38.2, 16], 0.12));
    g.add(box(S.white, 9, 4.2, 9, cx, 38.4, 14), box(S.white, 3, 2.6, 3.2, cx, 33.4, -36));
    g.add(panel(S.glass, 2.4, 1.6, cx, 34.6, -37.62, Math.PI));
    g.add(beam(S.dark, [cx, 36.8, -46], [cx, 20, -46], 0.08), box(S.dark, 6.5, 0.6, 2.6, cx, 19.4, -46, 0, 0)); // spreader on its ropes
  };
  crane(-26, S.crane);
  crane(30, S.crane2);
  // the ship at the berth, stacked with boxes, her bridge at the stern
  g.add(box(S.bottom, 190, 4, 30, 8, -6.4, -47, 0, 0), box(S.hull, 190, 9.5, 30, 8, -2.4, -47, 0, 0));
  g.add(box(S.white, 190, 0.5, 30.2, 8, 7.1, -47, 0, 0));
  g.add(building({ x: 92, z: -47, w: 14, d: 26, floors: 5, floorH: 3, base: 7.6, wall: S.white, trim: S.white, glass: S.glass, roof: 'flat', clutter: false, facades: [{ side: 'nx', cols: 6 }, { side: 'pz', cols: 3 }] }));
  for (let i = 0; i < 220; i++) {
    const bx = -70 + (i % 11) * 13, bz = -58 + Math.floor((i / 11) % 8) * 2.6, by = 7.6 + Math.floor(i / 88) * 2.6;
    if (by > 7.6 + 2.6 * (1 + Math.floor((noise(bx * 0.05, 3) * 0.5 + 0.5) * 3))) continue;
    g.add(box(boxes[Math.floor(rnd() * boxes.length)], 12.1, 2.55, 2.44, bx, by, bz, 0, 0));
  }
  // the box yard either side of the lane, stacks one to four high
  for (const side of [-1, 1]) for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) {
    const x = side * (10.5 + c * 3.1), z = 4 + r * 13.4, n = 1 + Math.floor(rnd() * (r === 0 ? 2 : 4));
    for (let k = 0; k < n; k++) g.add(box(boxes[Math.floor(rnd() * boxes.length)], 2.44, 2.55, 12.1, x, k * 2.6, z, 0, 0));
  }
  // the far shore across the harbour
  g.add(terrain(S.land, {
    x: 0, z: -900, size: 2400, cells: 160,
    height: (x, z) => (z < -700 ? (30 + 70 * (fbm(x * 0.003, z * 0.003, 4) * 0.5 + 0.5)) * smooth(-700, -900, z) : -6),
    paint: (_x, _z, y, slope) => new THREE.Color('#7d8a5a').lerp(new THREE.Color('#8f877b'), smooth(0.35, 0.6, slope) + smooth(60, 110, y) * 0.4),
  }));
  postSign(g, S.dark, portSign, 4.4, 0.63, 6.4, -7, 0, 2.2);
  const lights: V3[] = [];
  for (const [x, z] of [[-30, 30], [30, 30]] as const) {
    g.add(cyl(S.dark, 0.35, 26, x, 0, z, 10, 0.25), box(S.dark, 4, 0.4, 1, x, 26, z, 0, 0));
    for (const o of [-1.4, 0, 1.4]) g.add(box(S.bulb, 1, 0.5, 0.2, x + o, 25.6, z - 0.6, 0, 0));
    lights.push([x, 25, z - 1]);
  }
  g.add(flat(S.oil, 2.4, 1.6, 1.5, 0.012, -2), flat(S.oil, 1.8, 1.2, -2.4, 0.012, 9));
  await Promise.all([
    place(g, 'lifebuoy', -11.5, 0.9, -29.8, 0),
    place(g, 'wooden_crate_01', 6.4, 0, -4.2, 0.4),
    place(g, 'wooden_crate_01', 6.6, 0.55, -4.1, 1.0),
    place(g, 'plastic_crate_01', 7.4, 0, -2.6, 0.3),
    place(g, 'barrel_03', -6.8, 0, -5.4, 0.2, 1, clean),
    place(g, 'barrel_03', -7.5, 0, -4.6, 1.0, 1, clean),
    place(g, 'trashbag', -6.4, 0, -3.4, 0.4),
    place(g, 'utility_box_01', -8.4, 0, 3.4, Math.PI / 2),
  ]);
  bake(g);
  return { group: g, lights: lights.map((pos) => ({ pos, color: '#fff3e0', i: 30, dist: 30 })) };
}

// ---------------------------------------------------------------- Saltmarsh: the Marsh Causeway

async function causeway(st: StyleId): Promise<Corner> {
  reseed(57);
  const g = new THREE.Group();
  const S = {
    road: { key: 'mc-road', color: '#45474a', tex: 'asphalt_02', tile: 5, rough: 0.55 },
    shoulder: { key: 'mc-shoulder', color: '#9a8a74', tex: 'river_small_rocks', tile: 2.5, tint: '#d0c0a8' },
    paint: { key: 'mc-paint', color: '#ece8de', rough: 0.7, flat: true },
    yellow: { key: 'mc-yellow', color: '#dfa92a', rough: 0.7, flat: true },
    water: { key: 'mc-water', color: '#2a5f68', water: true, flat: true, rough: 0.06 },
    land: { key: 'mc-land', color: '#ffffff', vcol: true, rough: 1 },
    post: { key: 'mc-post', color: '#e9e6de', rough: 0.6 },
    rail: { key: 'mc-rail', color: '#9aa0a4', metal: 0.8, rough: 0.35 },
    concrete: { key: 'mc-concrete', color: '#9a968e', tex: 'brushed_concrete', tile: 2, grime: 0.5 },
    reflector: { key: 'mc-refl', color: '#ffb02e', glow: '#ff9a1e', glowI: 0.6, flat: true },
    wood: { key: 'mc-wood', color: '#5e4a3c', rough: 0.95 },
    metal: { key: 'mc-metal', color: '#3a3d40', metal: 0.7, rough: 0.45 },
    wire: { key: 'mc-wire', color: '#1c1c1e', rough: 0.6 },
    reed: { key: 'mc-reed', color: '#9a9256', rough: 0.95, veg: true },
    trunk: { key: 'mc-trunk', color: '#4f3f31', rough: 0.95 },
  } satisfies Record<string, Surface>;
  const name = sign('mc-name', 'MARSH CAUSEWAY', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff', sub: 'NORTH BEACH 3' });
  const birds = sign('mc-birds', 'SALT MARSH RESERVE', 3.4, { bg: '#5a3a22', fg: '#f2e6cf', border: '#f2e6cf', sub: 'STAY ON THE ROAD' });

  // the road runs along z on its embankment, a low bridge over the river mouth far ahead
  road(g, S, 1600, 0, -400, 0, 'dashed');
  for (const s of [-1, 1]) g.add(flat(S.shoulder, 2.2, 1600, s * 4.9, -0.01, -400));
  const marsh = (x: number, z: number) => {
    const ax = Math.abs(x);
    const bank = smooth(6.2, 13, ax); // the embankment falls to the marsh
    const channels = Math.abs(fbm(x * 0.012 + 3, z * 0.012, 3));
    let h = -1.15 + fbm(x * 0.03, z * 0.03, 3) * 0.3 - (1 - smooth(0.03, 0.15, channels)) * 1.3 - smooth(0.05, -0.35, fbm(x * 0.007 + 9, z * 0.007, 2)) * 0.7;
    h += smooth(600, 900, Math.hypot(x, z + 300)) * (20 + 50 * (fbm(x * 0.004, z * 0.004, 3) * 0.5 + 0.5)) * (0.2 + 0.8 * smooth(10, 220, ax)); // hills round the bay, a pass where the road runs
    return ax < 6.2 ? -0.04 : -0.04 * (1 - bank) + h * bank;
  };
  g.add(terrain(S.land, {
    x: 0, z: -300, size: 2600, cells: 300, height: (x, z) => (z < -515 && z > -565 && marsh(x, z) < 2 ? Math.min(marsh(x, z), -2.6) : marsh(x, z)),
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.06, z * 0.06) * 0.5 + 0.5, m = noise(x * 0.015 + 4, z * 0.015) * 0.5 + 0.5;
      const marshC = ramp([[0, '#7b7c46'], [0.4, '#93904f'], [0.7, '#ab9c62'], [1, '#62703f']])(n * 0.6 + m * 0.4); // samphire, cordgrass, salt hay
      const mud = new THREE.Color('#6b6150');
      const c = y < -1.45 ? mud.clone().lerp(marshC, smooth(-1.9, -1.45, y)) : marshC;
      return c.lerp(new THREE.Color('#8a8264'), smooth(0.25, 0.5, slope)).lerp(new THREE.Color('#5f7040'), smooth(8, 30, y));
    },
  }));
  g.add(flat(S.water, 4000, 4000, 0, -1.4, -300));
  // the bridge over the river mouth: deck, piers and rails
  g.add(box(S.concrete, 9.4, 0.9, 44, 0, -0.9, -540, 0, 0));
  for (const z of [-525, -540, -555]) for (const x of [-3, 3]) g.add(cyl(S.concrete, 0.7, 2.4, x, -3.2, z, 12));
  for (const s of [-1, 1]) g.add(box(S.concrete, 0.35, 0.8, 44, s * 4.5, 0, -540, 0, 0));
  // white guide posts with amber reflectors every 10 m, a guard rail on the near curve
  for (let z = 40; z > -500; z -= 10) for (const s of [-1, 1]) {
    if (s === 1 && z < 26 && z > -42) continue;
    g.add(box(S.post, 0.12, 1.0, 0.12, s * 6.1, 0, z, 0, 0), panel(S.reflector, 0.08, 0.16, s * 6.1, 0.85, z + 0.062, 0));
  }
  railing(g, S.rail, 6.0, 24, 6.0, -40, 0, 0.75, 4);
  // the power line across the marsh, poles stepping out over the reeds
  const tops: THREE.Vector3[][] = [];
  for (let z = 60; z > -700; z -= 45) tops.push(pole(g, S.wood, S.metal, -16, z, 0, Math.max(-1.3, marsh(-16, z)) - 0.2));
  for (let i = 1; i < tops.length; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, tops[i - 1][k], tops[i][k], 0.9));
  postSign(g, S.metal, name, 2.8, 0.6, -7.6, -18, -0.15, 2.3, -0.7);
  postSign(g, S.wood, birds, 1.8, 0.53, 8.4, -48, 0.3, 1.5, -0.9);
  // reed clumps on the banks, a few lone trees far off on the hummocks
  const reeds: Promise<unknown>[] = [];
  for (let i = 0; i < 16; i++) {
    const s = rnd() > 0.5 ? 1 : -1, x = s * (13 + rnd() * 14), z = 20 - rnd() * 90;
    reeds.push(place(g, 'grass_medium_01', x, marsh(x, z), z, rnd() * 6, 1 + rnd() * 0.5));
  }
  oaks(g, st, 'mc', [[-90, -1.1, -260, 8], [-130, -1.1, -330, 6], [70, -1.1, -210, 7], [110, -1, -380, 9]], S.trunk);
  await Promise.all(reeds);
  bake(g);
  return { group: g, lights: [] };
}

// ---------------------------------------------------------------- Millrace: the Iron Bridge over the Tallow River

async function ironbridge(st: StyleId): Promise<Corner> {
  reseed(61);
  const g = new THREE.Group();
  const S = {
    road: { key: 'ib-road', color: '#45474a', tex: 'asphalt_02', tile: 5, rough: 0.55 },
    cobble: { key: 'ib-cobble', color: '#6d6862', tex: 'cobblestone_pavement', tile: 1.8, rough: 0.55 },
    paint: { key: 'ib-paint', color: '#e6e3da', rough: 0.6, flat: true },
    yellow: { key: 'ib-yellow', color: '#d9a92b', rough: 0.6, flat: true },
    iron: { key: 'ib-iron', color: '#3f4a45', tex: 'rusty_metal_02', tile: 1.5, metal: 0.5, tint: '#8a9a92' },
    plate: { key: 'ib-plate', color: '#2e3532', metal: 0.6, rough: 0.5 },
    deck: { key: 'ib-deck', color: '#7b6956', tex: 'weathered_planks', tile: 2 },
    stone: { key: 'ib-stone', color: '#7d7a6e', tex: 'mossy_stone_wall', tile: 2.4, grime: 0.4 },
    water: { key: 'ib-water', color: '#2e4a44', water: true, flat: true, rough: 0.05 },
    land: { key: 'ib-land', color: '#ffffff', vcol: true, rough: 1, strata: real(st) ? ['#5c5e5b', '#74746e', '#4a4c4b'] as [string, string, string] : undefined },
    brick: { key: 'ib-brick', color: '#8f4a36', tex: 'red_brick_03', tile: 2.2, grime: 0.8 },
    trim: { key: 'ib-trim', color: '#b5ad9f', tex: 'brushed_concrete', tile: 1.4, tint: '#d8d0c2', grime: 0.5 },
    slate: { key: 'ib-slate', color: '#4a5056', tex: 'roof_slates_02', tile: 2 },
    glass: { key: 'ib-glass', color: '#2a3036', glass: true, flat: true, rough: 0.06 },
    lit: interior('ib-lit', '#ffcf8a', '#4a2c1e'),
    black: { key: 'ib-black', color: '#22262a', metal: 0.6, rough: 0.5 },
    trunk: { key: 'ib-trunk', color: '#4a3a2c', rough: 0.95 },
    bulb: { key: 'ib-bulb', color: '#ffe2b0', glow: '#ffcf96', glowI: 3, flat: true },
  } satisfies Record<string, Surface>;
  const plaque = sign('ib-plaque', 'IRON BRIDGE', 3.2, { bg: '#2e3532', fg: '#e8d9b0', border: '#e8d9b0', sub: 'TALLOW RIVER · 1889' });

  // the road runs along z: over the bridge from z = -14 to z = -86, the river along x beneath
  const z0 = -14, z1 = -86, span = z0 - z1, mid = (z0 + z1) / 2;
  road(g, S, 160, 0, 60, 0);
  road(g, S, 400, 0, z1 - 200, 0);
  g.add(flat(S.deck, 7.6, span, 0, 0.02, mid), box(S.plate, 11.6, 0.9, span, 0, -0.9, mid, 0, 0));
  for (const s of [-1, 1]) g.add(flat(S.cobble, 3, 160, s * 5.3, 0.0, 60), flat(S.deck, 1.6, span, s * 4.6, 0.04, mid));
  const vh = (x: number, z: number) => {
    const river = Math.abs(z - mid + 6 * Math.sin(x * 0.01));
    const bed = -12 + 11.95 * smooth(22, 36, river);
    const hills = (25 + 70 * (fbm(x * 0.004, z * 0.004, 4) * 0.5 + 0.5)) * smooth(90, 330, Math.abs(x)) * smooth(30, 60, river);
    const crag = real(st) ? (30 * (1 - Math.abs(fbm(x * 0.014 + 7, z * 0.014, 4))) ** 2) * smooth(60, 140, hills) : 0;
    return Math.min(bed, -0.05) + hills + crag;
  };
  g.add(terrain(S.land, {
    x: 0, z: mid, size: 1600, cells: 300, height: (x, z) => (Math.abs(x) < 9 && (z > z0 - 2 || z < z1 + 2) ? Math.min(vh(x, z), -0.05) : vh(x, z)),
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.05, z * 0.05) * 0.5 + 0.5;
      const meadow = ramp([[0, '#5b7a35'], [0.5, '#7a9748'], [1, '#9aaa5a']])(n);
      const c = meadow.lerp(new THREE.Color('#2f4a2c'), smooth(4, 14, y) * 0.9).lerp(new THREE.Color('#6b6150'), y < -1.5 ? 0.8 : 0);
      return c.lerp(new THREE.Color('#5b5d55'), smooth(0.45, 0.7, slope)).lerp(new THREE.Color('#6f7275'), st === 'sunlit' ? smooth(70, 150, y) * 0.85 : 0);
    },
  }));
  g.add(flat(S.water, 2000, 60, 0, -9.5, mid));
  // stone abutments and a mid-river pier
  for (const z of [z0 + 1, z1 - 1]) g.add(box(S.stone, 11, 11, 4, 0, -11, z, 0, 0));
  g.add(box(S.stone, 10, 11, 4, 0, -12.6, mid, 0, 0), box(S.stone, 11.4, 0.6, 4.4, 0, -1.8, mid, 0, 0));
  // two Pratt truss spans: chords, posts, diagonals, portal bracing and lattice over the roadway
  for (const [a, b] of [[z0, mid], [mid, z1]] as const) {
    const n = 6, step = (b - a) / n, top = 7.2;
    for (const x of [-5.6, 5.6]) {
      g.add(beam(S.iron, [x, 0.2, a], [x, 0.2, b], 0.5, 0.7));
      g.add(beam(S.iron, [x, 0.3, a], [x, top, a + step], 0.55), beam(S.iron, [x, 0.3, b], [x, top, b - step], 0.55));
      g.add(beam(S.iron, [x, top, a + step], [x, top, b - step], 0.6, 0.55));
      for (let i = 1; i < n; i++) {
        const z = a + step * i;
        g.add(beam(S.iron, [x, 0.3, z], [x, top, z], 0.32));
        if (i < n / 2) g.add(beam(S.plate, [x, top, z], [x, 0.4, z + step], 0.18));
        else if (i > n / 2) g.add(beam(S.plate, [x, top, z], [x, 0.4, z - step], 0.18));
      }
      g.add(beam(S.plate, [x, top, a + step * 3], [x, 0.4, a + step * 2], 0.18), beam(S.plate, [x, top, a + step * 3], [x, 0.4, a + step * 4], 0.18));
    }
    for (let i = 1; i < n; i++) {
      const z = a + step * i;
      g.add(beam(S.iron, [-5.6, top, z], [5.6, top, z], 0.3));
      if (i < n - 1) g.add(beam(S.plate, [-5.6, top, z], [5.6, top, z + step], 0.12), beam(S.plate, [5.6, top, z], [-5.6, top, z + step], 0.12));
    }
    for (const z of [a + step, b - step]) g.add(beam(S.iron, [-5.6, top - 1.2, z], [5.6, top - 1.2, z], 0.45, 0.9));
    for (const x of [-3.8, 3.8]) for (const z of [a, b]) g.add(box(S.plate, 0.08, 1.05, 0.08, x, 0, z, 0, 0));
  }
  for (const x of [-3.85, 3.85]) g.add(box(S.plate, 0.06, 0.06, span, x, 1.0, mid, 0, 0), box(S.plate, 0.06, 0.06, span, x, 0.55, mid, 0, 0));
  const zs = z0 + (z1 - z0) / 12; // the near portal strut
  g.add(box(S.plate, 2.9, 1.05, 0.12, 0, 5.2, zs + 0.3, 0, 0), panel(plaque, 2.6, 0.81, 0, 5.72, zs + 0.37, 0));
  // the mill town on the far bank, a chimney stack, and the near bank's lamps
  for (const [x, z, w, d, f] of [[-24, -118, 14, 10, 3], [22, -124, 16, 12, 4], [-44, -132, 10, 9, 2], [40, -146, 12, 10, 3]] as const) {
    g.add(building({
      x, z, w, d, floors: f, base: 0.15, wall: S.brick, trim: S.trim, glass: S.glass, glassLit: S.lit, roof: f > 2 ? 'flat' : 'gable-x', roofS: S.slate, pipe: S.black,
      facades: (['px', 'nx', 'pz', 'nz'] as const).map((side) => ({ side, cols: 3 + Math.floor(rnd() * 2), lit: 0.15 })),
    }));
  }
  g.add(cyl(S.brick, 1.6, 34, 6, 0, -150, 16, 1.1));
  const lampsAt = [lamp(g, S.black, S.bulb, -5.6, -6, 0, 4.2, 0), lamp(g, S.black, S.bulb, 5.6, -6, 0, 4.2, 0), lamp(g, S.black, S.bulb, -5.6, 14, 0, 4.2, 0)];
  // forest on the hills either side, broadleaf along the banks
  const fir: [number, number, number, number][] = [], broad: [number, number, number, number][] = [];
  for (let i = 0; i < (real(st) ? 5200 : 2600); i++) {
    const x = (rnd() - 0.5) * 1300, z = mid + (rnd() - 0.5) * 1300, y = vh(x, z);
    if (Math.abs(x) < 70 && z > -200 && z < 80) continue; // keep the town, the road and the bridge clear
    if (y < 1 || y > 140 + 30 * noise(x * 0.02, z * 0.02) || (real(st) && rnd() < smooth(60, 140, y) ** 0.7)) continue;
    (y < 30 && rnd() > 0.6 ? broad : fir).push([x, y - 0.4, z, 12 + rnd() * 10]);
  }
  for (const [x, z] of [[-22, -4], [18, 6], [-30, 14], [26, -8]] as const) broad.push([x, vh(x, z) - 0.3, z, 11]);
  forest(g, st, 'ib', fir, S.trunk);
  oaks(g, st, 'ib', broad, S.trunk);
  await Promise.all([
    place(g, 'metal_trash_can', -7.6, 0, 2.4, 0, 1, clean),
    place(g, 'painted_wooden_bench', 7.4, 0, 6, -Math.PI / 2),
    place(g, 'fire_hydrant', 7.2, 0, -2.4, 0.4, 1, clean),
  ]);
  bake(g);
  return { group: g, lights: lampsAt.map((pos) => ({ pos, color: '#ffcf96', i: 6, dist: 12 })) };
}

// ---------------------------------------------------------------- Millrace: Pine Ridge over Redtail Dam

async function pineridge(st: StyleId): Promise<Corner> {
  reseed(67);
  const g = new THREE.Group();
  const S = {
    road: { key: 'pr-road', color: '#45474a', tex: 'asphalt_02', tile: 5, rough: 0.55 },
    gravel: { key: 'pr-gravel', color: '#9a8a74', tex: 'river_small_rocks', tile: 2.5, tint: '#d0c4b0' },
    paint: { key: 'pr-paint', color: '#ece8de', rough: 0.7, flat: true },
    yellow: { key: 'pr-yellow', color: '#dfa92a', rough: 0.7, flat: true },
    land: { key: 'pr-land', color: '#ffffff', vcol: true, rough: 1 },
    water: { key: 'pr-water', color: '#2e4a44', water: true, flat: true, rough: 0.05 },
    dam: { key: 'pr-dam', color: '#b9b4a8', tex: 'brushed_concrete', tile: 3, tint: '#e2ddd2', grime: 0.6 },
    rail: { key: 'pr-rail', color: '#9aa0a4', metal: 0.8, rough: 0.35 },
    wood: { key: 'pr-wood', color: '#5e4a3c', rough: 0.95 },
    trunk: { key: 'pr-trunk', color: '#4a3a2c', rough: 0.95 },
  } satisfies Record<string, Surface>;
  const scenic = sign('pr-scenic', 'SCENIC VIEW', 3.2, { bg: '#5a3a22', fg: '#f2e6cf', border: '#f2e6cf', sub: 'REDTAIL DAM · RESERVOIR' });
  const ridge = sign('pr-ridge', 'PINE RIDGE RD', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });

  // the road along x on a shelf cut into the ridge; a gravel pull-off on the valley side; the valley drops to -z
  road(g, S, 700, 0, 7, Math.PI / 2);
  g.add(flat(S.gravel, 30, 8, 0, -0.01, -0.8));
  const DAM_Z = -1150, LAKE_Y = -150;
  const h = (x: number, z: number) => {
    if (z > 2.5) return smooth(14, 44, z) * (30 + 60 * (fbm(x * 0.008, z * 0.008, 4) * 0.5 + 0.5)) - 0.05; // up the ridge
    const fall = Math.max(0, -z - 9);
    let y = -Math.min(fall * 0.55, 230) - 0.05 + fbm(x * 0.01, z * 0.01, 4) * 8 * smooth(6, 40, fall);
    // hills ringing the reservoir beyond the dam, and its gorge
    const far = -z - 900;
    if (far > 0) y = -230 + smooth(0, 300, far) * 70 + Math.abs(x) * 0.25 + 40 * (fbm(x * 0.004, z * 0.004, 4) * 0.5 + 0.5);
    const gorge = Math.abs(x - 30 * Math.sin(z * 0.004));
    if (z < -700) y -= (1 - smooth(60, 260, gorge)) * 60 * smooth(-700, -1000, z);
    if (z < DAM_Z) y = Math.max(-260, Math.min(y, y - (1 - smooth(120, 420, gorge)) * 120)); // the flooded valley
    const crag = real(st) ? 26 * (1 - Math.abs(fbm(x * 0.012 + 3, z * 0.012, 4))) ** 2 * smooth(-200, -60, y) * smooth(200, 400, Math.hypot(x, z)) : 0;
    return y + crag;
  };
  g.add(terrain(S.land, {
    x: 0, z: -900, size: 2600, cells: 360, height: h,
    paint: (x, z, y, slope) => {
      const n = noise(x * 0.05, z * 0.05) * 0.5 + 0.5;
      const floor = ramp([[0, '#2f4a2c'], [0.5, '#3f5d34'], [1, '#4f6a3a']])(n);
      const c = floor.lerp(new THREE.Color('#6f7a48'), smooth(-235, -215, -y) * 0.5);
      return c.lerp(new THREE.Color('#5b5d55'), smooth(0.75, 1.0, slope)).lerp(new THREE.Color('#6f7275'), st === 'sunlit' ? smooth(-120, -40, y) * smooth(300, 500, Math.hypot(x, z)) * 0.8 : 0);
    },
  }));
  // Redtail Dam: a curved concrete wall across the gorge, its crest road, the reservoir behind it
  const arc = new THREE.Group();
  for (let i = -8; i <= 8; i++) {
    const a = i * 0.045, x = Math.sin(a) * 420, z = DAM_Z - 420 + Math.cos(a) * 420;
    arc.add(box(S.dam, 54, 120, 10, x, LAKE_Y - 115, z, a, 0));
    arc.add(box(S.rail, 54, 1.1, 0.2, x, LAKE_Y + 6.2, z + 4.6, a, 0));
  }
  g.add(arc);
  g.add(flat(S.water, 1600, 1400, 0, LAKE_Y, DAM_Z - 700));
  // guard rail along the pull-off edge, signs
  for (let x = -14; x <= 14; x += 2) g.add(box(S.wood, 0.2, 1.15, 0.2, x, -0.4, -5.4, 0, 0));
  g.add(box(S.rail, 28.4, 0.32, 0.08, 0, 0.42, -5.55, 0, 0));
  postSign(g, S.wood, scenic, 2.2, 0.69, 12.5, 2.6, -0.2, 0.9);
  postSign(g, S.rail, ridge, 2.4, 0.52, -18, 12.2, 0.1, 1.6, -0.1);
  // the forest: thick up the ridge behind, down the slopes either side of the view, thinning to rock on the far hills
  const fir: [number, number, number, number][] = [];
  for (let i = 0; i < (real(st) ? 9000 : 4200); i++) {
    const x = (rnd() - 0.5) * 2400, z = 200 - rnd() * 1500, y = h(x, z);
    const view = Math.abs(x) < 20 + (-z) * 0.25 && z < -8 && z > -760; // keep the view down the valley open near the road
    if (view && rnd() > 0.06) continue;
    if (Math.abs(z - 4) < 12 && Math.abs(x) < 360) continue;
    if (z < DAM_Z && y < LAKE_Y + 2) continue;
    if (real(st) && rnd() < smooth(-90, 20, y) ** 0.8 * smooth(400, 700, Math.hypot(x, z))) continue;
    fir.push([x, y - 0.4, z, 14 + rnd() * 12]);
  }
  for (const [x, z] of [[-17, -9], [-21, -14], [18, -10], [23, -16], [-11, -12], [-26, 22], [-8, 20], [10, 24], [24, 18]] as const) fir.push([x, h(x, z) - 0.3, z, 15 + rnd() * 6]);
  forest(g, st, 'pr', fir, S.trunk);
  await Promise.all([
    place(g, 'metal_trash_can', -11.8, 0, 2.2, 0, 1, aged),
    place(g, 'namaqualand_boulder_02', 15.8, 0, -2.4, 1.1, 1.2),
    place(g, 'namaqualand_rocks_01', -15.6, 0, -3.4, 0.3, 1.6),
    place(g, 'grass_medium_01', -6, 0, -4.4, 0.4, 1.3),
    place(g, 'grass_medium_01', 7, 0, -4.6, 1.2, 1.3),
  ]);
  bake(g);
  return { group: g, lights: [] };
}

// ---------------------------------------------------------------- Dry Wash: Route 9 between the Twin Mesas

const TWIN: [number, number, number, number, number][] = [ // x, z, radius, height, stretch along x
  [-760, -300, 190, 120, 1.5], [-820, 330, 240, 150, 1.4], [-1400, -60, 200, 90, 1.3], [-300, -620, 160, 70, 1.4], [-260, 700, 180, 80, 1.3],
];
function mesas(list: [number, number, number, number, number][], x: number, z: number, base: number) {
  let h = base;
  for (const [mx, mz, mr, mh, st] of list) {
    const dx = (x - mx) / st, dz = z - mz, d = (Math.hypot(dx, dz) / mr) * (1 + 0.16 * fbm(x * 0.02, z * 0.02, 3));
    const cap = smooth(1.04, 0.96, d), talus = 0.42 * smooth(1.7, 1.0, d) ** 1.4;
    h = Math.max(h, mh * Math.max(cap, talus) + (cap > 0.5 ? fbm(x * 0.04, z * 0.04, 2) * 2 : 0));
  }
  return h;
}
const desertPaint = (x: number, z: number, y: number, slope: number) => {
  const n = noise(x * 0.07, z * 0.07) * 0.5 + 0.5;
  const band = Math.sin(y * 0.55 + noise(x * 0.01, z * 0.01) * 2.5) * 0.5 + 0.5;
  const strata = ramp([[0, '#9c4a30'], [0.35, '#c06a3e'], [0.6, '#d99a68'], [0.8, '#e8c49a'], [1, '#b2593a']])(band);
  const flats = ramp([[0, '#c98d62'], [0.5, '#d9a477'], [1, '#e3b98c']])(n);
  return flats.lerp(strata, smooth(0.25, 0.55, slope) + smooth(8, 30, y) * 0.5);
};
const desertS = (k: string) => ({
  road: { key: `${k}-road`, color: '#5c5550', tex: 'worn_asphalt', tile: 6 },
  paint: { key: `${k}-paint`, color: '#efe9dc', rough: 0.7, flat: true },
  yellow: { key: `${k}-yellow`, color: '#e3ad2c', rough: 0.7, flat: true },
  ground: { key: `${k}-ground`, color: '#c08158', tex: 'cracked_red_ground', tile: 5, tint: '#f2d2b8' },
  sand: { key: `${k}-sand`, color: '#d6a87a', tex: 'red_sand', tile: 3, tint: '#f4dcc0' },
  land: { key: `${k}-land`, color: '#ffffff', vcol: true, rough: 1, strata: ['#b0603e', '#cf8d62', '#e2bb92'] as [string, string, string] },
  metal: { key: `${k}-metal`, color: '#3c3f43', metal: 0.7, rough: 0.45 },
  wood: { key: `${k}-wood`, color: '#5e4a3c', rough: 0.95 },
  wire: { key: `${k}-wire`, color: '#1c1c1e', rough: 0.6 },
  cactus: { key: `${k}-cactus`, color: '#5b7a43', rough: 0.75, veg: true },
  agave: { key: `${k}-agave`, color: '#7f9a7a', rough: 0.7 },
  scrub: { key: `${k}-scrub`, color: '#8a8a52', rough: 0.95 },
}) satisfies Record<string, Surface>;

async function route9(): Promise<Corner> {
  reseed(71);
  const g = new THREE.Group();
  const S = { ...desertS('r9'), post: { key: 'r9-post', color: '#e9e6de', rough: 0.6 }, refl: { key: 'r9-refl', color: '#ffb02e', glow: '#ff9a1e', glowI: 0.6, flat: true } };
  const shield = sign('r9-shield', 'ROUTE 9', 2.2, { bg: '#ffffff', fg: '#111111', border: '#111111' });
  const miles = sign('r9-miles', 'STATE LINE  42', 4.4, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff', sub: 'TWIN MESAS 6' });
  const h = (x: number, z: number) => {
    const az = Math.abs(z);
    const flats = (fbm(x * 0.008, z * 0.008, 3) * 2.4 + Math.sin(x * 0.03 + z * 0.02) * 0.4) * smooth(9, 40, az);
    return -0.06 + (mesas(TWIN, x, z, flats) + 0.06) * smooth(8, 30, az);
  };
  // the highway runs along x toward the mesas, a dashed centre for passing, shoulders of red grit
  road(g, S, 3200, -1400, 0, Math.PI / 2, 'dashed');
  for (const s of [-1, 1]) g.add(flat(S.ground, 3200, 2.4, -1400, -0.02, s * 5.0));
  g.add(terrain(S.land, { x: -700, z: 0, size: 3000, cells: 360, height: h, paint: desertPaint }));
  // guide posts, a power line on the north side, signs
  for (let x = 60; x > -900; x -= 20) for (const s of [-1, 1]) g.add(box(S.post, 0.12, 1.0, 0.12, x, 0, s * 6.2, 0, 0), panel(S.refl, 0.16, 0.08, x + 0.062, 0.85, s * 6.2, Math.PI / 2));
  const tops: THREE.Vector3[][] = [];
  for (let x = 120; x > -1400; x -= 50) tops.push(pole(g, S.wood, S.metal, x, -15, Math.PI / 2, h(x, -15) - 0.2));
  for (let i = 1; i < tops.length; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, tops[i - 1][k], tops[i][k], 0.9));
  postSign(g, S.metal, shield, 1.1, 0.5, -26, 7.4, Math.PI / 2, 1.6);
  postSign(g, S.metal, miles, 3.2, 0.73, -64, 7.8, Math.PI / 2, 1.8);
  // saguaros, agaves and scrub out on the flats
  for (let i = 0; i < 140; i++) {
    const x = 40 - rnd() * 700, z = (rnd() > 0.5 ? 1 : -1) * (9 + rnd() * 160);
    const y = h(x, z);
    if (y > 4) continue;
    const r = rnd();
    if (r < 0.6) {
      const p = r < 0.35 ? saguaro(S.cactus, x, z, 4 + rnd() * 5, Math.floor(rnd() * 4)) : agave(S.agave, x, z, 0.8 + rnd() * 0.8);
      p.position.y = y - 0.15;
      g.add(p);
    } else g.add(bush(S.scrub, x, y, z, 0.6 + rnd() * 0.8));
  }
  await Promise.all([
    place(g, 'namaqualand_boulder_02', -18, 0, 10.5, 1.4, 1.4),
    place(g, 'namaqualand_rocks_01', 12, 0, -11, 0.2, 2.4),
    place(g, 'wild_rooibos_bush', -8, 0, 9.4, 0.5, 1.4),
    place(g, 'cheiridopsis_succulent', 6, 0, 8.6, 0, 1.6),
    place(g, 'old_tyre', -3.6, 0, 7.6, 0.3),
  ]);
  bake(g);
  return { group: g, lights: [] };
}

// ---------------------------------------------------------------- Dry Wash: the Old Mine

async function oldmine(): Promise<Corner> {
  reseed(73);
  const g = new THREE.Group();
  const S = {
    ...desertS('om'),
    steel: { key: 'om-steel', color: '#5a4034', tex: 'rusty_metal_02', tile: 1.5, metal: 0.5, tint: '#c09a84' },
    tin: { key: 'om-tin', color: '#8b6b56', tex: 'rusty_corrugated_iron', tile: 2 },
    planks: { key: 'om-planks', color: '#7b6956', tex: 'weathered_planks', tile: 2 },
    timber: { key: 'om-timber', color: '#6a5442', rough: 0.95 },
    tailings: { key: 'om-tailings', color: '#7d7064', tex: 'red_sand', tile: 3, tint: '#b0a698' },
    rail: { key: 'om-rail', color: '#4a3a30', metal: 0.7, rough: 0.5 },
    trim: { key: 'om-trim', color: '#3a302a', rough: 0.7 },
    glass: { key: 'om-glass', color: '#2a3036', glass: true, flat: true, rough: 0.2 },
  } satisfies Record<string, Surface>;
  const name = sign('om-name', 'REDTAIL MINE No. 3', 4.4, { bg: '#3a2a20', fg: '#f2d9a8', border: '#f2d9a8', sub: 'DANGER · KEEP OUT' });
  const h = (x: number, z: number) => {
    const r = Math.hypot(x + 14, z + 18);
    let y = r < 46 ? -0.06 : smooth(46, 140, r) * (8 + 30 * (fbm(x * 0.008, z * 0.008, 4) * 0.5 + 0.5)) + fbm(x * 0.05, z * 0.05, 2) * 0.6 - 0.06;
    // tailings heaps behind the headframe
    for (const [tx, tz, tr, th] of [[-48, -50, 26, 14], [-8, -92, 22, 10], [20, -58, 16, 7]] as const) y = Math.max(y, th * smooth(1, 0.15, Math.hypot(x - tx, z - tz) / tr));
    return mesas([[-500, -700, 180, 110, 1.4], [400, -900, 220, 90, 1.3]], x, z, y);
  };
  g.add(terrain(S.land, {
    x: 0, z: -200, size: 2200, cells: 320, height: h,
    paint: (x, z, y, slope) => {
      const c = desertPaint(x, z, y, slope);
      const heap = Math.min(...([[-48, -50, 26], [-8, -92, 22], [20, -58, 16]] as const).map(([tx, tz, tr]) => Math.hypot(x - tx, z - tz) / tr));
      return c.lerp(new THREE.Color('#7d7064'), smooth(1.05, 0.7, heap));
    },
  }));
  g.add(flat(S.ground, 110, 90, -14, -0.02, -18));
  // the headframe: two inclined legs and back-stays of riveted steel, a sheave deck with two wheels, a ladder
  const H = 26, hx = -14, hz = -22;
  for (const s of [-1, 1]) {
    g.add(beam(S.steel, [hx + s * 3.2, 0, hz + 2], [hx + s * 1.6, H, hz], 0.7));
    g.add(beam(S.steel, [hx + s * 3.2, 0, hz - 14], [hx + s * 1.6, H - 1, hz - 0.6], 0.6));
    for (let k = 0; k < 5; k++) {
      const y = 3 + k * 4.6, t = y / H, x0 = hx + s * (3.2 - 1.6 * t);
      g.add(beam(S.steel, [x0, y, hz + 2 - 2 * t], [hx - s * (3.2 - 1.6 * (y + 4.6) / H), y + 4.6, hz + 2 - 2 * (y + 4.6) / H], 0.22));
    }
  }
  for (let k = 0; k < 6; k++) { const y = 2 + k * 4.4, t = y / H; g.add(beam(S.steel, [hx - (3.2 - 1.6 * t), y, hz + 2 - 2 * t], [hx + (3.2 - 1.6 * t), y, hz + 2 - 2 * t], 0.3)); }
  g.add(box(S.planks, 5.4, 0.3, 4, hx, H, hz - 0.6, 0, 0));
  for (const o of [-1.2, 1.2]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.14, 8, 28));
    wheel.position.set(hx + o, H + 1.8, hz - 0.6);
    wheel.rotation.y = Math.PI / 2;
    wheel.userData.surface = S.steel;
    wheel.castShadow = true;
    g.add(wheel);
    for (let k = 0; k < 4; k++) g.add(beam(S.steel, [hx + o, H + 1.8 + Math.cos(k * 0.785) * 1.5, hz - 0.6 + Math.sin(k * 0.785) * 1.5], [hx + o, H + 1.8 - Math.cos(k * 0.785) * 1.5, hz - 0.6 - Math.sin(k * 0.785) * 1.5], 0.08));
    g.add(beam(S.wire, [hx + o, H + 1.8, hz - 2.1], [hx + o, 4.5, hz - 26], 0.05));
  }
  for (const s of [-1, 1]) g.add(box(S.rail, 0.06, 1.0, 5.4, hx + s * 2.6, H + 0.3, hz - 0.6, 0, 0));
  // the shaft collar and cage, the hoist house the ropes run back to, the ore bin on its timbers
  g.add(box(S.timber, 6, 1.0, 6, hx, 0, hz + 1, 0, 0), box(S.steel, 2.2, 3, 2.2, hx, 1.0, hz + 1, 0, 0));
  g.add(building({
    x: hx, z: hz - 30, w: 16, d: 10, floors: 1, groundH: 6, base: 0.1, wall: S.tin, trim: S.trim, glass: S.glass, roof: 'gable-x', roofS: S.tin,
    facades: [{ side: 'pz', cols: 3, ground: 'blank', door: 'start', doorS: S.planks }, { side: 'px', cols: 2 }],
  }));
  for (const [x, z] of [[20, -21], [24, -21], [20, -27], [24, -27]] as const) g.add(box(S.timber, 0.45, 6, 0.45, x, 0, z, 0, 0));
  g.add(box(S.planks, 6, 4, 8, 22, 6, -24, 0, 0), beam(S.steel, [22, 6.4, -19.8], [22, 2.6, -16.4], 1.4, 0.2));
  postSign(g, S.timber, name, 2.6, 0.59, 4.6, -6, -0.35, 1.0);
  // narrow-gauge track from the bin out past the camera, an ore cart on it
  for (let z = -22; z < 30; z += 0.9) g.add(box(S.timber, 1.6, 0.12, 0.22, 22, 0, z, 0, 0));
  for (const x of [21.5, 22.5]) g.add(box(S.rail, 0.08, 0.1, 52, x, 0.12, 4, 0, 0));
  g.add(box(S.steel, 1.4, 0.9, 2.0, 22, 0.5, -10, 0, 0));
  for (const z of [-10.7, -9.3]) for (const x of [21.45, 22.55]) { const w = cyl(S.rail, 0.28, 0.1, x, 0.28, z, 12); w.rotation.z = Math.PI / 2; g.add(w); }
  // a line of old fence posts down the side of the yard, scrub and cactus round its edge
  for (let i = 0; i < 16; i++) g.add(box(S.timber, 0.14, 1.3, 0.14, -40 + Math.sin(i) * 0.4, -0.2, 10 - i * 4, rnd() * 0.3, 0));
  for (let i = 0; i < 50; i++) {
    const a = rnd() * Math.PI * 2, r = 40 + rnd() * 120, x = -14 + Math.cos(a) * r, z = -18 + Math.sin(a) * r;
    if (z > 15 && Math.abs(x) < 30) continue;
    const y = h(x, z);
    if (rnd() < 0.3) {
      const c = saguaro(S.cactus, x, z, 3.5 + rnd() * 4, Math.floor(rnd() * 3));
      c.position.y = y - 0.15;
      g.add(c);
    }
    else g.add(bush(S.scrub, x, y, z, 0.5 + rnd() * 0.7));
  }
  await Promise.all([
    place(g, 'wooden_bucket_01', -4.6, 0, -9.2, 0.2),
    place(g, 'barrel_03', -24, 0, -12, 0.6),
    place(g, 'barrel_03', -24.8, 0, -11.2, 1.6),
    place(g, 'wooden_crate_01', -21.6, 0, -13.4, 0.5),
    place(g, 'old_tyre', 0.6, 0, -24, 0.2),
    place(g, 'metal_jerrycan', -5.6, 0, -8.4, 0.8),
    place(g, 'namaqualand_boulder_03', -20, 0, -30, 0.4, 1.6),
    place(g, 'namaqualand_rocks_01', -32, 0, -2, 1.1, 2.4),
    place(g, 'wild_rooibos_bush', 26, 0, 2, 0.3, 1.6),
  ]);
  bake(g);
  return { group: g, lights: [] };
}

// ---------------------------------------------------------------- the tour

export const SCENES: Record<SceneId, District> = {
  forks: {
    id: 'forks', name: 'Three Forks', where: 'The Bad Fox MC clubhouse, Route 9 & Forks Rd', light: 'sunny afternoon', ...light('saltmarsh'),
    cast: {
      foxes: [
        { id: 4804, x: -3.2, z: -6.2, ry: 0.35, pose: 'hips', phone: [-5.4, -6.4, 0.3] },
        { id: 1165, x: -0.6, z: -4.4, ry: -0.5, phone: [-3.6, -4.2, -0.2] },
        { id: 77, x: 1.8, z: -7.8, ry: -0.2, pose: 'wave', phone: [-2.2, -6.8, -0.3] },
        { id: 3930, x: -6.6, z: -9.6, ry: 0.9, pose: 'point', phone: [-0.4, -10.2, -0.4] },
      ],
      parked: [
        { bike: 'chopper', x: -5.6, z: -5.0, ry: 0.9, phone: [-5.8, -10.0, 0.5] },
        { bike: 'hog', x: 3.4, z: -5.6, ry: -0.7, rider: 2177, phone: [-2.4, -9.4, -0.6] },
        { bike: 'steampunk', x: -9.6, z: -7.6, ry: 1.2 },
        { bike: 'scrambler', x: 5.2, z: -9.2, ry: -1.0 },
      ],
      rider: { bike: 'tron', fox: 911, from: [90, 4.2], to: [-90, 4.2], speed: 9 },
    },
    shots: {
      hero: { pos: [2.6, 1.6, 1.6], look: [-2.6, 2.4, -13], fov: 52, ride: 0.95 },
      phone: { pos: [-3.4, 1.6, 1.4], look: [-4, 3.6, -14], fov: 64, ride: 0.95 },
      wide: { pos: [34, 20, 40], look: [-6, 0, -10], fov: 50, ride: 0.55 },
    },
    build: forks,
  },
  docks: {
    id: 'docks', name: 'Container Docks', where: 'Berth 2, Saltmarsh Container Terminal', light: 'sunny afternoon', ...light('saltmarsh'),
    cast: {
      foxes: [
        { id: 2650, x: -1.6, z: 0.6, ry: 0.4, pose: 'point' },
        { id: 5150, x: 1.4, z: 1.8, ry: -0.3, pose: 'hips' },
      ],
      parked: [{ bike: 'scrambler', x: 3.6, z: -0.6, ry: -0.9 }, { bike: 'lowrider', x: -3.8, z: 3.4, ry: 0.6, rider: 1 }],
      rider: { bike: 'dirt_bike', fox: 3930, from: [-1.8, 60], to: [-1.8, -24], speed: 7 },
    },
    shots: {
      hero: { pos: [1.2, 1.9, 13.5], look: [-1.5, 9, -30], fov: 58, ride: 0.76 },
      phone: { pos: [0.4, 1.7, 9.4], look: [-0.6, 14, -30], fov: 66, ride: 0.76 },
      wide: { pos: [50, 32, 50], look: [0, 12, -15], fov: 50, ride: 0.5 },
    },
    build: docks,
  },
  causeway: {
    id: 'causeway', name: 'Marsh Causeway', where: 'Across the salt marsh to North Beach', light: 'sunny afternoon', ...light('saltmarsh'),
    cast: {
      foxes: [{ id: 77, x: 5.0, z: -1.2, ry: -0.6, pose: 'wave', phone: [5.0, -0.2, -0.7] }],
      parked: [{ bike: 'scrambler', x: 5.4, z: 1.6, ry: 0.3, phone: [4.6, 1.6, 0.2] }],
      rider: { bike: 'chopper', fox: 911, from: [-1.9, -160], to: [-1.9, 60], speed: 9 },
    },
    shots: {
      hero: { pos: [3.4, 1.5, 9.5], look: [1.9, 1.2, -30.5], fov: 46, ride: 0.6 },
      phone: { pos: [2.6, 1.55, 5.8], look: [5.2, 1.0, -1.0], fov: 60, ride: 0.64 },
      wide: { pos: [40, 25, 30], look: [0, 0, -30], fov: 50, ride: 0.6 },
    },
    build: causeway,
  },
  ironbridge: {
    id: 'ironbridge', name: 'Iron Bridge', where: 'Over the Tallow River, Millrace', light: 'misty morning', ...light('millrace'),
    cast: {
      foxes: [
        { id: 3930, x: -2.2, z: -4.0, ry: 0.5, pose: 'point' },
        { id: 2177, x: 2.4, z: -2.6, ry: -0.4, pose: 'hips' },
      ],
      parked: [{ bike: 'steampunk', x: 4.4, z: -6.4, ry: -0.2 }, { bike: 'hog', x: -4.4, z: -1.0, ry: 0.4 }],
      rider: { bike: 'dirt_bike', fox: 1, from: [1.9, -200], to: [1.9, 60], speed: 8 },
    },
    shots: {
      hero: { pos: [1.6, 1.8, 9.5], look: [-0.6, 3.6, -60], fov: 52, ride: 0.62 },
      phone: { pos: [0.2, 1.7, 6.8], look: [0, 4.5, -40], fov: 64, ride: 0.6 },
      wide: { pos: [70, 12, -10], look: [0, -2, -54], fov: 50, ride: 0.6 },
    },
    build: ironbridge,
  },
  pineridge: {
    id: 'pineridge', name: 'Pine Ridge', where: 'Scenic view over Redtail Dam', light: 'clear morning', ...light('millrace'), fog: ['#c3ccd0', 0.0011],
    cast: {
      foxes: [
        { id: 5150, x: -2.6, z: -3.8, ry: 2.6 },
        { id: 2650, x: 0.2, z: -3.4, ry: 3.6, pose: 'point' },
      ],
      parked: [{ bike: 'dirt_bike', x: 4.2, z: -1.4, ry: -0.5 }, { bike: 'scrambler', x: -6.4, z: -0.8, ry: 0.4, rider: 4804 }],
      rider: { bike: 'chopper', fox: 911, from: [-160, 5.2], to: [160, 5.2], speed: 9 },
    },
    shots: {
      hero: { pos: [1.4, 3.1, 4.6], look: [0.2, -4.6, -46], fov: 52, ride: 0.42 },
      phone: { pos: [0.2, 2.9, 3.2], look: [-0.4, -2.4, -40], fov: 64, ride: 0.42 },
      wide: { pos: [-30, 25, 35], look: [0, -10, -30], fov: 50, ride: 0.5 },
    },
    build: pineridge,
  },
  route9: {
    id: 'route9', name: 'Route 9', where: 'The open highway between the Twin Mesas', light: 'late afternoon', ...light('drywash'),
    cast: {
      foxes: [{ id: 2177, x: -2.6, z: 7.2, ry: 0.9, pose: 'hips', phone: [-2.2, 7.4, 1.0] }],
      parked: [{ bike: 'hog', x: -5.6, z: 4.6, ry: 1.0, phone: [-6.4, 7.7, 1.4] }],
      rider: { bike: 'tron', fox: 4804, from: [-300, -1.9], to: [60, -1.9], speed: 12 },
    },
    shots: {
      hero: { pos: [6, 1.55, 9.6], look: [-38.8, 2.2, 5.4], fov: 44, ride: 0.8 },
      phone: { pos: [1.6, 1.6, 9.8], look: [-6, 1.6, 6.2], fov: 58, ride: 0.72 },
      wide: { pos: [30, 28, 45], look: [-30, 2, 0], fov: 50, ride: 0.7 },
    },
    build: route9,
  },
  oldmine: {
    id: 'oldmine', name: 'Old Mine', where: 'Redtail Mine No. 3, Dry Wash', light: 'late afternoon', ...light('drywash'),
    cast: {
      foxes: [
        { id: 1165, x: -1.6, z: 0.4, ry: 0.5, pose: 'point', phone: [-2.2, -2.2, 0.5] },
        { id: 5150, x: 0.6, z: 1.6, ry: 0.2, phone: [0.6, -1.4, 0.2] },
        { id: 77, x: 2.2, z: -0.6, ry: -0.5, pose: 'hips', phone: [-1.4, -5.0, -0.3] },
      ],
      parked: [{ bike: 'dirt_bike', x: 4.4, z: -2.4, ry: -1.1 }, { bike: 'lowrider', x: -3.6, z: 2.0, ry: 0.8 }],
    },
    shots: {
      hero: { pos: [5.4, 1.6, 7.2], look: [-10, 10, -22], fov: 56 },
      phone: { pos: [2.6, 1.6, 5.4], look: [-8, 8, -22], fov: 66 },
      wide: { pos: [44, 28, 36], look: [-14, 6, -22], fov: 50 },
    },
    build: oldmine,
  },
};
