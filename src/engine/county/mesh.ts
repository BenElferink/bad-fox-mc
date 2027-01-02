// Meshes of a county, built from its world (world.ts): ground tiles at any detail, the roads (decks, bridges with
// parapets and piers, junction plates), and the water. Every mesh carries a Surface (look/surface.ts), so the look
// decides its material. Geometry is in metres; UVs are in metres so a texture's tile holds everywhere.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, smooth } from '../noise';
import type { Surface } from '../look/surface';
import { BED, lineLevels, lineTaper, SEA, VERGE, type CountyWorld, type Roadway } from './world';
import { polylineNearest, polySigned } from './geom';
import type { RoadClass, Water, XZ } from './types';

const tag = (m: THREE.Mesh, s: Surface, cast = !s.flat) => {
  m.userData.surface = s;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
};

/**
 * The scanned textures the ground blends (at most four): those of the surfaces off the roads (each district's ground,
 * its beach, the beds of the marsh and the wash), in the surface table's order.
 */
export function groundTextures(world: CountyWorld) {
  const S = world.surfaces.surfaces, C = world.county;
  const ids = [...C.districts.flatMap((d) => [d.offroad, ...(d.shore ? [d.shore.surface] : [])]), ...C.water.flatMap((w) => (w.surface ? [w.surface] : []))];
  const tex: { tex: string; tile: number }[] = [];
  for (const id of ids) {
    const s = S[id];
    if (s?.tex && !tex.some((t) => t.tex === s.tex) && tex.length < 4) tex.push({ tex: s.tex, tile: s.tile ?? 3 });
  }
  return tex;
}

/** the ground's own surface: vertex-coloured from the surface table, its textures blended in, rock strata up the steep faces */
export function groundSurface(world: CountyWorld): Surface {
  const strata = world.county.districts.find((d) => d.terrain.strata)?.terrain.strata;
  return { key: 'county-ground', color: '#ffffff', vcol: true, rough: 0.95, strata, splat: groundTextures(world) };
}

/**
 * The ground's colour and texture weights at a point, for tiles and horizon alike: off the roads each district's
 * ground, blended across borders, and the beach, varied in patches, turning to rock on steep faces (`up`: the normal's
 * y). Writes into `c` and `sw` (one weight per texture of `groundTextures`).
 */
export function groundPaint(world: CountyWorld) {
  const S = world.surfaces.surfaces, tex = groundTextures(world).map((t) => t.tex), colour = new Map<string, THREE.Color>();
  const shade = (s: string) => {
    let c = colour.get(s);
    if (!c) colour.set(s, (c = new THREE.Color(S[s]?.color ?? '#808080')));
    return c;
  };
  const weights = (id: string, w: number, into: number[]) => {
    const k = tex.indexOf(S[id]?.tex ?? '');
    if (k >= 0) into[k] += w;
  };
  const rock = new THREE.Color('#8a7464'), caprock = new THREE.Color('#b66a44'), mud = new THREE.Color('#4f4a38'), tmp = new THREE.Color();
  const offroad = new Set(world.county.districts.flatMap((d) => [d.offroad, ...(d.shore ? [d.shore.surface] : [])]));
  return (x: number, z: number, up: number, c: THREE.Color, sw: number[]) => {
    sw.fill(0);
    const g = world.ground(x, z);
    // (under a road the ground takes its surroundings' colour, so none of the road's colour bleeds out past its edges)
    if (!g.road && (g.water || !offroad.has(g.surface))) {
      const id = g.water ? 'gravel' : g.surface;
      c.copy(shade(id));
      weights(id, 1, sw);
    } else {
      c.setRGB(0, 0, 0);
      const b = world.shore(x, z), sh = world.groundDistrict(x, z).shore, land = sh ? 1 - b : 1;
      for (const [d, w] of world.districtWeights(x, z)) {
        c.add(tmp.copy(shade(d.offroad)).multiplyScalar(w));
        weights(d.offroad, w * land, sw);
      }
      if (b > 0 && sh) {
        c.lerp(shade(sh.surface), b);
        weights(sh.surface, b, sw);
      }
    }
    c.multiplyScalar(0.92 + 0.16 * fbm(x * 0.013, z * 0.013, 3) + 0.06 * fbm(x * 0.11, z * 0.11, 2));
    // how much of this ground belongs to a district with rock strata: there the shader draws the cliffs itself (bands,
    // ledges, fractures, weathering streaks), finer than any vertex could; elsewhere steep faces are plain rock
    let strata = 0;
    for (const [d, w] of world.districtWeights(x, z)) if (d.terrain.strata) strata += w;
    const steep = smooth(0.35, 0.7, 1 - up) * (1 - strata);
    for (let i = 0; i < sw.length; i++) sw[i] *= 1 - steep;
    c.lerp(rock, steep);
    // a mesa's cap is weathered caprock, redder than the flats round it, so from far off it reads as a table and not
    // just a ring of cliff
    const cap = world.mesaCap(x, z);
    if (cap > 0) c.lerp(caprock, cap * 0.55);
    // damp, darker ground along the water's edge
    const wet = world.wetness(x, z);
    if (wet > 0) c.lerp(mud, wet * 0.6);
    // (what the shader takes as strata is only the mesas' walls and ledges, so where a wall meets its talus follows
    // the mesa's own outline and not the triangles of the ground grid)
    return strata * world.mesaWall(x, z);
  };
}

/** the side of a tile: its neighbour there is coarser by this step, or the edge stands alone */
export type Coarser = { n?: number; e?: number; s?: number; w?: number };

/** a ground tile's height at (x, z) for a tile of `step` metre cells */
export function tileHeight(world: CountyWorld, x: number, z: number, step: number) {
  let y = world.height(x, z);
  // a tile's straight edges would cut across a road's graded bed and poke over the deck's edge in teeth: near a
  // road it stays under the deck, for every road that close (at a junction the land must stay under the narrower
  // road's deck too, or it pokes through it in a step). A coarse tile drops every corner within 1.5 cells; a fine
  // one holds its corners to the bed (already a few centimetres under the deck) across the verge, where the graded
  // ground is at the bed anyway (only another road's grading can lift it there). (A ditch under the verge left the
  // verge's outer edge standing proud of the land, and the ambient occlusion drew that lip as a dark crease along every
  // road. Holding corners to the bed 1.5 m past the verge left a step where a road is cut into rising land, the graded
  // height's rise at that distance.)
  for (const r of world.roadsNear(x, z, step * 1.5 + 12)) {
    if (r.road.bridge[r.i]) continue;
    const half = r.road.width / 2;
    if (step > 4) { if (r.d < half + step * 1.5) y = Math.min(y, r.y - 0.3); }
    else if (r.d < half + VERGE) y = Math.min(y, r.y - BED);
  }
  // and under a junction's apron, out past its kerb arcs as under a deck's edge: round the arcs there is no verge, and
  // the land's cells, standing above the plate where a junction sits in a cutting, cut its edge in teeth
  for (const ap of junctions(world).apronsNear(x, z)) {
    const reach = step > 4 ? step * 1.5 : VERGE;
    if (polySigned(x, z, ap.poly) < -reach) continue;
    // (under the lowest of the plate's roads there: the plate follows whichever road is nearest each of its points)
    let top = Infinity;
    for (const r of world.roadsNear(x, z, 40)) if (!r.road.bridge[r.i]) top = Math.min(top, r.y);
    if (top < Infinity) y = Math.min(y, top - (step > 4 ? 0.3 : BED));
  }
  // a coarse tile's corner next to a river stays under its water: a cell wider than the channel, spanning it from bank to
  // bank, drew the land over the river in ragged patches (a fine tile's cells follow the channel itself)
  if (step > 4) {
    const lv = world.riverNear(x, z, step);
    if (lv !== null) y = Math.min(y, lv - 0.3);
  }
  return y;
}

/** the cell size of the finest ground tiles, those near the view (stream/chunks.ts DETAIL[0]); their grid is the world's */
const FINE = 4;
/**
 * The finest ground tile's own surface at (x, z): the height its triangles draw there, and (into `n`) its shading
 * normal, interpolated the way the tile's are. `memo` keeps the grid corners' heights between calls.
 */
export function fineGround(world: CountyWorld, memo: Map<number, number>, x: number, z: number, n?: THREE.Vector3) {
  const H = (i: number, j: number) => {
    const k = (i + 8192) * 16384 + (j + 8192);
    let y = memo.get(k);
    if (y === undefined) memo.set(k, (y = tileHeight(world, i * FINE, j * FINE, FINE)));
    return y;
  };
  const i = Math.floor(x / FINE), j = Math.floor(z / FINE), fx = x / FINE - i, fz = z / FINE - j;
  // the tile splits each cell along the diagonal from (i+1, j) to (i, j+1) (groundTile's index order)
  const w: [number, number, number][] = fx + fz <= 1
    ? [[i, j, 1 - fx - fz], [i + 1, j, fx], [i, j + 1, fz]]
    : [[i + 1, j + 1, fx + fz - 1], [i, j + 1, 1 - fx], [i + 1, j, 1 - fz]];
  let y = 0;
  if (n) n.set(0, 0, 0);
  for (const [a, b, t] of w) {
    y += H(a, b) * t;
    if (n) n.add(new THREE.Vector3((H(a - 1, b) - H(a + 1, b)) * t, 2 * FINE * t, (H(a, b - 1) - H(a, b + 1)) * t));
  }
  n?.normalize();
  return y;
}

/**
 * A square ground tile: (x0, z0) its north-west corner, `size` metres a side, `cells` quads a side. Normals come from
 * the height function itself (one cell past the edge), so neighbouring tiles of any detail shade without seams; a
 * skirt hangs from the edges to hide any crack left, and an edge whose neighbour is coarser (`coarser`, by side) takes
 * that neighbour's edge, so tiles of different detail meet without a step.
 */
export function groundTile(world: CountyWorld, x0: number, z0: number, size: number, cells: number, coarser: Coarser = {}) {
  const n = cells + 1, step = size / cells;
  // heights one cell past every edge, for normals
  const H = new Float32Array((n + 2) * (n + 2));
  for (let j = -1; j <= n; j++)
    for (let i = -1; i <= n; i++) H[(j + 1) * (n + 2) + (i + 1)] = tileHeight(world, x0 + i * step, z0 + j * step, step);
  // where the neighbour is coarser, this tile's edge takes the neighbour's own edge (straight between its corners, at
  // its heights), so the two meet without a step: a step there, however small, was drawn as a dark crease
  const stitch = (S: number | undefined, at: (t: number) => [number, number], set: (k: number, y: number) => void) => {
    if (!S || S <= step) return;
    for (let k = 0; k < n; k++) {
      const t = k * step, t0 = Math.floor(t / S + 1e-9) * S, f = (t - t0) / S;
      const [ax, az] = at(t0), y0 = tileHeight(world, ax, az, S);
      if (f < 1e-9) { set(k, y0); continue; }
      const [bx, bz] = at(t0 + S);
      set(k, y0 + (tileHeight(world, bx, bz, S) - y0) * f);
    }
  };
  const put = (i: number, j: number, y: number) => (H[(j + 1) * (n + 2) + (i + 1)] = y);
  stitch(coarser.n, (t) => [x0 + t, z0], (k, y) => put(k, 0, y));
  stitch(coarser.s, (t) => [x0 + t, z0 + size], (k, y) => put(k, n - 1, y));
  stitch(coarser.w, (t) => [x0, z0 + t], (k, y) => put(0, k, y));
  stitch(coarser.e, (t) => [x0 + size, z0 + t], (k, y) => put(n - 1, k, y));
  const h = (i: number, j: number) => H[(j + 1) * (n + 2) + (i + 1)];
  const skirt = 4 * (n - 1); // the ring of edge vertices, again, hung below
  const pos = new Float32Array((n * n + skirt) * 3), nor = new Float32Array((n * n + skirt) * 3), col = new Float32Array((n * n + skirt) * 4), uv = new Float32Array((n * n + skirt) * 2);
  const splat = new Float32Array((n * n + skirt) * 4), paint = groundPaint(world), c = new THREE.Color(), sw = [0, 0, 0, 0], nv = new THREE.Vector3();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i, x = x0 + i * step, z = z0 + j * step, y = h(i, j);
      pos.set([x, y, z], k * 3);
      nv.set(h(i - 1, j) - h(i + 1, j), 2 * step, h(i, j - 1) - h(i, j + 1)).normalize();
      nor.set([nv.x, nv.y, nv.z], k * 3);
      uv.set([x, z], k * 2);
      const st = paint(x, z, nv.y, c, sw);
      splat.set(sw, k * 4);
      col.set([c.r, c.g, c.b, st], k * 4);
    }
  const ring: number[] = [];
  for (let i = 0; i < n; i++) ring.push(i);
  for (let j = 1; j < n; j++) ring.push(j * n + n - 1);
  for (let i = n - 2; i >= 0; i--) ring.push((n - 1) * n + i);
  for (let j = n - 2; j > 0; j--) ring.push(j * n);
  ring.forEach((src, r) => {
    const k = n * n + r;
    pos.set([pos[src * 3], pos[src * 3 + 1] - Math.max(3, step * 0.75), pos[src * 3 + 2]], k * 3);
    nor.set(nor.subarray(src * 3, src * 3 + 3), k * 3);
    col.set(col.subarray(src * 4, src * 4 + 4), k * 4);
    uv.set(uv.subarray(src * 2, src * 2 + 2), k * 2);
    splat.set(splat.subarray(src * 4, src * 4 + 4), k * 4);
  });
  const idx: number[] = [];
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      const a = j * n + i, b = a + 1, c2 = a + n, d = c2 + 1;
      idx.push(a, c2, b, b, c2, d);
    }
  for (let r = 0; r < ring.length; r++) {
    const a = ring[r], b = ring[(r + 1) % ring.length], A = n * n + r, B = n * n + ((r + 1) % ring.length);
    idx.push(a, b, A, b, B, A, a, A, b, b, A, B); // both faces: skirts are seen from either side
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4)); // alpha: how much the district has rock strata
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * The land beyond the tiles, out past where the haze closes in (32 km): one coarse mesh round the rectangle the tiles cover (`inner`, whose
 * edges it meets at tile spacing), its cells growing with distance. It stays a little under the tiles where they meet;
 * the tiles' skirts close the gap.
 */
export function horizonGround(world: CountyWorld, inner: { x0: number; z0: number; x1: number; z1: number }, step: number) {
  const out = [0, 256, 640, 1200, 2000, 3200, 5000, 8000, 12000, 18000, 26000, 32000];
  const axis = (a: number, b: number) => {
    const v = [...out.slice(1).reverse().map((o) => a - o)];
    for (let x = a; x <= b + 1e-6; x += step) v.push(x);
    return [...v, ...out.slice(1).map((o) => b + o)];
  };
  const xs = axis(inner.x0, inner.x1), zs = axis(inner.z0, inner.z1), nx = xs.length;
  const pos: number[] = [], col: number[] = [], splat: number[] = [], idx: number[] = [];
  const paint = groundPaint(world), c = new THREE.Color(), sw = [0, 0, 0, 0], e = 8;
  for (const z of zs)
    for (const x of xs) {
      const edge = x >= inner.x0 && x <= inner.x1 && z >= inner.z0 && z <= inner.z1;
      const y = world.height(x, z), up = 2 * e / Math.hypot(world.height(x - e, z) - world.height(x + e, z), 2 * e, world.height(x, z - e) - world.height(x, z + e));
      pos.push(x, y - (edge ? 4 : 0), z);
      const st = paint(x, z, up, c, sw);
      col.push(c.r, c.g, c.b, st);
      splat.push(...sw);
    }
  const inside = (x: number, z: number) => x > inner.x0 - 1e-6 && x < inner.x1 + 1e-6 && z > inner.z0 - 1e-6 && z < inner.z1 + 1e-6;
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      if (inside((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2)) continue; // the tiles are there
      const a = j * nx + i, b = a + 1, c2 = a + nx, d = c2 + 1;
      idx.push(a, c2, b, b, c2, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.filter((_, i) => i % 3 !== 1), 2));
  g.setAttribute('splat', new THREE.Float32BufferAttribute(splat, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g);
  m.userData.surface = groundSurface(world); // the tiles' own material, so the two meet without a seam
  m.receiveShadow = false;
  m.castShadow = false;
  m.name = 'horizon';
  return m;
}

// ---------------------------------------------------------------- roads

/** how far above the graded ground a road's surface sits, by class: where two roads overlap the bigger one shows */
const LIFT: Record<string, number> = { highway: 0.07, main: 0.062, street: 0.055, back: 0.05, dirt: 0.045, rail: 0.04 };
const DECK = 1.1; // bridge deck depth

/** each point's position and left normal; `start`/`end` replace the end tangents (unit [x, z]) where a road joins another */
function frames(r: Roadway, start?: [number, number], end?: [number, number]) {
  const last = r.pts.length - 1;
  return r.pts.map((p, i) => {
    const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(last, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    if (i === 0 && start) [tx, tz] = start;
    if (i === last && end) [tx, tz] = end;
    const L = Math.hypot(tx, tz) || 1;
    return { x: p[0], z: p[1], nx: -tz / L, nz: tx / L };
  });
}

/** the unit direction a road leaves a node by */
/** a road's point and direction `d` metres from one of its ends, along it */
function at(r: Roadway, node: string, d: number): { x: number; z: number; ux: number; uz: number } {
  const L = r.cum[r.cum.length - 1], s = r.from === node ? Math.min(d, L) : Math.max(0, L - d);
  let i = 0;
  while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
  const a = r.pts[i], b = r.pts[i + 1], len = r.cum[i + 1] - r.cum[i] || 1, u = (s - r.cum[i]) / len, sg = r.from === node ? 1 : -1;
  return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, ux: (sg * (b[0] - a[0])) / len, uz: (sg * (b[1] - a[1])) / len };
}

function away(r: Roadway, node: string): [number, number] {
  const [a, b] = r.from === node ? [r.pts[0], r.pts[1]] : [r.pts[r.pts.length - 1], r.pts[r.pts.length - 2]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
}

/**
 * A point on a road's deck edge `d` metres from `node` along it, as the deck draws it (each deck vertex is its frame's
 * point plus its normal times the offset, and the edge runs straight between them), and the edge's direction there,
 * away from the node. `side` 1 is the left edge looking away from the node, -1 the right.
 */
function deckEdge(r: Roadway, f: ReturnType<typeof frames>, node: string, d: number, side: number) {
  const L = r.cum[r.cum.length - 1], s = r.from === node ? Math.min(d, L) : Math.max(0, L - d), sg = r.from === node ? 1 : -1;
  let i = 0;
  while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
  const o = (r.width / 2) * side * sg, u = (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1);
  const ax = f[i].x + f[i].nx * o, az = f[i].z + f[i].nz * o, bx = f[i + 1].x + f[i + 1].nx * o, bz = f[i + 1].z + f[i + 1].nz * o;
  const len = Math.hypot(bx - ax, bz - az) || 1;
  return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, ux: (sg * (bx - ax)) / len, uz: (sg * (bz - az)) / len };
}

/**
 * A strip along a road between two offsets across it (metres along the road's left normal), each at its own height
 * above the road. Its face points up when `to` > `from`, and toward the left normal when the strip falls from `from`
 * to `to` (and the other way when it rises).
 */
function strip(r: Roadway, f: ReturnType<typeof frames>, from: number, to: number, y0: (i: number) => number, y1: (i: number) => number, keep: (i: number) => boolean) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let base = -1;
  for (let i = 0; i < f.length; i++) {
    if (!keep(i)) { base = -1; continue; }
    const k = pos.length / 3, F = f[i];
    pos.push(F.x + F.nx * from, r.y[i] + y0(i), F.z + F.nz * from, F.x + F.nx * to, r.y[i] + y1(i), F.z + F.nz * to);
    uv.push(from, r.cum[i], to, r.cum[i]);
    if (base >= 0) idx.push(base, base + 1, k, base + 1, k + 1, k);
    base = k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const VERGE_W = 1.8;
/** surfaces a road is laid in as a worn track in the land, not a deck of its own material */
const UNPAVED = new Set(['dirt', 'gravel']);
const PAINT_WHITE = '#e9e6dc', PAINT_YELLOW = '#d8a62a';
/** the dashes' period along a road, metres (3 m of paint, 6 m gap) */
const DASH = 9;

/**
 * A road class's markings as one texture laid over the whole deck: across it the road's width, along it one dash
 * period. Painted lines are thinner than a pixel a few hundred metres off; as a mipmapped, anisotropic texture they
 * fade out smoothly with distance instead of breaking into teeth along the road's edge.
 */
const markTextures = new Map<string, Surface>();
function markings(m: NonNullable<RoadClass['markings']>, width: number): Surface {
  const key = `marks-${m.edge ? 'e' : ''}${m.centre ?? ''}-${width}`;
  let s = markTextures.get(key);
  if (s) return s;
  const W = 512, H = 64, px = new Uint8Array(W * H * 4);
  const col = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  // a line `w` metres wide whose middle is `o` metres left of the centre, over rows v0..v1 of the period
  const line = (o: number, w: number, c: string, v0 = 0, v1 = 1) => {
    const [r, g, b] = col(c);
    for (let y = Math.floor(v0 * H); y < Math.ceil(v1 * H); y++)
      for (let x = 0; x < W; x++) {
        const lat = ((x + 0.5) / W - 0.5) * width, a = Math.min(1, Math.max(0, 0.5 + (w / 2 - Math.abs(lat - o)) / (width / W)));
        const k = (y * W + x) * 4;
        if (a > px[k + 3] / 255) px.set([r, g, b, Math.round(a * 230)], k);
      }
  };
  if (m.edge) for (const o of [-width / 2 + 0.35, width / 2 - 0.35]) line(o, 0.15, PAINT_WHITE);
  if (m.centre === 'double') for (const o of [-0.18, 0.18]) line(o, 0.12, PAINT_YELLOW);
  if (m.centre === 'dashed') line(0, 0.14, PAINT_WHITE, 0, 3 / DASH);
  // (transparent texels take the asphalt's colour, so a line's soft edge and its far mipmaps don't darken)
  for (let k = 0; k < px.length; k += 4) if (!px[k + 3]) px.set([70, 70, 70], k);
  const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / width, 1 / DASH);
  t.offset.set(0.5, 0);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  s = { key, color: '#ffffff', map: t, rough: 0.55, flat: true };
  markTextures.set(key, s);
  return s;
}

/** the sleepers' spacing on the freight line, metres */
const TIE = 0.65;
/**
 * The freight line's track over its ballast bed as one texture, like the markings: timber sleepers every 0.65 m and
 * two steel rails at standard gauge (1.435 m), mipmapped so far off they fade into a darker line rather than flicker.
 */
function railTrack(width: number): Surface {
  const key = `rail-${width}`;
  let s = markTextures.get(key);
  if (s) return s;
  const W = 256, H = 32, px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const lat = ((x + 0.5) / W - 0.5) * width, along = (y + 0.5) / H, k = (y * W + x) * 4;
      const rail = Math.abs(Math.abs(lat) - 0.7175) < 0.045, head = Math.abs(Math.abs(lat) - 0.7175) < 0.02;
      const tie = Math.abs(lat) < 1.3 && along < 0.38;
      if (rail) px.set(head ? [178, 176, 172, 255] : [78, 72, 66, 255], k);
      else if (tie) px.set([88, 70, 54, 240], k);
      else px.set([120, 114, 106, 0], k); // (the ballast's colour, so soft edges and far mipmaps don't darken)
    }
  const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / width, 1 / TIE);
  t.offset.set(0.5, 0);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  s = { key, color: '#ffffff', map: t, rough: 0.6, flat: true };
  markTextures.set(key, s);
  return s;
}

/** the part of a road between two distances along it, with points at both cuts; null if nothing is left */
function cut(r: Roadway, s0: number, s1: number): Roadway | null {
  if (s0 <= 0 && s1 >= r.length) return r;
  if (s1 - s0 < 0.5) return null;
  const pts: [number, number][] = [], y: number[] = [], cum: number[] = [], bridge: boolean[] = [];
  const at = (s: number) => {
    let i = 0;
    while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
    const u = Math.min(1, Math.max(0, (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1)));
    pts.push([r.pts[i][0] + (r.pts[i + 1][0] - r.pts[i][0]) * u, r.pts[i][1] + (r.pts[i + 1][1] - r.pts[i][1]) * u]);
    y.push(r.y[i] + (r.y[i + 1] - r.y[i]) * u);
    cum.push(s);
    bridge.push(r.bridge[u < 0.5 ? i : i + 1]);
  };
  at(Math.max(0, s0));
  for (let i = 0; i < r.pts.length; i++)
    if (r.cum[i] > s0 + 0.25 && r.cum[i] < s1 - 0.25) {
      pts.push(r.pts[i]);
      y.push(r.y[i]);
      cum.push(r.cum[i]);
      bridge.push(r.bridge[i]);
    }
  at(Math.min(r.length, s1));
  return { ...r, pts, y, cum, bridge };
}

/** the surfaces of the road network: one per road surface in the table, plus the bridges' concrete */
export function roadSurface(world: CountyWorld, id: string): Surface {
  const s = world.surfaces.surfaces[id];
  // (the table's colour is the deck's colour; the scan adds only its grain, so a reddish or brown scan never turns
  // worn asphalt or ballast into a chocolate strip)
  return { key: `road-${id}`, color: s.color, tex: s.tex, tile: s.tile, rough: 0.9, grain: true, dust: true };
}
const BRIDGE: Surface = { key: 'bridge-concrete', color: '#a7a299', tex: 'brushed_concrete', tile: 3, grime: 0.6 };

/**
 * The county's junctions, once per world: the widest road at each node, the roads meeting there, and the aprons. The
 * ground tiles read the aprons too (`tileHeight`), so the land stays under a junction's plate as it does under a deck.
 */
const junctionsOf = new WeakMap<CountyWorld, ReturnType<typeof findJunctions>>();
export function junctions(world: CountyWorld) {
  let j = junctionsOf.get(world);
  if (!j) junctionsOf.set(world, (j = findJunctions(world)));
  return j;
}
interface OnEdge { r: Roadway; s: number }
function findJunctions(world: CountyWorld) {
  // the widest road at each junction: its plate is that wide, in that surface, and narrower roads stop at its edge
  const widest = new Map<string, Roadway>();
  for (const r of world.roads)
    for (const n of [r.from, r.to]) {
      const w = widest.get(n);
      if (!w || r.width > w.width) widest.set(n, r);
    }
  const nodes = new Map(world.county.nodes.map((n) => [n.id, n]));
  const meeting = new Map<string, Roadway[]>();
  for (const r of world.roads) for (const n of [r.from, r.to]) meeting.set(n, [...(meeting.get(n) ?? []), r]);
  // junction aprons: where three or more roads meet, one plate in the widest road's surface, its outline each road's
  // edges joined to the next road's by an arc tangent to both (a kerb radius), so no corner shows a notch or a stub. Each
  // road's mouth, straight across it, sits where its arcs leave its edges.
  // The radius and where each arc leaves its roads are found on each arm's straight chord; the arc itself then runs
  // from the deck's own edge to the next deck's own edge, leaving each along it (a curve tangent to both edges where
  // they are, not where the chords put them), and the outline follows each deck's edge on out to its mouth. An arc
  // drawn on the chords alone met a road that bends near the node off its edge, in a kink or a notch.
  const edgeFrames = new Map(world.roads.map((r) => [r, frames(r)]));
  // (`on`: for each point of the outline that lies on a road's deck edge, that road and how far along it from the node)
  const aprons = new Map<string, { poly: XZ[]; on: (OnEdge | null)[]; mouth: Map<Roadway, number>; kerbs: { a: Roadway; b: Roadway; pts: XZ[] }[] }>();
  for (const [id, w] of widest) {
    const m = meeting.get(id)!;
    if (m.length < 3 || UNPAVED.has(w.surface)) continue;
    const n = nodes.get(id)!, R = Math.min(9, 3 + w.width * 0.4), base = w.width / 2 + 0.6;
    // (each arm's line is its chord out to where the apron will end, about 12 m: a road that curves near the node
    // then meets the apron's sides instead of stepping out from them)
    const arms = m.map((r) => {
      const c = at(r, id, 12), cx = c.x - n.x, cz = c.z - n.z, L = Math.hypot(cx, cz) || 1, ux = cx / L, uz = cz / L;
      return { r, ux, uz, h: r.width / 2, a: Math.atan2(uz, ux) };
    }).sort((p, q) => p.a - q.a);
    const mouth = new Map<Roadway, number>(arms.map((a) => [a.r, base]));
    // (how far from the node each arm's arcs leave its right and left edges; none: the outline meets the edge at the mouth)
    const leave = new Map(arms.map((a) => [a, { right: Infinity, left: Infinity }]));
    const kerbs: { a: Roadway; b: Roadway; pts: XZ[] }[] = [];
    const arcs: XZ[][] = arms.map((A, k) => {
      const B = arms[(k + 1) % arms.length];
      let gap = B.a - A.a;
      if (gap <= 0) gap += Math.PI * 2;
      const nA: XZ = [-A.uz, A.ux], nB: XZ = [B.uz, -B.ux];
      if (gap > Math.PI * 0.94) {
        // nearly straight on, or the outside of a bend: along A's edge to where it meets B's, then along B's; where they
        // don't meet just ahead of the node (a gap past straight, the back of a fan of arms, two edges near parallel),
        // straight across from A's edge to B's at the node, so nothing juts out over the verge
        const det = -A.ux * B.uz + B.ux * A.uz, rx = nB[0] * B.h - nA[0] * A.h, rz = nB[1] * B.h - nA[1] * A.h;
        const t = Math.abs(det) > 1e-3 ? (-rx * B.uz + B.ux * rz) / det : NaN;
        if (gap > Math.PI || !(t >= 0 && t <= Math.max(A.h, B.h) * 2)) return [[n.x + nA[0] * A.h, n.z + nA[1] * A.h], [n.x + nB[0] * B.h, n.z + nB[1] * B.h]];
        return [[n.x + nA[0] * A.h + A.ux * t, n.z + nA[1] * A.h + A.uz * t]];
      }
      // the arc's centre: R beyond A's left edge and R beyond B's right edge
      // (between roads that part at a narrow angle a full radius would reach far down both: a smaller one keeps the arc
      // within about 25 m of the node)
      const Rk = Math.max(0.8, Math.min(R, 25 * Math.tan(gap / 2) - Math.max(A.h, B.h)));
      const rx = nB[0] * (B.h + Rk) - nA[0] * (A.h + Rk), rz = nB[1] * (B.h + Rk) - nA[1] * (A.h + Rk);
      const det = -A.ux * B.uz + B.ux * A.uz;
      if (Math.abs(det) < 1e-6) return [];
      const t = (-rx * B.uz + B.ux * rz) / det, sB = (A.ux * rz - A.uz * rx) / det;
      if (!(t > 0 && sB > 0 && t < 60 && sB < 60)) return [];
      mouth.set(A.r, Math.max(mouth.get(A.r)!, t));
      mouth.set(B.r, Math.max(mouth.get(B.r)!, sB));
      leave.set(A, { ...leave.get(A)!, left: t });
      leave.set(B, { ...leave.get(B)!, right: sB });
      // from A's left deck edge, heading in toward the node, round to B's right deck edge, heading out along B: a cubic
      // with the circle's handles (4/3 tan(θ/4) of the radius that spans its ends), on the circle when the roads are
      // straight
      const pa = deckEdge(A.r, edgeFrames.get(A.r)!, id, t, 1), pb = deckEdge(B.r, edgeFrames.get(B.r)!, id, sB, -1);
      const turn = Math.acos(Math.max(-1, Math.min(1, -pa.ux * pb.ux - pa.uz * pb.uz)));
      const chord = Math.hypot(pb.x - pa.x, pb.z - pa.z);
      const hl = turn > 1e-3 ? (4 / 3) * Math.tan(turn / 4) * (chord / (2 * Math.sin(turn / 2))) : chord / 3;
      const c1: XZ = [pa.x - pa.ux * hl, pa.z - pa.uz * hl], c2: XZ = [pb.x - pb.ux * hl, pb.z - pb.uz * hl];
      const out: XZ[] = [], N = 10;
      for (let j = 0; j <= N; j++) {
        const u = j / N, v = 1 - u, w0 = v * v * v, w1 = 3 * v * v * u, w2 = 3 * v * u * u, w3 = u * u * u;
        out.push([w0 * pa.x + w1 * c1[0] + w2 * c2[0] + w3 * pb.x, w0 * pa.z + w1 * c1[1] + w2 * c2[1] + w3 * pb.z]);
      }
      kerbs.push({ a: A.r, b: B.r, pts: out });
      return out;
    });
    const poly: XZ[] = [], on: (OnEdge | null)[] = [];
    arms.forEach((A, k) => {
      // out along the right deck edge from where the last arc left it, across the mouth (its corners on the deck's own
      // edges, so the two join with no step), and back in along the left edge to where the next arc leaves it, a point
      // every 2 m so the outline bends with the deck
      const f = edgeFrames.get(A.r)!, m = mouth.get(A.r)! + 0.25, { right, left } = leave.get(A)!;
      const along = (from: number, to: number, side: number) => {
        const n = Math.max(1, Math.ceil(Math.abs(to - from) / 2));
        for (let j = 1; j < n; j++) {
          const s = from + ((to - from) * j) / n, e = deckEdge(A.r, f, id, s, side);
          poly.push([e.x, e.z]);
          on.push({ r: A.r, s });
        }
      };
      if (right < m) along(right, m, -1);
      const cr = deckEdge(A.r, f, id, m, -1), cl = deckEdge(A.r, f, id, m, 1);
      poly.push([cr.x, cr.z], [cl.x, cl.z]);
      on.push({ r: A.r, s: m }, { r: A.r, s: m });
      if (left < m) along(m, left, 1);
      poly.push(...arcs[k]);
      // (a kerb arc starts on this deck's left edge and ends on the next one's right edge)
      const B = arms[(k + 1) % arms.length], kerb = kerbs.some((c) => c.pts === arcs[k]), last = arcs[k].length - 1;
      on.push(...arcs[k].map((_, j) => (!kerb ? null : j === 0 ? { r: A.r, s: left } : j === last ? { r: B.r, s: leave.get(B)!.right } : null)));
    });
    aprons.set(id, { poly, on, mouth, kerbs });
  }
  // (each apron's box, grown by the reach any tile looks for it, in 64 m cells, for the tiles' lookups)
  const cells = new Map<string, { poly: XZ[]; road: Roadway; node: string }[]>(), REACH = 40;
  for (const [id, ap] of aprons) {
    const xs = ap.poly.map((p) => p[0]), zs = ap.poly.map((p) => p[1]);
    for (let cx = Math.floor((Math.min(...xs) - REACH) / 64); cx <= Math.floor((Math.max(...xs) + REACH) / 64); cx++)
      for (let cz = Math.floor((Math.min(...zs) - REACH) / 64); cz <= Math.floor((Math.max(...zs) + REACH) / 64); cz++) {
        const k = `${cx},${cz}`;
        cells.set(k, [...(cells.get(k) ?? []), { poly: ap.poly, road: widest.get(id)!, node: id }]);
      }
  }
  const apronsNear = (x: number, z: number) => cells.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) ?? [];
  return { widest, nodes, meeting, aprons, apronsNear };
}

/**
 * The road network as a few merged meshes: decks per surface, junction plates, and for bridges the deck's sides and
 * underside, parapets and piers. `keep` picks which roads to build, so the network can stream in pieces.
 */
export function roadMeshes(world: CountyWorld, keep?: (r: Roadway) => boolean) {
  const decks = new Map<string, THREE.BufferGeometry[]>(), bridge: THREE.BufferGeometry[] = [];
  const add = (id: string, g: THREE.BufferGeometry) => {
    let l = decks.get(id);
    if (!l) decks.set(id, (l = []));
    l.push(g);
  };
  const { widest, nodes, meeting, aprons } = junctions(world);
  // where just two roads join (a bend, or a bridge's two halves), both ends share the mean direction: no wedge, no plate
  const mitre = (r: Roadway, node: string): [number, number] | undefined => {
    const m = meeting.get(node)!;
    if (m.length !== 2) return undefined;
    const o = m[0] === r ? m[1] : m[0], [ax, az] = away(r, node), [bx, bz] = away(o, node);
    // the tangent in this road's own direction of travel
    const [tx, tz] = r.from === node ? [ax - bx, az - bz] : [bx - ax, bz - az];
    const L = Math.hypot(tx, tz);
    return L > 1e-6 ? [tx / L, tz / L] : undefined;
  };
  const all = () => true;
  // painted lines stop at a junction's apron (from the node, along the road)
  const trimAt = (node: string, road: Roadway) => {
    const ap = aprons.get(node);
    return ap ? ap.mouth.get(road)! + 0.25 : meeting.get(node)!.length >= 3 ? widest.get(node)!.width / 2 + 0.8 : 0.5;
  };
  const marks = new Map<Surface, THREE.BufferGeometry[]>(), verges: THREE.BufferGeometry[] = [];
  const dust = new THREE.Color();
  // a verge is ground: painted like the ground round it, in the ground's own material, so the road's edge meets the land
  const groundAt = groundPaint(world), gc = new THREE.Color(), gw = [0, 0, 0, 0], fineMemo = new Map<number, number>(), fn = new THREE.Vector3();
  // (a road's strips share their edges, each strip's vertices there the very same points as the next one's: each point's
  // ground paint and normal are worked out once a road, the most expensive part of building the roads)
  const paintMemo = new Map<string, number[]>();
  const painted = (g: THREE.BufferGeometry, track?: { half: number; surface: string }, fine = false) => {
    const p = g.getAttribute('position'), uvs = g.getAttribute('uv'), col = new Float32Array(p.count * 4), sp = new Float32Array(p.count * 4), nrm = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), key = `${fine ? 'f' : 'c'}${x},${z}`;
      let m = paintMemo.get(key);
      if (!m) {
        const st = groundAt(x, z, 1, gc, gw);
        // and shaded like it: the ground's own normal there, so where the land's mesh cuts through the verge no seam
        // shows (a verge takes the fine tile's own interpolated normal, the very one the land beside it is shaded with)
        const e = 1.5;
        if (fine) fineGround(world, fineMemo, x, z, fn);
        else {
          const nx = world.height(x - e, z) - world.height(x + e, z), nz = world.height(x, z - e) - world.height(x, z + e), L = Math.hypot(nx, 2 * e, nz);
          fn.set(nx / L, (2 * e) / L, nz / L);
        }
        paintMemo.set(key, (m = [st, gc.r, gc.g, gc.b, ...gw, fn.x, fn.y, fn.z]));
      }
      gc.setRGB(m[1], m[2], m[3], THREE.LinearSRGBColorSpace);
      for (let k = 0; k < 4; k++) gw[k] = m[4 + k];
      if (track) dirt(x, z, uvs.getX(i) / track.half, uvs.getY(i), track.surface, gc, gw);
      col.set([gc.r, gc.g, gc.b, m[0]], i * 4);
      sp.set(gw, i * 4);
      nrm.set([m[8], m[9], m[10]], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setAttribute('splat', new THREE.BufferAttribute(sp, 4));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    return g;
  };
  // an unpaved track is the land worn bare: the ground's own colour turned toward the surface's (lighter, so a dirt
  // road never reads as a dark strip), two darker wheel ruts, a crown where the land's own cover survives, and edges
  // that fray back into the land; `a` is across the track (-1..1), `s` along it
  const S = world.surfaces.surfaces, tex = groundTextures(world).map((t) => t.tex), bare = new THREE.Color(), lift = new THREE.Color('#d9c4a0');
  const dirt = (x: number, z: number, a: number, s: number, surface: string, c: THREE.Color, w: number[]) => {
    const land = c.clone(), t = Math.abs(a);
    bare.set(S[surface]?.color ?? '#8c7454').lerp(lift, 0.45).lerp(land, 0.3);
    const rut = Math.exp(-(((t - 0.45) / 0.13) ** 2)), crown = 1 - smooth(0.08, 0.28, t);
    const fray = smooth(0.62, 1.0, t + 0.22 * fbm(s * 0.09 + (a > 0 ? 7 : 0), x * 0.001 + z * 0.001, 3));
    c.copy(bare).multiplyScalar(1 - 0.16 * rut + 0.05 * fbm(x * 0.4, z * 0.4, 2)).lerp(land, Math.max(fray, crown * 0.45));
    const k = tex.indexOf(S[surface]?.tex ?? '');
    for (let i = 0; i < w.length; i++) w[i] *= Math.max(fray, crown * 0.45);
    if (k >= 0) w[k] += 1 - Math.max(fray, crown * 0.45);
  };
  // the markings: the deck again, just above it, between the junction plates
  const lines = (r: Roadway, m: RoadClass['markings'], half: number, y: number, s0: number, s1: number) => {
    if (!m || s1 - s0 < 4) return;
    const c = cut(r, s0, s1);
    if (!c) return;
    const sf = markings(m, half * 2), l = marks.get(sf) ?? [];
    l.push(strip(c, frames(c), -half, half, () => y, () => y, all));
    marks.set(sf, l);
  };
  for (const road of world.roads) {
    if (keep && !keep(road)) continue;
    paintMemo.clear();
    const half = road.width / 2, lift = LIFT[road.class] ?? 0.05;
    // a road narrower than the junction's widest starts inside that road's plate, square across, its corners tucked
    // under the plate (radius: the wider road's half width plus 0.6 m)
    // (far enough in that both its corners are under a wider road, so meeting at a slant it shows no square end)
    const tuck = (node: string) => {
      const w = widest.get(node)!;
      if (w === road || w.width <= road.width || meeting.get(node)!.length < 3) return 0;
      const wider = meeting.get(node)!.filter((q) => q.width > road.width);
      const under = (x: number, z: number) => wider.some((q) => polylineNearest(x, z, q.pts, q.cum).d < q.width / 2 - 0.25);
      const s0 = Math.max(0, Math.sqrt(Math.max(0, (w.width / 2 + 0.6) ** 2 - half * half)) - 0.4);
      for (let s = s0; s < 30; s += 0.25) {
        const at = road.from === node ? s : road.length - s;
        let i = 0;
        while (i < road.cum.length - 2 && road.cum[i + 1] < at) i++;
        const a = road.pts[i], b = road.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = (at - road.cum[i]) / (road.cum[i + 1] - road.cum[i] || 1);
        const x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        if (under(x + nx * half, z + nz * half) && under(x - nx * half, z - nz * half)) return s;
      }
      return s0;
    };
    const tf = tuck(road.from), tt = tuck(road.to), r = cut(road, tf, road.length - tt);
    if (!r) continue;
    // (the trims along the cut road, which starts `tf` from its node)
    const t0 = Math.max(0.5, trimAt(road.from, road) - tf), t1 = r.length - Math.max(0.5, trimAt(road.to, road) - tt);
    const f = frames(r, mitre(road, road.from), mitre(road, road.to));
    if (UNPAVED.has(r.surface)) {
      // a track: the deck in strips across, so the ruts, crown and fraying edges have vertices to live on, painted and
      // drawn as ground
      const across = [-1, -0.8, -0.6, -0.45, -0.3, -0.12, 0.12, 0.3, 0.45, 0.6, 0.8, 1];
      for (let k = 0; k < across.length - 1; k++)
        verges.push(painted(strip(r, f, across[k] * half, across[k + 1] * half, () => lift, () => lift, all), { half, surface: r.surface }));
    } else {
      // a paved deck in columns across, its edge columns carrying the district's dust (rgb) and how much of it lies
      // there (alpha), so where the ground drifts (sand, desert) it creeps over the edges and thins toward the middle
      const across = [-1, -0.8, -0.45, 0.45, 0.8, 1], wear = [1, 0.5, 0.05, 0.05, 0.5, 1];
      for (let k = 0; k < across.length - 1; k++) {
        const g = strip(r, f, across[k] * half, across[k + 1] * half, () => lift, () => lift, all), p = g.getAttribute('position');
        const col = new Float32Array(p.count * 4);
        for (let v = 0; v < p.count; v++) {
          const w = wear[k + (v % 2)], o = w > 0 && !r.bridge[v >> 1] ? S[world.groundDistrict(p.getX(v), p.getZ(v)).offroad] : undefined, d = o?.drifts ? o.dust : undefined; // (none on a bridge)
          if (!d) continue;
          dust.set(d);
          col.set([dust.r, dust.g, dust.b, w], v * 4);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 4));
        add(r.surface, g);
      }
    }
    // verges: the deck's edges slope down to the graded ground in the class's verge surface (gravel beside asphalt),
    // so the road sits in the land with no slab side showing; on bridges the deck's own sides take over
    const on = (i: number) => r.bridge[i] || r.bridge[Math.max(0, i - 1)] || r.bridge[Math.min(r.bridge.length - 1, i + 1)];
    // (each starts a little under the deck's edge, so the two never meet edge to edge, and stops where it would run
    // onto another road)
    // Across, a verge eases from just under the deck's edge down onto the land and arrives lying along it: its last
    // columns follow the fine tile's own triangles 12 mm under them, so where the land covers it the two surfaces are
    // parallel, with no fold. (A verge that met the land at an angle, crossing it along a sharp line, showed a dark
    // crease there; and it is shaded with the land's own normal, so no step in the light shows either.)
    const cols = [half - 0.15, half + 0.35, half + 0.95, half + 1.6, half + 2.3, half + VERGE_W + 1.2];
    const top = lift - 0.02, ease = (o: number) => 1 - smooth(cols[0], cols[cols.length - 1], o);
    // Along, wherever a verge stops (next to another road's ground, at a bridge, at the road's ends) its last
    // cross-section lies under the land too: an open end left standing a few centimetres proud of the land is a lip
    // across the road, and the ambient occlusion draws it as a dark streak.
    const heights = (side: number, keep: (i: number) => boolean) => {
      const land = (k: number, i: number) => fineGround(world, fineMemo, f[i].x + f[i].nx * cols[k] * side, f[i].z + f[i].nz * cols[k] * side) - r.y[i] - 0.012;
      const Y = cols.map(() => new Float32Array(f.length));
      for (let i = 0; i < f.length; i++) {
        const end = i === 0 || i === f.length - 1 || !keep(i - 1) || !keep(i + 1);
        const rise = end ? 0 : Math.max(0, top - land(0, i));
        for (let k = 0; k < cols.length; k++) Y[k][i] = Math.min(top, land(k, i) + rise * ease(cols[k]));
      }
      return Y;
    };
    const others = [...new Set([...meeting.get(road.from)!, ...meeting.get(road.to)!])].filter((o) => o !== road);
    const clear = (side: number) => (i: number) => {
      if (r.bridge[i]) return false;
      for (const o of [cols[0], cols[cols.length - 1]]) {
        const x = f[i].x + f[i].nx * o * side, z = f[i].z + f[i].nz * o * side;
        if (r.cum[i] < 40 || r.cum[i] > r.length - 40)
          for (const q of others) if (polylineNearest(x, z, q.pts, q.cum).d < q.width / 2 + 0.7) return false;
        const g = world.ground(x, z);
        if (g.road && g.road.id !== road.id) return false;
      }
      return true;
    };
    for (const side of [1, -1]) {
      const kept = f.map((_, i) => clear(side)(i)), keepSide = (i: number) => kept[i], Y = heights(side, keepSide);
      for (let k = 0; k < cols.length - 1; k++) {
        // (faces up: the strip runs from the smaller offset to the larger)
        const g = side > 0
          ? strip(r, f, cols[k], cols[k + 1], (i) => Y[k][i], (i) => Y[k + 1][i], keepSide)
          : strip(r, f, -cols[k + 1], -cols[k], (i) => Y[k + 1][i], (i) => Y[k][i], keepSide);
        verges.push(painted(g, undefined, true));
      }
    }
    lines(r, road.cls.markings, half, lift + 0.012, t0, t1);
    if (r.surface === 'ballast') {
      const c = cut(r, t0, t1);
      if (c) {
        const sf = railTrack(road.width), l = marks.get(sf) ?? [];
        l.push(strip(c, frames(c), -half, half, () => lift + 0.012, () => lift + 0.012, all));
        marks.set(sf, l);
      }
    }
    if (r.bridge.some(Boolean)) {
      bridge.push(strip(r, f, half + 0.4, half + 0.4, () => 0.95, () => -DECK, on)); // outer faces
      bridge.push(strip(r, f, -half - 0.4, -half - 0.4, () => -DECK, () => 0.95, on));
      bridge.push(strip(r, f, half + 0.4, -half - 0.4, () => -DECK, () => -DECK, on)); // soffit
      bridge.push(strip(r, f, half, half + 0.4, () => 0.95, () => 0.95, on)); // parapet tops
      bridge.push(strip(r, f, -half - 0.4, -half, () => 0.95, () => 0.95, on));
      bridge.push(strip(r, f, half, half, () => lift, () => 0.95, on)); // parapet inner faces
      bridge.push(strip(r, f, -half, -half, () => 0.95, () => lift, on));
      // piers about every 28 m, from the soffit down into the bed
      let last = -Infinity;
      for (let i = 0; i < f.length; i++) {
        if (!r.bridge[i] || r.cum[i] - last < 28) continue;
        last = r.cum[i];
        const bed = world.height(f[i].x, f[i].z), top = r.y[i] - DECK, tall = top - bed + 2;
        if (tall < 1) continue;
        const p = new THREE.BoxGeometry(r.width * 0.55, tall, 2.2);
        p.rotateY(Math.atan2(-f[i].nz, f[i].nx)); // local x (its width) across the road
        p.translate(f[i].x, top - tall / 2, f[i].z);
        bridge.push(p.toNonIndexed().setIndex(null));
        // in the river it stands on a broader footing that breaks the surface, so it reads as standing in the water
        const wet = world.ground(f[i].x, f[i].z).water;
        if (wet) {
          const foot = new THREE.BoxGeometry(r.width * 0.55 + 1.6, wet.level + 0.6 - bed + 1, 3.6);
          foot.rotateY(Math.atan2(-f[i].nz, f[i].nx));
          foot.translate(f[i].x, (wet.level + 0.6 + bed - 1) / 2, f[i].z);
          bridge.push(foot.toNonIndexed().setIndex(null));
        }
      }
    }
  }
  // the aprons, just above every deck so overlapping ends don't flicker, following the roads' slopes through the
  // junction rather than lying flat at the node's height
  for (const [id, ap] of aprons) {
    const r = widest.get(id)!;
    if (keep && !keep(r)) continue;
    const n = nodes.get(id)!, yAt = (x: number, z: number) => (world.nearestRoad(x, z, 40)?.y ?? (r.from === id ? r.y[0] : r.y[r.y.length - 1])) + 0.075;
    const pos: number[] = [n.x, yAt(n.x, n.z), n.z], uv: number[] = [n.x, n.z], idx: number[] = [];
    // A narrower road in another tone of the plate's own scan (worn asphalt into asphalt) is blended in on the plate,
    // from the node out to its mouth: its edge and mouth vertices carry its colour, and how much (as minus the vertex
    // alpha: the material reads a negative alpha as a surface blend, a positive one as drifted dust), so the deck's
    // tone runs on into the junction instead of stepping where the plate ends. Every other vertex carries the plate's
    // own colour: colour and alpha are interpolated apart, so a black one would darken the plate halfway to the mouth.
    const own = S[r.surface], tone = new THREE.Color(), plain = new THREE.Color(own?.color ?? '#ffffff');
    const blends = meeting.get(id)!.filter((q) => q !== r && !UNPAVED.has(q.surface) && S[q.surface]?.tex === own?.tex && S[q.surface]?.color !== own?.color);
    const blend = (e: OnEdge | null) => {
      if (!e || !blends.includes(e.r)) return [plain.r, plain.g, plain.b, 0];
      tone.set(S[e.r.surface].color);
      return [tone.r, tone.g, tone.b, -Math.min(1, Math.max(0, e.s / (ap.mouth.get(e.r)! + 0.25)))];
    };
    const col = blend(null);
    ap.poly.forEach(([x, z], k) => { pos.push(x, yAt(x, z), z); uv.push(x, z); col.push(...blend(ap.on[k])); });
    const P = ap.poly.length;
    // (the outline runs anticlockwise seen from above when x is east and z south, so the fan faces up as (0, k + 1, k))
    for (let k = 0; k < P; k++) idx.push(0, ((k + 1) % P) + 1, k + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    if ((g.getAttribute('normal') as THREE.BufferAttribute).getY(0) < 0) {
      g.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]));
      g.computeVertexNormals();
    }
    add(r.surface, g);
  }
  const out = new THREE.Group();
  out.name = 'roads';
  for (const [id, gs] of decks) {
    for (const g of gs) if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4));
    const m = tag(new THREE.Mesh(merge(gs, ['color'])), roadSurface(world, id), false);
    m.name = `roads-${id}`;
    out.add(m);
  }
  if (bridge.length) {
    const b = tag(new THREE.Mesh(merge(bridge)), BRIDGE);
    b.name = 'bridge';
    out.add(b);
  }
  if (verges.length) {
    const v = tag(new THREE.Mesh(merge(verges, ['color', 'splat'])), groundSurface(world), false);
    v.name = 'verges';
    out.add(v);
  }
  for (const [sf, gs] of marks) {
    const m = tag(new THREE.Mesh(merge(gs)), sf, false);
    m.name = sf.key;
    m.renderOrder = 1;
    out.add(m);
  }
  return out;
}

const merge = (gs: THREE.BufferGeometry[], extra: string[] = []) => {
  const keep = new Set(['position', 'normal', 'uv', ...extra]);
  const flat = gs.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(x.attributes)) if (!keep.has(k)) x.deleteAttribute(k);
    if (!x.getAttribute('normal')) x.computeVertexNormals();
    return x;
  });
  const m = mergeGeometries(flat, false)!;
  m.computeBoundingSphere();
  return m;
};

// ---------------------------------------------------------------- water

const WATER: Surface = { key: 'water', color: '#2f9fb0', water: true, flat: true, vcol: true };

function shape(poly: XZ[], y: number) {
  const s = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(s, 4);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** the sea (out past the county's western edge to the horizon), the river, the reservoir and the marsh pools */
export function waterMeshes(world: CountyWorld) {
  // the sea: one sheet over its whole extent and a little beyond, so the coast is wherever the land comes up out of it
  // (past the county's edge the land's coast wanders; the sheet doesn't have to follow it)
  const gs: THREE.BufferGeometry[] = world.seaPolygons.map((p) => {
    // (out to the horizon seaward, west, and along the coast, so the far sea meets the sky in the horizon's haze with
    // no edge of its own)
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), m = 900, far = 30000;
    const x0 = Math.min(...xs) - far, x1 = Math.max(...xs) + m, z0 = Math.min(...zs) - far, z1 = Math.max(...zs) + far;
    return shape([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], SEA);
  });
  for (const w of world.county.water) {
    if (w.kind === 'sea') continue;
    else if ((w.kind === 'reservoir' || w.kind === 'marsh') && w.polygon) gs.push(shape(world.shoreline(w.id)!, world.waterLevel(w.id)));
    else if (w.kind === 'river' && w.line) gs.push(river(world, w));
  }
  for (const g of gs) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) n[i * 3 + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    if (g.getAttribute('uv')) {
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
    }
  }
  // every sheet carries colours (rgb, and alpha: how much they replace the look's water colour); only rivers set them
  for (const g of gs) if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4));
  const m = tag(new THREE.Mesh(merge(gs, ['color'])), WATER, false);
  m.name = 'water';
  return m;
}

/** river shallows to deep water: how the colour runs from its edges (sandy, the bed showing) to the channel (dark) */
const SHALLOW = new THREE.Color('#62775c'), DEEP = new THREE.Color('#2a5e5a');

/**
 * A river's surface as a ribbon a little wider than the water (its edges run into the banks), split across its
 * width so the colour follows the depth beneath it: sandy where the bed shelves up, dark over the channel.
 */
function river(world: CountyWorld, w: Water) {
  const { pts, levels } = lineLevels(world, w), across = 10;
  const pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color();
  const cum = pts.map(() => 0);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  pts.forEach(([x, z], i) => {
    // (as wide as its channel there: a river rises from a trickle)
    // (its margin over the banks narrows with it, so it ends in a point at its spring, not a square)
    const tp = lineTaper(w.kind, cum[i], cum[cum.length - 1]), half = Math.max(0.6, (w.width! / 2) * tp) * Math.min(1, tp * 4) + 3 * Math.min(1, tp * 4);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    for (let k = 0; k <= across; k++) {
      const o = half - (2 * half * k) / across, px = x + nx * o, pz = z + nz * o;
      const depth = levels[i] - world.baseHeight(px, pz);
      c.copy(SHALLOW).lerp(DEEP, smooth(0.05, 1.1, depth + 0.4 * fbm(px * 0.03, pz * 0.03, 2)));
      pos.push(px, levels[i], pz);
      col.push(c.r, c.g, c.b, 1);
      if (i && k) {
        const p = (i - 1) * (across + 1) + k, q = i * (across + 1) + k;
        idx.push(p - 1, q - 1, p, p, q - 1, q); // facing up
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.filter((_, j) => j % 3 !== 1), 2));
  g.setIndex(idx);
  return g;
}
