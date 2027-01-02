import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import surfacesJson from '../../data/surfaces.json';
import manifestJson from '../../data/traits/manifest.json';
import type { SurfaceSpec } from '../engine/county/types';
import type { Pose, Vec3, VehicleSpec, WheelState } from '../engine/physics/protocol';
import type { Fox } from '../fox/compose';
import { guestBikes, vehicleSpec, type BikeEntry, type GuestBike } from './bikes';
import { BikeFeel, HANDS_OFF, type RiderPose } from './feel';
import { feelOf } from './feels';
import { FoxActor } from './fox';
import { Lie } from './lie';
import { add, clamp, rad, rotate, yawQuat } from './math';
import { StillFox } from './still';
import { SOLE, Tuck } from './tuck';
import { FLAT, sink, UNDER } from './under';
import { BikeModel } from './view';

const bikes = guestBikes(manifestJson as unknown as { bikes: Record<string, BikeEntry> });
const DT = 1 / 60;

/** the female rig at rest (F_Skin_Aqua, 1.75 m): bone, its parent, and where it is; the right side mirrors the left */
const RIG: [string, string | null, number, number, number][] = [
  ['Pelvis', null, 0, 0.526, 0], ['Spine', 'Pelvis', 0, 0.592, 0],
  ['L Thigh', 'Spine', 0.078, 0.526, 0], ['L Calf', 'L Thigh', 0.093, 0.318, 0.061], ['L Foot', 'L Calf', 0.103, 0.167, -0.06],
  ['Spine1', 'Spine', 0, 0.698, 0.003], ['Spine2', 'Spine1', 0, 0.884, -0.007], ['Neck', 'Spine2', 0, 1.068, -0.022],
  ['Head', 'Neck', 0, 1.188, -0.002], ['HeadNub', 'Head', 0, 1.615, 0.042],
  ['L Clavicle', 'Neck', 0.065, 1.015, -0.034], ['L UpperArm', 'L Clavicle', 0.166, 0.982, -0.031],
  ['L Forearm', 'L UpperArm', 0.371, 0.76, -0.048], ['L Hand', 'L Forearm', 0.532, 0.624, 0.029],
  ['L Finger0', 'L Hand', 0.534, 0.632, 0.057], ['L Finger01', 'L Finger0', 0.547, 0.616, 0.084],
  ['L Finger02', 'L Finger01', 0.554, 0.604, 0.112], ['L Finger0Nub', 'L Finger02', 0.551, 0.602, 0.149],
  ['L Finger2', 'L Hand', 0.602, 0.581, 0.057], ['L Finger21', 'L Finger2', 0.623, 0.568, 0.065],
  ['L Finger22', 'L Finger21', 0.643, 0.553, 0.074], ['L Finger2Nub', 'L Finger22', 0.668, 0.533, 0.086],
  ['Tail', 'Spine', 0, 0.584, -0.088], ['Tail2', 'Tail', 0, 0.511, -0.306], ['Tail4', 'Tail2', 0, 0.748, -0.493],
  ['Tail6', 'Tail4', 0, 1.098, -0.591], ['TailNub', 'Tail6', 0, 1.244, -0.968],
];
function rigged(): Fox {
  const fox = new THREE.Group(), bones: Record<string, THREE.Bone> = {}, at: Record<string, THREE.Vector3> = {};
  const add = (name: string, parent: string | null, p: THREE.Vector3) => {
    const b = bones[name] = new THREE.Bone();
    at[name] = p;
    b.position.copy(p);
    if (parent) b.position.sub(at[parent]);
    (parent ? bones[parent] : fox).add(b);
  };
  const right = (n: string) => n.replace(/^L /, 'R ');
  for (const [name, parent, x, y, z] of RIG) {
    add(name, parent, new THREE.Vector3(x, y, z));
    if (name.startsWith('L ')) add(right(name), right(parent!), new THREE.Vector3(-x, y, z));
  }
  const rest = Object.fromEntries(Object.entries(bones).map(([k, b]) => [k, b.quaternion.clone()]));
  fox.userData = { bones, rest };
  return fox as unknown as Fox;
}

async function seated(bike: GuestBike) {
  const model = new BikeModel(bike), scene = new THREE.Scene(), fox = rigged(), glb = new THREE.Group();
  for (const w of [bike.rig.wheels.front, bike.rig.wheels.rear]) {
    if (!w) continue;
    const hub = new THREE.Object3D();
    hub.name = w.node;
    hub.position.set(...w.center);
    glb.add(hub);
  }
  model.add('base', glb);
  scene.add(model.chassis);
  const actor = new StillFox(fox, model.chassis, bike.rig, scene), on = actor.mount();
  for (let t = 0; t < 1; t += DT) actor.update(DT);
  await on;
  /** where a bone is in the bike's own space */
  const at = (b: string) => model.chassis.worldToLocal(fox.userData.bones[b].getWorldPosition(new THREE.Vector3()));
  /** turns the bars, leaning over on a hillside, and gives the grips in the bike's own space */
  const steer = (bars: number) => {
    model.show({ p: [40, 7, -12], q: yawQuat(2) }, { pitch: 0.05, lean: 0.4, yaw: 0, lift: 0, heave: 0 }, bars, 0, 0);
    actor.update(DT);
    const { grip } = bike.rig.anchors, [x, y, z] = bike.rig.steer?.pivot ?? [0, 0, 0], pivot = new THREE.Vector3(x, y, z);
    return [1, -1].map((s) => new THREE.Vector3(grip[0] * s, grip[1], grip[2]).sub(pivot)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), bike.rig.steer ? bars : 0).add(pivot).add(new THREE.Vector3(0, bike.rig.groundOffset, 0)));
  };
  return { model, actor, fox, scene, at, steer };
}

describe('the stand-in rider', () => {
  it.each(bikes.map((b) => [b.id, b] as const))('has both fists round the grips of the %s, however the bars are turned', async (_, bike) => {
    const s = await seated(bike), lock = vehicleSpec(bike, bike.ride).steerMax;
    for (const bars of [0, lock / 3, lock, -lock, 0]) {
      const grips = s.steer(bars);
      for (const [n, side] of ['L', 'R'].entries())
        for (const joint of ['Finger2', 'Finger22']) expect(s.at(`${side} ${joint}`).distanceTo(grips[n])).toBeLessThan(0.06);
    }
  });
  it.each(bikes.map((b) => [b.id, b] as const))('trails its tail behind the %s, below its shoulders', async (_, bike) => {
    const s = await seated(bike);
    s.steer(0);
    for (const b of ['Tail4', 'Tail6', 'TailNub']) expect(s.at(b).y).toBeLessThan(s.at('L UpperArm').y);
    expect(s.at('TailNub').z).toBeLessThan(bike.rig.anchors.seat[2] - 0.9);
    // and looks where it is going
    expect(s.at('HeadNub').sub(s.at('Head')).normalize().y).toBeGreaterThan(0.95);
  });
  it('goes limp when it is thrown, and gets up from the way it lies', async () => {
    const s = await seated(bikes[0]), hand = () => s.fox.userData.bones['L Forearm'].quaternion, held = hand().clone();
    const head = () => s.fox.userData.bones.Head.getWorldPosition(new THREE.Vector3()).y;
    s.actor.bail();
    for (let t = 0; t < 0.5; t += DT) { s.actor.place([0, 0.3, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]); s.actor.update(DT); }
    expect(hand().angleTo(held)).toBeGreaterThan(0.1);
    expect(head()).toBeLessThan(0.7);
    void s.actor.getUp();
    s.actor.place([0, 0, 0], yawQuat(0));
    expect(head()).toBeLessThan(0.7); // not on its feet in one frame
    const rise = (seconds: number) => { for (let t = 0; t < seconds; t += DT) { s.actor.update(DT); s.actor.place([0, 0, 0], yawQuat(0)); } };
    rise(0.45);
    expect(s.fox.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.4);
    expect(s.fox.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1.2);
    rise(0.75);
    expect(head()).toBeCloseTo(1.188, 2);
    void s.actor.getUp();
    s.actor.place([50, 0, 0], yawQuat(0)); // back on the road meanwhile
    expect(s.fox.position.x).toBe(50);
  });
});

const surfaces = surfacesJson.surfaces as unknown as Record<string, SurfaceSpec>;
const RIDING: RiderPose = { speed: 20, topSpeed: 40, lean: 0, steer: 0, throttle: 0, brake: 0, rough: 0, airborne: false };

/** the furthest a bike is ever seen to lean, radians: held at the most the physics reports, or a hover bike's hardest turn */
function fullLean(bike: GuestBike) {
  const feel = new BikeFeel(feelOf(bike.id, bike.ride.class), vehicleSpec(bike, bike.ride), surfaces);
  let lean = 0;
  for (let t = 0; t < 5; t += DT) lean = feel.step(HANDS_OFF, { speed: 20, steer: 0.3, lean: 0.8, airborne: false, rough: 0 }, [], DT).body.lean;
  return lean;
}
/** the wheels of a bike in the physics: each spring as far pressed as the ground under it does, metres */
function standing(pose: Pose, { wheels, suspension: { travel } }: VehicleSpec, floor: (p: Vec3) => number): WheelState[] {
  return wheels.map(({ center: [, y, z], radius }) => {
    const p = add(pose.p, rotate(pose.q, [0, y - radius, z])), by = (floor(p) - p[1]) / rotate(pose.q, [0, 1, 0])[1];
    return { contact: by > -travel / 2, slip: 0, surface: 'asphalt', press: clamp(by, -travel / 2, travel / 2) };
  });
}
/** how far over the road the lowest of a bike's frame is, standing on the edge of its tyres, metres */
function frameGap(bike: GuestBike, lean: number) {
  const { front, rear, body } = UNDER[bike.id], f = sink(front, lean), r = sink(rear, lean), zf = bike.rig.wheels.front?.center[2] ?? 1, zr = bike.rig.wheels.rear?.center[2] ?? -1;
  return Math.min(...body.map(([x, y, z]) => y * Math.cos(lean) - x * Math.sin(lean) + r + ((f - r) * (z - zr)) / (zf - zr)));
}

describe('nothing goes through the road', () => {
  it.each(bikes.map((b) => [b.id, b] as const))('the frame of the %s clears it at its full lean, which is cut no shorter than that takes', (_, bike) => {
    const lean = fullLean(bike), { leanLook } = feelOf(bike.id, bike.ride.class);
    expect(lean).toBeGreaterThan(0.03);
    expect(frameGap(bike, lean)).toBeGreaterThan(-0.0005);
    if (leanLook < 1) expect(frameGap(bike, lean + rad(0.5))).toBeLessThan(0);
  });

  it.each(bikes.map((b) => [b.id, b] as const))('no part of the %s or its rider does, on either side, with the springs up or down, the front up or the back', async (_, bike) => {
    const s = await seated(bike), { front, rear, body } = UNDER[bike.id], { wheels, groundOffset } = bike.rig, v = new THREE.Vector3();
    const height = (o: THREE.Object3D, x: number, y: number, z: number) => o.localToWorld(v.set(x, y, z)).y;
    const { wheelie, stoppie } = feelOf(bike.id, bike.ride.class), full = fullLean(bike);
    // the springs, either way, and the front or back wheel as high as it goes
    const moves = [[0, 0, 0], [-0.05, -0.1, 0], [0.03, 0.1, 0], [-0.05, -0.23, 0], [0, 0, wheelie], [0, 0, wheelie / 2], [0, 0, -stoppie], [0, 0, -Math.min(stoppie, 0.04)]];
    for (const side of [1, 0, -1]) for (const [heave, pitch, lift] of moves) {
      const road = s.model.show({ p: [0, 0, 0], q: yawQuat(0) }, { pitch, lean: full * side, yaw: 0, lift, heave }, 0, 0, 0);
      s.actor.ride(RIDING, road);
      s.actor.update(DT);
      s.scene.updateMatrixWorld(true);
      for (const [w, tyre] of [[wheels.front, front], [wheels.rear, rear]] as const) {
        if (!w) continue;
        // on the road: neither in it nor, unless it is the wheel that is up, off it
        const hub = s.scene.getObjectByName(w.node)!, [cx, cy] = w.center;
        // round the tyre: with the nose up or down another part of it is at the bottom
        let low = Infinity;
        for (const [x, y] of tyre) for (let a = -1.2; a <= 1.2; a += 0.05) {
          const r = cy + groundOffset - y;
          low = Math.min(low, height(hub, x - cx, -r * Math.cos(a), r * Math.sin(a)), height(hub, -x - cx, -r * Math.cos(a), r * Math.sin(a)));
        }
        expect(low).toBeGreaterThan(-0.002);
        if (w === wheels.front ? lift <= 0 : lift >= 0) expect(low).toBeLessThan(0.012);
      }
      for (const [x, y, z] of body) for (const o of [x, -x]) expect(height(s.model.chassis, o, y, z)).toBeGreaterThan(-0.0005);
      // the rider: every joint, and the soles of its feet
      for (const b of Object.values(s.fox.userData.bones)) expect(b.getWorldPosition(v).y).toBeGreaterThan(0);
      for (const [n, foot] of [[1, 'L Foot'], [-1, 'R Foot']] as const)
        for (const [x, y, z] of SOLE) expect(height(s.fox.userData.bones[foot], x * n, y, z)).toBeGreaterThan(0.005);
    }
  });

  const wheeled = bikes.filter((b) => !b.ride.hover).map((b) => [b.id, b] as const);
  it.each(wheeled)('nor of the %s leaning up a side slope, or with its springs at either end', async (_, bike) => {
    const s = await seated(bike), { body } = UNDER[bike.id], spec = vehicleSpec(bike, bike.ride), { travel } = spec.suspension, full = fullLean(bike), v = new THREE.Vector3();
    const hubs = spec.wheels.map((w) => w.center[2]);
    // (the slope across, how far each spring is pressed, of half its travel, and the lean)
    for (const [across, f, r, side] of [[10, 0, 0, 1], [10, 0, 0, 0], [10, 0, 0, -1], [-10, 0, 0, -1], [0, 0.6, -0.6, 1], [0, -0.6, 0.6, 0], [5, 0.6, -0.6, 1], [0, 1, 1, 1], [0, 1, 1, 0]]) {
      const slope = Math.tan(rad(across)), floor = (p: Vec3) => p[0] * slope, lie = new Lie();
      // as the physics has it: level across the slope, its nose down or up on its springs
      const pitch = (((r - f) * travel) / 2) / (hubs[0] - hubs[1]), pose: Pose = { p: [0, (-(f + r) * travel) / 4 - pitch * ((hubs[0] + hubs[1]) / 2), 0], q: [-Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)] };
      const wheels = standing(pose, spec, floor);
      let on = lie.step(pose, spec, wheels, floor, DT);
      for (let n = 0; n < 30; n++) on = lie.step(pose, spec, wheels, floor, DT);
      const road = s.model.show(on.pose, { pitch: on.pitch, lean: full * side + on.camber, yaw: 0, lift: 0, heave: on.heave }, 0, 0, 0);
      s.actor.ride(RIDING, road);
      s.actor.update(DT);
      s.scene.updateMatrixWorld(true);
      /** over the slope */
      const over = (o: THREE.Object3D, x: number, y: number, z: number) => { o.localToWorld(v.set(x, y, z)); return (v.y - floor([v.x, v.y, v.z])) * Math.cos(rad(across)); };
      for (const z of hubs) { const h = rotate(on.pose.q, [0, 0, z]); expect(on.pose.p[1] + h[1]).toBeCloseTo(0, 3); }
      for (const [x, y, z] of body) for (const o of [x, -x]) expect(over(s.model.chassis, o, y, z)).toBeGreaterThan(-0.002);
      for (const [n, foot] of [[1, 'L Foot'], [-1, 'R Foot']] as const)
        for (const [x, y, z] of SOLE) expect(over(s.fox.userData.bones[foot], x * n, y, z)).toBeGreaterThan(0.003);
    }
  });
  const ninja = bikes.find((b) => b.id === 'ninja')!, spec = vehicleSpec(ninja, ninja.ride), half = spec.suspension.travel / 2;
  it.each(wheeled)('the body of the %s is drawn where the physics has it, in the air and as it lands, and its tyres on the road or hanging under it', async (_, bike) => {
    const s = await seated(bike), its = vehicleSpec(bike, bike.ride), drop = its.suspension.travel / 2, lie = new Lie(), nose = 0.02, v = new THREE.Vector3();
    let last = Infinity;
    for (let y = 0.5; y > -drop; y -= drop / 10) {
      const pose: Pose = { p: [0, y, 0], q: [-Math.sin(nose / 2), 0, 0, Math.cos(nose / 2)] }, wheels = standing(pose, its, () => 0), on = lie.step(pose, its, wheels, () => 0, DT);
      s.model.show(on.pose, { pitch: on.pitch, lean: on.camber, yaw: 0, lift: 0, heave: on.heave }, 0, 0, 0);
      s.scene.updateMatrixWorld(true);
      // (up to a centimetre: where the model's own tyres are not its rig's)
      const body = s.model.chassis.localToWorld(v.set(0, 0.3, 0)).y;
      if (y > -drop * 0.5) expect(Math.abs(body - y - 0.3)).toBeLessThan(0.012);
      expect(body).toBeLessThan(last + 1e-6);
      last = body;
      for (const [k, w] of [bike.rig.wheels.front!, bike.rig.wheels.rear!].entries()) {
        const low = s.scene.getObjectByName(w.node)!.getWorldPosition(v).y - w.radius;
        expect(low).toBeGreaterThan(-0.003);
        if (wheels[k].contact) expect(low).toBeLessThan(0.006);
      }
    }
  });
  it('past the end of its springs, and before the physics has answered for it, the ground itself says where the tyres are', () => {
    const pose: Pose = { p: [0, 0, 0], q: yawQuat(0) }, hub = { slip: 0, surface: 'asphalt', contact: true, press: half };
    for (const wheels of [[hub, hub], null]) {
      const on = new Lie().step(pose, spec, wheels, () => half + 0.04, DT);
      expect(on.pose.p[1]).toBeCloseTo(half + 0.04, 6);
      expect(on.heave).toBeCloseTo(-half - 0.04, 6);
    }
    expect(new Lie().step(pose, spec, null, () => -9, DT).pose.p[1]).toBeCloseTo(-half, 6);
  });
  it.each(wheeled)('the %s comes down on a side slope already lying along it, one wheel or both off the ground', async (_, bike) => {
    const s = await seated(bike), { body } = UNDER[bike.id], its = vehicleSpec(bike, bike.ride), full = fullLean(bike), v = new THREE.Vector3(), slope = Math.tan(rad(10)), floor = (p: Vec3) => p[0] * slope;
    const lie = new Lie(), pose: Pose = { p: [0, 0, 0], q: yawQuat(0) }, wheels = standing(pose, its, floor);
    // on it, with the front up, all of it up, and the front still up as the back is down again
    for (const air of [[0, 0], [1, 0], [1, 1], [1, 0]]) for (let n = 0; n < 30; n++) {
      const on = lie.step(pose, its, wheels.map((w, k) => (air[k] ? { ...w, contact: false } : w)), floor, DT);
      if (n < 29) continue;
      s.model.show(on.pose, { pitch: on.pitch, lean: full + on.camber, yaw: 0, lift: 0, heave: on.heave }, 0, 0, 0);
      s.scene.updateMatrixWorld(true);
      for (const [x, y, z] of body) for (const o of [x, -x]) { s.model.chassis.localToWorld(v.set(o, y, z)); expect(v.y - floor([v.x, v.y, v.z])).toBeGreaterThan(-0.002); }
    }
  });
  it.each(wheeled)('a brow between its tyres does not go through the %s', async (_, bike) => {
    const s = await seated(bike), { body } = UNDER[bike.id], its = vehicleSpec(bike, bike.ride), v = new THREE.Vector3(), floor = (p: Vec3) => -Math.abs(p[2]) * Math.tan(rad(1.5));
    const pose: Pose = { p: [0, 0, 0], q: yawQuat(0) }, on = new Lie().step(pose, its, standing(pose, its, floor), floor, DT);
    expect(on.bump).toBeGreaterThan(0.01);
    s.model.show(on.pose, { pitch: on.pitch, lean: 0, yaw: 0, lift: 0, heave: on.heave }, 0, 0, 0, on.bump);
    s.scene.updateMatrixWorld(true);
    for (const [x, y, z] of body) { s.model.chassis.localToWorld(v.set(x, y, z)); expect(v.y - floor([v.x, v.y, v.z])).toBeGreaterThan(-0.002); }
  });
  it('a ledge beside it is no side slope: near the edge of a bridge the bike stays level on its deck', () => {
    const pose: Pose = { p: [0, 4, 0], q: yawQuat(0) }, run = (floor: (p: Vec3) => number) => { const lie = new Lie(); let c = 0; for (let n = 0; n < 60; n++) c = lie.step(pose, spec, null, floor, DT).camber; return c; };
    expect(run((p) => (p[0] > 0.25 ? -5 : 4))).toBe(0);
    expect(run((p) => (Math.abs(p[0]) > 0.25 ? -5 : 4))).toBe(0);
    // on a deck that slopes, the side that is there says how much
    expect(run((p) => (p[0] > 0.25 ? -5 : 4 + p[0] * 0.1))).toBeCloseTo(Math.atan(0.1), 4);
  });
  it.each(wheeled)('a dropped %s lies on the road, not in it', async (_, bike) => {
    const s = await seated(bike), { front, rear, body } = UNDER[bike.id], v = new THREE.Vector3();
    for (const fallen of [0.3, 0.8, 1.32, -0.3, -0.8, -1.32]) {
      s.model.show({ p: [0, 0, 0], q: yawQuat(0) }, { pitch: 0, lean: 0, yaw: 0, lift: 0, heave: 0 }, 0, 0, fallen);
      s.scene.updateMatrixWorld(true);
      for (const [x, y, z] of body) for (const o of [x, -x]) expect(s.model.chassis.localToWorld(v.set(o, y, z)).y).toBeGreaterThan(-0.0005);
      for (const [x, y] of [...front, ...rear]) for (const o of [x, -x]) expect(s.model.chassis.localToWorld(v.set(o, y, 0)).y).toBeGreaterThan(-0.0005);
    }
  });

  it('stays clear on a hillside, the road there being the slope', async () => {
    const bike = bikes.find((b) => b.id === 'ninja')!, s = await seated(bike), lean = fullLean(bike), body = { pitch: 0, lean, yaw: 0.2, lift: 0, heave: 0 };
    const flat = s.model.show({ p: [0, 0, 0], q: yawQuat(0) }, body, 0, 0, 0);
    const slope = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0.5).normalize(), 0.3);
    const hill = s.model.show({ p: [40, 7, -12], q: [slope.x, slope.y, slope.z, slope.w] }, body, 0, 0, 0);
    expect(hill).toEqual(flat);
    // what it says of a point is that point's height over the slope
    const p = new THREE.Vector3(0.2, 0.3, -0.1), over = hill.up[0] * p.x + hill.up[1] * p.y + hill.up[2] * p.z + hill.off;
    s.scene.updateMatrixWorld(true);
    const seen = s.model.chassis.localToWorld(p.clone()).sub(new THREE.Vector3(40, 7, -12));
    expect(over).toBeCloseTo(seen.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(slope)), 6);
  });

  it('lifts only the foot on the inside, and puts it back on its peg', async () => {
    const bike = bikes.find((b) => b.id === 'ninja')!, s = await seated(bike), feet = () => ['L Foot', 'R Foot'].map((b) => s.at(b)), pegs = feet();
    const lean = (to: number) => {
      s.actor.ride(RIDING, s.model.show({ p: [0, 0, 0], q: yawQuat(0) }, { pitch: 0, lean: to, yaw: 0, lift: 0, heave: 0 }, 0, 0, 0));
      s.actor.update(DT);
      return feet().map((f, i) => f.sub(pegs[i]));
    };
    const over = lean(fullLean(bike));
    expect(over[0].y).toBeGreaterThan(0.05);
    expect(over[0].y).toBeLessThan(0.1);
    expect(over[1].length()).toBeLessThan(1e-5);
    for (const f of lean(0)) expect(f.length()).toBeLessThan(1e-5);
  });

  it('does the same for a rider with clips of its own, only while it sits on the bike', async () => {
    const bike = bikes.find((b) => b.id === 'ninja')!, s = await seated(bike), foot = () => s.at('L Foot').y, was = foot();
    // #19's runtime puts the feet on the pegs every frame; here they stay where the seat left them
    const legs = ['L Calf', 'L Foot'].map((b) => s.fox.userData.bones[b]).concat(s.fox.userData.bones['L Calf'].parent as THREE.Bone).map((b) => [b, b.quaternion.clone()] as const);
    const anim = { fox: s.fox, locomote() {}, play: async () => {}, update() { for (const [b, q] of legs) b.quaternion.copy(q); } };
    let left = 0;
    const actor = new FoxActor(anim, { mount: async () => {}, dismount: async () => {}, bail() { left++; }, set() {} }, s.scene, new Tuck(s.fox, s.model.chassis));
    const road = s.model.show({ p: [0, 0, 0], q: yawQuat(0) }, { pitch: 0, lean: fullLean(bike), yaw: 0, lift: 0, heave: 0 }, 0, 0, 0);
    const frame = () => { actor.ride(RIDING, road); actor.update(DT); return foot() - was; };
    const on = actor.mount();
    expect(frame()).toBeCloseTo(0, 6); // still hopping on
    await on;
    expect(frame()).toBeGreaterThan(0.05);
    actor.ride(RIDING, FLAT);
    actor.update(DT);
    expect(foot()).toBeCloseTo(was, 6);
    // getting off, the clips have the feet again from the first frame
    expect(frame()).toBeGreaterThan(0.05);
    const off = actor.dismount();
    expect(frame()).toBeCloseTo(0, 6);
    await off;
    // put on its feet while a hop on never ended, it leaves the bike first
    await actor.mount();
    expect(frame()).toBeGreaterThan(0.05);
    actor.place([0, 0, 0], yawQuat(0));
    expect(left).toBe(1);
    actor.place([0, 0, 0], yawQuat(0));
    expect(left).toBe(1);
  });
});
