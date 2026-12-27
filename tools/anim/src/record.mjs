// Records the proof video: the viewer's tour (every clip on a sample of foxes, then every bike) in headless Chromium,
// muted, to build/proof/anim-tour.mp4 (1280x720, H.264). Needs a dev server: `bun run dev` at the repo root.
// bun src/record.mjs [url] [--baked]   (default url http://localhost:5173)
// The browser runs muted and is closed by its PID before the script exits, whatever happens.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { BUILD } from './config.mjs';

const base = process.argv.slice(2).find((a) => /^https?:\/\//.test(a)) ?? 'http://localhost:5173';
const baked = process.argv.includes('--baked') ? '&baked=1' : '';
const out = path.join(BUILD, 'proof');
const raw = path.join(out, 'raw');
fs.rmSync(raw, { recursive: true, force: true });
fs.mkdirSync(raw, { recursive: true });

const server = await chromium.launchServer({ headless: true, args: ['--mute-audio', '--autoplay-policy=user-gesture-required'] });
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
  await page.waitForFunction(() => document.title === 'tour done', null, { timeout: 15 * 60e3, polling: 1000 });
  await page.waitForTimeout(800);
  await ctx.close();
  await browser.close();
} finally {
  await server.close().catch(() => {});
  kill();
}
const webm = fs.readdirSync(raw).find((f) => f.endsWith('.webm'));
if (!webm) throw new Error('no video recorded');
const mp4 = path.join(out, 'anim-tour.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(raw, webm), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', '-an', mp4]);
console.log(`${path.relative(process.cwd(), mp4)}: ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
