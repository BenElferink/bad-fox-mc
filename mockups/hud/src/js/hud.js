// HUD mockup controller: picks the direction, screen, district, device and input; stages the live game for each
// screen; renders the direction's HUD over it and updates it every frame.
const $ = s => document.querySelector(s);
const DIRS = ['ab', 'a', 'b', 'c'], DLABEL = { ab: 'A+B', a: 'A', b: 'B', c: 'C' }, SCREENS = ['ride', 'junction', 'turf', 'alert', 'map', 'jobs', 'crew', 'burner', 'garage', 'pause'];
const WORLDS = ['harbor', 'mill', 'desert'], DEVICES = ['desktop', 'phone'], INPUTS = ['kb', 'pad', 'touch'];
const LABEL = { ride: 'Riding', junction: 'Junction', turf: 'Turf fight', alert: 'Turf under attack', map: 'Turf map', jobs: 'Objectives', crew: 'Crew', burner: 'Burner phone', garage: 'Garage', pause: 'Pause' };
const coarse = matchMedia('(pointer: coarse)').matches;

// state from the hash (#b-map-mill-phone-pad, in any order), then the last visit
const ui = { dir: 'ab', screen: 'ride', world: 'harbor', device: coarse || innerWidth < 900 ? 'phone' : 'desktop', input: coarse ? 'touch' : 'kb', clean: false };
try { Object.assign(ui, JSON.parse(localStorage.getItem('bfmc-hud2') || '{}')); } catch {}
function readHash() {
  for (const t of location.hash.slice(1).split('-')) {
    if (DIRS.includes(t)) ui.dir = t; else if (SCREENS.includes(t)) ui.screen = t; else if (WORLDS.includes(t)) ui.world = t;
    else if (DEVICES.includes(t)) ui.device = t; else if (INPUTS.includes(t)) ui.input = t; else if (t === 'clean') ui.clean = true;
  }
}
readHash();
globalThis.HUD_START = { dir: ui.world, spot: ui.screen === 'garage' ? 'garage' : 'game' };

const { game } = await import('./game.js');
const core = await import('./core.js');
const DIR = { ab: (await import('./dir-ab.js')).default, a: (await import('./dir-a.js')).default, b: (await import('./dir-b.js')).default, c: (await import('./dir-c.js')).default };
const hud = $('#hud'), stage = $('#stage');

// ---------- picker ----------
const seg = (name, list, label) => `<div class="pk" role="group" aria-label="${label}">${list.map(([v, t]) => `<button data-${name}="${v}">${t}</button>`).join('')}</div>`;
$('#picker').innerHTML = `
  <div class="pk-brand"><b>Turf Wars HUD</b><span>#18 · A+B, then A, B, C</span></div>
  ${seg('dir', DIRS.map(d => [d, `${DLABEL[d]} · ${DIR[d].name}`]), 'Direction')}
  <label class="pk-sel"><span>Screen</span><select id="pk-screen">${SCREENS.map(s => `<option value="${s}">${LABEL[s]}</option>`).join('')}</select></label>
  ${seg('world', [['harbor', 'Saltmarsh'], ['mill', 'Millrace'], ['desert', 'Dry Wash']], 'District')}
  ${seg('device', [['desktop', 'Desktop'], ['phone', 'Phone']], 'Device')}
  ${seg('input', [['kb', 'Keyboard'], ['pad', 'Gamepad'], ['touch', 'Touch']], 'Input')}
  <button id="pk-hide" class="pk-x" aria-label="Hide the picker (H shows it again)">Hide</button>`;
$('#picker').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'pk-hide') { ui.clean = true; sync(); return; }
  for (const k of ['dir', 'world', 'device', 'input']) if (b.dataset[k]) set({ [k]: b.dataset[k] });
});
$('#pk-screen').onchange = e => set({ screen: e.target.value });
$('#about').innerHTML = DIRS.map(d => `<div data-about="${d}"><b>${DIR[d].name}</b><p>${DIR[d].blurb}</p></div>`).join('');

function sync() {
  document.querySelectorAll('#picker [data-dir],#picker [data-world],#picker [data-device],#picker [data-input]').forEach(b => {
    const k = Object.keys(b.dataset)[0]; b.setAttribute('aria-pressed', ui[k] === b.dataset[k]);
  });
  $('#pk-screen').value = ui.screen;
  document.body.dataset.device = ui.device; document.body.classList.toggle('clean', ui.clean);
  document.querySelectorAll('[data-about]').forEach(e => { e.hidden = e.dataset.about !== ui.dir; });
  hud.className = `hud dir-${ui.dir} s-${ui.screen} in-${ui.input} dev-${ui.device}`;
  try { localStorage.setItem('bfmc-hud2', JSON.stringify({ ...ui, clean: false })); } catch {}
  const h = `#${ui.dir}-${ui.screen}-${ui.world}-${ui.device}-${ui.input}${ui.clean ? '-clean' : ''}`;
  if (location.hash !== h) history.replaceState(null, '', h);
}

// ---------- staging the game for a screen ----------
let token = 0, built = null;
const frames = n => new Promise(r => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ready(my) { for (let i = 0; i < 600 && my === token; i++) { if (game.spot?.units?.[0]) return true; await frames(1); } return false; }
async function stageGame(screen, my) {
  const want = screen === 'garage' ? 'garage' : 'game';
  game.paused = false;
  stage.classList.add('staging');
  await game.go(ui.world, want);
  if (my !== token) return;
  if (want === 'game') {
    if (!(await ready(my))) return;
    const sp = game.spot, at = { ride: 34, alert: 40, junction: core.JUNCTION_S - 26, turf: core.CAP_S - 30 }[screen] ?? 46;
    sp.jump(at); game.snap();
    if (screen === 'turf') { for (let i = 0; i < 900 && my === token && !sp.st.fight; i++) await frames(1); await sleep(2600); }
    else if (screen === 'junction') { await sleep(500); if (my === token) game.paused = true; }
    else if (!['ride', 'alert'].includes(screen)) { await sleep(900); if (my === token) game.paused = true; }
    else await sleep(500);
  } else await sleep(400);
  if (my === token) stage.classList.remove('staging');
}

// ---------- rendering ----------
function render() {
  const d = DIR[ui.dir], m = core.model();
  built?.cleanup?.();
  hud.innerHTML = d.screen(ui.screen, m, ctx());
  built = d.mount?.(ui.screen, hud, ctx()) || null;
  core.fillPortraits(hud);
}
const ctx = () => ({ ui, core, game, go: screen => set({ screen }), input: ui.input, phone: ui.device === 'phone' });
function set(p) {
  const prev = { ...ui }; Object.assign(ui, p); sync();
  const restage = p.world && p.world !== prev.world || p.screen && p.screen !== prev.screen;
  if (restage) { const my = ++token; render(); stageGame(ui.screen, my).then(() => { if (my === token) render(); }); }
  else render();
}
game.onFrame = () => {
  const d = DIR[ui.dir]; if (!d.tick) return;
  const m = core.model(); d.tick(ui.screen, m, hud, ctx(), built);
  // generic bindings: [data-k] text, [data-w] width %, [data-on] class toggles
  hud.querySelectorAll('[data-k]').forEach(e => { const v = String(e.dataset.k.split('.').reduce((o, k) => o?.[k], m) ?? ''); if (e.textContent !== v) e.textContent = v; });
  hud.querySelectorAll('[data-w]').forEach(e => { e.style.width = (+e.dataset.w.split('.').reduce((o, k) => o?.[k], m) * (e.dataset.w.startsWith('ctl') ? 100 : 1)).toFixed(1) + '%'; });
};

// ---------- input: keys, a real gamepad, touch controls ----------
const NAV = { m: 'map', p: 'burner', c: 'crew', o: 'jobs', g: 'garage' };
addEventListener('keydown', e => {
  if (e.target.closest?.('input,select')) return;
  const k = e.key.toLowerCase();
  if (ui.input !== 'kb' && !['shift'].includes(k)) set({ input: 'kb' });
  if (k === 'h' && !e.repeat) { ui.clean = !ui.clean; sync(); return; }
  if (k === 'escape') { set({ screen: ['ride', 'turf', 'alert', 'junction'].includes(ui.screen) ? 'pause' : 'ride' }); return; }
  if (NAV[k] && !e.repeat) { set({ screen: ui.screen === NAV[k] ? 'ride' : NAV[k] }); return; }
  if (ui.screen === 'junction' && ['a', 'd', 'w', 's', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) choose({ a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', w: 'straight', arrowup: 'straight', s: 'back', arrowdown: 'back' }[k]);
});
function choose(dir) {
  const el = hud.querySelector(`[data-branch="${dir}"]`); if (el) el.classList.add('picked');
  hud.classList.add('chosen'); setTimeout(() => { game.paused = false; }, 350);
  setTimeout(() => { if (ui.screen === 'junction') set({ screen: dir === 'left' ? 'turf' : 'ride' }); }, 1400);
}
hud.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { set({ screen: g.dataset.go }); return; }
  const b = e.target.closest('[data-branch]'); if (b && ui.screen === 'junction') { choose(b.dataset.branch); return; }
  const t = e.target.closest('[data-tab]'); if (t) { built?.tab?.(t.dataset.tab); return; }
});
const hold = (e, v) => { const t = e.target.closest('[data-touch]'); if (!t) return; e.preventDefault(); game.touch[t.dataset.touch] = v; t.classList.toggle('on', !!v); };
hud.addEventListener('pointerdown', e => {
  hold(e, 1); const t = e.target.closest('[data-tap]'); if (t) { e.preventDefault(); game.taps.add(t.dataset.tap === 'hop' ? 'e' : ' '); }
  if (e.pointerType === 'touch' && ui.input !== 'touch') set({ input: 'touch' });
});
['pointerup', 'pointercancel', 'pointerout'].forEach(n => hud.addEventListener(n, e => hold(e, 0)));
// a real gamepad drives the bike and the menus (standard mapping), and switches the prompts to gamepad glyphs
let padPrev = [];
(function poll() {
  requestAnimationFrame(poll);
  const p = [...(navigator.getGamepads?.() || [])].find(Boolean); if (!p) return;
  const b = p.buttons.map(x => x.pressed), edge = i => b[i] && !padPrev[i]; padPrev = b;
  if (b.some(Boolean) && ui.input !== 'pad') set({ input: 'pad' });
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  game.touch.l = ax < -0.3 ? 1 : 0; game.touch.r = ax > 0.3 ? 1 : 0; game.touch.gas = (p.buttons[7]?.value || 0) > 0.2 ? 1 : 0; game.touch.brake = (p.buttons[6]?.value || 0) > 0.2 ? 1 : 0;
  if (edge(3)) game.taps.add('e'); if (edge(2)) game.taps.add(' ');
  if (edge(8)) set({ screen: ui.screen === 'map' ? 'ride' : 'map' }); if (edge(9)) set({ screen: ui.screen === 'pause' ? 'ride' : 'pause' });
  if (edge(12)) set({ screen: ui.screen === 'burner' ? 'ride' : 'burner' }); if (edge(14)) set({ screen: ui.screen === 'crew' ? 'ride' : 'crew' });
  if (edge(1) && !['ride', 'turf'].includes(ui.screen)) set({ screen: 'ride' });
  if (ui.screen === 'junction') { if (ax < -0.6) choose('left'); else if (ax > 0.6) choose('right'); else if (ay < -0.6) choose('straight'); else if (ay > 0.6) choose('back'); }
  if (edge(4)) built?.tab?.('prev'); if (edge(5)) built?.tab?.('next');
})();

addEventListener('hashchange', () => { const before = { ...ui }; readHash(); const p = {}; for (const k in ui) if (ui[k] !== before[k]) p[k] = ui[k]; Object.assign(ui, before); set(p); });
// phone preview: scale the 844 x 390 phone to fit the window
const fit = () => { const w = $('#wrap'); document.documentElement.style.setProperty('--fit', Math.min(1, (w.clientWidth - 70) / 870, (w.clientHeight - 70) / 416).toFixed(3)); };
addEventListener('resize', fit); fit();
sync();
{ const my = ++token; render(); stageGame(ui.screen, my).then(() => { if (my === token) render(); }); }
$('#loading').hidden = true;

// screenshots (local only): window.__hud.shot('name') after staging settles
if (location.hostname === 'localhost') {
  window.__hud = {
    ui, set, game,
    async settle() { const my = token; while (stage.classList.contains('staging') && my === token) await sleep(100); await sleep(600); },
  };
}
