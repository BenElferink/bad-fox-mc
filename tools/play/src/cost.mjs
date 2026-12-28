// Where a desktop frame's milliseconds go (#21): loads /play at the desktop tier once as it is, then once with each
// desktop-only spend switched off or down to the phone's, holds one view while the camera orbits, and prints each
// run's frame times beside the plain run's, so one run shows what each part costs. Measures, changes nothing; run it
// on a quiet machine, alone, against a running preview (BASE). Its runs share one muted headless Chromium on the GPU.
// Usage: BASE=http://localhost:5198 bun src/cost.mjs [view]   (CACHE=<dir>: the Blob art from capture.mjs's disk cache;
// OUT=<file.json> also writes the numbers)
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5198';
const view = process.argv[2] || 'forks';
const SECONDS = 6, ORBIT = 15;
// each run's switches (main.ts reads them); the phone's values where it has a cheaper one
const RUNS = [
  ['as it is', ''],
  ['no ambient occlusion', 'ao=0'],
  ['no bloom', 'bloom=0'],
  ['no sun shadows', 'shadows=0'],
  ['shadow map 1024 (phone)', 'shadow=1024'],
  ['shadow area 45 m (phone)', 'extent=45'],
  ['phone grass (64k blades in 9 m)', 'grass=phone'],
  ['pixel ratio 0.72 (the phone\'s pixel count)', 'pr=0.72'],
  ['all of them off or at the phone\'s', 'ao=0&bloom=0&shadows=0&grass=phone&pr=0.72'],
];

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary', hdr: 'application/octet-stream', json: 'application/json' };
async function cached(route) {
  const url = new URL(route.request().url());
  const hit = await readFile(path.join(process.env.CACHE, createHash('sha256').update(url.href).digest('hex'))).catch(() => null);
  if (hit) return route.fulfill({ body: hit, headers: { 'access-control-allow-origin': '*', 'content-type': TYPES[url.pathname.split('.').pop()] ?? 'application/octet-stream' } });
  return route.continue();
}

const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync'],
});
const LIMIT = Number(process.env.LIMIT_S || 540) * 1000;
const guard = setTimeout(async () => {
  console.log(`stopping at the ${LIMIT / 1000} s limit`);
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);

const results = [];
try {
  console.log(`desktop tier, view ${view}, ${SECONDS} s orbiting at ${ORBIT}°/s each\n`);
  for (const [name, sw] of RUNS) {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    if (process.env.CACHE) await ctx.route('https://*.public.blob.vercel-storage.com/**', cached);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/play?view=${view}&tier=desktop&ui=0${sw ? `&${sw}` : ''}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__play, null, { timeout: 30000 });
    await page.evaluate(() => window.__play.ready);
    await page.waitForFunction(() => window.__play.info().stages.all, null, { timeout: 60000, polling: 500 }).catch(() => {});
    await page.evaluate((id) => window.__play.view(id), view);
    const f = await page.evaluate(([s, o]) => window.__play.frames(s, o), [SECONDS, ORBIT]);
    const base = results[0]?.f;
    results.push({ name, sw, f, errors });
    const d = base ? `  (${(f.medianMs - base.medianMs >= 0 ? '+' : '')}${(f.medianMs - base.medianMs).toFixed(1)} ms median)` : '';
    console.log(`${name.padEnd(44)} median ${f.medianMs.toFixed(1).padStart(5)} ms, p95 ${f.p95Ms.toFixed(1).padStart(5)} ms, ${f.fps.toFixed(0).padStart(3)} fps, ${f.drawCalls} draws, ${(f.triangles / 1e6).toFixed(2)} M tris${d}${errors.length ? `  page errors: ${errors.slice(0, 2).join(' | ')}` : ''}`);
    await ctx.close();
  }
} finally {
  clearTimeout(guard);
  await browser.close();
}
if (process.env.OUT) await writeFile(process.env.OUT, JSON.stringify(results, null, 2));
