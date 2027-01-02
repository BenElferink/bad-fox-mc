import type { HudState, Screen } from './state';

const list = <T>(xs: readonly T[], f: (x: T) => string | number): string => xs.map(f).join(',');

/** a key for what the screen that is showing draws as markup (not the numbers `update` patches every frame): the HUD
 *  re-renders only when it changes. It holds what that screen shows and nothing else, so what the screen does not draw
 *  (a chat on the road, a listing while riding) never redraws it, and what it does draw always does. */
export function structureKey(s: HudState, screen: Screen): string {
  // every screen: who rides (the patches), the district (the rocker), the rival (its colour) and the club
  const base = [list(s.crew, (u) => `${u.n}${u.kind}${u.you ? 'y' : ''}`), s.district.key, s.district.name, s.turf.name, s.turf.rival, s.player.club, s.phase === 'taken' ? 1 : 0];
  switch (screen) {
    case 'ride': return base.join('|');
    case 'junction': return [...base, s.junction ? list(s.junction.branches, (b) => `${b.dir}:${b.to}:${b.note}:${b.eta}`) : '-'].join('|');
    case 'turf': return [...base, s.turf.key, s.turf.name].join('|');
    case 'alert': return [...base, s.attack?.turf ?? '-', s.attack?.club ?? '-', s.week.day, s.week.label, list(s.inbox, (n) => `${n.from}:${n.time}:${n.title ?? ''}:${n.text}:${n.urgent ? 1 : 0}`)].join('|');
    case 'map': return [...base, s.here, s.attack?.turf ?? '-', s.attack?.club ?? '-', list(s.county.turfs, (t) => `${t}${s.owners[t] ?? ''}${s.influence[t] ?? 0}`), list(s.objectives, (o) => `${o.id}${o.at}`)].join('|');
    case 'jobs': return [...base, s.turf.name, s.turf.rival, list(s.objectives, (o) => `${o.id}:${o.kind}:${o.title}:${o.sub}:${o.reward}:${o.at}:${o.urgent ? 1 : 0}${o.live ? 1 : 0}`)].join('|');
    case 'crew': return [...base, list(s.chat, (c) => `${c.from}:${c.text}`)].join('|');
    case 'burner': return [...base, s.floor, s.market.chips.join(','), s.market.note ?? '', list(s.listings, (l) => `${l.n}:${l.where}:${l.price}`)].join('|');
    case 'garage': return [...base, s.garage.fox.n, s.garage.fox.skin, s.garage.fox.back, s.garage.bike, s.garage.bikes.join(','), s.garage.foxes.join(','), s.garage.note ?? '', s.garage.traitSwap ? 1 : 0].join('|');
    case 'pause': return [...base, s.garage.traitSwap ? 1 : 0].join('|');
  }
}
