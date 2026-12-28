// Reads a resolved district back and says what is wrong with it: nothing on a road, in the water, aground, floating,
// buried, or standing in something else. It measures the finished placements, whatever placed them.
import type { CountyWorld } from '../../engine/county/world';
import { kitOf } from '../kit';
import { clearOf } from '../kit/kit';
import { contains, joined, land, owner, pavingTop, plane, roadEdge, samples, touch, type Placement } from './place';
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
    const pts = samples(p, p.kit === 'deck' ? 4 : 2);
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
    if (p.kit === 'deck' || p.kit === 'seawall') {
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

/** how each deck meets the land: the least step up onto it from dry ground around its edge (Infinity: no land there) */
export function deckSteps(world: CountyWorld, r: Resolved) {
  return r.placements.filter((p) => p.kit === 'deck').map((p) => {
    const edge = samples({ ...p, w: p.w + 0.8, d: p.d + 0.8 }, 2).filter(([x, z]) => !contains(p, x, z));
    const others = r.placements.filter((q) => q !== p && (q.kit === 'deck' || q.kit === 'seawall'));
    let least = Infinity;
    for (const [x, z] of edge) {
      const g = world.ground(x, z), on = others.find((q) => contains(q, x, z, 0.5));
      if (on) least = Math.min(least, Math.abs(p.y - on.y));
      else if (!g.water) least = Math.min(least, p.y - g.y);
    }
    return { id: p.id, owner: owner(p.id), step: least };
  });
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
