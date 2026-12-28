import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import manifestJson from '../../data/traits/manifest.json';
import type { Fox } from '../fox/compose';
import { guestBikes, vehicleSpec, type BikeEntry, type GuestBike } from './bikes';
import { yawQuat } from './math';
import { StillFox } from './still';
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
  const model = new BikeModel(bike.rig), scene = new THREE.Scene(), fox = rigged();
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
  return { actor, fox, scene, at, steer };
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
