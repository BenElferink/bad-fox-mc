// The whole pipeline, in order: rigs (once), weapons, envelope, bake, check. The source packs must be fetched first
// (`bun run fetch`), unless --keyed-only. Upload is separate (`bun run upload`, needs Ben's env pull).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA, TOOL } from './config.mjs';

const args = process.argv.slice(2);
const run = (script, ...a) => execFileSync(process.execPath, [path.join(TOOL, 'src', script), ...a], { stdio: 'inherit' });
if (args.includes('--rigs') || !fs.existsSync(path.join(DATA, 'rigs.json'))) run('rigs.mjs');
run('weapons.mjs');
run('envelope.mjs'); // the check reads it
run('bake.mjs', ...args.filter((a) => a === '--keyed-only'));
run('check.mjs');
