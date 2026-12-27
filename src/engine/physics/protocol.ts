// The physics worker's messages, shared by the worker (physics/worker.ts, Rapier) and the main thread's client
// (physics/client.ts). Plain objects and transferred typed arrays only. docs/game/engine.md, "Physics and streaming",
// is the contract the bikes (#22) and the districts (#23) build on.

export type Pose = { p: [number, number, number]; q: [number, number, number, number] };

/** what a bike's ride profile becomes (#22 fills it in) */
export interface VehicleSpec {
  mass: number;
  wheelbase: number;
  wheelRadius: number;
  suspension: { travel: number; stiffness: number; damping: number };
  engine: { power: number; topSpeed: number };
  brake: number;
  steerMax: number;
  /** leans into turns (two wheels) */
  lean?: boolean;
  /** hovers instead of rolling (the Champ toggle): ride height, metres */
  hover?: { height: number };
}

export interface VehicleInput { throttle: number; brake: number; steer: number; lean?: number; hop?: boolean }

/** a static collider for a prop or building (#23-#25) */
export type StaticShape =
  | { kind: 'box'; half: [number, number, number] }
  | { kind: 'cylinder'; radius: number; halfHeight: number }
  | { kind: 'mesh'; vertices: Float32Array; indices: Uint32Array };

export type ToPhysics =
  | { type: 'init'; gravity?: number }
  | { type: 'chunk'; key: string; x0: number; z0: number; size: number; cells: number; heights: Float32Array }
  | { type: 'unchunk'; key: string }
  | { type: 'deck'; key: string; vertices: Float32Array; indices: Uint32Array; surface: string }
  | { type: 'vehicle'; id: number; spec: VehicleSpec; at: Pose }
  | { type: 'static'; id: number; shape: StaticShape; at: Pose }
  | { type: 'remove'; id: number }
  | { type: 'input'; id: number; input: VehicleInput }
  | { type: 'teleport'; id: number; at: Pose };

/** per body, in `poses`: x y z qx qy qz qw; per vehicle wheel, in `wheels`: contact (0/1), slip, surface index */
export const POSE_STRIDE = 7, WHEEL_STRIDE = 3;

export type FromPhysics =
  | { type: 'ready' }
  /** one fixed step: its time, the bodies in `ids` order, their poses and their wheels (surfaces index `surfaces`) */
  | { type: 'step'; t: number; ids: Int32Array; poses: Float32Array; wheels: Float32Array; surfaces: string[] }
  | { type: 'error'; message: string };

/** the fixed step, seconds */
export const STEP = 1 / 60;
