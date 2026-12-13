// Proof screenshots of /lab/art: every corner in every style, at desktop and phone size, from one muted headless
// Chromium (playwright-core with its cached browser). Needs a running dev server or preview (BASE).
// Usage: BASE=http://localhost:5199 OUT=/scratch/shots node src/capture.mjs [desktop|phone] [district:style ...]
// Stills only: no timing, no frame-rate measurement (that is a separate, heavy job).
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5199';
const OUT = process.env.OUT || path.join(process.cwd(), 'shots');
const args = process.argv.slice(2);
const sizes = args.filter((a) => a === 'desktop' || a === 'phone');
// district:style, or district:style:shot to take that combo's other shot (e.g. millrace:grit:wide)
const combos = args.filter((a) => a.includes(':')).map((a) => a.split(':'));
const ALL = ['saltmarsh', 'millrace', 'drywash', 'forks', 'docks', 'causeway', 'ironbridge', 'pineridge', 'route9', 'oldmine'].flatMap((d) => ['grit', 'sunlit', 'toy', 'ink'].map((s) => [d, s]));
const VIEW = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, tier: 'desktop' },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, tier: 'phone', isMobile: true, hasTouch: true },
};
const defaultShot = process.env.SHOT || 'hero';
const ride = process.env.RIDE; // default: each shot's own rider point
const backend = process.env.BACKEND ? `&backend=${process.env.BACKEND}` : '';
// Blob files: served from the local build of the art (checked against the hash in their name), else from a disk
// cache that keeps every file one run downloaded, so a slow network doesn't stall each run on the same bytes
const LOCAL_ART = process.env.LOCAL_ART; // tools/art build output, e.g. $ASSETS/out
const CACHE = process.env.CACHE || path.join(OUT, '..', 'blob-cache');
await mkdir(CACHE, { recursive: true });
const sha = (b) => createHash('sha256').update(b).digest('hex');
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary', hdr: 'application/octet-stream', json: 'application/json' };
const headersFor = (u) => ({ 'access-control-allow-origin': '*', 'content-type': TYPES[u.pathname.split('.').pop()] ?? 'application/octet-stream' });
async function blob(route) {
  const url = new URL(route.request().url());
  const m = LOCAL_ART && url.pathname.match(/^\/art\/(.+)\.([0-9a-f]{12})\.(\w+)$/);
  if (m) {
    const body = await readFile(path.join(LOCAL_ART, `${m[1]}.${m[3]}`)).catch(() => null);
    if (body && sha(body).startsWith(m[2])) return route.fulfill({ body, headers: headersFor(url) });
  }
  const file = path.join(CACHE, sha(url.href));
  const hit = await readFile(file).catch(() => null);
  if (hit) return route.fulfill({ body: hit, headers: headersFor(url) });
  const r = await route.fetch({ timeout: 0 }).catch(() => null);
  if (!r) return route.abort();
  if (r.ok()) await writeFile(file, await r.body());
  return route.fulfill({ response: r });
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'],
});
const errors = [];
let current = null; // the open page, for a state dump at the time limit
// close our own browser before any outer deadline can orphan it
const LIMIT = Number(process.env.LIMIT_S || 100) * 1000;
const guard = setTimeout(async () => {
  console.log(`stopping at the ${LIMIT / 1000} s limit`);
  if (current) {
    const state = await Promise.race([
      current.evaluate(() => ({
        loading: document.querySelector('.art-loading')?.textContent, hidden: document.querySelector('.art-loading')?.hidden,
        card: document.querySelector('.art-card')?.textContent?.slice(0, 200), art: !!window.__art, gpu: !!navigator.gpu,
      })).catch((e) => String(e)),
      new Promise((r) => setTimeout(() => r('page unresponsive'), 3000)),
    ]);
    console.log('page state', JSON.stringify(state));
  }
  if (errors.length) console.log('console errors/warnings:\n' + [...new Set(errors)].slice(0, 40).join('\n'));
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);
try {
  for (const size of sizes.length ? sizes : ['desktop', 'phone']) {
    const v = VIEW[size];
    const ctx = await browser.newContext({ viewport: v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch });
    await ctx.route('https://*.public.blob.vercel-storage.com/**', blob);
    const page = await ctx.newPage();
    current = page;
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.text().includes('[vite]')) errors.push(`[${size}] ${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`[${size}] pageerror: ${e.message}`));
    const [d0, s0] = (combos[0] ?? ALL[0]);
    await page.goto(`${BASE}/lab/art?district=${d0}&style=${s0}&tier=${v.tier}&ui=0&stills=1&shot=${defaultShot}${backend}`, { waitUntil: 'load' });
    console.log('loaded');
    await page.waitForFunction(() => window.__art, null, { timeout: 20000 });
    console.log('hook up');
    await page.evaluate(() => window.__art.ready);
    console.log('ready');
    for (const [d, s, own] of combos.length ? combos : ALL) {
      const shot = own || defaultShot;
      const t = Date.now();
      console.log('building', size, d, s);
      await page.evaluate(([d, s, shot, ride]) => window.__art.show(d, s, shot, ride === undefined ? undefined : Number(ride)), [d, s, shot, ride]);
      const file = path.join(OUT, `${d}-${s}-${size}${shot === 'hero' ? '' : '-' + shot}.png`);
      await page.screenshot({ path: file });
      const info = await page.evaluate(() => window.__art.info());
      console.log(size, d, s, `${Date.now() - t} ms`, JSON.stringify(info));
    }
    // the last scene again with the page's own controls showing
    await page.evaluate(() => document.documentElement.classList.remove('noui'));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, `ui-${size}.png`) });
    await ctx.close();
  }
} finally {
  clearTimeout(guard);
  await browser.close();
  if (errors.length) console.log('console errors/warnings:\n' + [...new Set(errors)].slice(0, 40).join('\n'));
}
