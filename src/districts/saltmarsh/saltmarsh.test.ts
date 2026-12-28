// The whole of Saltmarsh Point, checked on the county's real ground: nothing on a road, in the water, aground, floating,
// buried or standing in something else, and every model sound at every level of detail.
import { describe, expect, it } from 'bun:test';
import { redtail } from '../../engine/county/redtail';
import { polySigned } from '../../engine/county/geom';
import { junctions } from '../../engine/county/mesh';
import { TILE } from '../../engine/stream/chunks';
import { KITS, kitOf } from '../kit';
import { buildKit, LODS, modelKey, rangeOf } from '../kit/kit';
import { MATERIALS, type MatSpec } from '../kit/palette';
import { bounds, triangles, type Part } from '../kit/shape';
import { SignSheet } from '../kit/signs';
import { DistrictBuilder } from '../layout/build';
import { checkPlacements, checkSown, deckSteps } from '../layout/check';
import { local, type Placement } from '../layout/place';
import { resolve, scatterChunk } from '../layout/resolve';
import { layout } from './layout';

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
  it('steps up onto every quay and pier from the land by no more than a kerb or two', () => {
    expect(deckSteps(world, done).filter((d) => d.step > 0.6)).toEqual([]);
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
    const on = all.filter((p) => !p.deck && !KITS.get(p.kit)!.overhead && p.kit !== 'vehicle' && J.apronsNear(p.x, p.z).some((a) => polySigned(p.x, p.z, a.poly) > 0));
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
    for (const k of ['dunegrass', 'reeds', 'shrub', 'pine', 'rock']) expect(kinds.has(k)).toBe(true);
  });
});

/** every distinct model the district uses, once */
const models = () => {
  const m = new Map(all.map((p) => [modelKey(p.kit, p.p), { kit: p.kit, p: p.p }]));
  for (const s of layout.scatters) for (const c of s.kits) for (let seed = 1; seed <= (c.vary ?? 3); seed++) m.set(modelKey(c.kit, { seed, ...c.p }), { kit: c.kit, p: { seed, ...c.p } });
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
    expect(sheet.used).toBeLessThanOrEqual(sheet.height);
  });
});

describe('Saltmarsh Point: as it is streamed', () => {
  it('hands out every placement once, in a cell or in a chunk, at every level', () => {
    const b = new DistrictBuilder(world, layout), cells = b.cellList();
    expect(cells.length).toBeGreaterThan(20);
    const c = cells.reduce((p, q) => (Math.hypot(q.x + 1900, q.z - 400) < Math.hypot(p.x + 1900, p.z - 400) ? q : p));
    const sizes = ([0, 1, 2, 3] as const).map((l) => triangles(b.cell(c.key, l).parts));
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    expect(sizes[1]).toBeGreaterThan(sizes[2]);
    expect(sizes[2]).toBeGreaterThanOrEqual(sizes[3]);
    const one = b.chunk(Math.floor(-2237 / TILE), Math.floor(-56 / TILE));
    expect(one.solids.some((s) => s.surface === 'concrete')).toBe(true);
    expect(one.models.every((m) => m.lods.length === 3)).toBe(true);
    expect(b.newSigns().length).toBeGreaterThan(0);
    expect(b.newSigns()).toEqual([]);
  });
});
