// A bike on the real physics without a page: the game's own simulation (engine/physics/sim.ts, Rapier) stepped here
// instead of in its worker, behind the game's own client. For the tests and for tuning; bench.ts is the quick version
// that needs no Rapier.
import type { Ground } from '../engine/county/world';
import { redtail } from '../engine/county/redtail';
import { Physics, type Vehicle } from '../engine/physics/client';
import type { FromPhysics, Impact, Pose, ToPhysics, VehicleState } from '../engine/physics/protocol';
import { handle, snapshot, startSim, step } from '../engine/physics/sim';
import { chunkKey, TILE } from '../engine/stream/chunks';
import { vehicleSpec, type GuestBike, type RideProfile } from './bikes';
import { BikeFeel, HANDS_OFF, type FeelFrame, type RideControls } from './feel';
import { feelOf } from './feels';
import { ahead, dot, leftOf, rotate, yawOf, yawQuat } from './math';

const DT = 1 / 60;

/** the simulation behind the game's client: tick() is one step, seen by the next frame */
export async function simulation() {
  await startSim();
  const worker = { onmessage: null as ((e: { data: FromPhysics }) => void) | null, postMessage: (m: ToPhysics) => handle(m), terminate() {} };
  const physics = new Physics(worker as unknown as Worker);
  const say = (data: FromPhysics) => worker.onmessage?.({ data });
  say({ type: 'ready' });
  await physics.ready;
  return { physics, tick() { step(); say(snapshot()); physics.frame(Infinity); } };
}
export type Simulation = Awaited<ReturnType<typeof simulation>>;

/** another ground everywhere, with no bridges, until the returned call puts the county back */
export function instead(at: (x: number, z: number) => Ground): () => void {
  const world = redtail(), { ground, land } = world;
  world.ground = world.land = at;
  return () => { Object.assign(world, { ground, land }); };
}
/** one surface everywhere, flat at y = 0, until the returned call puts the county back */
export function plain(surface: string, road = true): () => void {
  const flat = { y: 0, surface, road: road ? redtail().roads[0] : null, water: null } satisfies Ground;
  return instead(() => flat);
}
/** flat ground at y = 0, `reach` chunks each way from the origin */
export function flatChunks(physics: Physics, reach: number) {
  for (let ix = -reach; ix < reach; ix++)
    for (let iz = -reach; iz < reach; iz++) physics.addChunk(chunkKey(ix, iz), ix * TILE, iz * TILE, TILE, 8, new Float32Array(81));
}

export interface Reading { t: number; pose: Pose; state: VehicleState; frame: FeelFrame; contacts: number; /** how far it leans over and noses up in the physics, radians */ roll: number; pitch: number; /** m/s, over the ground */ v: number; side: number; /** radians a second, + left */ turn: number }

export class Trial {
  readonly feel: BikeFeel;
  readonly vehicle: Vehicle;
  readonly impacts: Impact[] = [];
  now!: Reading;
  private sim: Simulation;
  private t = 0;
  private last: Pose;

  constructor(sim: Simulation, bike: GuestBike, ride: RideProfile, at: Pose = { p: [100.3, 0.05, 37.7], q: yawQuat(0) }) {
    this.sim = sim;
    const spec = vehicleSpec(bike, ride);
    this.feel = new BikeFeel(feelOf(bike.id, ride.class), spec, redtail().surfaces.surfaces);
    this.vehicle = sim.physics.addVehicle(spec, at);
    sim.physics.on('impact', (i) => { if (i.id === this.vehicle.id) this.impacts.push(i); });
    this.last = at;
  }

  step(c: Partial<RideControls> = {}): Reading {
    const { vehicle, last } = this, f = this.feel.step({ ...HANDS_OFF, ...c }, vehicle.state(), vehicle.wheels(), DT);
    vehicle.input(f.input);
    this.sim.tick();
    this.t += DT;
    const pose = vehicle.pose(), yaw = yawOf(pose.q), v = pose.p.map((x, k) => (x - last.p[k]) / DT) as [number, number, number];
    let turn = yaw - yawOf(last.q);
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    this.last = pose;
    return (this.now = {
      t: this.t, pose, state: vehicle.state(), frame: f, contacts: vehicle.wheels().filter((w) => w.contact).length,
      roll: Math.asin(-rotate(pose.q, [1, 0, 0])[1]) || 0, pitch: Math.asin(rotate(pose.q, [0, 0, 1])[1]) || 0,
      v: dot(v, ahead(yaw)), side: dot(v, leftOf(yaw)), turn: turn / DT,
    });
  }

  /** the same hands for a while; stops early when `each` says so, and returns the seconds it took */
  run(seconds: number, c: Partial<RideControls> = {}, each?: (r: Reading, t: number) => boolean | void): number {
    for (let t = DT; t <= seconds + 1e-6; t += DT) {
      const r = this.step(c);
      if (each?.(r, t)) return t;
    }
    return seconds;
  }
  remove() { this.sim.physics.remove(this.vehicle.id); }
}
