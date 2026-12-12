// Build the mock market catalogue from the seed traits: rarity rank for every fox, a curated set of
// listed foxes with sample (mock) prices, sellers and sales, and the trait counts for the filter rail.
// Usage: node mockups/market/tools/catalogue.mjs   (SEED=/path/to/.seed to override)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.dirname(execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: here }).toString().trim());
const SEED = process.env.SEED || path.join(root, '.seed');
const TR = JSON.parse(fs.readFileSync(path.join(SEED, 'prototype/traits.json')));
const PARTS = JSON.parse(fs.readFileSync(path.join(SEED, 'prototype/parts_local.json')));
const CATS = ['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back'];
const N = TR.foxes.length;
const ci = c => TR.cats.indexOf(c);
const slug = (g, c, v) => `${g}_${c}_${v.replace(/^\(\w\)\s*/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;

// trait counts, with "None" for an empty slot
const count = {};
for (const c of CATS) { count[c] = {}; for (const r of TR.foxes) { const v = r[ci(c)] >= 0 ? TR.values[c][r[ci(c)]] : 'None'; count[c][v] = (count[c][v] || 0) + 1; } }
const fox = n => { const r = TR.foxes[n - 1]; const o = { id: n, g: TR.values.Gender[r[ci('Gender')]][0] }; for (const c of CATS) o[c] = r[ci(c)] >= 0 ? TR.values[c][r[ci(c)]] : 'None'; return o; };
// rarity score: sum of 1 / trait frequency (the usual rarity-tool score); rank 1 = rarest
const score = n => { const f = fox(n); return CATS.reduce((s, c) => s + N / count[c][f[c]], 0); };
const all = Array.from({ length: N }, (_, i) => ({ id: i + 1, s: score(i + 1) })).sort((a, b) => b.s - a.s);
const rank = {}; all.forEach((r, i) => (rank[r.id] = i + 1));
const buildable = n => { const f = fox(n); return CATS.every(c => f[c] === 'None' || PARTS[slug(f.g, c, f[c])] || slug(f.g, c, f[c]) === 'F_Back_Hockey_Stick'); };

// curated: a few grails, a mid tier and floor foxes, distinct skins, both genders
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const picked = []; const skins = new Set();
const take = (lo, hi, k, g) => {
  const pool = all.filter(r => rank[r.id] >= lo && rank[r.id] <= hi && buildable(r.id));
  let guard = 0;
  while (k > 0 && guard++ < 5000) {
    const r = pool[Math.floor(rnd() * pool.length)]; const f = fox(r.id);
    if (skins.has(f.Skin) || picked.includes(r.id) || (g && f.g !== g[k % 2])) continue;
    skins.add(f.Skin); picked.push(r.id); k--;
  }
};
// hand-picked grails first (seen in the prep ranking), then sampled tiers
for (const id of [449, 4921, 4460, 2346]) { if (buildable(id)) { picked.push(id); skins.add(fox(id).Skin); } }
take(5, 150, 3, ['F', 'M']);
take(150, 1500, 5, ['F', 'M']);
take(1500, 6000, 6, ['F', 'M']);
const mine = []; take(800, 5000, 3, ['F', 'M']); mine.push(...picked.splice(-3));

// mock market numbers (all sample data)
const FLOOR = 420;
const handles = ['$redline', '$vixen', '$kitsune.k', '$throttle', '$dockside', '$lowrider', '$ember', '$gearhead', '$nightowl', '$rustbucket', '$halo', '$scrapyard', '$foxtrot', '$mudflap', '$sparkplug', '$chrome.cat', '$burnout', '$tailpipe'];
const priceOf = id => { const r = rank[id]; const p = FLOOR * (1 + 14 * Math.exp(-r / 120) + 1.6 * Math.exp(-r / 1400)) * (0.92 + rnd() * 0.2); return Math.round(p / 5) * 5; };
const listings = picked.map((id, i) => ({
  ...fox(id), rank: rank[id], price: priceOf(id), seller: handles[i % handles.length],
  listed: 1 + Math.floor(rnd() * 72), offers: Math.floor(rnd() * 5), last: priceOf(id) * (0.7 + rnd() * 0.25) | 0,
  history: Array.from({ length: 8 }, (_, k) => Math.round(priceOf(id) * (0.55 + k * 0.05 + rnd() * 0.12))),
}));
const yours = mine.map(id => ({ ...fox(id), rank: rank[id], est: priceOf(id) }));

const out = {
  note: 'MOCK: every price, seller, sale and offer here is sample data. Traits and ranks come from the on-chain trait snapshot.',
  total: N, floor: FLOOR, listedCount: 412, owners: 1873, vol24: 18640, vol7: 131250,
  counts: count, listings, yours,
  activity: listings.slice(0, 10).map((l, i) => ({ id: l.id, kind: ['sale', 'list', 'offer', 'sale', 'offer'][i % 5], price: Math.round(l.price * (0.8 + rnd() * 0.3)), who: handles[(i * 5 + 3) % handles.length], ago: `${2 + i * 7}m` })),
};
fs.writeFileSync(path.join(here, '../catalogue.json'), JSON.stringify(out));
const need = new Set();
for (const f of [...listings, ...yours]) for (const c of CATS) if (f[c] !== 'None') { const s = slug(f.g, c, f[c]); need.add(PARTS[s] ? s : 'M_Back_Hockey_Stick'); }
fs.writeFileSync(path.join(here, '../parts_needed.json'), JSON.stringify([...need].sort()));
console.log('listed', listings.map(l => `#${l.id} r${l.rank} ₳${l.price} ${l.Skin}`).join('\n'));
console.log('yours', yours.map(l => `#${l.id} r${l.rank} ${l.Skin}`).join(', '));
console.log('parts', need.size, [...need].reduce((s, k) => s + fs.statSync(path.join(SEED, 'prototype', PARTS[k])).size, 0) / 1e6, 'MB');
