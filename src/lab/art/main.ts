// /lab/art (preview deployments only): one street corner per district and a county tour, in four art styles, for #17.
// URL: ?district=saltmarsh|millrace|drywash|forks|docks|causeway|ironbridge|pineridge|route9|oldmine &style=grit|sunlit|toy|ink &shot=hero|wide &backend=webgl &tier=phone &ui=0
//      &stills=1 (the rider holds still where each shot wants it)
import './art.css';
import { CORNER_IDS, PLACES, SCENE_IDS, type PlaceId } from './places';
import { Stage, type ShotName } from './stage';
import { STYLES, type StyleId, type Tier } from './styles';
import { loadedBytes } from '../../engine/assets';

const q = new URLSearchParams(location.search);
const pick = <T extends string>(v: string | null, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const DIST = CORNER_IDS;
const ALLP: PlaceId[] = [...CORNER_IDS, ...SCENE_IDS];
const STY = ['grit', 'sunlit', 'toy', 'ink'] as const;
const state = {
  district: pick<PlaceId>(q.get('district'), ALLP, 'saltmarsh'),
  style: pick(q.get('style'), STY, 'grit') as StyleId,
  shot: pick(q.get('shot'), ['hero', 'wide'] as const, 'hero') as ShotName,
};
const tier: Tier = q.get('tier') === 'phone' || (q.get('tier') !== 'desktop' && matchMedia('(max-width: 640px)').matches) ? 'phone' : 'desktop';
if (q.get('ui') === '0') document.documentElement.classList.add('noui');

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const canvas = el('canvas', { className: 'art-canvas' });
const loading = el('div', { className: 'art-loading' }, 'Loading…');
const segD = el('div', { className: 'art-seg', role: 'group', ariaLabel: 'District' });
const tour = document.createElement('select');
tour.className = 'art-seg art-tour';
tour.ariaLabel = 'County tour';
for (const [value, label] of [['', 'County tour…'], ...SCENE_IDS.map((id) => [id, PLACES[id].name])]) tour.add(new Option(label, value));
tour.addEventListener('change', () => { if (tour.value) go({ district: tour.value as PlaceId }); });
const segS = el('div', { className: 'art-seg', role: 'group', ariaLabel: 'Style' });
const segShot = el('div', { className: 'art-seg art-shots', role: 'group', ariaLabel: 'Camera' });
const title = el('div', { className: 'art-title' },
  el('span', { className: 'art-badge' }, 'Art direction'),
  el('span', {}, el('a', { href: '/lab' }, 'Lab'), ' · Turf Wars, #17'));
const bar = el('header', { className: 'art-bar' }, title, segD, tour, segS);
const card = el('section', { className: 'art-card', ariaLive: 'polite' });
document.body.append(canvas, bar, card, segShot, loading);

const button = (seg: HTMLElement, label: string, on: () => void) => {
  const b = el('button', { type: 'button' }, label);
  b.addEventListener('click', on);
  seg.append(b);
  return b;
};
const dButtons = DIST.map((id) => button(segD, PLACES[id].name, () => go({ district: id })));
const sButtons = STY.map((id) => button(segS, STYLES[id].name, () => go({ style: id })));
const shotButtons = (['hero', 'wide'] as const).map((id) => button(segShot, id === 'hero' ? 'Street level' : 'Overview', () => {
  state.shot = id;
  stage.shot(id);
  sync();
}));

const stage = new Stage(canvas, { forceWebGL: q.get('backend') === 'webgl', tier });
stage.stills = q.get('stills') === '1';

function sync() {
  dButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(DIST[i] === state.district)));
  tour.value = (SCENE_IDS as string[]).includes(state.district) ? state.district : '';
  sButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(STY[i] === state.style)));
  shotButtons.forEach((b, i) => b.setAttribute('aria-pressed', String((['hero', 'wide'] as const)[i] === state.shot)));
  const u = new URL(location.href);
  u.searchParams.set('district', state.district);
  u.searchParams.set('style', state.style);
  history.replaceState(null, '', u);
}

let fps = 0;
function describe(err?: string) {
  const d = PLACES[state.district], s = STYLES[state.style], i = stage.info;
  card.replaceChildren(
    el('h2', {}, `${d.name} · ${s.name}`),
    el('div', { className: 'muted' }, `${d.where}, ${s.light ?? d.light}`),
    el('p', { className: 'blurb' }, s.blurb),
    ...(err ? [el('p', { className: 'art-error' }, err)] : []),
    el('div', { className: 'meta' },
      i ? `Foxes ${i.foxes.map((n) => '#' + n).join(', ')} · bikes ${i.bikes.join(', ')}` : '',
      el('br'),
      i ? `${i.backend} · ${tier} tier · ${fps ? fps.toFixed(0) + ' fps (live, not a benchmark)' : ''} · built in ${(i.buildMs / 1000).toFixed(1)} s · ${(loadedBytes() / 1e6).toFixed(1)} MB art loaded` : ''),
  );
}

let token = 0;
async function go(next: Partial<typeof state>) {
  Object.assign(state, next);
  sync();
  const mine = ++token;
  loading.hidden = false;
  loading.textContent = `Building ${PLACES[state.district].name} · ${STYLES[state.style].name}…`;
  try {
    await stage.show(state.district, state.style);
    if (mine !== token) return;
    if (next.district || !stage.current || next.shot) stage.shot(state.shot);
    describe();
  } catch (e) {
    describe(e instanceof Error ? e.message : String(e));
  } finally {
    if (mine === token) loading.hidden = true;
  }
}

let acc = 0, frames = 0;
stage.onFrame = (dt) => {
  acc += dt;
  frames++;
  if (acc > 1) {
    fps = frames / acc;
    acc = frames = 0;
    if (!loading.hidden) return;
    const meta = card.querySelector('.meta');
    if (meta) describe();
  }
};

// capture hook for the proof screenshots (tools/art/src/capture.mjs)
declare global {
  interface Window { __art?: { ready: Promise<void>; show: (d: PlaceId, s: StyleId, shot?: ShotName, ride?: number) => Promise<void>; info: () => unknown } }
}
const ready = (async () => {
  await stage.init();
  sync();
  await go({ shot: state.shot });
})();
window.__art = {
  ready,
  async show(d, s, shot = 'hero', ride) {
    state.shot = shot;
    await go({ district: d, style: s, shot });
    stage.shot(shot);
    if (ride !== undefined) stage.ride = ride;
    // let shadows, AO and the bloom chain settle
    await new Promise((r) => setTimeout(r, 400));
  },
  info: () => ({
    ...stage.info, ...stage.stats(), fps, artMB: loadedBytes() / 1e6,
    camera: [...stage.camera.position.toArray(), stage.camera.fov, ...stage.controls.target.toArray()].map((v) => Math.round(v * 100) / 100),
  }),
};
