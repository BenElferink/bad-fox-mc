// The fox on the ride, over #19's animation runtime (docs/animations.md, "Runtime API"). Only the parts of it the ride
// calls are named here, so this compiles before that branch merges, and its real classes fit as they are.
import * as THREE from 'three';
import type { Pose, Vec3 } from '../engine/physics/protocol';
import type { RiderPose } from './feel';
import type { Face } from './rider';
import type { Actor } from './session';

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

export class FoxActor implements Actor {
  private anim: Animator;
  private rider: Rider;
  private scene: THREE.Object3D;

  constructor(anim: Animator, rider: Rider, scene: THREE.Object3D) {
    this.anim = anim;
    this.rider = rider;
    this.scene = scene;
  }

  mount() { return this.rider.mount(); }
  dismount() { return this.rider.dismount(); }
  ride(pose: RiderPose) { this.rider.set(pose); }
  bail() { this.rider.bail(); }
  walk(speed: number) { this.anim.locomote(speed); }
  knockdown(face: Face) { void this.anim.play(`knockdown_${face}`, { hold: true }).catch(() => {}); }
  getUp(face: Face) { return this.anim.play(`getup_${face}`); }
  update(dt: number) { this.anim.update(dt); }

  place(p: Vec3, q: Pose['q']) {
    const { fox } = this.anim;
    if (fox.parent !== this.scene) this.scene.attach(fox);
    fox.position.set(...p);
    fox.quaternion.set(...q);
  }

  where() {
    const { fox } = this.anim, p = fox.getWorldPosition(new THREE.Vector3());
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(fox.getWorldQuaternion(new THREE.Quaternion()));
    return { p: [p.x, p.y, p.z] as Vec3, yaw: Math.atan2(f.x, f.z) };
  }
}
