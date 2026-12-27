// A review harness for the HUD (#30): the Club Burner over a bright stand-in for the Sunlit world, with every screen,
// input mode and device size one click away. Not built into the site: run `bun run dev` and open /tools/hud/.
// URL hash: #<screen>-<kb|pad|touch>-<desktop|phone>[-clean]
import { sampleState, stagedState } from '../../src/hud/fixture';
import { mountHud, type HudHandle } from '../../src/hud/mount';
import { SCREENS, type HudState, type InputMode, type Screen } from '../../src/hud/state';

const $ = <T extends HTMLElement>(s: string): T => document.querySelector<T>(s)!;
const ui = { screen: 'ride' as Screen, input: 'kb' as InputMode, device: 'desktop' as 'desktop' | 'phone', clean: false };
for (const t of location.hash.slice(1).split('-')) {
  if ((SCREENS as readonly string[]).includes(t)) ui.screen = t as Screen;
  else if (t === 'kb' || t === 'pad' || t === 'touch') ui.input = t;
  else if (t === 'desktop' || t === 'phone') ui.device = t;
  else if (t === 'clean') ui.clean = true;
}

/** a stand-in portrait: the fox's number on an orange disc, until the engine renders the real trait portraits */
const portrait = (n: number): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#3b2a1f"/><path d="M18 78 28 22l22 18 22-18 10 56z" fill="#f2672a"/><text x="50" y="92" font-size="16" text-anchor="middle" fill="#efe2c8" font-family="sans-serif">${n}</text></svg>`)}`;

let hud: HudHandle | null = null;
let state: HudState = stagedState(ui.screen);
function mount(): void {
  hud?.destroy();
  document.body.dataset.device = ui.device;
  document.body.classList.toggle('clean', ui.clean);
  const fit = () => document.documentElement.style.setProperty('--fit', Math.min(1, (innerWidth - 60) / 870, (innerHeight - 52 - 60) / 416).toFixed(3));
  fit(); addEventListener('resize', fit);
  state = stagedState(ui.screen);
  hud = mountHud($('#world'), {
    state, screen: ui.screen, input: ui.input, portrait,
    onCommand: (c) => {
      if (c.type === 'bike') state = { ...state, garage: { ...state.garage, bike: c.index } };
      if (c.type === 'fox') state = { ...state, garage: { ...state.garage, fox: { ...state.garage.fox, n: c.n } } };
      if (c.type === 'branch') setTimeout(() => { state = { ...sampleState(), junction: null }; hud?.setState(state); hud?.setScreen('ride'); }, 900);
      hud?.setState(state);
    },
  });
  location.hash = `${ui.screen}-${ui.input}-${ui.device}${ui.clean ? '-clean' : ''}`;
  for (const b of document.querySelectorAll<HTMLElement>('#bar [data-k]')) b.setAttribute('aria-pressed', String((ui as Record<string, unknown>)[b.dataset.k!] === b.dataset.v));
  $<HTMLSelectElement>('#screen').value = ui.screen;
}

const seg = (k: string, vals: string[]) => vals.map((v) => `<button data-k="${k}" data-v="${v}">${v}</button>`).join('');
$('#bar').innerHTML = `<label>Screen <select id="screen">${SCREENS.map((s) => `<option>${s}</option>`).join('')}</select></label>${seg('input', ['kb', 'pad', 'touch'])}${seg('device', ['desktop', 'phone'])}<button id="hide">Hide bar</button>`;
$('#bar').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return;
  if (b.id === 'hide') ui.clean = true; else if (b.dataset.k) (ui as Record<string, unknown>)[b.dataset.k] = b.dataset.v;
  mount();
});
$<HTMLSelectElement>('#screen').addEventListener('change', (e) => { ui.screen = (e.target as HTMLSelectElement).value as Screen; mount(); });
addEventListener('keydown', (e) => { if (e.key === 'h' && ui.clean) { ui.clean = false; mount(); } });

// live numbers for the road screens: a little motion so the strip, rings and pins move
let t = 0;
setInterval(() => {
  t += 0.1;
  if (!hud || ui.screen === 'garage') return;
  state = { ...state, speedKmh: Math.round(60 + 40 * Math.sin(t)), hp: Math.round(70 + 20 * Math.sin(t / 3)), attack: state.attack ? { ...state.attack, left: Math.max(0, state.attack.left - 0.1) } : null, turf: { ...state.turf, control: state.phase === 'fight' ? (0.46 + 0.1 * Math.sin(t)) : state.turf.control } };
  hud.setState(state);
}, 100);
mount();
