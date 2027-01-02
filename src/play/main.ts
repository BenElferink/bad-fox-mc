// /play (preview deployments only, #21): Redtail County built from its data and lit in Sunlit, the game's look.
// URL: ?view=forks|rider|overview|harbor|ironbridge|drywash  &tier=desktop|phone  &backend=webgl  &ui=0
//      look-dev: &ao=0  &shadows=0  &verges=mark  &horizon=mark  &normals=1
//      engine: the ground, roads and water are built in a worker and stream in, the near ground first, and the grass
//      grows; &stream=0 builds the whole county on the main thread in one go instead (no grass, no plugins)
//      plugins (src/play/plug.ts): &district=<id>[,<id>…]|all  &ride=<id>  &hud=0; each streams the ground too
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import './play.css';
import { loadedBytes } from '../engine/assets';
import { redtail } from '../engine/county/redtail';
import { countyScene, skin } from '../engine/county/scene';
import type { Surface } from '../engine/look/surface';
import { sceneryMeshes, type MeshData } from '../engine/stream/scenery';
import { groundSurface } from '../engine/county/mesh';
import { DETAIL, REPLAN, SHADOW_EXTENT, TILE } from '../engine/stream/chunks';
import { Streamer } from '../engine/stream/streamer';
import { grassField } from '../engine/cover/grass';
import { followSun } from '../engine/look/light';
import { prepareSunlit, sunlitMaterial, sunlitStage, type LookQuality } from '../engine/look/sunlit';
import { Instances } from '../engine/instance/instances';
import { Physics } from '../engine/physics/client';
import { chosen, type DistrictHandle, type HudHandle, type PlayContext, type RideSession, type Tier } from './plug';

// every plugin registers itself when its file loads (src/play/plug.ts)
import.meta.glob('./plugins/*.ts', { eager: true });

/**
 * Where the start's time goes: when each stage ended, ms from the page's start (module: this file runs; world: the
 * county's data checked and graded; gpu: the renderer is up; textures: the ground's art loaded; scenery: the roads,
 * water and horizon arrived from the worker, then `sceneryIn` skinned and in the scene; near: the ground around the
 * view is in; look: lights, shadows and the post passes; compile: the shaders; first: the first view shows; roadsRest:
 * the roads farther out are in the scene; all: the whole county is in, while it shows: the ground, and those roads or
 * their failure, which the card shows). `__play.info()` has them, and the chunk worker's own stages beside them.
 */
const stages: Record<string, number> = { module: Math.round(performance.now()) };
const mark = (name: string) => void (stages[name] = Math.round(performance.now()));
const q = new URLSearchParams(location.search);
let pickError = '';
const pick = (() => {
  try { return chosen(q); } catch (e) { pickError = (e as Error).message; return { districts: [], huds: [], ride: null }; }
})();
const tier: Tier = q.get('tier') === 'phone' || (q.get('tier') !== 'desktop' && matchMedia('(max-width: 640px), (pointer: coarse)').matches) ? 'phone' : 'desktop';
const QUALITY: Record<Tier, LookQuality & { pixelRatio: number; shadowExtent: number }> = {
  desktop: { shadowSize: 2048, aoScale: 0.75, bloom: true, pixelRatio: 2, shadowExtent: SHADOW_EXTENT.desktop },
  phone: { shadowSize: 1024, aoScale: 0.5, bloom: true, pixelRatio: 1.5, shadowExtent: SHADOW_EXTENT.phone },
};
const quality = { ...QUALITY[tier] };
// look-dev switches, for telling apart what draws a defect: &ao=0 turns the ambient occlusion off, &shadows=0 the sun's
// shadows, and &verges=mark paints the road verges flat magenta so their edges show. For telling apart what a frame
// costs (tools/play/src/cost.mjs): &bloom=0, &shadow=<texels a side>, &extent=<shadow area, metres>, &pr=<pixel ratio
// cap>, &grass=phone (the phone's grass on any tier)
if (q.get('ao') === '0') quality.aoScale = 0;
if (q.get('bloom') === '0') quality.bloom = false;
if (Number(q.get('shadow')) > 0) quality.shadowSize = Number(q.get('shadow'));
if (Number(q.get('extent')) > 0) quality.shadowExtent = Number(q.get('extent'));
if (Number(q.get('pr')) > 0) quality.pixelRatio = Number(q.get('pr'));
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
mark('world');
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
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
/** what went wrong, which the card keeps showing (it is written again every second): the start failed, or the roads
 *  farther out didn't come in (said only while that is so, and never in place of the start's own error) */
let startError = '', roadsError = '';
function describe() {
  card.replaceChildren(
    el('h2', {}, C.name),
    el('div', { className: 'muted' }, `${C.districts.map((d) => d.name).join(' · ')} · ${world.roads.length} roads, ${(world.roads.reduce((a, r) => a + r.length, 0) / 1000).toFixed(1)} km`),
    ...[pickError, startError || roadsError].filter(Boolean).map((e) => el('p', { className: 'play-error' }, e)),
    el('div', { className: 'muted' },
      `${info.backend} · ${tier} tier · ${info.fps ? info.fps.toFixed(0) + ' fps (live, not a benchmark)' : ''} · ${info.drawCalls} draws · ${(info.triangles / 1e6).toFixed(2)} M tris · first view in ${secs(stages.first ?? 0)}${stages.all ? ` · county in ${secs(stages.all)}` : ''} · ${(loadedBytes() / 1e6).toFixed(1)} MB art`),
  );
}

let sun: THREE.DirectionalLight | null = null;
let pipeline: THREE.RenderPipeline | null = null;
const streaming = q.get('stream') !== '0' || pick.districts.length > 0 || !!pick.ride;
/** the first view waits for the ground within this of the focus (the finest ring); the rest streams in while it shows */
const NEAR = DETAIL[0].within;
let streamer: Streamer | null = null;
/** ends once the roads farther out (the worker's 'rest') are in the scene, or are known to have failed (`roadsError`):
 *  always within FAR_ROADS_S of the first part's arrival, whatever the worker does */
let farRoads: Promise<void> = Promise.resolve();
const FAR_ROADS_S = 90;
/** run once, right after the next frame is drawn */
let afterFrame: (() => void) | null = null;
/** the centre of the cover map the grass reads, metres */
let coverC: [number, number] | null = null;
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
const grass = streaming ? grassField(tier === 'desktop' && q.get('grass') !== 'phone' ? { count: 400_000, radius: 22, near: 7 } : { count: 64_000, radius: 9, near: 4.5 }) : null;
/**
 * Moves the streaming focus to `at` and swaps in chunks until everything around it is in (with `within`, everything
 * that near it), and the grass reads a cover map centred there. (Waiting for any newer cover map was not enough: one
 * centred on the old spot, rebuilt for a district's footprints, could arrive first, so a ride starting far from the view
 * showed the old spot's grass in its first frame.)
 */
async function settle(at: [number, number], within = Infinity) {
  if (!streamer) return;
  const s = streamer, moved = s.setFocus(...at);
  const centred = () => !grass || (!!coverC && Math.hypot(coverC[0] - at[0], coverC[1] - at[1]) <= 2);
  // (a new plan asks for a map round its focus itself)
  if (!moved && !centred()) s.coverAround(...at);
  const t0 = performance.now();
  let done = false;
  void s.ready(within).then(() => (done = true));
  while ((!done || !centred()) && performance.now() - t0 < 20000) {
    s.update(30);
    await new Promise((r) => setTimeout(r, 16));
  }
}
/** look-dev: &normals=1 paints the land, roads and verges with their own normals, so a fold in the geometry shows as an
 * edge; &verges=mark paints the verges magenta; &horizon=mark paints the horizon's ground magenta through the haze, so
 * where it ends shows */
function debugLooks(root: THREE.Object3D) {
  if (q.get('normals') === '1') root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = new THREE.MeshNormalNodeMaterial(); });
  if (q.get('verges') === 'mark') {
    const v = root.getObjectByName('verges') as THREE.Mesh | undefined;
    if (v) v.material = new THREE.MeshBasicNodeMaterial({ color: '#ff00ff' });
  }
  if (q.get('horizon') === 'mark') {
    const h = root.getObjectByName('horizon') as THREE.Mesh | undefined;
    if (h) h.material = new THREE.MeshBasicNodeMaterial({ color: '#ff00ff', fog: false });
  }
}
const ready = (async () => {
  await renderer.init();
  resize();
  info.backend = (renderer as unknown as { backend: { isWebGPUBackend?: boolean } }).backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  go(view);
  mark('gpu');
  const t = performance.now();
  // let the loading screen paint before the (blocking) build
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const surface = groundSurface(world);
  // streaming, the main thread builds nothing: the worker sends the ground, roads, water and horizon
  const built = streaming
    ? { group: Object.assign(new THREE.Group(), { name: 'county' }), surfaces: [surface], tiles: 0 }
    : countyScene(world, [controls.target.x, controls.target.z], DETAIL);
  mark('scene');
  await prepareSunlit(built.surfaces);
  mark('textures');
  const made = skin(built.group, sunlitMaterial);
  if (!made.has(surface.key)) made.set(surface.key, sunlitMaterial(surface));
  debugLooks(built.group);
  // lets the far roads into the scene: with the look's `compile` once the first view shows, so they neither hold it up
  // nor stop a frame when they come; without it at once, when the first view itself needs them
  let letFarIn: (compile?: (root: THREE.Object3D) => Promise<void>) => void = () => {};
  if (streaming) {
    let arrived!: (m: MeshData[]) => void, failed!: (e: Error) => void;
    const posted = new Promise<MeshData[]>((ok, no) => { arrived = ok; failed = no; });
    const worker = new Worker(new URL('../engine/stream/worker.ts', import.meta.url), { type: 'module' });
    let farArrived!: (m: MeshData[]) => void, farFailed!: (e: Error) => void;
    const farPosted = new Promise<MeshData[]>((ok, no) => { farArrived = ok; farFailed = no; });
    const farMayCome = new Promise<((root: THREE.Object3D) => Promise<void>) | undefined>((ok) => { letFarIn = ok; });
    // (a worker that fails to load or throws, or scenery that never comes, ends the start with an error, not a hang)
    worker.addEventListener('error', (e) => {
      const err = new Error(`the chunk worker failed: ${e.message || 'it did not load'}`);
      failed(err);
      farFailed(err);
    });
    const late = setTimeout(() => failed(new Error('the roads and water did not arrive within 90 s')), 90000);
    void posted.then(() => clearTimeout(late), () => clearTimeout(late));
    streamer = new Streamer(world, {
      surface, material: made.get(surface.key)!, parent: built.group, worker,
      onCover: (map) => { grass!.setMap(map); coverC = [map.x0 + (map.res * map.texel) / 2, map.z0 + (map.res * map.texel) / 2]; },
      // (the roads round the first focus, the water and the horizon come first, and the start waits for them; the other
      // roads follow once the finest ground round the focus is built)
      onScenery: (m, err, part) => {
        if (m) return part === 'rest' ? farArrived(m) : arrived(m);
        // (the worker builds the second part only after the first, so an error after the first is the second's)
        failed(new Error(`the roads and water: ${err}`));
        farFailed(new Error(err));
      },
    });
    const addScenery = async (data: MeshData[], name: string, compile?: (root: THREE.Object3D) => Promise<void>) => {
      // (the verges and the horizon wear the ground's own surface, so they take the streamed ground's material)
      const meshes = sceneryMeshes(data, new Map([[surface.key, surface]]));
      await prepareSunlit([...new Set(meshes.map((m) => m.userData.surface as Surface))]);
      const g = new THREE.Group();
      g.name = name;
      g.add(...meshes);
      skin(g, sunlitMaterial, made);
      debugLooks(g);
      // (shaders that can't be built ahead are built in the frame that first shows them)
      await compile?.(g).catch((e) => console.error(`${name}: building its shaders ahead failed`, e));
      built.group.add(g);
    };
    const sceneryIn = posted.then(async (data) => {
      mark('scenery');
      await addScenery(data, 'scenery');
      mark('sceneryIn');
    });
    const farIn = farPosted.then(async (data) => {
      await addScenery(data, 'scenery rest', await farMayCome);
      mark('roadsRest');
    });
    // (if the first part fails, the start's own error says so)
    farRoads = posted.then(() => {
      let late = 0;
      const never = new Promise<never>((_, no) => { late = window.setTimeout(() => no(new Error(`not in after ${FAR_ROADS_S} s`)), FAR_ROADS_S * 1000); });
      return Promise.race([farIn, never]).finally(() => clearTimeout(late));
    }, () => {}).catch((e: Error) => {
      roadsError = `The roads farther out are missing: ${e.message}`;
      console.error(roadsError);
      describe();
    });
    // (late is better than never)
    void farIn.then(() => { roadsError = ''; }, () => {});
    const from: [number, number] = [controls.target.x, controls.target.z];
    // (look-dev paints the streamed ground too)
    streamer.on('load', (c) => debugLooks(c.ground));
    scene.add(grass!.mesh);
    await Promise.all([settle(from, NEAR), sceneryIn]);
    mark('near');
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
      // (the ride's own spot: its ground and a cover map round it before the first view)
      await settle(focus(), NEAR);
      // (a ride that starts away from the view stands among roads of the second part: its first view needs them)
      const [x, z] = focus();
      if (Math.hypot(x - from[0], z - from[1]) >= REPLAN) {
        letFarIn();
        await farRoads;
      }
    }
    await settlePlugins();
  }
  scene.add(built.group);
  const look = await sunlitStage({
    renderer, scene, camera, light: C.light, lights, points: [], quality,
    shadow: { extent: quality.shadowExtent, center: [controls.target.x, controls.target.z] },
    horizon: { from: 15000, to: 31000 },
  });
  mark('look');
  pipeline = look.pipeline;
  sun = look.sun;
  if (q.get('shadows') === '0') sun.castShadow = false;
  await renderer.compileAsync(scene, camera);
  mark('compile');
  info.tiles = streamer ? streamer.chunks().length : built.tiles;
  info.buildMs = performance.now() - t;
  loading.hidden = true;
  mark('first');
  describe();
  afterFrame = () => letFarIn(look.compile);
  // the rest of the county streams in while the first view shows
  if (streamer) void Promise.all([streamer.ready(), farRoads]).then(() => { mark('all'); info.tiles = streamer!.chunks().length; describe(); });
})().catch((e) => {
  loading.hidden = true;
  startError = e instanceof Error ? e.message : String(e);
  describe();
  console.error(e); // shown on the card; logged once, not re-thrown as an unhandled rejection
});

/** the frame-rate check's sample (`__play.frames`): every frame's time while it runs, the camera orbiting the target */
interface FrameStats { frames: number; medianMs: number; p95Ms: number; p99Ms: number; maxMs: number; fps: number; drawCalls: number; triangles: number }
let sample: { until: number; ms: number[]; orbit: number; draws: number; tris: number; done: (s: FrameStats) => void } | null = null;
const counts = () => {
  const r = renderer.info.render as unknown as { drawCalls?: number; calls?: number; triangles: number };
  return { draws: r.drawCalls ?? r.calls ?? 0, tris: r.triangles };
};
function endSample() {
  const s = sample!, ms = s.ms.slice().sort((a, b) => a - b), at = (q: number) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] ?? 0;
  sample = null;
  s.done({
    frames: ms.length, medianMs: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99), maxMs: ms[ms.length - 1] ?? 0,
    fps: ms.length / (ms.reduce((a, b) => a + b, 0) / 1000 || 1), drawCalls: s.draws, triangles: s.tris, // the most any one frame drew
  });
}

let acc = 0, frames = 0, last = performance.now(), lastFrame = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  acc += (now - last) / 1000;
  last = now;
  frames++;
  const raw = lastFrame ? now - lastFrame : 0, dt = Math.min(0.1, raw / 1000);
  lastFrame = now;
  if (sample && pipeline) {
    if (raw) sample.ms.push(raw);
    if (now >= sample.until) endSample();
    else if (sample.orbit && !ride) {
      // (round the target, level, at the sample's pace)
      const a = (sample.orbit * Math.PI / 180) * dt, o = camera.position.clone().sub(controls.target);
      camera.position.copy(controls.target).add(o.applyAxisAngle(new THREE.Vector3(0, 1, 0), a));
    }
  }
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
  grass?.follow(camera.position.y - world.height(camera.position.x, camera.position.z));
  for (const h of huds) h.update?.(dt);
  renderer.info.reset();
  // (shaders being built between frames leave the scene pass's target set: see `compile` in look/sunlit.ts)
  renderer.setRenderTarget(null);
  renderer.setMRT(null);
  pipeline.render();
  const then = afterFrame;
  afterFrame = null;
  then?.();
  // (read right after the frame's render: by the next frame's start other work may have reset the counters)
  const c = counts();
  if (sample) {
    sample.draws = Math.max(sample.draws, c.draws);
    sample.tris = Math.max(sample.tris, c.tris);
  }
  if (acc > 1) {
    info = { ...info, fps: frames / acc, drawCalls: c.draws, triangles: c.tris };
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
      frames: (seconds: number, orbitDegPerS?: number) => Promise<FrameStats>;
    };
  }
}
window.__play = {
  ready,
  async view(id) {
    if (!(id in VIEWS)) throw new Error(`unknown view ${id}: ${Object.keys(VIEWS).join(', ')}`);
    go(id);
    // (the whole county can be in the shot, and its triangles in the count: the far roads too)
    if (streamer) await Promise.all([settle(focus()), farRoads]);
    await settlePlugins();
    await new Promise((r) => setTimeout(r, 600)); // shadows, AO and bloom settle
  },
  info: () => ({
    ...info, view, tier, artMB: loadedBytes() / 1e6, stages: { ...stages },
    ...(streamer ? { worker: { ...streamer.stats, stages: { ...streamer.stats.stages } } } : {}),
    ...(districts.length ? { districts: Object.fromEntries(districts.map((d) => [d.id, d.h.stats?.() ?? {}])) } : {}),
  }),
  // look-dev: any camera (for close-ups of a defect), and the land's height under a point
  async look(pos, at, fov = 50) {
    camera.position.set(...pos);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    controls.target.set(...at);
    controls.update();
    // (the ground round the new spot at its own detail before the shot: shot straight after another view, the tiles
    // still held that view's plan, coarser here, and their edges stood apart in steps whose skirts cast thin shadow lines)
    // (and the roads there, if they are far from the start)
    if (streamer) await Promise.all([settle([at[0], at[2]], NEAR), farRoads]);
    await new Promise((r) => setTimeout(r, 600));
  },
  ground,
  // the frame-rate check (tools/play/src/budget.mjs): each frame's time over `seconds`, orbiting the target
  frames: (seconds, orbitDegPerS = 0) => {
    if (sample) return Promise.reject(new Error('a sample is already running'));
    return new Promise((done) => { sample = { until: performance.now() + seconds * 1000, ms: [], orbit: orbitDegPerS, draws: 0, tris: 0, done }; });
  },
};
