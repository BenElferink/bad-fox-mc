// Paths and constants shared by every step. Nothing here may point at a personal folder:
// the raw trait folder comes from BFMC_TRAITS_DIR, everything else lives under tools/traits.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = path.resolve(TOOL, '../..');
export const DATA = path.join(REPO, 'data/traits');
export const BUILD = process.env.BFMC_BUILD_DIR || path.join(TOOL, 'build');
export const CACHE = process.env.BFMC_CACHE_DIR || path.join(TOOL, '.cache');
export const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';

export function rawDir() {
  const d = process.env.BFMC_TRAITS_DIR;
  if (!d || !fs.existsSync(path.join(d, 'Female.fbx')) || !fs.existsSync(path.join(d, 'Male.fbx')) || !fs.existsSync(path.join(d, 'Textures')))
    throw new Error('Set BFMC_TRAITS_DIR to the raw trait folder (Female.fbx, Male.fbx, Textures/)');
  return d;
}

// Public IPFS gateways, tried in order. Only used at build time, for the few minted parts the raw files lack.
export const GATEWAYS = ['https://gateway.pinata.cloud/ipfs', 'https://ipfs.io/ipfs', 'https://dweb.link/ipfs', 'https://cloudflare-ipfs.com/ipfs'];

export const CATS = ['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back'];
export const slugOf = (g, c, v) => `${g}_${c}_${v.replace(/^\(\w\)\s*/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
// bone name without the rig prefix: 'Female Fox _ L Hand' (or three.js-sanitised 'Female_Fox___L_Hand') and 'MaleFox L Hand' -> 'L Hand'
export const boneKey = n => n.replace(/^(Female[ _]*Fox[ _]*|MaleFox[ _]*)/, '').replace(/_/g, ' ');

export const readJSON = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const writeJSON = (f, v, pretty = false) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, pretty ? 1 : 0) + '\n'); };
