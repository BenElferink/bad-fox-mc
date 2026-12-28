// What the lab's static mount (lab/art/ride.ts) leaves out, for the stand-in rider (still.ts): it leans the fox by turning
// the bone its tail hangs from, so a deep lean stands the tail up over its back, and it sets the wrists on the grips with
// the hands still pointing out sideways. Here the tail trails, the head looks ahead, and the hands close round the grips
// and go with the bars. Everything is worked out in the bike's own space (docs/traits.md: +Y up, +Z ahead, +X left).
import * as THREE from 'three';
import type { Fox } from '../fox/compose';
import type { BikeRig } from './bikes';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const SIDES = [['L', 1], ['R', -1]] as const;
/** bone, the bone it points at, and where to: out behind, rising clear of the seat and the back wheel */
const TAIL: [string, string, THREE.Vector3][] = [
  ['Tail', 'Tail2', new THREE.Vector3(0, 0.05, -1)], ['Tail2', 'Tail4', new THREE.Vector3(0, 0.2, -1)],
  ['Tail4', 'Tail6', new THREE.Vector3(0, 0.25, -1)], ['Tail6', 'TailNub', new THREE.Vector3(0, 0.1, -1)],
];
/** how far the head still dips with a lean, 0..1 */
const NOD = 0.15;
/** the way the knuckles point over a grip */
const KNUCKLES = new THREE.Vector3(0, -0.35, 1).normalize();
/** the grip sits this far along the palm, 0..1 from wrist to knuckles, and this far under its bones, metres */
const PALM = 0.8, THICK = 0.035;
/** how far each joint of a finger and of the thumb closes, radians */
const CLOSE = [0.9, 1.1, 0.8], THUMB = [0.35, 0.5, 0.4];
/** how much of the bars' turn the shoulders follow, so the far hand still reaches at full lock */
const FOLLOW = 0.5;
/** the most of an arm's length it stretches to before it leans in instead, 0..1, and the most it leans, radians */
const STRETCH = 0.97, LEAN_IN = 0.7;

export class Hold {
  private bones: Record<string, THREE.Bone>;
  private bike: THREE.Object3D;
  /** the part that turns with the bars; none on the Chopper */
  private bars: THREE.Object3D | null;
  /** per hand: its wrist and its turn on the bars at rest */
  private hands: { side: 'L' | 'R'; sign: number; wrist: THREE.Vector3; turn: THREE.Quaternion }[] = [];

  /** `fox`: a child of `bike`, as mountFox() left it. `rest`: its head's turn before that. */
  constructor(fox: Fox, bike: THREE.Object3D, rig: BikeRig, rest: { head: THREE.Quaternion }) {
    this.bones = fox.userData.bones;
    this.bike = bike;
    this.bars = (rig.steer && bike.getObjectByName(rig.steer.node)) || null;
    this.set('Head', this.turnOf('Head').slerp(rest.head, 1 - NOD));
    for (const [b, to, way] of TAIL) this.point(this.bones[b], this.bones[to], this.at(b).add(way));
    const [x, y, z] = rig.anchors.grip;
    for (const [side, sign] of SIDES) this.hands.push(this.close(side, sign, new THREE.Vector3(x * sign, y + rig.groundOffset, z)));
  }

  /** closes a hand round a grip, and says where its wrist goes */
  private close(side: 'L' | 'R', sign: number, grip: THREE.Vector3) {
    const hand = `${side} Hand`, wrist = this.at(hand), knuckle = this.at(`${side} Finger2`).sub(wrist);
    const thumb = this.at(`${side} Finger0Nub`).sub(wrist), long = knuckle.length();
    // the thumb goes to the inside, which turns the palm down
    const turn = frame(KNUCKLES, X.clone().multiplyScalar(-sign)).multiply(frame(knuckle, thumb).invert()).multiply(this.turnOf(hand));
    this.set(hand, turn);
    const palm = KNUCKLES.clone().cross(X).multiplyScalar(-1);
    const curl = (finger: string, by: number[], axis: THREE.Vector3) => ['', '1', '2'].forEach((joint, i) => {
      const b = `${side} Finger${finger}${joint}`;
      if (this.bones[b]) this.set(b, new THREE.Quaternion().setFromAxisAngle(axis, by[i]).multiply(this.turnOf(b)));
    });
    for (const f of ['1', '2', '3']) curl(f, CLOSE, KNUCKLES.clone().cross(palm).normalize());
    curl('0', THUMB, X.clone().multiplyScalar(-sign).cross(palm).normalize());
    return { side, sign, turn, wrist: grip.clone().addScaledVector(KNUCKLES, -long * PALM).addScaledVector(palm, -THICK) };
  }

  /** Once a frame, with the fox in its seated pose: hands on the bars as they are turned now. `k` 0..1: how much. */
  update(k: number) {
    const turn = this.bars?.quaternion ?? new THREE.Quaternion(), pivot = this.bars?.position ?? new THREE.Vector3();
    const yaw = 2 * Math.atan2(turn.y, turn.w);
    this.set('Spine2', new THREE.Quaternion().setFromAxisAngle(Y, yaw * FOLLOW * k).multiply(this.turnOf('Spine2')));
    this.set('Head', new THREE.Quaternion().setFromAxisAngle(Y, -yaw * FOLLOW * k).multiply(this.turnOf('Head')));
    const arms = this.hands.map((h) => {
      const fore = this.bones[`${h.side} Forearm`], upper = fore.parent as THREE.Bone, hand = this.bones[`${h.side} Hand`];
      return { h, upper, fore, hand, to: h.wrist.clone().sub(pivot).applyQuaternion(turn).add(pivot) };
    });
    // the Lowrider's high bars take the far grip out of reach at full lock: it leans in after it, a little at a time
    for (let bent = 0; bent < LEAN_IN;) {
      const short = Math.max(...arms.map((a) => this.at(a.upper).distanceTo(a.to)
        - STRETCH * (this.at(a.upper).distanceTo(this.at(a.fore)) + this.at(a.fore).distanceTo(this.at(a.hand)))));
      if (short < 0.003) break;
      const by = Math.min(LEAN_IN - bent, short * 3);
      bent += by;
      this.set('Spine1', new THREE.Quaternion().setFromAxisAngle(X, by * k).multiply(this.turnOf('Spine1')));
    }
    for (const { h, upper, fore, hand, to } of arms) {
      const arm = [upper, fore, hand], was = arm.map((b) => b.quaternion.clone());
      this.reach(upper, fore, hand, to, h.sign);
      this.set(hand, turn.clone().multiply(h.turn));
      if (k < 1) arm.forEach((b, i) => b.quaternion.copy(was[i].slerp(b.quaternion, k)));
    }
  }

  /** two-bone IK, the elbow out and down */
  private reach(upper: THREE.Bone, fore: THREE.Bone, hand: THREE.Bone, to: THREE.Vector3, sign: number) {
    const a = this.at(upper), b = this.at(fore), l1 = a.distanceTo(b), l2 = b.distanceTo(this.at(hand));
    const way = to.clone().sub(a), far = Math.min(way.length(), (l1 + l2) * 0.999);
    way.normalize();
    const bend = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far))));
    const out = new THREE.Vector3(0.6 * sign, -0.6, -0.4);
    out.addScaledVector(way, -out.dot(way)).normalize();
    const elbow = a.clone().addScaledVector(way, Math.cos(bend) * l1).addScaledVector(out, Math.sin(bend) * l1);
    this.point(upper, fore, elbow);
    this.point(fore, hand, a.addScaledVector(way, far));
  }
  private point(b: THREE.Bone, child: THREE.Bone, to: THREE.Vector3) {
    const at = this.at(b), from = this.at(child).sub(at).normalize();
    this.set(b, new THREE.Quaternion().setFromUnitVectors(from, to.clone().sub(at).normalize()).multiply(this.turnOf(b)));
  }

  // ---- bones in the bike's space

  private at(b: string | THREE.Object3D) {
    return this.bike.worldToLocal((typeof b === 'string' ? this.bones[b] : b).getWorldPosition(new THREE.Vector3()));
  }
  private turnOf(b: string | THREE.Object3D) {
    const q = (typeof b === 'string' ? this.bones[b] : b).getWorldQuaternion(new THREE.Quaternion());
    return this.bike.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q);
  }
  private set(b: string | THREE.Object3D, turn: THREE.Quaternion) {
    const o = typeof b === 'string' ? this.bones[b] : b;
    o.quaternion.copy(this.turnOf(o.parent!).invert().multiply(turn));
  }
}

/** the turn that takes +Z to `ahead` and +X as near to `side` as it goes */
function frame(ahead: THREE.Vector3, side: THREE.Vector3) {
  const z = ahead.clone().normalize(), x = side.clone().addScaledVector(z, -side.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
}
