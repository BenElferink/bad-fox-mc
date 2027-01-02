// The main thread's handle on the physics worker: sends inputs, colliders and probes, keeps the last two snapshots and
// blends them for the frame, and raises impacts. It never imports Rapier, so the page's main chunk stays small.
import {
  decodeState, POSE_STRIDE, STEP, WHEEL_STRIDE,
  type BodySpec, type FromPhysics, type Impact, type Pose, type Probe, type ProbeHit, type Snapshot, type StaticShape,
  type ToPhysics, type VehicleInput, type VehicleSpec, type VehicleState, type Vec3, type WalkerSpec, type WalkInput, type WheelState,
} from './protocol';
import { Solids } from './floor';

export interface Vehicle {
  id: number;
  input(i: VehicleInput): void;
  pose(): Pose;
  state(): VehicleState;
  wheels(): WheelState[];
  teleport(at: Pose, velocity?: Vec3): void;
}
export interface Body { id: number; pose(): Pose; atRest(): boolean }
export interface Walker {
  id: number;
  move(i: WalkInput): void;
  /** interpolated; p is the feet */
  pose(): Pose;
  grounded(): boolean;
  teleport(feet: Vec3): void;
}

const IDLE: VehicleState = { speed: 0, steer: 0, lean: 0, airborne: false, rough: 0 };

function slerp(a: Float32Array, ai: number, b: Float32Array, bi: number, t: number): Pose['q'] {
  let bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let ka = 1 - t, kb = t;
  if (dot < 0.9995) {
    const th = Math.acos(dot), sn = Math.sin(th);
    ka = Math.sin((1 - t) * th) / sn;
    kb = Math.sin(t * th) / sn;
  }
  const x = ax * ka + bx * kb, y = ay * ka + by * kb, z = az * ka + bz * kb, w = aw * ka + bw * kb, n = Math.hypot(x, y, z, w) || 1;
  return [x / n, y / n, z / n, w / n];
}

export class Physics {
  readonly ready: Promise<void>;
  /** the ground and decks it was given, for `new Floor(world, physics)` (physics/floor.ts): what is under a point */
  readonly solids = new Solids();
  private worker: Worker;
  private nextId = 1;
  private prev: Snapshot | null = null;
  private last: Snapshot | null = null;
  /** the wall-clock time `last` arrived, ms */
  private lastAt = 0;
  private alpha = 1;
  private probes = new Map<number, (h: ProbeHit) => void>();
  private impacts = new Set<(i: Impact) => void>();

  /** `worker`: made by the page, so the bundler sees its URL: new Worker(new URL('…/physics/worker.ts', import.meta.url), { type: 'module' }) */
  constructor(worker: Worker, gravity?: number) {
    this.worker = worker;
    this.ready = new Promise((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<FromPhysics>) => {
        const m = e.data;
        if (m.type === 'ready') return resolve();
        if (m.type === 'error') { console.error(`physics: ${m.message}`); return reject(new Error(m.message)); }
        this.prev = this.last;
        this.last = m;
        this.lastAt = performance.now();
        for (const h of m.probes) { this.probes.get(h.id)?.(h); this.probes.delete(h.id); }
        for (const i of m.impacts) for (const fn of this.impacts) fn(i);
      };
    });
    this.send({ type: 'init', gravity });
  }

  addVehicle(spec: VehicleSpec, at: Pose): Vehicle {
    const id = this.nextId++;
    this.send({ type: 'vehicle', id, spec, at });
    return {
      id,
      input: (input) => this.send({ type: 'input', id, input }),
      pose: () => this.pose(id) ?? at,
      state: () => this.state(id),
      wheels: () => this.wheels(id),
      teleport: (to, velocity) => this.send({ type: 'teleport', id, at: to, velocity }),
    };
  }

  addBody(spec: BodySpec): Body {
    const id = this.nextId++;
    this.send({ type: 'body', id, spec });
    return { id, pose: () => this.pose(id) ?? spec.at, atRest: () => this.atRest(id) };
  }

  addWalker(spec: WalkerSpec): Walker {
    const id = this.nextId++, start: Pose = { p: spec.at, q: [0, 0, 0, 1] };
    this.send({ type: 'walker', id, spec });
    return {
      id,
      move: (input) => this.send({ type: 'walk', id, input }),
      pose: () => this.pose(id) ?? start,
      grounded: () => { const b = this.last, k = b ? b.walkers.indexOf(id) : -1; return !!b && k >= 0 && b.grounded[k] === 1; },
      teleport: (feet) => this.send({ type: 'teleport', id, at: { p: feet, q: [0, 0, 0, 1] } }),
    };
  }

  addStatic(shape: StaticShape, at: Pose): number {
    const id = this.nextId++;
    this.send({ type: 'static', id, shape, at }, shape.kind === 'mesh' ? [shape.vertices.buffer as ArrayBuffer, shape.indices.buffer as ArrayBuffer] : []);
    return id;
  }

  remove(id: number) {
    this.send({ type: 'remove', id });
  }

  /** a finest chunk's ground (stream/streamer.ts Chunk.heights). The worker gets a copy; `heights` is kept and read until
   *  the chunk is removed, so leave it as it is (the same goes for a deck's arrays) */
  addChunk(key: string, x0: number, z0: number, size: number, cells: number, heights: Float32Array) {
    this.solids.addChunk(key, x0, z0, size, cells, heights);
    const h = heights.slice();
    this.send({ type: 'chunk', key, x0, z0, size, cells, heights: h }, [h.buffer as ArrayBuffer]);
  }
  removeChunk(key: string) {
    this.solids.removeChunk(key);
    this.send({ type: 'unchunk', key });
  }

  /** something to ride and walk on, in world space; `surface`: a key into data/surfaces.json */
  addDeck(key: string, vertices: Float32Array, indices: Uint32Array, surface: string) {
    this.solids.addDeck(key, vertices, indices, surface);
    const v = vertices.slice(), i = indices.slice();
    this.send({ type: 'deck', key, vertices: v, indices: i, surface }, [v.buffer as ArrayBuffer, i.buffer as ArrayBuffer]);
  }
  removeDeck(key: string) {
    this.solids.removeDeck(key);
    this.send({ type: 'undeck', key });
  }

  /** the chase camera's sphere cast, answered with the next step */
  probe(p: Omit<Probe, 'id'>): Promise<ProbeHit> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.probes.set(id, resolve);
      this.send({ type: 'probe', probe: { ...p, id } });
    });
  }

  on(_e: 'impact', fn: (i: Impact) => void) {
    this.impacts.add(fn);
    return () => void this.impacts.delete(fn);
  }

  /** once a frame, before reading poses: how far past the last step this frame is, as a blend of the last two */
  frame(now = performance.now()) {
    this.alpha = Math.min(1, (now - this.lastAt) / (STEP * 1000));
  }

  dispose() {
    this.worker.terminate();
  }

  private send(m: ToPhysics, transfer: Transferable[] = []) {
    this.worker.postMessage(m, transfer);
  }

  private find(s: Snapshot | null, list: 'ids' | 'vehicles', id: number) {
    return s ? s[list].indexOf(id) : -1;
  }

  private pose(id: number): Pose | null {
    const b = this.last, bi = this.find(b, 'ids', id);
    if (!b || bi < 0) return null;
    const a = this.prev, ai = this.find(a, 'ids', id), t = this.alpha;
    const B = b.poses, o = bi * POSE_STRIDE;
    if (!a || ai < 0) return { p: [B[o], B[o + 1], B[o + 2]], q: [B[o + 3], B[o + 4], B[o + 5], B[o + 6]] };
    const A = a.poses, k = ai * POSE_STRIDE;
    return {
      p: [A[k] + (B[o] - A[k]) * t, A[k + 1] + (B[o + 1] - A[k + 1]) * t, A[k + 2] + (B[o + 2] - A[k + 2]) * t],
      q: slerp(A, k + 3, B, o + 3, t),
    };
  }

  private state(id: number): VehicleState {
    const b = this.last, bi = this.find(b, 'vehicles', id);
    if (!b || bi < 0) return IDLE;
    const now = decodeState(b.state, bi), a = this.prev, ai = this.find(a, 'vehicles', id);
    if (!a || ai < 0) return now;
    const was = decodeState(a.state, ai), t = this.alpha, mix = (x: number, y: number) => x + (y - x) * t;
    return { speed: mix(was.speed, now.speed), steer: mix(was.steer, now.steer), lean: mix(was.lean, now.lean), airborne: now.airborne, rough: mix(was.rough, now.rough) };
  }

  private wheels(id: number): WheelState[] {
    const b = this.last, bi = this.find(b, 'vehicles', id);
    if (!b || bi < 0) return [];
    const first = b.wheelAt[bi], out: WheelState[] = [], a = this.prev, ai = this.find(a, 'vehicles', id);
    for (let w = 0; w < b.wheelCount[bi]; w++) {
      const o = (first + w) * WHEEL_STRIDE, now = b.wheels[o + 3];
      // (between the last two steps by the pose's own blend: the hub is drawn from both, so they have to move together)
      const was = a && ai >= 0 ? a.wheels[(a.wheelAt[ai] + w) * WHEEL_STRIDE + 3] : now;
      out.push({ contact: b.wheels[o] > 0.5, slip: b.wheels[o + 1], surface: b.surfaces[b.wheels[o + 2]] ?? '', press: was + (now - was) * this.alpha });
    }
    return out;
  }

  private atRest(id: number) {
    const b = this.last, bi = this.find(b, 'ids', id);
    return !!b && bi >= 0 && b.rest[bi] === 1;
  }
}
