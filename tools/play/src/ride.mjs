// Rides the bikes of /play in one muted headless Chromium and checks what they do: gets on, pulls away, turns, brakes and
// gets off, from the keyboard, a gamepad (faked) or the HUD's touch controls (their events). Fails (exit 1) when a bike
// doesn't, or the page logs an error. Needs a running preview (BASE).
// Usage: BASE=http://localhost:5198 OUT=/scratch/rides bun src/ride.mjs <part ...>
//   keys[:bike,…]   desktop, keyboard (all 11 by default); the Champ also swaps its traits, riding and on foot
//   Every bike but the pad's also goes back on the road; hog, champ, pad and touch have a menu open and close mid-ride.
//   pad[:bike,…]    desktop, a gamepad (ninja)
//   touch[:bike,…]  the phone tier at phone size, touch (hog, hover_bike)
//   film[:bike]     one take for a PR: up Airstrip Road, off it into a cutting's wall, up, on again and back on the road (scrambler)
// Writes <part>-<bike>.png mid-turn, rides.json, and film-<bike>.mp4 (needs ffmpeg; no sound).
// CACHE=<dir>: capture.mjs's disk cache of the Blob art. LIMIT_S: closes the browser after this long.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:5198';
const OUT = process.env.OUT || path.join(process.cwd(), 'rides');
const CACHE = process.env.CACHE || path.join(OUT, '..', 'blob-cache');
const ALL = ['hog', 'champ', 'chopper', 'dirt_bike', 'hover_bike', 'lowrider', 'ninja', 'scrambler', 'steampunk', 'tron', 'vespa'];
const DEFAULT = { keys: ALL, pad: ['ninja'], touch: ['hog', 'hover_bike'], film: ['scrambler'] };
/** the keyboard's bikes that also get a menu in the middle of the ride; the pad and touch ones all do */
const MENU = ['hog', 'champ'];
const PAGE = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  film: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
};
await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary', hdr: 'application/octet-stream', json: 'application/json' };
async function blob(route) {
  const url = new URL(route.request().url()), file = path.join(CACHE, createHash('sha256').update(url.href).digest('hex'));
  const hit = await readFile(file).catch(() => null);
  if (hit) return route.fulfill({ body: hit, headers: { 'access-control-allow-origin': '*', 'content-type': TYPES[url.pathname.split('.').pop()] ?? 'application/octet-stream' } });
  const r = await route.fetch({ timeout: 0 }).catch(() => null);
  if (!r) return route.abort();
  if (r.ok()) await writeFile(file, await r.body());
  return route.fulfill({ response: r });
}

const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'],
});
const results = [];
const save = () => writeFile(path.join(OUT, 'rides.json'), JSON.stringify(results, null, 1));
// close our own browser before any outer deadline can orphan it
const LIMIT = Number(process.env.LIMIT_S || 1200) * 1000;
const guard = setTimeout(async () => {
  console.log(`stopping at the ${LIMIT / 1000} s limit`);
  await save();
  await browser.close().catch(() => {});
  process.exit(2);
}, LIMIT);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** the same hands on each kind of control: gas, brake, left, right are held or let go; hop and traits are pressed once */
function hands(page, kind) {
  const held = new Set();
  const KEY = { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft' }, TAP = { hop: 'KeyE', traits: 'KeyT', recover: 'Backspace' };
  const TOUCH = { gas: 'gas', brake: 'brake', left: 'l', right: 'r' };
  const send = (detail) => page.evaluate((d) => document.querySelector('.play-hud').dispatchEvent(new CustomEvent('ride-control', { detail: d, bubbles: true })), detail);
  const pad = (f, ...a) => page.evaluate(([f, a]) => window.__pad[f](...a), [f, a]);
  const set = {
    keys: (k, on) => (on ? page.keyboard.down(KEY[k]) : page.keyboard.up(KEY[k])),
    touch: (k, on) => send({ control: TOUCH[k], down: on }),
    pad: (k, on) => (k === 'gas' ? pad('button', 7, Number(on)) : k === 'brake' ? pad('button', 6, Number(on)) : pad('axis', 0, on ? (k === 'left' ? -1 : 1) : 0)),
  }[kind];
  // a button goes down and up; a tap on the HUD is one event
  const press = {
    keys: (k, on) => (on ? page.keyboard.down(TAP[k]) : page.keyboard.up(TAP[k])),
    touch: (k, on) => on && send({ tap: k }),
    pad: (k, on) => pad('button', k === 'hop' ? 3 : 10, Number(on)),
  }[kind];
  return {
    press,
    async tap(k) { await press(k, true); await sleep(kind === 'pad' ? 120 : 60); await press(k, false); },
    /** what the HUD sends as one of its screens opens or closes */
    menu: (open) => send({ menu: open }),
    /** holds these and lets go of everything else */
    async hold(...want) {
      for (const k of [...held]) if (!want.includes(k)) { held.delete(k); await set(k, false); }
      for (const k of want) if (!held.has(k)) { held.add(k); await set(k, true); }
    },
  };
}

async function open(size, bike, query = '') {
  const ctx = await browser.newContext(PAGE[size]), errors = [];
  await ctx.route('https://*.public.blob.vercel-storage.com/**', blob);
  // a gamepad the page can read, with nothing pressed
  await ctx.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes = [0, 0, 0, 0];
    window.__pad = { on: false, button(n, value) { buttons[n] = { pressed: value > 0.5, value }; this.on = true; }, axis(n, v) { axes[n] = v; this.on = true; } };
    navigator.getGamepads = () => (window.__pad.on ? [{ connected: true, mapping: 'standard', axes, buttons }] : []);
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now();
  await page.goto(`${BASE}/play/?ride=${bike}&view=forks&tier=${size === 'phone' ? 'phone' : 'desktop'}&ui=0${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__play, null, { timeout: 30000 });
  await page.evaluate(() => window.__play.ready);
  await page.waitForFunction(() => window.__ride, null, { timeout: 10000 });
  return { ctx, page, errors, loadS: (Date.now() - t0) / 1000, now: () => page.evaluate(() => window.__ride()) };
}

/** waits until `ok(now)`, doing `each(now)` meanwhile; null when it takes longer than `s` seconds */
async function until(now, s, ok, each) {
  for (const t0 = Date.now(); Date.now() - t0 < s * 1000;) {
    const n = await now();
    if (ok(n)) return n;
    if (each) await each(n);
    await sleep(40);
  }
  return null;
}

async function check(part, size, kind, bike) {
  const { ctx, page, errors, loadS, now } = await open(size, bike), h = hands(page, kind), fails = [], seen = {};
  const must = (what, ok) => { if (!ok) fails.push(what); return ok; };
  try {
    const parked = await now();
    must('stands on the road', Math.abs(parked.bike[1] - parked.ground) < 0.3);
    await h.tap('hop');
    if (must('gets on', await until(now, 8, (n) => n.mode === 'riding'))) {
      await h.hold('gas');
      const t0 = Date.now();
      await until(now, 5, (n) => n.speed > 20);
      const fast = await now();
      seen.kmh = Math.round(fast.speed * 3.6);
      seen.after = +((Date.now() - t0) / 1000).toFixed(1);
      must('pulls away', fast.speed > 4 && Math.hypot(fast.bike[0] - parked.bike[0], fast.bike[2] - parked.bike[2]) > 8);
      if (bike === 'champ' && kind !== 'touch') {
        await h.tap('traits');
        await sleep(400);
        const other = await now();
        must('swaps its traits at speed', other.variant === 'traited' && other.mode === 'riding' && other.speed > fast.speed * 0.7);
      }
      if (MENU.includes(bike) || kind !== 'keys') {
        // a menu over the ride, the throttle still down: it rolls on, and a button held as the menu closes is not a press
        const from = await now();
        await h.menu(true);
        await h.press('hop', true);
        await sleep(1000);
        const rolled = await now();
        await h.menu(false);
        await sleep(500);
        must('rolls on behind a menu', rolled.mode === 'riding' && rolled.speed < from.speed + 3 && rolled.speed > from.speed - 5);
        must('takes no press from the menu', (await now()).mode === 'riding');
        await h.press('hop', false);
        await h.hold();
        await h.hold('gas');
        await sleep(800);
        fast.yaw = (await now()).yaw;
      }
      await h.hold('left');
      await sleep(700);
      await page.screenshot({ path: path.join(OUT, `${part}-${bike}.png`) });
      const turned = await now();
      seen.turned = +(wrap(turned.yaw - fast.yaw) * 180 / Math.PI).toFixed(0);
      must('turns left', wrap(turned.yaw - fast.yaw) > 0.03);
      await h.hold('brake');
      must('stops', await until(now, 10, (n) => Math.abs(n.speed) < 1));
      await h.hold();
      const still = await now();
      must('keeps its wheels on the ground', Math.abs(still.bike[1] - still.ground) < 0.6);
      if (kind !== 'pad') {
        const url = page.url();
        await h.tap('recover');
        await sleep(700);
        const back = await now();
        must('goes back on the road, on the same page', page.url() === url && back.mode === 'riding' && Math.hypot(back.bike[0] - still.bike[0], back.bike[2] - still.bike[2]) > 0.5 && Math.abs(back.bike[1] - back.ground) < 0.6);
      }
      await h.tap('hop');
      must('gets off', await until(now, 6, (n) => n.mode === 'foot'));
      const off = await now();
      if (bike === 'champ' && kind !== 'touch') {
        await h.tap('traits');
        await sleep(300);
        await h.hold('gas');
        await sleep(1500);
        await h.hold();
        const walked = await now();
        must('swaps back on foot, and walks on', walked.variant === 'base' && walked.mode === 'foot' && Math.hypot(walked.fox[0] - off.fox[0], walked.fox[2] - off.fox[2]) > 0.8);
      }
    }
  } catch (e) { fails.push(String(e.message ?? e).split('\n')[0]); }
  if (errors.length) fails.push(...new Set(errors.map((e) => `page error: ${e}`)));
  await ctx.close();
  results.push({ part, bike, ok: !fails.length, loadS: +loadS.toFixed(1), ...seen, fails });
  console.log(`${fails.length ? 'FAIL' : 'ok  '} ${part} ${bike} · ready in ${loadS.toFixed(0)} s · ${JSON.stringify(seen)}${fails.length ? `\n     ${fails.join('\n     ')}` : ''}`);
}

/** one take: road, dirt, crash, up, on again, back on the road. Recorded off the canvas, so nothing slows the ride down */
async function film(bike) {
  // Up Airstrip Road at a set speed, off it into a wall of its cutting, and on along the road. The wall rises 4-6 m in
  // 4 m (54°): the nose nearly always meets it before the tyre can roll up it. About 1 try in 20 glances off and fails
  // below (measured on the game's physics): take it again.
  // INTO is behind the wall, so it is never passed.
  const INTO = [2097, 694], TURN = 760, SPEED = 24, { ctx, page, errors, now } = await open('film', bike, '&at=2176,856,205'), h = hands(page, 'keys'), fails = [];
  const raw = path.join(OUT, `film-${bike}.webm`), mp4 = path.join(OUT, `film-${bike}.mp4`), beats = {};
  let writing = Promise.resolve();
  await rm(raw, { force: true });
  await page.exposeFunction('__chunk', (b64) => (writing = writing.then(() => appendFile(raw, Buffer.from(b64, 'base64')))));
  await page.evaluate(() => {
    const rec = new MediaRecorder(document.querySelector('canvas').captureStream(60), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 14e6 });
    let sent = Promise.resolve();
    rec.ondataavailable = (e) => { sent = sent.then(async () => {
      const b = new Uint8Array(await e.data.arrayBuffer());
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      await window.__chunk(btoa(s));
    }); };
    window.__stop = () => new Promise((done) => { rec.onstop = () => sent.then(done); rec.stop(); });
    rec.start(500);
  });
  const t0 = Date.now(), beat = (k) => { beats[k] = +((Date.now() - t0) / 1000).toFixed(1); };
  // leans on the bars toward a heading, with the throttle up to a speed
  const steer = (n, to, top) => {
    const err = wrap(to - n.yaw), want = [];
    if (Math.abs(err) > 0.6 && n.speed > 14) want.push('brake'); else if (n.speed < top) want.push('gas');
    if (err > 0.06) want.push('left'); else if (err < -0.06) want.push('right');
    return h.hold(...want);
  };
  const into = (n) => Math.atan2(INTO[0] - n.bike[0], INTO[1] - n.bike[2]);
  const ROAD = [[2182, 874], [2150, 800], [2130, 768], [2106, 735], [2060, 686], [2004, 635], [1961, 598]];
  /** along the road, in its right lane: toward a spot on it 14 m ahead */
  const along = ({ bike: [x, , z] }) => {
    let best = Infinity, to = 0;
    ROAD.slice(1).forEach(([bx, bz], k) => {
      const [ax, az] = ROAD[k], L = Math.hypot(bx - ax, bz - az), u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L ** 2));
      const d = Math.hypot(ax + (bx - ax) * u - x, az + (bz - az) * u - z), t = u + 14 / L, f = [(bx - ax) / L, (bz - az) / L], lane = 1.6;
      if (d < best) { best = d; to = Math.atan2(ax + (bx - ax) * t - f[1] * lane - x, az + (bz - az) * t + f[0] * lane - z); }
    });
    return to;
  };
  try {
    await sleep(700);
    await h.tap('hop');
    if (!(await until(now, 8, (n) => n.mode === 'riding'))) throw new Error('did not get on');
    beat('road');
    if (!(await until(now, 16, (n) => n.bike[2] < TURN, (n) => steer(n, along(n), SPEED)))) throw new Error('did not get up the road');
    beat('dirt');
    const off = (await now()).speed;
    if (off < SPEED - 3) throw new Error(`left the road at ${off.toFixed(1)} m/s, too slow to be sure of a crash`);
    if (!(await until(now, 14, (n) => n.mode !== 'riding', (n) => steer(n, into(n), SPEED)))) throw new Error('did not crash into the wall');
    beat('crash');
    await h.hold();
    if (!(await until(now, 12, (n) => n.mode === 'foot'))) throw new Error('did not get up');
    beat('up');
    // walks to the bike as the camera sees it, and gets on
    const near = (n) => Math.hypot(n.bike[0] - n.fox[0], n.bike[2] - n.fox[2]);
    await until(now, 12, (n) => near(n) < 2.2, (n) => {
      const a = wrap(Math.atan2(n.bike[0] - n.fox[0], n.bike[2] - n.fox[2]) - n.view), want = near(n) > 5 ? ['run'] : [];
      if (Math.cos(a) > 0.38) want.push('gas'); else if (Math.cos(a) < -0.38) want.push('brake');
      if (Math.sin(a) > 0.38) want.push('left'); else if (Math.sin(a) < -0.38) want.push('right');
      return h.hold(...want);
    });
    await h.hold();
    await h.tap('hop');
    if (!(await until(now, 10, (n) => n.mode === 'riding'))) throw new Error('did not get back on');
    beat('on');
    // it stands nose to the wall, and nothing rides backward: back on the road
    await sleep(900);
    await h.tap('recover');
    beat('back');
    await sleep(600);
    await until(now, 6, () => false, (n) => steer(n, along(n), 18));
    const end = await now();
    if (end.mode !== 'riding' || end.speed < 4) throw new Error('did not ride on');
    beat('end');
  } catch (e) { fails.push(String(e.message ?? e).split('\n')[0], `at ${JSON.stringify(await now().catch(() => null))}`); }
  await h.hold().catch(() => {});
  await page.evaluate(() => window.__stop()).catch((e) => fails.push(`recorder: ${e.message}`));
  await writing;
  if (errors.length) fails.push(...new Set(errors.map((e) => `page error: ${e}`)));
  await ctx.close();
  // under 10 MB, so GitHub takes it as it is
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-an', '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-maxrate', '1700k', '-bufsize', '3400k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { timeout: 180000 });
    await rm(raw);
  } catch (e) { fails.push(`ffmpeg: ${String(e.message).split('\n')[0]} (${raw} is kept)`); }
  results.push({ part: 'film', bike, ok: !fails.length, beats, fails });
  console.log(`${fails.length ? 'FAIL' : 'ok  '} film ${bike} · ${JSON.stringify(beats)}${fails.length ? `\n     ${fails.join('\n     ')}` : ''}`);
}

try {
  const parts = process.argv.slice(2);
  for (const arg of parts.length ? parts : ['keys', 'pad', 'touch']) {
    const [part, ids] = arg.split(':');
    if (!DEFAULT[part]) throw new Error(`no part ${part}: ${Object.keys(DEFAULT).join(', ')}`);
    for (const bike of ids ? ids.split(',') : DEFAULT[part]) {
      try {
        if (part === 'film') await film(bike);
        else await check(part, part === 'touch' ? 'phone' : 'desktop', part, bike);
      } catch (e) {
        // the page did not start: the other bikes still get their turn
        const why = String(e.message ?? e).split('\n')[0];
        results.push({ part, bike, ok: false, fails: [why] });
        console.log(`FAIL ${part} ${bike}\n     ${why}`);
        for (const c of browser.contexts()) await c.close().catch(() => {});
      }
    }
  }
} finally {
  clearTimeout(guard);
  await save();
  await browser.close();
}
if (results.some((r) => !r.ok)) process.exitCode = 1;
