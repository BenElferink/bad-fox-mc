// Step 1: download the CC0 assets in list.mjs from Poly Haven into $ASSETS/raw (outside git). Skips what is there.
// Usage: ASSETS=/some/scratch/dir bun run fetch            the lab's assets (list.mjs: HDRI, TEXTURES, MODELS)
//        ASSETS=/some/scratch/dir bun run fetch saltmarsh  only that set (list.mjs: SETS); --plan lists it, fetching nothing
import { mkdir, writeFile, stat, rename } from 'node:fs/promises';
import path from 'node:path';
import { HDRI, MODELS, RAW, SETS, TEXTURES, UA } from './list.mjs';

const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const n of names) {
  if (!SETS[n]) throw new Error(`no set ${n}: ${Object.keys(SETS).join(', ')}`);
  if (SETS[n].notBefore && Date.now() < Date.parse(SETS[n].notBefore) && !process.argv.includes('--plan')) throw new Error(`${n} waits until ${SETS[n].notBefore}`);
}
const hdri = names.length ? {} : HDRI;
const textures = names.length ? Object.assign({}, ...names.map((n) => SETS[n].textures ?? {})) : TEXTURES;
const models = names.length ? Object.assign({}, ...names.map((n) => SETS[n].models ?? {})) : MODELS;
if (process.argv.includes('--plan')) {
  const list = [...Object.entries(textures), ...Object.entries(models)];
  for (const [id, v] of list) console.log(id.padEnd(28), v.mb ? `${v.mb.toFixed(1)} MB`.padStart(8) : ''.padStart(8), v.use ?? v);
  console.log(`${list.length} assets, ${list.reduce((a, [, v]) => a + (v.mb ?? 0), 0).toFixed(1)} MB listed, into ${RAW}`);
  process.exit(0);
}

const exists = (p) => stat(p).then(() => true, () => false);
async function get(url, dest) {
  if (await exists(dest)) return 0;
  await mkdir(path.dirname(dest), { recursive: true });
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const buf = Buffer.from(await r.arrayBuffer());
      await writeFile(dest + '.part', buf);
      await rename(dest + '.part', dest);
      return buf.length;
    } catch (e) {
      if (k === 2) throw e;
    }
  }
}
const files = async (id) => {
  const r = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA });
  if (!r.ok) throw new Error(`Poly Haven has no ${id} (${r.status})`);
  return r.json();
};

let bytes = 0;
const jobs = [];
for (const id of Object.keys(hdri))
  jobs.push((async () => {
    const f = (await files(id)).hdri;
    bytes += await get(f['1k'].hdr.url, path.join(RAW, 'hdri', `${id}_1k.hdr`));
    bytes += await get(f['4k'].hdr.url, path.join(RAW, 'hdri', `${id}_4k.hdr`));
  })());
for (const [id, { size }] of Object.entries(textures))
  jobs.push((async () => {
    const f = await files(id);
    const res = size >= 2048 ? '2k' : '1k';
    for (const [map, key] of [['diff', 'Diffuse'], ['nor', 'nor_gl'], ['arm', 'arm']]) {
      const m = f[key]?.[res]?.jpg ?? f[key]?.[res]?.png;
      if (!m) throw new Error(`${id} has no ${key} at ${res}`);
      bytes += await get(m.url, path.join(RAW, 'tex', id, `${map}.${m.url.split('.').pop()}`));
    }
  })());
for (const id of Object.keys(models))
  jobs.push((async () => {
    const g = (await files(id)).gltf?.['1k']?.gltf;
    if (!g) throw new Error(`${id} has no 1k glTF`);
    const dir = path.join(RAW, 'models', id);
    bytes += await get(g.url, path.join(dir, path.basename(g.url)));
    for (const [rel, inc] of Object.entries(g.include ?? {})) bytes += await get(inc.url, path.join(dir, rel));
  })());

const res = await Promise.allSettled(jobs);
const bad = res.filter((r) => r.status === 'rejected');
for (const b of bad) console.error('FAILED', b.reason?.message ?? b.reason);
console.log(`fetched ${(bytes / 1e6).toFixed(1)} MB new into ${RAW}; ${bad.length} failed`);
if (bad.length) process.exit(1);
