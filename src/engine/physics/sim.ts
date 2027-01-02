// The physics simulation, run by the physics worker (physics/worker.ts) and by the tests: Rapier at a fixed 60 Hz.
// Ground per finest chunk as a heightfield, decks and props as fixed
// colliders, vehicles (wheeled raycast vehicles, or hovering on four springs), free bodies (a thrown fox), what each wheel
// stands on (a deck's surface, or the county's: physics/floor.ts), impacts and camera probes. Each step makes a Snapshot
// (physics/protocol.ts). On @dimforge/rapier3d-compat 0.21; sim.test.ts checks the heightfield's axes, the probe's
// normal and the braking rate against it.
import RAPIER from '@dimforge/rapier3d-compat';
import { redtail } from '../county/redtail';
import {
  BOOST, IMPACT_MIN, POSE_STRIDE, STATE_STRIDE, STEP, WHEEL_STRIDE,
  type BodyShape, type Impact, type Pose, type ProbeHit, type Snapshot, type ToPhysics, type Vec3,
  type VehicleInput, type VehicleSpec, type WalkerSpec, type WalkInput, type WheelSpec,
} from './protocol';
import { madeOf } from './floor';

const county = redtail(), S = county.surfaces.surfaces;
const G = 9.81;

type Owner =
  | { kind: 'ground' }
  | { kind: 'deck'; key: string; surface: string }
  | { kind: 'static' | 'vehicle' | 'body' | 'walker'; id: number };

interface Car {
  id: number;
  spec: VehicleSpec;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  ctrl: RAPIER.DynamicRayCastVehicleController | null;
  input: VehicleInput;
  steer: number;
  lean: number;
  /** per wheel, for the snapshot */
  wheel: { contact: boolean; slip: number; surface: string }[];
  airborne: boolean;
  rough: number;
}
interface Free { id: number; body: RAPIER.RigidBody; still: number }
interface Foot {
  id: number;
  spec: WalkerSpec;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  ctrl: RAPIER.KinematicCharacterController;
  input: WalkInput;
  vy: number;
  grounded: boolean;
}

let world: RAPIER.World;
let events: RAPIER.EventQueue;
const owners = new Map<number, Owner>(); // collider handle → what it is
const chunks = new Map<string, RAPIER.Collider>();
const decks = new Map<string, RAPIER.Collider>();
const statics = new Map<number, RAPIER.RigidBody>();
const cars = new Map<number, Car>();
const frees = new Map<number, Free>();
const feet = new Map<number, Foot>();
/** body pairs that pass through each other (a thrown fox and its bike), by rigid-body handle */
const pairs = new Set<string>();
const pk = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
const hooks = {
  filterContactPair: (_c1: number, _c2: number, b1: number, b2: number) => (pairs.has(pk(b1, b2)) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE),
  filterIntersectionPair: () => true,
};
const bodyOf = (id: number) => cars.get(id)?.body ?? frees.get(id)?.body ?? feet.get(id)?.body ?? statics.get(id);
function passThrough(body: RAPIER.RigidBody, ids: number[] | undefined) {
  for (const id of ids ?? []) { const o = bodyOf(id); if (o) pairs.add(pk(body.handle, o.handle)); }
}
let probes: { id: number; from: Vec3; to: Vec3; radius: number; ignore?: number[] }[] = [];
let impacts: Impact[] = [];
let t = 0, frame = 0;

const v3 = (a: Vec3) => ({ x: a[0], y: a[1], z: a[2] });
/** what a ray met, as madeOf takes it: a deck's surface, null for the ground itself */
function stuffOf(c: RAPIER.Collider | undefined) {
  const o = c && owners.get(c.handle);
  return o?.kind === 'deck' ? o.surface : o?.kind === 'ground' ? null : undefined;
}

// ---- helpers: rotate a vector by a quaternion
function rot(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  const [x, y, z] = v, ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
  return [ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x];
}

function shapeDesc(s: BodyShape) {
  const d = s.kind === 'box' ? RAPIER.ColliderDesc.cuboid(...s.half) : RAPIER.ColliderDesc.capsule(s.halfHeight, s.radius);
  if (s.at) d.setTranslation(...s.at);
  return d;
}

function watched(d: RAPIER.ColliderDesc) {
  return d.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(IMPACT_MIN / STEP);
}

// ---- the ground: a finest chunk's heights as a Rapier heightfield. Ours are row by row along +Z, each row along +X;
// Rapier's rows run along Z and its matrix is column-major, so (row j, column i) sits at j + i * (cells + 1).
function addChunk(key: string, x0: number, z0: number, size: number, cells: number, heights: Float32Array) {
  removeChunk(key);
  const n = cells + 1, h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j + i * n] = heights[j * n + i];
  const d = RAPIER.ColliderDesc.heightfield(cells, cells, h, { x: size, y: 1, z: size }).setTranslation(x0 + size / 2, 0, z0 + size / 2).setFriction(1);
  const c = world.createCollider(d);
  owners.set(c.handle, { kind: 'ground' });
  chunks.set(key, c);
}
function removeChunk(key: string) {
  const c = chunks.get(key);
  if (!c) return;
  owners.delete(c.handle);
  world.removeCollider(c, false);
  chunks.delete(key);
}

// ---- vehicles
/** half the size of a vehicle's collider: across, up, along */
const halfOf = (s: BodyShape): Vec3 => (s.kind === 'box' ? s.half : [s.radius, s.halfHeight + s.radius, s.radius]);

/** a wheeled vehicle's weight sits at its hubs' height, midway between its wheels: at the collider's middle, full power
 *  tips a short bike over its own back wheel */
function weighted(d: RAPIER.ColliderDesc, spec: VehicleSpec) {
  const n = spec.wheels.length;
  if (!n) return d.setMass(spec.mass);
  const [x, y, z] = halfOf(spec.body), at = spec.body.at ?? [0, 0, 0], m = spec.mass / 3;
  const hub = (k: number) => spec.wheels.reduce((a, w) => a + w.center[k], 0) / n - at[k];
  return d.setMassProperties(spec.mass, { x: 0, y: hub(1), z: hub(2) }, { x: m * (y * y + z * z), y: m * (x * x + z * z), z: m * (x * x + y * y) }, { x: 0, y: 0, z: 0, w: 1 });
}

function addVehicle(id: number, spec: VehicleSpec, at: Pose) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(...at.p).setRotation(v3q(at.q)).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.6),
  );
  const collider = world.createCollider(weighted(watched(shapeDesc(spec.body)).setFriction(0.4), spec), body);
  owners.set(collider.handle, { kind: 'vehicle', id });
  let ctrl: RAPIER.DynamicRayCastVehicleController | null = null;
  if (!spec.hover && spec.wheels.length) {
    ctrl = world.createVehicleController(body);
    ctrl.indexUpAxis = 1;
    ctrl.setIndexForwardAxis = 2; // bike space faces +Z
    spec.wheels.forEach((w, k) => {
      // the hub hangs at rest with the suspension half compressed
      const rest = spec.suspension.travel;
      ctrl!.addWheel({ x: w.center[0], y: w.center[1] + rest * 0.5, z: w.center[2] }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, w.radius);
      ctrl!.setWheelSuspensionStiffness(k, spec.suspension.stiffness);
      ctrl!.setWheelSuspensionCompression(k, spec.suspension.damping);
      ctrl!.setWheelSuspensionRelaxation(k, spec.suspension.damping * 1.3);
      ctrl!.setWheelMaxSuspensionTravel(k, spec.suspension.travel);
      ctrl!.setWheelFrictionSlip(k, 2);
    });
  }
  cars.set(id, {
    id, spec, body, collider, ctrl, input: { throttle: 0, brake: 0, steer: 0 }, steer: 0, lean: 0,
    wheel: spec.wheels.map(() => ({ contact: false, slip: 0, surface: '' })), airborne: true, rough: 0,
  });
}
const v3q = (q: Pose['q']) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });

/** grip for this vehicle of what its ray met at (x, z): the surface's own, and off roads and decks its offroadGrip too */
function gripAt(car: Car, x: number, z: number, met: RAPIER.Collider | undefined) {
  const g = madeOf(county, x, z, stuffOf(met)), s = S[g.surface];
  const grip = (s?.grip ?? 0.8) * (g.made ? 1 : 0.4 + 0.6 * car.spec.offroadGrip);
  return { surface: g.surface, grip, rolling: s?.rolling ?? 0.02, bumps: s?.bumps ?? 0, speed: s?.speed ?? 1, water: !!g.water };
}

function stepCar(car: Car) {
  const { spec, body, input } = car, m = spec.mass;
  const q = body.rotation(), fwd = rot(q, [0, 0, 1]), left = rot(q, [1, 0, 0]);
  const v = body.linvel(), speed = v.x * fwd[0] + v.y * fwd[1] + v.z * fwd[2], side = v.x * left[0] + v.y * left[1] + v.z * left[2];
  body.resetForces(true);
  body.resetTorques(true);

  // steer: narrower with speed, answering at the bike's handling
  const want = input.steer * spec.steerMax / (1 + Math.abs(speed) / 12), rate = 0.5 + spec.handling * 0.35;
  car.steer += Math.max(-rate * STEP, Math.min(rate * STEP, want - car.steer));

  let contact = 0, roughSum = 0;
  if (car.ctrl) {
    const c = car.ctrl, n = spec.wheels.length, driven = spec.wheels.filter((w) => w.driven).length || 1;
    const drive = input.throttle * (input.boost ? BOOST : 1), top = spec.engine.topSpeed * Math.max(1, drive);
    spec.wheels.forEach((w, k) => {
      const p = body.translation(), at = rot(q, w.center), g = gripAt(car, p.x + at[0], p.z + at[2], castWheel(car, w)?.collider);
      c.setWheelSteering(k, w.steered ? car.steer : 0);
      c.setWheelFrictionSlip(k, 2 * g.grip);
      c.setWheelSideFrictionStiffness(k, g.grip);
      // Rapier takes the engine as a force and the brake as the most impulse a wheel's rolling friction may apply in a
      // step, and only when that wheel has no engine force: so a braking wheel isn't driven, and brake · m · STEP spread
      // over the wheels slows the vehicle at `brake` m/s²
      const braking = input.brake > 0;
      const push = !braking && w.driven && speed < top * g.speed ? (m * spec.engine.accel * drive) / driven : 0;
      c.setWheelEngineForce(k, push);
      c.setWheelBrake(k, (m * spec.brake * input.brake * STEP) / n);
      car.wheel[k].surface = g.surface;
    });
    c.updateVehicle(STEP);
    spec.wheels.forEach((_w, k) => {
      const on = c.wheelIsInContact(k), g = car.wheel[k];
      g.contact = on;
      if (!on) { g.surface = ''; g.slip = 0; return; }
      const s = S[g.surface];
      contact++;
      roughSum += s?.bumps ?? 0;
      g.slip = Math.min(1, Math.abs(side) / Math.max(2, Math.abs(speed)));
    });
    // rolling resistance from the surfaces under the wheels
    if (contact) {
      const rolling = spec.wheels.reduce((a, _w, k) => a + (car.wheel[k].contact ? (S[car.wheel[k].surface]?.rolling ?? 0.02) : 0), 0) / contact;
      const f = -Math.sign(speed) * rolling * m * G;
      body.addForce({ x: fwd[0] * f, y: fwd[1] * f, z: fwd[2] * f }, true);
    }
  } else if (spec.hover) {
    contact = hover(car, fwd, left, speed, side);
  }
  car.airborne = contact === 0;
  car.rough = contact ? Math.min(1, roughSum / contact / 0.04) : 0;

  // two wheels: the solver holds the roll, the lean is worked out from speed and turn rate
  if (spec.lean) {
    const yaw = body.angvel().y, want2 = Math.max(-0.8, Math.min(0.8, Math.atan2(speed * yaw, G)));
    car.lean += (want2 - car.lean) * Math.min(1, STEP * (2 + spec.handling * 0.6));
  }
  upright(car, fwd, left, !!spec.lean || !!spec.hover);
}

/**
 * The vehicle controller's ray for a wheel, from the pose the body has now: down from the spring's top, as far as the
 * tyre reaches. It starts a radius higher, at the tyre's top, so ground that has passed the spring's top is still met.
 */
function castWheel(car: Car, w: WheelSpec) {
  const travel = car.spec.suspension.travel, p = car.body.translation(), q = car.body.rotation();
  const o = rot(q, [w.center[0], w.center[1] + travel / 2 + w.radius, w.center[2]]), down = rot(q, [0, -1, 0]);
  const ray = new RAPIER.Ray({ x: p.x + o[0], y: p.y + o[1], z: p.z + o[2] }, v3(down));
  return world.castRay(ray, travel + w.radius * 2, true, undefined, undefined, undefined, car.body);
}

/**
 * How far a wheel's spring is pressed beyond its rest (WheelState.press), for the pose the body has now. The vehicle
 * controller's own wheelSuspensionLength is a step old by the time of a snapshot (it casts before the world moves, so at
 * 5 m/s down it is 8 cm behind the pose posted with it) and 0, as if fully pressed, before its first update. So this casts
 * the ray again after the step; no ground in reach is the full droop.
 */
function pressOf(car: Car, w: WheelSpec) {
  if (!car.ctrl) return 0;
  const travel = car.spec.suspension.travel, hit = castWheel(car, w);
  const length = hit ? Math.max(0, Math.min(travel, hit.timeOfImpact - w.radius * 2)) : travel;
  return travel / 2 - length;
}

/** four springs holding the origin at the ground (plus the bob), the collider riding above it; returns how many reach */
function hover(car: Car, fwd: Vec3, left: Vec3, speed: number, side: number) {
  const { spec, body, input } = car, h = spec.hover!, m = spec.mass, p = body.translation(), q = body.rotation();
  const b = (spec.body.kind === 'box' ? spec.body.half : [spec.body.radius, 0, spec.body.halfHeight + spec.body.radius]) as Vec3;
  const target = h.bob * Math.sin(t * h.bobHz * Math.PI * 2), reach = Math.max(0.1, h.height);
  let on = 0, grip = 0;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const local: Vec3 = [sx * b[0] * 0.8, 0, sz * b[2] * 0.8], o = rot(q, local);
    // cast from the collider's underside, so the ray starts above the ground; d is how high the origin is above it
    const from = { x: p.x + o[0], y: p.y + o[1] + reach, z: p.z + o[2] };
    const hit = world.castRayAndGetNormal(new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }), reach * 3, true, undefined, undefined, car.collider, body);
    if (!hit) continue;
    const d = hit.timeOfImpact - reach, pv = body.velocityAtPoint(from);
    if (d > reach) continue;
    on++;
    grip += gripAt(car, from.x, from.z, hit.collider).grip;
    const k = (m * G) / 4 / reach * 2.2, c = 2 * Math.sqrt(k * m / 4) * 0.7;
    // damped against the ground as it rises and falls under it, so it climbs with a hill instead of sinking into it
    const n = hit.normal, rise = n.y > 0.3 ? -(n.x * pv.x + n.z * pv.z) / n.y : 0;
    const f = Math.max(0, k * (target - d) - c * (pv.y - rise) + (m * G) / 4);
    body.addForceAtPoint({ x: 0, y: f, z: 0 }, from, true);
  }
  if (on) {
    const g = grip / on, drive = input.throttle * (input.boost ? BOOST : 1), top = spec.engine.topSpeed * Math.max(1, drive);
    const push = speed < top ? m * spec.engine.accel * drive : 0, brake = -Math.sign(speed) * m * spec.brake * input.brake;
    const f = push + brake;
    body.addForce({ x: fwd[0] * f, y: 0, z: fwd[2] * f }, true);
    // sideways it bites by the ground's grip, so it skates on ice-like surfaces and holds on asphalt
    const lat = -side * m * 4 * g;
    body.addForce({ x: left[0] * lat, y: 0, z: left[2] * lat }, true);
    const w = body.angvel(), yawWant = car.steer * Math.min(1, Math.abs(speed) / 4) * 2 * Math.sign(speed || 1);
    body.addTorque({ x: 0, y: (yawWant - w.y) * m * 0.6, z: 0 }, true);
  }
  return on;
}

/** holds roll (and for hover, pitch) within limits with a damped spring: bikes don't fall over by themselves */
function upright(car: Car, fwd: Vec3, left: Vec3, hold: boolean) {
  if (!hold) return;
  const { body, spec } = car, w = body.angvel(), [x, y, z] = halfOf(spec.body);
  // against the world's up: how far its left side is raised, and its nose
  const roll = Math.asin(Math.max(-1, Math.min(1, left[1]))), pitch = Math.asin(Math.max(-1, Math.min(1, fwd[1])));
  // scaled by the body's own inertia. A bike (hovering or not) is narrow: gravity tips it over at about 70 1/s², so the spring has to be
  // well past that, and its damping under 60 1/s, one step's worth
  const Ir = (spec.mass * (x * x + y * y)) / 3, Ip = spec.hover ? (spec.mass * (y * y + z * z)) / 3 : spec.mass * 0.6;
  // a hover bike is held as level as the rest: nothing in here banks it, and #22 draws its bank up to maxRoll
  const plim = spec.hover ? spec.hover.maxPitch : Math.PI;
  const p = Math.sign(pitch) * Math.max(0, Math.abs(pitch) - plim);
  const wr = w.x * fwd[0] + w.y * fwd[1] + w.z * fwd[2], wp = w.x * left[0] + w.y * left[1] + w.z * left[2];
  const tr = (-roll * 400 - wr * 32) * Ir, tp = (p * 60 - wp * 8) * Ip;
  body.addTorque({ x: fwd[0] * tr + left[0] * tp, y: fwd[1] * tr + left[1] * tp, z: fwd[2] * tr + left[2] * tp }, true);
}

// ---- free bodies and statics
function addBody(id: number, spec: Extract<ToPhysics, { type: 'body' }>['spec']) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(...spec.at.p).setRotation(v3q(spec.at.q)).setLinvel(...spec.velocity)
      .setAngvel(v3(spec.spin ?? [0, 0, 0])).setCcdEnabled(true).setAngularDamping(0.4),
  );
  const c = world.createCollider(
    watched(shapeDesc(spec.shape)).setMass(spec.mass).setFriction(0.8).setRestitution(0.1).setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS), body,
  );
  owners.set(c.handle, { kind: 'body', id });
  frees.set(id, { id, body, still: 0 });
  passThrough(body, spec.ignore);
}

// ---- the fox on foot: a kinematic capsule moved by Rapier's character controller
const centreOf = (s: WalkerSpec) => s.radius + s.halfHeight;
function addWalker(id: number, spec: WalkerSpec) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spec.at[0], spec.at[1] + centreOf(spec), spec.at[2]));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(spec.halfHeight, spec.radius).setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS), body);
  owners.set(collider.handle, { kind: 'walker', id });
  const ctrl = world.createCharacterController(0.02);
  ctrl.setUp({ x: 0, y: 1, z: 0 });
  ctrl.setMaxSlopeClimbAngle(spec.maxSlope);
  ctrl.setMinSlopeSlideAngle(spec.maxSlope + 0.05);
  ctrl.enableAutostep(spec.stepHeight, spec.radius * 0.5, false);
  ctrl.enableSnapToGround(spec.stepHeight);
  ctrl.setApplyImpulsesToDynamicBodies(true);
  feet.set(id, { id, spec, body, collider, ctrl, input: { vx: 0, vz: 0 }, vy: 0, grounded: false });
  passThrough(body, spec.ignore);
}

function stepWalker(f: Foot) {
  if (f.grounded) f.vy = f.input.jump ? 4.2 : -0.5; // a little down keeps it on the ground over crests
  else f.vy -= G * STEP;
  f.input = { ...f.input, jump: false };
  const skip = new Set<number>();
  for (const key of pairs) {
    const [a, b] = key.split(',').map(Number), other = a === f.body.handle ? b : b === f.body.handle ? a : -1;
    if (other < 0) continue;
    const o = world.getRigidBody(other);
    if (o) for (let k = 0; k < o.numColliders(); k++) skip.add(o.collider(k).handle);
  }
  f.ctrl.computeColliderMovement(f.collider, { x: f.input.vx * STEP, y: f.vy * STEP, z: f.input.vz * STEP }, undefined, undefined, (c) => !skip.has(c.handle));
  const mv = f.ctrl.computedMovement(), p = f.body.translation();
  f.body.setNextKinematicTranslation({ x: p.x + mv.x, y: p.y + mv.y, z: p.z + mv.z });
  f.grounded = f.ctrl.computedGrounded();
  if (f.grounded && f.vy < 0) f.vy = 0;
}

function addStatic(id: number, m: Extract<ToPhysics, { type: 'static' }>) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...m.at.p).setRotation(v3q(m.at.q)));
  const s = m.shape;
  const d = s.kind === 'box' ? RAPIER.ColliderDesc.cuboid(...s.half)
    : s.kind === 'cylinder' ? RAPIER.ColliderDesc.cylinder(s.halfHeight, s.radius)
      : RAPIER.ColliderDesc.trimesh(s.vertices, s.indices);
  const c = world.createCollider(d, body);
  owners.set(c.handle, { kind: 'static', id });
  statics.set(id, body);
}

function addDeck(key: string, vertices: Float32Array, indices: Uint32Array, surface: string) {
  removeDeck(key);
  const c = world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(1));
  owners.set(c.handle, { kind: 'deck', key, surface });
  decks.set(key, c);
}
function removeDeck(key: string) {
  const c = decks.get(key);
  if (!c) return;
  owners.delete(c.handle);
  world.removeCollider(c, false);
  decks.delete(key);
}

function remove(id: number) {
  const car = cars.get(id), foot = feet.get(id), body = bodyOf(id);
  if (!body) return;
  for (const key of [...pairs]) if (key.split(',').map(Number).includes(body.handle)) pairs.delete(key);
  if (foot) world.removeCharacterController(foot.ctrl);
  for (let k = 0; k < body.numColliders(); k++) owners.delete(body.collider(k).handle);
  if (car?.ctrl) world.removeVehicleController(car.ctrl);
  world.removeRigidBody(body);
  cars.delete(id);
  frees.delete(id);
  feet.delete(id);
  statics.delete(id);
}

// ---- impacts and probes
function collectImpacts() {
  events.drainContactForceEvents((e) => {
    const c1 = world.getCollider(e.collider1()), c2 = world.getCollider(e.collider2());
    if (!c1 || !c2) return;
    const impulse = e.totalForceMagnitude() * STEP;
    if (impulse < IMPACT_MIN) return;
    let point: Vec3 = [0, 0, 0], normal: Vec3 = [0, 1, 0];
    world.contactPair(c1, c2, (manifold, flipped) => {
      const p = manifold.numSolverContacts() > 0 ? manifold.solverContactPoint(0) : null;
      if (p) point = [p.x, p.y, p.z];
      const n = manifold.normal(), s = flipped ? -1 : 1;
      normal = [n.x * s, n.y * s, n.z * s]; // from c1 towards c2
    });
    const report = (self: RAPIER.Collider, other: RAPIER.Collider, away: Vec3) => {
      const o = owners.get(self.handle);
      if (!o || (o.kind !== 'vehicle' && o.kind !== 'body')) return;
      const h = owners.get(other.handle);
      const hit: Impact['hit'] = !h || h.kind === 'ground' ? { kind: 'ground', surface: county.land(point[0], point[2]).surface }
        : h.kind === 'deck' ? { kind: 'deck', key: h.key } : { kind: h.kind, id: h.id };
      impacts.push({ id: o.id, impulse, point, normal: away, hit });
    };
    // the normal points away from what was hit: for c1 that is from c2 towards c1
    report(c1, c2, [-normal[0], -normal[1], -normal[2]]);
    report(c2, c1, normal);
  });
}

function runProbes(): ProbeHit[] {
  const out = probes.map((p): ProbeHit => {
    const dir: Vec3 = [p.to[0] - p.from[0], p.to[1] - p.from[1], p.to[2] - p.from[2]];
    const skip = new Set<number>();
    for (const id of p.ignore ?? []) {
      const b = bodyOf(id);
      if (b) for (let k = 0; k < b.numColliders(); k++) skip.add(b.collider(k).handle);
    }
    const hit = world.castShape(v3(p.from), { x: 0, y: 0, z: 0, w: 1 }, v3(dir), new RAPIER.Ball(p.radius), 0, 1, true,
      undefined, undefined, undefined, undefined, (c) => !skip.has(c.handle));
    if (!hit) return { id: p.id, hit: false, t: 1 };
    const toi = hit.time_of_impact, n = rot(hit.collider.rotation(), [hit.normal1.x, hit.normal1.y, hit.normal1.z]);
    return { id: p.id, hit: true, t: toi, point: [p.from[0] + dir[0] * toi, p.from[1] + dir[1] * toi, p.from[2] + dir[2] * toi], normal: n };
  });
  probes = [];
  return out;
}

// ---- the step and its snapshot
export function step() {
  for (const car of cars.values()) stepCar(car);
  for (const f of feet.values()) stepWalker(f);
  world.step(events, hooks);
  t += STEP;
  frame++;
  collectImpacts();
  for (const f of frees.values()) {
    const v = f.body.linvel(), w = f.body.angvel();
    f.still = Math.hypot(v.x, v.y, v.z) < 0.12 && Math.hypot(w.x, w.y, w.z) < 0.2 ? f.still + 1 : 0;
  }
}

export function snapshot(): Snapshot {
  const walking = [...feet.values()], movers = [...cars.values(), ...frees.values(), ...walking], ids = new Int32Array(movers.length);
  const poses = new Float32Array(movers.length * POSE_STRIDE), rest = new Uint8Array(movers.length);
  movers.forEach((m, k) => {
    const p = m.body.translation(), q = m.body.rotation();
    ids[k] = m.id;
    const foot = feet.get(m.id);
    if (foot) poses.set([p.x, p.y - centreOf(foot.spec), p.z, 0, 0, 0, 1], k * POSE_STRIDE); // a walker: its feet
    else poses.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], k * POSE_STRIDE);
    rest[k] = 'still' in m && (m.still > 30 || m.body.isSleeping()) ? 1 : 0;
  });
  const walkers = Int32Array.from(walking, (f) => f.id), grounded = Uint8Array.from(walking, (f) => (f.grounded ? 1 : 0));
  const list = [...cars.values()], vehicles = new Int32Array(list.length), state = new Float32Array(list.length * STATE_STRIDE);
  const wheelAt = new Int32Array(list.length), wheelCount = new Int32Array(list.length);
  const total = list.reduce((a, c) => a + c.wheel.length, 0), wheels = new Float32Array(total * WHEEL_STRIDE);
  const surfaces: string[] = [], index = new Map<string, number>();
  let w = 0;
  list.forEach((car, k) => {
    const q = car.body.rotation(), fwd = rot(q, [0, 0, 1]), v = car.body.linvel();
    vehicles[k] = car.id;
    state.set([v.x * fwd[0] + v.y * fwd[1] + v.z * fwd[2], car.steer, car.lean, car.airborne ? 1 : 0, car.rough], k * STATE_STRIDE);
    wheelAt[k] = w;
    wheelCount[k] = car.wheel.length;
    car.wheel.forEach((wh, i) => {
      let si = index.get(wh.surface);
      if (si === undefined) { si = surfaces.length; surfaces.push(wh.surface); index.set(wh.surface, si); }
      wheels.set([wh.contact ? 1 : 0, wh.slip, si, pressOf(car, car.spec.wheels[i])], w * WHEEL_STRIDE);
      w++;
    });
  });
  const s: Snapshot = { type: 'step', t, frame, ids, poses, rest, walkers, grounded, vehicles, state, wheelAt, wheelCount, wheels, surfaces, impacts, probes: runProbes() };
  impacts = [];
  return s;
}

// ---- messages
export function handle(m: ToPhysics) {
  switch (m.type) {
    case 'init': return;
    case 'chunk': return addChunk(m.key, m.x0, m.z0, m.size, m.cells, m.heights);
    case 'unchunk': return removeChunk(m.key);
    case 'deck': return addDeck(m.key, m.vertices, m.indices, m.surface);
    case 'undeck': return removeDeck(m.key);
    case 'vehicle': return addVehicle(m.id, m.spec, m.at);
    case 'body': return addBody(m.id, m.spec);
    case 'walker': return addWalker(m.id, m.spec);
    case 'walk': { const f = feet.get(m.id); if (f) f.input = { ...m.input, jump: m.input.jump || f.input.jump }; return; }
    case 'static': return addStatic(m.id, m);
    case 'remove': return remove(m.id);
    case 'input': { const car = cars.get(m.id); if (car) car.input = m.input; return; }
    case 'teleport': {
      const f = feet.get(m.id);
      if (f) { f.body.setTranslation({ x: m.at.p[0], y: m.at.p[1] + centreOf(f.spec), z: m.at.p[2] }, true); f.vy = 0; return; }
      const body = cars.get(m.id)?.body ?? frees.get(m.id)?.body;
      if (!body) return;
      body.setTranslation(v3(m.at.p), true);
      body.setRotation(v3q(m.at.q), true);
      body.setLinvel(v3(m.velocity ?? [0, 0, 0]), true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      return;
    }
    case 'probe': probes.push(m.probe); return;
  }
}


/** a fresh world (each test starts one); loads Rapier the first time */
export async function startSim(gravity = G) {
  await RAPIER.init();
  for (const m of [owners, chunks, decks, statics, cars, frees, feet]) m.clear();
  pairs.clear();
  probes = [];
  impacts = [];
  t = 0;
  frame = 0;
  world = new RAPIER.World({ x: 0, y: -gravity, z: 0 });
  world.timestep = STEP;
  events = new RAPIER.EventQueue(true);
}

/** the buffers to transfer when posting a snapshot */
export const snapshotBuffers = (s: Snapshot) =>
  [s.ids, s.poses, s.rest, s.walkers, s.grounded, s.vehicles, s.state, s.wheelAt, s.wheelCount, s.wheels].map((a) => a.buffer as ArrayBuffer);
