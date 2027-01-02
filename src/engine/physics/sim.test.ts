import { beforeAll, describe, expect, it } from 'bun:test';
import { redtail } from '../county/redtail';
import { chunkDecks } from '../stream/build';
import { chunkKey, TILE } from '../stream/chunks';
import { decodeState, STEP, WHEEL_STRIDE, type Pose, type VehicleSpec } from './protocol';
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

/** flat ground over the 3 × 3 chunks around (x, z) */
function flatAround(x: number, z: number, y = 0) {
  const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE), cells = 64, n = cells + 1;
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++)
      handle({ type: 'chunk', key: chunkKey(ix + dx, iz + dz), x0: (ix + dx) * TILE, z0: (iz + dz) * TILE, size: TILE, cells, heights: new Float32Array(n * n).fill(y) });
}

/** a pose's roll (its left side raised, +) and pitch (its nose raised, +) against the world's up, radians */
function attitude(id: number) {
  const s = snapshot(), k = s.ids.indexOf(id), [px, py, pz, x, y, z, w] = s.poses.subarray(k * 7, k * 7 + 7);
  // the body's +X (its left) and +Z (its nose) turned by q; their y is how far each is raised
  const leftY = 2 * (x * y + w * z), fwdY = 2 * (y * z - w * x);
  return { p: [px, py, pz], roll: Math.asin(Math.max(-1, Math.min(1, leftY))), pitch: Math.asin(Math.max(-1, Math.min(1, fwdY))) };
}

/** a vehicle's wheels in the snapshot of now: on the ground or not, what on, and how far each spring is pressed */
function wheelsOf(id: number) {
  const s = snapshot(), k = s.vehicles.indexOf(id);
  return Array.from({ length: s.wheelCount[k] }, (_, w) => {
    const o = (s.wheelAt[k] + w) * WHEEL_STRIDE;
    return { contact: s.wheels[o] === 1, surface: s.surfaces[s.wheels[o + 2]], press: s.wheels[o + 3] };
  });
}

const DEG = Math.PI / 180;

/** a spot on a highway (asphalt under the wheels), flattened, facing along the road; `f` picks how far along */
function onHighway(f: number) {
  const r = world.roads.filter((r) => r.class === 'highway')[1], i = Math.floor(r.pts.length * f);
  const [x, z] = r.pts[i], [bx, bz] = r.pts[i + 1], yaw = Math.atan2(bx - x, bz - z);
  flatAround(x, z);
  return { x, z, yaw };
}

/** rolled `roll` radians about its nose (left side up for +), facing `yaw` */
const placed = (s: { x: number; z: number; yaw: number }, y: number, roll: number): Pose => {
  const cy = Math.cos(s.yaw / 2), sy = Math.sin(s.yaw / 2), cr = Math.cos(-roll / 2), sr = Math.sin(-roll / 2);
  // yaw about +Y, then roll about the body's +Z
  return { p: [s.x, y, s.z], q: [-sy * sr, sy * cr, cy * sr, cy * cr] };
};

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

  it('lays a chunk\'s heights on the right axes, and the camera probe returns the surface\'s normal', () => {
    // a tilted plane, rising 0.05 m per metre along +X and 0.2 m per metre along +Z, so a swapped axis or a transposed
    // matrix shows in both the height and the normal
    const ix = 50, iz = 50, cells = 64, n = cells + 1, cell = TILE / cells, x0 = ix * TILE, z0 = iz * TILE;
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = 0.05 * i * cell + 0.2 * j * cell;
    handle({ type: 'chunk', key: chunkKey(ix, iz), x0, z0, size: TILE, cells, heights });
    const spots = [[40, 200], [200, 40], [128, 128]];
    spots.forEach(([lx, lz], k) => handle({ type: 'probe', probe: { id: 100 + k, from: [x0 + lx, 200, z0 + lz], to: [x0 + lx, -50, z0 + lz], radius: 0.01 } }));
    step();
    const hits = snapshot().probes.filter((h) => h.id >= 100);
    const L = Math.hypot(0.05, 1, 0.2);
    expect(hits.length).toBe(3);
    hits.forEach((h, k) => {
      const [lx, lz] = spots[k];
      expect(h.hit).toBe(true);
      expect(Math.abs(h.point![1] - (0.05 * lx + 0.2 * lz))).toBeLessThan(0.05);
      expect(Math.abs(h.normal![0] - -0.05 / L)).toBeLessThan(0.01);
      expect(Math.abs(h.normal![1] - 1 / L)).toBeLessThan(0.01);
      expect(Math.abs(h.normal![2] - -0.2 / L)).toBeLessThan(0.01);
    });
  });
  it('stands a wheeled bike up again from a 10° roll', () => {
    handle({ type: 'vehicle', id: 2, spec: BIKE, at: placed(onHighway(0.3), 0.05, 10 * DEG) });
    let worst = 0;
    for (let k = 0; k < 180; k++) { step(); worst = Math.max(worst, Math.abs(attitude(2).roll)); }
    const a = attitude(2);
    handle({ type: 'remove', id: 2 });
    expect(worst).toBeLessThan(25 * DEG); // never on its side
    expect(Math.abs(a.roll)).toBeLessThan(2 * DEG);
  });

  it('keeps a short bike on both wheels under full throttle from a standstill', () => {
    const SHORT: VehicleSpec = {
      ...BIKE,
      mass: 120,
      body: { kind: 'box', half: [0.22, 0.3, 0.55], at: [0, 0.7, 0] },
      wheels: [
        { center: [0, 0.25, 0.42], radius: 0.25, width: 0.1, steered: true, driven: false },
        { center: [0, 0.25, -0.42], radius: 0.25, width: 0.12, steered: false, driven: true },
      ],
      engine: { accel: 9, topSpeed: 25 },
    };
    handle({ type: 'vehicle', id: 3, spec: SHORT, at: placed(onHighway(0.3), 0.05, 0) });
    for (let k = 0; k < 60; k++) step(); // settle on its springs
    handle({ type: 'input', id: 3, input: { throttle: 1, brake: 0, steer: 0 } });
    let worstPitch = 0, worstRoll = 0;
    for (let k = 0; k < 180; k++) {
      step();
      const a = attitude(3);
      worstPitch = Math.max(worstPitch, Math.abs(a.pitch));
      worstRoll = Math.max(worstRoll, Math.abs(a.roll));
    }
    const speed = decodeState(snapshot().state, snapshot().ids.indexOf(3)).speed;
    handle({ type: 'remove', id: 3 });
    expect(speed).toBeGreaterThan(3); // it drove off
    expect(worstPitch).toBeLessThan(15 * DEG); // no wheelie over the back wheel
    expect(worstRoll).toBeLessThan(5 * DEG);
  });

  // springs that stand at half their travel under the bike's weight, as #22 makes them
  const SPRUNG: VehicleSpec = { ...BIKE, suspension: { travel: 0.15, stiffness: 9.81 / 0.15, damping: 6 } };

  it('has both springs within a few millimetres of their rest when the bike stands on flat ground, the tyres on it', () => {
    handle({ type: 'vehicle', id: 5, spec: SPRUNG, at: placed(onHighway(0.3), 0.05, 0) });
    for (let k = 0; k < 240; k++) step();
    const w = wheelsOf(5), y = attitude(5).p[1];
    handle({ type: 'remove', id: 5 });
    expect(w.length).toBe(2);
    for (const { contact, press } of w) {
      expect(contact).toBe(true);
      // (Rapier adds gravity over its four solver steps after the springs' push, so a bike at rest still shows the damper
      // three eighths of a step's fall, and stands that much high: 6 mm here, less with a softer damper)
      expect(Math.abs(press + (0.375 * 9.81 * STEP * SPRUNG.suspension.damping) / SPRUNG.suspension.stiffness)).toBeLessThan(0.001);
      expect(Math.abs(y + press)).toBeLessThan(0.001); // the tyre's foot, on the ground
    }
  });

  it('hangs the wheels at the full droop in the air, before the first step too, and presses them on a landing, the tyres never in the ground before the springs\' end', () => {
    const droop = -SPRUNG.suspension.travel / 2;
    handle({ type: 'vehicle', id: 6, spec: SPRUNG, at: placed(onHighway(0.3), 0.6, 0) });
    for (const { press } of wheelsOf(6)) expect(press).toBeCloseTo(droop, 5);
    let air = 0, most = -Infinity, between = 0, off = 0;
    for (let k = 0; k < 60; k++) {
      step();
      const y = attitude(6).p[1];
      for (const { press } of wheelsOf(6)) {
        most = Math.max(most, press);
        // (level on flat ground at 0, the tyre's foot is as high as the origin and the press together)
        const foot = y + press;
        if (foot > 0.001) { air++; off = Math.max(off, Math.abs(press - droop)); }
        else if (press < -droop - 0.001) { between++; off = Math.max(off, Math.abs(foot)); }
      }
    }
    handle({ type: 'remove', id: 6 });
    expect(air).toBeGreaterThan(20);
    expect(between).toBeGreaterThan(4);
    expect(off).toBeLessThan(0.005); // in the air the droop, on the ground exactly on it, for the very pose it goes with
    expect(most).toBeGreaterThan(0.03);
  });

  it('gives a bike on a deck over the sea the deck\'s grip and top speed, and one under it the water\'s', () => {
    const x = -2500, z = 0, at = (y: number): Pose => ({ p: [x, y + 0.05, z], q: [0, 0, 0, 1] });
    expect(world.ground(x, z).water?.id).toBe('sea');
    flatAround(x, z, -5);
    handle({ type: 'deck', key: 'pier', vertices: new Float32Array([x - 50, 0, z - 60, x + 70, 0, z - 60, x + 70, 0, z + 90, x - 50, 0, z + 90]), indices: new Uint32Array([0, 2, 1, 0, 3, 2]), surface: 'planks' });
    let id = 20;
    /** settled at `y`, then 3 s of full throttle: what it rides on and how fast it gets */
    const ride = (y: number) => {
      handle({ type: 'vehicle', id: ++id, spec: SPRUNG, at: at(y) });
      for (let k = 0; k < 60; k++) step();
      const on = wheelsOf(id).map((w) => w.surface);
      handle({ type: 'input', id, input: { throttle: 1, brake: 0, steer: 0 } });
      for (let k = 0; k < 180; k++) step();
      const s = snapshot(), speed = decodeState(s.state, s.vehicles.indexOf(id)).speed;
      handle({ type: 'remove', id });
      return { on, speed };
    };
    /** settled at `y`, then pushed sideways at 3 m/s: how far it slides in half a second */
    const slide = (spec: VehicleSpec, y: number) => {
      handle({ type: 'vehicle', id: ++id, spec, at: at(y) });
      for (let k = 0; k < 60; k++) step();
      const [px, py, pz] = attitude(id).p;
      handle({ type: 'teleport', id, at: { p: [px, py, pz], q: [0, 0, 0, 1] }, velocity: [3, 0, 0] });
      for (let k = 0; k < 30; k++) step();
      const d = attitude(id).p[0] - px;
      handle({ type: 'remove', id });
      return d;
    };
    const HOVER: VehicleSpec = {
      ...BIKE, body: { kind: 'box', half: [0.3, 0.25, 1], at: [0, 0.4, 0] }, wheels: [], lean: false,
      hover: { height: 0.6, bob: 0, bobHz: 0, maxRoll: 0.35, maxPitch: 0.2 },
    };
    const on = ride(0), under = ride(-5);
    expect(on.on).toEqual(['planks', 'planks']);
    expect(under.on).toEqual(['water', 'water']);
    const { planks, water } = world.surfaces.surfaces, top = SPRUNG.engine.topSpeed;
    expect(on.speed).toBeGreaterThan(top * water.speed * 2); // (3 s at 4 m/s²: still gathering speed)
    expect(on.speed).toBeLessThan(top * planks.speed);
    expect(under.speed).toBeLessThan(top * water.speed + 1);
    for (const spec of [SPRUNG, HOVER]) {
      const road = slide({ ...spec, offroadGrip: 1 }, 0);
      expect(slide({ ...spec, offroadGrip: 0 }, 0)).toBeCloseTo(road, 2); // made ground: a road bike rides it as well
      expect(road).toBeLessThan(slide(spec, -5) * 0.7);
    }
    handle({ type: 'undeck', key: 'pier' });
  });

  it('rides a bridge of the county as its road, the land where it has no deck, and a dirt track as dirt', () => {
    const r = world.roads.find((r) => r.id === 'iron_bridge_n')!, span = r.pts.map((_, i) => i).filter((i) => r.bridge[i]);
    const track = world.roads.find((r) => r.class === 'dirt')!, n = Math.floor(track.pts.length / 2), [tx, tz] = track.pts[n], [ux, uz] = track.pts[n + 1];
    const m = span[Math.floor(span.length / 2)], [x, z] = r.pts[m], [bx, bz] = r.pts[m + 1], spot = { x, z, yaw: Math.atan2(bx - x, bz - z) };
    const land = world.land(x, z);
    expect(land.road).toBeNull();
    const surfaces = (id: number, y: number, s = spot) => {
      handle({ type: 'vehicle', id, spec: SPRUNG, at: placed(s, y + 0.1, 0) });
      for (let k = 0; k < 60; k++) step();
      const w = wheelsOf(id);
      handle({ type: 'remove', id });
      return w.map((v) => (v.contact ? v.surface : 'none'));
    };
    flatAround(x, z, r.y[m] - 12);
    expect(surfaces(40, r.y[m] - 12)).toEqual([land.surface, land.surface]);
    /** rides on the roads' own decks around a spot, high over flat ground */
    const onDecks = (id: number, y: number, s: typeof spot) => {
      const ix = Math.floor(s.x / TILE), iz = Math.floor(s.z / TILE), keys: string[] = [];
      flatAround(s.x, s.z, y - 12);
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++)
          for (const d of chunkDecks(world, chunkKey(ix + dx, iz + dz))) {
            keys.push(`road:${ix + dx},${iz + dz}:${d.surface}`);
            handle({ type: 'deck', key: keys.at(-1)!, ...d });
          }
      const on = surfaces(id, y, s);
      for (const key of keys) handle({ type: 'undeck', key });
      return on;
    };
    expect(onDecks(41, r.y[m], spot)).toEqual([r.surface, r.surface]);
    expect(onDecks(42, track.y[n], { x: tx, z: tz, yaw: Math.atan2(ux - tx, uz - tz) })).toEqual(['dirt', 'dirt']);
  }, 30_000); // the county's roads: ~6 s

  it('holds a hover bike at its height, inside its roll and pitch limits, at rest and under throttle', () => {
    const HOVER: VehicleSpec = {
      ...BIKE,
      body: { kind: 'box', half: [0.3, 0.25, 1], at: [0, 0.4, 0] },
      wheels: [],
      lean: false,
      hover: { height: 0.6, bob: 0, bobHz: 0, maxRoll: 0.35, maxPitch: 0.2 },
    };
    handle({ type: 'vehicle', id: 4, spec: HOVER, at: placed(onHighway(0.3), 0.6, 10 * DEG) });
    for (let k = 0; k < 180; k++) step();
    const rest = attitude(4);
    handle({ type: 'input', id: 4, input: { throttle: 1, brake: 0, steer: 0.5 } });
    let worstRoll = 0, worstPitch = 0, low = Infinity, high = -Infinity;
    for (let k = 0; k < 180; k++) {
      step();
      const a = attitude(4);
      worstRoll = Math.max(worstRoll, Math.abs(a.roll));
      worstPitch = Math.max(worstPitch, Math.abs(a.pitch));
      low = Math.min(low, a.p[1]);
      high = Math.max(high, a.p[1]);
    }
    handle({ type: 'remove', id: 4 });
    // (its springs hold its origin at the ground, the collider riding above it by body.at: the flat ground is at 0)
    expect(Math.abs(rest.p[1])).toBeLessThan(0.1);
    expect(Math.abs(rest.roll)).toBeLessThan(2 * DEG);
    expect(worstRoll).toBeLessThan(HOVER.hover!.maxRoll);
    expect(worstPitch).toBeLessThan(HOVER.hover!.maxPitch);
    expect(low).toBeGreaterThan(-0.1);
    expect(high).toBeLessThan(0.1);
  });
});
