// Shared core for the three market directions: renderer, data, fox composer, callouts, router, UI helpers.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as F from './fox.js';

export { THREE, F };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ada = n => '₳ ' + Math.round(n).toLocaleString('en-US');
export const plain = v => String(v).replace(/^\(\w\)\s*/, '');
export const pad = n => String(n).padStart(4, '0');
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* ---------- renderer ---------- */
export const canvas = $('#c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const pmrem = new THREE.PMREMGenerator(renderer);
export const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

/* ---------- data ---------- */
export const DATA = await (await fetch('catalogue.json')).json();
let map = null;
try { const r = await fetch('parts.json'); if (r.ok) map = await r.json(); } catch { }
if (!map) { // local preview: serve the seed folder from the repo root
  const need = await (await fetch('parts_needed.json')).json();
  map = { parts: Object.fromEntries(need.map(s => [s, `/.seed/prototype/parts/${s}.glb`])),
    bikes: Object.fromEntries(['0003', '0004', '0005', '0007'].map(b => [b, `/.seed/prototype/assets/moto${b}.glb`])),
    badge: '/.seed/brand/bfmc-badge-transparent.png' };
}
F.setParts(map.parts);
export const ASSET = map;
$$('img[data-badge]').forEach(i => (i.src = map.badge));

export const LIST = DATA.listings;
export const MINE = DATA.yours;
export const byId = id => LIST.find(f => f.id === +id) || MINE.find(f => f.id === +id);
export const CATS = F.CATS;
export const pct = (c, v) => 100 * (DATA.counts[c][v] || 0) / DATA.total;
export const pctTxt = p => p < 1 ? p.toFixed(2) + '%' : p.toFixed(1) + '%';
export const TIERS = [['Legendary', 60, '#F2672A'], ['Epic', 600, '#E9C98F'], ['Rare', 2000, '#9DB3C4'], ['Common', 1e9, '#8E877D']];
export const tier = rank => { const t = TIERS.find(t => rank <= t[1]); return { name: t[0], color: t[2] }; };
export const traitFloor = (c, v) => { const p = pct(c, v); return Math.round(DATA.floor * (1 + 6 / Math.max(p, 0.4)) / 5) * 5; }; // mock
export const BIKES = [
  { id: '0007', model: 'Hog', seat: 0.62 }, { id: '0005', model: 'Lowrider', seat: 0.5 },
  { id: '0003', model: 'Dirt Bike', seat: 0.25 }, { id: '0004', model: 'Hover Bike', seat: 0.3 }];

/* ---------- loading ---------- */
const prog = $('#prog');
F.net.listeners.add(() => { const p = F.net.total ? F.net.loaded / F.net.total : 1; prog.style.width = (p * 100) + '%'; prog.style.opacity = p >= 1 ? 0 : 1; });
export const makeFox = t => F.composeFox(t);
const gl = new GLTFLoader(); const bikeCache = {};
export async function makeBike(id, len = 2.3) {
  bikeCache[id] ||= gl.loadAsync(ASSET.bikes[id]);
  const g = await bikeCache[id]; const m = g.scene.clone(true);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const box = new THREE.Box3().setFromObject(m); const size = box.getSize(new THREE.Vector3());
  const s = len / Math.max(size.x, size.z); m.scale.setScalar(s);
  const b2 = new THREE.Box3().setFromObject(m); const c = b2.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -b2.min.y, -c.z);
  const wrap = new THREE.Group(); wrap.add(m);
  if (size.x > size.z) m.rotation.y = 0; // long axis along x
  return wrap;
}

/* ---------- textures ---------- */
export function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); }
  return t;
}
export const noise = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3); } };

/* ---------- callouts: trait labels pinned to the fox's bones ---------- */
const ANCHOR = { Skin: 'Pelvis', Clothes: 'Spine1', Headwear: 'HeadNub', Eyewear: 'Head', Ear: 'Head', Back: 'Spine2' };
const labels = $('#labels'), svg = $('#labels svg');
let items = null;
export function callouts(fox, { compact = false } = {}) {
  clearCallouts(); const t = fox.userData.traits; items = [];
  CATS.forEach((c, k) => {
    if (!t[c] || t[c] === 'None') return;
    const p = pct(c, t[c]);
    const el = document.createElement('div'); el.className = 'co' + (p < 2 ? ' hot' : '');
    el.innerHTML = `<b>${c}</b>${esc(plain(t[c]))}${compact ? '' : ` <i>${pctTxt(p)} · ${DATA.counts[c][t[c]]} foxes</i>`}`;
    labels.append(el); items.push({ el, fox, bone: ANCHOR[c], side: k % 2 ? -1 : 1, dy: (k - 2.5) * 34 });
  });
}
export function clearCallouts() { $$('.co', labels).forEach(e => e.remove()); svg.textContent = ''; items = null; }
const v3 = new THREE.Vector3();
export function drawCallouts(cam, spread = 150) {
  if (!items) return; svg.textContent = ''; const w = innerWidth, h = innerHeight;
  for (const it of items) {
    const b = it.fox.userData.bones[it.bone]; if (!b) { it.skip = true; continue; }
    const p = b.getWorldPosition(v3).project(cam); it.x = (p.x + 1) / 2 * w; it.y = (1 - p.y) / 2 * h; it.ly = it.y + it.dy * 0.7;
  }
  for (const side of [-1, 1]) {
    const col = items.filter(it => !it.skip && it.side === side).sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < col.length; i++) col[i].ly = Math.max(col[i].ly, col[i - 1].ly + 44);
  }
  const sp = w < 700 ? spread * 0.45 : spread;
  for (const it of items) {
    if (it.skip) continue;
    const lx = it.x + it.side * sp;
    const ew = it.el.offsetWidth; it.el.style.left = Math.min(w - ew - 8, Math.max(8, it.side > 0 ? lx : lx - ew)) + 'px'; it.el.style.top = it.ly + 'px';
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    l.setAttribute('points', `${it.x},${it.y} ${lx - it.side * 16},${it.ly} ${lx},${it.ly}`);
    const d = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); d.setAttribute('cx', it.x); d.setAttribute('cy', it.y); d.setAttribute('r', 3.2);
    svg.append(l, d);
  }
}

/* ---------- UI helpers ---------- */
export function toast(html, ms = 3600) {
  const t = $('#toast'); t.innerHTML = html; t.hidden = false; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.classList.remove('in'); setTimeout(() => (t.hidden = true), 300); }, ms);
}
export const MOCK_LINE = 'Mock: nothing is signed, sent or bought. No wallet is touched.';
// a confirm dialog for buy, list and offer actions
export function confirmMock(title, rows, cta) {
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>
      <dl>${rows.map(([k, v, cls]) => `<div class="${cls || ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="mockline">${MOCK_LINE}</p>
      <div class="row"><button class="btn ghost" data-a="0">Back</button><button class="btn" data-a="1">${esc(cta)}</button></div></div>`;
    m.hidden = false; $('.btn[data-a="1"]', m).focus();
    const done = v => { m.hidden = true; m.innerHTML = ''; removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    addEventListener('keydown', key);
    m.onclick = e => { const a = e.target.closest('[data-a]'); if (a) done(a.dataset.a === '1'); else if (e.target === m) done(false); };
  });
}
export const fees = p => ({ club: Math.round(p * 0.02), royalty: Math.round(p * 0.05), net: Math.round(p * 0.93) });
export function traitRows(f, { floors = true } = {}) {
  return CATS.map(c => {
    const v = f[c]; const none = !v || v === 'None'; const p = pct(c, none ? 'None' : v);
    return `<li class="${p < 2 ? 'hot' : ''}"><span class="k">${c}</span><span class="v">${none ? 'None' : esc(plain(v))}</span>
      <span class="bar"><i style="width:${Math.max(3, Math.min(100, 100 - Math.log10(p * 10 + 1) * 38))}%"></i></span>
      <span class="p">${pctTxt(p)}</span>${floors ? `<span class="fl">${ada(traitFloor(c, none ? 'None' : v))}</span>` : ''}</li>`;
  }).join('');
}
export function spark(values, w = 260, h = 64) {
  const mn = Math.min(...values) * 0.95, mx = Math.max(...values) * 1.02;
  const pts = values.map((v, i) => [i / (values.length - 1) * w, h - (v - mn) / (mx - mn) * (h - 8) - 4]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d} L${w} ${h} L0 ${h}Z" class="a"/><path d="${d}" class="l"/>${pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="2.4"/>`).join('')}</svg>`;
}

/* ---------- snapshot: render an object to an image (thumbnails) ---------- */
const snapRT = new THREE.WebGLRenderTarget(256, 320, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
export function snapshot(scene, camera, w = 256, h = 320) {
  snapRT.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const prev = renderer.getRenderTarget(); renderer.setRenderTarget(snapRT); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera);
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(snapRT, 0, 0, w, h, px); renderer.setRenderTarget(prev);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  g.putImageData(img, 0, 0); return c.toDataURL('image/png');
}

/* ---------- router ---------- */
const dirs = {}; let cur = null, curName = null, busy = Promise.resolve();
export const register = (name, mod) => (dirs[name] = mod);
export const state = { dir: null, view: null, id: null };
export function go(dir, view = 'browse', id = null, push = true) {
  busy = busy.then(async () => {
    const mod = dirs[dir]; if (!mod) return;
    if (curName !== dir) {
      if (cur) { cur.leave?.(); $(`#ui-${curName}`).hidden = true; }
      clearCallouts(); document.body.dataset.dir = dir;
      $$('#dirs a').forEach(a => a.setAttribute('aria-current', a.dataset.dir === dir ? 'page' : 'false'));
      $(`#ui-${dir}`).hidden = false;
      if (!mod.ready) { $('#busy').hidden = false; mod.ready = mod.init(); }
      await mod.ready; $('#busy').hidden = true;
      cur = mod; curName = dir; resize();
    }
    Object.assign(state, { dir, view, id });
    await mod.show(view, id);
    if (push) { const h = '#' + [dir, view !== 'browse' ? view : '', id || ''].filter(Boolean).join('-'); if (location.hash !== h) history.replaceState(null, '', h); }
  }).catch(e => { console.error(e); toast('Something failed to load: ' + esc(e.message)); });
  return busy;
}
window.__go = go;
function fromHash() { const [d, v, id] = location.hash.slice(1).split('-'); go(dirs[d] ? d : 'shop', v || 'browse', id || null, false); }
addEventListener('hashchange', fromHash);
$$('#dirs a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.dataset.dir); }));

export function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  cur?.resize?.(w, h);
}
addEventListener('resize', resize);

let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (cur) cur.frame(now / 1000, dt);
});
export function start() { resize(); fromHash(); }
