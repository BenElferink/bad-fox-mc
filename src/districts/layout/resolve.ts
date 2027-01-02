// Turns a district's layout into placements on the county's ground: pure, seeded, the same on every thread. What the
// rules of place.ts refuse is never placed: rows and lines move on to the next spot, clutter is left out, and a site's
// own item that doesn't fit is listed in `dropped` (a mistake in the data; the district's test expects none).
import { fbm } from '../../engine/noise';
import { polylineNearest, polySigned } from '../../engine/county/geom';
import { junctions } from '../../engine/county/mesh';
import type { CountyWorld, Roadway } from '../../engine/county/world';
import type { XZ } from '../../engine/county/types';
import { chunkKey, TILE, type ChunkKey } from '../../engine/stream/chunks';
import { kitOf } from '../kit';
import { modelKey, type Kit, type Params } from '../kit/kit';
import { hash, Random, seedOf } from '../kit/shape';
import type { BoardSpec } from '../kit/street';
import { along } from './along';
import { land, local, Occupancy, pavingTop, roadEdge, stand, type Foot, type Placement } from './place';
import type { Choice, Item, Layout, Line, Row, Scatter } from './types';

export interface Resolved {
  placements: Placement[];
  byChunk: Map<ChunkKey, Placement[]>;
  dropped: { id: string; why: string }[];
  occupied: Occupancy;
  /** paving: things stand on it, nothing grows through it */
  paved: Occupancy;
}

const RAD = Math.PI / 180;
const at = (p: Placement): ChunkKey => chunkKey(Math.floor(p.x / TILE), Math.floor(p.z / TILE));

const span = (L: number, from = 0, to = L): [number, number] => [from < 0 ? L + from : from, Math.min(L, to <= 0 ? L + to : to)];

/** the same parameters under one seed, for a kit whose seeds all give the same model */
const oneSeed = (kit: Kit, p: Params): Params => (kit.single?.(p) ? { ...p, seed: 1 } : p);

class Resolver {
  world: CountyWorld;
  layout: Layout;
  out: Placement[] = [];
  byId = new Map<string, Placement>();
  occupied = new Occupancy();
  paved = new Occupancy();
  dropped: Resolved['dropped'] = [];
  /** `${node} ${road} ${side}` of every sidewalk that runs up to a junction */
  private walks = new Map<string, { line: Line; off: number }>();
  private names: string[];

  constructor(world: CountyWorld, layout: Layout) {
    this.world = world;
    this.layout = layout;
    this.names = [...(layout.names ?? [])];
  }

  /** places a kit, or says why it won't go there */
  put(id: string, kitId: string, given: Params, x: number, z: number, yaw: number, o: { deck?: string; minY?: number; y?: number } = {}): Placement | string {
    const kit = kitOf(kitId), p = oneSeed(kit, given), { w, d, h } = kit.size(p), f: Foot = { x, z, yaw, w, d };
    if (this.byId.has(id)) return `the id "${id}" is taken`;
    let y: number, low: number, tilt: [number, number] | undefined;
    if (o.deck) {
      const deck = this.byId.get(o.deck);
      if (!deck) return `no deck "${o.deck}" before it`;
      const c = Math.abs(Math.cos(yaw - deck.yaw)), s = Math.abs(Math.sin(yaw - deck.yaw)), [lx, lz] = [x - deck.x, z - deck.z];
      const ax = lx * Math.cos(deck.yaw) - lz * Math.sin(deck.yaw), az = lx * Math.sin(deck.yaw) + lz * Math.cos(deck.yaw);
      if (Math.abs(ax) + (w * c + d * s) / 2 > deck.w / 2 || Math.abs(az) + (w * s + d * c) / 2 > deck.d / 2) return `hangs over the edge of ${o.deck}`;
      y = low = deck.y;
    } else {
      const g = stand(this.world, kit, p, f, o.minY);
      if (typeof g === 'string') return g;
      ({ y, low, tilt } = g);
      const under = !kit.drape && (kit.tilt || Math.max(w, d) <= 4) ? this.paved.over(x, z) : undefined;
      if (under) y += pavingTop(this.world, kitOf(under.kit), x, z) - land(this.world, x, z); // on the sidewalk, not in it
      if (o.y !== undefined) y = Math.max(y, o.y);
    }
    if (!kit.ghost && !kit.overhead) {
      const hit = this.occupied.hit({ ...f, id, kit: kitId, deck: o.deck });
      if (hit) return `stands in ${hit.id}`;
    }
    // a deck's piles, walls and fenders reach its lowest ground
    const q = kitId === 'deck' ? { ...p, drop: Math.min(13, Math.ceil((y - low + 0.6) * 2) / 2) } : kitId === 'ramp' ? { ...p, fall: this.fall(f, y) } : p;
    const made: Placement = { id, kit: kitId, p: q, x, y, z, yaw, w, d, h, ...(tilt ? { tilt } : {}), ...(o.deck ? { deck: o.deck } : {}) };
    this.out.push(made);
    this.byId.set(id, made);
    if (kit.drape) this.paved.add(made);
    if (!kit.ghost && !kit.overhead) this.occupied.add(made);
    return made;
  }

  /** how far below a ramp's top the lowest ground along its foot lies: its foot ends just in the ground */
  private fall(f: Foot, y: number) {
    const foot = [-0.5, -0.25, 0, 0.25, 0.5].map((k) => { const [x, z] = local(f, k * f.w, -f.d / 2); return land(this.world, x, z); });
    return Math.max(0.05, Math.ceil((y - Math.min(...foot) + 0.02) * 100) / 100);
  }

  /** a site's (or a row house's) items, in its frame */
  items(owner: string, frame: { x: number; z: number; yaw: number }, items: Item[], loose = false) {
    items.forEach((it, n) => {
      const id = `${owner}/${it.id ?? `${it.kit}${n}`}`, [ax, az] = it.at ?? [0, 0], yaw = frame.yaw + (it.yaw ?? 0) * RAD;
      const g = it.grid, [nx, nz] = g?.n ?? [1, 1];
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, seed = seedOf(id) + k;
        if (g?.skip && hash(seed, 7) < g.skip) continue;
        const [x, z] = local(frame, ax + (i - (nx - 1) / 2) * (g?.step[0] ?? 0), az + (j - (nz - 1) / 2) * (g?.step[1] ?? 0));
        const r = this.put(g ? `${id}.${k}` : id, it.kit, { seed: 1 + Math.floor(hash(seed, 3) * (it.vary ?? 6)), ...it.p }, x, z, yaw, { deck: it.deck, minY: Math.max(it.y ?? -Infinity, (it.level && this.byId.get(it.level)?.y) || -Infinity) });
        if (typeof r === 'string' && !loose && !it.loose && !g) this.dropped.push({ id, why: r });
      }
    });
  }

  road(id: string): Roadway {
    const r = this.world.roads.find((q) => q.id === id);
    if (!r) throw new Error(`layout ${this.layout.district}: no road "${id}"`);
    return r;
  }

  row(row: Row) {
    const r = this.road(row.road), rnd = new Random(seedOf(row.id) + (row.seed ?? 0)), [s0, s1] = span(r.length, row.from, row.to), sgn = row.side === 'r' ? 1 : -1;
    const names = [...(row.names ?? [])], total = row.kits.reduce((a, k) => a + (k.weight ?? 1), 0);
    const pick = (): Choice => { let u = rnd.next() * total; return row.kits.find((k) => (u -= k.weight ?? 1) < 0) ?? row.kits[0]; };
    let n = 0;
    for (let s = s0; s < s1;) {
      const c = pick(), p: Params = { seed: rnd.int(1, c.vary ?? 40), ...c.p }, set = rnd.range(...row.setback);
      const from = names.length ? names : this.names, named = p.name === undefined && (c.kit === 'shop' || (c.kit === 'shed' && names.length > 0));
      if (named) p.name = from[0];
      const { w, d } = kitOf(c.kit).size(p);
      if (s + w > s1) break;
      // tries the spot, then two metres on and two more, until it fits or the road runs out
      let done: Placement | null = null;
      for (; s + w <= s1 && !done; s += done ? 0 : 2) {
        const q = along(r, s + w / 2), nx = -q.tz * sgn, nz = q.tx * sgn, off = r.width / 2 + set + d / 2;
        const got = this.put(`${row.id}/${n}`, c.kit, p, q.x + nx * off, q.z + nz * off, Math.atan2(-nx, -nz) + (row.turn ?? 0) * RAD);
        if (typeof got !== 'string') done = got;
      }
      if (!done) break;
      if (named) from.shift();
      if (c.with) this.items(done.id, done, c.with, true);
      n++;
      s += w + rnd.range(...row.gap);
    }
  }

  /** a junction's kerb arcs, each with the two road sides it joins and how far from the node it leaves them */
  arcs(node: string) {
    return (junctions(this.world).aprons.get(node)?.kerbs ?? []).map(({ a, b, pts }) => {
      const end = (road: Roadway, p: XZ, left: boolean) => {
        const s = polylineNearest(p[0], p[1], road.pts, road.cum).s, out = road.from === node;
        return { road, side: (out === left ? 'r' : 'l') as 'r' | 'l', d: out ? s : road.length - s };
      };
      return { pts, ends: [end(a, pts[0], true), end(b, pts[pts.length - 1], false)] };
    });
  }

  /** how far from a junction a sidewalk on this side of a road may start: where the kerb arc (or, on a side with none, the plate) leaves its edge */
  leaves(node: string, road: Roadway, side: 'r' | 'l') {
    const ap = junctions(this.world).aprons.get(node);
    return ap ? (this.arcs(node).flatMap((a) => a.ends).find((e) => e.road === road && e.side === side)?.d ?? (ap.mouth.get(road) ?? 0) + 0.25) : null;
  }

  /** the sidewalks that run up to a junction, by node, road and side: found before any is laid, so each knows its neighbours */
  findWalks() {
    for (const l of this.layout.lines) if (kitOf(l.kit).kerbside && 'road' in l.along) {
      const road = this.road(l.along.road), { side, off } = l.along, [s0, s1] = span(road.length, l.along.from, l.along.to);
      for (const node of [road.from, road.to]) {
        const d = this.leaves(node, road, side);
        // (one that stops well short of the junction stays as it is)
        if (d !== null && (node === road.from ? s0 : road.length - s1) < d + 12) this.walks.set(`${node} ${road.id} ${side}`, { line: l, off });
      }
    }
  }
  /** whether sidewalks reach both ends of an arc, so one runs on round the corner */
  round(node: string, arc: { ends: { road: Roadway; side: string }[] }) { return arc.ends.every((e) => this.walks.has(`${node} ${e.road.id} ${e.side}`)); }

  /** the sidewalks round the corners: one short length per chord of each kerb arc, mitred to the next */
  corners() {
    const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))), mm = (v: number) => Math.round(v * 1000) / 1000;
    for (const node of junctions(this.world).aprons.keys()) this.arcs(node).forEach((arc, n) => {
      if (!this.round(node, arc)) return;
      const { line, off } = this.walks.get(`${node} ${arc.ends[0].road.id} ${arc.ends[0].side}`)!, { d } = kitOf(line.kit).size(line.p ?? {});
      const P = arc.pts, way = P.slice(1).map((p, i) => Math.atan2(p[1] - P[i][1], p[0] - P[i][0]));
      // the arc comes in along the first road's edge and goes out along the second's
      const [inn, out] = arc.ends.map((e, k) => { const o = e.road.from === node, q = along(e.road, o ? e.d : e.road.length - e.d), v = o === (k === 1) ? 1 : -1; return Math.atan2(q.tz * v, q.tx * v); });
      way.forEach((a, i) => {
        // the land is on the arc's (tz, -tx) side and the plate on the other, where the kerb faces; its +x runs along the arc
        const [p, q] = [P[i], P[i + 1]], tx = Math.cos(a), tz = Math.sin(a);
        const cut = [i ? Math.tan(turn(way[i - 1], a) / 2) : Math.tan(turn(inn, a)), i < way.length - 1 ? Math.tan(turn(a, way[i + 1]) / 2) : Math.tan(turn(a, out))].map((v) => mm(v * d));
        this.put(`corner/${node}-${n}/${i}`, line.kit, { seed: 1, ...line.p, w: mm(Math.hypot(q[0] - p[0], q[1] - p[1])), cut }, (p[0] + q[0]) / 2 + tz * off, (p[1] + q[1]) / 2 - tx * off, Math.atan2(-tz, tx));
      });
    });
  }

  line(l: Line) {
    const road = 'road' in l.along ? this.road(l.along.road) : null, a = l.along;
    // the line as points `step` apart, each with its direction
    const spots: { x: number; z: number; yaw: number; w: number }[] = [], open = [false, false];
    const face = (tx: number, tz: number, side: number) => {
      const f = l.face ?? (road ? 'road' : 'r');
      if (f === 'along') return Math.atan2(tx, tz);
      if (f === 'against') return Math.atan2(-tx, -tz);
      const k = f === 'r' ? 1 : f === 'l' ? -1 : f === 'road' ? -side : side;
      return Math.atan2(-tz * k, tx * k);
    };
    if ('road' in a && road) {
      let [s0, s1] = span(road.length, a.from, a.to);
      // a sidewalk ends where the junction's kerb arc begins, whatever the data says, if one runs on round the corner
      if (kitOf(l.kit).kerbside) for (const node of [road.from, road.to]) if (this.walks.has(`${node} ${road.id} ${a.side}`)) {
        const first = node === road.from, d = this.leaves(node, road, a.side)!, on = this.arcs(node).some((c) => this.round(node, c) && c.ends.some((e) => e.road === road && e.side === a.side));
        if (first) s0 = on ? d : Math.max(s0, d); else s1 = on ? road.length - d : Math.min(s1, road.length - d);
        if (!on) open[first ? 0 : 1] = true;
      } else open[node === road.from ? 0 : 1] = true;
      const sgn = a.side === 'r' ? 1 : -1, n = Math.max(1, Math.floor((s1 - s0) / l.step));
      const offs = (s: number): XZ => { const q = along(road, s); return [q.x - q.tz * sgn * (road.width / 2 + a.off), q.z + q.tx * sgn * (road.width / 2 + a.off)]; };
      for (let i = 0; i < n; i++) {
        // a length of fence spans its own chord of the curve; things farther apart stand on the curve itself
        const s = s0 + ((s1 - s0) * (i + 0.5)) / n, h = Math.min(4, (s1 - s0) / n / 2), A = offs(s - h), B = offs(s + h), L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
        spots.push({ x: (A[0] + B[0]) / 2, z: (A[1] + B[1]) / 2, yaw: face((B[0] - A[0]) / L, (B[1] - A[1]) / L, sgn), w: L });
      }
    } else if ('path' in a) for (let k = 0; k < a.path.length - 1; k++) {
      const [A, B] = [a.path[k], a.path[k + 1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, n = Math.max(1, Math.round(L / l.step)), tx = (B[0] - A[0]) / L, tz = (B[1] - A[1]) / L;
      for (let i = 0; i < n; i++) spots.push({ x: A[0] + (tx * L * (i + 0.5)) / n, z: A[1] + (tz * L * (i + 0.5)) / n, yaw: face(tx, tz, 1), w: L / n });
    }
    const kit = kitOf(l.kit), params = (i: number, w: number): Params => ({ seed: 1 + Math.floor(hash(seedOf(l.id), i) * (l.vary ?? 4)), ...l.p, ...(l.every && i % l.every.n === 0 ? l.every.p : {}), ...(l.fit ? { w: Math.round(w * 20) / 20 } : {}) });
    // a wall keeps one height past small dips: the highest ground over three bays each way, in steps of 10 cm
    const tops = l.level ? spots.map((s, i) => { const p = params(i, s.w), g = stand(this.world, kit, p, { ...s, ...kit.size(p) }); return typeof g === 'string' ? -Infinity : g.y; }) : null;
    let last: Placement | null = null, wire = 0;
    spots.forEach((s, i) => {
      if (l.skip && hash(seedOf(l.id) + 11, i) < l.skip) return;
      const y = tops ? Math.ceil(Math.max(...tops.slice(Math.max(0, i - 3), i + 4)) * 10) / 10 : undefined;
      // (the end of a sidewalk that stops there is closed: on a road's right side its +x runs back along the road)
      const end = 'side' in a && ((open[0] && i === 0) || (open[1] && i === spots.length - 1)) ? ((i === 0) === (a.side === 'r') ? 1 : -1) : undefined;
      const got = this.put(`${l.id}/${i}`, l.kit, { ...params(i, s.w), ...(end ? { end } : {}) }, s.x, s.z, s.yaw, { y });
      if (typeof got === 'string') return;
      if (l.wires && last && Math.hypot(got.x - last.x, got.z - last.z) < l.step * 1.6) {
        const dx = got.x - last.x, dz = got.z - last.z, c = Math.cos(last.yaw), sn = Math.sin(last.yaw);
        const to = [dx * c - dz * sn, got.y - last.y, dx * sn + dz * c].map((v) => Math.round(v * 100) / 100);
        this.put(`${l.id}/wire${wire++}`, 'wires', { to, turn: Math.round((got.yaw - last.yaw) * 1000) / 1000 }, last.x, last.z, last.yaw, { y: last.y });
        const w = this.byId.get(`${l.id}/wire${wire - 1}`);
        if (w) w.y = last.y; // (hung from the poles, whatever the ground does between)
      }
      last = got;
    });
  }

  /** a signpost at each junction, a board per road, and stop signs where smaller roads meet bigger ones */
  junctions() {
    const { county, roads, rules } = this.world, D = county.districts.find((d) => d.id === this.layout.district)!, rank = ['rail', 'dirt', 'back', 'street', 'main', 'highway'];
    const o = this.layout.signposts ?? {}, names = new Map(county.nodes.map((n) => [n.id, n.name ?? n.id]));
    for (const node of county.nodes) {
      if (o.skip?.includes(node.id) || !(o.nodes ? o.nodes.includes(node.id) : polySigned(node.x, node.z, D.polygon) >= 0)) continue;
      const out = roads.filter((r) => r.class !== 'rail' && (r.from === node.id || r.to === node.id)).map((r) => {
        const fwd = r.from === node.id, q = along(r, fwd ? Math.min(40, r.length / 2) : r.length - Math.min(40, r.length / 2));
        return { r, fwd, a: Math.atan2(q.x - node.x, q.z - node.z), to: names.get(fwd ? r.to : r.from)! };
      }).sort((p, q) => p.a - q.a);
      if (out.length < 3) continue;
      const boards: BoardSpec[] = out.map((e) => ({ road: e.r.name, to: e.to, km: (e.r.length / 1000).toFixed(1), yaw: Math.round(e.a * 1000) / 1000 }));
      // the widest corners first: the first clear spot out along the middle of one
      const corners = out.map((e, i) => { const b = out[(i + 1) % out.length].a + (i === out.length - 1 ? Math.PI * 2 : 0); return { mid: (e.a + b) / 2, wide: b - e.a }; }).sort((p, q) => q.wide - p.wide);
      let why: Placement | string = 'no clear corner';
      search: for (const c of corners) for (let d = 6; d <= 36; d += 1.5) {
        const x = node.x + Math.sin(c.mid) * d, z = node.z + Math.cos(c.mid) * d;
        // near enough to the road to be read, far enough not to be hit
        if (roadEdge(this.world, x, z) > 7) break;
        why = this.put(`signpost/${node.id}`, 'signpost', { seed: 1, boards: JSON.stringify(boards) }, x, z, 0);
        if (typeof why !== 'string') break search;
      }
      if (typeof why === 'string') this.dropped.push({ id: `signpost/${node.id}`, why });
      const top = Math.max(...out.map((e) => rank.indexOf(e.r.class)));
      for (const e of out) {
        if (rank.indexOf(e.r.class) >= top || !rules.roadClasses[e.r.class]) continue;
        for (let s = 9; s < 34; s += 1.5) {
          const q = along(e.r, e.fwd ? s : e.r.length - s), k = e.fwd ? -1 : 1, tx = q.tx * k, tz = q.tz * k; // the way traffic arrives
          const off = e.r.width / 2 + 1, x = q.x - tz * off, z = q.z + tx * off;
          if (typeof this.put(`stop/${node.id}-${e.r.id}`, 'roadsign', { seed: 1, kind: 'stop' }, x, z, Math.atan2(-tx, -tz)) !== 'string') break;
        }
      }
    }
  }
}

export function resolve(world: CountyWorld, layout: Layout): Resolved {
  const r = new Resolver(world, layout);
  // what is placed by hand first, then the junctions, the lines along the roads, and the rows behind them
  for (const s of layout.sites) r.items(s.id, { x: s.at[0], z: s.at[1], yaw: s.yaw * RAD }, s.items);
  // (the paving before the junctions: their signs stand on it)
  const paving = (l: Line) => !!kitOf(l.kit).drape;
  r.findWalks();
  for (const l of layout.lines) if (paving(l)) r.line(l);
  r.corners();
  r.junctions();
  for (const l of layout.lines) if (!paving(l)) r.line(l);
  for (const row of layout.rows) r.row(row);
  const byChunk = new Map<ChunkKey, Placement[]>();
  for (const p of r.out) { const k = at(p), c = byChunk.get(k); if (c) c.push(p); else byChunk.set(k, [p]); }
  return { placements: r.out, byChunk, dropped: r.dropped, occupied: r.occupied, paved: r.paved };
}

export interface Sown { kit: string; p: Params; x: number; y: number; z: number; yaw: number; scale: number }

/** every model the scatters may sow, once */
export function sowable(layout: Layout): { kit: string; p: Params }[] {
  const out = new Map<string, { kit: string; p: Params }>();
  for (const s of layout.scatters) for (const c of s.kits) for (let seed = 1; seed <= (c.vary ?? 3); seed++) { const p = oneSeed(kitOf(c.kit), { seed, ...c.p }); out.set(modelKey(c.kit, p), { kit: c.kit, p }); }
  return [...out.values()];
}

/** the scattered plants and litter of one chunk: each grid cell of a scatter decides for itself, so chunks agree */
export function scatterChunk(world: CountyWorld, layout: Layout, done: Resolved, ix: number, iz: number): Sown[] {
  const out: Sown[] = [], [x0, z0, x1, z1] = [ix * TILE, iz * TILE, (ix + 1) * TILE, (iz + 1) * TILE];
  for (const s of layout.scatters) if (nearBox(s, x0, z0, x1, z1)) {
    const step = Math.sqrt(10000 / s.perHa), seed = seedOf(s.id) + (s.seed ?? 0), clear = s.clear ?? 0.6, clump = s.clump ?? 0, size = s.clumpSize ?? 14, on = new Set(s.on);
    const total = s.kits.reduce((a, k) => a + (k.weight ?? 1), 0);
    for (let j = Math.floor(z0 / step) - 1; j * step < z1; j++) for (let i = Math.floor(x0 / step) - 1; i * step < x1; i++) {
      const h = (k: number) => hash(i * 7919 + k * 131 + seed, j * 6101 - k * 17 + (seed >> 5));
      const x = (i + h(1)) * step, z = (j + h(2)) * step;
      if (x < x0 || x >= x1 || z < z0 || z >= z1 || polySigned(x, z, s.poly) < 0) continue;
      if (clump && fbm(x / size + seed % 97, z / size - seed % 89, 3) * 0.9 + 0.5 < clump * (0.55 + 0.45 * h(3))) continue;
      const g = world.ground(x, z);
      if (g.road || g.water || !on.has(g.surface) || (s.y && (g.y < s.y[0] || g.y > s.y[1]))) continue;
      if (roadEdge(world, x, z, clear + 1) < clear || done.occupied.covered(x, z, 0.4) || done.paved.covered(x, z)) continue;
      let u = h(4) * total;
      const c = s.kits.find((k) => (u -= k.weight ?? 1) < 0) ?? s.kits[0], [lo, hi] = s.scale ?? [0.8, 1.25];
      out.push({ kit: c.kit, p: oneSeed(kitOf(c.kit), { seed: 1 + Math.floor(h(5) * (c.vary ?? 3)), ...c.p }), x, y: land(world, x, z) - 0.03, z, yaw: h(6) * Math.PI * 2, scale: lo + (hi - lo) * h(7) });
    }
  }
  return out;
}
const nearBox = (s: Scatter, x0: number, z0: number, x1: number, z1: number) =>
  s.poly.some((p) => p[0] >= x0) && s.poly.some((p) => p[0] < x1) && s.poly.some((p) => p[1] >= z0) && s.poly.some((p) => p[1] < z1);
