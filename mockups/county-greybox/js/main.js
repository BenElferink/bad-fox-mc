// Redtail County greybox: ride the county, take and hold turf. Loads data/county.json and data/rules.json.
import * as THREE from 'three';
import { buildCounty, dist } from './graph.js';
import { buildWorld, DISTRICT_LOOK } from './world.js';
import { createSim } from './sim.js';
import { createHud } from './hud.js';
import { createRider } from './ride.js';

const $ = id => document.getElementById(id);
const load = $('load');
const [county, rules] = await Promise.all(['data/county.json', 'data/rules.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); }))).catch(e => { load.textContent = 'Could not load the county data: ' + e.message; throw e; });
const G = buildCounty(county, rules);

// ---- renderer, scene, light ---------------------------------------------------------------------------------------------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 9000);
const hemi = new THREE.HemisphereLight('#fff', '#555', 1.2); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff', 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 600 }); sun.shadow.bias = -0.0004; scene.add(sun, sun.target);
scene.fog = new THREE.Fog('#c9b49a', 250, 2600);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

load.textContent = 'Building the county…';
await new Promise(r => setTimeout(r, 30));
const world = buildWorld(G, scene);
const sim = createSim(G, { humans: 1 });
const hud = createHud($('hud'), G, sim);

// ---- the player's bike and crew -------------------------------------------------------------------------------------------
const home = G.nodes.get('forks');
const rider = createRider(G, sim, { x: home.x + 25, z: home.z + 14, yaw: Math.PI / 2 - 0.45 }, world), P = rider.P;
let replan = 0;
const bike = world.makeBike('#f2672a', '#2a2622');
const crewBikes = [0, 1, 2].map(() => world.makeBike('#d8d2c4', '#2a2622'));
const trail = []; let trailAcc = 0;

// ---- input -------------------------------------------------------------------------------------------------------------------
const keys = new Set(), touch = new Set();
let mapOpen = false, auto = null, pressure = 1, waypoint = null, route = null;
const setPressed = (id, v) => $(id).setAttribute('aria-pressed', String(v));
function toggleMap(v = !mapOpen) { mapOpen = v; setPressed('bMap', v); }
function toggleAuto(v = !auto) { auto = v ? { goal: '' } : null; rider.bot.plan = null; setPressed('bAuto', !!auto); if (!auto) waypoint = null; }
function togglePressure() { pressure = pressure === 1 ? 3 : 1; sim.S.pressure = pressure; $('bTime').textContent = `Pressure ×${pressure}`; setPressed('bTime', pressure > 1); }
addEventListener('keydown', e => {
  if (e.repeat) return; const k = e.key.toLowerCase();
  if (k === 'm') toggleMap(); else if (k === 'p') toggleAuto(); else if (k === 't') togglePressure(); else if (k === 'h') $('intro').hidden = !$('intro').hidden;
  else if (k === 'e') sim.interact(P); else if (k === 'c') sim.station(P); else if (k === 'escape') toggleMap(false);
  keys.add(k);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
$('bMap').onclick = () => toggleMap(); $('bAuto').onclick = () => toggleAuto(); $('bTime').onclick = togglePressure; $('bHelp').onclick = () => { $('intro').hidden = !$('intro').hidden; };
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', e => { e.preventDefault(); if (k === 'act') { sim.interact(P); sim.station(P); } else touch.add(k); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => touch.delete(k));
}
$('hud').style.pointerEvents = 'none';
canvas.addEventListener('click', e => { if (!mapOpen) return; const id = hud.pickOnMap(e.clientX, e.clientY); if (id) { waypoint = id; toggleMap(false); } });
const start = autopilot => { $('intro').hidden = true; if (autopilot && !auto) toggleAuto(true); };
$('go').onclick = () => start(false); $('goAuto').onclick = () => start(true);
load.textContent = '';

// ---- the loop ------------------------------------------------------------------------------------------------------------------
const clock = new THREE.Clock(); let fpsN = 0, fpsT = 0, fps = 0, lookT = 0;
const camPos = new THREE.Vector3(P.x - 12, 6, P.z - 12), camLook = new THREE.Vector3(P.x, 1, P.z);
const fogC = new THREE.Color(), skyC = new THREE.Color(), sunC = new THREE.Color(), hs = new THREE.Color(), hg = new THREE.Color();
let look = { fog: new THREE.Color('#c9b49a'), sky: new THREE.Color('#d9c3a6'), sun: new THREE.Color('#fff'), sunI: 2.2, hs: new THREE.Color('#fff'), hg: new THREE.Color('#555') };
const comp = document.createElement('canvas'), cctx = comp.getContext('2d');

let paused = false, T = 0, skip = false;
function frame(fixed) {
  if (paused && fixed === undefined) return;
  const dt = fixed ?? Math.min(0.05, clock.getDelta()); T += dt; fpsN++; fpsT += dt; if (fpsT > 1) { fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; }
  // controls: player or bot
  let input;
  if (auto) { input = rider.botInput(dt); route = input.route; auto.goal = rider.bot.goal; }
  else {
    input = {
      throttle: keys.has('w') || keys.has('arrowup') || touch.has('gas') ? 1 : 0,
      brake: keys.has('s') || keys.has('arrowdown') || touch.has('brake') ? 1 : 0,
      steer: (keys.has('a') || keys.has('arrowleft') || touch.has('left') ? 1 : 0) - (keys.has('d') || keys.has('arrowright') || touch.has('right') ? 1 : 0),
    };
    if (waypoint) {
      replan -= dt; if (replan <= 0 || !route) { const pl = rider.planTo(waypoint); route = pl ? pl.pts : null; replan = 0.5; P.nextEdge = rider.nextEdgeOf(pl); }
      if (dist(P.x, P.z, G.nodes.get(waypoint).x, G.nodes.get(waypoint).z) < 30) { waypoint = null; route = null; P.nextEdge = null; }
    } else { route = null; P.nextEdge = null; }
  }
  rider.step(dt, input);
  bike.position.set(P.x, 0, P.z); bike.rotation.y = P.yaw; bike.userData.lean.rotation.z = P.lean;

  // crew rides in your tracks
  trailAcc += Math.abs(P.speed) * dt; if (trailAcc > 1 || !trail.length) { trail.unshift([P.x, P.z, P.yaw]); trail.length = Math.min(trail.length, 80); trailAcc = 0; }
  crewBikes.forEach((b, i) => {
    b.visible = i < sim.S.crew.riding; const h = trail[Math.min(trail.length - 1, 7 + i * 7)]; if (!h) return;
    const side = i % 2 ? 1.6 : -1.6; b.position.set(h[0] + Math.cos(h[2]) * side, 0, h[1] - Math.sin(h[2]) * side); b.rotation.y = h[2]; b.userData.lean.rotation.z = P.lean * 0.8;
  });

  sim.update(dt, P);
  const t = T;
  world.updateZones(sim, t); world.updateSquads(sim, t); world.updateMarks(sim, t);

  // light and air follow the district you're in
  lookT -= dt; if (lookT <= 0) {
    lookT = 0.25; const w = {}; let n = 0;
    for (let k = 0; k < 9; k++) { const a = (k / 8) * Math.PI * 2, r = k === 8 ? 0 : 260, d = G.districtAt(P.x + Math.cos(a) * r, P.z + Math.sin(a) * r)?.id || 'none'; w[d] = (w[d] || 0) + 1; n++; }
    fogC.setRGB(0, 0, 0); skyC.setRGB(0, 0, 0); sunC.setRGB(0, 0, 0); hs.setRGB(0, 0, 0); hg.setRGB(0, 0, 0); let si = 0;
    for (const [d, c] of Object.entries(w)) { const L = DISTRICT_LOOK[d], f = c / n; fogC.add(new THREE.Color(L.fog).multiplyScalar(f)); skyC.add(new THREE.Color(L.sky).multiplyScalar(f)); sunC.add(new THREE.Color(L.sun).multiplyScalar(f)); hs.add(new THREE.Color(L.hemi[0]).multiplyScalar(f)); hg.add(new THREE.Color(L.hemi[1]).multiplyScalar(f)); si += L.sunI * f; }
    look = { fog: fogC.clone(), sky: skyC.clone(), sun: sunC.clone(), sunI: si, hs: hs.clone(), hg: hg.clone() };
  }
  const lf = Math.min(1, dt * 1.5);
  scene.fog.color.lerp(look.fog, lf); if (!scene.background) scene.background = look.sky.clone(); scene.background.lerp(look.sky, lf);
  sun.color.lerp(look.sun, lf); sun.intensity += (look.sunI - sun.intensity) * lf; hemi.color.lerp(look.hs, lf); hemi.groundColor.lerp(look.hg, lf);
  sun.position.set(P.x + 160, 260, P.z + 90); sun.target.position.set(P.x, 0, P.z);

  // chase camera
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), back = 7.5 + Math.abs(P.speed) * 0.05;
  const want = new THREE.Vector3(P.x - fx * back, 3.4 + Math.abs(P.speed) * 0.04, P.z - fz * back);
  camPos.lerp(want, 1 - Math.exp(-dt * 9)); camLook.lerp(new THREE.Vector3(P.x + fx * 9, 1.4, P.z + fz * 9), 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos); camera.lookAt(camLook); camera.fov = 60 + Math.min(14, Math.abs(P.speed) * 0.3); camera.updateProjectionMatrix();

  if (!skip) { renderer.render(scene, camera); hud.draw(P, { mapOpen, route, auto, pressure, fps }); }
  if (recording) { comp.width = canvas.width; comp.height = canvas.height; cctx.drawImage(canvas, 0, 0); cctx.drawImage($('hud'), 0, 0, comp.width, comp.height); }
  if (fixed === undefined) requestAnimationFrame(() => frame());
}
let recording = false;
requestAnimationFrame(() => frame());

// ---- deep links and local capture -----------------------------------------------------------------------------------------
if (location.hash === '#demo') { start(true); togglePressure(); }
if (location.hash === '#map') { start(false); toggleMap(true); }
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  // fixed-step playback for recording: tick(dt, n) runs n frames of dt seconds; grab() returns the last frame with its HUD
  window.__gb = { P, sim, G, rider, scene, camera, toggleAuto, toggleMap, togglePressure, start,
    tick(dt, n = 1, draw = true) { paused = true; for (let i = 0; i < n; i++) { recording = draw && i === n - 1; skip = !recording; frame(dt); } recording = skip = false; },
    grab: (q = 0.92) => comp.toDataURL('image/jpeg', q) };
  window.__cap = {
    async shot(name, src = 'comp') { recording = true; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const b = await new Promise(r => (src === 'hud' ? $('hud') : comp).toBlob(r, 'image/png')); recording = false; await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: b }); return name; },
    async record(sec, name) {
      recording = true; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const rec = new MediaRecorder(comp.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 10e6 }), parts = [];
      rec.ondataavailable = e => parts.push(e.data); rec.start(500); await new Promise(r => setTimeout(r, sec * 1000)); rec.stop(); await new Promise(r => (rec.onstop = r)); recording = false;
      await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: new Blob(parts, { type: 'video/webm' }) }); return name;
    },
  };
}
