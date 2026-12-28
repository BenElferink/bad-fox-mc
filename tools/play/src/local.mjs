// Shows models built on this machine and not uploaded yet, in a local preview only: ART=<tools/art's output folder> puts
// every models/<id>.glb in it on the page, ahead of the published file of that id if there is one. The page asks for
// them at its own address and the browser is answered from the disk here, so neither the build, the Blob manifest nor any
// server changes. The page looks for them only when it is served from this machine (src/districts/kit/library.ts).
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const AT = '/__local/models/';

export async function localModels(ctx, base) {
  if (!process.env.ART) return;
  const dir = path.join(process.env.ART, 'models'), files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.glb')).sort();
  if (!files.length) throw new Error(`no models in ${dir}: build them first`);
  const { origin, hostname } = new URL(base);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new Error(`local models are only for a local preview, not ${origin}`);
  await ctx.route(`${origin}${AT}*`, async (route) => {
    const file = path.basename(new URL(route.request().url()).pathname);
    if (!files.includes(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: await readFile(path.join(dir, file)), headers: { 'content-type': 'model/gltf-binary' } });
  });
  await ctx.addInitScript((m) => { window.__localModels = m; }, Object.fromEntries(files.map((f) => [f.slice(0, -4), `${AT}${f}`])));
  console.log(`local models (${files.length}): ${files.map((f) => f.slice(0, -4)).join(' ')}`);
}
