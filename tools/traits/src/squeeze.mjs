// Step 7: optimise every built part into the shipped files.
//  full: pruned, deduplicated, quantized (textures stay as Blender wrote them: WebP 1024, eyes 256)
//  lod:  for crowds of NPC foxes: welded + simplified mesh, textures at a quarter size
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, weld, simplify, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { BUILD, writeJSON } from './config.mjs';

const IN = path.join(BUILD, 'parts'), OUT = path.join(BUILD, 'out');
const LOD_RATIO = 0.25, LOD_ERROR = 0.005;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
for (const d of ['full', 'lod']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
// Parts listed in minted.json with use "material": take the minted factors and drop the textures the minted material
// lacks. A dropped base colour map keeps its alpha (the raw opacity) under a white colour, so the factor sets the colour.
async function mintedMaterial(doc, slug) {
  const f = path.join(BUILD, 'minted', `${slug}_material.json`); if (!fs.existsSync(f)) return;
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setBaseColorFactor(m.baseColorFactor).setMetallicFactor(m.metallicFactor).setRoughnessFactor(m.roughnessFactor).setEmissiveFactor(m.emissiveFactor);
    if (!m.metalRoughTexture) mat.setMetallicRoughnessTexture(null);
    if (!m.emissiveTexture) mat.setEmissiveTexture(null);
    const t = mat.getBaseColorTexture();
    if (!m.baseTexture && t) {
      const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255;
      t.setImage(new Uint8Array(await sharp(data, { raw: info }).webp({ quality: 90, alphaQuality: 100 }).toBuffer())).setMimeType('image/webp');
    }
  }
}
const sizes = {}; let full = 0, lod = 0;
for (const f of fs.readdirSync(IN).filter(f => f.endsWith('.glb')).sort()) {
  const slug = f.replace(/\.glb$/, '');
  const a = await io.read(path.join(IN, f)); await mintedMaterial(a, slug);
  await a.transform(prune({ keepLeaves: true }), dedup(), quantize());
  await io.write(path.join(OUT, 'full', f), a);
  const b = await io.read(path.join(IN, f)); await mintedMaterial(b, slug);
  const maxTex = Math.max(...b.getRoot().listTextures().map(t => t.getSize()?.[0] ?? 0), 0);
  await b.transform(prune({ keepLeaves: true }), dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: LOD_RATIO, error: LOD_ERROR }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 80, resize: [Math.max(64, maxTex / 4), Math.max(64, maxTex / 4)] }), quantize());
  await io.write(path.join(OUT, 'lod', f), b);
  sizes[slug] = { full: fs.statSync(path.join(OUT, 'full', f)).size, lod: fs.statSync(path.join(OUT, 'lod', f)).size };
  full += sizes[slug].full; lod += sizes[slug].lod;
}
writeJSON(path.join(OUT, 'sizes.json'), sizes, true);
console.log(Object.keys(sizes).length, 'parts', `full ${(full / 1e6).toFixed(1)} MB`, `lod ${(lod / 1e6).toFixed(1)} MB`);
