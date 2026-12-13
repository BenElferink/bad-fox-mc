// The renderer and the scene: builds a corner in a style, runs the loop, frames the camera shots.
// three.js WebGPURenderer: WebGPU where the browser has it, otherwise its WebGL2 backend (?backend=webgl forces it).
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCast, type Cast } from './cast';
import { resetLook, type Shot } from './corners';
import { PLACES, type PlaceId } from './places';
import type { Surface } from '../../engine/look/surface';
import { CORNER_LIGHTS, STYLES, type StyleId, type Tier } from './styles';

export type ShotName = 'hero' | 'wide' | 'phone';

export interface StageInfo {
  backend: 'WebGPU' | 'WebGL2';
  district: PlaceId;
  style: StyleId;
  foxes: number[];
  bikes: string[];
  drawCalls: number;
  triangles: number;
  buildMs: number;
}

export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1400);
  readonly controls: OrbitControls;
  private pipeline: THREE.RenderPipeline | null = null;
  private world = new THREE.Group();
  private lights = new THREE.Group();
  private cast: Cast | null = null;
  private t0 = performance.now();
  /** fixed point of the rider's loop (0..1) for stills; null lets it ride */
  ride: number | null = null;
  /** the corner's own motion (a waterwheel), by seconds since it was built */
  private spin: ((t: number) => void) | null = null;
  /** stills mode: each shot puts the rider at its own point */
  stills = false;
  private rideLen = 1;
  private busy: Promise<void> = Promise.resolve();
  current: { district: PlaceId; style: StyleId } | null = null;
  info: StageInfo | null = null;
  onFrame: ((dt: number) => void) | null = null;

  readonly canvas: HTMLCanvasElement;
  readonly opts: { forceWebGL: boolean; tier: Tier };

  constructor(canvas: HTMLCanvasElement, opts: { forceWebGL: boolean; tier: Tier }) {
    this.canvas = canvas;
    this.opts = opts;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: opts.forceWebGL, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.tier === 'phone' ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(this.world, this.lights);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    // street-level shots look up at the buildings (camera below its target), so allow that; the loop keeps the
    // camera above the street instead
    this.controls.maxPolarAngle = Math.PI * 0.64;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 90;
  }

  async init() {
    await this.renderer.init();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    let last = performance.now();
    this.renderer.setAnimationLoop(() => {
      const now = performance.now(), dt = (now - last) / 1000;
      last = now;
      this.controls.update();
      if (this.camera.position.y < 0.5) this.camera.position.y = 0.5;
      if (this.cast) this.cast.update(this.ride === null ? (now - this.t0) / 1000 : this.ride * this.rideLen);
      this.spin?.((now - this.t0) / 1000);
      if (this.pipeline) this.pipeline.render();
      this.onFrame?.(dt);
    });
  }

  get backend(): 'WebGPU' | 'WebGL2' {
    const b = (this.renderer as unknown as { backend: { isWebGPUBackend?: boolean } }).backend;
    return b.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Builds `district` in `style`. Calls queue: the last one wins. */
  show(district: PlaceId, style: StyleId): Promise<void> {
    this.busy = this.busy.then(() => this.build(district, style)).catch((e) => {
      console.error(e);
      throw e;
    });
    return this.busy;
  }

  private teardown() {
    this.cast?.dispose();
    this.cast = null;
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
    this.world.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.userData.surface) geos.add(m.geometry);
      if (m.userData.surface || m.userData.orig) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => { if (!(m.userData as { shared?: boolean }).shared) m.dispose(); });
    this.world.clear();
    this.lights.clear();
    this.pipeline?.dispose();
    this.pipeline = null;
  }

  private async build(districtId: PlaceId, styleId: StyleId) {
    const t = performance.now();
    const d = PLACES[districtId], style = STYLES[styleId];
    this.teardown();
    resetLook(style.round);
    const corner = await d.build(styleId);
    CORNER_LIGHTS.current = corner.lights;
    const surfaces: Surface[] = [];
    corner.group.traverse((o) => { if (o.userData.surface) surfaces.push(o.userData.surface as Surface); });
    const [cast] = await Promise.all([buildCast(d.cast, { lod: this.opts.tier === 'phone', portrait: this.opts.tier === 'phone' }), style.prepare(surfaces, d)]);
    const made = new Map<string, THREE.Material>();
    corner.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const s = m.userData.surface as Surface | undefined;
      if (s) {
        let mat = made.get(s.key);
        if (!mat) made.set(s.key, (mat = style.material(s, d)));
        m.material = mat;
      } else if (m.userData.kind) style.skin(m);
    });
    cast.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) style.skin(o as THREE.Mesh); });
    this.world.add(corner.group, cast.group);
    this.cast = cast;
    this.spin = corner.update ?? null;
    const r = d.cast.rider;
    this.rideLen = r ? Math.hypot(r.to[0] - r.from[0], r.to[1] - r.from[1]) / r.speed : 1;
    this.scene.background = null;
    this.scene.backgroundNode = null;
    this.scene.fog = null;
    this.scene.fogNode = null;
    this.pipeline = await style.stage({ renderer: this.renderer, scene: this.scene, camera: this.camera, d, tier: this.opts.tier, lights: this.lights });
    await this.renderer.compileAsync(this.scene, this.camera);
    this.current = { district: districtId, style: styleId };
    this.renderer.info.reset();
    this.info = {
      backend: this.backend, district: districtId, style: styleId, foxes: cast.ids, bikes: cast.bikes,
      drawCalls: 0, triangles: 0, buildMs: Math.round(performance.now() - t),
    };
  }

  shot(name: ShotName) {
    const d = this.current ? PLACES[this.current.district] : PLACES.saltmarsh;
    const portrait = this.camera.aspect < 0.9;
    const s: Shot = name === 'hero' && portrait ? d.shots.phone : d.shots[name];
    if (this.stills) this.ride = s.ride ?? 0.53;
    this.camera.position.set(...s.pos);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(...s.look);
    this.controls.update();
  }

  /** draw calls and triangles of the last frame */
  stats() {
    const i = this.renderer.info.render as unknown as { drawCalls?: number; calls?: number; triangles: number };
    return { drawCalls: i.drawCalls ?? i.calls ?? 0, triangles: i.triangles };
  }
}
