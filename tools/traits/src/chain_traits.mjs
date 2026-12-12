// Compact the on-chain metadata of all 6,000 foxes into data/traits/traits.json.
// Input: a JSON map { "BadFox0001": { "a": { Gender, Skin, ... } }, ... } (a snapshot of the on-chain CIP-25 attributes).
// usage: node src/chain_traits.mjs <fox_meta.json>
// Output shape: { cats, values: { cat: [value...] }, foxes: [[valueIndex per cat, -1 = none], ...] }, foxes[n - 1] is fox #n.
import path from 'node:path';
import { DATA, readJSON, writeJSON } from './config.mjs';

const CATS = ['Gender', 'Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back', 'Background'];
const meta = readJSON(process.argv[2]);
const ids = Object.keys(meta).map(k => +k.replace('BadFox', '')).sort((a, b) => a - b);
if (ids.length !== 6000 || ids[0] !== 1 || ids.at(-1) !== 6000) throw new Error(`expected foxes 1..6000, got ${ids.length}`);
const values = Object.fromEntries(CATS.map(c => [c, [...new Set(Object.values(meta).map(m => m.a[c]).filter(Boolean))].sort()]));
const foxes = ids.map(n => { const a = meta[`BadFox${String(n).padStart(4, '0')}`].a; return CATS.map(c => (a[c] ? values[c].indexOf(a[c]) : -1)); });
writeJSON(path.join(DATA, 'traits.json'), { cats: CATS, values, foxes });
console.log('foxes', foxes.length, Object.fromEntries(CATS.map(c => [c, values[c].length])));
