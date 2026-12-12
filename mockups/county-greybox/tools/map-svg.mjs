// Draws the county design map from data/county/*.json into docs/game/county-map.svg.
// Usage: node mockups/county-greybox/tools/map-svg.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildCounty } from '../js/graph.js';

const root = new URL('../../../', import.meta.url);
const county = JSON.parse(readFileSync(new URL('data/county/county.json', root))), rules = JSON.parse(readFileSync(new URL('data/county/rules.json', root)));
const G = buildCounty(county, rules), B = county.bounds, k = 0.3, PAD = 20, W = (B.maxX - B.minX) * k + PAD * 2, MH = (B.maxZ - B.minZ) * k + PAD * 2, H = MH + 150;
const X = x => +((x - B.minX) * k + PAD).toFixed(1), Z = z => +((z - B.minZ) * k + PAD).toFixed(1);
const pts = list => list.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const clubs = new Map(county.clubs.map(c => [c.id, c])), out = [];
const label = (x, y, s, { size = 11, w = 600, fill = '#f2ebdd', anchor = 'middle', halo = '#1c1915' } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" text-anchor="${anchor}" fill="${fill}" stroke="${halo}" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${esc(s)}</text>`;

out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Barlow, 'Helvetica Neue', Arial, sans-serif">`);
out.push(`<rect width="${W}" height="${H}" fill="#1c1915"/><clipPath id="c"><rect x="${PAD}" y="${PAD}" width="${W - PAD * 2}" height="${MH - PAD * 2}" rx="8"/></clipPath><g clip-path="url(#c)">`);
for (const d of county.districts) out.push(`<polygon points="${pts(d.polygon)}" fill="${d.ground}" opacity=".75"/>`);
for (const w of county.water) {
  if (w.polygon) out.push(`<polygon points="${pts(w.polygon)}" fill="${w.kind === 'marsh' ? '#76805a' : '#2c5870'}"/>`);
  else out.push(`<polyline points="${pts(w.line)}" fill="none" stroke="${w.kind === 'wash' ? '#e6cda4' : '#2c5870'}" stroke-width="${w.width * k * (w.kind === 'wash' ? 1 : 1.4)}" stroke-linecap="round" stroke-linejoin="round" opacity="${w.kind === 'wash' ? 0.8 : 1}"/>`);
}
// mesas
for (const m of county.landmarks.filter(l => l.kind === 'mesa')) out.push(`<circle cx="${X(m.x)}" cy="${Z(m.z)}" r="${m.r * k}" fill="#9a5436" stroke="#7a3e26" stroke-width="2"/>`);
// supply links
for (const [a, ls] of G.links) for (const b of ls) if (a < b) { const n1 = G.nodes.get(a), n2 = G.nodes.get(b); out.push(`<line x1="${X(n1.x)}" y1="${Z(n1.z)}" x2="${X(n2.x)}" y2="${Z(n2.z)}" stroke="#f2ebdd" stroke-width="1" stroke-dasharray="2 4" opacity=".45"/>`); }
const style = { highway: ['#f4e2b8', 7, ''], main: ['#ece6d6', 5, ''], street: ['#ddd6c6', 3.5, ''], back: ['#d2c8b4', 3.5, ''], dirt: ['#a88c64', 3, '7 4'], rail: ['#4a3a2e', 3, '2 3'] };
for (const cls of ['rail', 'dirt', 'back', 'street', 'main', 'highway']) for (const e of G.edges.filter(e => e.class === cls)) {
  const [c, w, dash] = style[cls], p = pts(e.pts.filter((_, i) => i % 3 === 0 || i === e.pts.length - 1));
  out.push(`<polyline points="${p}" fill="none" stroke="#1c1915" stroke-width="${w + 2.5}" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>`);
  out.push(`<polyline points="${p}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
}
// road names, once per name, on its longest piece
const named = new Map(); for (const e of G.edges) if (!named.has(e.name) || named.get(e.name).length < e.length) named.set(e.name, e);
for (const e of [...named.values()].filter(e => e.length >= 220)) {
  const m = e.pts[Math.floor(e.pts.length / 2)], n = e.pts[Math.min(e.pts.length - 1, Math.floor(e.pts.length / 2) + 3)];
  let a = (Math.atan2(n[1] - m[1], n[0] - m[0]) * 180) / Math.PI; if (a > 90) a -= 180; if (a < -90) a += 180;
  out.push(`<g transform="translate(${X(m[0])},${Z(m[1])}) rotate(${a.toFixed(1)})">${label(0, -6, e.name, { size: 9.5, w: 600, fill: '#efe6d2' })}</g>`);
}
for (const n of G.nodes.values()) if (n.edges.length >= 3) out.push(`<circle cx="${X(n.x)}" cy="${Z(n.z)}" r="3.2" fill="#f4efe2" stroke="#1c1915" stroke-width="1.2"/>`);
// objectives
const glyph = { ambush: ['!', '#a8322a'], roadblock: ['✕', '#a8322a'], sprint: ['⚑', '#2a6aa8'], delivery: ['▣', '#2a8a5a'], stranded: ['?', '#b8862a'], stash: ['$', '#6a5aa8'], bounty: ['☠', '#3a3430'] };
for (const o of county.objectives) {
  let x, z; if (o.road) { const e = G.roadById.get(o.road), p = G.pointAt(e, e.length * o.t); x = p.x; z = p.z; } else { const n = G.nodes.get(o.start || o.pickup || o.loop[0]); x = n.x + 34; z = n.z - 34; }
  const [g, c] = glyph[o.type]; out.push(`<circle cx="${X(x)}" cy="${Z(z)}" r="7" fill="${c}" stroke="#f2ebdd" stroke-width="1.2"/><text x="${X(x)}" y="${Z(z) + 3.6}" font-size="10" font-weight="700" text-anchor="middle" fill="#f2ebdd">${g}</text>`);
}
// turfs
for (const t of G.turfs) {
  const c = clubs.get(county.districts.find(d => d.id === t.district).club).color, x = X(t.x), y = Z(t.z), r = Math.max(9, t.radius * k);
  out.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" fill-opacity=".35" stroke="${c}" stroke-width="2.5"/>`);
  for (let i = 0; i < t.value; i++) out.push(`<circle cx="${x - (t.value - 1) * 3.5 + i * 7}" cy="${y}" r="2.4" fill="#f2ebdd"/>`);
  out.push(label(x, y - r - 5, t.name, { size: 11.5, w: 700 }));
}
for (const c of county.clubs.filter(c => c.home)) {
  const n = G.nodes.get(c.home), x = X(n.x), y = Z(n.z);
  out.push(`<rect x="${x - 7}" y="${y - 7}" width="14" height="14" fill="${c.color}" stroke="#1c1915" stroke-width="2"/>`);
  out.push(label(x, y + 21, c.player ? 'Bad Fox MC clubhouse · Three Forks' : n.name, { size: 11, w: 700, fill: c.player ? '#f7a37a' : '#f2ebdd' }));
}
for (const n of county.clubs.find(c => c.roaming).spawns.map(id => G.nodes.get(id))) out.push(`<polygon points="${X(n.x)},${Z(n.z) - 8} ${X(n.x) + 7},${Z(n.z) + 5} ${X(n.x) - 7},${Z(n.z) + 5}" fill="${clubs.get('saints').color}" stroke="#1c1915" stroke-width="1.5"/>`, label(X(n.x), Z(n.z) + 18, n.name, { size: 10 }));
for (const L of county.landmarks.filter(l => ['lighthouse', 'dam', 'weir', 'mill', 'watertower', 'lookout', 'screen', 'headframe', 'mesa', 'cranes'].includes(l.kind))) out.push(label(X(L.x), Z(L.z) + (L.kind === 'mesa' ? 4 : 14), L.name, { size: 9.5, w: 600, fill: '#d8cdb8' }));
const dl = { saltmarsh: [-1950, -1620], millrace: [650, -1730], drywash: [450, 1640] };
for (const d of county.districts) { const [x, z] = dl[d.id]; out.push(label(X(x), Z(z), d.name.toUpperCase(), { size: 26, w: 800, fill: '#f6efe0' }), label(X(x), Z(z) + 18, `${clubs.get(d.club).name} turf`, { size: 12, w: 600, fill: clubs.get(d.club).color })); }
out.push(label(X(1950), Z(-480), county.water.find(w => w.id === 'reservoir').name, { size: 11, fill: '#bcd4de' }), label(X(-2420), Z(-300), 'The Sound', { size: 13, fill: '#bcd4de' }), label(X(-700), Z(-690), 'Tallow River', { size: 11, fill: '#bcd4de' }), label(X(1240), Z(760), 'The Dry Wash', { size: 11, fill: '#6a4a2a', halo: '#e6cda4' }));
out.push('</g>');
// legend
const ly = MH + 8; let lx = PAD;
out.push(label(PAD, ly + 26, `${county.name} · ${(G.edges.reduce((a, e) => a + e.length, 0) / 1000).toFixed(0)} km of road · ${[...G.nodes.values()].filter(n => n.edges.length >= 3).length} junctions · 18 turfs`, { size: 20, w: 800, anchor: 'start' }));
for (const [cls, [c, w, dash]] of Object.entries(style)) { out.push(`<line x1="${lx}" y1="${ly + 52}" x2="${lx + 34}" y2="${ly + 52}" stroke="${cls === 'rail' ? '#9a8470' : c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`, label(lx + 40, ly + 56, rules.roadClasses[cls].label, { size: 12, anchor: 'start' })); lx += 60 + rules.roadClasses[cls].label.length * 6.4; }
lx = PAD; const items = [['circle', '#f4efe2', 'Junction'], ['turf', '#3b7bd6', 'Turf (dots = value)'], ['rect', '#f2672a', 'Clubhouse / stronghold'], ['tri', clubs.get('saints').color, 'Gravel Saints ride in'], ['link', '#f2ebdd', 'Supply link']];
for (const [kind, c, s] of items) {
  const y = ly + 84;
  if (kind === 'circle') out.push(`<circle cx="${lx + 8}" cy="${y}" r="4" fill="${c}"/>`);
  if (kind === 'turf') out.push(`<circle cx="${lx + 8}" cy="${y}" r="8" fill="${c}" fill-opacity=".35" stroke="${c}" stroke-width="2"/><circle cx="${lx + 8}" cy="${y}" r="2.4" fill="#f2ebdd"/>`);
  if (kind === 'rect') out.push(`<rect x="${lx + 1}" y="${y - 7}" width="14" height="14" fill="${c}"/>`);
  if (kind === 'tri') out.push(`<polygon points="${lx + 8},${y - 8} ${lx + 15},${y + 5} ${lx + 1},${y + 5}" fill="${c}"/>`);
  if (kind === 'link') out.push(`<line x1="${lx}" y1="${y}" x2="${lx + 18}" y2="${y}" stroke="${c}" stroke-dasharray="2 4"/>`);
  out.push(label(lx + 24, y + 4, s, { size: 12, anchor: 'start' })); lx += 40 + s.length * 6.4;
}
lx = PAD;
for (const [type, [g, c]] of Object.entries(glyph)) { const y = ly + 114; out.push(`<circle cx="${lx + 8}" cy="${y}" r="8" fill="${c}"/><text x="${lx + 8}" y="${y + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="#f2ebdd">${g}</text>`, label(lx + 22, y + 4, rules.objectiveTypes[type].label, { size: 12, anchor: 'start' })); lx += 40 + rules.objectiveTypes[type].label.length * 6.6; }
out.push(label(W - PAD, ly + 26, 'North is up · 1 km ≈ 300 px', { size: 12, anchor: 'end', fill: '#c9bfae' }), `<line x1="${W - PAD - 300}" y1="${ly + 40}" x2="${W - PAD}" y2="${ly + 40}" stroke="#f2ebdd" stroke-width="3"/>`, label(W - PAD - 150, ly + 56, '1 km', { size: 11 }));
out.push('</svg>');
mkdirSync(new URL('docs/game/', root), { recursive: true });
writeFileSync(new URL('docs/game/county-map.svg', root), out.join('\n') + '\n');
console.log('wrote docs/game/county-map.svg', W, 'x', H);
