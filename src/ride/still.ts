// A fox with no animations, so the bikes can be ridden before #19's clips are in: it stands, glides on and off the bike,
// and sits still on it in the lab's static mount, with its hands on the bars (hold.ts). FoxActor (fox.ts) takes its place
// as soon as the clips load.
import * as THREE from 'three';
import type { Pose, Vec3 } from '../engine/physics/protocol';
import type { Fox } from '../fox/compose';
import { pose } from '../fox/pose';
import { mountFox } from '../lab/art/ride';
import type { BikeRig } from './bikes';
import type { RiderPose } from './feel';
import { placeFox, whereFox } from './fox';
import { standSpot } from './foot';
import { Hold } from './hold';
import { smoothstep } from './math';
import type { Actor } from './session';
import { Tuck } from './tuck';
import type { Road } from './under';

/** every bone's turn, and where the fox is on its bike */
interface Still { at: THREE.Vector3; bones: Record<string, THREE.Quaternion> }
/** seconds to get on or off, to go limp, and to get up */
const HOP = 0.55, LIMP = 0.4, RISE = 0.9;

export class StillFox implements Actor {
  /** it has no clip for lying down */
  readonly limp = true;
  private fox: Fox;
  private bike: THREE.Object3D;
  private scene: THREE.Object3D;
  private seated: Still;
  private stood: Still;
  private hold: Hold;
  private tuck: Tuck;
  private road: Road | null = null;
  /** 0..1: how firmly it has the bars */
  private grip = 0;
  /** getting up: from where and how it lay */
  private up: { p: THREE.Vector3; q: THREE.Quaternion; t: number } | null = null;
  private move: { from: Still; to: Still; t: number; length: number; arc: number; done: () => void } | null = null;

  /** `fox`: just composed, in no scene yet. `bike`: BikeModel.chassis */
  constructor(fox: Fox, bike: THREE.Object3D, rig: BikeRig, scene: THREE.Object3D) {
    this.fox = fox;
    this.bike = bike;
    this.scene = scene;
    pose(fox);
    this.stood = this.now();
    this.stood.at.set(...standSpot({ p: [0, 0, 0], q: [0, 0, 0, 1] }, rig).p);
    // the mount works from the rest pose, as compose() leaves it
    for (const k in fox.userData.rest) fox.userData.bones[k].quaternion.copy(fox.userData.rest[k]);
    const { Head } = fox.userData.bones, head = Head.getWorldQuaternion(new THREE.Quaternion());
    mountFox(fox, rig as Parameters<typeof mountFox>[1]);
    bike.add(fox);
    this.hold = new Hold(fox, bike, rig, { head });
    this.tuck = new Tuck(fox, bike);
    this.seated = this.now();
    this.show(this.stood);
    scene.add(fox);
  }

  private now(): Still {
    const { bones, rest } = this.fox.userData, out: Still['bones'] = {};
    for (const k in rest) out[k] = bones[k].quaternion.clone();
    return { at: this.fox.position.clone(), bones: out };
  }
  private show(s: Still) { for (const k in s.bones) this.fox.userData.bones[k].quaternion.copy(s.bones[k]); }
  private go(from: Still, to: Still, length: number, arc: number) {
    return new Promise<void>((done) => { this.move = { from, to, t: 0, length, arc, done }; });
  }

  mount() {
    this.up = null;
    this.bike.add(this.fox);
    this.fox.quaternion.identity();
    this.fox.position.copy(this.stood.at);
    return this.go(this.stood, this.seated, HOP, 0.3);
  }
  async dismount() {
    await this.go(this.seated, this.stood, HOP, 0.3);
    this.scene.attach(this.fox);
  }
  bail() {
    this.grip = 0;
    this.scene.attach(this.fox);
    void this.go(this.now(), this.stood, LIMP, 0);
  }
  getUp() {
    this.up = { p: this.fox.position.clone(), q: this.fox.quaternion.clone(), t: 0 };
    return this.go(this.now(), this.stood, RISE, 0);
  }
  ride(_: RiderPose, road: Road) { this.road = road; }
  walk() {}
  fall() {}
  knockdown() {}

  place(p: Vec3, q: Pose['q']) {
    this.grip = 0;
    placeFox(this.fox, this.scene, p, q);
    // put somewhere else while it got up: it stands there
    if (this.up && this.up.p.distanceTo(this.fox.position) > 2) this.up = null;
    if (!this.up) return;
    const k = smoothstep(0, RISE, this.up.t), { position, quaternion } = this.fox;
    position.lerpVectors(this.up.p, position, k);
    quaternion.slerp(this.up.q, 1 - k);
  }
  where() { return whereFox(this.fox); }

  update(dt: number) {
    if (this.up && (this.up.t += dt) >= RISE) this.up = null;
    const m = this.move;
    if (!m) {
      if (!this.grip) return;
      this.show(this.seated);
      this.hold.update(1);
      if (this.road) this.tuck.update(this.road);
      return;
    }
    m.t += dt;
    const k = smoothstep(0, m.length, m.t), { bones } = this.fox.userData;
    for (const b in m.to.bones) bones[b].quaternion.slerpQuaternions(m.from.bones[b], m.to.bones[b], k);
    // on the bike it moves in the bike's own space; on the ground the session moves it
    if (this.fox.parent === this.bike) {
      this.fox.position.lerpVectors(m.from.at, m.to.at, k);
      this.fox.position.y += Math.sin(k * Math.PI) * m.arc;
      this.grip = m.to === this.seated ? k : 1 - k;
      if (this.grip) this.hold.update(this.grip);
    }
    if (m.t < m.length) return;
    this.move = null;
    m.done();
  }
}
