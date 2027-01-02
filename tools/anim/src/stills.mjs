// Proof stills: contact sheets that show every clip at its key frame, on both genders where the sample has both:
// the core set (idle, gaits, hits, knockdowns, get-ups), each weapon class (draw, guard, light, heavy, holster), every
// bike, the riding extras (hop on and off, lean, tuck and stand beside the seat they change, brace, look back, airborne,
// bail), and a close-up of the hand on the handle for every armed Back part.
// Headless Chromium (CHROMIUM_PATH=<binary> to use an installed one), muted, closed by its PID before the script exits. Needs the dev server and a local bake:
//   bun src/bake.mjs && bun src/publish.mjs --local, then `bun run dev` at the repo root
// bun src/stills.mjs [url]   (default http://localhost:5173) -> build/proof/stills/*.png
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { BUILD } from './config.mjs';

const base = process.argv.slice(2).find((a) => /^https?:\/\//.test(a)) ?? 'http://localhost:5173';
// shot into stills.part, renamed once every sheet is there: a run that is ended halfway leaves no build/proof/stills
const out = path.join(BUILD, 'proof', 'stills'), part = `${out}.part`;
for (const d of [out, part]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(part, { recursive: true });

// The weapon classes and a female and a male fox carrying each (the viewer's default sample; the sample has no female
// with a heavy weapon).
const CLASSES = { unarmed: [3, 2, 6], bat: [9, 40], blade: [21, 4], heavy: [10], dual: [23, 74], polearm: [1, 18], rifle: [11, 114] };

// Every armed Back part and a fox wearing it (one close-up each, the hand on the handle).
const PARTS = {
  F_Back_Baseball_Bat: 19, F_Back_Blue_Flag: 57, F_Back_Hockey_Stick: 29, F_Back_Lightsabers: 23, F_Back_Machete: 21, F_Back_Nail_Bat: 9,
  F_Back_Rifle: 11, F_Back_Samurai_Swords: 83, F_Back_Scythe: 75, F_Back_Trident: 1, F_Back_White_Flag: 73,
  M_Back_Baseball_Bat: 48, M_Back_Big_Sword: 10, M_Back_Blue_Flag: 18, M_Back_Hockey_Stick: 50, M_Back_Lightsabers: 74, M_Back_Machete: 4,
  M_Back_Nail_Bat: 40, M_Back_Rifle: 114, M_Back_Scythe: 72, M_Back_White_Flag: 26,
};

// Cameras: { fit: direction } frames the foxes (weapons and bikes included) from that side and fills the cell
// (mockups/anim/main.ts frameActors). The foxes face +Z; +X is their left.
const FRONT = { fit: [0.75, 0.32, 1] }, SIDE = { fit: [1, 0.22, 0.25] }, LOW_SIDE = { fit: [1, 0.45, 0.3] };

// Each sheet runs in the page: `v` is the viewer (mockups/anim/main.ts, window.viewer).
const SHEETS = [
  ['01-core', [1, 4], `async (v) => {
    const front = ${JSON.stringify(FRONT)}, side = ${JSON.stringify(SIDE)}, low = ${JSON.stringify(LOW_SIDE)};
    await v.cells([
      ['idle', () => v.pose('idle', 1), front],
      ['walk 0.56 m/s', () => v.pose('loco', 1.3, 0.56), side],
      ['jog 3.1 m/s', () => v.pose('loco', 1.2, 3.1), side],
      ['run 4.75 m/s', () => v.pose('loco', 1.15, 4.75), side],
      ['hit_front', () => v.pose('hit_front', 0.15), side],
      ['hit_back', () => v.pose('hit_back', 0.1), side],
      ['knockdown_back (falling)', () => v.pose('knockdown_back', 0.35), low],
      ['knockdown_back (down)', () => v.pose('knockdown_back', 0.83), low],
      ['knockdown_front (falling)', () => v.pose('knockdown_front', 0.66), low],
      ['knockdown_front (down)', () => v.pose('knockdown_front', 1.35), low],
      ['getup_back', () => v.pose('getup_back', 0.9), low],
      ['getup_front', () => v.pose('getup_front', 0.95), low],
    ], 4);
  }`],
  ...Object.entries(CLASSES).map(([cls, ids], i) => [`${String(i + 2).padStart(2, '0')}-${cls}`, ids, `async (v) => {
    const cam = ${JSON.stringify(FRONT)};
    const ev = (n, e, d) => v.lib.meta(n)?.events?.find((x) => x.name === e)?.t ?? d;
    const fresh = async () => { await v.spawn(${JSON.stringify(ids)}); v.freeze(true); };
    const drawAt = async (t) => { await fresh(); for (const a of v.actors()) void a.weapon.draw(); await v.run(t); };
    const holsterAt = async (t) => { await v.swing(null, 0.3); for (const a of v.actors()) void a.weapon.holster(); await v.run(t); };
    await fresh();
    const armed = ${cls !== 'unarmed'}; // fists: no draw or holster
    await v.cells([
      ...(armed ? [['${cls}_draw', () => drawAt(ev('${cls}_draw', 'grab', 0.3) + 0.12), cam]] : []),
      ['${cls}_idle (guard)', () => v.swing(null, 0.6), cam],
      ['${cls}_light (hit frame)', () => v.swing('light', ev('${cls}_light', 'impact', 0.25) + 0.04), cam],
      ['${cls}_heavy (wind-up)', () => v.swing('heavy', Math.max(0.05, ev('${cls}_heavy', 'impact', 0.5) - 0.22)), cam],
      ['${cls}_heavy (hit frame)', () => v.swing('heavy', ev('${cls}_heavy', 'impact', 0.5) + 0.04), cam],
      ...(armed ? [['${cls}_holster', () => holsterAt(0.25), cam]] : []),
    ], armed ? 3 : 2);
  }`]),
  ['09-bikes', [4], `async (v) => {
    const cam = { fit: [1, 0.3, 0.55] };
    const bikes = ['champ', 'chopper', 'dirt_bike', 'hog', 'hover_bike', 'lowrider', 'ninja', 'scrambler', 'steampunk', 'tron', 'vespa'];
    await v.cells([
      ...bikes.map((b) => [b, () => v.rideShot(b), cam]),
      ['ninja, steering right', () => v.rideShot('ninja', { steer: -0.35, speed: 8 }), { fit: [0.6, 0.6, 1] }],
    ], 4);
  }`],
  ['10-riding', [1], `async (v) => {
    const side = { fit: [1, 0.25, 0.3] }, front = { fit: [0.45, 0.3, 1] }, hop = { fit: [0.9, 0.35, 0.8] };
    const clear = () => v.actors().forEach((a) => a.anim.additive('ride_look_back_L', 0, 0));
    await v.cells([
      ['hop_on (swing over)', () => v.hopShot('dirt_bike', 0.45), hop],
      ['hop_off (stepping down)', () => v.hopShot('ninja', 0.75, 'off'), hop],
      ['ride_lean_L', () => v.rideShot('ninja', { lean: 0.6, speed: 12 }), front],
      ['ride_lean_R', () => v.rideShot('ninja', { lean: -0.6, speed: 12 }), front],
      ['ninja seated (cruising)', () => v.rideShot('ninja', { speed: 8 }), side],
      ['ride_tuck (flat out)', () => v.rideShot('ninja', { speed: 28, throttle: 1 }, 1.5), side],
      ['dirt_bike seated', () => v.rideShot('dirt_bike', { speed: 10 }), side],
      ['ride_stand (rough ground)', () => v.rideShot('dirt_bike', { rough: 1, speed: 10 }, 1.5), side],
      ['ride_brace (braking)', () => v.rideShot('hog', { brake: 1, speed: 10 }), side],
      ['ride_look_back_L', async () => { await v.rideShot('chopper'); for (const a of v.actors()) a.anim.additive('ride_look_back_L', 1, 0); await v.run(0.2); }, front],
      ['airborne', async () => { clear(); await v.rideShot('dirt_bike', { airborne: true, speed: 14 }); }, side],
      ['bail', async () => { clear(); await v.rideShot('scrambler'); for (const a of v.actors()) a.ride.bail(); await v.run(0.35); }, side],
    ], 4);
  }`],
  // one close-up per armed part: the guard, the camera on the holding hand from the front, a little to its side (a sleeve hides it from outside; a pair: each hand)
  ['11-handles', [1], `async (v) => {
    const parts = ${JSON.stringify(PARTS)}, pairs = ${JSON.stringify(Object.keys(PARTS).filter((k) => /Lightsabers|Samurai_Swords/.test(k)))};
    const T = v.camera.position.constructor;
    const close = (label, id, side) => [label, async () => {
      await v.spawn([id]); v.freeze(true);
      await v.swing(null, 0.6);
      const a = v.actors()[0];
      a.fox.updateMatrixWorld(true);
      const at = a.anim.bones[side + ' Hand'].getWorldPosition(new T());
      v.cam(at.clone().addScaledVector(new T(side === 'R' ? -0.4 : 0.4, 0.35, 1).normalize(), 0.5).toArray(), at.toArray());
    }];
    await v.cells(Object.entries(parts).flatMap(([slug, id]) => pairs.includes(slug)
      ? [close(slug + ' (right)', id, 'R'), close(slug + ' (left)', id, 'L')]
      : [close(slug, id, 'R')]), 6);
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
    await page.locator('#sheet').screenshot({ path: path.join(part, `${name}.png`) });
    console.log(`${name}.png`);
  }
  await browser.close();
} finally {
  await server.close().catch(() => {});
  kill();
}
fs.renameSync(part, out);
console.log(`${path.relative(process.cwd(), out)}: ${fs.readdirSync(out).length} sheets`);
