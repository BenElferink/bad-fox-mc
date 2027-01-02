// Paths and constants shared by every step. Nothing here may point at a personal folder: the source animations are
// fetched into .cache/ (or found through UAL_DIR), everything else lives under tools/anim and data/anim.
// three.js is deliberately not a dependency here: the bake runs the game's own runtime (src/anim), so it must use the
// same three.js copy, the repo root's (install the root first: `bun install` at the repo root).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = path.resolve(TOOL, '../..');
export const DATA = path.join(REPO, 'data/anim');
export const TRAITS = path.join(REPO, 'data/traits/manifest.json');
export const BUILD = process.env.BFMC_BUILD_DIR || path.join(TOOL, 'build');
export const CACHE = process.env.BFMC_CACHE_DIR || path.join(TOOL, '.cache');
export const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
export const FPS = 30;
export const GENDERS = ['F', 'M'];

export const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** Writes beside the file and renames, so a run that is ended halfway never leaves half a file. */
export const writeJSON = (f, v, pretty = true) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(v, null, pretty ? 1 : 0) + '\n');
  fs.renameSync(`${f}.tmp`, f);
};

/** Rounds every number in a JSON-able value (keeps data/anim diffs small and stable). */
export const round = (v, d = 5) =>
  typeof v === 'number' ? +v.toFixed(d) : Array.isArray(v) ? v.map((x) => round(x, d)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x, d)])) : v;

/** The source library folders: each holds the unzipped Standard pack (UAL_DIR overrides the fetched copy). */
export function ualDir(pack) {
  const d = process.env[`UAL${pack}_DIR`] || path.join(CACHE, `ual${pack}`);
  if (!fs.existsSync(d)) throw new Error(`no UAL ${pack} at ${d}: run \`bun run fetch\` (or set UAL${pack}_DIR)`);
  return d;
}

/** Every file under a folder with one of the given extensions. */
export function walk(dir, exts) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) out.push(p);
  }
  return out;
}
