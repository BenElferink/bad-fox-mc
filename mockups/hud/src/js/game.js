// The live game under the HUD mockup (#18): the world-slice mockup's app.js (mockups/world-slice), with its own HUD hidden.
// Changes from app.js: imports from ../ws/ (world-slice's modules, unchanged), the canvas sizes to #stage, routing is
// driven by hud.js instead of the hash, a pause flag, its own HUD renamed into #legacy (hidden), and `game` is exported
// so the HUD directions can read the state.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { DIRECTIONS, ORDER } from '../ws/directions.js';
import { buildWorld, ROAD_W } from '../ws/world.js';
import { BIKES, rider, parked, remount, spinWheels, F } from '../ws/riders.js';
import { net, loadJSON, shared, isPhone, clamp, lerp, rng, V3, resolve } from '../ws/lib.js';
import { arm, holdWeapon, brawl, bars } from '../ws/fight.js';
import { WALLET, RIVALS, leaderboard, who, shortStake } from '../ws/sample.js';

const $ = s => document.querySelector(s);
const canvas = $('#c');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer + post ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: location.hostname === 'localhost' });
// a long click-through can lose the GPU context; reload onto the same screen (the hash keeps it)
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); setTimeout(() => location.reload(), 250); });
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
const stage = $('#stage');
function resize() {
  const w = stage.clientWidth || innerWidth, h = stage.clientHeight || innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.fov = w / h < 0.8 ? 76 : 50; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage); resize();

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
const START = globalThis.HUD_START || {};
const state = { dir: START.dir || 'harbor', spot: START.spot || 'game', fox: WALLET.foxes[0], bike: 0, held: 3, prospects: [] };
const crewRng = rng((Date.now() / 3.6e6) | 0);
const freshProspects = () => { const s = new Set(); while (s.size < 3) { const n = 1 + Math.floor(crewRng() * N); if (!WALLET.foxes.includes(n)) s.add(n); } return [...s]; };
state.prospects = freshProspects();
try { const s = JSON.parse(localStorage.getItem('bfmc-tw') || '{}'); if (s.fox) state.fox = s.fox; if (s.bike != null) state.bike = s.bike; if (s.held) state.held = s.held; } catch {}
const save = () => { try { localStorage.setItem('bfmc-tw', JSON.stringify({ fox: state.fox, bike: state.bike, held: state.held })); } catch {} };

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

// ---------- spot: the lobby (clubhouse lot, Roll Call) ----------
// Solo: the crew fills with your own foxes on their bikes; seats the wallet can't fill go to prospects.
const SEATS = 4;
function crewOf() {
  const seats = [{ n: state.fox, bi: state.bike, kind: 'you' }];
  for (const n of WALLET.foxes.filter(n => n !== state.fox).slice(0, Math.max(0, state.held - 1))) if (seats.length < SEATS) seats.push({ n, bi: WALLET.foxes.indexOf(n) % 4, kind: 'own' });
  for (let k = 0; seats.length < SEATS; k++) seats.push({ n: state.prospects[k], bi: state.prospects[k] % 4, kind: 'prospect' });
  return seats;
}
const BADGE = { you: 'you', own: 'yours', prospect: 'prospect' };
const crewCard = c => foxCard(c.n, ` · ${BIKES[c.bi].model}`).replace('<b>', `<b class="badge ${c.kind}" data-badge="${BADGE[c.kind]}">`);
function renderBoard() {
  const L = leaderboard(), row = p => `<tr class="${p.me ? 'me' : ''}"><td>${p.rank}</td><td><b>${esc(who(p))}</b></td><td>${esc(p.club)}</td><td>${p.turf}</td><td>${p.pts.toLocaleString('en')}</td></tr>`;
  $('#lb').innerHTML = `<button class="fold lb-close" aria-label="Close the leaderboard">×</button><button class="fold lb-fold" aria-label="Show or hide the leaderboard">–</button><i>This week</i><b>Leaderboard</b><span class="wk">${L.week} · resets Sunday · sample data</span>
    <table><colgroup><col class="n"><col><col class="c"><col class="t"><col class="p"></colgroup><thead><tr><th>#</th><th>Player</th><th>Club</th><th>Turf</th><th>Pts</th></tr></thead><tbody>${L.top.map(row).join('')}<tr class="gap"><td colspan="5">…</td></tr>${row(L.me)}</tbody></table>
    <p>A player is a wallet's stake key, shown by its ADA Handle; without one, a shortened stake key. Guests play but don't rank.</p>`;
  $('#lb .lb-close').onclick = () => $('#lb').classList.remove('open');
  $('#lb .lb-fold').onclick = () => foldBoard(!$('#lb').classList.contains('folded'));
}
const foldBoard = on => { $('#lb').classList.toggle('folded', on); $('#lb .lb-fold').textContent = on ? '+' : '–'; };
// on a short desktop window the leaderboard would cover the direction card: start it folded
function fitBoard() {
  const lb = $('#lb'), ab = $('#about-ws'); if (lb.hidden || isPhone) return;
  foldBoard(false); if (lb.getBoundingClientRect().bottom > ab.getBoundingClientRect().top - 12) foldBoard(true);
}
addEventListener('resize', fitBoard);
function lobbySpot() {
  const g = new THREE.Group(); world.scene.add(g);
  const slots = world.town.crewSlots, y0 = world.y0; let line = [], token = 0;
  async function build() {
    const my = ++token; for (const o of line) g.remove(o); line = [];
    const crew = crewOf(), poses = ['hips', 'stand', 'sit', 'stand'];
    const rs = await Promise.all(crew.map((c, k) => poses[k] === 'sit' ? rider(c.n, c.bi) : parked(c.n, c.bi, poses[k])));
    if (my !== token) return;
    rs.forEach((r, k) => { const s = slots[k + 1]; r.position.set(s.x, y0 + 0.05, s.z); r.rotation.y = s.rot; r.userData.k = k; g.add(r); line.push(r); if (!r.userData.mounted) F.pose(r.userData.fox, r.userData.pose); });
  }
  function renderPanel() {
    const crew = crewOf(), own = crew.filter(c => c.kind === 'own').length, pros = crew.filter(c => c.kind === 'prospect').length;
    ui(`<h2>Roll call</h2>
      <div class="id"><b>${esc(who(WALLET))}</b><span>${esc(shortStake(WALLET.stake))} · demo wallet</span></div>
      <p class="sub">Solo session. ${!own ? 'You hold one fox, so the other seats go to prospects: random foxes from the 6,000.' : `Your crew rides your own foxes on their bikes${pros ? `; ${pros === 1 ? 'one seat goes to a prospect' : pros + ' seats go to prospects'}, a random fox from the 6,000` : ''}.`}${pros ? ' Friends who join take those seats.' : ''}</p>
      <span class="lbl" id="held-l">Foxes in this wallet</span><div class="pick" role="group" aria-labelledby="held-l">${[1, 2, 3, 5].map(h => `<button data-h="${h}" aria-pressed="${state.held === h}">${h}</button>`).join('')}</div>
      <div class="list">${crew.map(crewCard).join('')}</div>
      <div class="row"><button id="b-garage">Garage</button>${pros ? '<button id="b-shuffle" class="ghost">New prospects</button>' : ''}<button id="b-lb" class="ghost lb-btn">Leaderboard</button><button id="b-game" class="go">Ride out</button></div>`);
    $('#b-garage').onclick = () => go(state.dir, 'garage'); $('#b-game').onclick = () => go(state.dir, 'game');
    if ($('#b-shuffle')) $('#b-shuffle').onclick = () => { state.prospects = freshProspects(); renderPanel(); build(); };
    $('#b-lb').onclick = () => $('#lb').classList.toggle('open');
    panel.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { state.held = +b.dataset.h; save(); renderPanel(); build(); });
  }
  orbit.yaw = 0.15; orbit.pitch = 0.04; orbit.dist = 9; orbit.auto = true; orbit.min = 4; orbit.max = 30;
  const center = new V3(-0.8, y0 + 1.1, 13.2);
  renderBoard(); $('#lb').hidden = false; fitBoard();
  renderPanel(); build();
  return {
    exit() { token++; world.scene.remove(g); ui(''); $('#lb').hidden = true; $('#lb').classList.remove('open'); },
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
    ui(`<h2>Garage</h2><p class="sub">Every fox has a key on the wall: all 6,000, coloured by skin. Click a key, or find one. Its back weapon is what it fights with.</p>
      ${foxCard(state.fox)}
      <dl class="traits">${F.CATS.filter(c => t[c]).map(c => `<dt>${c}</dt><dd>${esc(plain(t[c]))}</dd>`).join('')}</dl>
      <div class="row"><input id="g-q" inputmode="numeric" placeholder="Fox 1 to 6000" aria-label="Find a fox by number"><button id="g-rand" class="ghost">Random</button></div>
      <label class="lbl" for="g-f">Light up a trait</label><select id="g-f"><option value="">All 6,000 keys</option>${['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Back'].map(c => `<optgroup label="${c}">` + TR.values[c].map((v, i) => [v, i]).sort((a, b) => COUNT[c][a[1]] - COUNT[c][b[1]]).map(([v, i]) => `<option value="${c}|${i}" ${filter && filter[0] === c && +filter[1] === i ? 'selected' : ''}>${esc(plain(v))} (${v[1]}) · ${COUNT[c][i]}</option>`).join('') + '</optgroup>').join('')}</select>
      <p class="stat" id="g-stat"></p>
      <span class="lbl">Guest bike</span><div class="bikes">${BIKES.map((b, i) => `<button data-b="${i}" class="${i === state.bike ? 'on' : ''}">${b.model}</button>`).join('')}</div>
      <div class="row"><button id="g-mount" class="ghost">${mounted ? 'Step off' : 'Mount up'}</button><button id="g-lot" class="ghost">Back to lobby</button><button id="g-ride" class="go">Ride out</button></div>`);
    $('#g-q').onkeydown = e => { if (e.key === 'Enter') { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= N) { state.fox = n; show(); } } };
    $('#g-rand').onclick = () => { state.fox = 1 + Math.floor(Math.random() * N); show(); };
    $('#g-f').onchange = e => { filter = e.target.value ? e.target.value.split('|') : null; const c = applyLit(); $('#g-stat').textContent = filter ? `${c} of 6,000 foxes have ${plain(TR.values[filter[0]][+filter[1]])}.` : ''; };
    panel.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { state.bike = +b.dataset.b; show(); });
    $('#g-mount').onclick = () => { mounted = !mounted; if (cur) remount(cur, mounted); renderPanel(); };
    $('#g-lot').onclick = () => go(state.dir, 'lobby'); $('#g-ride').onclick = () => go(state.dir, 'game');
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

// ---------- spot: the game (a Turf War slice) ----------
const keys = new Set(), taps = new Set();
addEventListener('keydown', e => { if (e.target.closest?.('input,select')) return; const k = e.key.toLowerCase(); keys.add(k); if (!e.repeat) taps.add(k); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault(); });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
const touch = { l: 0, r: 0, gas: 0, brake: 0 };
document.querySelectorAll('#legacy [data-t]').forEach(b => { const k = b.dataset.t; const on = v => e => { e.preventDefault(); if (v && (k === 'atk' || k === 'hop')) taps.add(k === 'atk' ? ' ' : 'e'); touch[k] = v; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', on(1)); b.addEventListener('pointerup', on(0)); b.addEventListener('pointerleave', on(0)); b.addEventListener('pointercancel', on(0)); });

function gameSpot() {
  const P = world.path, y0 = world.y0, scene = world.scene, cfg = world.cfg, RV = RIVALS[cfg.key];
  const hud = $('#hud-ws'), mini = $('#mini'), mctx = mini.getContext('2d'), tagBox = $('#tags');
  const CAP_S = 150, TURF_S = 92, HOOD_END = cfg.zones.hood, ca = P.at(CAP_S), CAP = { x: ca.x, z: ca.z, r: 9 };
  const st = { x: 0, z: -4, th: 0, v: 0, lean: 0, pitch: 0, dist: 0, s: 0, arrived: 0, cruise: true, steerS: 0, ctl: 0, taken: 0, inTurf: 0, fight: 0, banner: 0 };
  const units = [], trail = [{ x: 0, z: 16 }, { x: 0, z: -4 }]; let me = null, token = 0;
  const g = new THREE.Group(); scene.add(g);
  const groundY = (x, z) => { const n = P.nearest(x, z, 1); const road = n.d < ROAD_W / 2 + 0.2 ? P.rh(n.s) + 0.06 : -1e9; const deck = onDeck(x, z) ? world.town.front.y + 0.15 : -1e9; return Math.max(world.hAt(x, z), road, deck); };
  function onDeck(x, z) { const f = world.town.front; return Math.abs(x - f.x) < (cfg.front === 'quay' ? 170 : 70) && z < f.z + 2 && z > f.z - (cfg.front === 'marina' ? 20 : cfg.front === 'quay' ? 13 : 11); }

  // ---- the capture point: a ring on the ground and the owner's flag ----
  const disc = (r0, r1, seg = 72, rings = 1) => { const pos = [], idx = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; for (let j = 0; j <= rings; j++) { const r = lerp(r0, r1, j / rings), x = CAP.x + Math.cos(a) * r, z = CAP.z + Math.sin(a) * r; pos.push(x, groundY(x, z) + 0.05, z); } if (i < seg) for (let j = 0; j < rings; j++) { const k = i * (rings + 1) + j, n = k + rings + 1; idx.push(k, k + 1, n, k + 1, n + 1, n); } } const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); return geo; };
  const ringMat = new THREE.MeshBasicMaterial({ color: RV.color, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, fog: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: RV.color, side: THREE.DoubleSide, transparent: true, opacity: 0.07, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false, forceSinglePass: true });
  const ring = new THREE.Mesh(disc(CAP.r - 0.35, CAP.r), ringMat), fill = new THREE.Mesh(disc(0, CAP.r - 0.35, 72, 6), fillMat); ring.renderOrder = fill.renderOrder = 3; g.add(fill, ring);
  const flagCanvas = document.createElement('canvas'); flagCanvas.width = 512; flagCanvas.height = 300; const flagTex = new THREE.CanvasTexture(flagCanvas); flagTex.colorSpace = THREE.SRGBColorSpace;
  const paintFlag = (bg, name) => { const c = flagCanvas.getContext('2d'); c.fillStyle = bg; c.fillRect(0, 0, 512, 300); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 238, 512, 62); c.fillStyle = '#f2ebdd'; c.textAlign = 'center'; c.font = '86px Anton'; c.fillText(name.split(' ')[0].toUpperCase(), 256, 140); c.font = '600 44px Barlow'; c.fillText(name.split(' ').slice(1).join(' ').toUpperCase() || 'TURF', 256, 206); flagTex.needsUpdate = true; };
  paintFlag(RV.color, RV.club);
  const side = ROAD_W / 2 + 2.2, fp = { x: ca.x - ca.tz * side, z: ca.z + ca.tx * side }, fy = groundY(fp.x, fp.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6.2, 8), new THREE.MeshStandardMaterial({ color: 0x8a8a86, metalness: 0.7, roughness: 0.35 })); pole.position.set(fp.x, fy + 3.1, fp.z); pole.castShadow = true; g.add(pole);
  const clothGeo = new THREE.PlaneGeometry(2.2, 1.3, 12, 4); clothGeo.translate(1.1, 0, 0); const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.8 })); cloth.position.set(fp.x, fy + 5.4, fp.z); cloth.rotation.y = Math.atan2(ca.tx, ca.tz); cloth.castShadow = true; g.add(cloth);
  const clothBase = clothGeo.attributes.position.array.slice();
  // impact puffs
  const puffs = []; for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); m.visible = false; g.add(m); puffs.push({ m, t: -1 }); }
  let puffI = 0; const puff = (x, y, z) => { const p = puffs[puffI++ % puffs.length]; p.m.position.set(x, y, z); p.t = 0; p.m.visible = true; };

  // ---- units: your crew (riders) and the rival crew (on foot at the corner, bikes parked down the block) ----
  const spawnS = CAP_S + 26, spawnAt = k => { const a = P.at(spawnS + k * 3.2), o = -(ROAD_W / 2 + 2.4); return { x: a.x - a.tz * o, z: a.z + a.tx * o, th: Math.atan2(-a.tx, -a.tz) }; };
  const nRivals = isPhone ? 3 : 4;
  // crew formation on the road: [metres behind you, metres to your right] (you ride the right lane)
  const FORM = [[0, 0], [0.6, -2.3], [9.5, -1], [10.5, -3.2]];
  async function spawn() {
    const my = ++token, crew = crewOf();
    const rr = rng(cfg.key.length * 977 + 5), rivals = [], used = new Set(crew.map(c => c.n));
    while (rivals.length < nRivals) { const n = 1 + Math.floor(rr() * N); if (!used.has(n)) { used.add(n); rivals.push({ n, bi: Math.floor(rr() * 4), kind: 'rival' }); } }
    const [cs, rs] = await Promise.all([Promise.all(crew.map(c => rider(c.n, c.bi))), Promise.all(rivals.map(r => parked(r.n, r.bi, 'stand')))]);
    if (my !== token) return;
    cs.forEach((grp, k) => { const u = mkUnit(grp, 'crew', crew[k], k); g.add(grp); const tp = trailAt(FORM[k][0]); u.x = tp.x + Math.cos(tp.th) * FORM[k][1]; u.z = tp.z - Math.sin(tp.th) * FORM[k][1]; grp.position.set(u.x, groundY(u.x, u.z), u.z); });
    me = units[0];
    rs.forEach((grp, k) => {
      const u = mkUnit(grp, 'rival', rivals[k], k), sp = spawnAt(k); g.add(grp);
      grp.position.set(sp.x, groundY(sp.x, sp.z), sp.z); grp.rotation.y = sp.th; u.home = sp;
      foot(u); const a = k / nRivals * Math.PI * 2 + 0.4; u.x = CAP.x + Math.cos(a) * 3.2; u.z = CAP.z + Math.sin(a) * 3.2; u.th = Math.atan2(u.x - CAP.x, u.z - CAP.z);
    });
    renderCrew();
  }
  function mkUnit(grp, team, info, k) {
    const fox = grp.userData.fox, a = arm(fox);
    const u = { g: grp, fox, bike: grp.userData.bike, team, info, k, player: team === 'crew' && k === 0, hp: team === 'rival' ? 150 : 100, max: team === 'rival' ? 150 : 100, x: 0, z: 0, th: 0, v: 0, mounted: grp.userData.mounted, ph: Math.random() * 6, atk: -1, cd: Math.random(), hit: 0, kx: 0, kz: 0, ko: 0, gone: 0, a, w: a.w };
    const el = document.createElement('div'); el.className = `tag ${team}${u.player ? ' me' : ''}`; el.innerHTML = `<b>${u.player ? 'You' : team === 'rival' ? esc(RV.club.split(' ')[0]) : info.kind === 'prospect' ? 'Prospect' : pad(info.n)}</b><i><u></u></i>`; tagBox.append(el); u.el = el; u.bar = el.querySelector('u');
    units.push(u); return u;
  }
  // get off the bike: the bike stays where it is, the fox stands beside it with the weapon in hand
  function foot(u) {
    const grp = u.g; remount(grp, false); grp.rotation.x = grp.rotation.z = 0; grp.updateMatrixWorld(true);
    const p = u.fox.getWorldPosition(new V3()); scene.attach(u.fox); u.x = p.x; u.z = p.z; u.th = grp.rotation.y; u.mounted = false; u.v = 0; holdWeapon(u.a, true);
    u.fox.rotation.set(0, u.th + Math.PI, 0, 'YXZ'); u.fox.scale.setScalar(1);
  }
  function mount(u) { u.g.add(u.fox); u.fox.rotation.set(0, 0, 0); remount(u.g, true); u.mounted = true; holdWeapon(u.a, false); u.atk = -1; if (u.player) { st.x = u.g.position.x; st.z = u.g.position.z; st.th = u.g.rotation.y; st.v = 0; } }
  const trailAt = back => { let d = 0; for (let i = trail.length - 1; i > 0; i--) { const a = trail[i], b = trail[i - 1], l = Math.hypot(a.x - b.x, a.z - b.z); if (d + l >= back) { const t = (back - d) / l; return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), th: Math.atan2(-(a.x - b.x), -(a.z - b.z)) }; } d += l; } const e = trail[0], f = trail[1] || e; return { x: e.x, z: e.z, th: Math.atan2(-(f.x - e.x), -(f.z - e.z)) }; };
  const bikePos = u => u.g.position;
  const alive = u => !u.ko && !u.gone;
  const inRing = u => alive(u) && !u.mounted && Math.hypot(u.x - CAP.x, u.z - CAP.z) < CAP.r;

  // ---- combat ----
  function swing(u) { if (u.atk >= 0 || u.cd > 0 || u.mounted || !alive(u)) return; u.atk = 0; u.struck = false; u.cd = u.w.time + (u.player ? 0.06 : 0.45 + Math.random() * 0.5); }
  function strike(u, t) {
    const fx = -Math.sin(u.th), fz = -Math.cos(u.th);
    for (const o of units) {
      if (o.team === u.team || !alive(o) || o.mounted) continue;
      const dx = o.x - u.x, dz = o.z - u.z, d = Math.hypot(dx, dz) || 1;
      if (d > u.w.reach + 0.55 || (dx * fx + dz * fz) / d < 0.15) continue;
      let dmg = u.w.dmg * (0.85 + Math.random() * 0.3); if (u.team === 'rival') dmg *= o.player ? 0.4 : 0.5; else if (!u.player) dmg *= 0.35;
      o.hp -= dmg; o.hit = 1; o.kx = dx / d * 2.6; o.kz = dz / d * 2.6; puff(o.x, groundY(o.x, o.z) + 1.2, o.z);
      if (o.hp <= 0) { o.hp = 0; o.ko = t; o.atk = -1; }
    }
  }
  function brain(u, dt, t) {
    // returns [goal x, goal z, run?] and swings when in reach
    if (st.taken && u.team === 'rival') { const h = u.home; return [h.x, h.z, 1]; }
    if (st.taken && u.team === 'crew') { const b = bikePos(u); if (u.player && t - st.taken < 3.5) return null; return me.mounted || u.player ? [b.x, b.z, 1] : [CAP.x + Math.cos(u.k * 1.6) * 3, CAP.z + Math.sin(u.k * 1.6) * 3, 0]; }
    let tgt = null, best = 1e9;
    for (const o of units) { if (o.team === u.team || !alive(o) || o.mounted) continue; const dc = Math.hypot(o.x - CAP.x, o.z - CAP.z); if (dc > CAP.r + (u.team === 'rival' ? 9 : 18)) continue; const d = Math.hypot(o.x - u.x, o.z - u.z) + (o.player ? -1.5 : 0); if (d < best) { best = d; tgt = o; } }
    if (!tgt) { const a = u.k * 1.9 + (u.team === 'rival' ? 0.5 : 2.2); return [CAP.x + Math.cos(a) * 3.4, CAP.z + Math.sin(a) * 3.4, 0]; }
    const d = Math.hypot(tgt.x - u.x, tgt.z - u.z), reach = u.w.reach + 0.35;
    if (d < reach * 0.95) { const want = Math.atan2(-(tgt.x - u.x), -(tgt.z - u.z)); let e = want - u.th; e = Math.atan2(Math.sin(e), Math.cos(e)); u.th += clamp(e, -dt * 7, dt * 7); if (Math.abs(e) < 0.5) swing(u); return null; }
    // come at the target from your own side, at arm's length, not into the pile
    const ang = Math.atan2(u.x - tgt.x, u.z - tgt.z) + (u.k % 2 ? 0.35 : -0.35), r = reach * 0.8;
    return [tgt.x + Math.sin(ang) * r, tgt.z + Math.cos(ang) * r, 1];
  }
  function walk(u, gx, gz, run, dt) {
    const dx = gx - u.x, dz = gz - u.z, d = Math.hypot(dx, dz);
    if (d < 0.5) { u.v = lerp(u.v, 0, 1 - Math.exp(-dt * 10)); return d; }
    const want = Math.atan2(-dx, -dz); let e = want - u.th; e = Math.atan2(Math.sin(e), Math.cos(e)); u.th += clamp(e, -dt * 6, dt * 6);
    u.v = lerp(u.v, (run ? (u.team === 'rival' ? 3.7 : 4.2) : 2) * clamp(d / 1.5, 0.3, 1) * (Math.abs(e) > 1.2 ? 0.3 : 1), 1 - Math.exp(-dt * 6));
    return d;
  }
  function stepFoot(u, dt, t) {
    if (u.ko) {
      const k = clamp((t - u.ko) / 0.45, 0, 1); u.fox.rotation.set(-k * Math.PI / 2 * 0.96, u.th + Math.PI, 0, 'YXZ'); u.fox.position.set(u.x, groundY(u.x, u.z) + k * 0.12, u.z);
      brawl(u.fox, { hit: 1, t, fists: true }); u.v = 0;
      const back = u.player ? 3.5 : u.team === 'crew' ? 6 : 9 + st.ctl * 8; // their crew breaks as you take the corner
      if (t - u.ko > back) {
        if (u.team === 'rival' && st.taken) { u.gone = t; u.fox.visible = false; return; }
        u.ko = 0; u.hp = u.max; u.fox.rotation.x = 0;
        const b = u.team === 'rival' ? u.home : bikePos(u); u.x = b.x + 1.2; u.z = b.z + 0.6;
      }
      return;
    }
    let moving = 0;
    if (u.player && !st.cruise) {
      const gas = (keys.has('w') || keys.has('arrowup') || touch.gas) ? 1 : 0, brk = (keys.has('s') || keys.has('arrowdown') || touch.brake) ? 1 : 0;
      const steer = ((keys.has('a') || keys.has('arrowleft') || touch.l) ? 1 : 0) - ((keys.has('d') || keys.has('arrowright') || touch.r) ? 1 : 0);
      u.th += steer * dt * 2.9; u.v = lerp(u.v, (gas - brk * 0.6) * (keys.has('shift') ? 6.2 : 4.4), 1 - Math.exp(-dt * 8));
    } else {
      const goal = brain(u, dt, t);
      if (goal) walk(u, goal[0], goal[1], goal[2], dt); else u.v = lerp(u.v, 0, 1 - Math.exp(-dt * 12));
      if (st.taken && u.team === 'rival' && Math.hypot(u.x - u.home.x, u.z - u.home.z) < 1.2) { u.gone = t; u.fox.visible = false; return; }
      if (st.taken && u.team === 'crew' && !u.player && me.mounted && Math.hypot(u.x - bikePos(u).x, u.z - bikePos(u).z) < 1.3) { mount(u); return; }
      if (st.taken && u.player && st.cruise && Math.hypot(u.x - bikePos(u).x, u.z - bikePos(u).z) < 1.3) { mount(u); st.cruise = true; return; }
    }
    // move, knockback, keep apart, stay off buildings
    const fx = -Math.sin(u.th), fz = -Math.cos(u.th);
    let nx = u.x + fx * u.v * dt + u.kx * dt, nz = u.z + fz * u.v * dt + u.kz * dt; u.kx *= Math.exp(-dt * 6); u.kz *= Math.exp(-dt * 6);
    for (const o of units) { if (o === u || o.mounted || !alive(o)) continue; const dx = nx - o.x, dz = nz - o.z, d = Math.hypot(dx, dz), m = o.team === u.team ? 1.3 : 0.95; if (d < m && d > 1e-3) { nx += dx / d * (m - d) * 0.5; nz += dz / d * (m - d) * 0.5; } }
    for (const c of world.colliders) { if (c.box) { const dx = nx - c.x, dz = nz - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c, px = c.hx + 0.35 - Math.abs(lx), pz = c.hz + 0.35 - Math.abs(lz); if (px > 0 && pz > 0) { let ax = 0, az = 0; if (px < pz) ax = Math.sign(lx) * px; else az = Math.sign(lz) * pz; nx += ax * c.c + az * c.s; nz += -ax * c.s + az * c.c; } } else { const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), m = c.r + 0.35; if (d < m && d > 1e-4) { nx = c.x + dx / d * m; nz = c.z + dz / d * m; } } }
    moving = Math.hypot(nx - u.x, nz - u.z) / Math.max(dt, 1e-4); u.x = nx; u.z = nz;
    if (u.atk >= 0) { u.atk += dt / u.w.time; if (!u.struck && u.atk > 0.5) { u.struck = true; strike(u, t); } if (u.atk >= 1) u.atk = -1; }
    u.cd -= dt; u.hit = Math.max(0, u.hit - dt * 4);
    u.ph += dt * moving * 2.4;
    const amt = clamp(moving / 3.5, 0, 1);
    u.fox.rotation.set(0, u.th + Math.PI, 0, 'YXZ'); u.fox.position.set(u.x, groundY(u.x, u.z) + Math.abs(Math.sin(u.ph)) * 0.05 * amt, u.z);
    brawl(u.fox, { ph: u.ph, amt, atk: u.atk, dual: u.w.dual, fists: u.w.fists, hit: u.hit, t });
  }

  // ---- HUD ----
  tagBox.style.setProperty('--rvc', RV.color);
  hud.hidden = false; $('#touch').hidden = !isPhone; $('#turf').hidden = false; $('#crew').hidden = false; tagBox.hidden = false;
  function renderCrew() {
    $('#crew').innerHTML = units.filter(u => u.team === 'crew').map((u, i) => `<div class="cm" data-i="${i}"><i style="background:${skinCol(u.info.n - 1)}"></i><div><b>${u.player ? 'You' : pad(u.info.n)}${u.info.kind === 'prospect' ? '<em>prospect</em>' : ''}</b><span class="hp"><u></u></span></div><small></small></div>`).join('');
    const w = me.w, b = bars(w), dots = n => '<span class="dots">' + [1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('') + '</span>';
    $('#weap').innerHTML = `<span class="k">Back weapon</span><b>${esc(w.label)}</b><dl><dt>Reach</dt><dd>${dots(b.reach)}</dd><dt>Speed</dt><dd>${dots(b.speed)}</dd><dt>Damage</dt><dd>${dots(b.damage)}</dd></dl><span class="k hint">${isPhone ? 'Swing · Hop on/off' : 'Space or click: swing · E: hop on/off'}</span>`;
  }
  ui(`<h2>Turf War</h2><p class="sub">Ride out of the lot into ${esc(RV.club)} turf, hop off at ${esc(RV.corner)} and take it with your crew. Then ride on through the trees to the water.</p>
    ${foxCard(state.fox, ' · ' + BIKES[state.bike].model)}
    <div class="row"><button id="r-cruise" class="ghost"></button><button id="r-restart" class="ghost">Restart</button><button id="r-lot" class="ghost">Back to lobby</button></div>`);
  panel.classList.add('compact'); panel.classList.toggle('folded', isPhone); panel.querySelector('.fold').textContent = isPhone ? '+' : '–';
  const cruiseBtn = () => { $('#r-cruise').textContent = st.cruise ? 'Take control' : 'Autopilot'; };
  cruiseBtn(); $('#r-cruise').onclick = () => { st.cruise = !st.cruise; cruiseBtn(); };
  $('#r-restart').onclick = () => route(true); $('#r-lot').onclick = () => go(state.dir, 'lobby');
  const banner = (txt, sub = '') => { $('#banner').innerHTML = `<b>${esc(txt)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`; $('#banner').hidden = false; st.banner = 3.2; };
  const MW = 180, MH = 180;
  function drawMini() {
    mctx.clearRect(0, 0, MW, MH); mctx.save(); mctx.translate(MW / 2, MH / 2); mctx.rotate(st.th); mctx.scale(0.4, 0.4); const cx = me && !me.mounted ? me.x : st.x, cz = me && !me.mounted ? me.z : st.z; mctx.translate(-cx, -cz);
    mctx.fillStyle = 'rgba(64,120,140,.75)'; for (let x = cx - 260; x < cx + 260; x += 14) for (let z = cz - 260; z < cz + 260; z += 14) if (cfg.water.mask.call(cfg.water, x, z) > 0.5) mctx.fillRect(x - 7, z - 7, 14, 14);
    mctx.fillStyle = 'rgba(242,235,221,.5)'; for (const f of world.town.footprints) { mctx.save(); mctx.translate(f.x, f.z); mctx.rotate(Math.atan2(f.s, f.c)); mctx.fillRect(-f.hx, -f.hz, f.hx * 2, f.hz * 2); mctx.restore(); }
    // rival turf: a wide band along the road, the club's colour until it's taken
    mctx.strokeStyle = st.taken ? 'rgba(242,103,42,.4)' : RV.color + '66'; mctx.lineWidth = 46; mctx.lineCap = 'butt'; mctx.beginPath(); for (let i = Math.round(TURF_S / P.ds); i <= Math.round(HOOD_END / P.ds); i += 3) { i === Math.round(TURF_S / P.ds) ? mctx.moveTo(P.X[i], P.Z[i]) : mctx.lineTo(P.X[i], P.Z[i]); } mctx.stroke();
    mctx.strokeStyle = '#f2ebdd'; mctx.lineWidth = 9; mctx.lineCap = 'round'; mctx.beginPath(); for (let i = 0; i <= P.N; i += 3) { i ? mctx.lineTo(P.X[i], P.Z[i]) : mctx.moveTo(P.X[i], P.Z[i]); } mctx.stroke();
    mctx.lineWidth = 4; mctx.strokeStyle = st.taken ? '#F2672A' : RV.color; mctx.beginPath(); mctx.arc(CAP.x, CAP.z, CAP.r, 0, Math.PI * 2); mctx.stroke();
    for (const u of units) { if (!alive(u) || u.player) continue; const x = u.mounted ? u.g.position.x : u.x, z = u.mounted ? u.g.position.z : u.z; mctx.fillStyle = u.team === 'rival' ? RV.color : '#F2672A'; mctx.beginPath(); mctx.arc(x, z, 4.5, 0, Math.PI * 2); mctx.fill(); }
    mctx.restore();
    mctx.fillStyle = '#F2672A'; mctx.strokeStyle = '#15120f'; mctx.lineWidth = 2; mctx.beginPath(); mctx.moveTo(MW / 2, MH / 2 - 10); mctx.lineTo(MW / 2 + 7, MH / 2 + 8); mctx.lineTo(MW / 2 - 7, MH / 2 + 8); mctx.closePath(); mctx.stroke(); mctx.fill();
  }
  function hudFrame(t) {
    const pct = st.taken ? 1 : st.ctl, inT = st.s > TURF_S || st.fight, dist = Math.max(0, Math.round(Math.hypot(CAP.x - (me?.mounted ? st.x : me?.x ?? 0), CAP.z - (me?.mounted ? st.z : me?.z ?? 0)) - CAP.r));
    const cr = units.filter(u => u.team === 'crew' && inRing(u)).length, rv = units.filter(u => u.team === 'rival' && inRing(u)).length;
    const turfW = 3 + (st.taken ? 1 : 0), turfR = 5 - (st.taken ? 1 : 0);
    $('#turf').innerHTML = `<span class="k">${st.taken ? 'Turf taken' : inT ? 'Turf War · ' + esc(RV.club) + ' turf' : 'Ride out · ' + esc(RV.club) + ' turf ahead'}</span>
      <b>${st.taken ? (st.arrived ? 'Home by the water' : 'Ride on to the water') : st.fight ? 'Take ' + esc(RV.corner) : 'Ride to ' + esc(RV.corner) + ` · ${dist} m`}</b>
      <div class="ctl"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
      <div class="row2"><span>Bad Fox MC ${Math.round(pct * 100)}%</span><span>${st.fight && !st.taken ? `In the ring: ${cr} vs ${rv}` : ''}</span><span style="color:${RV.color}">${esc(RV.club)}</span></div>
      <span class="k">Turf this week: Bad Fox MC ${turfW} · ${esc(RV.club)} ${turfR}</span>`;
    $('#turf').style.setProperty('--rv', RV.color);
    units.filter(u => u.team === 'crew').forEach((u, i) => { const row = $(`#crew [data-i="${i}"]`); if (!row) return; row.querySelector('u').style.width = u.hp + '%'; row.querySelector('small').textContent = u.ko ? `down ${Math.max(0, Math.ceil((u.player ? 3.5 : 6) - (t - u.ko)))}s` : u.mounted ? 'riding' : st.fight && !st.taken ? 'fighting' : 'on foot'; row.classList.toggle('down', !!u.ko); });
    $('#spd-w').hidden = !me?.mounted; $('#spd').textContent = Math.round(Math.abs(st.v) * 3.6);
    $('#prompt').hidden = true;
    if (me && !st.cruise) {
      if (me.mounted && !st.taken && Math.hypot(st.x - CAP.x, st.z - CAP.z) < CAP.r + 6) { $('#prompt').textContent = isPhone ? 'Hop off to fight' : 'E: hop off and fight'; $('#prompt').hidden = false; }
      else if (!me.mounted && st.taken && Math.hypot(me.x - bikePos(me).x, me.z - bikePos(me).z) < 3) { $('#prompt').textContent = isPhone ? 'Hop on to ride' : 'E: hop on your bike'; $('#prompt').hidden = false; }
    }
    // hide anyone who gets right in front of the lens (a rider catching up, a fox walking past)
    const v = new V3(), nearCam = o => { o.getWorldPosition(v); v.y += 1; return v.distanceTo(camera.position) < 2.6; };
    for (const u of units) if (!u.player) { u.g.visible = !nearCam(u.g); if (!u.gone) u.fox.visible = u.mounted || !nearCam(u.fox); }
    // name tags with health over every fox on foot
    for (const u of units) {
      const show = !u.gone && !u.mounted && (u.team === 'rival' ? st.fight || Math.hypot(u.x - (st.x), u.z - st.z) < 60 : true);
      if (!show) { u.el.hidden = true; continue; }
      v.set(u.x, groundY(u.x, u.z) + (u.ko ? 0.8 : 2.05), u.z); const d = v.distanceTo(camera.position); v.project(camera);
      if (v.z > 1 || d > 45) { u.el.hidden = true; continue; }
      u.el.hidden = false; u.el.style.transform = `translate(${((v.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - v.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%, -100%) scale(${clamp(14 / d, 0.6, 1).toFixed(2)})`; u.bar.style.width = (u.hp / u.max * 100) + '%'; u.el.classList.toggle('down', !!u.ko);
    }
  }

  // ---- the frame ----
  const fwd = new V3(), focus = new V3();
  camera.position.set(0, y0 + 3, 6);
  spawn();
  return {
    st, get units() { return units; }, CAP, fill,
    exit() { token++; scene.remove(g); for (const u of units) { g.remove(u.g); scene.remove(u.fox); } dispose(g); hud.hidden = true; $('#touch').hidden = true; $('#arrive').hidden = true; $('#turf').hidden = true; $('#crew').hidden = true; $('#banner').hidden = true; $('#prompt').hidden = true; tagBox.hidden = true; tagBox.innerHTML = ''; panel.classList.remove('compact', 'folded'); ui(''); },
    click() { if (me && !me.mounted) swing(me); },
    jump(s) { if (!me?.mounted) return; const a = P.at(s); Object.assign(st, { x: a.x - a.tz * 1.9, z: a.z + a.tx * 1.9, th: Math.atan2(-a.tx, -a.tz), v: 12 }); trail.length = 0; for (let k = 30; k >= 0; k -= 2) { const b = P.at(Math.max(0, s - k)); trail.push({ x: b.x - b.tz * 1.9, z: b.z + b.tx * 1.9 }); } for (const u of units) if (u.team === 'crew' && !u.player && u.mounted) { const tp = trailAt(FORM[u.k][0]), x = tp.x + Math.cos(tp.th) * FORM[u.k][1], z = tp.z - Math.sin(tp.th) * FORM[u.k][1]; u.g.position.set(x, groundY(x, z), z); u.th = tp.th; } snapCam = true; },
    update(dt, t) {
      if (!me) { camGoal.set(0, y0 + 3, 6); lookGoal.set(0, y0 + 1, -6); taps.clear(); return focus.set(0, y0, 0); }
      const n = P.nearest(st.x, st.z, 2); st.s = n.i >= 0 ? n.s : st.s;
      const hop = taps.has('e'), hit = taps.has(' ') || taps.has('j'); taps.clear();
      let gas = (keys.has('w') || keys.has('arrowup') || touch.gas) ? 1 : 0, brk = (keys.has('s') || keys.has('arrowdown') || touch.brake) ? 1 : 0;
      let steer = ((keys.has('a') || keys.has('arrowleft') || touch.l) ? 1 : 0) - ((keys.has('d') || keys.has('arrowright') || touch.r) ? 1 : 0);
      if ((gas || brk || steer || hop || hit) && st.cruise) { st.cruise = false; cruiseBtn(); }
      const capD = Math.hypot(st.x - CAP.x, st.z - CAP.z);
      // ---- you, riding ----
      if (me.mounted) {
        if (st.cruise) {
          const ahead = P.at(clamp(st.s + 10 + st.v * 0.6, 0, P.L)), off = 1.9, tx = ahead.x - ahead.tz * off, tz = ahead.z + ahead.tx * off;
          const want = Math.atan2(-(tx - st.x), -(tz - st.z)); let d = want - st.th; d = Math.atan2(Math.sin(d), Math.cos(d));
          steer = clamp(d * 2.2, -1, 1);
          let target = st.arrived ? 0 : (st.s > P.L - 30 ? 6 : clamp(19 - Math.abs(d) * 22, 9, 19));
          if (!st.taken && st.s < CAP_S + 4) target = Math.min(target, clamp((capD - 4) * 0.45, 0, 19));
          gas = st.v < target ? 1 : 0; brk = st.v > target + 1.5 ? 1 : 0;
          if (!st.taken && capD < CAP.r - 2 && st.v < 1.5) { foot(me); st.fight = st.fight || t; }
        } else if (hop && Math.abs(st.v) < 4) { foot(me); if (!st.taken && capD < CAP.r + 14) st.fight = st.fight || t; }
      }
      if (me.mounted) {
        if (st.arrived) { gas = 0; brk = 1; }
        const boost = keys.has('shift') ? 1.6 : 1;
        st.v += (gas * 7.5 * boost - brk * 14 * Math.sign(st.v) - st.v * 0.12 - Math.sign(st.v) * 0.4) * dt;
        if (!gas && Math.abs(st.v) < 0.5) st.v = 0;
        st.v = clamp(st.v, -4, 34);
        st.steerS = lerp(st.steerS, steer, 1 - Math.exp(-dt * 8));
        st.th += st.steerS * dt * 1.9 * clamp(st.v / 6, -1, 1) / (1 + Math.abs(st.v) * 0.035);
        fwd.set(-Math.sin(st.th), 0, -Math.cos(st.th));
        let nx = st.x + fwd.x * st.v * dt, nz = st.z + fwd.z * st.v * dt;
        if (groundY(nx, nz) < 0.35) { nx = st.x; nz = st.z; st.v *= 0.3; }
        for (const c of world.colliders) {
          if (c.box) { const dx = nx - c.x, dz = nz - c.z, lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c, px = c.hx + 0.6 - Math.abs(lx), pz = c.hz + 0.6 - Math.abs(lz); if (px > 0 && pz > 0) { let ax = 0, az = 0; if (px < pz) ax = Math.sign(lx) * px; else az = Math.sign(lz) * pz; nx += ax * c.c + az * c.s; nz += -ax * c.s + az * c.c; st.v *= 0.92; } }
          else { const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), m = c.r + 0.55; if (d < m && d > 1e-4) { nx = c.x + dx / d * m; nz = c.z + dz / d * m; st.v *= 0.9; } }
        }
        st.dist += Math.hypot(nx - st.x, nz - st.z); st.x = nx; st.z = nz;
        const gy = groundY(st.x, st.z), fy = groundY(st.x + fwd.x * 0.8, st.z + fwd.z * 0.8), by = groundY(st.x - fwd.x * 0.8, st.z - fwd.z * 0.8);
        st.pitch = lerp(st.pitch, Math.atan2(fy - by, 1.6), 1 - Math.exp(-dt * 10));
        st.lean = lerp(st.lean, -st.steerS * clamp(Math.abs(st.v) / 14, 0, 1) * 0.42, 1 - Math.exp(-dt * 6));
        me.g.position.set(st.x, gy + (me.bike.userData.hover ? 0.3 + Math.sin(t * 3) * 0.05 : 0), st.z); me.g.rotation.set(st.pitch, st.th, st.lean, 'YXZ');
        spinWheels(me.bike, st.dist); F.idle(me.fox, t, F.POSES.sit, 0.3, -st.steerS * 0.3);
        const last = trail[trail.length - 1]; if (Math.hypot(st.x - last.x, st.z - last.z) > 0.6) { trail.push({ x: st.x, z: st.z }); if (trail.length > 600) trail.shift(); }
        if (!st.inTurf && st.s > TURF_S && !st.taken) { st.inTurf = t; banner(`${RV.club} turf`, `Their corner: ${RV.corner}. Hop off in the ring and take it.`); }
        if (!st.arrived && st.s > P.L - 14) { st.arrived = t; $('#arrive').hidden = false; $('#arrive-t').textContent = st.taken ? `${cfg.name}: corner taken, crew home by the water.` : `${cfg.name}: you made it to the water.`; }
      } else {
        // on foot: swing, hop back on
        if (hit) swing(me);
        if (hop && Math.hypot(me.x - bikePos(me).x, me.z - bikePos(me).z) < 3) { mount(me); }
        else if (st.cruise && !st.taken) { /* the brain fights for you */ }
      }
      // ---- crew riders follow your line; they hop off when you're fighting ----
      units.forEach((u, i) => {
        if (u.player || u.team !== 'crew' || !u.mounted) return;
        const [bk, lat] = FORM[u.k], tp = trailAt(bk), x = tp.x + Math.cos(tp.th) * lat, z = tp.z - Math.sin(tp.th) * lat;
        const p = u.g.position, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), sp = Math.min(d / dt, Math.max(Math.abs(st.v) + 6, 10) * (d > 0.3 ? 1 : d / 0.3));
        const mx = d > 1e-3 ? dx / d * sp * dt : 0, mz = d > 1e-3 ? dz / d * sp * dt : 0;
        u.dist = (u.dist || 0) + Math.hypot(mx, mz); u.th = d > 0.05 ? lerp(u.th, Math.atan2(-dx, -dz), 1 - Math.exp(-dt * 6)) : u.th;
        const gy = groundY(p.x + mx, p.z + mz); p.set(p.x + mx, gy, p.z + mz); u.g.rotation.set(0, u.th, 0);
        spinWheels(u.bike, u.dist); F.idle(u.fox, t + u.k, F.POSES.sit, 0.4);
        if (!me.mounted && !st.taken && d < 0.8) foot(u);
      });
      // ---- everybody on foot ----
      for (const u of units) if (!u.mounted && !u.gone) stepFoot(u, dt, t);
      // ---- control of the corner ----
      if (!st.fight && units.some(u => u.team === 'crew' && inRing(u))) st.fight = t;
      if (st.fight && !st.taken) {
        const cr = units.filter(u => u.team === 'crew' && inRing(u)).length, rv = units.filter(u => u.team === 'rival' && inRing(u)).length;
        st.ctl = clamp(st.ctl + dt * (cr > 0 && rv === 0 ? 0.05 + 0.01 * cr : cr > rv ? 0.03 : rv > cr ? -0.02 : 0.008), 0, 1);
        if (st.ctl >= 1) {
          st.taken = t; ringMat.color.set('#F2672A'); fillMat.color.set('#F2672A'); paintFlag('#F2672A', 'Bad Fox MC');
          banner(`${RV.corner[0].toUpperCase() + RV.corner.slice(1)} is Bad Fox turf`, 'Turf this week: Bad Fox MC 4 · ' + RV.club + ' 4. Ride on to the water.');
          for (const u of units) if (u.team === 'crew' && u.ko) { u.ko = 0; u.hp = 60; u.fox.rotation.x = 0; }
        }
      }
      fillMat.opacity = 0.05;
      if (st.fight && !st.taken) { fillMat.color.set(RV.color).lerp(new THREE.Color('#F2672A'), st.ctl); }
      // flag cloth
      const cp = clothGeo.attributes.position; for (let i = 0; i < cp.count; i++) { const x = clothBase[i * 3]; cp.setZ(i, Math.sin(x * 2.6 - t * 5) * 0.12 * (x / 2.2)); } cp.needsUpdate = true; clothGeo.computeVertexNormals();
      for (const p of puffs) if (p.t >= 0) { p.t += dt; const k = p.t / 0.3; p.m.scale.setScalar(0.6 + k * 1.6); p.m.material.opacity = (1 - k) * 0.55; if (k >= 1) { p.t = -1; p.m.visible = false; } }
      if (st.banner > 0 && (st.banner -= dt) <= 0) $('#banner').hidden = true;
      // ---- camera ----
      const px = me.mounted ? st.x : me.x, pz = me.mounted ? st.z : me.z, th = me.mounted ? st.th : me.th, gy = groundY(px, pz);
      fwd.set(-Math.sin(th), 0, -Math.cos(th));
      if (st.arrived && t - st.arrived > 1.5) {
        const e = P.at(P.L), ang = Math.atan2(-e.tx, -e.tz) + Math.sin((t - st.arrived) * 0.15) * 0.75;
        camGoal.set(px + Math.sin(ang) * 8, gy + 3.4, pz + Math.cos(ang) * 8); lookGoal.set(px + e.tx * 7, gy + 1.4, pz + e.tz * 7);
      } else if (me.mounted) {
        const back = 6.2 + Math.abs(st.v) * 0.06, up = 2.3 + Math.abs(st.v) * 0.02;
        camGoal.set(px - fwd.x * back, gy + up, pz - fwd.z * back); lookGoal.set(px + fwd.x * 5, gy + 1.3, pz + fwd.z * 5);
      } else if (st.fight && (!st.taken || t - st.taken < 4) && Math.hypot(px - CAP.x, pz - CAP.z) < CAP.r + 8) {
        // in the fight: stand back from the ring, behind you, looking across the corner
        const dx = px - CAP.x, dz = pz - CAP.z, d = Math.hypot(dx, dz), ox = d > 2 ? dx / d : -fwd.x, oz = d > 2 ? dz / d : -fwd.z;
        camGoal.set(px + ox * 7 + oz * 2, gy + 4.6, pz + oz * 7 - ox * 2); lookGoal.set(lerp(px, CAP.x, 0.55), gy + 0.6, lerp(pz, CAP.z, 0.55));
      } else {
        // on foot: over the shoulder
        camGoal.set(px - fwd.x * 7.4 + fwd.z * 1.6, gy + 4.1, pz - fwd.z * 7.4 - fwd.x * 1.6); lookGoal.set(px + fwd.x * 3.5, gy + 0.9, pz + fwd.z * 3.5);
      }
      const minY = world.hAt(camGoal.x, camGoal.z) + 1.0; if (camGoal.y < minY) camGoal.y = minY;
      hudFrame(t); drawMini();
      return focus.set(px, gy, pz);
    },
  };
}

// ---------- routing ----------
const SPOTS = { lobby: lobbySpot, garage: garageSpot, game: gameSpot };
let routing = Promise.resolve();
function go(dir, s) { routing = routing.then(() => route(dir, s)); return routing; }
async function route(dir = state.dir, s = state.spot) {
  state.dir = dir; state.spot = s;
  document.querySelectorAll('#legacy [data-dir]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dir === dir));
  document.querySelectorAll('#legacy [data-spot]').forEach(b => b.setAttribute('aria-pressed', b.dataset.spot === s));
  $('#dname').textContent = DIRECTIONS[dir].name; $('#dshort').textContent = DIRECTIONS[dir].short; $('#dblurb').textContent = DIRECTIONS[dir].blurb;
  await setWorld(dir);
  if (spot) spot.exit();
  spot = SPOTS[s](); document.body.classList.toggle('in-game', s === 'game');
  snapCam = true; game.onRoute?.(dir, s);
}
document.querySelectorAll('#legacy [data-dir]').forEach(b => b.onclick = () => go(b.dataset.dir, state.spot));
document.querySelectorAll('#legacy [data-spot]').forEach(b => b.onclick = () => go(state.dir, b.dataset.spot));
$('#arrive-lot').onclick = () => go(state.dir, 'lobby');
$('#arrive-next').onclick = () => go(ORDER[(ORDER.indexOf(state.dir) + 1) % 3], 'game');

// ---------- what the HUD reads ----------
export const game = {
  paused: false, onFrame: null, onRoute: null, state, go, camera, renderer, keys, taps, touch, canvas, stage, crewOf, skinCol, TR, F, BIKES, WALLET, RIVALS, DIRECTIONS, bars, resolve,
  get world() { return world; }, get spot() { return spot; }, get t() { return clock.t; }, snap() { snapCam = true; },
};

// ---------- loop ----------
let last = performance.now(), snapCam = true, fpsAcc = 0, fpsN = 0;
const clock = { t: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = game.paused ? 0 : Math.min(0.05, (now - last) / 1000); last = now; clock.t += dt; shared.time.value = clock.t;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { window.__fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  if (!world || !spot) return;
  const focus = spot.update(dt, clock.t) || camGoal;
  const k = snapCam ? 1 : 1 - Math.exp(-dt * (state.spot === 'game' ? 6 : 3));
  if (window.__free) { camera.position.set(...window.__free[0]); look.set(...window.__free[1]); } else { camera.position.lerp(camGoal, k); look.lerp(lookGoal, snapCam ? 1 : 1 - Math.exp(-dt * 8)); } camera.lookAt(look); snapCam = false;
  world.scene.children[0].position.copy(camera.position);
  world.tick(dt, clock.t, focus);
  grade.uniforms.uTime.value = clock.t % 100;
  renderer.info.reset(); composer.render(dt); window.__info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  game.onFrame?.(dt, clock.t);
}
routing = routing.then(() => route());
await routing;
requestAnimationFrame(frame);

// ---------- capture hooks for screenshots and video (local dev only) ----------
if (location.hostname === 'localhost') {
  window.__ws = { game, state, go, get world() { return world; }, get spot() { return spot; }, camera, renderer, orbit, keys, touch };
  window.__cap = {
    async shot(name) { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const b = await new Promise(r => canvas.toBlob(r, 'image/png')); await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: b }); return name; },
    async record(sec, name) {
      const s = canvas.captureStream(30); const rec = new MediaRecorder(s, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 12e6 }); const parts = [];
      rec.ondataavailable = e => parts.push(e.data); rec.start(500); await new Promise(r => setTimeout(r, sec * 1000)); rec.stop(); await new Promise(r => rec.onstop = r);
      await fetch(`/__capture?name=${encodeURIComponent(name)}`, { method: 'POST', body: new Blob(parts, { type: 'video/webm' }) }); return name;
    },
  };
}
