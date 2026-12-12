// Checks data/county/*.json: references, junction choices, connectivity, roads in water, crossings without a junction.
// Prints the numbers docs/game/county.md quotes. Exits non-zero on an error. Usage: node mockups/county-greybox/tools/check.mjs
import { readFileSync } from 'node:fs';
import { buildCounty, pointInPoly, dist } from '../js/graph.js';

const root = new URL('../../../data/county/', import.meta.url);
const county = JSON.parse(readFileSync(new URL('county.json', root)));
const rules = JSON.parse(readFileSync(new URL('rules.json', root)));
const errors = [], notes = [];
const G = buildCounty(county, rules);

// unique ids
for (const [list, what] of [[county.nodes, 'node'], [county.roads, 'road'], [county.turfs, 'turf'], [county.objectives, 'objective'], [county.landmarks, 'landmark']]) {
  const seen = new Set(); for (const x of list) { if (seen.has(x.id)) errors.push(`duplicate ${what} id ${x.id}`); seen.add(x.id); }
}

// node districts match their prefix
const prefix = { s: 'saltmarsh', m: 'millrace', d: 'drywash' };
for (const n of G.nodes.values()) {
  const d = G.districtAt(n.x, n.z)?.id, want = prefix[n.id[1] === '_' ? n.id[0] : ''];
  if (want && d !== want) errors.push(`node ${n.id} is in ${d}, expected ${want}`);
}

// junction choices
for (const n of G.nodes.values()) {
  const deg = n.edges.length, anchored = G.turfByNode.has(n.id) || G.homes.has(n.id) || n.kind === 'spawn';
  if (deg === 0) errors.push(`node ${n.id} has no road`);
  else if (deg === 1 && !G.turfByNode.has(n.id)) errors.push(`node ${n.id} is a dead end`);
  else if (deg === 1) notes.push(`${n.name} is a cul-de-sac turf: one road in`);
  else if (deg === 2 && !anchored) errors.push(`node ${n.id} has 2 roads: not a junction and not a turf`);
}

// connected
const seen = new Set(['forks']), q = ['forks'];
while (q.length) for (const l of G.nodes.get(q.pop()).edges) if (!seen.has(l.other)) { seen.add(l.other); q.push(l.other); }
for (const id of G.nodes.keys()) if (!seen.has(id)) errors.push(`node ${id} unreachable from the clubhouse`);

// roads in water (unless they say what they bridge)
const sea = county.water.filter(w => w.polygon && w.kind !== 'marsh'), river = county.water.find(w => w.id === 'river');
const nearLine = (x, z, line, w) => line.some((p, i) => i < line.length - 1 && segDist(x, z, p, line[i + 1]) < w);
function segDist(x, z, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return dist(x, z, a[0] + u * dx, a[1] + u * dz); }
for (const e of G.edges) {
  const wet = e.pts.some(([x, z]) => sea.some(w => pointInPoly(x, z, w.polygon)) || nearLine(x, z, river.line, river.width / 2));
  if (wet && !e.bridges) errors.push(`road ${e.id} runs through water without a bridge`);
}

// crossings without a junction
function cross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
for (let i = 0; i < G.edges.length; i++) for (let j = i + 1; j < G.edges.length; j++) {
  const A = G.edges[i], B = G.edges[j]; let hit = false;
  for (let a = 0; a < A.pts.length - 1 && !hit; a++) for (let b = 0; b < B.pts.length - 1 && !hit; b++) hit = cross(A.pts[a], A.pts[a + 1], B.pts[b], B.pts[b + 1]);
  if (hit) errors.push(`roads ${A.id} and ${B.id} cross without a junction`);
}

// objectives reference real things
for (const o of county.objectives) {
  if (o.road && !G.roadById.has(o.road)) errors.push(`objective ${o.id}: unknown road ${o.road}`);
  for (const id of [o.start, o.pickup, ...(o.route || []), ...(o.loop || [])].filter(Boolean)) if (!G.nodes.has(id)) errors.push(`objective ${o.id}: unknown node ${id}`);
  if (!rules.objectiveTypes[o.type]) errors.push(`objective ${o.id}: unknown type ${o.type}`);
  for (let k = 0; k + 1 < (o.route || o.loop || []).length; k++) if (!G.route((o.route || o.loop)[k], (o.route || o.loop)[k + 1])) errors.push(`objective ${o.id}: no route between checkpoints`);
}

// numbers
const km = {}; for (const e of G.edges) km[e.class] = (km[e.class] || 0) + e.length / 1000;
const total = Object.values(km).reduce((a, b) => a + b, 0);
const junctions = [...G.nodes.values()].filter(n => n.edges.length >= 3);
const degHist = {}; for (const n of junctions) degHist[n.edges.length] = (degHist[n.edges.length] || 0) + 1;
console.log(`${county.name}: ${G.nodes.size} nodes, ${G.edges.length} roads, ${total.toFixed(1)} km of road`);
console.log('by class (km):', Object.fromEntries(Object.entries(km).map(([k, v]) => [k, +v.toFixed(1)])));
console.log(`junctions: ${junctions.length} (by number of roads: ${JSON.stringify(degHist)})`);
const speed = c => rules.roadClasses[c].topSpeed * 0.8;
const rideSec = (a, b) => { const r = G.route(a, b, e => e.length / speed(e.class)); return r ? r.cost : NaN; };
console.log('\nturf links (neighbours within the supply distance; metres by road / seconds at 80% of top speed):');
for (const t of G.turfs) {
  const ns = [...G.neighbours.get(t.node)].filter(([id]) => G.links.get(t.node).has(id)).map(([id, m]) => `${G.turfByNode.get(id)?.id || G.nodes.get(id).name} ${Math.round(m)}m/${Math.round(rideSec(t.node, id))}s`);
  console.log(`  ${t.district.padEnd(9)} ${t.id.padEnd(9)} ${t.value}v  roads in: ${G.nodes.get(t.node).edges.length}  ->  ${ns.join(', ')}`);
}
console.log('\nfrom the clubhouse (seconds at 80% of top speed):');
console.log('  ' + G.turfs.map(t => `${t.id} ${Math.round(rideSec('forks', t.node))}`).join(', '));
const far = [['s_point', 'd_mine'], ['s_fort', 'd_stateline'], ['s_docks', 'm_sawmill']].map(([a, b]) => `${G.nodes.get(a).name} -> ${G.nodes.get(b).name}: ${Math.round(rideSec(a, b))}s`);
console.log('longest rides:', far.join('; '));
for (const n of notes) console.log('note:', n);
if (errors.length) { console.error('\nERRORS:\n  ' + errors.join('\n  ')); process.exit(1); }
console.log('\nOK');
