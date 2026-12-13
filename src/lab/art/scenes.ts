// The county tour: seven more places in Redtail County (data/county/county.json), built like the corners so every
// style renders them: the Bad Fox MC clubhouse at Three Forks, the Container Docks and the Marsh Causeway at Saltmarsh
// Point, the Iron Bridge over the Tallow River and Pine Ridge above Redtail Dam at Millrace, Route 9 between the Twin
// Mesas and the Old Mine in Dry Wash. Each borrows its district's light, so the camera looks away from the sun.
import * as THREE from 'three/webgpu';
import type { Surface } from '../../engine/look/surface';
import {
  DISTRICTS, aged, blob, clean, interior, lamp, place, pole, railing, streetSign, wires, type Corner, type District, type V3,
} from './corners';
import { box, building, bake, canvasTex, cyl, flat, panel, reseed, rnd, sign } from './kit';
import { firTex, leafTex, pines, ramp, saguaro, agave, bush, terrain, trees, closeFirs, closeOaks } from './nature';
import { fbm, noise, smooth } from '../../engine/noise';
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
/** oaks to stand close to the camera: dense crowns over a dark core in Grit and Sunlit, the kit's round tree otherwise */
function nearOaks(g: THREE.Group, st: StyleId, key: string, at: [number, number, number, number][], trunk: Surface) {
  if (real(st)) g.add(closeOaks(leafTex(`${key}-near-leaf`, '#7d9450', '#3d5426'), trunk, { key: `${key}-oak-core`, color: '#2a3a1e', rough: 0.95 }, at));
  else for (const [x, y, z, h] of at) g.add(bushTree(key, x, y, z, h));
}
/** a fingerpost arm: a white board pointing left or right, black lettering, its shape cut out of the canvas */
function finger(key: string, text: string, left: boolean): Surface {
  const map = canvasTex(640, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    const tip = 64;
    c.beginPath();
    if (left) { c.moveTo(0, h / 2); c.lineTo(tip, 4); c.lineTo(w - 4, 4); c.lineTo(w - 4, h - 4); c.lineTo(tip, h - 4); }
    else { c.moveTo(w, h / 2); c.lineTo(w - tip, 4); c.lineTo(4, 4); c.lineTo(4, h - 4); c.lineTo(w - tip, h - 4); }
    c.closePath();
    c.fillStyle = '#efe9dc';
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#2a2622';
    c.stroke();
    c.fillStyle = '#1f1c19';
    c.font = 'bold 66px Anton, Impact, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, left ? w / 2 + tip / 2 : w / 2 - tip / 2, h / 2 + 3);
  });
  return { key, color: '#ffffff', map, rough: 0.8 };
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
    block: { key: 'tf-block', color: '#cfc8bc', tex: 'white_stucco', tile: 3, tint: '#e2dccf', grime: 0.45 },
    shutter: { key: 'tf-shutter', color: '#8a8f94', tex: 'painted_metal_shutter', tile: 2.4, tint: '#b8bcc0' },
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
  road(g, S, 400, -24, -196, 0);
  g.add(flat(S.gravel, 140, 70, -8, -0.02, -18));
  g.add(flat(S.lot, 32, 13, -3, 0.006, -4.5));
  const hills = (x: number, z: number) => {
    const r = Math.hypot(x + 8, z + 18);
    return smooth(70, 160, r) * (14 + 26 * (fbm(x * 0.006, z * 0.006, 4) * 0.5 + 0.5)) + smooth(55, 120, r) * fbm(x * 0.03, z * 0.03, 3) * 2.5 - 0.06;
  };
  g.add(terrain(S.land, {
    x: 0, z: 0, size: 1400, cells: 280, height: (x, z) => (Math.abs(z - 6) < 9 || (Math.abs(x + 24) < 9 && z < 6) ? Math.min(-0.06, hills(x, z)) : hills(x, z)),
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
    roof: 'flat', facades: [{ side: 'pz', cols: 2, door: 'mid', doorS: S.shutter, lit: 0.3 }, { side: 'px', cols: 2 }, { side: 'nx', cols: 2 }],
  }));
  // a roadhouse false front rising past the eave, the club's sign on it
  g.add(box(S.board, 20.8, 3.0, 0.3, -4, 3.2, -10.75, 0, 0), box(S.trim, 21, 0.16, 0.42, -4, 6.2, -10.75, 0, 0));
  g.add(box(S.trim, 7.1, 2.1, 0.08, -4, 3.7, -10.57, 0, 0), panel(club, 6.8, 1.89, -4, 4.75, -10.52, 0));
  postSign(g, S.metal, members, 1.6, 0.5, 9.6, -10.6, 0, 1.0);
  // the pole sign at the lot entrance
  g.add(cyl(S.metal, 0.14, 7.2, 13.5, 0, 0.6, 10), cyl(S.metal, 0.14, 7.2, 17.3, 0, 0.6, 10));
  g.add(box(S.trim, 4.4, 1.3, 0.24, 15.4, 5.8, 0.6, 0, 0));
  g.add(panel(club, 4.2, 1.16, 15.4, 6.45, 0.73, 0), panel(club, 4.2, 1.16, 15.4, 6.45, 0.47, Math.PI));
  streetSign(g, S.metal, pole9, forksRd, -29.2, 1.4);
  // the fingerpost at the corner of the lot: the three forks
  const fp = new THREE.Group();
  fp.position.set(-8, 0, -5);
  fp.add(box(S.wood, 0.16, 3.1, 0.16, 0, 0, 0, 0, 0), box(S.trim, 0.26, 0.12, 0.26, 0, 3.1, 0, 0, 0));
  for (const [text, left, y, ry] of [['SALTMARSH 14', true, 2.7, 0.75], ['MILLRACE 9', false, 2.25, 1.15], ['DRY WASH 22', false, 1.8, 0.6]] as const) {
    const arm = panel(finger(`tf-fp-${text}`, text, left), 1.9, 0.38, (left ? -1 : 1) * 0.95, 0, 0.1, 0);
    const holder = new THREE.Group();
    holder.position.y = y;
    holder.rotation.y = ry;
    holder.add(arm, box(S.wood, 1.5, 0.36, 0.05, (left ? -1 : 1) * 0.8, -0.18, 0.06, 0, 0));
    fp.add(holder);
  }
  g.add(fp);
  // power line along Route 9's far side
  const tops: THREE.Vector3[][] = [];
  for (let x = -150; x <= 150; x += 34) tops.push(pole(g, S.wood, S.metal, x, 12.4, Math.PI / 2));
  for (let i = 1; i < tops.length; i++) for (let k = 0; k < 3; k++) g.add(wires(S.wire, tops[i - 1][k], tops[i][k], 0.7));
  const lampsAt = [lamp(g, S.metal, S.bulb, -15, -2.4, 0, 4.6, 0), lamp(g, S.metal, S.bulb, 7, -2.4, 0, 4.6, 0)];
  // oaks round the lot, and scattered over the hills
  const near: [number, number, number, number][] = [[-33, 0, -20, 9], [-36, 0, -8, 7.5], [26, 0, -26, 10], [34, 0, -12, 8]];
  const oak: [number, number, number, number][] = [];
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = 70 + rnd() * 380, x = -8 + Math.cos(a) * r, z = -18 + Math.sin(a) * r;
    if (z > -10 && z < 20) continue;
    oak.push([x, hills(x, z) - 0.3, z, 7 + rnd() * 5]);
  }
  oaks(g, st, 'tf', oak, S.trunk);
  nearOaks(g, st, 'tf', near, S.trunk);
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
    place(g, 'wild_rooibos_bush', -16.5, 0, -12, 0.4, 1.4),
    place(g, 'grass_medium_01', -17, 0, -1.5, 0.3, 1.6),
    place(g, 'grass_medium_01', 24, 0, -4, 1.3, 1.6),
  ]);
  bake(g);
  return { group: g, lights: lampsAt.map((pos) => ({ pos, color: '#ffcf96', i: 6, dist: 12 })) };
}

// ---------------------------------------------------------------- Saltmarsh: the Container Docks

/** painted steel as a greyscale detail map, 4 × 4 m: plate seams with bolt rows, mottled paint, chips, rust run down */
function steelTex(seed: number) {
  reseed(seed);
  const t = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#f4f4f4';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { // uneven paint
      c.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + rnd() * 0.04})`;
      c.beginPath();
      c.arc(rnd() * w, rnd() * h, 8 + rnd() * 40, 0, Math.PI * 2);
      c.fill();
    }
    for (const p of [0, 256]) { // plate seams every 2 m, a shadow line and a lit edge, bolts along them
      c.fillStyle = 'rgba(30,30,30,0.5)';
      c.fillRect(p, 0, 3, h);
      c.fillRect(0, p, w, 3);
      c.fillStyle = 'rgba(255,255,255,0.6)';
      c.fillRect(p + 3, 0, 1, h);
      c.fillRect(0, p + 3, w, 1);
      for (let k = 8; k < w; k += 18) {
        c.fillStyle = 'rgba(40,40,40,0.55)';
        c.beginPath();
        c.arc(p + 9, k, 2.2, 0, 7);
        c.arc(k, p + 9, 2.2, 0, 7);
        c.fill();
      }
    }
    for (let i = 0; i < 26; i++) { // rust weeping down from the seams and bolts
      const x = rnd() * w, y = (rnd() < 0.5 ? 0 : 256) + 6, len = 40 + rnd() * 170, wd = 2 + rnd() * 6;
      const gr = c.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, `rgba(120,62,30,${0.3 + rnd() * 0.25})`);
      gr.addColorStop(1, 'rgba(120,62,30,0)');
      c.fillStyle = gr;
      c.fillRect(x, y, wd, len);
    }
    for (let i = 0; i < 90; i++) { // chipped paint
      c.fillStyle = `rgba(${rnd() < 0.6 ? '95,62,40' : '60,60,60'},${0.35 + rnd() * 0.35})`;
      c.beginPath();
      c.ellipse(rnd() * w, rnd() * h, 1 + rnd() * 4, 1 + rnd() * 2.5, rnd() * 3, 0, 7);
      c.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.25, 0.25);
  return t;
}

/** hull plating as a greyscale detail map, 16 m × 8 m: strakes and butts, frames showing through, rust and scrapes */
function hullTex() {
  reseed(91);
  const t = canvasTex(1024, 512, (c, w, h) => {
    c.fillStyle = '#f2f2f2';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 51) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(x, 0, 10, h); } // frames behind the plate
    for (let y = 0; y < h; y += 102) { c.fillStyle = 'rgba(25,25,25,0.45)'; c.fillRect(0, y, w, 2); c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillRect(0, y + 2, w, 1); }
    for (const x of [0, 512]) { c.fillStyle = 'rgba(25,25,25,0.45)'; c.fillRect(x, 0, 2, h); }
    for (let i = 0; i < 40; i++) {
      const x = rnd() * w, y = rnd() * h * 0.7, len = 60 + rnd() * 220, wd = 2 + rnd() * 7;
      const gr = c.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, `rgba(110,55,28,${0.25 + rnd() * 0.3})`);
      gr.addColorStop(1, 'rgba(110,55,28,0)');
      c.fillStyle = gr;
      c.fillRect(x, y, wd, len);
    }
    for (let i = 0; i < 30; i++) { // fender scrapes
      c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '90,60,40'},${0.12 + rnd() * 0.2})`;
      c.fillRect(rnd() * w, rnd() * h, 30 + rnd() * 160, 2 + rnd() * 4);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 16, 1 / 8);
  return t;
}

/** diagonal yellow and black hazard stripes, one pair per metre (the boxes' UVs are in metres) */
function hazard(key: string): Surface {
  const map = canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = '#e8b21e';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1b1b1b';
    for (let k = -2; k < 3; k++) {
      c.beginPath();
      c.moveTo(k * w, h);
      c.lineTo(k * w + w / 2, h);
      c.lineTo(k * w + w, 0);
      c.lineTo(k * w + w / 2, 0);
      c.fill();
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { key, color: '#ffffff', map, rough: 0.6 };
}

/** a wheel of radius r, w wide, its axle along z, centred on (x, y, z) */
function wheel(s: Surface, r: number, w: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 16).rotateX(Math.PI / 2));
  m.position.set(x, y, z);
  m.userData.surface = s;
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** a rope or cable from a to b, sagging `sag` metres at its middle */
function rope(g: THREE.Group, s: Surface, a: V3, b: V3, sag = 0.4, t = 0.12) {
  const n = 6, pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    pts.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - sag * 4 * k * (1 - k), a[2] + (b[2] - a[2]) * k]);
  }
  for (let i = 0; i < n; i++) g.add(beam(s, pts[i], pts[i + 1], t));
}

/**
 * The ship's hull as a loft: half-breadth `hb(u, y)` along its length (u = 0 at the transom, 1 at the stem), the bow
 * fining and flaring, the stem raked back below the deck. Bands of the side between yA(u) and yB(u), UVs in metres.
 */
interface Hull { xs: number; L: number; zc: number; B: number; keel: number; deck: number; rake: number }
function hb(h: Hull, u: number, y: number) {
  const yn = THREE.MathUtils.clamp((y - h.keel) / (h.deck - h.keel), 0, 1);
  let b = h.B / 2;
  if (u > 0.78) { const s = (u - 0.78) / 0.22; b *= Math.sqrt(Math.max(0, 1 - s ** (1.3 + 1.6 * yn))); }
  if (u < 0.05) b *= 0.9 + 0.1 * (u / 0.05);
  return b * (0.8 + 0.2 * smooth(0, 0.1, yn)); // a round bilge
}
const hullX = (h: Hull, u: number, y: number) => h.xs - u * h.L + (u > 0.78 ? ((u - 0.78) / 0.22) * h.rake * (1 - THREE.MathUtils.clamp((y - h.keel) / (h.deck - h.keel), 0, 1)) : 0);
function hullBand(h: Hull, s: Surface, yA: (u: number) => number, yB: (u: number) => number) {
  const nu = 72, nv = 6, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const sgn of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      for (let j = 0; j <= nv; j++) {
        const y = yA(u) + (yB(u) - yA(u)) * (j / nv);
        pos.push(hullX(h, u, y), y, h.zc + sgn * hb(h, u, y));
        uv.push(u * h.L, y);
      }
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = base + i * (nv + 1) + j, b = a + nv + 1;
      if (sgn > 0) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo);
  m.userData.surface = s;
  m.castShadow = m.receiveShadow = true;
  return m;
}

async function docks(st: StyleId): Promise<Corner> {
  reseed(53);
  const g = new THREE.Group();
  const steelA = real(st) ? steelTex(5) : undefined, steelB = real(st) ? steelTex(9) : undefined;
  const S = {
    quay: { key: 'cd-quay', color: '#8f8b84', tex: 'concrete_pavement', tile: 3, tint: '#d4cec4' },
    wall: { key: 'cd-wall', color: '#7d7a72', tex: 'brushed_concrete', tile: 2, grime: 0.6 },
    paint: { key: 'cd-paint', color: '#ece8de', rough: 0.7, flat: true },
    yellow: { key: 'cd-yellow', color: '#e2b12c', rough: 0.7, flat: true },
    water: { key: 'cd-water', color: '#1d6273', water: true, flat: true, rough: 0.06 },
    red: { key: 'cd-crane', color: '#b4382a', metal: 0.3, rough: 0.55, detail: steelA, grime: 0.35 },
    blue: { key: 'cd-crane2', color: '#2c679c', metal: 0.3, rough: 0.55, detail: steelB, grime: 0.35 },
    grey: { key: 'cd-grey', color: '#8c9094', metal: 0.4, rough: 0.5, detail: steelA, grime: 0.3 },
    house: { key: 'cd-house', color: '#e6e4de', tex: 'painted_metal_shutter', tile: 2.4, tint: '#eeece6', grime: 0.4 },
    white: { key: 'cd-white', color: '#e8e6e0', rough: 0.5, detail: steelB, grime: 0.25 },
    spreader: { key: 'cd-spreader', color: '#d9a426', metal: 0.3, rough: 0.5, detail: steelA, grime: 0.3 },
    stripes: hazard('cd-stripes'),
    dark: { key: 'cd-dark', color: '#26292c', metal: 0.6, rough: 0.5 },
    cable: { key: 'cd-cable', color: '#1a1b1c', metal: 0.7, rough: 0.4 },
    line: { key: 'cd-line', color: '#c9a543', rough: 0.8 },
    rubber: { key: 'cd-rubber', color: '#1c1c1c', rough: 0.9 },
    rail: { key: 'cd-rail', color: '#5a5650', metal: 0.8, rough: 0.35 },
    hull: { key: 'cd-hull', color: '#1f3247', rough: 0.55, detail: real(st) ? hullTex() : undefined, grime: 0.3 },
    bottom: { key: 'cd-bottom', color: '#9a2c22', rough: 0.6, detail: real(st) ? hullTex() : undefined },
    deck: { key: 'cd-deck', color: '#5b6560', rough: 0.8 },
    glass: { key: 'cd-glass', color: '#24313a', glass: true, flat: true, rough: 0.06 },
    land: { key: 'cd-land', color: '#ffffff', vcol: true, rough: 1, strata: ['#8f877b', '#a99f8e', '#77706a'] as [string, string, string] },
    bulb: { key: 'cd-bulb', color: '#fff3e0', glow: '#fff3e0', glowI: 3, flat: true },
    oil: blob('cd-oil', 'rgba(10,8,6,0.3)'),
  } satisfies Record<string, Surface>;
  reseed(53);
  const boxes = ['#b5432f', '#2f5f8a', '#d08a2a', '#3d7a55', '#8a8f94', '#6a3d6e', '#c9c2b4', '#a83232'].map((c, i) => ribs(`cd-box${i}`, c));
  const portSign = sign('cd-port', 'SALTMARSH CONTAINER TERMINAL', 7, { bg: '#1e3a5a', fg: '#ffffff', sub: 'BERTH 2 · HARD HATS ON' });
  const name = sign('cd-name', 'REDTAIL EXPRESS', 9, { bg: 'rgba(0,0,0,0)', fg: '#f1efe9' });
  const pick = () => boxes[Math.floor(rnd() * boxes.length)];

  // the quay: concrete apron to a yellow coping at z = -30, the harbour beyond
  g.add(flat(S.quay, 260, 140, 0, 0, 40));
  g.add(box(S.wall, 260, 3.2, 1.2, 0, -3.2, -30.6, 0, 0), box(S.stripes, 260, 0.22, 0.4, 0, 0, -30.2, 0, 0));
  g.add(flat(S.water, 3000, 2000, 0, -2.4, -1030));
  for (let x = -120; x <= 120; x += 15) g.add(cyl(S.rubber, 0.9, 2.4, x, -2.9, -32.1, 14)); // cone fenders on the quay face
  const bollards = [-58, -44, -30, -16, 0, 16, 30, 44, 58, 72];
  for (const x of bollards) g.add(cyl(S.dark, 0.32, 0.55, x, 0, -29.4, 12, 0.26), cyl(S.dark, 0.42, 0.1, x, 0.55, -29.4, 12));
  // crane rails and lane paint
  for (const z of [-27.5, -9.5]) g.add(box(S.rail, 260, 0.08, 0.16, 0, 0, z, 0, 0));
  for (const x of [-3.6, 3.6]) g.add(flat(S.yellow, 0.15, 120, x, 0.012, 40));
  for (let z = -20; z < 90; z += 8) g.add(flat(S.paint, 0.15, 3.5, 0, 0.012, z));
  for (let x = -110; x < 110; x += 9) g.add(flat(S.paint, 3.5, 0.15, x, 0.012, -18.5)); // the apron lane under the cranes

  // ship-to-shore cranes: four box legs on wheeled bogies straddling the rails, sill beams, the portal, two box girders
  // running back over the quay and out over the ship, the apex with its stays, the machinery house on the back reach,
  // the trolley with the operator's cab, the hoist ropes, the spreader and a box on the hook
  const H = 36, TOP = H + 2.6, ZT = -41;
  const crane = (cx: number, P: Surface, load: Surface) => {
    for (const x of [cx - 9, cx + 9]) {
      for (const z of [-27.5, -9.5]) {
        // the bogie: an equaliser beam on four wheels, a hazard stripe round the foot of the leg
        g.add(box(S.grey, 5.2, 0.9, 1.1, x, 0.45, z, 0, 0));
        for (const o of [-1.9, -0.65, 0.65, 1.9]) g.add(wheel(S.dark, 0.42, 0.5, x + o, 0.42, z));
        g.add(box(P, 1.6, H - 1.35, 1.6, x, 1.35, z, 0, 0), box(S.stripes, 1.66, 3.4, 1.66, x, 1.35, z, 0, 0));
        for (let y = 6; y < H; y += 3.2) g.add(box(P, 1.74, 0.14, 1.74, x, y, z, 0, 0)); // stiffening bands
      }
      // a ladder up the landside leg, its rails and rungs, toward the street
      for (const o of [-0.3, 0.3]) g.add(box(S.grey, 0.05, H - 3, 0.05, x + o, 3, -9.5 + 0.98, 0, 0));
      for (let y = 3.2; y < H; y += 0.32) g.add(box(S.grey, 0.6, 0.035, 0.035, x, y, -9.5 + 0.98, 0, 0));
      // the portal beam along z on top of each pair of legs, and its diagonal brace
      g.add(box(P, 1.8, 2.2, 20, x, H - 2.2, -18.5, 0, 0), beam(P, [x, 8, -27.5], [x, H - 2.4, -9.5], 0.7));
    }
    for (const z of [-27.5, -9.5]) {
      g.add(box(P, 18.2, 2.0, 1.6, cx, 14, z, 0, 0)); // sill beams, high enough for a straddle carrier
      g.add(beam(P, [cx - 8.6, 6, z], [cx - 4, 14, z], 0.6), beam(P, [cx + 8.6, 6, z], [cx + 4, 14, z], 0.6));
      g.add(box(P, 18.2, 2.2, 1.8, cx, H, z, 0, 0)); // the cross girders the boom rests on
    }
    // the boom: two box girders, stiffeners down their sides, a walkway rail along each, ties across the top
    for (const x of [cx - 3.5, cx + 3.5]) {
      g.add(box(P, 1.5, 2.6, 106, x, H, -27, 0, 0), box(S.grey, 0.12, 0.12, 106, x, TOP, -27, 0, 0)); // the trolley rail
      for (let z = 24; z > -80; z -= 2.6) g.add(box(P, 1.62, 2.4, 0.1, x, H + 0.1, z, 0, 0));
      const out = x < cx ? -1.1 : 1.1;
      railing(g, S.grey, x + out, 25, x + out, -79, H + 1.2, 1.05, 2.6);
      g.add(box(S.grey, 0.7, 0.06, 106, x + out * 0.75, H + 1.15, -27, 0, 0));
    }
    for (let z = 22; z > -80; z -= 8) g.add(box(P, 7, 0.4, 0.5, cx, H - 0.4, z, 0, 0));
    g.add(wheel(S.grey, 0.7, 9, cx, H + 1.3, -27.6).rotateY(Math.PI / 2)); // the boom hinge pin
    g.add(box(P, 8.6, 3.2, 1.2, cx, H - 0.3, -80, 0, 0)); // the boom tip
    // the apex: an A-frame on each side, a cross beam, fore and back stays, the boom hoist ropes
    for (const x of [cx - 3.5, cx + 3.5]) {
      g.add(beam(P, [x, TOP, -9.5], [x, 58, -19], 1.3), beam(P, [x, TOP, -27.5], [x, 58, -19], 1.3));
      for (const z of [-50, -66, -79]) g.add(beam(P, [x, 57.5, -19], [x, TOP, z], 0.28));
      g.add(beam(P, [x, 57.5, -19], [x, TOP, 22], 0.36));
      g.add(beam(S.cable, [x - 0.3, 58, -19.5], [x - 0.3, TOP + 0.2, -79], 0.07), beam(S.cable, [x + 0.3, 58, -19.5], [x + 0.3, TOP + 0.2, -79], 0.07));
    }
    g.add(box(P, 8.4, 1.6, 1.8, cx, 57.4, -19, 0, 0), box(S.grey, 2.2, 1.4, 2.2, cx, 59, -19, 0, 0));
    // the machinery house on the back reach, louvres down its flank, a door and a stair
    g.add(box(S.house, 11, 5.4, 15, cx, TOP, 13, 0, 0), box(S.grey, 11.4, 0.3, 15.4, cx, TOP + 5.4, 13, 0, 0));
    for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) g.add(panel(S.dark, 2, 1.1, cx + sx * 5.51, TOP + 3.2, 7.8 + k * 3.4, sx * Math.PI / 2));
    g.add(panel(S.dark, 1.1, 2.1, cx, TOP + 1.05, 20.51, 0));
    // the trolley: a frame on four wheels on the rails, sheaves, the cab hung under it, the hoist ropes, the spreader
    g.add(box(S.grey, 8.6, 1.4, 6.4, cx, TOP + 0.15, ZT, 0, 0));
    for (const x of [cx - 3.5, cx + 3.5]) for (const z of [ZT - 2.4, ZT + 2.4]) g.add(wheel(S.dark, 0.4, 0.3, x, TOP + 0.4, z).rotateY(Math.PI / 2));
    for (const x of [cx - 1.4, cx + 1.4]) g.add(cyl(S.dark, 0.6, 0.3, x, TOP + 1.55, ZT, 16));
    const cab = new THREE.Group();
    cab.position.set(cx - 1.6, H - 3.6, ZT - 3.6);
    cab.add(box(S.white, 2.8, 2.6, 3.2, 0, 0, 0, 0, 0), box(S.grey, 3.0, 0.25, 3.4, 0, 2.6, 0, 0, 0));
    cab.add(panel(S.glass, 2.6, 1.5, 0, 1.4, 1.61, 0), panel(S.glass, 3.0, 1.5, -1.41, 1.4, 0, -Math.PI / 2), panel(S.glass, 3.0, 1.5, 1.41, 1.4, 0, Math.PI / 2));
    cab.add(panel(S.glass, 2.6, 1.8, 0, 1.2, -1.61, Math.PI));
    for (const x of [-1, 1]) cab.add(box(S.grey, 0.16, 3.4, 0.16, x, 2.8, 1.2, 0, 0));
    g.add(cab);
    const hook = 24;
    for (const x of [cx - 1.2, cx + 1.2]) for (const z of [ZT - 0.8, ZT + 0.8]) g.add(beam(S.cable, [x, TOP + 0.1, z], [x, hook + 0.9, z], 0.06));
    g.add(box(S.spreader, 2.8, 0.9, 1.6, cx, hook, ZT, 0, 0)); // the head block
    g.add(box(S.spreader, 12.2, 0.55, 2.0, cx, hook - 0.55, ZT, 0, 0), box(S.dark, 0.5, 0.3, 2.5, cx - 5.9, hook - 0.85, ZT, 0, 0), box(S.dark, 0.5, 0.3, 2.5, cx + 5.9, hook - 0.85, ZT, 0, 0));
    g.add(box(load, 12.1, 2.55, 2.44, cx, hook - 3.4, ZT, 0, 0));
    for (let z = -76; z <= 18; z += 16) for (const x of [cx - 3.5, cx + 3.5]) g.add(box(S.bulb, 0.8, 0.25, 0.5, x, H - 0.25, z, 0, 0)); // floodlights under the boom
  };
  crane(-22, S.red, boxes[1]);
  crane(40, S.blue, boxes[2]);

  // the ship at the berth, bow to the left: a lofted hull, the red bottom up to a boot-top at the waterline, the
  // forecastle rising at the bow, her name, hawse pipe and anchor, hatch covers, boxes on deck, the deckhouse and funnel
  const hull: Hull = { xs: 128, L: 190, zc: -47, B: 30, keel: -12, deck: 7.6, rake: 7 };
  const top = (u: number) => hull.deck + 2.4 * smooth(0.8, 1, u);
  g.add(hullBand(hull, S.bottom, () => hull.keel, () => 1.3)); // she rides light: the red bottom shows above the water
  g.add(hullBand(hull, S.hull, () => 1.3, (u) => top(u) - 0.35));
  g.add(hullBand(hull, S.white, (u) => top(u) - 0.35, top));
  const outline: THREE.Vector2[] = [];
  for (let i = 0; i <= 60; i++) { const u = i / 60; outline.push(new THREE.Vector2(hullX(hull, u, hull.deck), -(hull.zc + hb(hull, u, hull.deck)))); }
  for (let i = 60; i >= 0; i--) { const u = i / 60; outline.push(new THREE.Vector2(hullX(hull, u, hull.deck), -(hull.zc - hb(hull, u, hull.deck)))); }
  const deck = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(outline)).rotateX(-Math.PI / 2).translate(0, hull.deck - 0.05, 0));
  deck.userData.surface = S.deck;
  deck.receiveShadow = true;
  g.add(deck);
  // the transom
  g.add(box(S.hull, 0.3, hull.deck - 1.3, hull.B * 0.9, hull.xs + 0.1, 1.3, hull.zc, 0, 0), box(S.bottom, 0.3, 13.3, hull.B * 0.72, hull.xs + 0.1, -12, hull.zc, 0, 0));
  // her name on the bow, the hawse pipe and the anchor
  const side = (u: number, y: number) => {
    const z = hull.zc + hb(hull, u, y), x = hullX(hull, u, y);
    const ang = Math.atan2(hb(hull, u + 0.01, y) - hb(hull, u - 0.01, y), hullX(hull, u - 0.01, y) - hullX(hull, u + 0.01, y));
    return { x, z, ang };
  };
  const nm = side(0.7, 5.4);
  g.add(panel(name, 13, 1.45, nm.x, 5.4, nm.z + 0.12, nm.ang));
  const hw = side(0.93, 6.2);
  g.add(panel(S.dark, 1.4, 1.0, hw.x, 6.2, hw.z + 0.1, hw.ang), box(S.dark, 1.0, 2.2, 0.5, hw.x + 0.3, 3.6, hw.z + 0.15, hw.ang, 0));
  // hatch covers and the boxes on deck, clear of the deckhouse, inside the hull's lines
  const DH = 12;
  for (let bx = -54.2; bx < 120; bx += 13.4) {
    if (Math.abs(bx - DH) < 15) continue;
    const u0 = (hull.xs - (bx + 6.2)) / hull.L, u1 = (hull.xs - (bx - 6.2)) / hull.L;
    const half = Math.min(hb(hull, u0, hull.deck), hb(hull, u1, hull.deck)) - 1.4;
    if (half < 5) continue;
    g.add(box(S.grey, 12.6, 0.7, half * 2, bx, hull.deck, hull.zc, 0, 0));
    const tiers = 1 + Math.floor((noise(bx * 0.04, 7) * 0.5 + 0.5) * 4);
    for (let r = -5; r <= 5; r++) {
      const z = hull.zc + r * 2.55;
      if (Math.abs(z - hull.zc) + 1.22 > half) continue;
      const n = Math.max(1, tiers - (Math.abs(r) > 3 ? 1 : 0) - (rnd() < 0.2 ? 1 : 0));
      for (let k = 0; k < n; k++) g.add(box(pick(), 12.1, 2.55, 2.44, bx, hull.deck + 0.7 + k * 2.6, z, 0, 0));
    }
  }
  // the deckhouse: six decks of cabins, the wheelhouse across the full beam with its wings, a mast with radar, the funnel
  g.add(building({ x: DH, z: hull.zc, w: 12, d: 22, floors: 6, floorH: 2.9, base: hull.deck, wall: S.white, trim: S.white, glass: S.glass, roof: 'flat', clutter: false, facades: [{ side: 'nx', cols: 4 }, { side: 'pz', cols: 4 }, { side: 'px', cols: 4 }] }));
  const wh = hull.deck + 6 * 2.9;
  // deck rails round each level of the house, an outside stair, a lifeboat on its davits
  for (let k = 1; k <= 6; k++) {
    const y = hull.deck + k * 2.9;
    g.add(box(S.white, 12.4, 0.08, 0.08, DH, y + 1.0, hull.zc + 11.4, 0, 0), box(S.white, 12.4, 0.06, 0.06, DH, y + 0.5, hull.zc + 11.4, 0, 0));
    g.add(box(S.white, 12.4, 0.12, 0.8, DH, y - 0.06, hull.zc + 11.4, 0, 0));
  }
  for (let k = 0; k < 6; k++) g.add(beam(S.grey, [DH + 5.4, hull.deck + k * 2.9, hull.zc + 11.5], [DH + 2.6, hull.deck + (k + 1) * 2.9, hull.zc + 11.5], 0.7, 0.12));
  const boat = new THREE.Mesh(new THREE.CapsuleGeometry(1.3, 5.4, 6, 12).rotateZ(Math.PI / 2).scale(1, 0.85, 1));
  boat.position.set(DH - 1, hull.deck + 2 * 2.9 + 1.4, hull.zc + 13.4);
  boat.userData.surface = { key: 'cd-boat', color: '#ee6a1f', rough: 0.45 } satisfies Surface;
  boat.castShadow = boat.receiveShadow = true;
  g.add(boat);
  // the davits: a post on the boat deck, an arm reaching out over the boat, the falls down to its lifting hooks
  const arm = hull.deck + 3 * 2.9 + 1.4, boatTop = boat.position.y + 1.1;
  for (const o of [-2.8, 2.8]) {
    const x = DH - 1 + o;
    g.add(box(S.grey, 0.4, arm - (hull.deck + 2 * 2.9) + 0.2, 0.4, x, hull.deck + 2 * 2.9, hull.zc + 11.4, 0, 0));
    g.add(beam(S.grey, [x, arm, hull.zc + 11.4], [x, arm + 0.3, hull.zc + 13.9], 0.34), box(S.dark, 0.3, 0.3, 0.3, x, arm + 0.05, hull.zc + 13.85, 0, 0));
    for (const dz of [-0.12, 0.12]) g.add(beam(S.cable, [x, arm + 0.1, hull.zc + 13.85 + dz], [x, boatTop - 0.05, hull.zc + 13.4 + dz], 0.05));
    g.add(box(S.dark, 0.5, 0.25, 0.3, x, boatTop - 0.15, hull.zc + 13.4, 0, 0)); // the hook on its lifting eye
  }
  g.add(box(S.white, 9, 3.2, 33, DH - 1, wh, hull.zc, 0, 0), box(S.grey, 9.4, 0.3, 33.4, DH - 1, wh + 3.2, hull.zc, 0, 0));
  g.add(panel(S.glass, 31, 1.6, DH - 5.51, wh + 1.9, hull.zc, -Math.PI / 2), panel(S.glass, 7.6, 1.6, DH - 1, wh + 1.9, hull.zc + 16.51, 0));
  g.add(cyl(S.white, 0.25, 7, DH - 1, wh + 3.5, hull.zc, 10), box(S.dark, 4.2, 0.3, 0.6, DH - 1, wh + 7.6, hull.zc, 0, 0), box(S.white, 2.2, 0.2, 0.2, DH - 1, wh + 9.2, hull.zc, 0, 0));
  g.add(box(S.white, 6, 9, 7, DH + 9, hull.deck + 15, hull.zc, 0, 0), box(S.red, 6.1, 1.6, 7.1, DH + 9, hull.deck + 21.4, hull.zc, 0, 0), box(S.dark, 6.2, 0.6, 7.2, DH + 9, hull.deck + 24, hull.zc, 0, 0));
  // mooring lines from the fairleads to the bollards: head line, breast lines and springs
  const lineAt = (u: number, bx: number) => { const s = side(u, top(u) - 0.6); rope(g, S.line, [s.x, top(u) - 0.6, s.z + 0.1], [bx, 0.5, -29.4], 0.9, 0.11); };
  lineAt(0.97, -58); lineAt(0.95, -44); lineAt(0.86, -16); lineAt(0.78, 0); lineAt(0.45, 44); lineAt(0.2, 72);
  // the far shore across the harbour
  g.add(terrain(S.land, {
    x: 0, z: -900, size: 2400, cells: 160,
    height: (x, z) => (z < -700 ? (30 + 70 * (fbm(x * 0.003, z * 0.003, 4) * 0.5 + 0.5)) * smooth(-700, -900, z) : -6),
    paint: (_x, _z, y, slope) => new THREE.Color('#7d8a5a').lerp(new THREE.Color('#8f877b'), smooth(0.35, 0.6, slope) + smooth(60, 110, y) * 0.4),
  }));
  // the box yard behind the camera, a terminal sign, a life ring on its post at the quay edge
  for (const sd of [-1, 1]) for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) {
    const x = sd * (10.5 + c * 3.1), z = 18 + r * 13.4, n = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) g.add(box(pick(), 2.44, 2.55, 12.1, x, k * 2.6, z, 0, 0));
  }
  postSign(g, S.dark, portSign, 4.4, 0.63, 6.4, -7, 0, 2.2);
  g.add(box(S.dark, 0.1, 1.7, 0.1, -9, 0, -28.95, 0, 0), box(S.red, 0.95, 0.95, 0.05, -9, 0.75, -28.88, 0, 0));
  const lights: V3[] = [];
  for (const [x, z] of [[-30, 30], [30, 30]] as const) {
    g.add(cyl(S.dark, 0.35, 26, x, 0, z, 10, 0.25), box(S.dark, 4, 0.4, 1, x, 26, z, 0, 0));
    for (const o of [-1.4, 0, 1.4]) g.add(box(S.bulb, 1, 0.5, 0.2, x + o, 25.6, z - 0.6, 0, 0));
    lights.push([x, 25, z - 1]);
  }
  g.add(flat(S.oil, 2.4, 1.6, 1.5, 0.012, -2), flat(S.oil, 1.8, 1.2, -2.4, 0.012, 9));
  const [ring] = await Promise.all([
    place(g, 'lifebuoy', -9, 1.22, -28.84, 0),
    place(g, 'wooden_crate_01', 7.6, 0, -3.4, 0.4),
    place(g, 'wooden_crate_01', 7.8, 0.55, -3.3, 1.0),
    place(g, 'plastic_crate_01', 8.6, 0, -1.8, 0.3),
    place(g, 'barrel_03', -6.8, 0, -5.4, 0.2, 1, clean),
    place(g, 'barrel_03', -7.5, 0, -4.6, 1.0, 1, clean),
    place(g, 'trashbag', -6.4, 0, -3.4, 0.4),
    place(g, 'utility_box_01', -8.4, 0, 3.4, Math.PI / 2),
  ]);
  ring.rotation.x = Math.PI / 2;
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
    dam: { key: 'pr-dam', color: '#c9c4b8', tex: 'brushed_concrete', tile: 6, tint: '#eeeae0', grime: 0.5 },
    crest: { key: 'pr-crest', color: '#4a4c4e', tex: 'asphalt_02', tile: 5, rough: 0.6 },
    foam: { key: 'pr-foam', color: '#eef3f2', rough: 0.85 },
    rail: { key: 'pr-rail', color: '#9aa0a4', metal: 0.8, rough: 0.35 },
    wood: { key: 'pr-wood', color: '#5e4a3c', rough: 0.95 },
    trunk: { key: 'pr-trunk', color: '#3f3630', rough: 0.95 },
    core: { key: 'pr-core', color: '#22331d', rough: 0.95 },
    bulb: { key: 'pr-bulb', color: '#fff1d6', glow: '#fff1d6', glowI: 2, flat: true },
  } satisfies Record<string, Surface>;
  const scenic = sign('pr-scenic', 'SCENIC VIEW', 3.2, { bg: '#5a3a22', fg: '#f2e6cf', border: '#f2e6cf', sub: 'REDTAIL DAM · RESERVOIR' });
  const ridge = sign('pr-ridge', 'PINE RIDGE RD', 4.6, { bg: '#1d5a3e', fg: '#ffffff', border: '#ffffff' });

  // the road along x on a shelf cut into the ridge; a gravel pull-off on the valley side. The valley falls away to -z,
  // narrows to a rock gorge at the dam and opens round the reservoir behind it, mountains closing it far off.
  road(g, S, 700, 0, 7, Math.PI / 2);
  g.add(flat(S.gravel, 30, 8, 0, -0.01, -0.8));
  const DAM_Z = -640, LAKE_Y = -85, FLOOR = -160, CREST = LAKE_Y + 4;
  const bend = (z: number) => 16 * Math.sin(z * 0.007);
  const h = (x: number, z: number) => {
    if (z > 2.5) return smooth(14, 44, z) * (30 + 60 * (fbm(x * 0.008, z * 0.008, 4) * 0.5 + 0.5)) - 0.05; // up the ridge
    const fall = Math.max(0, -z - 9);
    const ax = Math.abs(x - bend(z) * smooth(40, 300, fall));
    const w = z > DAM_Z ? 40 + (z - DAM_Z) * 0.32 : 40 + Math.min(420, (DAM_Z - z) * 1.1);
    const k = 0.42 + 0.72 * Math.exp(-(((z - DAM_Z) / 90) ** 2));
    let y = Math.max(-fall * 0.62, FLOOR) - 0.05 + Math.min(Math.max(0, ax - w) * k, 210) * smooth(10, 90, fall);
    y += fbm(x * 0.01, z * 0.01, 4) * 8 * smooth(6, 40, fall) * smooth(10, 30, ax);
    y += smooth(DAM_Z - 250, DAM_Z - 620, z) * (230 + 110 * (fbm(x * 0.004, z * 0.004, 3) * 0.5 + 0.5)); // mountains closing the view inside the camera's 1.4 km
    if (fall > 262 && z > DAM_Z && ax < 12) y = Math.min(y, FLOOR - 1.2); // the river's bed below the dam
    if (z <= DAM_Z) y = Math.min(y, y - (1 - smooth(w * 0.5, w, ax)) * 40); // the flooded valley
    const crag = real(st) ? 18 * (1 - Math.abs(fbm(x * 0.012 + 3, z * 0.012, 4))) ** 2 * smooth(30, 120, ax - w) * smooth(150, 300, fall) : 0;
    return y + crag;
  };
  g.add(terrain(S.land, {
    x: 0, z: -900, size: 2600, cells: 380, height: h,
    paint: (x, z, y, slope) => {
      // forest floor under a canopy: dark, blotched by crowns at two scales, browner and thinner toward the tops
      const n = noise(x * 0.05, z * 0.05) * 0.5 + 0.5, crowns = noise(x * 0.22, z * 0.22) * 0.5 + 0.5;
      const floor = ramp([[0, '#1d2f1b'], [0.5, '#253a21'], [1, '#2f4527']])(n).multiplyScalar(0.8 + crowns * 0.35);
      const c = floor.lerp(new THREE.Color('#5b6a3c'), smooth(30, 110, y) * 0.6);
      return c.lerp(new THREE.Color('#6d6a60'), smooth(0.8, 1.05, slope));
    },
  }));
  // Redtail Dam: a concrete arch, convex to the reservoir, its downstream face battered; a road along the crest between
  // parapets with lamps, a gated spillway in the middle pouring white water down the face into a plunge pool
  const R = 300, segs = 13, da = 0.075, base = FLOOR - 12, tall = CREST - base;
  const profile = new THREE.Shape([
    new THREE.Vector2(4, base), new THREE.Vector2(4, CREST), new THREE.Vector2(-4, CREST), new THREE.Vector2(-4 - 0.36 * tall, base),
  ]); // shape x = -(downstream distance), so the face battered toward the camera
  const chord = 2 * R * Math.sin(da / 2) + 0.4;
  const segGeo = new THREE.ExtrudeGeometry(profile, { depth: chord, bevelEnabled: false }).translate(0, 0, -chord / 2).rotateY(Math.PI / 2);
  const crestAt = (a: number) => ({ x: R * Math.sin(a), z: DAM_Z + R * (1 - Math.cos(a)) });
  for (let i = -(segs - 1) / 2; i <= (segs - 1) / 2; i++) {
    const a = i * da, p = crestAt(a), spill = i === 0;
    const m = new THREE.Mesh(segGeo);
    m.position.set(p.x, spill ? -4.5 : 0, p.z);
    m.rotation.y = -a;
    m.userData.surface = S.dam;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    const seg = new THREE.Group();
    seg.position.set(p.x, CREST, p.z);
    seg.rotation.y = -a;
    if (spill) {
      // the spillway: four piers carrying a walkway over the gates, the water sheeting down the face
      for (const o of [-10.5, -3.5, 3.5, 10.5]) seg.add(box(S.dam, 1.4, 6, 8, o, -4.5, 0, 0, 0));
      seg.add(box(S.dam, chord, 0.6, 3.2, 0, 1.5, 0.6, 0, 0));
      const drop = new THREE.Mesh(new THREE.PlaneGeometry(chord - 2, Math.hypot(tall, 0.36 * tall)));
      drop.rotation.set(-Math.PI / 2 + Math.atan2(tall, 0.36 * tall), 0, 0);
      drop.position.set(0, -4.5 - tall / 2, 4 + 0.18 * tall + 0.25);
      drop.userData.surface = S.foam;
      seg.add(drop);
    } else {
      seg.add(box(S.crest, chord, 0.1, 6.4, 0, 0, 0, 0, 0));
      for (const o of [-3.7, 3.7]) seg.add(box(S.dam, chord, 1.1, 0.5, 0, 0, o, 0, 0));
      if (i % 2 === 0) seg.add(cyl(S.rail, 0.1, 5, 0, 1.1, 3.4, 8), box(S.bulb, 0.6, 0.2, 0.3, 0, 6.1, 3.0, 0, 0));
    }
    g.add(seg);
  }
  // the reservoir, held to the dam's upstream face; the plunge pool and the river leaving it down the gorge
  const shore: THREE.Vector2[] = [];
  for (let k = 0; k <= 40; k++) {
    const a = -0.6 + (1.2 * k) / 40, p = crestAt(a);
    shore.push(new THREE.Vector2(p.x - 4 * Math.sin(a), -(p.z - 4 * Math.cos(a) + 0.5)));
  }
  shore.push(new THREE.Vector2(1400, -(DAM_Z - 1600)), new THREE.Vector2(-1400, -(DAM_Z - 1600)));
  const lake = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(shore)).rotateX(-Math.PI / 2).translate(0, LAKE_Y, 0));
  lake.userData.surface = S.water;
  lake.receiveShadow = true;
  g.add(lake);
  const toe = DAM_Z + 4 + 0.36 * tall;
  g.add(flat(S.foam, 26, 16, bend(toe + 6) * 0.5, FLOOR - 0.4, toe + 6));
  for (let z = toe; z < -270; z += 20) g.add(flat(S.water, 24, 21, bend(z + 10), FLOOR - 0.5, z + 10, Math.atan(16 * 0.007 * Math.cos((z + 10) * 0.007))));
  g.add(box(S.dam, 26, 9, 12, 36, FLOOR - 1, toe + 14, 0, 0), box(S.crest, 27, 0.5, 13, 36, FLOOR + 8, toe + 14, 0, 0)); // the powerhouse
  // guard rail along the pull-off edge, signs
  for (let x = -14; x <= 14; x += 2) g.add(box(S.wood, 0.2, 1.15, 0.2, x, -0.4, -5.4, 0, 0));
  g.add(box(S.rail, 28.4, 0.32, 0.08, 0, 0.42, -5.55, 0, 0));
  postSign(g, S.wood, scenic, 2.2, 0.69, 12.5, 2.6, -0.2, 0.9);
  postSign(g, S.rail, ridge, 2.4, 0.52, -18, 12.2, 0.1, 1.6, -0.1);
  // the forest: thick up the ridge behind and down every slope, thinning only toward the highest tops; nothing on the
  // water, the dam or the river, and nothing tall enough in the view to hide the dam from the road
  const eye = { x: 1.4, y: 3.1, z: 4.6 }, sight = (CREST - eye.y) / Math.hypot(DAM_Z - eye.z, 0);
  const fir: [number, number, number, number][] = [];
  const near: [number, number, number, number][] = [];
  const far: [number, number, number, number][] = [];
  for (let i = 0; i < (real(st) ? 30000 : 6000); i++) {
    const z = 200 - rnd() * 1900, x = (rnd() - 0.5) * 2 * (160 + Math.max(0, -z) * 0.95), y = h(x, z);
    if (Math.abs(z - 4) < 12 && Math.abs(x) < 360) continue;
    if (z < DAM_Z + 40 && y < LAKE_Y + 2) continue;
    if (Math.abs(z - DAM_Z - 20) < 60 && Math.abs(x) < 150) continue;
    const ht = 14 + rnd() * 12, d = Math.hypot(x - eye.x, z - eye.z);
    if (z < -6 && z > DAM_Z && Math.abs(x) < 30 + d * 0.32 && y + ht > eye.y + sight * d - 6) continue;
    if (rnd() < smooth(-20, 60, y) * 0.85) continue;
    (d < 70 ? near : d < 320 || !real(st) ? fir : far).push([x, y - 0.4, z, ht]);
  }
  for (const [x, z] of [[-14, -20], [-17, -9], [-21, -14], [16, -22], [18, -10], [23, -16], [-26, 22], [-8, 20], [10, 24], [24, 18]] as const) near.push([x, h(x, z) - 0.3, z, 15 + rnd() * 6]);
  forest(g, st, 'pr', fir, S.trunk);
  if (far.length) g.add(pines({ key: 'pr-far', color: '#24391f', rough: 0.95, veg: true }, S.trunk, far)); // distant firs as simple cones
  if (real(st)) g.add(closeFirs(firTex('pr-near-fir', '#5b7a4c', '#24361f'), S.trunk, S.core, near));
  else forest(g, st, 'pr-near', near, S.trunk, true);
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
        { id: 3930, x: -6.6, z: -9.6, ry: 0.9, pose: 'point', phone: [-4.6, -10.4, 0.2] },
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
      hero: { pos: [2.6, 1.6, 1.6], look: [-3.7, 2.6, -12.6], fov: 58, ride: 0.95 },
      phone: { pos: [-3.4, 1.6, 2.4], look: [-4, 3.6, -14], fov: 64, ride: 0.95 },
      wide: { pos: [34, 20, 40], look: [-6, 0, -10], fov: 50, ride: 0.55 },
    },
    build: forks,
  },
  docks: {
    id: 'docks', name: 'Container Docks', where: 'Berth 2, Saltmarsh Container Terminal', light: 'sunny afternoon', ...light('saltmarsh'),
    cast: {
      foxes: [
        { id: 2650, x: -2.0, z: 2.6, ry: 0.9, pose: 'point' },
        { id: 5150, x: 0.5, z: 3.8, ry: -0.15, pose: 'hips' },
      ],
      parked: [{ bike: 'scrambler', x: 2.7, z: 2.0, ry: -2.3 }, { bike: 'lowrider', x: -4.3, z: 0.6, ry: 0.9, rider: 1 }],
      rider: { bike: 'dirt_bike', fox: 3930, from: [60, -15], to: [-60, -15], speed: 7 },
    },
    shots: {
      hero: { pos: [2.2, 1.65, 9.5], look: [-14, 12.3, -38], fov: 62, ride: 0.62 },
      phone: { pos: [0.6, 1.6, 9.6], look: [-8, 14, -38], fov: 72, ride: 0.62 },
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
      parked: [{ bike: 'dirt_bike', x: 4.4, z: -1.2, ry: 2.2, lean: 0.24 }, { bike: 'scrambler', x: -6.4, z: -0.8, ry: 0.4, rider: 4804 }],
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
