// Download the CC0 assets the world-slice mockup uses into a scratch folder outside git.
// Sources: Poly Haven (https://polyhaven.com, CC0) and ambientCG (https://ambientcg.com, CC0).
// Usage: ASSETS=/some/scratch/dir node fetch-assets.mjs   (default: $TMPDIR/bfmc-world-assets)
import { mkdir, writeFile, stat, readdir, rename, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import os from 'node:os';

export const ASSETS = process.env.ASSETS || join(os.tmpdir(), 'bfmc-world-assets');
const RAW = join(ASSETS, 'raw');

// Every asset, with what it is for. Keep this list and README.md in step.
export const LIST = {
  hdri: {
    evening_road_01_puresky: 'Harbor direction sky (golden hour, cirrus)',
    kloofendal_28d_misty_puresky: 'Millrace direction sky (misty morning)',
    qwantani_dusk_2_puresky: 'Dry Wash direction sky (desert dusk)',
  },
  // ambientCG materials, 1K JPG (leaf sets 1K PNG for the opacity map)
  materials: {
    Asphalt026C: 'roads', Asphalt031: 'lots', Concrete034: 'sidewalks, garage floor', Concrete046: 'trim, dam',
    Grass004: 'lawns, meadows', Ground037: 'forest floor', Ground054: 'desert sand', Ground080: 'beach sand',
    Rock030: 'cliffs, mesas', Gravel022: 'shoulders, desert wash',
    Bricks097: 'mill warehouses', Plaster001: 'stucco houses', WoodSiding005: 'clapboard (red)', WoodSiding008: 'clapboard (brown)',
    RoofingTiles006: 'terracotta roofs', CorrugatedSteel005: 'sheds, garage', Planks012: 'piers, boardwalk', PavingStones070: 'cobbles',
  },
  leaves: { LeafSet019: 'pine fronds', LeafSet024: 'broadleaf canopy', LeafSet013: 'narrow leaves (desert trees)' },
  // Poly Haven models, glTF 1k
  models: {
    rollershutter_door: 'garage doors', covered_car: 'lot dressing', Barrel_01: 'props', barrel_03: 'props', old_tyre: 'props',
    metal_trash_can: 'props', exterior_aircon_unit: 'building dressing', metal_tool_chest: 'garage', tool_cart: 'garage',
    steel_frame_shelves_01: 'garage', wooden_crate_01: 'props', painted_wooden_bench: 'waterfront',
    wooden_picnic_table: 'clubhouse lot', standing_chalkboard_01: 'job board', lifebuoy: 'pier', ocean_buoy: 'marina',
    utility_box_01: 'street dressing', security_light: 'clubhouse lights', rock_07: 'rocks', rock_09: 'rocks',
    propane_tank: 'props', boombox: 'clubhouse lot',
  },
};

async function exists(p) { try { await stat(p); return true; } catch { return false; } }
async function get(url, dest) {
  if (await exists(dest)) return false;
  await mkdir(dirname(dest), { recursive: true });
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'world-slice-asset-fetch' } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      await writeFile(dest + '.part', Buffer.from(await r.arrayBuffer()));
      await rename(dest + '.part', dest);
      return true;
    } catch (e) { if (k === 2) throw e; }
  }
}
const json = async u => (await fetch(u, { headers: { 'User-Agent': 'world-slice-asset-fetch' } })).json();
let bytes = 0;
const note = async (p) => { bytes += (await stat(p)).size; };

async function main() {
  await mkdir(RAW, { recursive: true });
  const jobs = [];
  for (const id of Object.keys(LIST.hdri)) jobs.push((async () => {
    const f = (await json(`https://api.polyhaven.com/files/${id}`)).hdri;
    for (const res of ['4k', '1k']) { const d = join(RAW, 'hdri', `${id}_${res}.hdr`); await get(f[res].hdr.url, d); await note(d); }
  })());
  const acg = async (id, kind) => {
    const dir = join(RAW, 'materials', id);
    if (await exists(dir)) { for (const f of await readdir(dir)) await note(join(dir, f)); return; }
    const zip = join(RAW, 'materials', `${id}.zip`);
    await get(`https://ambientcg.com/get?file=${id}_1K-${kind}.zip`, zip);
    await mkdir(dir, { recursive: true });
    // keep colour, GL normal, roughness, AO and opacity only
    execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
    for (const f of await readdir(dir)) {
      if (!/_(Color|NormalGL|Roughness|AmbientOcclusion|Opacity)\.(jpg|png)$/.test(f)) await rm(join(dir, f), { recursive: true });
      else await note(join(dir, f));
    }
    await rm(zip);
  };
  for (const id of Object.keys(LIST.materials)) jobs.push(acg(id, 'JPG'));
  for (const id of Object.keys(LIST.leaves)) jobs.push(acg(id, 'PNG'));
  for (const id of Object.keys(LIST.models)) jobs.push((async () => {
    const g = (await json(`https://api.polyhaven.com/files/${id}`)).gltf['1k'].gltf;
    const dir = join(RAW, 'models', id);
    const d = join(dir, `${id}.gltf`); await get(g.url, d); await note(d);
    for (const [p, v] of Object.entries(g.include)) { const f = join(dir, p); await get(v.url, f); await note(f); }
  })());
  // run a few at a time
  const res = await Promise.allSettled(jobs);
  const bad = res.filter(r => r.status === 'rejected');
  bad.forEach(r => console.error('FAILED', r.reason?.message || r.reason));
  console.log(`${res.length - bad.length}/${res.length} assets in ${RAW} (${(bytes / 1048576).toFixed(1)} MB)`);
  if (bad.length) process.exit(1);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
