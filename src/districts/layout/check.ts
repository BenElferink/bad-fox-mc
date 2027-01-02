// Reads a resolved district back and says what is wrong with it: nothing on a road, in the water, aground, floating,
// buried, or standing in something else. It measures the finished placements, whatever placed them.
import type { CountyWorld } from '../../engine/county/world';
import { kitOf } from '../kit';
import { clearOf } from '../kit/kit';
import { BUILT, contains, inside, joined, land, local, pavingTop, plane, roadEdge, samples, touch, type Placement } from './place';
import type { Resolved, Sown } from './resolve';

export function checkPlacements(world: CountyWorld, r: Resolved): string[] {
  const bad: string[] = [], byId = new Map(r.placements.map((p) => [p.id, p])), say = (p: { id: string }, why: string) => void bad.push(`${p.id}: ${why}`);
  if (byId.size !== r.placements.length) bad.push('two placements share an id');
  for (const p of r.placements) {
    const kit = kitOf(p.kit), clear = clearOf(kit, p.p) - 0.05;
    if (![p.x, p.y, p.z, p.yaw].every(Number.isFinite)) { say(p, 'not at a number'); continue; }
    if (p.deck) {
      const d = byId.get(p.deck);
      if (!d) say(p, `its deck ${p.deck} is missing`);
      else if (samples(p, 99).some(([x, z]) => !contains(d, x, z, 0.05))) say(p, `hangs over the edge of ${p.deck}`);
      else if (Math.abs(p.y - d.y) > 0.01) say(p, `stands ${(p.y - d.y).toFixed(2)} m off its deck`);
      continue;
    }
    if (p.kit === 'wires') continue; // hung from pole to pole
    let hi = -Infinity, low = Infinity, wet = 0, level = 0;
    const pts = samples(p, BUILT.has(p.kit) ? 4 : 2);
    for (const [x, z] of pts) {
      const e = roadEdge(world, x, z, 12), g = world.ground(x, z);
      if (e < clear && !kit.overhead) { say(p, `${(clear - e).toFixed(1)} m too near a road at ${x.toFixed(0)}, ${z.toFixed(0)}`); break; }
      if (g.water) { wet++; level = g.water.level; }
      hi = Math.max(hi, g.y);
      low = Math.min(low, g.y);
    }
    if (kit.on === 'water') {
      if (wet < pts.length) say(p, 'afloat, but partly on dry land');
      else if (hi > level - (kit.draft ?? 0.3) + 0.1) say(p, `aground: the bed is ${(level - hi).toFixed(1)} m down`);
      else if (Math.abs(p.y - level) > 0.01) say(p, 'not at the water level');
      continue;
    }
    if (BUILT.has(p.kit)) {
      if (hi > p.y) say(p, `the ground comes ${(hi - p.y).toFixed(1)} m through it`);
      continue;
    }
    if (wet) say(p, 'stands in the water');
    if (kit.drape) continue; // laid on the ground, wherever that goes
    if (kit.tilt) {
      const g = plane(world, p), lift = kitOf(r.paved.over(p.x, p.z)?.kit ?? p.kit).lift ?? 0, up = p.y - g.y - lift;
      if (Math.abs(up) > 0.02 || g.off > 0.12) say(p, `its wheels are ${Math.max(Math.abs(up), g.off).toFixed(2)} m off the ground`);
      continue;
    }
    const under = Math.max(p.w, p.d) <= 4 ? r.paved.over(p.x, p.z) : undefined, top = under ? pavingTop(world, kitOf(under.kit), p.x, p.z) : -Infinity;
    if (p.y < top - 0.06) say(p, `sunk into ${under!.id}`);
    if (p.y - low > (kit.foundation ?? 0.3) + 0.15) say(p, `floats ${(p.y - low).toFixed(1)} m above the ground at a corner; its foundation is ${kit.foundation ?? 0.3}`);
    if (hi - p.y > 0.6) say(p, `buried ${(hi - p.y).toFixed(1)} m`);
  }
  // overlaps: every pair once, by cells
  const solid = r.placements.filter((p) => { const k = kitOf(p.kit); return !k.ghost && !k.overhead; }).sort((a, b) => a.x - b.x), reach = (p: Placement) => Math.hypot(p.w, p.d) / 2;
  const widest = solid.reduce((a, p) => Math.max(a, reach(p)), 0);
  solid.forEach((a, i) => {
    for (let j = i + 1; j < solid.length && solid[j].x - a.x < reach(a) + widest; j++) {
      const b = solid[j];
      if (a.deck !== b.deck || a.id === b.deck || b.id === a.deck || joined(a, b)) continue;
      if (Math.abs(a.z - b.z) < reach(a) + reach(b) && touch(a, b, 0.05)) say(a, `stands in ${b.id}`);
    }
  });
  return bad;
}

/** a step this high or less is a kerb, which a wheel climbs, metres */
const KERB = 0.2;
/** how a deck is reached: up a ramp, over a kerb from the land, along another deck, or (null) not at all */
export interface Reached { id: string; by: 'ramp' | 'land' | 'deck' | null }

/** how a rider gets onto each deck, past its railings and what stands at its edge */
export function deckWays(world: CountyWorld, r: Resolved): Reached[] {
  const decks = r.placements.filter((p) => p.kit === 'deck'), ramps = r.placements.filter((p) => p.kit === 'ramp');
  const solid = r.placements.filter((p) => { const k = kitOf(p.kit); return !BUILT.has(p.kit) && !k.ghost && !k.overhead; });
  // room for a bike to pass: nothing within 70 cm either side
  const free = (x: number, z: number) => !solid.some((q) => Math.abs(q.x - x) < 40 && Math.abs(q.z - z) < 40 && contains(q, x, z, 0.7));
  /** points along a footprint's side, `out` metres beyond it */
  const side = (f: Placement, s: 'l' | 'r' | 'e' | 'b', out: number) => {
    const long = s === 'l' || s === 'r', L = long ? f.d : f.w, n = Math.max(2, Math.ceil(L)), to = (long ? f.w : f.d) / 2 + out;
    return Array.from({ length: n }, (_, i) => { const k = ((i + 0.5) / n - 0.5) * L; return local(f, ...((long ? [s === 'l' ? -to : to, k] : [k, s === 'e' ? to : -to]) as [number, number])); });
  };
  const open = (d: Placement) => (['l', 'r', 'e', 'b'] as const).filter((s) => !String(d.p.rail ?? '').includes(s)).flatMap((s) => { const a = side(d, s, 0.4), b = side(d, s, -0.8); return a.filter((p, i) => free(...p) && free(...b[i])); });
  // a ramp leads up if it ends at the deck's height, comes out of the ground at its foot, and nothing stands before it
  const leads = (q: Placement, d: Placement) => Math.abs(q.y - d.y) < 0.02
    && side(q, 'b', -0.02).every(([x, z]) => q.y - Number(q.p.fall) <= land(world, x, z) + 0.02)
    && side(q, 'b', 1).some(([x, z]) => free(x, z) && !world.ground(x, z).water);
  const way = new Map<string, Reached['by']>();
  for (const d of decks) {
    const edge = open(d);
    // (40 cm from a ramp's top edge, on it)
    if (ramps.some((q) => leads(q, d) && edge.some(([x, z]) => contains(q, x, z) && inside(q, x, z)[1] > q.d / 2 - 0.5))) way.set(d.id, 'ramp');
    else if (edge.some(([x, z]) => { const g = world.ground(x, z); return !g.water && d.y - g.y <= KERB && ![...decks, ...ramps].some((q) => q !== d && contains(q, x, z)); })) way.set(d.id, 'land');
  }
  for (let more = true; more;) {
    more = false;
    for (const d of decks) if (!way.has(d.id) && decks.some((q) => way.has(q.id) && Math.abs(q.y - d.y) < 0.02 && open(d).some(([x, z]) => contains(q, x, z)))) { way.set(d.id, 'deck'); more = true; }
  }
  return decks.map((d) => ({ id: d.id, by: way.get(d.id) ?? null }));
}

export function checkSown(world: CountyWorld, r: Resolved, sown: Sown[]): string[] {
  return sown.flatMap((s) => {
    const g = world.ground(s.x, s.z), where = `${s.kit} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`;
    if (g.road) return [`${where}: on ${g.road.name}`];
    if (roadEdge(world, s.x, s.z, 1) < 0) return [`${where}: on a junction`];
    if (g.water) return [`${where}: in the water`];
    const off = s.y - land(world, s.x, s.z);
    if (Math.abs(off) > 0.1) return [`${where}: ${off.toFixed(1)} m off the ground`];
    return r.occupied.covered(s.x, s.z) ? [`${where}: under something`] : [];
  });
}
