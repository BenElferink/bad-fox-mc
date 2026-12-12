// Direction C: the Burner. The market is an app ("Backlot") on your in-game phone, used on a night street in the county.
import { THREE, F, $, $$, esc, ada, plain, pad, DATA, LIST, MINE, byId, CATS, pct, pctTxt, tier, canvasTex, noise, makeFox, makeBike, callouts, clearCallouts, drawCallouts, toast, confirmMock, fees, register, go, renderer, envTex, reduced, MOCK_LINE, BIKES, snapshot } from './app.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const V3 = THREE.Vector3;
const ui = $('#ui-phone');
let scene, camera, composer, me, myBike, glow, meet = null, beam, ring, meetKey, view = 'browse', sel = null, meetT = 0;
const foxes = new Map(); // id -> obj (spawn on meet-up)
const face = {}, full = {}, bikeImg = {};
const cam = { p: new V3(-1.8, 1.7, 6.2), l: new V3(0.6, 1.2, 0), tp: new V3(), tl: new V3() };
const SPOT = new V3(2.7, 0, 0.9);
const DISTRICTS = ['Dockside', 'Old Town', 'Redline Hills', 'Saltflats', 'The Yards'];
const where = f => { const d = DISTRICTS[f.id % 5]; const mi = ((f.id * 37) % 29) / 10 + 0.2; return { d, mi: mi.toFixed(1) }; };
const posted = []; // your listings

/* ---------- world ---------- */
async function build() {
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x07070c); scene.fog = new THREE.FogExp2(0x0b0a14, 0.035);
  scene.environment = envTex; scene.environmentIntensity = 0.08;
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 160);
  // wet road: a reflector under a patchy asphalt layer
  const refl = new Reflector(new THREE.PlaneGeometry(90, 30), { textureWidth: Math.min(1024, innerWidth * 0.5), textureHeight: Math.min(1024, innerHeight * 0.5), color: 0x7a7a82, clipBias: 0.003 });
  refl.rotation.x = -Math.PI / 2; scene.add(refl);
  const wet = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 30; i++) { const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 100; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } }, [4, 2]);
  const asph = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#26252a'; g.fillRect(0, 0, w, h); noise(g, w, h, 20000, 0.35); }, [16, 6]);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(90, 30), new THREE.MeshStandardMaterial({ map: asph, roughness: 0.7, transparent: true, opacity: 0.84, alphaMap: wet }));
  road.rotation.x = -Math.PI / 2; road.position.y = 0.004; road.receiveShadow = true; scene.add(road);
  const dash = new THREE.MeshStandardMaterial({ color: 0xe9dfc8, emissive: 0xe9dfc8, emissiveIntensity: 0.15, roughness: 0.6 });
  for (let x = -40; x < 40; x += 4) { const d = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.14), dash); d.rotation.x = -Math.PI / 2; d.position.set(x, 0.008, -0.6); scene.add(d); }
  // sidewalks + curbs
  const conc = new THREE.MeshStandardMaterial({ color: 0x3a3a3f, roughness: 0.85 });
  const walkFar = new THREE.Mesh(new THREE.BoxGeometry(90, 0.16, 9), conc); walkFar.position.set(0, 0.08, -7.9); walkFar.receiveShadow = true; scene.add(walkFar);
  const walkNear = new THREE.Mesh(new THREE.BoxGeometry(90, 0.16, 4), conc); walkNear.position.set(0, 0.08, 5.6); walkNear.receiveShadow = true; scene.add(walkNear);
  // buildings: tall blocks with lit windows over a row of storefronts
  const winTex = () => canvasTex(256, 512, (g, w, h) => { g.fillStyle = '#141318'; g.fillRect(0, 0, w, h); for (let y = 12; y < h; y += 30) for (let x = 10; x < w; x += 24) { const on = Math.random() < 0.35; g.fillStyle = on ? (Math.random() < 0.75 ? '#ffc98a' : '#a9c8ff') : '#0b0b0e'; g.globalAlpha = on ? 0.45 + Math.random() * 0.55 : 1; g.fillRect(x, y, 12, 17); } g.globalAlpha = 1; });
  const shopTex = (txt, hue) => canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#0d0c10'; g.fillRect(0, 0, w, h); g.fillStyle = hue; g.font = '62px Anton'; g.textAlign = 'center'; g.fillText(txt, w / 2, 70);
    const gr = g.createLinearGradient(0, 100, 0, 256); gr.addColorStop(0, 'rgba(255,214,160,.85)'); gr.addColorStop(1, 'rgba(255,170,110,.35)'); g.fillStyle = gr; g.fillRect(24, 104, 300, 140); g.fillStyle = '#0d0c10'; for (let x = 24; x < 324; x += 75) g.fillRect(x, 104, 5, 140); g.fillStyle = '#1b1a20'; g.fillRect(350, 104, 120, 152); });
  const signs = [['DOCKSIDE PAWN', '#ffb36b'], ['TACOS 24H', '#f2ebdd'], ['TIRES · TUNING', '#ff7a4a'], ['LAUNDROMAT', '#bfe3ff'], ['LIQUOR', '#f2ebdd'], ['NIGHT OWL DINER', '#ffb36b'], ['BARBER', '#bfe3ff']];
  let x = -40, si = 0;
  while (x < 40) {
    const w = 7 + Math.random() * 5, h = 11 + Math.random() * 14, z = -12.5 - Math.random() * 1.5;
    const wt = winTex(); wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(w / 6, h / 12);
    const m = new THREE.MeshStandardMaterial({ color: [0x2b2a30, 0x35292a, 0x283038][si % 3], roughness: 0.9, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: 0.7 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 6), m); b.position.set(x + w / 2, h / 2 + 3.6, z - 3); scene.add(b);
    const [txt, hue] = signs[si++ % signs.length];
    const front = new THREE.Mesh(new THREE.BoxGeometry(w, 3.6, 6), new THREE.MeshStandardMaterial({ color: 0x1a191d, roughness: 0.8 })); front.position.set(x + w / 2, 1.8, z - 3); scene.add(front);
    const st = shopTex(txt, hue);
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.4, 3.4), new THREE.MeshStandardMaterial({ map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 1.1, roughness: 0.4 })); sm.position.set(x + w / 2, 1.75, z + 0.02); scene.add(sm);
    const aw = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.08, 1.1), new THREE.MeshStandardMaterial({ color: [0x7a2418, 0x23343f, 0x3b3b3f][si % 3], roughness: 0.7 })); aw.position.set(x + w / 2, 3.55, z + 0.55); aw.rotation.x = 0.18; scene.add(aw);
    x += w + 0.15;
  }
  // street lamps (sodium)
  const pole = new THREE.MeshStandardMaterial({ color: 0x1d1d21, metalness: 0.7, roughness: 0.5 }), head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffa65a, emissiveIntensity: 8 });
  for (const [lx, lz, s] of [[-9, 4.3, -1], [6, 4.3, -1], [-2, -4.2, 1], [13, -4.2, 1]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2), pole); p.position.set(lx, 3.1, lz); scene.add(p);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.4), pole); arm.position.set(lx, 6.1, lz + s * 0.7); scene.add(arm);
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.7), head); hd.position.set(lx, 6.0, lz + s * 1.3); scene.add(hd);
    const l = new THREE.SpotLight(0xffa65a, 90, 16, 0.85, 0.6, 1.4); l.position.set(lx, 5.9, lz + s * 1.3); l.target.position.set(lx, 0, lz + s * 1.6); scene.add(l, l.target);
    if (lx === 6) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0005; }
  }
  scene.add(new THREE.HemisphereLight(0x4a5a8a, 0x120c0a, 0.35));
  const moon = new THREE.DirectionalLight(0x8ea4d8, 0.35); moon.position.set(-8, 12, 6); scene.add(moon);
  // trees on the far sidewalk
  const leaf = new THREE.MeshStandardMaterial({ color: 0x18241c, roughness: 1 }), trunk = new THREE.MeshStandardMaterial({ color: 0x241a14 });
  for (const tx of [-17, 21]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.4), trunk); t.position.set(tx, 1.2, -5.6); scene.add(t); const c = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), leaf); c.position.set(tx, 3.1, -5.6); c.scale.y = 1.2; scene.add(c); }
  // sky glow
  const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 v;void main(){float h=clamp(v.y,0.,1.);vec3 col=mix(vec3(.16,.09,.12),vec3(.02,.02,.05),smoothstep(0.,.35,h));gl_FragColor=vec4(col,1.);}' }));
  scene.add(sky);
  // you and your bike
  me = await makeFox(MINE[0]); me.position.set(0.1, 0, 3.1); me.rotation.y = 0.75; scene.add(me);
  glow = new THREE.PointLight(0xa9cfff, 2.5, 2.5, 1.5); glow.position.set(0.45, 1.3, 3.5); scene.add(glow);
  myBike = await makeBike(BIKES[0].id, 2.3); myBike.position.set(-2.0, 0, 1.7); myBike.rotation.y = 0.25; scene.add(myBike);
  const blobT = canvasTex(128, 128, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,.95)'); r.addColorStop(0.5, 'rgba(0,0,0,.6)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const blob = (x, z, sx, sz, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), new THREE.MeshBasicMaterial({ map: blobT, transparent: true, depthWrite: false })); m.rotation.set(-Math.PI / 2, 0, ry); m.position.set(x, 0.045, z); m.renderOrder = 2; scene.add(m); };
  blob(-2.0, 1.7, 2.9, 1.1, 0.25); blob(0.1, 3.1, 1.1, 1.1, 0);
  // meet-up beam and ring
  beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 7, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xF2672A, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.copy(SPOT).setY(3.5); scene.add(beam);
  ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 0.95, 64), new THREE.MeshBasicMaterial({ color: 0xF2672A, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.copy(SPOT).setY(0.02); scene.add(ring);
  meetKey = new THREE.SpotLight(0xffe2c0, 0, 9, 0.5, 0.6, 1.2); meetKey.position.set(SPOT.x - 1.2, 3.4, SPOT.z + 3.2); meetKey.target.position.copy(SPOT).setY(1); scene.add(meetKey, meetKey.target);
  // listed foxes: composed once, snapshotted for the app, then waiting off-stage for a meet-up
  const studio = new THREE.Scene(); studio.environment = envTex; studio.environmentIntensity = 0.6;
  studio.add(new THREE.HemisphereLight(0xdfe4f0, 0x2a1d14, 0.9)); const k = new THREE.DirectionalLight(0xfff0e0, 2.2); k.position.set(2, 3, 4); studio.add(k); const r = new THREE.DirectionalLight(0xF2672A, 2.5); r.position.set(-3, 2, -3); studio.add(r);
  const sc = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const all = [...LIST, ...MINE];
  const objs = await Promise.all(all.map(f => makeFox(f)));
  all.forEach((f, i) => {
    const o = objs[i]; F.pose(o, F.POSES.stand); studio.add(o); o.rotation.y = 0.3;
    sc.position.set(0.25, 1.5, 1.9); sc.lookAt(0, 1.42, 0); face[f.id] = snapshot(studio, sc, 160, 160);
    sc.position.set(0.4, 1.0, 4.4); sc.lookAt(0, 0.9, 0); full[f.id] = snapshot(studio, sc, 300, 360);
    studio.remove(o); o.rotation.y = 0; o.visible = false; o.position.copy(SPOT); scene.add(o); foxes.set(f.id, o);
  });
  const bks = await Promise.all(BIKES.map(b => makeBike(b.id, 2.2)));
  bks.forEach((o, i) => { o.rotation.y = -0.7; studio.add(o); sc.position.set(0, 1.4, 5); sc.lookAt(0, 0.55, 0); bikeImg[BIKES[i].id] = snapshot(studio, sc, 240, 160); studio.remove(o); });
  composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.86)); composer.addPass(new OutputPass());
}

/* ---------- the app ---------- */
const MAP_PTS = { Dockside: [70, 150], 'Old Town': [150, 95], 'Redline Hills': [250, 60], Saltflats: [260, 165], 'The Yards': [120, 190] };
function turfMap() {
  const pins = LIST.slice(0, 12).map(f => { const w = where(f); const [x, y] = MAP_PTS[w.d]; const jx = ((f.id * 13) % 50) - 25, jy = ((f.id * 7) % 36) - 18; return `<g class="pin" data-id="${f.id}" transform="translate(${x + jx},${y + jy})"><circle r="${f.rank <= 100 ? 6 : 4.5}" fill="${tier(f.rank).color}"/></g>`; }).join('');
  return `<svg viewBox="0 0 330 230" class="turf" role="img" aria-label="Turf map with listings near you">
    <path d="M0 0H330V230H0Z" fill="#141319"/>
    <path d="M0 120 C60 110 90 160 140 150 S230 110 330 130" stroke="#1f3140" stroke-width="16" fill="none"/>
    <path d="M10 20 L120 30 L140 120 L20 140Z" fill="#1c1b22" stroke="#2c2a33"/><path d="M125 30 L210 20 L230 115 L145 120Z" fill="#201d22" stroke="#2c2a33"/>
    <path d="M215 18 L320 25 L315 110 L235 115Z" fill="#231b1b" stroke="#4a2a20"/><path d="M200 135 L320 140 L315 220 L205 215Z" fill="#1d1c18" stroke="#2c2a33"/><path d="M30 160 L190 150 L195 220 L40 222Z" fill="#1b1d1d" stroke="#2c2a33"/>
    <path d="M0 75H330M165 0V230M60 0L90 230" stroke="#2d2c34" stroke-width="3"/>
    ${Object.entries(MAP_PTS).map(([n, [x, y]]) => `<text x="${x}" y="${y - 28}" text-anchor="middle">${n.toUpperCase()}</text>`).join('')}
    ${pins}<g transform="translate(150,95)"><circle r="12" class="pulse"/><circle r="5.5" fill="#F2EBDD" stroke="#0b0a0c" stroke-width="2"/></g></svg>`;
}
const row = f => { const w = where(f); const t = tier(f.rank); return `<button class="lrow" data-open="${f.id}"><img src="${face[f.id]}" alt=""><span class="t"><b>#${pad(f.id)}</b> <span class="tier" style="color:${t.color}">${t.name}</span><i>${esc(plain(f.Skin))} · ${esc(plain(f.Clothes === 'None' ? f.Headwear : f.Clothes))}</i><i>${w.mi} mi · ${w.d}${f.seller ? ' · ' + esc(f.seller) : ''}</i></span><span class="p">${ada(f.price)}</span></button>`; };
function feed() {
  return `<div class="card-map">${turfMap()}<p>${LIST.length} foxes for sale near you · floor ${ada(DATA.floor)}</p></div>
  <div class="sort"><button class="chip" aria-pressed="true">Nearest</button><button class="chip">Cheapest</button><button class="chip">Rarest</button></div>
  ${posted.map(row).join('')}${LIST.map(row).join('')}<p class="foot">Sample listings · ${MOCK_LINE}</p>`;
}
function detail(f) {
  const w = where(f); const t = tier(f.rank);
  return `<div class="hero" style="--t:${t.color}"><img src="${full[f.id]}" alt="Bad Fox #${pad(f.id)}"></div>
  <h2>#${pad(f.id)} <span class="tier" style="color:${t.color}">${t.name}</span></h2>
  <p class="sub">Rank ${f.rank} of 6,000 · ${esc(f.seller)} · ${w.mi} mi · ${w.d}</p>
  <p class="big">${ada(f.price)}<small>last sale ${ada(f.last)}</small></p>
  <button class="btn wide" data-go="meet">Meet up · see in person</button>
  <div class="two"><button class="btn ghost" id="ph-buy">Buy</button><button class="btn dark" data-go="offer">Make offer</button></div>
  <ul class="ptraits">${CATS.map(c => { const v = f[c]; const p = pct(c, v); return `<li class="${p < 2 ? 'hot' : ''}"><span>${c}</span><b>${esc(plain(v))}</b><i>${pctTxt(p)}</i></li>`; }).join('')}</ul>
  <p class="foot">${MOCK_LINE}</p>`;
}
function thread(f, sent) {
  return `<div class="thread"><div class="who"><img src="${face[f.id]}" alt=""><b>${esc(f.seller)}</b><i>selling #${pad(f.id)}</i></div>
  <div class="msgs" id="ph-msgs"><p class="msg them">#${pad(f.id)}'s up on Backlot for ${ada(f.price)}. Serious offers only.</p>${sent || ''}</div>
  <div class="compose"><div class="stepper"><button data-step="-50" aria-label="Lower by 50">−</button><label><span>₳</span><input id="ph-amt" inputmode="numeric" value="${Math.round(f.price * 0.85 / 5) * 5}" aria-label="Offer in ADA"></label><button data-step="50" aria-label="Raise by 50">+</button></div>
  <div class="chips">${['1 day', '3 days', '7 days'].map((l, i) => `<button class="chip" data-exp="${l}" aria-pressed="${i === 1}">${l}</button>`).join('')}</div>
  <button class="btn wide" id="ph-send">Send offer</button><p class="foot">${MOCK_LINE}</p></div></div>`;
}
let pick = 0;
function sell() {
  return `<h2>Sell a fox</h2><p class="sub">Post one of yours. Buyers nearby see it on their map.</p>
  <div class="mine">${MINE.map((f, i) => `<button class="pick" data-pick="${i}" aria-pressed="${i === pick}"><img src="${face[f.id]}" alt=""><b>#${pad(f.id)}</b><i>rank ${f.rank}</i></button>`).join('')}</div>
  <label class="amt"><span>₳</span><input id="ph-ask" inputmode="numeric" aria-label="Price in ADA"></label>
  <p class="sub" id="ph-help"></p>
  <dl class="sum" id="ph-fees"></dl>
  <button class="btn wide" id="ph-post">Post to Backlot</button><p class="foot">${MOCK_LINE}</p>`;
}
function wheels() {
  return `<div class="mint"><b>3,000 Bad Fox bikes</b><span>Mint pending. After the mint, bikes are bought and sold here, and listed bikes park on the map like foxes do.</span></div>
  ${BIKES.map(b => `<div class="brow"><img src="${bikeImg[b.id]}" alt=""><span><b>${b.model}</b><i>Guest bike · ride free · not for sale</i></span>${b.id === BIKES[0].id ? '<em>Yours to ride</em>' : ''}</div>`).join('')}
  <button class="btn wide ghost" id="ph-notify">Tell me at the mint</button><p class="foot">${MOCK_LINE}</p>`;
}
const SHELL = `
<div class="hud" aria-hidden="true"><b>OLD TOWN</b><span>held by Redline crew · 23:41</span></div>
<div class="phone" id="ph">
  <div class="bezel"><div class="notch"></div>
  <div class="screen">
    <div class="status"><b>23:41</b><span>BURNER</span><span class="bat"></span></div>
    <header class="app"><button class="back" id="ph-back" aria-label="Back">‹</button><div class="logo">Backlot<small>Bad Fox MC market · mock</small></div><span class="you"><i></i>$yourhandle</span></header>
    <nav class="seg" role="tablist">${[['browse', 'Foxes'], ['bikes', 'Wheels'], ['list', 'Sell'], ['inbox', 'Inbox']].map(([k, l]) => `<button role="tab" data-tab="${k}">${l}</button>`).join('')}</nav>
    <div class="body" id="ph-body"></div>
  </div></div>
</div>
<div class="meetcard" id="ph-meet" hidden></div>`;

function setBody(html) { const b = $('#ph-body'); b.innerHTML = html; b.scrollTop = 0; }
function updFees() { const p = +$('#ph-ask').value.replace(/\D/g, '') || 0; const fe = fees(p); const f = MINE[pick];
  $('#ph-help').textContent = `Floor ${ada(DATA.floor)} · foxes ranked near ${f.rank} go for about ${ada(f.est)}`;
  $('#ph-fees').innerHTML = `<div><dt>Club fee 2%</dt><dd>${ada(fe.club)}</dd></div><div><dt>Creator royalty 5%</dt><dd>${ada(fe.royalty)}</dd></div><div class="big"><dt>You get</dt><dd>${ada(fe.net)}</dd></div>`; }

function bind() {
  ui.innerHTML = SHELL;
  ui.addEventListener('click', async e => {
    const el = e.target;
    const tab = el.closest('[data-tab]'); if (tab) { const t = tab.dataset.tab; if (t === 'inbox') return go('phone', 'offer', (sel || LIST[1]).id); return go('phone', t); }
    const o = el.closest('[data-open]'); if (o) return go('phone', 'detail', o.dataset.open);
    const pin = el.closest('.pin'); if (pin) return go('phone', 'detail', pin.dataset.id);
    const g = el.closest('[data-go]'); if (g) return go('phone', g.dataset.go, g.dataset.go === 'browse' ? null : sel?.id);
    if (el.closest('#ph-back')) return go('phone', view === 'offer' || view === 'meet' ? 'detail' : 'browse', view === 'offer' || view === 'meet' ? sel?.id : null);
    const st = el.closest('[data-step]'); if (st) { const i = $('#ph-amt'); i.value = Math.max(0, (+i.value || 0) + +st.dataset.step); return; }
    const ex = el.closest('[data-exp]'); if (ex) { $$('[data-exp]', ui).forEach(x => x.setAttribute('aria-pressed', x === ex)); return; }
    const pk = el.closest('[data-pick]'); if (pk) { pick = +pk.dataset.pick; $$('[data-pick]', ui).forEach(x => x.setAttribute('aria-pressed', x === pk)); $('#ph-ask').value = MINE[pick].est; updFees(); return; }
    if (el.closest('#ph-notify')) return toast('Noted for the bike mint.<small>Mock: no sign-up happens.</small>');
    if (el.closest('#ph-buy') || el.closest('#ph-mbuy')) { const f = sel; if (await confirmMock(`Buy Bad Fox #${pad(f.id)}`, [['Seller', f.seller], ['Price', ada(f.price), 'big']], 'Buy (mock)')) toast(`#${pad(f.id)} rides with your crew now, in this mockup.<small>${MOCK_LINE}</small>`); return; }
  });
  ui.addEventListener('input', e => { if (e.target.id === 'ph-ask') updFees(); });
}

async function show(v, id) {
  view = v; const phone = $('#ph');
  $$('[data-tab]', ui).forEach(b => b.setAttribute('aria-selected', b.dataset.tab === (v === 'bikes' ? 'bikes' : v === 'list' ? 'list' : v === 'offer' ? 'inbox' : 'browse')));
  $('#ph-back').style.visibility = v === 'browse' || v === 'bikes' || v === 'list' ? 'hidden' : 'visible';
  phone.classList.toggle('down', v === 'meet'); if (glow) glow.intensity = v === 'meet' ? 0 : 2.5; $('#ph-meet').hidden = v !== 'meet';
  if (id) sel = byId(id) || LIST[0];
  clearCallouts(); setMeet(v === 'meet' ? sel : null);
  if (v === 'browse') setBody(feed());
  if (v === 'detail') setBody(detail(sel));
  if (v === 'bikes') setBody(wheels());
  if (v === 'list') { setBody(sell()); $('#ph-ask').value = MINE[pick].est; updFees();
    $('#ph-post').onclick = async () => { const p = +$('#ph-ask').value.replace(/\D/g, ''); if (!p) return; const f = MINE[pick];
      if (await confirmMock(`Post Bad Fox #${pad(f.id)}`, [['Price', ada(p), 'big'], ['You get', ada(fees(p).net)]], 'Post (mock)')) { const i = posted.findIndex(x => x.id === f.id); if (i >= 0) posted.splice(i, 1); posted.unshift({ ...f, price: p, seller: 'you' }); toast(`#${pad(f.id)} is up on Backlot at ${ada(p)}.<small>${MOCK_LINE}</small>`); go('phone', 'browse'); } }; }
  if (v === 'offer') { setBody(thread(sel));
    $('#ph-send').onclick = async () => { const a = +$('#ph-amt').value.replace(/\D/g, ''); if (!a) return; const ex = $('[data-exp][aria-pressed=true]', ui).dataset.exp;
      if (!await confirmMock('Send offer', [['To', sel.seller], ['For', `Bad Fox #${pad(sel.id)}`], ['Offer', ada(a), 'big'], ['Expires in', ex]], 'Send (mock)')) return;
      const m = $('#ph-msgs'); m.insertAdjacentHTML('beforeend', `<p class="msg me"><b>Offer ${ada(a)}</b> for #${pad(sel.id)} · expires in ${ex}<small>Mock: nothing signed or sent</small></p><p class="msg them typing"><i></i><i></i><i></i></p>`);
      setTimeout(() => { const t = $('.typing', m); if (t) { t.classList.remove('typing'); t.textContent = a >= sel.price * 0.9 ? 'Close. Meet me in Old Town and we talk.' : 'Let me sleep on it.'; } }, 1600); }; }
  if (v === 'meet') {
    const w = where(sel); $('#ph-meet').innerHTML = `<p class="eyebrow">Met up · ${w.d}</p><h2>#${pad(sel.id)} <span>${ada(sel.price)}</span></h2><p>${esc(sel.seller)} brought the fox. Look it over before you pay.</p>
      <div class="row"><button class="btn" id="ph-mbuy">Buy</button><button class="btn dark" data-go="offer">Make offer</button><button class="btn ghost" data-go="detail">Back to phone</button></div><p class="mockline">${MOCK_LINE}</p>`;
  }
  const mob = innerWidth < 760;
  if (v === 'meet') { cam.tp.set(mob ? 2.0 : 0.4, mob ? 1.6 : 1.7, mob ? 7.6 : 6.4); cam.tl.set(mob ? 2.7 : 1.9, mob ? 0.4 : 1.15, mob ? 0.9 : 0.6); }
  else if (v === 'bikes') { cam.tp.set(mob ? -2 : -3.6, 1.6, mob ? 7.8 : 6.4); cam.tl.set(mob ? -2 : -0.7, mob ? 0.3 : 0.7, mob ? 1.6 : 1.2); }
  else { cam.tp.set(mob ? -0.8 : -2.9, mob ? 2.0 : 2.1, mob ? 8.6 : 8.4); cam.tl.set(mob ? -0.8 : 0.9, mob ? 0.4 : 1.5, -1.5); }
}
function setMeet(f) {
  if (meet) { meet.visible = false; meet = null; }
  if (!f) return; meet = foxes.get(f.id); meet.visible = true; meet.position.copy(SPOT); meet.rotation.y = -0.35; meetT = 0; callouts(meet, { compact: innerWidth < 760 });
}
function frame(t, dt) {
  const k = 1 - Math.exp(-dt * (reduced ? 30 : 3));
  cam.p.lerp(cam.tp, k); cam.l.lerp(cam.tl, k);
  camera.position.copy(cam.p).add(new V3(Math.sin(t * 0.3) * 0.04, Math.sin(t * 0.5) * 0.03, 0)); camera.lookAt(cam.l);
  F.idle(me, t, F.POSES.hips, 0.9, meet ? 0.5 : null);
  if (meet) {
    meetT += dt; const a = Math.min(1, meetT / 0.9);
    meet.scale.setScalar(reduced ? 1 : 0.6 + 0.4 * (1 - Math.pow(1 - a, 3)));
    beam.material.opacity = (1 - a) * 0.5; ring.material.opacity = 0.32 + Math.sin(t * 3) * 0.1; ring.scale.setScalar(1 + (1 - a) * 0.6);
    F.idle(meet, t, F.POSES.stand, 1); meetKey.intensity = 12 * a;
  } else { beam.material.opacity = 0; ring.material.opacity = 0; meetKey.intensity = 0; }
  composer.render();
  if (meet && meetT > 0.5) drawCallouts(camera, innerWidth < 760 ? 100 : 150);
}
function resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); composer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); }

register('phone', {
  async init() { bind(); await document.fonts.load('64px Anton'); await build(); },
  show, frame, resize, leave() { clearCallouts(); },
});
