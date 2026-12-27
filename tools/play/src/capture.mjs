// Proof screenshots of /play: the county views, at desktop and phone size, from one muted headless Chromium
// (playwright-core with its cached browser). Needs a running dev server or preview (BASE).
// Usage: BASE=http://localhost:5199 OUT=/scratch/shots node src/capture.mjs [desktop|phone ...] [view ...]
// VARIANTS='ao=0|shadows=0|verges=mark' also shoots each view once per variant (its query added to the URL, its name
// added to the file's), in the same browser run; '' in the list is the plain page.
// Stills only: no frame-rate measurement.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5199';
const OUT = process.env.OUT || path.join(process.cwd(), 'shots');
const args = process.argv.slice(2);
const sizes = args.filter((a) => a === 'desktop' || a === 'phone');
const views = args.filter((a) => !sizes.includes(a));
const VIEW = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, tier: 'desktop' },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, tier: 'phone', isMobile: true, hasTouch: true },
};
const backend = process.env.BACKEND ? `&backend=${process.env.BACKEND}` : '';
const variants = process.env.VARIANTS !== undefined ? process.env.VARIANTS.split('|') : [''];
// Blob files come from a disk cache that keeps every file one run downloaded (shared with tools/art's captures)
const CACHE = process.env.CACHE || path.join(OUT, '..', 'blob-cache');
await mkdir(CACHE, { recursive: true });
const sha = (b) => createHash('sha256').update(b).digest('hex');
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary', hdr: 'application/octet-stream', json: 'application/json' };
// every Blob file the page asked for, how it was served (the disk cache, or Blob itself) and its status
const served = [];
async function blob(route) {
  const url = new URL(route.request().url());
  const file = path.join(CACHE, sha(url.href));
  const hit = await readFile(file).catch(() => null);
  served.push(`${url.pathname.split('/').slice(-1)[0]} ${hit ? 'cache' : 'blob'}`);
  if (hit) return route.fulfill({ body: hit, headers: { 'access-control-allow-origin': '*', 'content-type': TYPES[url.pathname.split('.').pop()] ?? 'application/octet-stream' } });
  const r = await route.fetch({ timeout: 0 }).catch(() => null);
  if (!r) return route.abort();
  if (r.ok()) await writeFile(file, await r.body());
  served[served.length - 1] += ` ${r.status()}`;
  return route.fulfill({ response: r });
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'],
});
const errors = [];
// close our own browser before any outer deadline can orphan it
const LIMIT = Number(process.env.LIMIT_S || 100) * 1000;
const guard = setTimeout(async () => {
  console.log(`stopping at the ${LIMIT / 1000} s limit`);
  if (errors.length) console.log([...new Set(errors)].slice(0, 30).join('\n'));
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);
try {
  for (const size of sizes.length ? sizes : ['desktop']) {
    const v = VIEW[size];
    const ctx = await browser.newContext({ viewport: v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch });
    await ctx.route('https://*.public.blob.vercel-storage.com/**', blob);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${size}] ${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`[${size}] pageerror: ${e.message}`));
    const list = views.length ? views : ['forks'];
    for (const variant of variants) {
      const t0 = Date.now(), tag = variant ? `-${variant.replace(/[=&]/g, '-')}` : '';
      await page.goto(`${BASE}/play?view=${list[0]}&tier=${v.tier}&ui=0${backend}${variant ? `&${variant}` : ''}`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__play, null, { timeout: 20000 });
      await page.evaluate(() => window.__play.ready);
      console.log(size, variant || 'plain', 'ready in', Date.now() - t0, 'ms');
      for (const id of list) {
        await page.evaluate((id) => window.__play.view(id), id);
        await page.screenshot({ path: path.join(OUT, `play-${id}-${size}${tag}.png`) });
        console.log(size, id, JSON.stringify(await page.evaluate(() => window.__play.info())));
      }
    }
    await page.evaluate(() => document.documentElement.classList.remove('noui'));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT, `play-ui-${size}.png`) });
    await ctx.close();
  }
} finally {
  clearTimeout(guard);
  await browser.close();
  if (process.env.NET) console.log('blob files:\n' + [...new Set(served)].join('\n'));
  if (errors.length) console.log('console errors/warnings:\n' + [...new Set(errors)].slice(0, 40).join('\n'));
}
