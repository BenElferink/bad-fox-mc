// The frame-rate budget check (#21): loads /play once per tier in one muted headless Chromium on the GPU (uncapped, so a
// frame's time is its own, not the display's), records when each start-up stage ended and where the chunk worker's time
// went, then holds each view while the camera orbits its target and measures every frame's time. Fails (exit 1) when any
// number is over tools/play/budget.json. Needs a running preview (BASE); measure on a quiet machine, alone.
// Usage: BASE=http://localhost:5198 bun src/budget.mjs [desktop|phone ...]   (OUT=<file.json> also writes the numbers)
// VIEWS=<id,id> measures those views instead of budget.json's; QUERY=district=saltmarsh is added to the page's URL.
// ART=<dir> measures with the models built here and not uploaded (local.mjs).
// CACHE=<dir> serves the Blob art from capture.mjs's disk cache, so the start-up times measure the page, not the network.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { localModels } from './local.mjs';

const BASE = process.env.BASE || 'http://localhost:5198';
const budget = JSON.parse(await readFile(new URL('../budget.json', import.meta.url), 'utf8'));
if (process.env.VIEWS) budget.views = process.env.VIEWS.split(',');
const query = process.env.QUERY ? `&${process.env.QUERY}` : '';
const tiers = process.argv.slice(2).filter((a) => a === 'desktop' || a === 'phone');
const VIEW = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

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
const LIMIT = Number(process.env.LIMIT_S || 300) * 1000;
const over = [], results = {};
/** what has been measured so far: also when the limit ends the run, so it is not lost */
const save = async (more = {}) => { if (process.env.OUT) await writeFile(process.env.OUT, JSON.stringify({ budget, results, over, ...more }, null, 2)); };
const guard = setTimeout(async () => {
  console.log(`stopping at the ${LIMIT / 1000} s limit`);
  await save({ unfinished: true }).catch(() => {});
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);

const check = (what, value, max) => {
  const ok = value <= max;
  if (!ok) over.push(`${what}: ${+value.toFixed(2)} over ${max}`);
  return `${+value.toFixed(2)}${ok ? '' : ' OVER'} (≤ ${max})`;
};
try {
  for (const tier of tiers.length ? tiers : ['desktop', 'phone']) {
    const b = budget[tier], v = VIEW[tier];
    const ctx = await browser.newContext({ viewport: v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch });
    if (process.env.CACHE) await ctx.route('https://*.public.blob.vercel-storage.com/**', cached);
    await localModels(ctx, BASE);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    if (b.cpuThrottle > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: b.cpuThrottle });
    await page.goto(`${BASE}/play?view=${budget.views[0]}&tier=${tier}&ui=0${query}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__play, null, { timeout: 30000 }).catch((e) => {
      throw new Error(`${tier}: /play never started (${e.message}); page errors:\n  ${errors.join('\n  ') || 'none'}`);
    });
    await page.evaluate(() => window.__play.ready);
    // the whole county streams in after the first view: wait for it (its stage says when it was in)
    await page.waitForFunction(() => window.__play.info().stages.all, null, { timeout: b.countyS * 2000, polling: 500 }).catch(() => {});
    const start = await page.evaluate(() => window.__play.info());
    const r = (results[tier] = { stages: start.stages, worker: start.worker, backend: start.backend, views: {}, errors });
    console.log(`\n${tier} (${start.backend}${b.cpuThrottle > 1 ? `, CPU ${b.cpuThrottle}× slower` : ''})`);
    console.log('  stages (ms from the page\'s start):', JSON.stringify(start.stages));
    console.log('  worker (ms each):', JSON.stringify(start.worker));
    console.log('  first view', check(`${tier} first view s`, (start.stages.first ?? Infinity) / 1000, b.firstViewS), 's');
    console.log('  whole county', check(`${tier} whole county s`, (start.stages.all ?? Infinity) / 1000, b.countyS), 's');
    for (const id of budget.views) {
      await page.evaluate((id) => window.__play.view(id), id);
      const f = await page.evaluate(([s, o]) => window.__play.frames(s, o), [budget.seconds, budget.orbitDegPerS]);
      r.views[id] = f;
      console.log(`  ${id}: ${f.frames} frames, ${f.fps.toFixed(0)} fps; median ${check(`${tier} ${id} median ms`, f.medianMs, b.frameMs.median)} ms, p95 ${check(`${tier} ${id} p95 ms`, f.p95Ms, b.frameMs.p95)} ms, max ${f.maxMs.toFixed(1)} ms; ${check(`${tier} ${id} triangles`, f.triangles, b.triangles)} triangles, ${check(`${tier} ${id} draw calls`, f.drawCalls, b.drawCalls)} draws`);
      await save({ unfinished: true });
    }
    if (errors.length) { console.log('  page errors:\n   ' + [...new Set(errors)].slice(0, 10).join('\n   ')); over.push(`${tier}: page errors`); }
    await ctx.close();
  }
} finally {
  clearTimeout(guard);
  await browser.close();
}
await save();
console.log(over.length ? `\nOVER BUDGET:\n  ${over.join('\n  ')}` : '\nwithin budget');
process.exit(over.length ? 1 : 0);
