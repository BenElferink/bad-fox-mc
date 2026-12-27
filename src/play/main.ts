// /play (preview deployments only, #21): Redtail County built from its data and lit in Sunlit, the game's look.
// URL: ?view=forks|rider|overview|harbor|ironbridge|drywash  &tier=desktop|phone  &backend=webgl  &ui=0
//      look-dev: &ao=0  &shadows=0  &verges=mark  &normals=1
//      engine (PR 2, in progress): &stream=1 streams the ground from a worker and grows the grass
//      plugins (src/play/plug.ts): &district=<id>[,<id>…]|all  &ride=<id>  &hud=0; each streams the ground too
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import './play.css';
import { loadedBytes } from '../engine/assets';
import { redtail } from '../engine/county/redtail';
import { countyScene, skin } from '../engine/county/scene';
import { groundSurface } from '../engine/county/mesh';
import { DETAIL, TILE } from '../engine/stream/chunks';
import { Streamer } from '../engine/stream/streamer';
import { grassField } from '../engine/cover/grass';
import { followSun } from '../engine/look/light';
import { prepareSunlit, sunlitMaterial, sunlitStage, type LookQuality } from '../engine/look/sunlit';
import { Instances } from '../engine/instance/instances';
import { Physics } from '../engine/physics/client';
import { chosen, type DistrictHandle, type HudHandle, type PlayContext, type RideSession, type Tier } from './plug';

// every plugin registers itself when its file loads (src/play/plug.ts)
import.meta.glob('./plugins/*.ts', { eager: true });

const q = new URLSearchParams(location.search);
let pickError = '';
const pick = (() => {
  try { return chosen(q); } catch (e) { pickError = (e as Error).message; return { districts: [], huds: [], ride: null }; }
})();
const tier: Tier = q.get('tier') === 'phone' || (q.get('tier') !== 'desktop' && matchMedia('(max-width: 640px), (pointer: coarse)').matches) ? 'phone' : 'desktop';
const QUALITY: Record<Tier, LookQuality & { pixelRatio: number; shadowExtent: number }> = {
  desktop: { shadowSize: 2048, aoScale: 0.75, bloom: true, pixelRatio: 2, shadowExtent: 70 },
  phone: { shadowSize: 1024, aoScale: 0.5, bloom: true, pixelRatio: 1.5, shadowExtent: 45 },
};
const quality = { ...QUALITY[tier] };
// look-dev switches, for telling apart what draws a defect: &ao=0 turns the ambient occlusion off, &shadows=0 the sun's
// shadows, and &verges=mark paints the road verges flat magenta so their edges show
if (q.get('ao') === '0') quality.aoScale = 0;
if (q.get('ui') === '0') document.documentElement.classList.add('noui');

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const canvas = el('canvas', { className: 'play-canvas' });
const loading = el('div', { className: 'play-loading' }, 'Loading Redtail County…');
const views = el('div', { className: 'play-seg', role: 'group', ariaLabel: 'View' });
const bar = el('header', { className: 'play-bar' },
  el('div', { className: 'play-title' }, el('span', { className: 'play-badge' }, 'Turf Wars'), el('span', {}, el('a', { href: '/lab' }, 'Lab'), ' · Play preview, #21')),
  views);
const card = el('section', { className: 'play-card', ariaLive: 'polite' });
const hud = el('div', { className: 'play-hud' });
document.body.append(canvas, hud, bar, card, loading);

const world = redtail();
const C = world.county;
const node = (id: string) => C.nodes.find((n) => n.id === id)!;
const ground = (x: number, z: number) => world.ground(x, z).y;

/** camera views: where the camera is and what it looks at, from the county's own data */
// (subject: what must stay in frame on a portrait screen, where the camera turns to it and widens to a horizontal fov
// of `fov`; a landscape view keeps its own composition)
const VIEWS: Record<string, { name: string; at: () => { pos: THREE.Vector3; look: THREE.Vector3; fov: number; subject?: THREE.Vector3 } }> = {
  forks: {
    name: 'Three Forks',
    at: () => {
      const n = node('forks');
      return { pos: new THREE.Vector3(n.x + 38, ground(n.x + 38, n.z + 46) + 7, n.z + 46), look: new THREE.Vector3(n.x - 20, ground(n.x, n.z) + 2, n.z - 10), fov: 55, subject: new THREE.Vector3(n.x, ground(n.x, n.z), n.z) };
    },
  },
  rider: {
    name: 'Rider',
    at: () => {
      // a rider's eye (1.6 m) on the grass beside the Old Fort trail (a dirt track), looking along it
      const r = world.roads.find((r) => r.id === 'fort_trail')!, i = Math.floor(r.pts.length * 0.4);
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[Math.min(r.pts.length - 1, i + 6)], L = Math.hypot(bx - ax, bz - az) || 1;
      const dx = (bx - ax) / L, dz = (bz - az) / L, x = ax - dz * 5.5 - dx * 6, z = az + dx * 5.5 - dz * 6;
      return { pos: new THREE.Vector3(x, ground(x, z) + 1.6, z), look: new THREE.Vector3(ax + dx * 40, ground(ax + dx * 40, az + dz * 40) + 0.3, az + dz * 40), fov: 60 };
    },
  },
  harbor: {
    name: 'Harbour',
    at: () => {
      const n = node(C.nodes.find((n) => n.id.startsWith('s_gull'))?.id ?? 'forks');
      return { pos: new THREE.Vector3(n.x + 160, ground(n.x + 160, n.z + 120) + 40, n.z + 120), look: new THREE.Vector3(n.x - 150, 0, n.z), fov: 55, subject: new THREE.Vector3(n.x - 40, ground(n.x, n.z), n.z) };
    },
  },
  ironbridge: {
    name: 'Iron Bridge',
    at: () => {
      const r = world.roads.find((r) => r.id === 'iron_bridge_n')!, i = Math.floor(r.pts.length / 2);
      const [x, z] = r.pts[i];
      // the bridge itself: the middle of the road's spans
      const on = r.pts.map((_, j) => j).filter((j) => r.bridge[j]), b = on.length ? on[Math.floor(on.length / 2)] : i;
      const subject = new THREE.Vector3(r.pts[b][0], r.y[b] - 4, r.pts[b][1]);
      // (landscape: the bridge in the left third, the river running out of the frame below it)
      return { pos: new THREE.Vector3(x + 110, r.y[i] + 22, z + 70), look: new THREE.Vector3(x, r.y[i] - 4, z).lerp(subject, 0.6), fov: 50, subject };
    },
  },
  drywash: {
    name: 'Dry Wash',
    at: () => {
      // Table Mesa from the airstrip road below it, on the sunlit side (the camera looks away from the sun, like the
      // lab's corners), at the height of a rider's eye a little above the road
      const m = C.landmarks.find((l) => l.id === 'mesa_1')!, r = world.roads.find((r) => r.id === 'airstrip_rd_s')!;
      const [x, z] = r.pts.reduce((a, p) => (Math.hypot(p[0] - m.x, p[1] - m.z) < Math.hypot(a[0] - m.x, a[1] - m.z) ? p : a));
      const L = Math.hypot(x - m.x, z - m.z), px = x + ((x - m.x) / L) * 60, pz = z + ((z - m.z) / L) * 60;
      return { pos: new THREE.Vector3(px, ground(px, pz) + 4, pz), look: new THREE.Vector3(m.x - 120, ground(m.x, m.z) * 0.55, m.z), fov: 62, subject: new THREE.Vector3(m.x - 40, ground(m.x, m.z) * 0.55, m.z) };
    },
  },
  overview: {
    name: 'County',
    at: () => ({ pos: new THREE.Vector3(-900, 1900, 2900), look: new THREE.Vector3(200, 0, -150), fov: 50 }),
  },
};
for (const d of pick.districts)
  for (const [id, v] of Object.entries(d.views?.(world) ?? {}))
    VIEWS[id] = { name: v.name, at: () => ({ pos: new THREE.Vector3(...v.pos), look: new THREE.Vector3(...v.look), fov: v.fov }) };
const viewIds = Object.keys(VIEWS);
let view = viewIds.includes(q.get('view') ?? '') ? q.get('view')! : 'forks';

// reversed depth: even precision from the bike's wheels to the horizon 14 km out, so a road 7 cm above its bed doesn't
// flicker into the ground a few hundred metres away
const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: q.get('backend') === 'webgl', powerPreference: 'high-performance', reversedDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const lights = new THREE.Group();
scene.add(lights);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 40000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 3;
controls.maxDistance = 6000;

// a portrait screen keeps the view's horizontal field instead of its vertical one (capped at 90° tall)
const fovFor = (fov: number) => {
  if (camera.aspect >= 1) return fov;
  const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) / camera.aspect;
  return Math.min(90, THREE.MathUtils.radToDeg(2 * Math.atan(t)));
};
let viewFov = 55;
function resize() {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = fovFor(viewFov);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const viewButtons = viewIds.map((id) => {
  const b = el('button', { type: 'button' }, VIEWS[id].name);
  b.addEventListener('click', () => go(id));
  views.append(b);
  return b;
});
// on a phone the switcher scrolls: keep the chosen view's button in sight, also once the bar is laid out or resized
function centreChosen() {
  const b = viewButtons[viewIds.indexOf(view)];
  if (b) views.scrollLeft = b.offsetLeft - views.offsetLeft - (views.clientWidth - b.offsetWidth) / 2;
}
new ResizeObserver(centreChosen).observe(views);
function go(id: string) {
  view = id;
  const v = VIEWS[id].at();
  camera.position.copy(v.pos);
  viewFov = v.fov;
  camera.fov = fovFor(v.fov);
  camera.updateProjectionMatrix();
  controls.target.copy(camera.aspect < 1 && v.subject ? v.subject : v.look);
  controls.update();
  viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(viewIds[i] === id)));
  centreChosen();
  const u = new URL(location.href);
  u.searchParams.set('view', id);
  history.replaceState(null, '', u);
}

let info = { backend: '', tiles: 0, buildMs: 0, drawCalls: 0, triangles: 0, fps: 0 };
function describe(err?: string) {
  card.replaceChildren(
    el('h2', {}, C.name),
    el('div', { className: 'muted' }, `${C.districts.map((d) => d.name).join(' · ')} · ${world.roads.length} roads, ${(world.roads.reduce((a, r) => a + r.length, 0) / 1000).toFixed(1)} km`),
    ...(err ? [el('p', { className: 'play-error' }, err)] : []),
    el('div', { className: 'muted' },
      `${info.backend} · ${tier} tier · ${info.fps ? info.fps.toFixed(0) + ' fps (live, not a benchmark)' : ''} · ${info.drawCalls} draws · ${(info.triangles / 1e6).toFixed(2)} M tris · built in ${(info.buildMs / 1000).toFixed(1)} s · ${(loadedBytes() / 1e6).toFixed(1)} MB art`),
  );
}

let sun: THREE.DirectionalLight | null = null;
let pipeline: THREE.RenderPipeline | null = null;
const streaming = q.get('stream') === '1' || pick.districts.length > 0 || !!pick.ride;
let streamer: Streamer | null = null, coverAt = 0;
let instances: Instances | null = null, physics: Physics | null = null, ctx: PlayContext | null = null;
let districts: { id: string; h: DistrictHandle }[] = [], huds: HudHandle[] = [], ride: RideSession | null = null;
/** the ground streams around the ride's focus while one runs, around the orbit camera's target otherwise */
const focus = (): [number, number] => (ride ? ride.focus() : [controls.target.x, controls.target.z]);
function startPhysics(s: Streamer) {
  const p = new Physics(new Worker(new URL('../engine/physics/worker.ts', import.meta.url), { type: 'module' }));
  // a chunk swapped for another detail unloads first, then loads; only the finest have heights and decks. The decks'
  // keys start 'road:' so they never meet a district's own
  const decks = new Map<string, string[]>();
  const put = (c: ReturnType<Streamer['chunks']>[number]) => {
    if (c.heights) p.addChunk(c.plan.key, c.plan.ix * TILE, c.plan.iz * TILE, TILE, c.plan.cells, c.heights);
    const keys = (c.decks ?? []).map((d) => {
      const key = `road:${c.plan.key}:${d.surface}`;
      p.addDeck(key, d.vertices.slice(), d.indices.slice(), d.surface);
      return key;
    });
    if (keys.length) decks.set(c.plan.key, keys);
  };
  s.chunks().forEach(put);
  s.on('load', put);
  s.on('unload', (c) => {
    p.removeChunk(c.plan.key);
    for (const key of decks.get(c.plan.key) ?? []) p.removeDeck(key);
    decks.delete(c.plan.key);
  });
  return p;
}
/** waits for what the districts and the ride show from here */
async function settlePlugins() {
  const t0 = performance.now();
  let done = false;
  const all = Promise.all([...districts.map((d) => d.h.ready()), ride?.ready?.()]).then(() => (done = true));
  while (!done && performance.now() - t0 < 60000) {
    for (const d of districts) d.h.update(camera);
    streamer?.update(30);
    await Promise.race([all, new Promise((r) => setTimeout(r, 16))]);
  }
  instances?.update(camera);
}
const grass = streaming ? grassField(tier === 'desktop' ? { count: 150_000, radius: 32 } : { count: 25_000, radius: 20 }) : null;
/** swaps in streamed chunks until everything around the focus is in, and, when the plan moved, a newer cover map */
async function settle(moved: boolean) {
  if (!streamer) return;
  const t0 = performance.now();
  let done = false;
  void streamer.ready().then(() => (done = true));
  while ((!done || (moved && grass && coverAt < t0)) && performance.now() - t0 < 20000) {
    streamer.update(30);
    await new Promise((r) => setTimeout(r, 16));
  }
}
const ready = (async () => {
  await renderer.init();
  resize();
  info.backend = (renderer as unknown as { backend: { isWebGPUBackend?: boolean } }).backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  go(view);
  const t = performance.now();
  // let the loading screen paint before the (blocking) build
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const built = countyScene(world, [controls.target.x, controls.target.z], DETAIL, { tiles: !streaming });
  await prepareSunlit(built.surfaces);
  const made = skin(built.group, sunlitMaterial);
  // &normals=1 paints the land, roads and verges with their own normals, so a fold in the geometry shows as an edge
  if (q.get('normals') === '1') built.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = new THREE.MeshNormalNodeMaterial(); });
  if (streaming) {
    const surface = groundSurface(world);
    streamer = new Streamer(world, {
      surface, material: made.get(surface.key)!, parent: built.group,
      worker: new Worker(new URL('../engine/stream/worker.ts', import.meta.url), { type: 'module' }),
      onCover: (map) => { grass!.setMap(map); coverAt = performance.now(); },
    });
    scene.add(grass!.mesh);
    await settle(streamer.setFocus(controls.target.x, controls.target.z));
    instances = new Instances(scene);
    const s = streamer;
    ctx = {
      world, scene, camera, renderer, controls, tier, params: q, streamer: s, instances, hud,
      physics: () => (physics ??= startPhysics(s)),
    };
    for (const d of pick.districts) districts.push({ id: d.id, h: await d.attach(ctx) });
    huds = pick.huds.map((h) => h.mount(hud, ctx!));
    if (pick.ride) {
      ride = await pick.ride.start(ctx);
      controls.enabled = false;
      await settle(streamer.setFocus(...focus()));
    }
    await settlePlugins();
  }
  if (q.get('verges') === 'mark') {
    const v = built.group.getObjectByName('verges') as THREE.Mesh | undefined;
    if (v) v.material = new THREE.MeshBasicNodeMaterial({ color: '#ff00ff' });
  }
  scene.add(built.group);
  const look = await sunlitStage({
    renderer, scene, camera, light: C.light, lights, points: [], quality,
    shadow: { extent: quality.shadowExtent, center: [controls.target.x, controls.target.z] },
    horizon: { from: 15000, to: 31000 },
  });
  pipeline = look.pipeline;
  sun = look.sun;
  if (q.get('shadows') === '0') sun.castShadow = false;
  await renderer.compileAsync(scene, camera);
  info.tiles = streamer ? streamer.chunks().length : built.tiles;
  info.buildMs = performance.now() - t;
  loading.hidden = true;
  describe(pickError || undefined);
})().catch((e) => {
  loading.hidden = true;
  describe(e instanceof Error ? e.message : String(e));
  console.error(e); // shown on the card; logged once, not re-thrown as an unhandled rejection
});

let acc = 0, frames = 0, last = performance.now(), lastFrame = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  acc += (now - last) / 1000;
  last = now;
  frames++;
  const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
  lastFrame = now;
  physics?.frame(now);
  if (ride) ride.update(dt);
  else {
    controls.update();
    // never under the ground
    const floor = world.height(camera.position.x, camera.position.z) + 1.2;
    if (camera.position.y < floor) camera.position.y = floor;
  }
  if (!pipeline) return;
  const [fx, fz] = focus();
  if (sun) followSun(sun, fx, ride ? world.height(fx, fz) : controls.target.y, fz);
  if (streamer) {
    streamer.setFocus(fx, fz);
    streamer.update(tier === 'desktop' ? 2 : 1);
  }
  for (const d of districts) d.h.update(camera);
  instances?.update(camera);
  for (const h of huds) h.update?.(dt);
  renderer.info.reset();
  pipeline.render();
  if (acc > 1) {
    const r = renderer.info.render as unknown as { drawCalls?: number; calls?: number; triangles: number };
    info = { ...info, fps: frames / acc, drawCalls: r.drawCalls ?? r.calls ?? 0, triangles: r.triangles };
    acc = frames = 0;
    describe();
  }
});

// capture hook for proof screenshots and checks
declare global {
  interface Window {
    __play?: {
      ready: Promise<void>; view: (id: string) => Promise<void>; info: () => unknown;
      look: (pos: [number, number, number], at: [number, number, number], fov?: number) => Promise<void>;
      ground: (x: number, z: number) => number;
    };
  }
}
window.__play = {
  ready,
  async view(id) {
    if (!(id in VIEWS)) throw new Error(`unknown view ${id}: ${Object.keys(VIEWS).join(', ')}`);
    go(id);
    if (streamer) await settle(streamer.setFocus(...focus()));
    await settlePlugins();
    await new Promise((r) => setTimeout(r, 600)); // shadows, AO and bloom settle
  },
  info: () => ({
    ...info, view, tier, artMB: loadedBytes() / 1e6,
    ...(districts.length ? { districts: Object.fromEntries(districts.map((d) => [d.id, d.h.stats?.() ?? {}])) } : {}),
  }),
  // look-dev: any camera (for close-ups of a defect), and the land's height under a point
  async look(pos, at, fov = 50) {
    camera.position.set(...pos);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    controls.target.set(...at);
    controls.update();
    await new Promise((r) => setTimeout(r, 600));
  },
  ground,
};
