// Step 2: prepare the raw assets for the browser, into $ASSETS/out.
// - textures: WebP at their listed size (colour, GL normal, ARM = AO/rough/metal in R/G/B, as three.js reads them)
// - skies: the 1k HDR as is (scene lighting) and the 4k HDR as an 8-bit JPG background (exposure + filmic curve)
// - props: one GLB each, simplified to about MAX_TRIS triangles (the 1k files ship full scan meshes), textures WebP
//   at most 512 px, welded, quantized and meshopt-compressed
// - our own models (Blender, $ASSETS/raw/own): packed the same way, their levels of detail left as they are
// Usage: bun src/build.mjs [an id or a set's name ...]   (default: everything the lab uses)
import { access, mkdir, readdir, readFile, writeFile, copyFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, meshopt, textureCompress, resample, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { ALL_MODELS, ALL_TEXTURES, HDRI, MODELS, OUT, OWN, RAW, SETS, TEXTURES } from './list.mjs';

const only = process.argv.slice(2).flatMap((a) => (SETS[a] ? [...Object.keys(SETS[a].textures ?? {}), ...Object.keys(SETS[a].models ?? {})] : [a]));
const known = { ...HDRI, ...ALL_TEXTURES, ...ALL_MODELS, ...OWN };
for (const id of only) if (!(id in known)) throw new Error(`${id} is not in list.mjs`);
const want = (id) => (only.length ? only.includes(id) : id in HDRI || id in TEXTURES || id in MODELS);
await mkdir(path.join(OUT, 'tex'), { recursive: true });
await mkdir(path.join(OUT, 'sky'), { recursive: true });
await mkdir(path.join(OUT, 'models'), { recursive: true });

// --- Radiance HDR (RGBE, new-style RLE) decoder -> Float32 RGB
function decodeHDR(buf) {
  let pos = 0;
  const line = () => { const s = pos; while (buf[pos] !== 0x0a) pos++; return buf.toString('latin1', s, pos++); };
  for (let l = line(); l !== ''; l = line()) if (l.startsWith('FORMAT') && !l.includes('32-bit_rle_rgbe')) throw new Error('not RGBE');
  const m = line().match(/-Y (\d+) \+X (\d+)/);
  if (!m) throw new Error('unsupported HDR orientation');
  const h = +m[1], w = +m[2];
  const out = new Float32Array(w * h * 3), scan = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (buf[pos] !== 2 || buf[pos + 1] !== 2) throw new Error('old-style HDR RLE not supported');
    pos += 4;
    for (let c = 0; c < 4; c++)
      for (let x = 0; x < w;) {
        let n = buf[pos++];
        if (n > 128) { n -= 128; const v = buf[pos++]; while (n--) scan[(x++) * 4 + c] = v; } else while (n--) scan[(x++) * 4 + c] = buf[pos++];
      }
    for (let x = 0; x < w; x++) {
      const e = scan[x * 4 + 3], f = e ? Math.pow(2, e - 136) : 0, o = (y * w + x) * 3;
      out[o] = scan[x * 4] * f; out[o + 1] = scan[x * 4 + 1] * f; out[o + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { w, h, data: out };
}
// ACES fit (Narkowicz) then sRGB: the background is shown unlit, so it carries its own tone curve
const aces = (x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

// whole or not at all: a file cut short by a stopped run would be taken for a finished one
const save = async (file, data) => { await writeFile(`${file}.part`, data); await rename(`${file}.part`, file); };

const sizes = {};
const note = async (key, file) => { sizes[key] = (await stat(file)).size; };

for (const id of Object.keys(HDRI).filter(want)) {
  const dir = path.join(RAW, 'hdri');
  await copyFile(path.join(dir, `${id}_1k.hdr`), path.join(OUT, 'sky', `${id}_1k.hdr`));
  await note(`sky/${id}_1k.hdr`, path.join(OUT, 'sky', `${id}_1k.hdr`));
  const { w, h, data } = decodeHDR(await readFile(path.join(dir, `${id}_4k.hdr`)));
  // expose so the brightest 0.5 % of the sky (sun excluded) sits near white
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = 0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2];
  const sorted = Float32Array.from(lum).sort();
  const exposure = 0.9 / Math.max(1e-4, sorted[Math.floor(sorted.length * 0.99)]);
  const px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h * 3; i++) px[i] = Math.round(255 * srgb(aces(data[i] * exposure)));
  const file = path.join(OUT, 'sky', `${id}_4k.jpg`);
  await sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 84, mozjpeg: true }).toFile(file);
  await note(`sky/${id}_4k.jpg`, file);
  console.log('sky', id, `exposure ${exposure.toFixed(3)}`);
}

for (const [id, { size }] of Object.entries(ALL_TEXTURES).filter(([id]) => want(id))) {
  const dir = path.join(RAW, 'tex', id);
  for (const f of await readdir(dir)) {
    const map = f.split('.')[0];
    const file = path.join(OUT, 'tex', `${id}_${map}.webp`);
    const q = map === 'nor' ? 90 : map === 'arm' ? 86 : 82;
    await sharp(path.join(dir, f)).resize(size, size, { fit: 'fill' }).webp({ quality: q, effort: 5 }).toFile(file);
    await note(`tex/${id}_${map}.webp`, file);
  }
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const MAX_TRIS = 24000;
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const id of Object.keys(ALL_MODELS).filter(want)) {
  const dir = path.join(RAW, 'models', id);
  const gltf = (await readdir(dir)).find((f) => f.endsWith('.gltf'));
  const doc = await io.read(path.join(dir, gltf));
  await doc.transform(dedup(), prune(), resample(), weld());
  const before = tris(doc), most = ALL_MODELS[id].tris ?? MAX_TRIS;
  // (a set's tighter counts may bend the shape further; the lab's keep the error they were built with)
  if (before > most) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: most / before, error: ALL_MODELS[id].tris ? 0.05 : 0.01 }));
  console.log('model', id, Math.round(before), '->', Math.round(tris(doc)), 'triangles');
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 80 }),
    quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const file = path.join(OUT, 'models', `${id}.glb`);
  await save(file, await io.writeBinary(doc));
  await note(`models/${id}.glb`, file);
}

for (const id of Object.keys(OWN).filter(want)) {
  const src = path.join(RAW, 'own', `${id}.glb`);
  await access(src);
  const doc = await io.read(src);
  await doc.transform(dedup(), prune(), weld(), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = path.join(OUT, 'models', `${id}.glb`);
  await save(file, await io.writeBinary(doc));
  await note(`models/${id}.glb`, file);
  console.log('own model', id, Math.round(tris(doc)), 'triangles over its levels');
}

const total = Object.values(sizes).reduce((a, b) => a + b, 0);
await save(path.join(OUT, 'sizes.json'), JSON.stringify({ ...JSON.parse(await readFile(path.join(OUT, 'sizes.json'), 'utf8').catch(() => '{}')), ...sizes }, null, 1));
console.log(`built ${Object.keys(sizes).length} files, ${(total / 1e6).toFixed(1)} MB, into ${OUT}`);
