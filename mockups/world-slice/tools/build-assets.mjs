// Turn the raw downloads into the small web assets the page loads, in $ASSETS/dist.
//   skies:     4k HDR -> top-of-sphere JPG (Reinhard-encoded so the page can undo it) + sky.json (sun direction, horizon colour)
//              1k HDR packed as RGBE bytes in a PNG for image-based lighting (artifacts can't serve .hdr)
//   materials: 1K colour / normal / roughness JPGs; leaf sets -> RGBA WebP
//   models:    glTF -> GLB with 512px WebP textures, heavy meshes simplified
//   fox parts, guest bikes and traits.json are copied from the read-only seed (.seed/prototype)
import { mkdir, readdir, copyFile, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { ASSETS, LIST } from './fetch-assets.mjs';

const RAW = join(ASSETS, 'raw'), OUT = join(ASSETS, 'dist');
const SEED = process.env.SEED || new URL('../../../../../../.seed/prototype/', import.meta.url).pathname.replace(/\/\.claude\/worktrees\/[^/]+/, '');
const exists = async p => { try { await stat(p); return true; } catch { return false; } };
const only = process.argv[2];

// Radiance .hdr (new-style RLE) -> raw RGBE bytes, top row first
function readHDR(buf) {
  let p = 0; const line = () => { let e = buf.indexOf(10, p); const l = buf.toString('latin1', p, e); p = e + 1; return l; };
  while (line() !== '') {}
  const [, h, , w] = line().split(' ').map(Number), rgbe = new Uint8Array(w * h * 4), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (buf[p] !== 2 || buf[p + 1] !== 2) throw new Error('unsupported HDR encoding'); p += 4;
    for (let c = 0; c < 4; c++) for (let x = 0; x < w;) { let n = buf[p++]; if (n > 128) { n -= 128; const v = buf[p++]; while (n--) row[(x++) * 4 + c] = v; } else while (n--) row[(x++) * 4 + c] = buf[p++]; }
    rgbe.set(row, y * w * 4);
  }
  return { w, h, rgbe };
}

async function skies() {
  await mkdir(join(OUT, 'sky'), { recursive: true });
  const loader = new RGBELoader().setDataType(THREE.FloatType);
  const meta = {};
  for (const id of Object.keys(LIST.hdri)) {
    const hdr = loader.parse((await readFile(join(RAW, 'hdri', `${id}_4k.hdr`))).buffer);
    const { width: w, height: h, data } = hdr;
    const CROP = 0.54; const ch = Math.round(h * CROP);
    // exposure: put the mean of the upper hemisphere at about 0.6 before encoding
    let sum = 0, n = 0;
    for (let y = 0; y < h / 2; y += 4) for (let x = 0; x < w; x += 4) { const i = (y * w + x) * 4; sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
    const k = 0.6 / (sum / n);
    const px = Buffer.alloc(w * ch * 3);
    const enc = v => { const r = v * k / (1 + v * k); return r <= 0.0031308 ? r * 12.92 : 1.055 * Math.pow(r, 1 / 2.4) - 0.055; };
    for (let y = 0; y < ch; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) px[o + c] = Math.max(0, Math.min(255, Math.round(enc(data[i + c]) * 255)));
    }
    await sharp(px, { raw: { width: w, height: ch, channels: 3 } }).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(join(OUT, 'sky', `${id}.jpg`));
    // sun: brightest texel; horizon: mean colour of the row at the horizon
    let best = -1, bx = 0, by = 0;
    for (let y = 0; y < h / 2; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = data[i] + data[i + 1] + data[i + 2]; if (l > best) { best = l; bx = x; by = y; } }
    const u = (bx + 0.5) / w, vt = (by + 0.5) / h, el = (0.5 - vt) * Math.PI, ph = (u - 0.5) * 2 * Math.PI;
    const hz = [0, 0, 0], yh = Math.floor(h * 0.5) - 2; for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) hz[c] += data[(yh * w + x) * 4 + c] / w;
    const si = (by * w + bx) * 4;
    meta[id] = { k, crop: CROP, sun: [Math.cos(el) * Math.cos(ph), Math.sin(el), Math.cos(el) * Math.sin(ph)], sunEl: el * 180 / Math.PI, sunRGB: [data[si], data[si + 1], data[si + 2]], horizon: hz };
    // lighting: the 1k HDR as RGBE bytes in a PNG (artifacts cannot serve .hdr): RGB mantissas on top, exponents (in R) below
    const L = readHDR(await readFile(join(RAW, 'hdri', `${id}_1k.hdr`)));
    const N = L.w * L.h, lp = Buffer.alloc(N * 2 * 3);
    for (let i = 0; i < N; i++) { lp[i * 3] = L.rgbe[i * 4]; lp[i * 3 + 1] = L.rgbe[i * 4 + 1]; lp[i * 3 + 2] = L.rgbe[i * 4 + 2]; lp[(N + i) * 3] = L.rgbe[i * 4 + 3]; }
    await sharp(lp, { raw: { width: L.w, height: L.h * 2, channels: 3 } }).png({ compressionLevel: 9 }).toFile(join(OUT, 'sky', `${id}_1k.png`));
    console.log('sky', id, w + 'x' + ch, 'sun el', meta[id].sunEl.toFixed(1));
  }
  await writeFile(join(OUT, 'sky', 'sky.json'), JSON.stringify(meta, null, 1));
}

async function materials() {
  await mkdir(join(OUT, 'tex'), { recursive: true });
  for (const id of Object.keys(LIST.materials)) {
    const dir = join(RAW, 'materials', id), files = await readdir(dir);
    const f = s => join(dir, files.find(x => x.includes('_' + s + '.')));
    await sharp(f('Color')).resize(1024, 1024).jpeg({ quality: 82, mozjpeg: true }).toFile(join(OUT, 'tex', `${id}_c.jpg`));
    await sharp(f('NormalGL')).resize(1024, 1024).jpeg({ quality: 85, mozjpeg: true }).toFile(join(OUT, 'tex', `${id}_n.jpg`));
    await sharp(f('Roughness')).resize(512, 512).grayscale().jpeg({ quality: 80, mozjpeg: true }).toFile(join(OUT, 'tex', `${id}_r.jpg`));
  }
  for (const id of Object.keys(LIST.leaves)) {
    const dir = join(RAW, 'materials', id), files = await readdir(dir);
    const f = s => join(dir, files.find(x => x.includes('_' + s + '.')));
    const a = await sharp(f('Opacity')).grayscale().raw().toBuffer({ resolveWithObject: true });
    const c = await sharp(f('Color')).removeAlpha().resize(a.info.width, a.info.height).raw().toBuffer();
    const px = Buffer.alloc(a.info.width * a.info.height * 4);
    for (let i = 0; i < a.info.width * a.info.height; i++) { px[i * 4] = c[i * 3]; px[i * 4 + 1] = c[i * 3 + 1]; px[i * 4 + 2] = c[i * 3 + 2]; px[i * 4 + 3] = a.data[i]; }
    await sharp(px, { raw: { width: a.info.width, height: a.info.height, channels: 4 } }).resize(1024, 1024).webp({ quality: 85, alphaQuality: 90 }).toFile(join(OUT, 'tex', `${id}.webp`));
  }
  console.log('materials', Object.keys(LIST.materials).length, 'leaves', Object.keys(LIST.leaves).length);
}

async function models() {
  await mkdir(join(OUT, 'models'), { recursive: true });
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const id of Object.keys(LIST.models)) {
    const doc = await io.read(join(RAW, 'models', id, `${id}.gltf`));
    let tris = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
    const ops = [dedup(), weld()];
    const target = /rock/.test(id) ? 1600 : /car|tool_chest|cart/.test(id) ? 5000 : 2500;
    if (tris > target) ops.push(weld({ tolerance: 0.0005 }), simplify({ simplifier: MeshoptSimplifier, ratio: target / tris, error: 0.05 }));
    ops.push(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }));
    await doc.transform(...ops);
    await io.write(join(OUT, 'models', `${id}.glb`), doc);
    console.log('model', id, Math.round(tris), 'tris', ((await stat(join(OUT, 'models', `${id}.glb`))).size / 1024).toFixed(0) + ' KB');
  }
}

async function seed() {
  for (const d of ['parts', 'bikes', 'data', 'brand']) await mkdir(join(OUT, d), { recursive: true });
  for (const f of await readdir(join(SEED, 'parts'))) if (!(await exists(join(OUT, 'parts', f)))) await copyFile(join(SEED, 'parts', f), join(OUT, 'parts', f));
  for (const id of ['0003', '0004', '0005', '0007']) await copyFile(join(SEED, 'assets', `moto${id}.glb`), join(OUT, 'bikes', `moto${id}.glb`));
  await copyFile(join(SEED, 'traits.json'), join(OUT, 'data', 'traits.json'));
  // the composer resolves parts by slug: point every slug at its served path
  const local = JSON.parse(await readFile(join(SEED, 'parts_local.json'), 'utf8'));
  await writeFile(join(OUT, 'data', 'parts.json'), JSON.stringify(local));
  // brand badge for the clubhouse sign (Ben's own brand kit)
  await mkdir(join(OUT, 'brand'), { recursive: true });
  await sharp(join(SEED, '..', 'brand', 'bfmc-badge-transparent.png')).resize(1024).webp({ quality: 88, alphaQuality: 95 }).toFile(join(OUT, 'brand', 'badge.webp'));
  console.log('seed parts', Object.keys(local).length);
}

const steps = { skies, materials, models, seed };
for (const [k, f] of Object.entries(steps)) if (!only || only === k) await f();
