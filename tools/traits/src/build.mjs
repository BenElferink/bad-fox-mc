// Rebuild the whole trait library from the raw folder: node src/build.mjs [--from <step>]
// Steps: dump (Blender) -> minted -> spec -> tex -> parts (Blender) -> refit -> squeeze. Publish and check are separate.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { BLENDER, BUILD, DATA, TOOL, rawDir } from './config.mjs';

const RAW = rawDir();
const STEPS = ['dump', 'minted', 'spec', 'tex', 'parts', 'refit', 'squeeze'];
const from = process.argv.includes('--from') ? STEPS.indexOf(process.argv[process.argv.indexOf('--from') + 1]) : 0;
if (from < 0) throw new Error(`--from takes one of ${STEPS}`);
fs.mkdirSync(path.join(BUILD, 'raw'), { recursive: true });
const run = (cmd, args, { quiet = false } = {}) => {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd: TOOL, encoding: 'utf8', maxBuffer: 1 << 30, stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
  if (quiet) { const keep = (r.stdout + r.stderr).split('\n').filter(l => /^(DUMPED|BUILT)|Traceback|Error:/.test(l) && !/could not find any file path/.test(l)); if (keep.length) console.log(keep.join('\n')); }
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(-3).join(' ')} failed (exit ${r.status})`);
  console.log(`  (${((Date.now() - t) / 1000).toFixed(0)} s)`);
};
const blender = (script, args) => run(BLENDER, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', `src/${script}`, '--', ...args], { quiet: true });
const steps = {
  dump: () => ['Female', 'Male'].forEach(g => blender('fbx_dump.py', [path.join(RAW, `${g}.fbx`), path.join(BUILD, 'raw', `${g}.json`)])),
  minted: () => run('node', ['src/minted.mjs']),
  spec: () => run('python3', ['src/spec.py', BUILD, path.join(RAW, 'Textures'), path.join(DATA, 'traits.json'), path.join(TOOL, 'src/minted.json')]),
  tex: () => run('node', ['src/texprep.mjs']),
  parts: () => { fs.rmSync(path.join(BUILD, 'parts'), { recursive: true, force: true });
    for (const [g, a, o] of [['F', 'Female', 'Male'], ['M', 'Male', 'Female']]) blender('build_parts.py', [path.join(RAW, `${a}.fbx`), path.join(RAW, `${o}.fbx`), path.join(BUILD, 'spec_tex.json'), g, path.join(BUILD, 'parts')]); },
  refit: () => run('node', ['src/refit.mjs']),
  squeeze: () => { fs.rmSync(path.join(BUILD, 'out'), { recursive: true, force: true }); run('node', ['src/squeeze.mjs']); },
};
for (const s of STEPS.slice(from)) { console.log(`== ${s}`); steps[s](); }
