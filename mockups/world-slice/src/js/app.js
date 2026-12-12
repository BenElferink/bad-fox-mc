// World-slice mockup: three directions x three spots (clubhouse lot, garage, ride to the water).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { DIRECTIONS, ORDER } from './directions.js';
import { buildWorld, ROAD_W } from './world.js';
import { BIKES, rider, parked, remount, spinWheels, F } from './riders.js';
import { net, loadJSON, shared, isPhone, clamp, lerp, rng, V3, resolve } from './lib.js';

const $ = s => document.querySelector(s);
const canvas = $('#c');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer + post ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: location.hostname === 'localhost' });
const DPR = Math.min(devicePixelRatio, isPhone ? 1.3 : 1.5);
renderer.setPixelRatio(DPR);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.info.autoReset = false; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 4200); camera.layers.enable(1);
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: isPhone ? 0 : 4 });
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(null, camera); composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.35, 2.2); if (!isPhone) composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, sat: { value: 1.08 }, contrast: { value: 1.06 }, lift: { value: new THREE.Vector3() }, gain: { value: new THREE.Vector3(1, 1, 1) }, vig: { value: 0.32 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, sat, contrast, vig; uniform vec3 lift, gain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, sat);
      c = (c - 0.5) * contrast + 0.5;
      c = c * gain + lift * (1.0 - c);
      vec2 d = vUv - 0.5; c *= 1.0 - vig * dot(d, d) * 1.6;
      c += (h(vUv * 1000.0 + uTime) - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);
const GRADES = {
  harbor: { sat: 1.14, contrast: 1.1, lift: [0.015, 0.005, 0.0], gain: [1.07, 1.0, 0.88], bloom: 0.22 },
  mill: { sat: 1.04, contrast: 1.14, lift: [0.0, 0.008, 0.015], gain: [1.0, 1.0, 1.0], bloom: 0.18 },
  desert: { sat: 1.1, contrast: 1.1, lift: [0.02, 0.005, 0.0], gain: [1.06, 0.99, 0.92], bloom: 0.3 },
};
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.fov = w / h < 0.8 ? 76 : 50; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- data ----------
const loadBar = $('#load-bar'), loadTxt = $('#load-txt');
net.on = () => { const p = net.total ? net.done / net.total : 1; loadBar.style.width = (p * 100).toFixed(0) + '%'; };
const TR = await loadJSON('assets/data/traits.json');
F.setTraits(TR); F.setParts(Object.fromEntries(Object.entries(await loadJSON('assets/data/parts.json')).map(([k, v]) => [k, resolve(v)])));
await Promise.all(['64px Anton', '16px Barlow', '600 16px Barlow'].map(f => document.fonts.load(f).catch(() => {})));
const N = TR.foxes.length;
const plain = v => F.plain(v);
const skinCol = i => { const row = TR.foxes[i]; const g = TR.values.Gender[row[0]][0]; return TR.skinColor[`${g}|${TR.values.Skin[row[1]]}`] || '#888888'; };
const pad = n => '#' + String(n).padStart(4, '0');
const backOf = n => { const t = F.traitsOf(n); return t.Back ? plain(t.Back) : 'Bare hands'; };

// ---------- state ----------
const state = { dir: 'harbor', spot: 'lot', fox: 1 + Math.floor(Math.random() * N), bike: 0, crew: [] };
const crewRng = rng((Date.now() / 3.6e6) | 0);
const freshCrew = () => { const s = new Set(); while (s.size < 4) s.add(1 + Math.floor(crewRng() * N)); return [...s]; };
state.crew = freshCrew();
try { const s = JSON.parse(localStorage.getItem('bfmc-ws') || '{}'); if (s.fox) state.fox = s.fox; if (s.bike != null) state.bike = s.bike; } catch {}
const save = () => { try { localStorage.setItem('bfmc-ws', JSON.stringify({ fox: state.fox, bike: state.bike })); } catch {} };

// ---------- world lifecycle ----------
let world = null, spot = null, building = null;
function dispose(obj) { obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); }); }
async function setWorld(key) {
  if (world?.cfg.key === key) return world;
  if (building) return building;
  $('#loading').hidden = false; loadTxt.textContent = `Building ${DIRECTIONS[key].name}…`;
  building = (async () => {
    if (spot) { spot.exit(); spot = null; }
    if (world) { dispose(world.scene); world = null; }
    const w = await buildWorld(DIRECTIONS[key], { renderer, camera });
    const g = GRADES[key]; Object.assign(grade.uniforms.sat, { value: g.sat }); grade.uniforms.contrast.value = g.contrast; grade.uniforms.lift.value.set(...g.lift); grade.uniforms.gain.value.set(...g.gain); bloom.strength = g.bloom;
    renderer.toneMappingExposure = DIRECTIONS[key].exposure;
    world = w; renderPass.scene = w.scene;
    renderer.compile(w.scene, camera);
    return w;
  })();
  try { return await building; } finally { building = null; $('#loading').hidden = true; }
}

// ---------- camera helpers ----------
const look = new V3(), camGoal = new V3(), lookGoal = new V3();
const orbit = { yaw: 0, pitch: 0.2, dist: 12, drag: null, auto: true, t: 0 };
canvas.addEventListener('pointerdown', e => { orbit.drag = [e.clientX, e.clientY, orbit.yaw, orbit.pitch, false]; });
addEventListener('pointerup', e => { if (orbit.drag && !orbit.drag[4]) spot?.click?.(e); orbit.drag = null; });
addEventListener('pointermove', e => {
  if (orbit.drag) { const dx = e.clientX - orbit.drag[0], dy = e.clientY - orbit.drag[1]; if (Math.abs(dx) + Math.abs(dy) > 5) orbit.drag[4] = true; if (orbit.drag[4]) { orbit.yaw = orbit.drag[2] - dx * 0.005; orbit.pitch = clamp(orbit.drag[3] + dy * 0.004, -0.05, 1.2); orbit.auto = false; orbit.t = 0; } }
  spot?.hover?.(e);
});
canvas.addEventListener('wheel', e => { orbit.dist = clamp(orbit.dist * (1 + e.deltaY * 0.001), orbit.min ?? 3, orbit.max ?? 40); }, { passive: true });
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
const pickRay = e => { const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, camera); return ray; };

// ---------- UI shell ----------
const panel = $('#panel');
function ui(html) {
  panel.innerHTML = html ? html + `<button class="fold" aria-label="Show or hide this panel">${panel.classList.contains('folded') ? '+' : '–'}</button>` : ''; panel.hidden = !html;
  const f = panel.querySelector('.fold'); if (f) f.onclick = () => { panel.classList.toggle('folded'); f.textContent = panel.classList.contains('folded') ? '+' : '–'; };
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function foxCard(n, extra = '') {
  const t = F.traitsOf(n);
  return `<div class="fox"><i style="background:${skinCol(n - 1)}"></i><div><b>Bad Fox ${pad(n)}</b><span>${esc(plain(t.Skin))} · ${esc(backOf(n))}${extra}</span></div></div>`;
}

// ---------- spot: the clubhouse lot (roll call) ----------
function lotSpot() {
  const g = new THREE.Group(); world.scene.add(g);
  const slots = world.town.crewSlots, y0 = world.y0; let line = [], token = 0;
  async function build() {
    const my = ++token; for (const o of line) g.remove(o); line = [];
    const crew = [state.fox, ...state.crew].slice(0, 5);
    const poses = ['hips', 'stand', 'sit', 'hips', 'stand'];
    const rs = await Promise.all(crew.map((n, k) => poses[k] === 'sit' ? rider(n, (state.bike + k) % 4) : parked(n, k === 0 ? state.bike : (state.bike + k) % 4, poses[k])));
    if (my !== token) return;
    rs.forEach((r, k) => { const s = slots[k]; r.position.set(s.x, y0 + 0.05, s.z); r.rotation.y = s.rot; r.userData.k = k; g.add(r); line.push(r); if (!r.userData.mounted) F.pose(r.userData.fox, r.userData.pose); });
    renderPanel();
  }
  function renderPanel() {
    const crew = [state.fox, ...state.crew].slice(0, 5);
    ui(`<h2>Roll call</h2><p class="sub">Solo session: four NPC foxes ride with you. In a crew session these are your crew-mates.</p>
      <div class="list">${crew.map((n, k) => foxCard(n, ` · ${BIKES[k === 0 ? state.bike : (state.bike + k) % 4].model}`) .replace('<b>', k === 0 ? '<b class="you">' : '<b>')).join('')}</div>
      <div class="row"><button id="b-garage">Garage</button><button id="b-shuffle" class="ghost">New crew</button><button id="b-ride" class="go">Ride out</button></div>`);
    $('#b-garage').onclick = () => go(state.dir, 'garage'); $('#b-ride').onclick = () => go(state.dir, 'ride');
    $('#b-shuffle').onclick = () => { state.crew = freshCrew(); build(); };
  }
  orbit.yaw = 0.15; orbit.pitch = 0.04; orbit.dist = 9.5; orbit.auto = true; orbit.min = 4; orbit.max = 30;
  const center = new V3(-2, y0 + 1.1, 12.8);
  build();
  return {
    exit() { token++; world.scene.remove(g); ui(''); },
    update(dt, t) {
      for (const r of line) { const u = r.userData; if (u.mounted) F.idle(u.fox, t, F.POSES.sit, 0.6); else F.idle(u.fox, t + u.k * 2, u.pose, 1); if (u.bike.userData.hover) u.bike.position.y = 0.22 + Math.sin(t * 2 + u.k) * 0.04; }
      if (orbit.auto && !reduced) orbit.yaw = 0.15 + Math.sin(t * 0.07) * 0.32;
      if (!orbit.auto && (orbit.t += dt) > 8) orbit.auto = true;
      const tall = camera.aspect < 0.9, D = orbit.dist * (tall ? 1.45 : 1);
      camGoal.set(center.x + Math.sin(orbit.yaw) * D * Math.cos(orbit.pitch), center.y + Math.sin(orbit.pitch) * D + (tall ? 2.2 : 0.6), center.z - Math.cos(orbit.yaw) * D * Math.cos(orbit.pitch));
      lookGoal.set(center.x, center.y + (tall ? -2.2 : 1.5), center.z);
      return center;
    },
  };
}

// ---------- spot: the garage (pick a fox and a bike; all 6,000 on the key-tag wall) ----------
function garageSpot() {
  const G = world.town.garage, scene = world.scene;
  const g = new THREE.Group(); scene.add(g);
  // key-tag wall: 150 columns x 40 rows on the garage's side wall
  const COLS = 150, ROWS = 40;
  const tagShape = new THREE.Shape(); const tw = 0.074, th = 0.07, r = 0.016;
  tagShape.moveTo(-tw / 2 + r, -th / 2); tagShape.lineTo(tw / 2 - r, -th / 2); tagShape.quadraticCurveTo(tw / 2, -th / 2, tw / 2, -th / 2 + r); tagShape.lineTo(tw / 2, th / 2 - r); tagShape.quadraticCurveTo(tw / 2, th / 2, tw / 2 - r, th / 2); tagShape.lineTo(-tw / 2 + r, th / 2); tagShape.quadraticCurveTo(-tw / 2, th / 2, -tw / 2, th / 2 - r); tagShape.lineTo(-tw / 2, -th / 2 + r); tagShape.quadraticCurveTo(-tw / 2, -th / 2, -tw / 2 + r, -th / 2);
  const hole = new THREE.Path(); hole.absarc(0, th / 2 - 0.016, 0.007, 0, Math.PI * 2, true); tagShape.holes.push(hole);
  const tagGeo = new THREE.ExtrudeGeometry(tagShape, { depth: 0.006, bevelEnabled: false, curveSegments: 3 });
  const tags = new THREE.InstancedMesh(tagGeo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.55 }), N);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(G.z1 - G.z0 + 0.4, G.y1 - G.y0 + 0.5), new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 0.9 }));
  board.rotation.y = Math.PI / 2; board.position.set(G.wallX + 0.01, (G.y0 + G.y1) / 2, (G.z0 + G.z1) / 2); g.add(board);
  const base = [], dummy = new THREE.Object3D(), col = new THREE.Color();
  for (let i = 0; i < N; i++) { const c = i % COLS, rr = Math.floor(i / COLS); base.push(new V3(G.wallX + 0.03, G.y1 - rr * (G.y1 - G.y0) / (ROWS - 1), G.z0 + c * (G.z1 - G.z0) / (COLS - 1))); }
  const placeTag = (i, lift = 0, s = 1, swing = 0) => { dummy.position.copy(base[i]); dummy.position.x += lift; dummy.rotation.set(0, Math.PI / 2, swing); dummy.scale.setScalar(s); dummy.updateMatrix(); tags.setMatrixAt(i, dummy.matrix); };
  const COUNT = {}; TR.cats.forEach((c, ci) => { COUNT[c] = {}; for (const row of TR.foxes) if (row[ci] >= 0) COUNT[c][row[ci]] = (COUNT[c][row[ci]] || 0) + 1; });
  let filter = null;
  function applyLit() {
    let count = 0; const ci = filter ? TR.cats.indexOf(filter[0]) : -1;
    for (let i = 0; i < N; i++) { const on = filter ? TR.foxes[i][ci] === +filter[1] : false; if (on) count++; tags.setColorAt(i, col.set(on ? '#ffb35a' : skinCol(i)).multiplyScalar(on ? 2.2 : filter ? 0.18 : 1)); placeTag(i); }
    tags.instanceColor.needsUpdate = true; tags.instanceMatrix.needsUpdate = true;
    return count;
  }
  applyLit(); g.add(tags);
  let cur = null, token = 0, hov = -1, mounted = false;
  async function show() {
    const my = ++token; const r = await parked(state.fox, state.bike, 'hips'); if (my !== token) return;
    if (cur) G.turn.remove(cur); cur = r; r.rotation.y = 0; G.turn.add(r);
    if (mounted) remount(r, true);
    renderPanel(); save();
  }
  function renderPanel() {
    const t = F.traitsOf(state.fox);
    ui(`<h2>Garage</h2><p class="sub">Every fox has a key on the wall: all 6,000, coloured by skin. Click a key, or find one.</p>
      ${foxCard(state.fox)}
      <dl class="traits">${F.CATS.filter(c => t[c]).map(c => `<dt>${c}</dt><dd>${esc(plain(t[c]))}</dd>`).join('')}</dl>
      <div class="row"><input id="g-q" inputmode="numeric" placeholder="Fox 1 to 6000" aria-label="Find a fox by number"><button id="g-rand" class="ghost">Random</button></div>
      <label class="lbl" for="g-f">Light up a trait</label><select id="g-f"><option value="">All 6,000 keys</option>${['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Back'].map(c => `<optgroup label="${c}">` + TR.values[c].map((v, i) => [v, i]).sort((a, b) => COUNT[c][a[1]] - COUNT[c][b[1]]).map(([v, i]) => `<option value="${c}|${i}" ${filter && filter[0] === c && +filter[1] === i ? 'selected' : ''}>${esc(plain(v))} (${v[1]}) · ${COUNT[c][i]}</option>`).join('') + '</optgroup>').join('')}</select>
      <p class="stat" id="g-stat"></p>
      <span class="lbl">Guest bike</span><div class="bikes">${BIKES.map((b, i) => `<button data-b="${i}" class="${i === state.bike ? 'on' : ''}">${b.model}</button>`).join('')}</div>
      <div class="row"><button id="g-mount" class="ghost">${mounted ? 'Step off' : 'Mount up'}</button><button id="g-lot" class="ghost">Back to lot</button><button id="g-ride" class="go">Ride out</button></div>`);
    $('#g-q').onkeydown = e => { if (e.key === 'Enter') { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= N) { state.fox = n; show(); } } };
    $('#g-rand').onclick = () => { state.fox = 1 + Math.floor(Math.random() * N); show(); };
    $('#g-f').onchange = e => { filter = e.target.value ? e.target.value.split('|') : null; const c = applyLit(); $('#g-stat').textContent = filter ? `${c} of 6,000 foxes have ${plain(TR.values[filter[0]][+filter[1]])}.` : ''; };
    panel.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { state.bike = +b.dataset.b; show(); });
    $('#g-mount').onclick = () => { mounted = !mounted; if (cur) remount(cur, mounted); renderPanel(); };
    $('#g-lot').onclick = () => go(state.dir, 'lot'); $('#g-ride').onclick = () => go(state.dir, 'ride');
  }
  const tip = $('#tip');
  orbit.yaw = 1.15; orbit.pitch = 0.1; orbit.dist = 6.4; orbit.auto = true; orbit.min = 3; orbit.max = 9;
  const center = G.pos.clone().add(new V3(-0.6, 1.0, 0));
  show();
  return {
    exit() { token++; if (cur) G.turn.remove(cur); scene.remove(g); dispose(g); ui(''); tip.hidden = true; },
    hover(e) {
      if (orbit.drag?.[4]) return; const h = pickRay(e).intersectObject(tags)[0]; const i = h ? h.instanceId : -1;
      if (hov >= 0 && hov !== i) placeTag(hov);
      hov = i; canvas.style.cursor = i >= 0 ? 'pointer' : '';
      tip.hidden = i < 0; if (i >= 0) { tip.textContent = `${pad(i + 1)} · ${plain(TR.values.Skin[TR.foxes[i][1]])}`; tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; }
    },
    click(e) { const h = pickRay(e).intersectObject(tags)[0]; if (h) { state.fox = h.instanceId + 1; show(); } },
    update(dt, t) {
      G.turn.rotation.y += dt * (reduced ? 0 : 0.25);
      if (cur) { const u = cur.userData; if (u.mounted) F.idle(u.fox, t, F.POSES.sit, 0.6); else F.idle(u.fox, t, F.POSES.hips, 1); if (u.bike.userData.hover) u.bike.position.y = 0.22 + Math.sin(t * 2) * 0.04; }
      if (hov >= 0) placeTag(hov, 0.05, 1.6, Math.sin(t * 8) * 0.2);
      const sel = state.fox - 1; placeTag(sel, 0.08, 2.2, Math.sin(t * 3) * 0.3); tags.instanceMatrix.needsUpdate = true;
      if (orbit.auto && !reduced) orbit.yaw = 1.15 + Math.sin(t * 0.1) * 0.3;
      if (!orbit.auto && (orbit.t += dt) > 10) orbit.auto = true;
      const tall = camera.aspect < 0.9, D = orbit.dist * (tall ? 1.0 : 1);
      camGoal.set(center.x + Math.sin(orbit.yaw) * D * Math.cos(orbit.pitch), center.y + Math.sin(orbit.pitch) * D + (tall ? 1.2 : 0.5), center.z - Math.cos(orbit.yaw) * D * Math.cos(orbit.pitch));
      lookGoal.set(center.x - 1.4, center.y + (tall ? -1.3 : 0.3), center.z + 0.4);
      return center;
    },
  };
}

// ---------- spot: the ride ----------
const keys = new Set();
addEventListener('keydown', e => { if (e.target.closest?.('input,select')) return; keys.add(e.key.toLowerCase()); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault(); });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
const touch = { l: 0, r: 0, gas: 0, brake: 0 };
document.querySelectorAll('[data-t]').forEach(b => { const k = b.dataset.t; const on = v => e => { e.preventDefault(); touch[k] = v; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', on(1)); b.addEventListener('pointerup', on(0)); b.addEventListener('pointerleave', on(0)); b.addEventListener('pointercancel', on(0)); });

function rideSpot() {
  const P = world.path, y0 = world.y0, scene = world.scene, cfg = world.cfg;
  const hud = $('#hud'), mini = $('#mini'), mctx = mini.getContext('2d');
  const st = { x: 0, z: -4, th: 0, v: 0, lean: 0, pitch: 0, dist: 0, s: 0, arrived: 0, cruise: true, steerS: 0 };
  let me = null, token = 0;
  (async () => { const my = ++token; const r = await rider(state.fox, state.bike); if (my !== token) return; me = r; scene.add(r); })();
  hud.hidden = false; $('#touch').hidden = !isPhone;
  const sections = [[0, 'Leaving the clubhouse'], [40, 'Through the hood'], [cfg.zones.hood, 'Into the trees'], [cfg.zones.woods, 'Down to the water']];
  ui(`<h2>Ride out</h2><p class="sub">From the clubhouse lot, through the hood and the trees, to the water. ${isPhone ? 'Hold the arrows to steer, the pedals for gas and brake.' : 'W A S D or arrows. Shift for a burst.'}</p>
    ${foxCard(state.fox, ' · ' + BIKES[state.bike].model)}
    <div class="row"><button id="r-cruise" class="ghost">${st.cruise ? 'Take the bars' : 'Cruise'}</button><button id="r-restart" class="ghost">Restart</button><button id="r-lot" class="ghost">Back to lot</button></div>`);
  panel.classList.add('compact'); panel.classList.toggle('folded', isPhone); panel.querySelector('.fold').textContent = isPhone ? '+' : '–';
  const cruiseBtn = () => { $('#r-cruise').textContent = st.cruise ? 'Take the bars' : 'Cruise'; };
  $('#r-cruise').onclick = () => { st.cruise = !st.cruise; cruiseBtn(); };
  $('#r-restart').onclick = () => { Object.assign(st, { x: 0, z: -4, th: 0, v: 0, arrived: 0, dist: 0 }); camera.position.set(0, y0 + 3, 4); $('#arrive').hidden = true; };
  $('#r-lot').onclick = () => go(state.dir, 'lot');
  // minimap: road, water, buildings
  const MW = 180, MH = 180, scale = 0.18;
  const drawMini = () => {
    mctx.clearRect(0, 0, MW, MH); mctx.save(); mctx.translate(MW / 2, MH / 2); mctx.rotate(st.th); mctx.scale(scale * 2.2, scale * 2.2); mctx.translate(-st.x, -st.z);
    mctx.fillStyle = 'rgba(64,120,140,.75)'; for (let x = st.x - 260; x < st.x + 260; x += 14) for (let z = st.z - 260; z < st.z + 260; z += 14) if (cfg.water.mask.call(cfg.water, x, z) > 0.5) mctx.fillRect(x - 7, z - 7, 14, 14);
    mctx.fillStyle = 'rgba(242,235,221,.55)'; for (const f of world.town.footprints) { mctx.save(); mctx.translate(f.x, f.z); mctx.rotate(Math.atan2(f.s, f.c)); mctx.fillRect(-f.hx, -f.hz, f.hx * 2, f.hz * 2); mctx.restore(); }
    mctx.strokeStyle = '#f2ebdd'; mctx.lineWidth = 9; mctx.lineCap = 'round'; mctx.beginPath(); for (let i = 0; i <= P.N; i += 3) { i ? mctx.lineTo(P.X[i], P.Z[i]) : mctx.moveTo(P.X[i], P.Z[i]); } mctx.stroke();
    mctx.restore();
    mctx.fillStyle = '#F2672A'; mctx.beginPath(); mctx.moveTo(MW / 2, MH / 2 - 9); mctx.lineTo(MW / 2 + 6, MH / 2 + 7); mctx.lineTo(MW / 2 - 6, MH / 2 + 7); mctx.fill();
  };
  const fwd = new V3(), tmp = new V3(), focus = new V3();
  camera.position.set(0, y0 + 3, 6);
  const jump = s => { const a = P.at(s); Object.assign(st, { x: a.x - a.tz * 1.9, z: a.z + a.tx * 1.9, th: Math.atan2(-a.tx, -a.tz), v: 14, arrived: 0 }); snapCam = true; $('#arrive').hidden = true; };
  return {
    st, jump,
    exit() { token++; if (me) scene.remove(me); hud.hidden = true; $('#touch').hidden = true; $('#arrive').hidden = true; panel.classList.remove('compact', 'folded'); ui(''); },
    update(dt, t) {
      const n = P.nearest(st.x, st.z, 2); st.s = n.i >= 0 ? n.s : st.s;
      // input
      let gas = (keys.has('w') || keys.has('arrowup') || touch.gas) ? 1 : 0, brk = (keys.has('s') || keys.has('arrowdown') || touch.brake) ? 1 : 0;
      let steer = ((keys.has('a') || keys.has('arrowleft') || touch.l) ? 1 : 0) - ((keys.has('d') || keys.has('arrowright') || touch.r) ? 1 : 0);
      if ((gas || brk || steer) && st.cruise) { st.cruise = false; cruiseBtn(); }
      if (st.cruise) {
        const ahead = P.at(clamp(st.s + 10 + st.v * 0.6, 0, P.L)), off = 1.9, tx = ahead.x - ahead.tz * off, tz = ahead.z + ahead.tx * off;
        const want = Math.atan2(-(tx - st.x), -(tz - st.z)); let d = want - st.th; d = Math.atan2(Math.sin(d), Math.cos(d));
        steer = clamp(d * 2.2, -1, 1);
        const curv = Math.abs(d); const target = st.arrived ? 0 : (st.s > P.L - 30 ? 6 : clamp(19 - curv * 22, 9, 19));
        gas = st.v < target ? 1 : 0; brk = st.v > target + 2 ? 0.6 : 0;
      }
      if (st.arrived) { gas = 0; brk = 1; }
      const boost = keys.has('shift') ? 1.6 : 1;
      st.v += (gas * 7.5 * boost - brk * 14 * Math.sign(st.v) - st.v * 0.12 - Math.sign(st.v) * 0.4) * dt;
      if (!gas && Math.abs(st.v) < 0.5) st.v = 0;
      st.v = clamp(st.v, -4, 34);
      st.steerS = lerp(st.steerS, steer, 1 - Math.exp(-dt * 8));
      st.th += st.steerS * dt * 1.9 * clamp(st.v / 6, -1, 1) / (1 + Math.abs(st.v) * 0.035);
      fwd.set(-Math.sin(st.th), 0, -Math.cos(st.th));
      let nx = st.x + fwd.x * st.v * dt, nz = st.z + fwd.z * st.v * dt;
      // stay out of the water and off buildings
      if (groundY(nx, nz) < 0.35) { nx = st.x; nz = st.z; st.v *= 0.3; }
      for (const c of world.colliders) {
        if (c.box) { const dx = nx - c.x, dz = nz - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c, px = c.hx + 0.6 - Math.abs(lx), pz = c.hz + 0.6 - Math.abs(lz); if (px > 0 && pz > 0) { let ax = 0, az = 0; if (px < pz) ax = Math.sign(lx) * px; else az = Math.sign(lz) * pz; nx += ax * c.c + az * c.s; nz += -ax * c.s + az * c.c; st.v *= 0.92; } }
        else { const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), m = c.r + 0.55; if (d < m && d > 1e-4) { nx = c.x + dx / d * m; nz = c.z + dz / d * m; st.v *= 0.9; } }
      }
      st.dist += Math.hypot(nx - st.x, nz - st.z); st.x = nx; st.z = nz;
      const gy = groundY(st.x, st.z), fy = groundY(st.x + fwd.x * 0.8, st.z + fwd.z * 0.8), by = groundY(st.x - fwd.x * 0.8, st.z - fwd.z * 0.8);
      st.pitch = lerp(st.pitch, Math.atan2(fy - by, 1.6), 1 - Math.exp(-dt * 10));
      st.lean = lerp(st.lean, -st.steerS * clamp(Math.abs(st.v) / 14, 0, 1) * 0.42, 1 - Math.exp(-dt * 6));
      if (!st.arrived && st.s > P.L - 14) { st.arrived = t; $('#arrive').hidden = false; $('#arrive-t').textContent = `${cfg.name}: you made it to the water.`; }
      if (me) {
        me.position.set(st.x, gy + (me.userData.bike.userData.hover ? 0.3 + Math.sin(t * 3) * 0.05 : 0), st.z);
        me.rotation.set(st.pitch, st.th, st.lean, 'YXZ');
        spinWheels(me.userData.bike, st.dist);
        F.idle(me.userData.fox, t, F.POSES.sit, 0.3, -st.steerS * 0.3);
      }
      // camera
      if (st.arrived && t - st.arrived > 1.5) {
        const e = world.path.at(world.path.L), ang = Math.atan2(-e.tx, -e.tz) + Math.sin((t - st.arrived) * 0.15) * 0.75;
        camGoal.set(st.x + Math.sin(ang) * 8, gy + 3.4, st.z + Math.cos(ang) * 8); lookGoal.set(st.x + e.tx * 7, gy + 1.4, st.z + e.tz * 7);
      } else {
        const back = 6.2 + Math.abs(st.v) * 0.06, up = 2.3 + Math.abs(st.v) * 0.02;
        camGoal.set(st.x - fwd.x * back, gy + up, st.z - fwd.z * back);
        lookGoal.set(st.x + fwd.x * 5, gy + 1.3, st.z + fwd.z * 5);
      }
      const minY = world.hAt(camGoal.x, camGoal.z) + 1.0; if (camGoal.y < minY) camGoal.y = minY;
      // HUD
      $('#spd').textContent = Math.round(Math.abs(st.v) * 3.6);
      const pct = clamp(st.s / P.L, 0, 1); $('#prog').style.width = (pct * 100).toFixed(1) + '%';
      let sec = sections[0][1]; for (const [s, l] of sections) if (st.s >= s) sec = l; $('#where').textContent = sec;
      $('#togo').textContent = st.arrived ? 'At the water' : `${Math.max(0, Math.round(P.L - st.s))} m to the water`;
      drawMini();
      return focus.set(st.x, gy, st.z);
    },
  };
  function groundY(x, z) { const n = P.nearest(x, z, 1); const road = n.d < ROAD_W / 2 + 0.2 ? P.rh(n.s) + 0.06 : -1e9; const deck = onDeck(x, z) ? world.town.front.y + 0.15 : -1e9; return Math.max(world.hAt(x, z), road, deck); }
  function onDeck(x, z) { const f = world.town.front; return Math.abs(x - f.x) < (cfg.front === 'quay' ? 170 : 70) && z < f.z + 2 && z > f.z - (cfg.front === 'marina' ? 20 : cfg.front === 'quay' ? 13 : 11); }
}

// ---------- routing ----------
const SPOTS = { lot: lotSpot, garage: garageSpot, ride: rideSpot };
let routing = Promise.resolve();
function go(dir, s) { location.hash = `${dir}-${s}`; }
async function route() {
  const m = /^#(harbor|mill|desert)-(lot|garage|ride)$/.exec(location.hash) || [null, state.dir, 'lot'];
  const [, dir, s] = m; state.dir = dir; state.spot = s;
  document.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dir === dir));
  document.querySelectorAll('[data-spot]').forEach(b => b.setAttribute('aria-pressed', b.dataset.spot === s));
  $('#dname').textContent = DIRECTIONS[dir].name; $('#dshort').textContent = DIRECTIONS[dir].short; $('#dblurb').textContent = DIRECTIONS[dir].blurb;
  await setWorld(dir);
  if (spot) spot.exit();
  spot = SPOTS[s]();
  snapCam = true;
}
document.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => go(b.dataset.dir, state.spot));
document.querySelectorAll('[data-spot]').forEach(b => b.onclick = () => go(state.dir, b.dataset.spot));
$('#arrive-lot').onclick = () => go(state.dir, 'lot');
$('#arrive-next').onclick = () => go(ORDER[(ORDER.indexOf(state.dir) + 1) % 3], 'ride');
addEventListener('hashchange', () => { routing = routing.then(route); });

// ---------- loop ----------
let last = performance.now(), snapCam = true, fpsAcc = 0, fpsN = 0;
const clock = { t: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock.t += dt; shared.time.value = clock.t;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { window.__fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  if (!world || !spot) return;
  const focus = spot.update(dt, clock.t) || camGoal;
  const k = snapCam ? 1 : 1 - Math.exp(-dt * (state.spot === 'ride' ? 6 : 3));
  if (window.__free) { camera.position.set(...window.__free[0]); look.set(...window.__free[1]); } else { camera.position.lerp(camGoal, k); look.lerp(lookGoal, snapCam ? 1 : 1 - Math.exp(-dt * 8)); } camera.lookAt(look); snapCam = false;
  world.scene.children[0].position.copy(camera.position);
  world.tick(dt, clock.t, focus);
  grade.uniforms.uTime.value = clock.t % 100;
  renderer.info.reset(); composer.render(dt); window.__info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
}
routing = routing.then(route);
await routing;
requestAnimationFrame(frame);

// ---------- capture hooks for screenshots and video (local dev only) ----------
if (location.hostname === 'localhost') {
  window.__ws = { state, go, get world() { return world; }, get spot() { return spot; }, camera, renderer, orbit, keys, touch };
  window.__cap = {
    async shot(name) { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const b = await new Promise(r => canvas.toBlob(r, 'image/png')); await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: b }); return name; },
    async record(sec, name) {
      const s = canvas.captureStream(30); const rec = new MediaRecorder(s, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 12e6 }); const parts = [];
      rec.ondataavailable = e => parts.push(e.data); rec.start(500); await new Promise(r => setTimeout(r, sec * 1000)); rec.stop(); await new Promise(r => rec.onstop = r);
      await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: new Blob(parts, { type: 'video/webm' }) }); return name;
    },
  };
}
