import type { HudState } from './state';

/** a key for what changes the markup (not just the numbers): the HUD re-renders only when this changes */
export function structureKey(s: HudState): string {
  return [
    s.crew.map((u) => `${u.n}${u.kind}${u.you ? 'y' : ''}`).join(','), s.objectives.map((o) => o.id).join(','), s.listings.length,
    s.garage.fox.n, s.garage.bike, s.garage.foxes.join(','), s.attack?.turf ?? '-', s.attack?.club ?? '-', s.turf.key, s.district.key, s.chat.length,
    s.junction ? s.junction.branches.map((b) => b.dir + b.to).join(',') : '-', Object.entries(s.owners).map(([k, v]) => k + v).join(''),
  ].join('|');
}
