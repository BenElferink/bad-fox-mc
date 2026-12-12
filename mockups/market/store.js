// Direction B: the Store. A fast market screen like a big game's shop: a live 3D grid, trait filters, detail and sheets.
import { THREE, F, $, $$, esc, ada, plain, pad, DATA, LIST, MINE, byId, CATS, pct, pctTxt, tier, TIERS, makeFox, makeBike, toast, confirmMock, fees, traitRows, spark, register, go, renderer, envTex, reduced, MOCK_LINE, BIKES, snapshot, traitFloor } from './app.js';

const ui = $('#ui-store');
let scene, camera, key, rim, shadow, view = 'browse', sel = null, spinDetail = 0, thumbs = {};
const items = new Map(); // id -> { f, obj }
const bikes = []; // { b, obj }
const st = { q: '', tiers: new Set(), g: '', sort: 'rank', traits: new Set(), tab: 'foxes' };
const listed = [...LIST]; // grows when you list a fox
let hoverId = null;

async function build() {
  scene = new THREE.Scene(); scene.environment = envTex; scene.environmentIntensity = 0.5;
  camera = new THREE.PerspectiveCamera(28, 0.8, 0.1, 50);
  scene.add(new THREE.HemisphereLight(0xcfd6e6, 0x2a1d14, 0.7));
  key = new THREE.DirectionalLight(0xfff1e2, 2.0); key.position.set(2.5, 4, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 3, bottom: -1, far: 12 }); scene.add(key);
  rim = new THREE.DirectionalLight(0xF2672A, 3.2); rim.position.set(-2.5, 2.5, -3); scene.add(rim);
  shadow = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.45 })); shadow.rotation.x = -Math.PI / 2; shadow.receiveShadow = true; scene.add(shadow);
  await Promise.all([...LIST, ...MINE].map(async f => { const o = await makeFox(f); o.visible = false; scene.add(o); items.set(f.id, { f, obj: o }); }));
  await Promise.all(BIKES.map(async b => { const o = await makeBike(b.id, 2.2); o.visible = false; o.rotation.y = -0.6; scene.add(o); bikes.push({ b, obj: o }); }));
  // thumbnails of your foxes for the list sheet
  for (const f of MINE) { const it = items.get(f.id); it.obj.visible = true; F.pose(it.obj, F.POSES.hips); it.obj.rotation.y = 0.35; camera.position.set(0, 1.0, 4.2); camera.lookAt(0, 0.9, 0); thumbs[f.id] = snapshot(scene, camera, 200, 250); it.obj.visible = false; it.obj.rotation.y = 0; }
}

/* ---------- markup ---------- */
const facetVals = c => { const m = new Map(); for (const f of LIST) if (f[c] !== 'None') m.set(f[c], DATA.counts[c][f[c]]); return [...m].sort((a, b) => a[1] - b[1]).slice(0, 6); };
const SHELL = `
<div class="st-scroll" id="st-scroll">
  <section class="st-hero">
    <div class="st-id"><h1>Bad Fox MC</h1><p>6,000 foxes, each built live from its on-chain traits · Cardano</p></div>
    <dl class="st-stats">
      <div><dt>Floor</dt><dd>${ada(DATA.floor)}</dd><span class="up">+3.2%</span></div>
      <div><dt>Listed</dt><dd>${DATA.listedCount}</dd><span>6.9% of supply</span></div>
      <div><dt>24 h volume</dt><dd>${ada(DATA.vol24)}</dd><span class="up">+18%</span></div>
      <div><dt>Owners</dt><dd>${DATA.owners.toLocaleString('en-US')}</dd><span>31% unique</span></div>
    </dl>
    <p class="st-mock">Sample numbers: this is a mockup, nothing here is live.</p>
    <nav class="st-tabs" role="tablist">
      <button role="tab" data-tab="foxes" aria-selected="true">Foxes <small>${DATA.listedCount}</small></button>
      <button role="tab" data-tab="bikes" aria-selected="false">Bikes <small class="pend">mint pending</small></button>
      <button role="tab" data-tab="sell" aria-selected="false">Sell</button>
    </nav>
  </section>
  <div class="st-ticker" aria-label="Recent activity (mock)"><div class="track">${[...DATA.activity, ...DATA.activity].map(a => `<span><b class="k-${a.kind}">${a.kind}</b> #${pad(a.id)} ${ada(a.price)} <i>${esc(a.who)} · ${a.ago} ago</i></span>`).join('')}</div></div>
  <div class="st-main" id="st-foxes">
    <aside class="st-rail" id="st-rail" aria-label="Filters">
      <input class="field" id="st-q" placeholder="Find a fox: #4921" inputmode="numeric" aria-label="Find a fox by number">
      <label class="lab">Sort<select id="st-sort" class="field"><option value="rank">Rarity: rarest first</option><option value="price">Price: low to high</option><option value="-price">Price: high to low</option><option value="recent">Recently listed</option></select></label>
      <p class="lab">Rarity</p><div class="chips">${TIERS.map(t => `<button class="chip" data-tier="${t[0]}" aria-pressed="false"><i style="background:${t[2]}"></i>${t[0]}</button>`).join('')}</div>
      <p class="lab">Gender</p><div class="chips">${[['', 'All'], ['F', 'Female'], ['M', 'Male']].map(([k, l]) => `<button class="chip" data-g="${k}" aria-pressed="${!k}">${l}</button>`).join('')}</div>
      ${CATS.map(c => `<details ${c === 'Skin' ? 'open' : ''}><summary>${c}</summary><div class="facet">${facetVals(c).map(([v, n]) => `<button class="fv" data-trait="${esc(c + '|' + v)}" aria-pressed="false"><span>${esc(plain(v))}</span><i>${n}</i></button>`).join('')}</div></details>`).join('')}
    </aside>
    <div class="st-col">
      <div class="st-bar"><button class="chip st-filt" id="st-filt">Filters</button><p id="st-count"></p></div>
      <div class="st-grid" id="st-grid"></div>
    </div>
  </div>
  <div class="st-bikes" id="st-bikes" hidden>
    <div class="st-mint"><h2>3,000 Bad Fox bikes</h2><p>The bike collection mints later. After the mint, bikes list and sell here exactly like foxes: same grid, filters by part and rarity, same sheets. Until then, the club rides guest bikes, which are free and never for sale.</p><button class="btn" id="st-notify">Notify me at the mint</button></div>
    <div class="st-grid">${BIKES.map(b => `<article class="card bike"><div class="view" data-bike="${b.id}"></div><div class="info"><h3>${b.model}</h3><p>Guest bike · not for sale</p></div></article>`).join('')}</div>
  </div>
</div>
<section class="st-detail" id="st-detail" hidden></section>
<div class="st-sheet" id="st-sheet" hidden></div>
<div class="tip" id="st-tip" hidden></div>`;

function card(f) {
  const t = tier(f.rank); const mine = MINE.some(m => m.id === f.id);
  return `<article class="card" data-id="${f.id}" style="--t:${t.color}" tabindex="0" aria-label="Bad Fox #${pad(f.id)}, ${ada(f.price)}">
    <div class="view" data-v="${f.id}"><span class="tier" style="color:${t.color}">${t.name}</span><span class="rk">#${f.rank}</span>${mine ? '<span class="yours">Yours</span>' : ''}</div>
    <div class="info"><h3>#${pad(f.id)}</h3><p class="pr">${ada(f.price)}</p><p class="ls">${mine ? 'Listed by you' : `Last ${ada(f.last)}`}</p>
    ${mine ? '' : `<button class="buy" data-buy="${f.id}">Buy</button>`}</div></article>`;
}
function filtered() {
  let a = listed.filter(f => (!st.q || String(f.id).includes(st.q)) && (!st.g || f.g === st.g) && (!st.tiers.size || st.tiers.has(tier(f.rank).name)) && [...st.traits].every(k => { const [c, v] = k.split('|'); return f[c] === v; }));
  const s = st.sort; a.sort((x, y) => s === 'price' ? x.price - y.price : s === '-price' ? y.price - x.price : s === 'rank' ? x.rank - y.rank : x.listed - y.listed);
  return a;
}
function renderGrid() {
  const a = filtered(); $('#st-grid').innerHTML = a.map(card).join('') || '<p class="empty">No foxes match. Clear a filter.</p>';
  $('#st-count').textContent = `${a.length} sample listings shown · ${DATA.listedCount} listed in this mockup`;
}
function detailHTML(f) {
  const t = tier(f.rank); const best = Math.round(f.price * 0.82 / 5) * 5;
  const offers = [[best, '$ember', '2 d'], [Math.round(best * 0.93 / 5) * 5, '$halo', '5 d'], [Math.round(best * 0.86 / 5) * 5, '$mudflap', '6 d']];
  return `<div class="st-stage" id="st-stage" style="--t:${t.color}"><span class="drag">Drag to turn</span></div>
  <div class="st-info">
    <button class="crumb" data-back>← Foxes</button>
    <h1>Bad Fox #${pad(f.id)}</h1>
    <p class="who"><span class="tier" style="color:${t.color}">${t.name}</span> Rank ${f.rank} of 6,000 · ${f.g === 'F' ? 'Female' : 'Male'} · listed by <b>${esc(f.seller)}</b> ${f.listed} h ago</p>
    <div class="pbox"><div><span class="lab">Price</span><strong>${ada(f.price)}</strong><span class="sub">Best offer ${ada(best)} · last sale ${ada(f.last)}</span></div>
      <div class="row"><button class="btn" id="st-buy">Buy now</button><button class="btn ghost" id="st-offer">Make offer</button></div></div>
    <h2>Traits <small>rarity across 6,000 · trait floor</small></h2><ul class="traits">${traitRows(f)}</ul>
    <h2>Price history <small>last 8 sales</small></h2>${spark(f.history, 400, 80)}
    <h2>Offers</h2><table class="offers"><thead><tr><th>Offer</th><th>From</th><th>Expires</th></tr></thead><tbody>${offers.map(o => `<tr><td>${ada(o[0])}</td><td>${o[1]}</td><td>${o[2]}</td></tr>`).join('')}</tbody></table>
    <p class="mockline">Prices, seller, offers and sales are sample data.</p>
  </div>`;
}
function offerSheet(f) {
  const best = Math.round(f.price * 0.82 / 5) * 5;
  return `<div class="panel" role="dialog" aria-modal="true" aria-label="Make an offer"><button class="x" data-close aria-label="Close">×</button>
  <h2>Make an offer</h2><p class="sub">Bad Fox #${pad(f.id)} · asking ${ada(f.price)} · best offer ${ada(best)}</p>
  <label class="big"><span>₳</span><input id="st-amt" inputmode="numeric" value="${Math.round(best * 1.05 / 5) * 5}" aria-label="Offer in ADA"></label>
  <div class="chips">${[[best * 1.05, 'Beat best offer'], [f.price * 0.9, '−10%'], [f.last, 'Last sale']].map(([v, l]) => `<button class="chip" data-amt="${Math.round(v / 5) * 5}">${l}</button>`).join('')}</div>
  <p class="lab">Expires</p><div class="chips">${['1 day', '3 days', '7 days', '30 days'].map((l, i) => `<button class="chip" data-exp="${l}" aria-pressed="${i === 2}">${l}</button>`).join('')}</div>
  <dl class="sum"><div><dt>Demo wallet balance</dt><dd>${ada(2500)}</dd></div><div><dt>Held until accepted or expired</dt><dd id="st-held"></dd></div></dl>
  <button class="btn wide" id="st-place">Place offer</button><p class="mockline">${MOCK_LINE}</p></div>`;
}
let pick = 0;
function listSheet() {
  return `<div class="panel" role="dialog" aria-modal="true" aria-label="List a fox"><button class="x" data-close aria-label="Close">×</button>
  <h2>List a fox</h2><p class="sub">Your demo wallet holds three foxes.</p>
  <div class="mine">${MINE.map((f, i) => `<button class="pick" data-pick="${i}" aria-pressed="${i === pick}"><img src="${thumbs[f.id]}" alt=""><b>#${pad(f.id)}</b><i>Rank ${f.rank}</i></button>`).join('')}</div>
  <label class="big"><span>₳</span><input id="st-ask" inputmode="numeric" aria-label="Price in ADA"></label>
  <div class="chips"><button class="chip" data-ask="${DATA.floor}">Floor ${ada(DATA.floor)}</button><button class="chip" data-ask="est">Rank estimate</button><button class="chip" data-ask="up">+10%</button></div>
  <p class="lab">Duration</p><div class="chips">${['1 day', '7 days', '30 days'].map((l, i) => `<button class="chip" data-dur="${l}" aria-pressed="${i === 1}">${l}</button>`).join('')}</div>
  <dl class="sum" id="st-fees"></dl>
  <button class="btn wide" id="st-list">List for sale</button><p class="mockline">${MOCK_LINE}</p></div>`;
}
function updList() {
  const p = +$('#st-ask').value.replace(/\D/g, '') || 0; const fe = fees(p);
  $('#st-fees').innerHTML = `<div><dt>Club fee 2%</dt><dd>${ada(fe.club)}</dd></div><div><dt>Creator royalty 5%</dt><dd>${ada(fe.royalty)}</dd></div><div class="big"><dt>You get</dt><dd>${ada(fe.net)}</dd></div>`;
}

/* ---------- events ---------- */
function bind() {
  ui.innerHTML = SHELL; renderGrid();
  ui.addEventListener('click', async e => {
    const el = e.target;
    const tab = el.closest('[data-tab]'); if (tab) { const t = tab.dataset.tab; if (t === 'sell') return go('store', 'list'); return go('store', t === 'bikes' ? 'bikes' : 'browse'); }
    const b = el.closest('[data-buy]'); if (b) { const f = byId(b.dataset.buy); if (await confirmMock(`Buy Bad Fox #${pad(f.id)}`, [['Seller', f.seller], ['Price', ada(f.price), 'big']], 'Buy now (mock)')) toast(`#${pad(f.id)} bought, in this mockup.<small>${MOCK_LINE}</small>`); return; }
    const c = el.closest('.card[data-id]'); if (c) return go('store', 'detail', c.dataset.id);
    const tr = el.closest('[data-tier]'); if (tr) { const k = tr.dataset.tier; st.tiers.has(k) ? st.tiers.delete(k) : st.tiers.add(k); tr.setAttribute('aria-pressed', st.tiers.has(k)); return renderGrid(); }
    const g = el.closest('[data-g]'); if (g) { st.g = g.dataset.g; $$('[data-g]', ui).forEach(x => x.setAttribute('aria-pressed', x === g)); return renderGrid(); }
    const fv = el.closest('[data-trait]'); if (fv) { const k = fv.dataset.trait; st.traits.has(k) ? st.traits.delete(k) : st.traits.add(k); fv.setAttribute('aria-pressed', st.traits.has(k)); return renderGrid(); }
    if (el.closest('#st-filt')) { $('#st-rail').classList.toggle('open'); return; }
    if (el.closest('[data-back]')) return go('store', 'browse');
    if (el.closest('[data-close]') || el.id === 'st-sheet') return go('store', sel && view === 'offer' ? 'detail' : 'browse', view === 'offer' ? sel?.id : null);
    if (el.closest('#st-notify')) return toast('Noted for the bike mint.<small>Mock: no sign-up happens.</small>');
    const amt = el.closest('[data-amt]'); if (amt) { $('#st-amt').value = amt.dataset.amt; $('#st-held').textContent = ada(+amt.dataset.amt); return; }
    const ex = el.closest('[data-exp],[data-dur]'); if (ex) { $$(ex.dataset.exp ? '[data-exp]' : '[data-dur]', ui).forEach(x => x.setAttribute('aria-pressed', x === ex)); return; }
    const pk = el.closest('[data-pick]'); if (pk) { pick = +pk.dataset.pick; $$('[data-pick]', ui).forEach(x => x.setAttribute('aria-pressed', x === pk)); $('#st-ask').value = MINE[pick].est; updList(); return; }
    const ak = el.closest('[data-ask]'); if (ak) { const v = ak.dataset.ask; const cur = +$('#st-ask').value || MINE[pick].est; $('#st-ask').value = v === 'est' ? MINE[pick].est : v === 'up' ? Math.round(cur * 1.1 / 5) * 5 : v; updList(); return; }
  });
  ui.addEventListener('input', e => { if (e.target.id === 'st-q') { st.q = e.target.value.replace(/\D/g, ''); renderGrid(); } if (e.target.id === 'st-ask') updList(); if (e.target.id === 'st-amt') $('#st-held').textContent = ada(+e.target.value.replace(/\D/g, '') || 0); });
  ui.addEventListener('change', e => { if (e.target.id === 'st-sort') { st.sort = e.target.value; renderGrid(); } });
  ui.addEventListener('keydown', e => { const c = e.target.closest?.('.card[data-id]'); if (c && e.key === 'Enter') go('store', 'detail', c.dataset.id); });
  ui.addEventListener('pointerover', e => { const c = e.target.closest('.card[data-id]'); hoverId = c ? +c.dataset.id : null; });
  // drag to turn the detail fox
  let down = null;
  ui.addEventListener('pointerdown', e => { if (e.target.closest('#st-stage')) down = { x: e.clientX, s: spinDetail }; });
  addEventListener('pointermove', e => { if (down) spinDetail = down.s + (e.clientX - down.x) / 120; });
  addEventListener('pointerup', () => (down = null));
}

async function show(v, id) {
  view = v;
  const d = $('#st-detail'), sh = $('#st-sheet'), scroll = $('#st-scroll');
  $('#st-foxes').hidden = v === 'bikes'; $('#st-bikes').hidden = v !== 'bikes';
  $$('[data-tab]', ui).forEach(b => b.setAttribute('aria-selected', b.dataset.tab === (v === 'bikes' ? 'bikes' : v === 'list' ? 'sell' : 'foxes')));
  d.hidden = !(v === 'detail' || v === 'offer'); sh.hidden = !(v === 'offer' || v === 'list'); scroll.hidden = !d.hidden && innerWidth < 900;
  if (v === 'detail' || v === 'offer') {
    const f = byId(id) || LIST[0];
    if (sel !== f || !d.innerHTML) { sel = f; d.innerHTML = detailHTML(f); spinDetail = 0; d.scrollTop = 0; }
    $('#st-buy').onclick = async () => { if (await confirmMock(`Buy Bad Fox #${pad(f.id)}`, [['Seller', f.seller], ['Price', ada(f.price), 'big']], 'Buy now (mock)')) toast(`#${pad(f.id)} bought, in this mockup.<small>${MOCK_LINE}</small>`); };
    $('#st-offer').onclick = () => go('store', 'offer', f.id);
  }
  if (v === 'offer') {
    sh.innerHTML = offerSheet(sel); $('#st-held').textContent = ada(+$('#st-amt').value);
    $('#st-place').onclick = async () => { const a = +$('#st-amt').value.replace(/\D/g, ''); if (!a) return; const ex = $('[data-exp][aria-pressed=true]', sh).dataset.exp;
      if (await confirmMock('Place offer', [['On', `Bad Fox #${pad(sel.id)}`], ['Offer', ada(a), 'big'], ['Expires in', ex]], 'Place offer (mock)')) { toast(`Offer of ${ada(a)} placed on #${pad(sel.id)}.<small>${MOCK_LINE}</small>`); go('store', 'detail', sel.id); } };
    $('#st-amt').focus();
  }
  if (v === 'list') {
    sh.innerHTML = listSheet(); $('#st-ask').value = MINE[pick].est; updList();
    $('#st-list').onclick = async () => { const p = +$('#st-ask').value.replace(/\D/g, ''); if (!p) return; const f = MINE[pick]; const dur = $('[data-dur][aria-pressed=true]', sh).dataset.dur;
      if (await confirmMock(`List Bad Fox #${pad(f.id)}`, [['Price', ada(p), 'big'], ['Duration', dur], ['You get', ada(fees(p).net)]], 'List for sale (mock)')) {
        const ex = listed.find(x => x.id === f.id); if (ex) ex.price = p; else listed.unshift({ ...f, price: p, seller: '$yourhandle', listed: 0, last: f.est, history: Array(8).fill(f.est) });
        st.sort = 'recent'; $('#st-sort').value = 'recent'; renderGrid(); go('store', 'browse'); toast(`#${pad(f.id)} listed at ${ada(p)}.<small>${MOCK_LINE}</small>`); } };
  }
}

/* ---------- render: one canvas, a scissor viewport per visible card ---------- */
const box = new THREE.Vector3();
function drawInto(el, obj, t, spin, color, cam = [0, 1.0, 4.3, 0.9]) {
  const r = el.getBoundingClientRect(); const H = innerHeight;
  if (r.bottom < 70 || r.top > H || r.width < 4) return;
  const top = Math.max(r.top, 70); const clipH = r.bottom - top; if (clipH <= 0) return;
  obj.visible = true; obj.rotation.y = spin;
  rim.color.set(color);
  camera.aspect = r.width / r.height; camera.position.set(cam[0], cam[1], cam[2]); camera.lookAt(0, cam[3], 0);
  // keep the full card's projection but clip to the part below the header
  camera.updateProjectionMatrix();
  renderer.setViewport(r.left, H - r.bottom, r.width, r.height);
  renderer.setScissor(r.left, H - r.bottom, r.width, clipH);
  renderer.render(scene, camera);
  obj.visible = false;
}
function frame(t, dt) {
  renderer.setScissorTest(false); renderer.setClearColor(0, 0); renderer.clear();
  renderer.setScissorTest(true);
  const sheetOpen = view === 'offer' || view === 'list';
  if (!sheetOpen && (view === 'detail')) {
    const el = $('#st-stage'); if (el && sel) { const it = items.get(sel.id); if (!reduced) spinDetail += dt * 0.15; F.idle(it.obj, t); drawInto(el, it.obj, t, spinDetail, tier(sel.rank).color, [0, 1.05, 4.6, 0.92]); }
  } else if (view === 'browse') {
    for (const el of $$('#st-grid [data-v]')) {
      const id = +el.dataset.v; const it = items.get(id); if (!it) continue;
      F.idle(it.obj, t, F.POSES.stand, 0.8);
      const s = reduced ? 0.4 : (hoverId === id ? t * 1.4 : Math.sin(t * 0.5 + id) * 0.5);
      drawInto(el, it.obj, t, s, tier(it.f.rank).color);
    }
  } else if (view === 'bikes') {
    for (const el of $$('#st-bikes [data-bike]')) { const bk = bikes.find(x => x.b.id === el.dataset.bike); if (bk) drawInto(el, bk.obj, t, reduced ? -0.6 : t * 0.35, '#9DB3C4', [0, 1.2, 5.2, 0.55]); }
  }
  renderer.setScissorTest(false);
}

register('store', {
  async init() { bind(); await build(); },
  show, frame,
  resize() { },
  leave() { renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight); renderer.setClearColor(0x000000, 1); },
});
