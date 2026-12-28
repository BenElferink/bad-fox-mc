// The fox on the ride, over #19's animation runtime (docs/animations.md, "Runtime API"). Only the parts of it the ride
// calls are named here, so this compiles before that branch merges, and its real classes fit as they are.
import * as THREE from 'three';
import type { Pose, Vec3 } from '../engine/physics/protocol';
import type { RiderPose } from './feel';
import type { Face } from './rider';
import type { Actor } from './session';
import type { Tuck } from './tuck';
import type { Road } from './under';

/** #19's FoxAnimator */
export interface Animator {
  readonly fox: THREE.Object3D;
  locomote(speed: number): void;
  play(name: string, opts?: { hold?: boolean; fade?: number }): Promise<void>;
  update(dt: number): void;
}
/** #19's RideController, made with BikeModel.chassis as its bike */
export interface Rider {
  mount(): Promise<void>;
  dismount(): Promise<void>;
  bail(): void;
  set(input: Partial<RiderPose>): void;
}

/** moves a fox about in the world, taking it off whatever carried it */
export function placeFox(fox: THREE.Object3D, scene: THREE.Object3D, p: Vec3, q: Pose['q']) {
  if (fox.parent !== scene) scene.attach(fox);
  fox.position.set(...p);
  fox.quaternion.set(...q);
}
export function whereFox(fox: THREE.Object3D): { p: Vec3; yaw: number } {
  const p = fox.getWorldPosition(new THREE.Vector3());
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(fox.getWorldQuaternion(new THREE.Quaternion()));
  return { p: [p.x, p.y, p.z], yaw: Math.atan2(f.x, f.z) };
}

export class FoxActor implements Actor {
  private anim: Animator;
  private rider: Rider;
  private scene: THREE.Object3D;
  /** the ride has the fox: from the hop on until it is off again */
  private aboard = false;
  /** its feet are on the pegs: from the end of the hop on until it gets off */
  private seated = false;
  private tuck: Tuck;
  private road: Road | null = null;

  constructor(anim: Animator, rider: Rider, scene: THREE.Object3D, tuck: Tuck) {
    this.anim = anim;
    this.rider = rider;
    this.scene = scene;
    this.tuck = tuck;
  }

  async mount() { this.aboard = true; await this.rider.mount(); this.seated = this.aboard; }
  async dismount() { this.seated = false; await this.rider.dismount(); this.aboard = false; }
  ride(pose: RiderPose, road: Road) { this.rider.set(pose); this.road = road; }
  bail() { this.aboard = this.seated = false; this.rider.bail(); }
  fall() { void this.anim.play('airborne', { fade: 0.06 }).catch(() => {}); }
  walk(speed: number) { this.anim.locomote(speed); }
  knockdown(face: Face) { void this.anim.play(`knockdown_${face}`, { hold: true }).catch(() => {}); }
  getUp(face: Face) { return this.anim.play(`getup_${face}`); }
  update(dt: number) {
    this.anim.update(dt);
    if (this.seated && this.road) this.tuck.update(this.road);
  }
  place(p: Vec3, q: Pose['q']) {
    // a hop on or off that failed or never ended: the ride would go on moving a fox that stands on its own feet
    if (this.aboard) this.bail();
    placeFox(this.anim.fox, this.scene, p, q);
  }
  where() { return whereFox(this.anim.fox); }
}
