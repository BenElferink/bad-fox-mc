// Step 2: pull what the raw files lack from minted foxes on IPFS (build time only).
//  - use "base": the part's base-colour texture (the raw folder lacks it, or its colour differs from the minted one) -> build/minted/<slug>_base.png
//  - use "mesh": the whole minted fox GLB, refitted later by refit.mjs -> build/minted/<slug>.glb
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BUILD, TOOL, readJSON } from './config.mjs';
import { ipfs } from './ipfs.mjs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const M = readJSON(path.join(TOOL, 'src/minted.json'));
const OUT = path.join(BUILD, 'minted'); fs.mkdirSync(OUT, { recursive: true });
for (const [slug, p] of Object.entries(M.parts)) {
  const file = await ipfs(M.foxes[p.fox].glb);
  const doc = await io.read(file);
  const node = doc.getRoot().listNodes().find(n => n.getName() === p.node && n.getMesh());
  if (!node) throw new Error(`${slug}: node ${p.node} not in minted fox #${p.fox}`);
  if (p.use === 'base') {
    const tex = node.getMesh().listPrimitives().map(pr => pr.getMaterial()?.getBaseColorTexture()).find(Boolean);
    if (!tex) throw new Error(`${slug}: no base colour texture on ${p.node}`);
    await sharp(Buffer.from(tex.getImage())).png().toFile(path.join(OUT, `${slug}_base.png`));
  } else fs.copyFileSync(file, path.join(OUT, `${slug}.glb`));
  console.log('minted', slug, p.use, `#${p.fox}`);
}
