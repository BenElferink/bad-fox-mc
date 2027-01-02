// NOT RUN YET as it stands (2027-01-02): the machine was taken; tools/play/saltmarsh.sh's `test` step runs it first.
// The whole of Saltmarsh Point, checked on the county's real ground: nothing on a road, in the water, aground, floating,
// buried or standing in something else, and every model sound at every level of detail.
import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { redtail } from '../../engine/county/redtail';
import { polySigned } from '../../engine/county/geom';
import { junctions } from '../../engine/county/mesh';
import type { Footprint } from '../../engine/cover/mask';
import { TILE } from '../../engine/stream/chunks';
import { KITS, kitOf } from '../kit';
import { buildKit, LODS, modelKey, rangeOf, type Solid } from '../kit/kit';
import { MATERIALS, type MatSpec } from '../kit/palette';
import { bounds, triangles, type Part } from '../kit/shape';
import { SignSheet } from '../kit/signs';
import { boxMesh, DistrictBuilder, LEVELS, solidOf } from '../layout/build';
import { checkPlacements, checkSown, deckWays } from '../layout/check';
import { coverBy } from '../layout/masks';
import { contains, local, roadBed, samples, type Placement } from '../layout/place';
import { toBuild } from '../layout/protocol';
import { resolve, scatterChunk, sowable } from '../layout/resolve';
import { layout } from './layout';

setDefaultTimeout(60000);
const world = redtail(), done = resolve(world, layout), all = done.placements;
const of = (kit: string) => all.filter((p) => p.kit === kit);
const D = world.county.districts.find((d) => d.id === 'saltmarsh')!;

describe('Saltmarsh Point: the layout', () => {
  it('names only kits and roads that exist', () => {
    const used = [...layout.sites.flatMap((s) => s.items.map((i) => i.kit)), ...layout.lines.map((l) => l.kit), ...[...layout.rows, ...layout.scatters].flatMap((r) => r.kits.map((k) => k.kit))];
    for (const k of new Set(used)) expect(KITS.has(k)).toBe(true);
    const roads = new Set(world.roads.map((r) => r.id));
    for (const l of layout.lines) if ('road' in l.along) expect(roads.has(l.along.road)).toBe(true);
    for (const r of layout.rows) expect(roads.has(r.road)).toBe(true);
  });
  it('finds a place for everything set down by hand', () => {
    expect(done.dropped.map((d) => `${d.id}: ${d.why}`)).toEqual([]);
  });
  it('puts nothing on a road, in water, afloat on land, floating, buried or in something else', () => {
    expect(checkPlacements(world, done)).toEqual([]);
  });
  it('has a way for a bike onto every quay, pier and jetty', () => {
    const ways = deckWays(world, done);
    expect(ways.length).toBe(of('deck').length);
    expect(ways.filter((d) => !d.by)).toEqual([]);
    // (and the check sees it when one is gone, or walled off)
    const without = (drop: (p: Placement) => boolean, more: Placement[] = []) => deckWays(world, { ...done, placements: [...all.filter((p) => !drop(p)), ...more] }).filter((d) => !d.by).map((d) => d.id);
    expect(without((p) => p.id === 'pier/ramp')).toEqual(['pier/deck', 'pier/head']);
    const ramp = all.find((p) => p.id === 'pier/ramp')!, [x, z] = local(ramp, 0, -ramp.d / 2 - 1);
    expect(without(() => false, [{ ...all.find((p) => p.kit === 'containers')!, id: 'block', x, z, yaw: ramp.yaw + Math.PI / 2 }])).toEqual(['pier/deck', 'pier/head']);
  });
  it('leaves room to ride on from the top of every ramp', () => {
    const solid = all.filter((p) => !['deck', 'ramp', 'seawall'].includes(p.kit) && kitOf(p.kit).solids?.(p.p).length);
    for (const r of of('ramp')) for (let out = 0.5; out <= 3.5; out += 0.5) { // (room to turn: the boathouse stands just behind its ramp)
      const [x, z] = local(r, 0, r.d / 2 + out);
      expect(solid.filter((p) => contains(p, x, z, 0.7)).map((p) => `${r.id}: ${p.id} ${out} m on`)).toEqual([]);
    }
  });
  it('comes out the same every time', () => {
    expect(resolve(world, layout).placements).toEqual(all);
  });
  it('holds the places the county names', () => {
    for (const [kit, least] of [['stscrane', 3], ['ship', 1], ['markethall', 1], ['boathouse', 1], ['lighthouse', 1], ['canopy', 1], ['travellift', 1], ['shop', 60], ['cottage', 30], ['shed', 10], ['containers', 70], ['boat', 12], ['cradled', 6], ['fortwall', 7], ['seawall', 40], ['pole', 60], ['wires', 45], ['lamp', 40], ['palm', 20], ['wagon', 6], ['vehicle', 150]] as const)
      expect(`${kit}: ${of(kit).length >= least ? 'enough' : `${of(kit).length} of ${least}`}`).toBe(`${kit}: enough`);
    // (the clubhouse at Three Forks is inside the polygon, but it is the player's home and not this town's)
    for (const l of world.county.landmarks.filter((q) => q.kind !== 'clubhouse' && polySigned(q.x, q.z, D.polygon) >= 0)) expect(all.some((p) => Math.hypot(p.x - l.x, p.z - l.z) < 40)).toBe(true);
  });
  it('gives every shop a name of its own', () => {
    const names = [...of('shop'), ...of('shed')].map((p) => p.p.name).filter((n) => n !== 'MARSH BAIT & FUEL');
    expect(of('shop').every((p) => typeof p.p.name === 'string')).toBe(true);
    const given = names.filter(Boolean);
    expect(given.length - new Set(given).size).toBe(0);
  });
});

describe('Saltmarsh Point: its junctions', () => {
  const nodes = world.county.nodes.filter((n) => polySigned(n.x, n.z, D.polygon) >= 0).map((n) => ({ n, roads: world.roads.filter((r) => r.class !== 'rail' && (r.from === n.id || r.to === n.id)) })).filter((q) => q.roads.length > 2);
  it('have a signpost each, with one board per road, pointing down it', () => {
    expect(nodes.length).toBeGreaterThan(5);
    for (const { n, roads } of nodes) {
      const post = all.find((p) => p.id === `signpost/${n.id}`)!, boards = JSON.parse(post.p.boards as string) as { road: string; to: string; yaw: number }[];
      expect(boards.map((b) => b.road).sort()).toEqual(roads.map((r) => r.name).sort());
      for (const r of roads) {
        const p = r.from === n.id ? r.pts : [...r.pts].reverse(), k = Math.min(p.length - 1, Math.ceil(30 / (r.length / (r.pts.length - 1)))), a = Math.atan2(p[k][0] - n.x, p[k][1] - n.z);
        expect(boards.some((b) => b.road === r.name && Math.cos(b.yaw - a) > 0.9)).toBe(true);
      }
    }
  });
});

describe('Saltmarsh Point: its corners', () => {
  const J = junctions(world);
  it('leave the junction plates clear, out to the kerb arcs', () => {
    // (every metre of each footprint, not its middle alone)
    const on = all.filter((p) => !p.deck && !KITS.get(p.kit)!.overhead && p.kit !== 'vehicle' && samples(p, 1).some(([x, z]) => J.apronsNear(x, z).some((a) => polySigned(x, z, a.poly) > 0.05)));
    expect(on.map((p) => p.id)).toEqual([]);
  });
  it('have a sidewalk round each, from one street to the next without a gap', () => {
    const walks = of('sidewalk'), corners = new Map<string, Placement[]>();
    for (const p of walks) if (p.id.startsWith('corner/')) { const k = p.id.split('/')[1]; corners.set(k, [...(corners.get(k) ?? []), p]); }
    // the front and back of a length's end (e: -1 or 1)
    const edge = (p: Placement, e: number) => { const cut = ((p.p.cut as number[] | undefined) ?? [0, 0])[e < 0 ? 0 : 1], w = p.w / 2; return [local(p, e * w, p.d / 2), local(p, e * (w - cut), -p.d / 2)]; };
    const apart = (a: Placement, e: number, b: Placement, f: number) => { const [p, q] = [edge(a, e), edge(b, f)]; return Math.max(...[0, 1].map((k) => Math.hypot(p[k][0] - q[k][0], p[k][1] - q[k][1]))); };
    expect([...corners.keys()].map((k) => k.split('-')[0]).sort()).toEqual(['s_gull', 's_harbor', 's_market', 's_market', 's_market']);
    for (const list of corners.values()) {
      for (let i = 1; i < list.length; i++) expect(apart(list[i - 1], 1, list[i], -1)).toBeLessThan(0.03);
      const straight = walks.filter((p) => !p.id.startsWith('corner/'));
      for (const [p, e] of [[list[0], -1], [list[list.length - 1], 1]] as const) expect(Math.min(...straight.flatMap((q) => [apart(p, e, q, -1), apart(p, e, q, 1)]))).toBeLessThan(0.1);
    }
  });
});

describe('Saltmarsh Point: what grows', () => {
  it('grows only where it can, the same whichever chunk is asked first', () => {
    let n = 0;
    const kinds = new Set<string>();
    for (let iz = -7; iz < 7; iz += 2) for (let ix = -11; ix < -4; ix++) {
      const sown = scatterChunk(world, layout, done, ix, iz);
      expect(checkSown(world, done, sown)).toEqual([]);
      for (const s of sown) { kinds.add(s.kit); expect(Math.floor(s.x / TILE) === ix && Math.floor(s.z / TILE) === iz).toBe(true); }
      n += sown.length;
    }
    expect(n).toBeGreaterThan(3000);
    // in another order, from a layout worked out anew
    const again = resolve(world, layout), at = [[-9, 1], [-8, -1], [-6, 3], [-10, -3]];
    const other = [...at].reverse().map(([ix, iz]) => scatterChunk(world, layout, again, ix, iz)).reverse();
    expect(other.reduce((a, l) => a + l.length, 0)).toBeGreaterThan(0);
    expect(other).toEqual(at.map(([ix, iz]) => scatterChunk(world, layout, done, ix, iz)));
    for (const k of ['dunegrass', 'reeds', 'shrub', 'pine', 'rock']) expect(kinds.has(k)).toBe(true);
  });
});

/** every distinct model the district uses, once */
const models = () => {
  const m = new Map(all.map((p) => [modelKey(p.kit, p.p), { kit: p.kit, p: p.p }]));
  for (const s of sowable(layout)) m.set(modelKey(s.kit, s.p), s);
  return [...m.values()];
};
const sound = (parts: Part[]) => parts.every((q) => q.mat in MATERIALS && q.position.every(Number.isFinite) && q.normal.every(Number.isFinite) && q.uv.every(Number.isFinite) && q.color.every((c) => c >= 0 && c <= 1.01) && q.index.every((i) => i < q.position.length / 3));

describe('Saltmarsh Point: its models', () => {
  const sheet = new SignSheet(), list = models().map((m) => ({ ...m, lods: LODS.map((l) => buildKit(kitOf(m.kit), m.p, l, sheet)) }));
  it('are sound, get lighter with distance, and stay within budget', () => {
    const most: Record<string, number> = { ship: 60000, stscrane: 40000, markethall: 40000, boathouse: 40000, lighthouse: 30000, containers: 16000, shop: 16000 };
    for (const m of list) {
      const [a, b, c] = m.lods.map(triangles), name = modelKey(m.kit, m.p);
      expect(m.lods.every(sound) ? 'sound' : name).toBe('sound');
      expect(a > 0 && a >= b && b >= c ? 'lighter' : `${name}: ${a}, ${b}, ${c}`).toBe('lighter');
      expect(a <= (most[m.kit] ?? 14000) ? 'in budget' : `${name}: ${a} triangles`).toBe('in budget');
      const [r1, r2, r3] = rangeOf(kitOf(m.kit), m.p);
      expect(r1 < r2 && r2 < r3).toBe(true);
    }
  });
  it('keep to their footprints, down to their foundations', () => {
    const wide: Record<string, number> = { stscrane: 60, wires: 99, palm: 6, pine: 6.5, pole: 3, signpost: 3, lamp: 1.5, roadsign: 1, travellift: 2, ship: 6.5, boathouse: 2, shop: 1.6, prop: 1.6, fortwall: 1.5 };
    for (const m of list) {
      const kit = kitOf(m.kit), s = kit.size(m.p), [lo, hi] = bounds(m.lods[0]), over = Math.max(-lo[0] - s.w / 2, hi[0] - s.w / 2, -lo[2] - s.d / 2, hi[2] - s.d / 2);
      expect(over <= (wide[m.kit] ?? 1.4) ? 'inside' : `${modelKey(m.kit, m.p)}: ${over.toFixed(1)} m outside`).toBe('inside');
      expect(kit.on === 'land' && !kit.overhead && lo[1] > 0.06 ? `${modelKey(m.kit, m.p)} hangs ${lo[1].toFixed(2)} m up` : 'down').toBe('down');
    }
  });
  it('face outward: every triangle turns the way its normals point', () => {
    for (const m of list) for (const [lod, parts] of m.lods.entries()) {
      let inside = 0, whole = 0; // (leaves aside: their normals lean to the sky on purpose)
      for (const { mat, position: P, normal: N, index: I } of parts) if (!(MATERIALS as Record<string, MatSpec>)[mat].cut) for (let i = 0; i < I.length; i += 3) {
        const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n);
        whole += size;
        if (n[0] * (N[a] + N[b] + N[c]) + n[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + n[2] * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) inside += size;
      }
      // (slivers at a sharp corner may lean the wrong way; a piece built inside out may not)
      expect(inside <= whole * 0.01 ? 'outward' : `${modelKey(m.kit, m.p)} level ${lod}: ${((inside / whole) * 100).toFixed(1)} % faces inward`).toBe('outward');
    }
  });
  it('keep their awnings and chimneys where they are at every level', () => {
    for (const m of list.filter((q) => q.kit === 'shop' || q.kit === 'cottage')) {
      // a cottage's bricks are its chimney, unless it is built of them
      const [near, ...far] = m.lods.map((l) => l.filter((q) => q.mat === (m.kit === 'shop' ? 'canvas' : 'brick')));
      for (const l of far) {
        expect(l.length === near.length ? 'there' : `${modelKey(m.kit, m.p)}: comes or goes`).toBe('there');
        if (!near.length) continue;
        const [a, b] = [bounds(near), bounds(l)], off = Math.max(...[0, 1, 2].flatMap((k) => [Math.abs(a[0][k] - b[0][k]), Math.abs(a[1][k] - b[1][k])]));
        expect(off < 0.5 ? 'still' : `${modelKey(m.kit, m.p)}: moves ${off.toFixed(1)} m`).toBe('still');
      }
    }
  });
  it('fit all their signs on one sheet', () => {
    const r = sheet.booked.map((b) => b.rect);
    expect(r.length).toBeGreaterThan(200);
    expect(r.filter((a) => a.x < 0 || a.y < 0 || a.x + a.w > sheet.width || a.y + a.h > sheet.height)).toEqual([]);
    expect(r.filter((a, i) => r.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))).toEqual([]);
  });
});

/** how far outside a kit's solid a point of the model lies (negative: inside) */
const outside = (s: Solid, [x, y, z]: number[]) => {
  const c = Math.cos(s.ry ?? 0), n = Math.sin(s.ry ?? 0), dx = x - s.at[0], dz = z - s.at[2];
  return Math.max(Math.abs(dx * c - dz * n) - s.half[0], Math.abs(y - s.at[1]) - s.half[1], Math.abs(dx * n + dz * c) - s.half[2]);
};

describe('Saltmarsh Point: what is driven into', () => {
  // soft or light enough to ride through, or flat on the ground
  const through = new Set(['apron', 'guidepost', 'shrub:hedge', 'shrub:rose', 'wires', 'gear:plastic_crate_03', ...['bags', 'bench', 'bin', 'buoys', 'cones', 'mailbox', 'nets', 'rope', 'tyres', 'umbrella'].map((k) => `prop:${k}`)]);
  // how far past its solids a thing may show between 0.3 and 1.2 m up: a hull's bow and stern, a bowsprit, steps, braces, a splash apron
  const loose: Record<string, number> = { ship: 6.5, boat: 0.8, seawall: 0.9, billboard: 1, lighthouse: 0.45, rock: 0.45, 'prop:lifeguard': 1.4 };
  const nameOf = (p: { kit: string; p: Placement['p'] }) => `${p.kit}${p.p.kind ? `:${p.p.kind}` : ''}${p.p.model ? `:${p.p.model}` : ''}`;
  const placed = [...new Map(all.map((p) => [modelKey(p.kit, p.p), p])).values()], sheet = new SignSheet();
  it('has a solid, or is one of those that are ridden through', () => {
    expect([...new Set(placed.filter((p) => !kitOf(p.kit).solids?.(p.p).length && !kitOf(p.kit).ridden).map(nameOf))].filter((n) => !through.has(n))).toEqual([]);
  });
  it('is as big as it looks where a bike meets it', () => {
    const wrong: string[] = [];
    for (const p of placed) {
      const kit = kitOf(p.kit), solids = kit.solids?.(p.p) ?? [], most = loose[nameOf(p)] ?? loose[p.kit] ?? 0.3;
      if (!solids.length) continue;
      const parts = buildKit(kit, p.p, 0, sheet), [lo, hi] = bounds(parts);
      let off = 0;
      for (const { position: P, index: I } of parts) for (let i = 0; i < I.length; i += 3) for (const [a, b] of [[1 / 3, 1 / 3], [0.05, 0.05], [0.9, 0.05], [0.05, 0.9]]) {
        const q = [0, 1, 2].map((c) => P[I[i] * 3 + c] * (1 - a - b) + P[I[i + 1] * 3 + c] * a + P[I[i + 2] * 3 + c] * b);
        if (q[1] > 0.3 && q[1] < 1.2) off = Math.max(off, Math.min(...solids.map((s) => outside(s, q))));
      }
      if (off > most) wrong.push(`${modelKey(p.kit, p.p)}: ${off.toFixed(2)} m of it is not solid`);
      for (const s of solids) {
        const c = Math.abs(Math.cos(s.ry ?? 0)), n = Math.abs(Math.sin(s.ry ?? 0)), ex = [s.half[0] * c + s.half[2] * n, 0, s.half[0] * n + s.half[2] * c];
        const past = Math.max(...[0, 2].flatMap((k) => [lo[k] - s.at[k] + ex[k], s.at[k] + ex[k] - hi[k]]));
        if (past > 0.35) wrong.push(`${modelKey(p.kit, p.p)}: solid ${past.toFixed(2)} m past what is drawn`);
      }
    }
    expect(wrong).toEqual([]);
  });
  it('turns and leans with what is drawn', () => {
    const box: Solid = { half: [2, 0.5, 1], at: [1, 0.5, 3], ry: 0.4 }, at = { x: 100, y: 5, z: -40, yaw: 0.9, tilt: [0.08, -0.05] as [number, number] };
    const [v] = boxMesh(solidOf(box, at));
    const c = Math.cos(0.4), s = Math.sin(0.4);
    for (let i = 0; i < 8; i++) {
      // the same corner as the model draws it: turned about its own middle, set down at `at`, lifted along the slope
      const a = (i & 1 ? 2 : -2), b = (i & 2 ? 1 : 0), d = (i & 4 ? 1 : -1), lx = 1 + a * c + d * s, lz = 3 - a * s + d * c, [x, z] = local(at, lx, lz), y = 5 + b + lx * 0.08 - lz * 0.05;
      expect(Math.hypot(v[i * 3] - x, v[i * 3 + 1] - y, v[i * 3 + 2] - z)).toBeLessThan(0.08);
    }
    const [flat] = boxMesh(solidOf(box, { ...at, tilt: undefined })), [x, z] = local(at, 1 + 2 * c + s, 3 - 2 * s + c);
    expect(Math.hypot(flat[21] - x, flat[22] - 6, flat[23] - z)).toBeLessThan(1e-4);
  });
});

describe('Saltmarsh Point: as it is streamed', () => {
  const b = new DistrictBuilder(world, layout, new Set(), done), chunks = [...done.byChunk.keys()].map((k) => b.chunk(...(k.split(',').map(Number) as [number, number])));
  it('hands out every placement once, in a cell or in a chunk, at every level', () => {
    const models = new Map(chunks.flatMap((c) => c.models).map((m) => [m.key, m])), got = new Map<string, number>();
    expect(chunks.flatMap((c) => c.models).length).toBe(models.size);
    for (const c of chunks) {
      const [ix, iz] = c.key.split(',').map(Number);
      for (const i of c.items) got.set(i.model, (got.get(i.model) ?? 0) + i.data.length / 6);
      for (const s of scatterChunk(world, layout, done, ix, iz)) { const k = modelKey(s.kit, s.p); got.set(k, got.get(k)! - 1); }
    }
    const sown = new Set(sowable(layout).map((m) => modelKey(m.kit, m.p))), own = new Map<string, number>();
    for (const p of all) own.set(modelKey(p.kit, p.p), (own.get(modelKey(p.kit, p.p)) ?? 0) + 1);
    for (const [k, n] of got) {
      expect(n === 0 || n === own.get(k) ? 'once' : `${k}: ${n} of ${own.get(k)}`).toBe('once');
      // (one that is scattered too has no known number, so it gets the scatters' room)
      expect(models.get(k)!.count).toBe(sown.has(k) ? 0 : n);
    }
    // what no chunk hands out is in the cells, each once: as many triangles as the models have
    const sheet = new SignSheet(), cost = new Map<string, number>();
    for (const level of [0, 2] as const) {
      cost.clear();
      let drawn = 0, due = 0;
      for (const c of b.cellList()) drawn += triangles(b.cell(c.key, level).parts);
      for (const p of all) {
        const k = modelKey(p.kit, p.p);
        if (got.get(k) || rangeOf(kitOf(p.kit), p.p)[2] <= LEVELS[level]) continue; // (the second: too small to be drawn that far off)
        if (!cost.has(k)) cost.set(k, triangles(buildKit(kitOf(p.kit), p.p, level, sheet)));
        due += cost.get(k)!;
      }
      expect(due).toBeGreaterThan(0);
      expect(drawn).toBe(due);
    }
  });
  it('brings a model again when the chunk that had it never got through', () => {
    const fresh = new DistrictBuilder(world, layout, new Set(), done), [ix, iz] = chunks.find((c) => c.models.length)!.key.split(',').map(Number);
    const first = fresh.chunk(ix, iz).models.map((m) => m.key);
    expect(first.length).toBeGreaterThan(0);
    fresh.unsent();
    expect(fresh.chunk(ix, iz).models.map((m) => m.key)).toEqual(first);
    expect(fresh.chunk(ix, iz).models).toEqual([]);
  });
  it('gets lighter with distance, and books each sign once', () => {
    const c = b.cellList().reduce((p, q) => (Math.hypot(q.x + 1900, q.z - 400) < Math.hypot(p.x + 1900, p.z - 400) ? q : p)), sizes = ([0, 1, 2, 3] as const).map((l) => triangles(b.cell(c.key, l).parts));
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    expect(sizes[1]).toBeGreaterThan(sizes[2]);
    expect(sizes[2]).toBeGreaterThanOrEqual(sizes[3]);
    expect(b.newSigns().length).toBeGreaterThan(0);
    expect(b.newSigns()).toEqual([]);
    // with nothing else to do the rest are booked, and then there are none left to book
    const fresh = new DistrictBuilder(world, layout, new Set(), done);
    while (fresh.bookNext());
    const had = fresh.newSigns().length;
    for (const q of fresh.cellList()) fresh.cell(q.key, 0);
    expect(had).toBeGreaterThan(200);
    expect(fresh.newSigns()).toEqual([]);
  });
  it('lets a bike ride the sidewalks, the track and the ramps as they are drawn', () => {
    const decks = chunks.flatMap((c) => c.solids.filter((s) => s.surface)), ridden = chunks.flatMap((c) => c.ridden);
    for (const s of ['concrete', 'planks']) expect(decks.some((d) => d.surface === s)).toBe(true);
    for (const s of ['concrete', 'ballast', 'planks']) expect(ridden.some((r) => r.surface === s)).toBe(true);
    /** the highest ridden triangle over a point */
    const top = (x: number, z: number) => {
      let y = -Infinity;
      for (const { position: P, index: I } of ridden) for (let i = 0; i < I.length; i += 3) {
        const [a, b2, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], ux = P[b2] - P[a], uz = P[b2 + 2] - P[a + 2], vx = P[c] - P[a], vz = P[c + 2] - P[a + 2], det = ux * vz - uz * vx;
        if (Math.abs(det) < 1e-9) continue;
        const s = ((x - P[a]) * vz - (z - P[a + 2]) * vx) / det, t = (ux * (z - P[a + 2]) - uz * (x - P[a])) / det;
        if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) y = Math.max(y, P[a + 1] + s * (P[b2 + 1] - P[a + 1]) + t * (P[c + 1] - P[a + 1]));
      }
      return y;
    };
    for (const p of of('sidewalk').slice(0, 5)) expect(Math.abs(top(p.x, p.z) - roadBed(world, p.x, p.z) - 0.2)).toBeLessThan(0.05);
    for (const p of of('ramp')) {
      const [[x0, z0], [x1, z1]] = [local(p, 0.1, p.d / 2 - 0.1), local(p, 0.1, -p.d / 2 + 0.1)], fall = Number(p.p.fall);
      expect(Math.abs(top(x0, z0) - p.y)).toBeLessThan(0.05);
      expect(Math.abs(top(x1, z1) - p.y + fall)).toBeLessThan(0.05);
      expect(fall / p.d).toBeLessThan(0.15);
    }
  });
});

describe('two districts on one streamer', () => {
  it('each keep their ground bare on a chunk they share', () => {
    const last = new Map<string, Footprint[]>(), streamer = { setCoverMask: (k: string, f: Footprint[]) => { last.set(k, f); } };
    const a: Footprint = { kind: 'circle', x: 1, z: 1, r: 1 }, b: Footprint = { kind: 'circle', x: 9, z: 9, r: 2 };
    coverBy(streamer, 'one', '0,0', [a]);
    coverBy(streamer, 'two', '0,0', [b]);
    expect(last.get('0,0')).toEqual([a, b]);
    coverBy(streamer, 'one', '0,0', []);
    expect(last.get('0,0')).toEqual([b]);
    coverBy(streamer, 'two', '0,0', []);
    expect(last.get('0,0')).toEqual([]);
  });
  it('do not build a cell again while it is on its way', () => {
    const want = [{ key: 'a', level: 0 as const }, { key: 'b', level: 1 as const }];
    expect(toBuild(want, [{ key: 'a', level: 0 }])).toEqual([want[1]]);
    // (asked for at another level since: the last one on its way is what counts)
    expect(toBuild(want, [{ key: 'a', level: 0 }, { key: 'a', level: 2 }])).toEqual(want);
  });
});
