// The physics worker's messages, shared by the worker (physics/worker.ts, Rapier) and the main thread's client
// (physics/client.ts). Plain objects and transferred typed arrays only. docs/game/engine.md, "Physics and streaming",
// is the contract the bikes (#22) and the districts (#23) build on.
//
// Spaces: the world is three.js's (metres, +Y up). A vehicle's own space is bike space (docs/traits.md): +Y up, it faces
// +Z, its left is +X, the ground at y = 0 under its origin. Angles are radians; + steer and + lean are to the left, as
// #19's RideController.set takes them.

export type Vec3 = [number, number, number];
export type Pose = { p: Vec3; q: [number, number, number, number] };

/** a collider in a body's own space */
export type BodyShape =
  | { kind: 'box'; half: Vec3; at?: Vec3 }
  | { kind: 'capsule'; radius: number; halfHeight: number; at?: Vec3 };

export interface WheelSpec {
  /** hub centre in bike space (the manifest's rig.wheels.*.center) */
  center: Vec3;
  radius: number;
  width: number;
  steered: boolean;
  driven: boolean;
}

/** what a bike's ride profile and rig become (#22 fills it from data/traits/manifest.json) */
export interface VehicleSpec {
  /** kg, bike and rider */
  mass: number;
  /** the body's collider in bike space (from rig.bounds): what hits walls and other bikes */
  body: BodyShape;
  /** each with its own radius and hub; empty for a hover vehicle */
  wheels: WheelSpec[];
  /** per wheel, Rapier's raycast-vehicle values as they are: stiffness and damping are per kilogram of the vehicle (the
   *  solver multiplies by its mass), travel is the spring's rest length and its most travel, metres */
  suspension: { travel: number; stiffness: number; damping: number };
  /** ride.accel (m/s²) and top speed (m/s) */
  engine: { accel: number; topSpeed: number };
  /** braking deceleration, m/s² */
  brake: number;
  /** largest steer angle at walking pace, radians (it narrows with speed) */
  steerMax: number;
  /** ride.handling, 1..10: how fast steer and lean answer */
  handling: number;
  /** ride.offroadGrip, 0..1: scales grip on every surface that is not a road */
  offroadGrip: number;
  /** two wheels: leans into turns (the lean comes back in the state) */
  lean?: boolean;
  /** hovers instead of rolling (the Hover Bike, the Champ toggle): ride.hover with its angles in radians. As with
   *  wheels, the origin sits at ground level; the springs hold it there (plus the bob) and the body collider, placed above
   *  it by `body.at`, rides at hover.height */
  hover?: { height: number; bob: number; bobHz: number; maxRoll: number; maxPitch: number };
}

/** throttle and brake 0..1, steer -1..1 (+ left); boost (Shift, LB) multiplies the throttle by BOOST */
export interface VehicleInput { throttle: number; brake: number; steer: number; boost?: boolean }
export const BOOST = 1.6;

/** per vehicle, every step, interpolated like the pose: what #19's RideController.set takes */
export interface VehicleState {
  /** m/s along the bike's +Z, negative rolling backwards */
  speed: number;
  /** radians, + left */
  steer: number;
  /** radians, + left */
  lean: number;
  airborne: boolean;
  /** 0..1 how rough the ground under the wheels is (the surfaces' bumps) */
  rough: number;
}

export interface WheelState {
  contact: boolean;
  slip: number;
  /** a key into data/surfaces.json, '' in the air */
  surface: string;
  /** how far its spring is pressed beyond where it hangs at rest, metres along the vehicle's own up, interpolated like the
   *  pose and measured for it: 0 has the hub at `center`, more is pressed further, less hangs lower. From travel / 2 (the
   *  spring's end: pressed harder still, the tyre goes into the ground) to -travel / 2 (the full droop, in the air) */
  press: number;
}

/** a static collider for a prop or building (#23-#25) */
export type StaticShape =
  | { kind: 'box'; half: Vec3 }
  | { kind: 'cylinder'; radius: number; halfHeight: number }
  | { kind: 'mesh'; vertices: Float32Array; indices: Uint32Array };

/** a free body: the fox thrown off its bike */
export interface BodySpec {
  shape: Extract<BodyShape, { kind: 'capsule' }>;
  mass: number;
  at: Pose;
  /** m/s, world */
  velocity: Vec3;
  /** rad/s, world */
  spin?: Vec3;
  /** vehicles or bodies it passes through: the bike it came off */
  ignore?: number[];
}

/** the fox on foot: a kinematic capsule that slides along walls, climbs steps and stops at steep slopes */
export interface WalkerSpec {
  radius: number;
  /** half the straight part of the capsule; the fox stands radius * 2 + halfHeight * 2 tall */
  halfHeight: number;
  /** steepest slope it walks up, radians */
  maxSlope: number;
  /** tallest step it climbs without jumping, metres */
  stepHeight: number;
  /** where its feet are, world */
  at: Vec3;
  /** vehicles or bodies it passes through (the bike it is getting on or off) */
  ignore?: number[];
}
/** the walker's wish for the next step: world velocity on the ground, m/s, and a jump */
export interface WalkInput { vx: number; vz: number; jump?: boolean }

/** what a vehicle or body struck hard enough to report; #22 decides whether it is a crash */
export interface Impact {
  /** the vehicle or body */
  id: number;
  /** N·s over the step */
  impulse: number;
  /** world */
  point: Vec3;
  /** world, pointing away from what was hit */
  normal: Vec3;
  hit: { kind: 'ground'; surface: string } | { kind: 'static' | 'vehicle' | 'body' | 'walker'; id: number } | { kind: 'deck'; key: string };
}

/** a sphere swept from `from` to `to`, for the chase camera: resolved in the worker, answered with the next step */
export interface Probe { id: number; from: Vec3; to: Vec3; radius: number; /** bodies to ignore (the bike itself) */ ignore?: number[] }
export interface ProbeHit { id: number; hit: boolean; /** 0..1 along from → to where the sphere first touches; 1 if clear */ t: number; point?: Vec3; normal?: Vec3 }

export type ToPhysics =
  | { type: 'init'; gravity?: number }
  | { type: 'chunk'; key: string; x0: number; z0: number; size: number; cells: number; heights: Float32Array }
  | { type: 'unchunk'; key: string }
  | { type: 'deck'; key: string; vertices: Float32Array; indices: Uint32Array; surface: string }
  | { type: 'undeck'; key: string }
  | { type: 'vehicle'; id: number; spec: VehicleSpec; at: Pose }
  | { type: 'body'; id: number; spec: BodySpec }
  | { type: 'walker'; id: number; spec: WalkerSpec }
  | { type: 'walk'; id: number; input: WalkInput }
  | { type: 'static'; id: number; shape: StaticShape; at: Pose }
  | { type: 'remove'; id: number }
  | { type: 'input'; id: number; input: VehicleInput }
  | { type: 'teleport'; id: number; at: Pose; velocity?: Vec3 }
  | { type: 'probe'; probe: Probe };

/** per moving body in `poses`: x y z qx qy qz qw (a walker's position is its feet, its rotation identity) */
export const POSE_STRIDE = 7;
/** per vehicle in `state`: speed steer lean airborne(0/1) rough */
export const STATE_STRIDE = 5;
/** per wheel in `wheels`: contact(0/1) slip surface-index press */
export const WHEEL_STRIDE = 4;

export interface Snapshot {
  type: 'step';
  /** seconds of simulated time, and the step's number */
  t: number;
  frame: number;
  /** every moving body (vehicles and free bodies), their poses, and 1 where a free body has come to rest */
  ids: Int32Array;
  poses: Float32Array;
  rest: Uint8Array;
  /** the walkers among them, and 1 where a walker stands on something */
  walkers: Int32Array;
  grounded: Uint8Array;
  /** the vehicles among them, their state and their wheels; wheel surfaces index `surfaces` */
  vehicles: Int32Array;
  state: Float32Array;
  /** per vehicle, the index of its first wheel in `wheels` (in wheels, not floats), and its wheel count */
  wheelAt: Int32Array;
  wheelCount: Int32Array;
  wheels: Float32Array;
  surfaces: string[];
  impacts: Impact[];
  probes: ProbeHit[];
}

export type FromPhysics = { type: 'ready' } | Snapshot | { type: 'error'; message: string };

/** the fixed step, seconds */
export const STEP = 1 / 60;
/** impacts under this impulse (N·s) are not reported */
export const IMPACT_MIN = 40;

export const decodeState = (a: Float32Array, k: number): VehicleState => ({
  speed: a[k * STATE_STRIDE], steer: a[k * STATE_STRIDE + 1], lean: a[k * STATE_STRIDE + 2],
  airborne: a[k * STATE_STRIDE + 3] > 0.5, rough: a[k * STATE_STRIDE + 4],
});
