// Encode the picked masters to AAC (.m4a), measure the encoder delay, hash, optionally upload to Vercel Blob,
// and write data/audio/manifest.json.
//   BFMC_MUSIC_DIR=<masters folder> node src/build.mjs            encode + manifest (URLs need BLOB_BASE_URL or the old manifest)
//   ... node --env-file-if-exists=.env.local src/build.mjs --upload   also upload the files the store lacks
// Auth: as tools/traits (vercel link, then `vercel env pull .env.local --yes` in this folder; or BLOB_READ_WRITE_TOKEN).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { put, list } from '@vercel/blob';
import { TRACKS, BITRATE } from './tracks.mjs';
import { decode } from './pcm.mjs';
import { measureDelay } from './delay.mjs';

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(TOOL, '../..');
const OUT = path.join(TOOL, 'build');
const MANIFEST = path.join(REPO, 'data/audio/manifest.json');
const PAD = 4096; // frames of context either side of a loop
const UPLOAD = process.argv.includes('--upload');
const SRC = process.env.BFMC_MUSIC_DIR || '/Users/ben/Documents/BFMC/Music Remixes';
if (!fs.existsSync(SRC)) throw new Error('Set BFMC_MUSIC_DIR to the masters folder (Music Remixes/)');
fs.mkdirSync(OUT, { recursive: true });
const old = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : null;
const hash = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);

const tracks = {};
const files = [];
for (const t of TRACKS) {
  const wav = path.join(SRC, t.src);
  const tmp = path.join(OUT, `${t.id}.m4a`);
  // AAC is least accurate at the two ends of a file, which is exactly where a loop wraps. So a loop is encoded with
  // PAD frames of its own tail in front and of its own head behind; the loop points sit inside the file, where the
  // codec has the true neighbours on both sides, and the padding is never played (Web Audio loops loopEnd -> loopStart).
  const ref = decode(wav);
  const loopFrames = ref[0].length;
  const pad = t.kind === 'loop' ? PAD : 0;
  const frames = loopFrames + 2 * pad;
  const inter = new Float32Array(frames * 2);
  for (let c = 0; c < 2; c++) for (let i = 0; i < frames; i++) inter[2 * i + c] = ref[c][((i - pad) % loopFrames + loopFrames) % loopFrames];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', BITRATE, '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', tmp], { input: Buffer.from(inter.buffer) });
  if (r.status !== 0) throw new Error(`ffmpeg ${t.id}: ${r.stderr}`);
  const delay = measureDelay([Float32Array.from({ length: frames }, (_, i) => inter[2 * i])], decode(tmp, { rawAac: true }));
  const buf = fs.readFileSync(tmp);
  const name = `audio/${t.id}.${hash(buf)}.m4a`;
  fs.renameSync(tmp, path.join(OUT, path.basename(name)));
  files.push({ pathname: name, file: path.join(OUT, path.basename(name)) });
  const e = { slot: t.slot, kind: t.kind, title: t.title, sampleRate: 44100, frames, seconds: +(loopFrames / 44100).toFixed(4), priming: delay, bytes: buf.length, file: name };
  if (t.layer) e.layer = t.layer;
  if (t.kind === 'loop') Object.assign(e, { bpm: t.bpm, bars: t.bars, loopStart: pad, loopEnd: pad + loopFrames });
  tracks[t.id] = e;
  console.log(t.id.padEnd(16), `${(buf.length / 1e3).toFixed(0)} kB`, `${e.seconds}s`, `priming ${delay}`);
}

// the store is the one the trait library lives in (public URL, in data/traits/manifest.json)
const traitsManifest = path.join(REPO, 'data/traits/manifest.json');
let base = process.env.BLOB_BASE_URL || old?.base || (fs.existsSync(traitsManifest) ? JSON.parse(fs.readFileSync(traitsManifest, 'utf8')).base : undefined);
if (UPLOAD) {
  const { VERCEL_OIDC_TOKEN: oidcToken, BLOB_STORE_ID: storeId, BLOB_READ_WRITE_TOKEN: token } = process.env;
  if (!(oidcToken && storeId) && !token) throw new Error('No Blob credentials: run `vercel env pull .env.local --yes` in tools/audio (VERCEL_OIDC_TOKEN + BLOB_STORE_ID)');
  const auth = oidcToken && storeId ? { oidcToken, storeId } : { token };
  const have = new Set(); let cursor;
  do { const r = await list({ cursor, limit: 1000, prefix: 'audio/', ...auth }); r.blobs.forEach(b => { have.add(b.pathname); base ??= b.url.slice(0, b.url.length - b.pathname.length); }); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  let up = 0;
  for (const f of files.filter(f => !have.has(f.pathname))) {
    const r = await put(f.pathname, fs.readFileSync(f.file), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'audio/mp4', cacheControlMaxAge: 31536000, ...auth });
    base ??= r.url.slice(0, r.url.length - f.pathname.length); up++;
  }
  console.log('uploaded', up, 'of', files.length, 'files');
}
if (!base) throw new Error('no store base URL: set BLOB_BASE_URL or upload once');
base = base.replace(/\/?$/, '/');
for (const e of Object.values(tracks)) { e.url = base + e.file; delete e.file; }
fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
fs.writeFileSync(MANIFEST, JSON.stringify({ version: 1, base, codec: `aac-lc ${BITRATE} m4a`, tracks }, null, 1) + '\n');
console.log('manifest', Object.keys(tracks).length, 'tracks', `${(Object.values(tracks).reduce((a, t) => a + t.bytes, 0) / 1e6).toFixed(2)} MB`);
