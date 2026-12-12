// Step 4: turn raw texture maps into glTF-ready PNGs: base (x AO, opacity in alpha), packed metal/rough, normal, emissive.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { BUILD, rawDir, readJSON, writeJSON } from './config.mjs';

const T = path.join(rawDir(), 'Textures');
const spec = readJSON(path.join(BUILD, 'spec.json'));
const OUT = path.join(BUILD, 'tex'); fs.mkdirSync(OUT, { recursive: true });
const safe = s => s.replace(/[^A-Za-z0-9]+/g, '_');
const gray = (p, n) => sharp(p).resize(n, n, { fit: 'fill' }).greyscale().raw().toBuffer();
async function job(slug, part) {
  const n = part.eye ? 256 : 1024; const dir = path.join(T, part.tex); const m = part.maps; const base = path.join(OUT, `${slug}__${safe(part.mesh)}`);
  const out = {};
  let rgb = null;
  if (m.base) rgb = await sharp(path.join(dir, m.base)).resize(n, n, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
  else if (part.minted_base) { rgb = await sharp(part.minted_base).resize(n, n, { fit: 'fill' }).ensureAlpha().raw().toBuffer(); out.mintedBase = true; }
  if (rgb) {
    if (m.ao) { const ao = await gray(path.join(dir, m.ao), n); for (let i = 0; i < n * n; i++) for (let c = 0; c < 3; c++) rgb[i * 4 + c] = Math.round(rgb[i * 4 + c] * (0.35 + 0.65 * ao[i] / 255)); }
    if (m.opacity) { const a = await gray(path.join(dir, m.opacity), n); for (let i = 0; i < n * n; i++) rgb[i * 4 + 3] = a[i]; }
    let alpha = false; for (let i = 3; i < rgb.length; i += 4) if (rgb[i] < 250) { alpha = true; break; }
    await sharp(rgb, { raw: { width: n, height: n, channels: 4 } }).png().toFile(`${base}_base.png`); out.base = `${base}_base.png`; out.alpha = alpha;
  }
  if (m.metal || m.rough || m.gloss) {
    const met = m.metal ? await gray(path.join(dir, m.metal), n) : null;
    const rough = m.rough ? await gray(path.join(dir, m.rough), n) : m.gloss ? await gray(path.join(dir, m.gloss), n) : null;
    const mr = Buffer.alloc(n * n * 3);
    for (let i = 0; i < n * n; i++) { mr[i * 3] = 255; mr[i * 3 + 1] = rough ? (m.rough ? rough[i] : 255 - rough[i]) : 150; mr[i * 3 + 2] = met ? met[i] : 0; }
    await sharp(mr, { raw: { width: n, height: n, channels: 3 } }).png().toFile(`${base}_mr.png`); out.mr = `${base}_mr.png`;
  }
  if (m.normal) { await sharp(path.join(dir, m.normal)).resize(n, n, { fit: 'fill' }).removeAlpha().png().toFile(`${base}_normal.png`); out.normal = `${base}_normal.png`; }
  if (m.emissive) { await sharp(path.join(dir, m.emissive)).resize(n, n, { fit: 'fill' }).removeAlpha().png().toFile(`${base}_emissive.png`); out.emissive = `${base}_emissive.png`; }
  part.out = out;
}
const jobs = Object.entries(spec).flatMap(([s, e]) => e.parts.map(p => [s, p]));
let i = 0; const errs = [];
sharp.concurrency(2);
await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
  while (i < jobs.length) { const [s, p] = jobs[i++]; try { await job(s, p); } catch (e) { errs.push(`${s} ${p.mesh}: ${e.message}`); } }
}));
writeJSON(path.join(BUILD, 'spec_tex.json'), spec, true);
console.log('textures for', jobs.length, 'meshes, errors', errs.length, errs.slice(0, 10));
if (errs.length) process.exit(1);
