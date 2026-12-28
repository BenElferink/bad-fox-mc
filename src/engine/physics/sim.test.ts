import { beforeAll, describe, expect, it } from 'bun:test';
import { redtail } from '../county/redtail';
import { chunkKey, TILE } from '../stream/chunks';
import { decodeState, STEP, type Pose, type VehicleSpec } from './protocol';
import { handle, snapshot, startSim, step } from './sim';

const world = redtail();
const BIKE: VehicleSpec = {
  mass: 200,
  body: { kind: 'box', half: [0.25, 0.3, 0.9], at: [0, 0.75, 0] },
  wheels: [
    { center: [0, 0.3, 0.65], radius: 0.3, width: 0.12, steered: true, driven: false },
    { center: [0, 0.3, -0.65], radius: 0.3, width: 0.14, steered: false, driven: true },
  ],
  suspension: { travel: 0.15, stiffness: 30, damping: 3 },
  engine: { accel: 4, topSpeed: 30 },
  brake: 6,
  steerMax: 0.5,
  handling: 5,
  offroadGrip: 0.7,
  lean: true,
};

/** flat ground at y = 0 over the 3 × 3 chunks around (x, z) */
function flatAround(x: number, z: number) {
  const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE), cells = 64, n = cells + 1;
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++)
      handle({ type: 'chunk', key: chunkKey(ix + dx, iz + dz), x0: (ix + dx) * TILE, z0: (iz + dz) * TILE, size: TILE, cells, heights: new Float32Array(n * n) });
}

describe('physics simulation', () => {
  beforeAll(() => startSim());

  it('brakes at about the spec\'s rate on tarmac', () => {
    // a straight stretch of highway: the wheels find asphalt there
    const r = world.roads.find((r) => r.class === 'highway')!, i = Math.floor(r.pts.length / 2);
    const [x, z] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - x, bz - z), dir = [(bx - x) / L, (bz - z) / L];
    expect(world.ground(x, z).surface).toBe('asphalt');
    flatAround(x, z);
    const yaw = Math.atan2(dir[0], dir[1]), at: Pose = { p: [x, 0.05, z], q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] };
    handle({ type: 'vehicle', id: 1, spec: BIKE, at });
    for (let k = 0; k < 90; k++) step(); // settle on its springs
    const s0 = snapshot(), k0 = s0.ids.indexOf(1), p = s0.poses.subarray(k0 * 7, k0 * 7 + 7);
    handle({ type: 'teleport', id: 1, at: { p: [p[0], p[1], p[2]], q: [p[3], p[4], p[5], p[6]] }, velocity: [dir[0] * 10, 0, dir[1] * 10] });
    step();
    const v0 = decodeState(snapshot().state, 0).speed;
    handle({ type: 'input', id: 1, input: { throttle: 0, brake: 1, steer: 0 } });
    const N = 30;
    for (let k = 0; k < N; k++) step();
    const v1 = decodeState(snapshot().state, 0).speed, decel = (v0 - v1) / (N * STEP);
    expect(v0).toBeGreaterThan(9);
    expect(decel).toBeGreaterThan(BIKE.brake * 0.75);
    expect(decel).toBeLessThan(BIKE.brake * 1.25);
  });
});
