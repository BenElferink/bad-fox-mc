// Step 8: upload content-hashed parts (full + lod) and the guest bikes to Vercel Blob, write data/traits/manifest.json.
// Auth: Vercel OIDC. Link tools/traits to the project (vercel link) and run `vercel env pull .env.local --yes`
// right before uploading: it writes VERCEL_OIDC_TOKEN (valid about 12 h) and BLOB_STORE_ID to the gitignored .env.local.
// A static BLOB_READ_WRITE_TOKEN also works. Uploads only files the store lacks.
// --dry: write the manifest from local files without uploading (URLs need BLOB_BASE_URL).
// Parts come from build/out (npm run build), guest bikes from build/bikes (npm run bikes); whichever was not built
// stays as in the current manifest.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { put, list } from '@vercel/blob';
import { BUILD, DATA, TOOL, readJSON, writeJSON } from './config.mjs';

const DRY = process.argv.includes('--dry');
const OUT = path.join(BUILD, 'out');
const MANIFEST = path.join(DATA, 'manifest.json');
const old = fs.existsSync(MANIFEST) ? readJSON(MANIFEST) : null;
const hash = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);

const files = []; // { slug | bike, kind, pathname, file }
const PARTS = fs.existsSync(path.join(OUT, 'sizes.json')), BIKES = path.join(BUILD, 'bikes'), RIGS = path.join(BIKES, 'rig.json');
const sizes = PARTS ? readJSON(path.join(OUT, 'sizes.json')) : {};
if (!PARTS) console.log('no build/out: keeping the current parts');
for (const slug of Object.keys(sizes).sort())
  for (const kind of ['full', 'lod']) {
    const file = path.join(OUT, kind, `${slug}.glb`); const h = hash(fs.readFileSync(file));
    files.push({ slug, kind, file, pathname: `traits/${kind === 'lod' ? 'lod/' : ''}${slug}.${h}.glb` });
  }
const rigs = fs.existsSync(RIGS) ? readJSON(RIGS) : null;
if (!rigs) console.log('no build/bikes: keeping the current bikes');
for (const id of Object.keys(rigs ?? {}))
  for (const kind of ['full', 'lod']) {
    const file = path.join(BIKES, kind, `${id}.glb`);
    files.push({ bike: id, kind, file, pathname: `bikes/${kind === 'lod' ? 'lod/' : ''}${id}.${hash(fs.readFileSync(file))}.glb` });
  }

let base = process.env.BLOB_BASE_URL || old?.base;
const have = new Set();
if (!DRY) {
  const { VERCEL_OIDC_TOKEN: oidcToken, BLOB_STORE_ID: storeId, BLOB_READ_WRITE_TOKEN: token } = process.env;
  if (!(oidcToken && storeId) && !token) throw new Error('No Blob credentials: run `vercel env pull .env.local --yes` in tools/traits (VERCEL_OIDC_TOKEN + BLOB_STORE_ID)');
  const auth = oidcToken && storeId ? { oidcToken, storeId } : { token };
  let cursor;
  do { const r = await list({ cursor, limit: 1000, ...auth }); r.blobs.forEach(b => { have.add(b.pathname); base ??= b.url.slice(0, b.url.length - b.pathname.length); }); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  const todo = files.filter(f => !have.has(f.pathname)); let i = 0, up = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < todo.length) {
      const f = todo[i++];
      const r = await put(f.pathname, fs.readFileSync(f.file), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'model/gltf-binary', cacheControlMaxAge: 31536000, ...auth });
      base ??= r.url.slice(0, r.url.length - f.pathname.length); up++;
    }
  }));
  console.log('uploaded', up, 'of', files.length, 'files; already there', files.length - up);
}
if (!base) throw new Error('no store base URL: set BLOB_BASE_URL or publish once with a token');
base = base.replace(/\/?$/, '/');

// average skin colour per skin value, for instanced crowds and placeholders
const skinColor = PARTS ? {} : old.skinColor;
if (PARTS) for (const [s, e] of Object.entries(readJSON(path.join(BUILD, 'spec_tex.json')))) if (e.c === 'Skin') {
  const p = e.parts.find(p => !p.eye && p.out?.base); if (!p) continue;
  const st = await sharp(p.out.base).resize(64, 64).stats();
  skinColor[s] = '#' + st.channels.slice(0, 3).map(c => Math.round(c.mean).toString(16).padStart(2, '0')).join('');
}
const parts = PARTS ? {} : old.parts;
for (const f of files.filter(f => f.slug)) {
  const p = (parts[f.slug] ??= { full: null, lod: null, bytes: 0, lodBytes: 0 });
  p[f.kind] = base + f.pathname; p[f.kind === 'lod' ? 'lodBytes' : 'bytes'] = fs.statSync(f.file).size;
}
// guest bikes: free to ride, never for sale. rig: the measured build (src/bikes.mjs) plus the anchors, ride: the profile (src/bikes.json)
const conf = readJSON(path.join(TOOL, 'src/bikes.json')).bikes;
const bikes = rigs ? {} : (old?.bikes ?? {});
for (const [id, r] of Object.entries(rigs ?? {})) {
  const url = kind => base + files.find(f => f.bike === id && f.kind === kind).pathname;
  const rig = Object.fromEntries(Object.entries(r).filter(([k]) => !['tris', 'bytes', 'lodBytes', 'srcScale'].includes(k)));
  bikes[id] = { name: conf[id].name, guest: true, full: url('full'), lod: url('lod'), bytes: r.bytes, lodBytes: r.lodBytes, rig: { ...rig, anchors: conf[id].anchors }, ride: conf[id].ride };
}
const notes = {
  F_Back_Hockey_Stick: 'Female.fbx has no hockey stick: the male mesh is moved onto the female rig at build time.',
  F_Clothes_Iron_Suit: 'Female.fbx has no Iron Suit mesh: the minted mesh (fox #0189) is refitted to the raw rest pose at build time, raw textures.',
  F_Clothes_Camper: 'Base colour from the minted part (the raw folder has no base colour map).',
  F_Headwear_Aqua_Crown: 'Base colour from the minted part (the raw folder has no base colour map).',
  M_Skin_Cyborg: 'The raw Cyborg skin has only a left eye.',
};
writeJSON(MANIFEST, { version: 2, base, parts, bikes, skinColor, notes }, true);
const tot = Object.values(parts).reduce((a, p) => a + p.bytes, 0), lot = Object.values(parts).reduce((a, p) => a + p.lodBytes, 0);
console.log('manifest', Object.keys(parts).length, 'parts', Object.keys(bikes).length, 'bikes', `full ${(tot / 1e6).toFixed(1)} MB`, `lod ${(lot / 1e6).toFixed(1)} MB`);
