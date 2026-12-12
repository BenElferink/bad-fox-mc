// The badge show: intro assembly, chrome light sweep, sparks, idle drift and drag-to-turn.
// Plain three.js, driven once per frame by the React canvas.
import * as THREE from 'three';
import { buildBadge, studioEnvironment, type BadgeParts } from './badge';
import { Embers, Rays, Sparks } from './sparks';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const outCubic = (x: number) => 1 - (1 - x) ** 3;
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const outBack = (x: number, s = 1.7) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
const inOutCubic = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const TAU = Math.PI * 2;

// intro timeline, seconds from the first rendered frame
const T = {
  head: [0, 1.05],
  wings: [0.5, 1.45],
  ribbon: [1.0, 1.45],
  text: [1.3, 1.7],
  impact: 1.5,
  sweep: [1.55, 3.1],
  assembled: 1.75,
  idleIn: [2.4, 4.2],
  glintEvery: 9,
} as const;

export interface FrameInput {
  dt: number;
  width: number; // canvas size in CSS pixels
  height: number;
  dpr: number;
  camera: THREE.PerspectiveCamera;
}

export class BadgeShow {
  /** add this to the scene */
  readonly group = new THREE.Group();
  private onReady = () => {};
  private onAssembled = () => {};

  private parts: BadgeParts = buildBadge();
  private sparks = new Sparks();
  private embers = new Embers();
  private rays = new Rays();
  private rig = new THREE.Group(); // placed and scaled to the stage box
  private pivot = new THREE.Group(); // turned by idle motion and the viewer
  private size = new THREE.Vector3();
  private stage: HTMLElement | null = null;
  private t = -1;
  private impactDone = false;
  private assembledSent = false;
  private lastGlint = 0;
  private drag = { on: false, yaw: 0, pitch: 0, vel: 0, lastX: 0, lastY: 0, downX: 0, downY: 0, downT: 0 };
  private spin = { at: -10, dir: 1 };
  private scene: THREE.Scene | null = null;

  constructor() {
    const b = new THREE.Box3().setFromObject(this.parts.root);
    b.getSize(this.size);
    const c = b.getCenter(new THREE.Vector3());
    const centred = new THREE.Group();
    centred.position.set(-c.x, -c.y, -c.z);
    centred.add(this.parts.root);
    this.pivot.add(centred);
    this.rig.add(this.rays.mesh, this.pivot, this.sparks.points);
    this.group.add(this.embers.points, this.rig);
  }

  /** first rendered frame, and the moment the badge is fully assembled */
  setCallbacks(onReady: () => void, onAssembled: () => void) {
    this.onReady = onReady;
    this.onAssembled = onAssembled;
  }

  /** studio reflections for the scene; returns a cleanup */
  attachEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const env = studioEnvironment(renderer);
    scene.environment = env;
    this.scene = scene;
    return () => { scene.environment = null; env.dispose(); };
  }

  /** keep the badge framed in `el` (read every frame: cheap while layout is clean, and it catches moves as well as resizes) */
  trackStage(el: HTMLElement | null) {
    this.stage = el;
  }

  /** drag anywhere to turn the badge (with inertia); a tap spins it and throws sparks. Returns a cleanup. */
  listen(target: Window) {
    const s = this.drag;
    const down = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('a,button') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      s.on = true; s.vel = 0;
      s.lastX = s.downX = e.clientX; s.lastY = s.downY = e.clientY; s.downT = performance.now();
    };
    const move = (e: PointerEvent) => {
      if (!s.on) return;
      const dx = e.clientX - s.lastX, dy = e.clientY - s.lastY;
      s.lastX = e.clientX; s.lastY = e.clientY;
      const k = 3.2 / Math.max(320, Math.min(window.innerWidth, 900));
      s.yaw += dx * k;
      s.vel = dx * k * 60;
      s.pitch = THREE.MathUtils.clamp(s.pitch + dy * k * 0.5, -0.35, 0.35);
    };
    const up = (e: PointerEvent) => {
      if (!s.on) return;
      s.on = false;
      const tap = Math.hypot(e.clientX - s.downX, e.clientY - s.downY) < 6 && performance.now() - s.downT < 400;
      if (tap && this.t > T.assembled && this.spin.at < 0) {
        this.spin = { at: this.t, dir: e.clientX < window.innerWidth / 2 ? -1 : 1 };
        const p = this.parts.sparkPoints;
        this.spray(p.ribbonL, 40, [-1, 0.8, 0.4], 6, 1.1);
        this.spray(p.ribbonR, 40, [1, 0.8, 0.4], 6, 1.1);
      }
    };
    const opts = { passive: true };
    target.addEventListener('pointerdown', down, opts);
    target.addEventListener('pointermove', move, opts);
    target.addEventListener('pointerup', up, opts);
    target.addEventListener('pointercancel', up, opts);
    return () => {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
  }

  /** sparks from a point on the badge; they live in the rig so they don't turn with the badge */
  private spray(v: THREE.Vector3, n: number, dir: [number, number, number], speed: number, spread: number) {
    this.parts.root.updateWorldMatrix(true, false);
    const o = this.rig.worldToLocal(this.parts.root.localToWorld(v.clone()));
    this.sparks.burst(o, n, new THREE.Vector3(...dir), speed, spread);
  }

  frame({ dt: rawDt, width, height, dpr, camera }: FrameInput) {
    const dt = Math.min(rawDt, 1 / 20);
    if (this.t < 0) { this.t = 0; this.onReady(); } else this.t += dt;
    const t = this.t;
    const { head, wings, ribbon, text, sparkPoints: sp } = this.parts;

    // frame the badge inside the stage box
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const ppu = height / (2 * tanHalf * camera.position.z); // CSS px per world unit at z=0
    const b = this.stage?.getBoundingClientRect() ?? { x: 0, y: 0, width, height };
    const fit = Math.min((b.width * 0.94) / (this.size.x * ppu), (b.height * 0.9) / (this.size.y * ppu));
    this.rig.position.set((b.x + b.width / 2 - width / 2) / ppu, -(b.y + b.height / 2 - height / 2) / ppu, 0);
    this.rig.scale.setScalar(fit);
    const devicePx = (height * dpr) / (2 * tanHalf);
    this.sparks.setPixelScale(devicePx * fit);
    this.embers.setPixelScale(devicePx);

    // head: flies in from deep space with a full turn
    const h = seg(t, T.head[0], T.head[1]);
    head.visible = t >= T.head[0];
    head.position.z = -9 * (1 - outCubic(h));
    head.rotation.y = -TAU * (1 - outCubic(h));
    head.scale.setScalar(0.55 + 0.45 * outBack(h, 1.2));

    // wings: hinge open from folded-back, feathers fan up one by one, then breathe
    const idle = seg(t, T.idleIn[0], T.idleIn[1]);
    for (const w of wings) {
      w.hinge.visible = t >= T.wings[0];
      w.hinge.rotation.y = 1.5 * (1 - outCubic(seg(t, T.wings[0], T.wings[1])));
      w.feathers.forEach((f, i) => {
        const fo = outBack(seg(t, T.wings[0] + 0.15 + i * 0.07, T.wings[1] + i * 0.07), 2.2);
        f.mesh.rotation.z = f.rz - 1.1 * (1 - fo) + Math.sin(t * 1.5 - i * 0.35) * 0.025 * idle;
        f.mesh.scale.x = 0.15 + 0.85 * clamp01(fo);
      });
    }

    // ribbon: unrolls from the centre and slams into place; the lettering punches out of the enamel
    const rb = seg(t, T.ribbon[0], T.ribbon[1]);
    const sinceImpact = t - T.impact;
    const slam = sinceImpact > 0 ? Math.exp(-sinceImpact * 9) * Math.cos(sinceImpact * 30) : 0;
    ribbon.visible = t >= T.ribbon[0];
    ribbon.scale.set(0.02 + 0.98 * outExpo(rb), 1 + 0.18 * slam, 1);
    ribbon.position.y = -1.75 - 0.4 * (1 - outCubic(rb));
    text.visible = t >= T.text[0];
    text.position.z = -0.08 + 0.24 * outBack(seg(t, T.text[0], T.text[1]), 2.5);

    if (!this.impactDone && t >= T.impact) {
      this.impactDone = true;
      this.spray(sp.ribbonL, 90, [-1, 0.5, 0.5], 8, 1.2);
      this.spray(sp.ribbonR, 90, [1, 0.5, 0.5], 8, 1.2);
      this.spray(sp.chin, 60, [0, 1, 0.8], 6, 2.2);
    }
    if (!this.assembledSent && t >= T.assembled) { this.assembledSent = true; this.onAssembled(); }

    // chrome light sweep: spin the studio once so every softbox slides across the metal, then a glint now and then
    let envYaw = -TAU * (1 - inOutCubic(seg(t, T.sweep[0], T.sweep[1])));
    const sinceSweep = t - T.sweep[1];
    if (sinceSweep > 0) {
      const n = Math.floor(sinceSweep / T.glintEvery);
      const since = sinceSweep - n * T.glintEvery;
      if (n > 0 && since < 1.8) envYaw += TAU * inOutCubic(since / 1.8);
      if (n > this.lastGlint) {
        this.lastGlint = n;
        this.spray(Math.random() < 0.5 ? sp.ribbonL : sp.ribbonR, 18, [0, 0.6, 0.5], 4, 1.6);
      }
    }
    this.scene?.environmentRotation.set(0, envYaw, 0);

    // viewer turn with inertia, settling back to the nearest front-facing turn
    const s = this.drag;
    if (!s.on) {
      s.yaw += s.vel * dt;
      s.vel *= Math.exp(-3.2 * dt);
      if (Math.abs(s.vel) < 0.4) s.yaw += (Math.round(s.yaw / TAU) * TAU - s.yaw) * (1 - Math.exp(-2.2 * dt));
      s.pitch *= Math.exp(-2.5 * dt);
    }
    let spin = 0;
    if (this.spin.at >= 0) {
      const k = seg(t, this.spin.at, this.spin.at + 1.1);
      spin = TAU * this.spin.dir * outCubic(k);
      if (k >= 1) { s.yaw += spin; spin = 0; this.spin.at = -10; }
    }
    const ti = t - T.idleIn[0];
    const p = this.pivot;
    p.rotation.y = 0.12 + s.yaw + spin + idle * 0.2 * Math.sin(ti * 0.42);
    p.rotation.x = -0.04 + s.pitch + idle * 0.05 * Math.sin(ti * 0.55);
    p.scale.setScalar(1 + (sinceImpact > 0 ? 0.03 * Math.exp(-sinceImpact * 6) : 0));
    p.position.y = idle * 0.05 * Math.sin(ti * 1.1);
    p.position.x = sinceImpact > 0 && sinceImpact < 0.3 ? (Math.random() - 0.5) * 0.04 * (1 - sinceImpact / 0.3) : 0;

    this.sparks.update(dt);
    this.embers.update(dt, seg(t, 1.2, 3.5));
    this.rays.update(t, inOutCubic(seg(t, 1.6, 3.6)));
  }
}
