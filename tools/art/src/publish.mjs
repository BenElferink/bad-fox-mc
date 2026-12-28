// Step 3: upload $ASSETS/out to Vercel Blob as content-hashed files under art/ and write src/engine/assets.json.
// Auth as tools/traits: copy the repo's .vercel/project.json here (or `vercel link`), then right before uploading
// `vercel env pull .env.local --yes` (VERCEL_OIDC_TOKEN, about 12 h, + BLOB_STORE_ID; gitignored).
// Uploads only files the store lacks; they are immutable and cached for a year.
// What $ASSETS/out doesn't hold keeps its line in the current manifest, so adding a few models needs only those built.
// `--plan` uploads nothing and needs no credentials: it writes the manifest with the URLs the files will have (the
// store's public base, taken from the current manifest) and lists the ones the store doesn't serve yet.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { put, list } from '@vercel/blob';
import { ALL_MODELS, ALL_TEXTURES, HDRI, OUT, OWN } from './list.mjs';

const MANIFEST = path.resolve(import.meta.dirname, '../../../src/engine/assets.json');
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
const LICENCE = 'CC0 1.0, Poly Haven (https://polyhaven.com/license); see docs/art-direction.md. models/vehicle_*: our own work';
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', hdr: 'application/octet-stream', glb: 'model/gltf-binary' };

const prev = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const files = [], order = [];
const add = (key, rel) => {
  const file = path.join(OUT, rel);
  order.push(key);
  if (!fs.existsSync(file)) return;
  const ext = rel.split('.').pop();
  const buf = fs.readFileSync(file);
  files.push({ key, file, buf, pathname: `art/${rel.replace(/\.[^.]+$/, '')}.${hash(buf)}.${ext}`, type: TYPES[ext] });
};
for (const id of Object.keys(HDRI)) { add(`sky/${id}/light`, `sky/${id}_1k.hdr`); add(`sky/${id}/back`, `sky/${id}_4k.jpg`); }
for (const id of Object.keys(ALL_TEXTURES)) for (const m of ['diff', 'nor', 'arm']) add(`tex/${id}/${m}`, `tex/${id}_${m}.webp`);
for (const id of [...Object.keys(ALL_MODELS), ...Object.keys(OWN)]) add(`models/${id}`, `models/${id}.glb`);
if (!files.length) throw new Error(`nothing built in ${OUT}`);
/** the manifest: what was built now, and what it already listed, in the list's order */
const manifest = (made) => {
  const out = { version: 1, licence: LICENCE, files: {} };
  for (const key of order) { const f = made[key] ?? prev.files[key]; if (f) out.files[key] = f; }
  return JSON.stringify(out, null, 1) + '\n';
};

if (process.argv.includes('--plan')) {
  const base = new URL(Object.values(prev.files)[0].url).origin;
  const made = {}, missing = [];
  for (const f of files) {
    const u = `${base}/${f.pathname}`;
    made[f.key] = { url: u, bytes: f.buf.length };
    const r = await fetch(u, { method: 'HEAD' });
    if (!r.ok) missing.push(f.pathname);
  }
  fs.writeFileSync(MANIFEST, manifest(made));
  console.log(`planned ${files.length} files; ${missing.length} not on Blob yet:\n${missing.join('\n')}`);
  process.exit(0);
}

const { VERCEL_OIDC_TOKEN: oidcToken, BLOB_STORE_ID: storeId, BLOB_READ_WRITE_TOKEN: token } = process.env;
if (!(oidcToken && storeId) && !token) throw new Error('No Blob credentials: run `vercel env pull .env.local --yes` in tools/art');
const auth = oidcToken && storeId ? { oidcToken, storeId } : { token };
const have = new Map();
let cursor;
do {
  const r = await list({ cursor, limit: 1000, prefix: 'art/', ...auth });
  r.blobs.forEach((b) => have.set(b.pathname, b.url));
  cursor = r.hasMore ? r.cursor : null;
} while (cursor);
const todo = files.filter((f) => !have.has(f.pathname));
let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < todo.length) {
    const f = todo[i++];
    const r = await put(f.pathname, f.buf, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: f.type, cacheControlMaxAge: 31536000, ...auth });
    have.set(f.pathname, r.url);
  }
}));
const made = {};
for (const f of files) made[f.key] = { url: have.get(f.pathname), bytes: f.buf.length };
fs.writeFileSync(MANIFEST, manifest(made));
console.log(`uploaded ${todo.length} of ${files.length}; ${(files.reduce((a, f) => a + f.buf.length, 0) / 1e6).toFixed(1)} MB in all; wrote ${MANIFEST}`);
