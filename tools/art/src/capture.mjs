// Proof screenshots of /lab/art: every corner in every style, at desktop and phone size, from one muted headless
// Chromium (playwright-core with its cached browser). Needs a running dev server or preview (BASE).
// Usage: BASE=http://localhost:5199 OUT=/scratch/shots node src/capture.mjs [desktop|phone] [district:style ...]
// Stills only: no timing, no frame-rate measurement (that is a separate, heavy job).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5199';
const OUT = process.env.OUT || path.join(process.cwd(), 'shots');
const args = process.argv.slice(2);
const sizes = args.filter((a) => a === 'desktop' || a === 'phone');
const combos = args.filter((a) => a.includes(':')).map((a) => a.split(':'));
const ALL = ['saltmarsh', 'millrace', 'drywash'].flatMap((d) => ['grit', 'ink', 'toy'].map((s) => [d, s]));
const VIEW = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, tier: 'desktop' },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, tier: 'phone', isMobile: true, hasTouch: true },
};
const shot = process.env.SHOT || 'hero';
const ride = process.env.RIDE; // default: each shot's own rider point
const backend = process.env.BACKEND ? `&backend=${process.env.BACKEND}` : '';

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
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);
try {
  for (const size of sizes.length ? sizes : ['desktop', 'phone']) {
    const v = VIEW[size];
    const ctx = await browser.newContext({ viewport: v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${size}] ${m.type()}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`[${size}] pageerror: ${e.message}`));
    const [d0, s0] = (combos[0] ?? ALL[0]);
    await page.goto(`${BASE}/lab/art?district=${d0}&style=${s0}&tier=${v.tier}&ui=0&stills=1&shot=${shot}${backend}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__art, null, { timeout: 20000 });
    await page.evaluate(() => window.__art.ready);
    for (const [d, s] of combos.length ? combos : ALL) {
      const t = Date.now();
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
