// The #19 animation viewer (preview only, mock data: real foxes and bikes from the trait library, no wallet).
// Plays the hand-keyed clips live on each fox's own bones (src/anim/live.ts), so a key edited in src/anim/clips shows
// on reload with no bake; once data/anim/manifest.json exists (after the bake and upload) ?baked=1 plays the published
// sets instead, with the retargeted idle, walk, run, hits and knockdowns.
// ?foxes=12,345  pick foxes · ?tour=1  the proof tour (every clip on a sample of foxes, then every bike), for the video
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadLibrary } from '../../src/lab/library';
import { traitsOf, slugOf, disposeFox, type Fox, type TraitsFile } from '../../src/fox/compose';
import traitsUrl from '../../data/traits/traits.json?url';
import { FoxAnimator, RideController, RIDE_IDLE, WeaponRig, CLASS_OF_BACK, createAnimLibrary, createLiveLibrary, type AnimLibrary, type AnimManifest, type BikeRig, type RideInput } from '../../src/anim';
import { KEYED_CLIPS } from '../../src/anim/clips';

const params = new URLSearchParams(location.search);
const TOUR = params.has('tour');
if (TOUR) document.body.classList.add('tour');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// optional: the published library (absent until the first upload)
// ?baked=local: the bake on this dev server (`bun src/publish.mjs --local` in tools/anim), before anything is uploaded
let baked = Object.values(import.meta.glob<AnimManifest>('../../data/anim/manifest.json', { eager: true, import: 'default' }))[0];
if (params.get('baked') === 'local') {
  const m = (await (await fetch('/tools/anim/build/manifest.local.json')).json()) as AnimManifest;
  const abs = (u: string) => new URL(u, location.origin).href;
  baked = { ...m, base: abs(m.base), sets: Object.fromEntries(Object.entries(m.sets).map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([gg, f]) => [gg, { ...f!, url: abs(f!.url) }]))])) };
}
const useBaked = (params.get('baked') === '1' || params.get('baked') === 'local') && !!baked;
// the measured weapons (data/anim/weapons.json, committed by tools/anim before any upload)
const weapons = Object.values(import.meta.glob<AnimManifest['weapons']>('../../data/anim/weapons.json', { eager: true, import: 'default' }))[0];

// ---- scene ------------------------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1c1714');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
sun.position.set(4, 8, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: 0.9 }));
floor.receiveShadow = true;
scene.add(floor, new THREE.GridHelper(30, 30, '#3a322c', '#2e2823'));
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
camera.position.set(0, 2.2, 7.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, 0);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---- library ----------------------------------------------------------------------------------------------------------
const { composer, manifest } = await loadLibrary();
const traits = (await (await fetch(traitsUrl)).json()) as TraitsFile;
const lib: AnimLibrary & { attach?: (f: Fox) => void } = useBaked ? createAnimLibrary(baked, { devOrigin: location.origin }) : createLiveLibrary({ weapons: weapons ?? baked?.weapons });
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
type BikeEntry = { name: string; full: string; rig: BikeRig; ride: { class: string } };
const bikes = (manifest as unknown as { bikes: Record<string, BikeEntry> }).bikes;

/** The first fox of each gender for every weapon class: the default sample (both rigs, every swing). */
function sampleFoxes(): number[] {
  const seen = new Set<string>(), out: number[] = [];
  for (let n = 1; n <= traits.foxes.length; n++) {
    const t = traitsOf(traits, n);
    const back = t.values.Back ? t.values.Back.replace(/^\(\w\)\s*/, '') : '';
    const key = `${t.gender}|${CLASS_OF_BACK[back] ?? 'unarmed'}`;
    if (!seen.has(key)) { seen.add(key); out.push(n); }
  }
  return out;
}

interface Actor { fox: Fox; anim: FoxAnimator; weapon: WeaponRig; ride: RideController | null; bike: THREE.Object3D | null; home: THREE.Vector3; label: string; travel: { clip: string; from: THREE.Vector3 } | null }

/** Plays a clip; one that travels (rootX/rootZ curves: knockdowns) moves the fox along them, as the game will. */
function play(a: Actor, name: string, o: Parameters<FoxAnimator['play']>[1] = {}) {
  const c = lib.meta(name)?.curves;
  a.travel = c?.rootX || c?.rootZ ? { clip: name, from: a.fox.position.clone() } : null;
  return a.anim.play(name, o);
}
function sampleCurve(k: [number, number][] | undefined, t: number) {
  if (!k?.length) return 0;
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) { const [t0, v0] = k[i - 1], [t1, v1] = k[i]; return v0 + ((v1 - v0) * (t - t0)) / Math.max(t1 - t0, 1e-6); }
  return k[k.length - 1][1];
}
let actors: Actor[] = [];

async function spawn(ids: number[]) {
  // the new foxes load hidden and replace the old ones only once all are ready, so the scene never stands empty
  const next: typeof actors = [];
  const cols = Math.min(ids.length, 7);
  for (const [i, n] of ids.entries()) {
    const fox = await composer.compose(n);
    const t = fox.userData.traits;
    const home = new THREE.Vector3((i % cols - (cols - 1) / 2) * 1.5, 0, -Math.floor(i / cols) * 2.2);
    fox.position.copy(home);
    fox.visible = false;
    scene.add(fox);
    lib.attach?.(fox);
    const anim = new FoxAnimator(fox, lib);
    const backSlug = t.values.Back ? slugOf(t.gender, 'Back', t.values.Back) : undefined;
    const weapon = new WeaponRig(anim, lib.weaponOf(backSlug));
    await anim.ready(['core', 'ride', weapon.set]);
    anim.locomote(0);
    next.push({ fox, anim, weapon, ride: null, bike: null, home, label: `#${n} ${t.gender} ${weapon.cls}`, travel: null });
  }
  for (const a of actors) { a.ride?.dispose(); a.weapon.dispose(); a.anim.dispose(); if (a.bike) scene.remove(a.bike); scene.remove(a.fox); disposeFox(a.fox); }
  for (const a of next) a.fox.visible = true;
  actors = next;
}

let mounts = 0;
async function mountAll(bikeId: string) {
  const b = bikes[bikeId], n = ++mounts;
  const scn = (await gltf.loadAsync(b.full)).scene;
  if (n !== mounts) return; // another bike was picked while this one loaded
  await Promise.all(actors.map(async (a) => {
    if (a.ride) {
      await a.ride.dismount();
      if (n !== mounts) return; // the later pick takes it from here
      a.ride.dispose();
      if (a.bike) scene.remove(a.bike);
    }
    // the rider works in a ground-level holder; the bike's mesh rides groundOffset above it (the Hover Bike floats)
    const bike = new THREE.Group();
    const mesh = scn.clone(true);
    mesh.position.y = b.rig.groundOffset;
    bike.add(mesh);
    bike.position.copy(a.home);
    bike.traverse((o) => { o.castShadow = true; });
    scene.add(bike);
    a.bike = bike;
    a.ride = new RideController(a.anim, bike, b.rig, b.ride.class);
    a.fox.position.copy(bike.localToWorld(a.ride.standSpot()));
    a.fox.quaternion.identity();
    await a.ride.mount().catch((e: unknown) => console.warn(a.label, e)); // another clip was played mid-hop
  }));
}

async function dismountAll() {
  mounts++; // a bike that is still loading is not mounted any more
  await Promise.all(actors.map(async (a) => {
    if (!a.ride) return;
    await a.ride.dismount();
    a.ride.dispose();
    a.ride = null;
    if (a.bike) scene.remove(a.bike);
    a.bike = null;
    a.fox.position.copy(a.home);
  }));
}

// ---- controls ---------------------------------------------------------------------------------------------------------
const clipSel = $<HTMLSelectElement>('clip'), bikeSel = $<HTMLSelectElement>('bike');
for (const n of Object.keys(lib.manifest.clips).sort()) clipSel.add(new Option(n, n));
for (const [id, b] of Object.entries(bikes)) bikeSel.add(new Option(`${b.name} (${b.ride.class})`, id));
$('play').onclick = () => { for (const a of actors) { if (!a.ride) a.fox.position.copy(a.home); void play(a, clipSel.value, { fade: 0.15, hold: !!lib.meta(clipSel.value)?.rootOffset }); } };
$('ride').onclick = () => void (actors.some((a) => a.ride) ? dismountAll() : mountAll(bikeSel.value));
$('draw').onclick = () => { for (const a of actors) void (a.weapon.drawn ? a.weapon.holster() : a.weapon.draw()); };
$('light').onclick = () => { for (const a of actors) void a.weapon.attack('light'); };
$('heavy').onclick = () => { for (const a of actors) void a.weapon.attack('heavy'); };
const foxesIn = $<HTMLInputElement>('foxes');
foxesIn.onchange = () => void spawn(foxesIn.value.split(/[\s,]+/).map(Number).filter((n) => n >= 1 && n <= traits.foxes.length));

// ---- the proof tour ---------------------------------------------------------------------------------------------------
const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let caption = '';
/** the tour's sample in groups of three (a last group of one joins the one before) */
function tourGroups() {
  const sample = sampleFoxes(), groups: number[][] = [];
  for (let i = 0; i < sample.length; i += 3) groups.push(sample.slice(i, i + 3));
  if (groups.length > 1 && groups[groups.length - 1].length < 2) groups[groups.length - 2].push(...groups.pop()!);
  return groups;
}
async function tour() {
  const all = (n: string, o = {}) => Promise.all(actors.map((a) => play(a, n, { fade: 0.15, ...o })));
  const groups = tourGroups();
  let shown = '';
  // a few foxes at a time, close, from the front three-quarter side: the camera follows them (follow, the render loop)
  const show = async (ids: number[]) => {
    if (ids.join() === shown) return;
    await spawn(ids);
    shown = ids.join();
    const f = frameActors(FRONT_3Q);
    camera.position.copy(f.pos); controls.target.copy(f.target);
  };
  follow = FRONT_3Q;
  await show(groups[0]);
  caption = 'idle'; await wait(2);
  if (useBaked) for (const s of [1.4, 3.5, 6]) { caption = `locomotion ${s} m/s`; actors.forEach((a) => a.anim.locomote(s)); await wait(3); }
  actors.forEach((a) => a.anim.locomote(0));
  if (useBaked) {
    for (const h of ['hit_front', 'hit_back']) { caption = h; await all(h); await wait(0.3); }
    for (const [hit, getup] of [['knockdown_back', 'getup_back'], ['knockdown_front', 'getup_front']]) { caption = hit; await all(hit, { hold: true }); await wait(0.4); caption = getup; await all(getup); await wait(0.3); actors.forEach((a) => a.fox.position.copy(a.home)); }
  }
  else for (const g of ['getup_back', 'getup_front']) { caption = g; await all(g); }
  // every weapon class, both genders: draw, light, heavy, light, holster
  for (const g of groups) {
    await show(g);
    const what = actors.map((a) => a.weapon.cls).join(', ');
    caption = `${what}: draw`; await Promise.all(actors.map((a) => a.weapon.draw())); await wait(0.6);
    for (const k of ['light', 'heavy', 'light'] as const) { caption = `${what}: ${k} attack`; await Promise.all(actors.map((a) => a.weapon.attack(k))); await wait(0.4); }
    caption = `${what}: holster`; await Promise.all(actors.map((a) => a.weapon.holster())); await wait(0.5);
  }
  // every bike, three riders each (the groups in turn, three bikes a group)
  for (const [i, id] of Object.keys(bikes).entries()) {
    await show(groups[Math.floor(i / 3) % groups.length]);
    caption = `${bikes[id].name}: hop on`; await mountAll(id);
    const t0 = performance.now();
    while (performance.now() - t0 < 4000) {
      const u = (performance.now() - t0) / 1000;
      caption = `${bikes[id].name}: riding, leaning, steering, braking`;
      for (const a of actors) {
        a.ride?.set({ lean: Math.sin(u * 1.6) * 0.55, steer: Math.sin(u * 1.6 + 0.6) * 0.25, speed: 12 + 10 * Math.sin(u), topSpeed: 30, brake: u > 3.2 ? 1 : 0, throttle: 0.6 });
        if (a.bike) a.bike.rotation.z = -Math.sin(u * 1.6) * 0.55; // the physics banks the bike by the lean
        a.bike?.getObjectByName(bikes[id].rig.steer?.node ?? '')?.rotation.set(0, Math.sin(u * 1.6 + 0.6) * 0.25, 0);
      }
      await wait(1 / 30);
    }
    for (const a of actors) a.bike?.rotation.set(0, a.bike.rotation.y, 0);
    caption = `${bikes[id].name}: hop off`; await dismountAll();
  }
  caption = 'done';
  document.title = 'tour done';
}

// ---- framing: the camera on the foxes (and their weapons and bikes), from a direction ----------------------------------
/**
 * Where the camera goes to fill a frame of `aspect` with every actor, seen from `dir` (towards the camera, any length):
 * the bones (a margin for the fur, the ears above the head), held weapons and bikes, `pad` of breathing room.
 */
function frameActors(dir: THREE.Vector3Like, aspect = camera.aspect, pad = 1.12) {
  const pts: THREE.Vector3[] = [], box = new THREE.Box3(), M = 0.09;
  for (const a of actors) {
    a.fox.updateMatrixWorld(true);
    a.fox.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        const p = o.getWorldPosition(new THREE.Vector3());
        for (const [x, y, z] of [[M, M, M], [-M, -M, -M], [M, -M, -M], [-M, M, M]]) pts.push(p.clone().add(new THREE.Vector3(x, y, z)));
        if (/HeadNub$/.test(o.name) && o.parent) pts.push(p.clone().addScaledVector(p.clone().sub(o.parent.getWorldPosition(new THREE.Vector3())).normalize(), 0.2));
      } else if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) pts.push(...corners(box.setFromObject(o)));
    });
    if (a.bike) pts.push(...corners(box.setFromObject(a.bike)));
  }
  const back = new THREE.Vector3().copy(dir).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tanH = tanV * aspect;
  const centre = box.setFromPoints(pts).getCenter(new THREE.Vector3());
  // centre the extents across the view, then back off until every point is inside the frustum
  for (let it = 0; it < 2; it++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { const q = p.clone().sub(centre); const x = q.dot(right), y = q.dot(up); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    centre.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
  }
  let d = 0;
  for (const p of pts) {
    const q = p.clone().sub(centre);
    d = Math.max(d, q.dot(back) + (Math.abs(q.dot(right)) * pad) / tanH, q.dot(back) + (Math.abs(q.dot(up)) * pad) / tanV);
  }
  return { pos: centre.clone().addScaledVector(back, d), target: centre };
}
function corners(b: THREE.Box3) {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
}
/** the front three-quarter view (from the fox's left front, a little above) */
const FRONT_3Q = new THREE.Vector3(0.75, 0.32, 1);
/** in the tour the camera follows the foxes, eased */
let follow: THREE.Vector3 | null = null;

// ---- stepping by hand (the stills and the tuning helpers below) --------------------------------------------------------
/** steps every fox `sec` seconds at 30 fps, letting promise continuations run between frames as between animation frames */
async function runFrames(sec: number) {
  for (let k = 0; k < sec - 1e-6; k += 1 / 30) {
    for (const a of actors) a.anim.update(1 / 30);
    for (let i = 0; i < 4; i++) await null;
  }
}

// ---- loop -------------------------------------------------------------------------------------------------------------
const hud = $('hud');
const clock = new THREE.Clock();
let frozen = false;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  for (const a of actors) {
    if (frozen) break;
    a.anim.update(dt);
    if (a.travel && !a.ride) {
      const t = a.anim.timeOf(a.travel.clip);
      if (t == null) a.travel = null;
      else {
        const c = lib.meta(a.travel.clip)!.curves!;
        const d = new THREE.Vector3(sampleCurve(c.rootX, t), 0, sampleCurve(c.rootZ, t)).applyQuaternion(a.fox.quaternion);
        a.fox.position.copy(a.travel.from).add(d);
      }
    }
  }
  if (follow) {
    const f = frameActors(follow);
    const k = 1 - Math.exp(-dt / 0.35);
    camera.position.lerp(f.pos, k);
    controls.target.lerp(f.target, k);
  }
  controls.update();
  renderer.render(scene, camera);
  const miss = actors.filter((a) => a.ride).map((a) => `${a.label}: hands ${(a.ride!.miss.hands * 100).toFixed(1)} cm, feet ${(a.ride!.miss.feet * 100).toFixed(1)} cm`);
  hud.textContent = [`${useBaked ? 'baked library' : 'live keyed clips'} · ${KEYED_CLIPS.length} keyed clips${caption ? ` · ${caption}` : ''}`, actors.map((a) => a.label).join('   '), ...miss].join('\n');
});

const ids = (params.get('foxes') ?? '').split(',').map(Number).filter((n) => n >= 1 && n <= traits.foxes.length);
await spawn(ids.length ? ids : TOUR ? tourGroups()[0] : sampleFoxes());
foxesIn.value = actors.map((a) => a.fox.userData.traits.id).join(',');
if (TOUR) void tour();

// for tuning from the browser console (preview only)
Object.assign(window, { viewer: {
  actors: () => actors, camera, controls, play, lib, scene, spawn, mountAll, dismountAll, setCaption: (c: string) => (caption = c),
  /** stop the clock (true) and step every fox by hand: viewer.step(1/30) */
  freeze: (f: boolean) => (frozen = f),
  step: (dt: number) => { for (const a of actors) a.anim.update(dt); },
  run: runFrames,
  /** frozen, every fox posed `t` seconds into a clip ('loco' with a speed: the gait blend) */
  pose(clip: string, t: number, speed = 0) {
    frozen = true;
    for (const a of actors) {
      a.fox.position.copy(a.home);
      if (clip === 'loco') { a.anim.locomote(speed); a.anim.toLocomotion(0); } else void a.anim.play(clip, { fade: 0, hold: true }).catch(() => {});
    }
    for (let k = 0; k < t - 1e-6; ) { const d = Math.min(1 / 60, t - k); for (const a of actors) a.anim.update(d); k += d; }
  },
  /** a contact sheet of labelled cells: each cell's function poses the scene (frozen), then it is drawn */
  /** a sheet of cells: each poses, then places the camera (a position and target, or { fit: direction } to frame the foxes) */
  async cells(list: [label: string, pose: () => void | Promise<void>, cam?: [number, number, number] | { fit: [number, number, number]; pad?: number }, target?: [number, number, number]][], cols = 4) {
    const v = (window as any).viewer;
    await v.sheet(async (i: number) => {
      const [, pose, p, t] = list[i];
      await pose();
      if (p && 'fit' in p) { const f = frameActors(new THREE.Vector3(...p.fit), camera.aspect, p.pad); v.cam(f.pos.toArray(), f.target.toArray()); }
      else if (p) v.cam(p, t);
    }, list.map((_, i) => i), cols, 0, (i: number) => list[i][0]);
  },
  frameActors,
  /** frozen: draw (if `draw`), then `attack` ('light' | 'heavy'), stepped to t seconds into the attack */
  async swing(attack: 'light' | 'heavy' | null, t: number) {
    frozen = true;
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const run = runFrames;
    for (const a of actors) { a.fox.position.copy(a.home); a.anim.locomote(0); a.anim.toLocomotion(0); }
    // on guard first, whatever the cell before left behind (a swing cut off, half a draw)
    if (actors.some((a) => a.anim.upper !== a.weapon.clips.idle)) { for (const a of actors) void a.weapon.draw(); await tick(); await run(2); }
    if (attack) { for (const a of actors) void a.weapon.attack(attack); await tick(); }
    await run(t);
  },
  /** mounted on a bike (live hop on, then frozen), `t` seconds into riding with the given input */
  async rideShot(bikeId: string, input: Partial<RideInput> = {}, t = 1) {
    frozen = false;
    if (!actors.every((a) => a.ride && a.bike?.userData.bikeId === bikeId && a.ride.state === 'riding')) {
      await mountAll(bikeId);
      for (const a of actors) if (a.bike) a.bike.userData.bikeId = bikeId;
    }
    frozen = true;
    for (const a of actors) {
      a.ride!.set({ ...RIDE_IDLE, ...input });
      a.bike!.rotation.z = -(input.lean ?? 0); // the physics banks the bike by the lean (+ left)
      const n = a.bike!.getObjectByName(bikes[bikeId].rig.steer?.node ?? '');
      if (n) n.rotation.set(0, input.steer ?? 0, 0);
    }
    for (let k = 0; k < t - 1e-6; k += 1 / 30) for (const a of actors) a.anim.update(1 / 30);
  },
  /** frozen, `t` seconds into hopping on (from standing beside the bike) or off (from riding) */
  async hopShot(bikeId: string, t: number, dir: 'on' | 'off' = 'on') {
    const flush = async () => { for (let i = 0; i < 4; i++) await null; };
    const run = runFrames;
    if (dir === 'on') {
      await spawn(actors.map((a) => Number(a.label.match(/#(\d+)/)![1])));
      frozen = true;
      void mountAll(bikeId);
      for (let i = 0; i < 500 && !actors.every((a) => a.ride?.state === 'mounting'); i++) await new Promise((r) => setTimeout(r, 10));
      for (const a of actors) if (a.bike) a.bike.userData.bikeId = bikeId;
    } else {
      await (window as any).viewer.rideShot(bikeId, {}, 0.5);
      for (const a of actors) void a.ride!.dismount();
      await flush();
    }
    await run(t);
  },
  cam(p: [number, number, number], target: [number, number, number] = [0, 0.8, 0]) { camera.position.set(...p); controls.target.set(...target); controls.update(); },
  /** a contact sheet over the page: the clip at each time, `cols` across (viewer.sheet(null) removes it) */
  async sheet(clip: string | ((t: number) => void | Promise<void>) | null, times: number[] = [], cols = 4, speed = 0, label: string | ((t: number) => string) = '') {
    document.getElementById('sheet')?.remove();
    if (!clip) { frozen = false; return; }
    const W = renderer.domElement.width, H = renderer.domElement.height, rows = Math.ceil(times.length / cols);
    const cv = Object.assign(document.createElement('canvas'), { id: 'sheet', width: W, height: H });
    Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '5', background: '#000' });
    const ctx = cv.getContext('2d')!;
    const cw = Math.floor(W / cols), ch = Math.floor(H / rows), pr = renderer.getPixelRatio();
    // each cell renders at its own size and aspect, so the picture fills it
    renderer.setSize(cw / pr, ch / pr, false);
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    for (const [i, t] of times.entries()) {
      if (typeof clip === 'function') { frozen = true; await clip(t); } else (window as any).viewer.pose(clip, t, speed);
      renderer.render(scene, camera);
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      ctx.drawImage(renderer.domElement, x, y, cw, ch);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.strokeRect(x, y, cw, ch);
      const text = typeof label === 'function' ? label(t) : `${typeof clip === 'string' ? clip : label} ${t.toFixed(2)}s`, fs = Math.round(H / 44);
      ctx.font = `${fs}px monospace`;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'; ctx.fillRect(x + 2, y + 2, ctx.measureText(text).width + 14, fs * 1.6);
      ctx.fillStyle = '#fff'; ctx.fillText(text, x + 9, y + 2 + fs * 1.15);
    }
    resize(); // back to the window's size and aspect
    document.body.append(cv);
  },
} });
