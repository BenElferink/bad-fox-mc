// Uploads the baked sets to Vercel Blob under content-hashed names (anim/<set>_<g>.<hash>.glb, cached forever like the
// trait library) and writes data/anim/manifest.json: base URL, fps, set files per gender, clip metadata, weapons.
// Auth (as tools/traits): link tools/anim to the project and pull its env right before uploading; that writes
// VERCEL_OIDC_TOKEN (about 12 h) and BLOB_STORE_ID to the gitignored .env.local. Ben runs the pull; this script never
// prints them. A static BLOB_READ_WRITE_TOKEN also works. Only files the store lacks are uploaded.
// --local: see below. --dry: write the manifest without uploading (needs BLOB_BASE_URL or the trait manifest's base).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { put, list } from '@vercel/blob';
import { BUILD, DATA, FPS, TRAITS, readJSON, staleBake, writeJSON } from './config.mjs';

const DRY = process.argv.includes('--dry');
// --local: no upload, no Blob: write build/manifest.local.json pointing at build/sets on the dev server, for the preview
// viewer (mockups/anim/index.html?baked=local) to show the bake before anything is published
const LOCAL = process.argv.includes('--local');
const SETS = path.join(BUILD, 'sets');
if (!fs.existsSync(SETS)) throw new Error('no build/sets: run `bun run build` first');
const stale = staleBake();
if (stale) throw new Error(`${stale}: run \`bun src/bake.mjs\` first`);
const clips = readJSON(path.join(BUILD, 'clips.json'));
const weapons = readJSON(path.join(DATA, 'weapons.json'));
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);

const files = fs.readdirSync(SETS).filter((f) => /^[a-z_]+_[FM]\.glb$/.test(f)).sort().map((f) => {
  const [, set, g] = f.match(/^(.+)_([FM])\.glb$/);
  const file = path.join(SETS, f);
  return { set, g, file, pathname: `anim/${set}_${g}.${hash(fs.readFileSync(file))}.glb` };
});

if (LOCAL) {
  const sets = {};
  for (const f of files) (sets[f.set] ??= {})[f.g] = { url: `/tools/anim/build/sets/${f.set}_${f.g}.glb`, bytes: fs.statSync(f.file).size };
  writeJSON(path.join(BUILD, 'manifest.local.json'), { version: 1, base: '/tools/anim/build/sets/', fps: FPS, sets, clips, weapons });
  console.log(`build/manifest.local.json: ${files.length} set files, ${Object.keys(clips).length} clips`);
  process.exit(0);
}

let base = process.env.BLOB_BASE_URL || readJSON(TRAITS).base;
if (!DRY) {
  const { VERCEL_OIDC_TOKEN: oidcToken, BLOB_STORE_ID: storeId, BLOB_READ_WRITE_TOKEN: token } = process.env;
  if (!(oidcToken && storeId) && !token) throw new Error('No Blob credentials: Ben runs `vercel env pull .env.local --yes` in tools/anim (VERCEL_OIDC_TOKEN + BLOB_STORE_ID)');
  const auth = oidcToken && storeId ? { oidcToken, storeId } : { token };
  const have = new Set();
  let cursor;
  do {
    const r = await list({ cursor, prefix: 'anim/', limit: 1000, ...auth });
    r.blobs.forEach((b) => have.add(b.pathname));
    cursor = r.hasMore ? r.cursor : null;
  } while (cursor);
  let up = 0;
  for (const f of files.filter((f) => !have.has(f.pathname))) {
    const r = await put(f.pathname, fs.readFileSync(f.file), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'model/gltf-binary', cacheControlMaxAge: 31536000, ...auth });
    base = r.url.slice(0, r.url.length - f.pathname.length);
    up++;
  }
  console.log('uploaded', up, 'of', files.length, 'sets; already there', files.length - up);
}
base = base.replace(/\/?$/, '/');

const sets = {};
for (const f of files) (sets[f.set] ??= {})[f.g] = { url: base + f.pathname, bytes: fs.statSync(f.file).size };
writeJSON(path.join(DATA, 'manifest.json'), { version: 1, base, fps: FPS, sets, clips, weapons });
const kb = (g) => (files.filter((f) => f.g === g).reduce((s, f) => s + fs.statSync(f.file).size, 0) / 1024).toFixed(0);
console.log(`manifest: ${Object.keys(sets).length} sets, ${Object.keys(clips).length} clips, ${Object.keys(weapons).length} weapons; F ${kb('F')} KB, M ${kb('M')} KB`);
