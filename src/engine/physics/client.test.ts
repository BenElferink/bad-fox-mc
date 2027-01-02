import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { Physics } from './client';
import { POSE_STRIDE, STATE_STRIDE, STEP, WHEEL_STRIDE, type FromPhysics, type Snapshot, type VehicleSpec } from './protocol';

const SPEC = { wheels: [] } as unknown as VehicleSpec; // (the client only passes it on)

/** a snapshot of some two-wheeled vehicles, each at a height, its two springs pressed this far */
function shot(cars: { id: number; y: number; press: [number, number] }[]): Snapshot {
  const n = cars.length, poses = new Float32Array(n * POSE_STRIDE), wheels = new Float32Array(n * 2 * WHEEL_STRIDE);
  cars.forEach((c, k) => {
    poses.set([0, c.y, 0, 0, 0, 0, 1], k * POSE_STRIDE);
    c.press.forEach((press, w) => wheels.set([1, 0, 0, press], (k * 2 + w) * WHEEL_STRIDE));
  });
  const ids = Int32Array.from(cars, (c) => c.id);
  return {
    type: 'step', t: 0, frame: 0, ids, poses, rest: new Uint8Array(n), walkers: new Int32Array(0), grounded: new Uint8Array(0),
    vehicles: ids.slice(), state: new Float32Array(n * STATE_STRIDE), wheelAt: Int32Array.from(cars, (_, k) => k * 2), wheelCount: new Int32Array(n).fill(2),
    wheels, surfaces: ['asphalt'], impacts: [], probes: [],
  };
}

describe('physics client', () => {
  const clock = spyOn(performance, 'now');
  afterEach(() => void clock.mockRestore());

  it('blends each spring between the last two steps as it blends the pose', () => {
    clock.mockReturnValue(1000);
    const worker = { onmessage: null, postMessage() {}, terminate() {} } as unknown as Worker;
    const post = (data: FromPhysics) => worker.onmessage!({ data } as MessageEvent<FromPhysics>);
    const physics = new Physics(worker), at = { p: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number] };
    const other = physics.addVehicle(SPEC, at), bike = physics.addVehicle(SPEC, at);
    expect(bike.wheels()).toEqual([]);

    // a landing: from the full droop, 2 cm off the ground, to pressed
    post(shot([{ id: bike.id, y: 0.095, press: [-0.075, -0.075] }]));
    physics.frame(1000 + STEP * 500);
    expect(bike.wheels()[0].press).toBeCloseTo(-0.075, 5); // nothing to blend from yet
    // (another vehicle has joined ahead of it: each wheel is found in both snapshots)
    post(shot([{ id: other.id, y: 5, press: [0.05, 0.05] }, { id: bike.id, y: -0.025, press: [0.025, 0.005] }]));

    physics.frame(1000 + STEP * 500);
    const [front, rear] = bike.wheels();
    expect(front.press).toBeCloseTo(-0.025, 5);
    expect(rear.press).toBeCloseTo(-0.035, 5);
    expect(bike.pose().p[1] + front.press).toBeCloseTo(0.01, 5); // its foot halfway down too, not in the ground
    expect(other.wheels()[0].press).toBeCloseTo(0.05, 5); // new: as it is

    physics.frame(1000 + STEP * 1000);
    expect(bike.wheels()[0].press).toBeCloseTo(0.025, 5);
    physics.frame(1000);
    expect(bike.wheels()[0].press).toBeCloseTo(-0.075, 5);
  });
});
