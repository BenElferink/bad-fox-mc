// Plays the county headless: the autopilot bot rides, takes and defends turf under the real rules for N minutes, and the
// log shows how holding feels (how many turfs, how soon they're hit, how many fall). Used to tune data/county/rules.json.
// Usage: node mockups/county-greybox/tools/simulate.mjs [minutes=20] [--quiet]   (the rules are deterministic)
import { readFileSync } from 'node:fs';
import { buildCounty, pointInPoly, dist } from '../js/graph.js';
import { createSim, PLAYER, fmt } from '../js/sim.js';
import { createRider } from '../js/ride.js';

const root = new URL('../../../data/county/', import.meta.url);
const county = JSON.parse(readFileSync(new URL('county.json', root))), rules = JSON.parse(readFileSync(new URL('rules.json', root)));
const minutes = +(process.argv[2] || 20), quiet = process.argv.includes('--quiet');
const G = buildCounty(county, rules), sim = createSim(G);
const sea = county.water.find(w => w.id === 'sea').polygon, res = county.water.find(w => w.id === 'reservoir').polygon;
const isWater = (x, z) => pointInPoly(x, z, sea) || pointInPoly(x, z, res);
const home = G.nodes.get('forks'), rider = createRider(G, sim, { x: home.x + 25, z: home.z + 14, yaw: Math.PI / 2 - 0.45 }, { isWater });

const dt = 1 / 20, seen = new Set(), stats = { took: 0, lost: 0, decayed: 0, hit: 0, repelled: 0, cutOff: 0, maxHeld: 0, km: 0 };
const held = () => [...sim.S.turf.values()].filter(t => t.owner === PLAYER);
let lastMin = -1, px = rider.P.x, pz = rider.P.z;
for (let t = 0; t < minutes * 60; t += dt) {
  const input = rider.botInput(dt); rider.step(dt, input); sim.update(dt, rider.P);
  stats.km += dist(px, pz, rider.P.x, rider.P.z) / 1000; px = rider.P.x; pz = rider.P.z;
  for (const f of sim.S.feed) {
    const k = f.t.toFixed(2) + f.text; if (seen.has(k)) continue; seen.add(k);
    if (/^Took /.test(f.text)) stats.took++; if (/ took .* from|^[A-Z][\w ]+ took (?!.* from)/.test(f.text) && f.big && !/^Took/.test(f.text)) stats.lost++;
    if (/slipped to neutral/.test(f.text) && f.big) stats.decayed++; if (/ hit /.test(f.text)) stats.hit++; if (/^Drove /.test(f.text)) stats.repelled++; if (/^Cut off/.test(f.text)) stats.cutOff++;
    if (!quiet && (f.big || /ride on/.test(f.text))) console.log(`${fmt(sim.S.t).padStart(5)}  ${f.text}`);
  }
  stats.maxHeld = Math.max(stats.maxHeld, held().length);
  const m = Math.floor(sim.S.t / 60);
  if (m !== lastMin && m % 5 === 0 && !quiet) { lastMin = m; console.log(`${fmt(sim.S.t).padStart(5)}  -- holding ${held().length}: ${held().map(t => `${t.id} ${Math.round(t.hold)}`).join(', ') || 'nothing'} · ${rider.bot.goal}`); }
}
console.log(`\n${minutes} min solo with the autopilot: took ${stats.took}, lost ${stats.lost} to counter-attacks and ${stats.decayed} to decay; hit ${stats.hit} times, drove off ${stats.repelled}, cut off ${stats.cutOff} on the road; held at most ${stats.maxHeld}, ${held().length} at the end; rode ${stats.km.toFixed(1)} km; ${Math.round(sim.S.points)} points.`);
