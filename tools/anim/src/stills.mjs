// Proof stills: contact sheets that show every clip at its key frame, on both genders where the sample has both:
// the core set (idle, gaits, hits, knockdowns, get-ups), each weapon class (draw, guard, light, heavy, holster), every
// bike, and the riding extras (hop on and off, lean, tuck, brace, stand, look back, airborne, bail).
// Headless Chromium (CHROMIUM_PATH=<binary> to use an installed one), muted, closed by its PID before the script exits. Needs the dev server and a local bake:
//   bun src/bake.mjs && bun src/publish.mjs --local, then `bun run dev` at the repo root
// bun src/stills.mjs [url]   (default http://localhost:5173) -> build/proof/stills/*.png
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { BUILD } from './config.mjs';

const base = process.argv.slice(2).find((a) => /^https?:\/\//.test(a)) ?? 'http://localhost:5173';
const out = path.join(BUILD, 'proof', 'stills');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// The weapon classes and a female and a male fox carrying each (the viewer's default sample; the sample has no female
// with a heavy weapon).
const CLASSES = { unarmed: [3, 2, 6], bat: [9, 40], blade: [21, 4], heavy: [10], dual: [23, 74], polearm: [1, 18], rifle: [11, 114] };

// Each sheet runs in the page: `v` is the viewer (mockups/anim/main.ts, window.viewer).
const SHEETS = [
  ['01-core', [1, 4], `async (v) => {
    const front = [3.6, 1.3, 3.2], side = [4.4, 1.0, 0.6], at = [0, 0.75, 0], low = [0, 0.45, 0];
    await v.cells([
      ['idle', () => v.pose('idle', 1), front, at],
      ['walk 0.56 m/s', () => v.pose('loco', 1.3, 0.56), side, at],
      ['jog 3.1 m/s', () => v.pose('loco', 1.2, 3.1), side, at],
      ['run 4.75 m/s', () => v.pose('loco', 1.15, 4.75), side, at],
      ['hit_front', () => v.pose('hit_front', 0.15), side, at],
      ['hit_back', () => v.pose('hit_back', 0.1), side, at],
      ['knockdown_back (falling)', () => v.pose('knockdown_back', 0.35), side, low],
      ['knockdown_back (down)', () => v.pose('knockdown_back', 0.83), side, low],
      ['knockdown_front (falling)', () => v.pose('knockdown_front', 0.66), side, low],
      ['knockdown_front (down)', () => v.pose('knockdown_front', 1.35), side, low],
      ['getup_back', () => v.pose('getup_back', 0.9), side, low],
      ['getup_front', () => v.pose('getup_front', 0.95), side, low],
    ], 4);
  }`],
  ...Object.entries(CLASSES).map(([cls, ids], i) => [`${String(i + 2).padStart(2, '0')}-${cls}`, ids, `async (v) => {
    const cam = [3.0, 1.3, 2.6], at = [0, 0.85, 0];
    const ev = (n, e, d) => v.lib.meta(n)?.events?.find((x) => x.name === e)?.t ?? d;
    const fresh = async () => { await v.spawn(${JSON.stringify(ids)}); v.freeze(true); };
    const drawAt = async (t) => { await fresh(); for (const a of v.actors()) void a.weapon.draw(); await v.run(t); };
    const holsterAt = async (t) => { await v.swing(null, 0.3); for (const a of v.actors()) void a.weapon.holster(); await v.run(t); };
    await fresh();
    const armed = ${cls !== 'unarmed'}; // fists: no draw or holster
    await v.cells([
      ...(armed ? [['${cls}_draw', () => drawAt(ev('${cls}_draw', 'grab', 0.3) + 0.12), cam, at]] : []),
      ['${cls}_idle (guard)', () => v.swing(null, 0.6), cam, at],
      ['${cls}_light (hit frame)', () => v.swing('light', ev('${cls}_light', 'impact', 0.25)), cam, at],
      ['${cls}_heavy (wind-up)', () => v.swing('heavy', Math.max(0.05, ev('${cls}_heavy', 'impact', 0.5) - 0.22)), cam, at],
      ['${cls}_heavy (hit frame)', () => v.swing('heavy', ev('${cls}_heavy', 'impact', 0.5)), cam, at],
      ...(armed ? [['${cls}_holster', () => holsterAt(0.25), cam, at]] : []),
    ], armed ? 3 : 2);
  }`]),
  ['09-bikes', [4], `async (v) => {
    const cam = [3.3, 1.2, 0.7], at = [0, 0.85, 0.05];
    const bikes = ['champ', 'chopper', 'dirt_bike', 'hog', 'hover_bike', 'lowrider', 'ninja', 'scrambler', 'steampunk', 'tron', 'vespa'];
    await v.cells([
      ...bikes.map((b) => [b, () => v.rideShot(b), cam, at]),
      ['ninja, steering right', () => v.rideShot('ninja', { steer: -0.35, speed: 8 }), [1.9, 1.7, 2.6], at],
    ], 4);
  }`],
  ['10-riding', [1], `async (v) => {
    const side = [3.3, 1.2, 0.7], front = [1.4, 1.4, 3.1], at = [0, 0.85, 0.05];
    const clear = () => v.actors().forEach((a) => a.anim.additive('ride_look_back_L', 0, 0));
    await v.cells([
      ['hop_on (swing over)', () => v.hopShot('dirt_bike', 0.45), [2.6, 1.3, 2.4], [0.2, 0.8, 0]],
      ['hop_off (stepping down)', () => v.hopShot('ninja', 0.75, 'off'), [2.6, 1.3, 2.4], [0.3, 0.8, 0]],
      ['ride_lean_L', () => v.rideShot('ninja', { lean: 0.6, speed: 12 }), front, at],
      ['ride_lean_R', () => v.rideShot('ninja', { lean: -0.6, speed: 12 }), front, at],
      ['ride_tuck (flat out)', () => v.rideShot('ninja', { speed: 28, throttle: 1 }), side, at],
      ['ride_brace (braking)', () => v.rideShot('hog', { brake: 1, speed: 10 }), side, at],
      ['ride_stand (rough ground)', () => v.rideShot('dirt_bike', { rough: 1, speed: 10 }), side, at],
      ['ride_look_back_L', async () => { await v.rideShot('chopper'); for (const a of v.actors()) a.anim.additive('ride_look_back_L', 1, 0); await v.run(0.2); }, front, at],
      ['airborne', async () => { clear(); await v.rideShot('dirt_bike', { airborne: true, speed: 14 }); }, side, at],
      ['bail', async () => { clear(); await v.rideShot('scrambler'); for (const a of v.actors()) a.ride.bail(); await v.run(0.35); }, side, [0, 0.9, 0.05]],
    ], 4);
  }`],
];

const server = await chromium.launchServer({ headless: true, ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }), args: ['--mute-audio', '--autoplay-policy=user-gesture-required', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const pid = server.process().pid;
const kill = () => {
  try { process.kill(pid, 'SIGTERM'); } catch { return; }
  setTimeout(() => { try { process.kill(pid, 'SIGKILL'); } catch {} }, 3000).unref();
};
process.on('exit', kill);
try {
  const browser = await chromium.connect(server.wsEndpoint());
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => m.type() === 'error' && console.log('page error:', m.text()));
  page.on('pageerror', (e) => console.log('page error:', e.message));
  for (const [name, foxes, fn] of SHEETS) {
    await page.goto(`${base}/mockups/anim/index.html?baked=local&foxes=${foxes.join(',')}`);
    await page.waitForFunction(() => window.viewer?.actors().length > 0, null, { timeout: 120e3 });
    await page.evaluate(`(${fn})(window.viewer)`);
    await page.locator('#sheet').screenshot({ path: path.join(out, `${name}.png`) });
    console.log(`${name}.png`);
  }
  await browser.close();
} finally {
  await server.close().catch(() => {});
  kill();
}
console.log(`${path.relative(process.cwd(), out)}: ${fs.readdirSync(out).length} sheets`);
