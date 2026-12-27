// Follow-through: the tail trails the body. Each tail bone is a damped spring chasing the bone before it, and the base
// of the tail is pushed by how the hips move (turning swings it out, a stop flicks it forward, a landing bounces it),
// so every clip gets overlapping action for free, on every bike and in every fight.
import * as THREE from 'three';
import { rotateWorld } from './bone';

const CHAIN = ['Tail', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'Tail6', 'Tail7'];
const MAX = THREE.MathUtils.degToRad(35);

export interface TailTuning {
  /** spring stiffness at the base and at the tip (the tip is looser) */
  stiffness: [number, number];
  /** damping ratio, 1 = no overshoot */
  damping: number;
  /** radians of swing per rad/s of hip yaw rate, and per m/s^2 of sideways, vertical and forward acceleration */
  yaw: number; side: number; up: number; fwd: number;
  /** an idle wag, radians (0 = none); the game raises it for a happy fox */
  wag: number;
}

export const TAIL_DEFAULT: TailTuning = { stiffness: [90, 30], damping: 0.55, yaw: 0.22, side: 0.025, up: 0.02, fwd: 0.03, wag: 0 };

export class TailSpring {
  tuning: TailTuning = { ...TAIL_DEFAULT };
  private bones: THREE.Bone[];
  private yaw: number[];
  private pitch: number[];
  private vy: number[];
  private vp: number[];
  private prevPos = new THREE.Vector3();
  private prevVel = new THREE.Vector3();
  private prevQ = new THREE.Quaternion();
  private t = 0;
  private primed = false;

  private fox: THREE.Object3D;

  constructor(bones: Record<string, THREE.Bone>, fox: THREE.Object3D) {
    this.fox = fox;
    this.bones = CHAIN.map((n) => bones[n]).filter(Boolean);
    const z = () => this.bones.map(() => 0);
    this.yaw = z(); this.pitch = z(); this.vy = z(); this.vp = z();
  }

  update(dt: number) {
    if (!this.bones.length || dt <= 0) return;
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    const pel = this.bones[0].parent!;
    const pos = pel.getWorldPosition(new THREE.Vector3());
    const q = this.fox.getWorldQuaternion(new THREE.Quaternion());
    if (!this.primed) { this.prevPos.copy(pos); this.prevQ.copy(q); this.primed = true; return; }
    const vel = pos.clone().sub(this.prevPos).divideScalar(dt);
    const acc = vel.clone().sub(this.prevVel).divideScalar(dt);
    // yaw rate about world up, and acceleration in the fox's frame (x left, y up, z forward)
    const dq = q.clone().multiply(this.prevQ.clone().invert());
    const yawRate = 2 * Math.atan2(dq.y, dq.w) / dt;
    const local = acc.clone().applyQuaternion(q.clone().invert());
    this.prevPos.copy(pos); this.prevVel.copy(vel); this.prevQ.copy(q);

    const T = this.tuning;
    const driveYaw = THREE.MathUtils.clamp(-T.yaw * yawRate - T.side * local.x + T.wag * Math.sin(this.t * 9), -MAX, MAX);
    const drivePitch = THREE.MathUtils.clamp(T.up * local.y + T.fwd * local.z, -MAX, MAX);
    const n = this.bones.length;
    for (let i = 0; i < n; i++) {
      const k = THREE.MathUtils.lerp(T.stiffness[0], T.stiffness[1], i / Math.max(1, n - 1));
      const c = 2 * T.damping * Math.sqrt(k);
      const ty = i === 0 ? driveYaw : this.yaw[i - 1], tp = i === 0 ? drivePitch : this.pitch[i - 1];
      this.vy[i] += (k * (ty - this.yaw[i]) - c * this.vy[i]) * dt;
      this.vp[i] += (k * (tp - this.pitch[i]) - c * this.vp[i]) * dt;
      this.yaw[i] = THREE.MathUtils.clamp(this.yaw[i] + this.vy[i] * dt, -MAX, MAX);
      this.pitch[i] = THREE.MathUtils.clamp(this.pitch[i] + this.vp[i] * dt, -MAX, MAX);
    }
    // apply as small world rotations about the fox's up and left axes, spread down the chain
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), left = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const share = 1 / n;
    for (let i = 0; i < n; i++) {
      const r = new THREE.Quaternion().setFromAxisAngle(up, this.yaw[i] * share * 2).multiply(new THREE.Quaternion().setFromAxisAngle(left, this.pitch[i] * share * 2));
      rotateWorld(this.bones[i], r);
    }
  }

  /** Forget the motion history (after a teleport, or when the fox is placed on a bike). */
  reset() { this.primed = false; this.prevVel.set(0, 0, 0); }
}
