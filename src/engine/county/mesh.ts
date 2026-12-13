// Meshes of a county, built from its world (world.ts): ground tiles at any detail, the roads (decks, bridges with
// parapets and piers, junction plates), and the water. Every mesh carries a Surface (look/surface.ts), so the look
// decides its material. Geometry is in metres; UVs are in metres so a texture's tile holds everywhere.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, smooth } from '../noise';
import type { Surface } from '../look/surface';
import { lineLevels, SEA, type CountyWorld, type Roadway } from './world';
import type { XZ } from './types';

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
  const rock = new THREE.Color('#8a7464'), tmp = new THREE.Color();
  const offroad = new Set(world.county.districts.flatMap((d) => [d.offroad, ...(d.shore ? [d.shore.surface] : [])]));
  return (x: number, z: number, up: number, c: THREE.Color, sw: number[]) => {
    sw.fill(0);
    const g = world.ground(x, z);
    if (g.road || g.water || !offroad.has(g.surface)) {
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
    const steep = smooth(0.35, 0.7, 1 - up);
    for (let i = 0; i < sw.length; i++) sw[i] *= 1 - steep;
    c.multiplyScalar(0.92 + 0.16 * fbm(x * 0.013, z * 0.013, 3) + 0.06 * fbm(x * 0.11, z * 0.11, 2));
    c.lerp(rock, steep);
  };
}

/**
 * A square ground tile: (x0, z0) its north-west corner, `size` metres a side, `cells` quads a side. Normals come from
 * the height function itself (one cell past the edge), so neighbouring tiles of any detail shade without seams; a
 * skirt hangs from the edges to hide the cracks where tiles of different detail meet.
 */
export function groundTile(world: CountyWorld, x0: number, z0: number, size: number, cells: number) {
  const n = cells + 1, step = size / cells;
  // heights one cell past every edge, for normals
  const H = new Float32Array((n + 2) * (n + 2));
  for (let j = -1; j <= n; j++)
    for (let i = -1; i <= n; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      let y = world.height(x, z);
      // a coarse tile's straight edges would cut across a road's graded bed and poke through it: near a road it
      // stays under the deck
      if (step > 4) {
        // (any triangle that reaches the road has a corner within 1.5 cells of it)
        const r = world.nearestRoad(x, z, step * 1.5 + 12);
        if (r && r.d < r.road.width / 2 + step * 1.5 && !r.road.bridge[r.i]) y = Math.min(y, r.y - 0.3);
      }
      H[(j + 1) * (n + 2) + (i + 1)] = y;
    }
  const h = (i: number, j: number) => H[(j + 1) * (n + 2) + (i + 1)];
  const skirt = 4 * (n - 1); // the ring of edge vertices, again, hung below
  const pos = new Float32Array((n * n + skirt) * 3), nor = new Float32Array((n * n + skirt) * 3), col = new Float32Array((n * n + skirt) * 3), uv = new Float32Array((n * n + skirt) * 2);
  const splat = new Float32Array((n * n + skirt) * 4), paint = groundPaint(world), c = new THREE.Color(), sw = [0, 0, 0, 0], nv = new THREE.Vector3();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i, x = x0 + i * step, z = z0 + j * step, y = h(i, j);
      pos.set([x, y, z], k * 3);
      nv.set(h(i - 1, j) - h(i + 1, j), 2 * step, h(i, j - 1) - h(i, j + 1)).normalize();
      nor.set([nv.x, nv.y, nv.z], k * 3);
      uv.set([x, z], k * 2);
      paint(x, z, nv.y, c, sw);
      splat.set(sw, k * 4);
      col.set([c.r, c.g, c.b], k * 3);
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
    col.set(col.subarray(src * 3, src * 3 + 3), k * 3);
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
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * The land beyond the tiles, out to the horizon: one coarse mesh round the rectangle the tiles cover (`inner`, whose
 * edges it meets at tile spacing), its cells growing with distance. It stays a little under the tiles where they meet;
 * the tiles' skirts close the gap.
 */
export function horizonGround(world: CountyWorld, inner: { x0: number; z0: number; x1: number; z1: number }, step: number) {
  const out = [0, 256, 640, 1200, 2000, 3200, 5000, 8000, 12000];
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
      paint(x, z, up, c, sw);
      col.push(c.r, c.g, c.b);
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
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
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
function away(r: Roadway, node: string): [number, number] {
  const [a, b] = r.from === node ? [r.pts[0], r.pts[1]] : [r.pts[r.pts.length - 1], r.pts[r.pts.length - 2]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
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

function disc(x: number, y: number, z: number, r: number) {
  const g = new THREE.CircleGeometry(r, 24);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute, p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
  return g;
}

/** the surfaces of the road network: one per road surface in the table, plus the bridges' concrete */
export function roadSurface(world: CountyWorld, id: string): Surface {
  const s = world.surfaces.surfaces[id];
  return { key: `road-${id}`, color: s.color, tex: s.tex, tile: s.tile, rough: 0.9 };
}
const BRIDGE: Surface = { key: 'bridge-concrete', color: '#a7a299', tex: 'brushed_concrete', tile: 3, grime: 0.6 };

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
  for (const road of world.roads) {
    if (keep && !keep(road)) continue;
    const half = road.width / 2, lift = LIFT[road.class] ?? 0.05;
    // a road narrower than the junction's widest starts inside that road's plate, square across, its corners tucked
    // under the plate (radius: the wider road's half width plus 0.6 m)
    const tuck = (node: string) => {
      const w = widest.get(node)!;
      if (w === road || w.width <= road.width || meeting.get(node)!.length < 3) return 0;
      return Math.max(0, Math.sqrt(Math.max(0, (w.width / 2 + 0.6) ** 2 - half * half)) - 0.4);
    };
    const r = cut(road, tuck(road.from), road.length - tuck(road.to));
    if (!r) continue;
    const f = frames(r, mitre(road, road.from), mitre(road, road.to));
    add(r.surface, strip(r, f, -half, half, () => lift, () => lift, all));
    // the deck's edges turn down into the graded ground, so no lip shows; on bridges they are the deck's sides
    const on = (i: number) => r.bridge[i] || r.bridge[Math.max(0, i - 1)] || r.bridge[Math.min(r.bridge.length - 1, i + 1)];
    const off = (i: number) => !r.bridge[i];
    add(r.surface, strip(r, f, half, half + 0.25, () => lift, () => -0.35, off));
    add(r.surface, strip(r, f, -half - 0.25, -half, () => -0.35, () => lift, off));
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
      }
    }
  }
  // junction plates: a disc as wide as the widest road meeting there, just above every deck, so overlapping ends
  // don't flicker
  for (const [id, r] of widest) {
    if ((keep && !keep(r)) || meeting.get(id)!.length < 3) continue;
    const n = nodes.get(id)!, g = disc(n.x, 0, n.z, r.width / 2 + 0.6), p = g.getAttribute('position') as THREE.BufferAttribute;
    // it follows the roads' slopes through the junction rather than lying flat at the node's height
    for (let i = 0; i < p.count; i++) p.setY(i, (world.nearestRoad(p.getX(i), p.getZ(i), 40)?.y ?? (r.from === id ? r.y[0] : r.y[r.y.length - 1])) + 0.075);
    g.computeVertexNormals();
    add(r.surface, g);
  }
  const out = new THREE.Group();
  out.name = 'roads';
  for (const [id, gs] of decks) {
    const m = tag(new THREE.Mesh(merge(gs)), roadSurface(world, id), false);
    m.name = `roads-${id}`;
    out.add(m);
  }
  if (bridge.length) out.add(tag(new THREE.Mesh(merge(bridge)), BRIDGE));
  return out;
}

const merge = (gs: THREE.BufferGeometry[]) => {
  const flat = gs.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') x.deleteAttribute(k);
    if (!x.getAttribute('normal')) x.computeVertexNormals();
    return x;
  });
  const m = mergeGeometries(flat, false)!;
  m.computeBoundingSphere();
  return m;
};

// ---------------------------------------------------------------- water

const WATER: Surface = { key: 'water', color: '#2f9fb0', water: true, flat: true };

function shape(poly: XZ[], y: number) {
  const s = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(s, 4);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** the sea (out past the county's western edge to the horizon), the river, the reservoir and the marsh pools */
export function waterMeshes(world: CountyWorld) {
  const gs: THREE.BufferGeometry[] = world.seaPolygons.map((p) => shape(p, SEA));
  for (const w of world.county.water) {
    if (w.kind === 'sea') continue;
    else if (w.kind === 'reservoir' && w.polygon) gs.push(shape(w.polygon, world.waterLevel(w.id)));
    else if (w.kind === 'marsh' && w.polygon) gs.push(shape(w.polygon, world.waterLevel(w.id)));
    else if (w.kind === 'river' && w.line) {
      const { pts, levels } = lineLevels(world, w), half = w.width! / 2 + 4;
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      pts.forEach(([x, z], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        pos.push(x + nx * half, levels[i], z + nz * half, x - nx * half, levels[i], z - nz * half);
        uv.push(x + nx * half, z + nz * half, x - nx * half, z - nz * half);
        if (i) idx.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1); // facing up
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      gs.push(g);
    }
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
  const m = tag(new THREE.Mesh(merge(gs)), WATER, false);
  m.name = 'water';
  return m;
}
