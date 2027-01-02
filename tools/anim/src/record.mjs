// Records the proof video: the viewer's tour (every clip on a sample of foxes, then every bike) in headless Chromium,
// muted, to build/proof/anim-tour.mp4 (1280x720, H.264). Needs a dev server: `bun run dev` at the repo root.
// bun src/record.mjs [url] [--baked | --local]   (default url http://localhost:5173; --baked: the uploaded library,
// --local: the local bake, after `bun src/publish.mjs --local`)
// CHROMIUM_PATH=<binary> uses an installed Chromium instead of the one this playwright-core version expects.
// The browser runs muted and is closed by its PID before the script exits, whatever happens.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { BUILD } from './config.mjs';

const base = process.argv.slice(2).find((a) => /^https?:\/\//.test(a)) ?? 'http://localhost:5173';
const baked = process.argv.includes('--local') ? '&baked=local' : process.argv.includes('--baked') ? '&baked=1' : '';
const out = path.join(BUILD, 'proof');
const raw = path.join(out, 'raw');
const mp4 = path.join(out, 'anim-tour.mp4');
// the last video goes first: a run that is ended halfway leaves none, never an old or a cut one
for (const f of [raw, mp4]) fs.rmSync(f, { recursive: true, force: true });
fs.mkdirSync(raw, { recursive: true });

const server = await chromium.launchServer({ headless: true, ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }), args: ['--mute-audio', '--autoplay-policy=user-gesture-required', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const pid = server.process().pid;
const kill = () => {
  try { process.kill(pid, 'SIGTERM'); } catch { return; }
  setTimeout(() => { try { process.kill(pid, 'SIGKILL'); } catch {} }, 3000).unref();
};
process.on('exit', kill);
try {
  const browser = await chromium.connect(server.wsEndpoint());
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: raw, size: { width: 1280, height: 720 } } });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log('page error:', m.text()));
  await page.goto(`${base}/mockups/anim/index.html?tour=1${baked}`);
  // the tour's progress every 10 s (the HUD's first line), so a stall shows where it is
  for (const t0 = Date.now(); (await page.title()) !== 'tour done'; await page.waitForTimeout(10e3)) {
    // it takes about 2 minutes; the limit leaves time to encode within proof.sh's deadline for the step
    if (Date.now() - t0 > 8 * 60e3) throw new Error('the tour did not finish in 8 minutes');
    console.log(`${Math.round((Date.now() - t0) / 1000)} s: ${await page.evaluate(() => document.getElementById('hud')?.textContent?.split('\n')[0] ?? '')}`);
  }
  await page.waitForTimeout(800);
  const video = page.video(); // recorded by the browser server: copied out once the context closes
  await ctx.close();
  await video.saveAs(path.join(raw, 'tour.webm'));
  await browser.close();
} finally {
  await server.close().catch(() => {});
  kill();
}
const webm = fs.readdirSync(raw).find((f) => f.endsWith('.webm'));
if (!webm) throw new Error('no video recorded');
const encoded = path.join(raw, 'tour.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(raw, webm), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', '-an', encoded]);
fs.renameSync(encoded, mp4);
fs.rmSync(raw, { recursive: true, force: true });
console.log(`${path.relative(process.cwd(), mp4)}: ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
