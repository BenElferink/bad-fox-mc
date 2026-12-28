// Two-bone IK and the hand/foot contact frames, shared by the clip baker (tools/anim) and the runtime (ride grips and
// pegs, the support hand on two-handed weapons, feet on the ground).
//
// A limb puts its contact point on the target, not its wrist or ankle: the palm on a grip, the ball of the foot on a peg.
// The contact frame of each hand and foot comes from the rig itself (finger and toe joints), so it fits both genders.
import * as THREE from 'three';
import { rotateWorld, setWorldQuaternion } from './bone';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q1 = new THREE.Quaternion();

export interface Limb { root: THREE.Bone; mid: THREE.Bone; end: THREE.Bone }

/**
 * Solves a two-bone chain so `end` lands on `target` (world), bending toward `pole` (world point). `weight` blends from
 * the current pose. If the target is out of reach the limb straightens toward it (to `maxReach` of its length) and the
 * returned miss says by how much; callers move the body (lean, slide) so that never happens in a pose.
 */
export function solveTwoBone(limb: Limb, target: THREE.Vector3, pole: THREE.Vector3, weight = 1, maxReach = 0.999): number {
  if (weight <= 0) return 0;
  const { root, mid, end } = limb;
  const A = root.getWorldPosition(_a), B = mid.getWorldPosition(_b), C = end.getWorldPosition(_c);
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
  const want = _t.copy(target);
  if (weight < 1) want.lerpVectors(C, target, weight);
  const toT = _d.copy(want).sub(A);
  const dist = Math.min(Math.max(toT.length(), Math.abs(l1 - l2) + 1e-4), (l1 + l2) * maxReach);
  const dir = toT.normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const pv = _p.copy(pole).sub(A);
  pv.sub(dir.clone().multiplyScalar(pv.dot(dir)));
  if (pv.lengthSq() < 1e-10) pv.copy(B).sub(A).sub(dir.clone().multiplyScalar(B.clone().sub(A).dot(dir)));
  pv.normalize();
  const B2 = A.clone().addScaledVector(dir, cosA * l1).addScaledVector(pv, Math.sqrt(1 - cosA * cosA) * l1);
  const C2 = A.clone().addScaledVector(dir, dist);
  rotateWorld(root, _q.setFromUnitVectors(B.clone().sub(A).normalize(), B2.clone().sub(A).normalize()));
  const B3 = mid.getWorldPosition(new THREE.Vector3()), C3 = end.getWorldPosition(new THREE.Vector3());
  rotateWorld(mid, _q1.setFromUnitVectors(C3.sub(B3).normalize(), C2.clone().sub(B3).normalize()));
  return end.getWorldPosition(new THREE.Vector3()).distanceTo(want);
}

/**
 * A hand's grip frame, in the hand bone's local space: the palm point a held handle passes through, the axis of the fist
 * (pinky to index: a held weapon points that way) and the knuckle direction (the back of the fingers, the way a blade
 * edge faces in a hammer grip).
 */
export interface GripFrame {
  palm: THREE.Vector3; axis: THREE.Vector3; knuckle: THREE.Vector3;
  /** the hand's rest rotation, local to the forearm (a straight wrist): placeHand turns the forearm and caps the bend from it */
  rest?: THREE.Quaternion;
}

/**
 * The most a wrist bends from straight (its rest pose relative to the forearm), degrees. Past about this the hand mesh
 * opens at the cuff (seen on the Lightsabers and Samurai Swords): placeHand gives the twist to the forearm and caps the
 * rest of the bend here, and tools/anim's check fails when a baked clip goes past it.
 */
export const WRIST_MAX = 50;

/** how far the handle sits in front of the knuckle line, toward the palm, as a fraction of the hand's length */
export const PALM_DEPTH = 0.18;

export function gripFrame(bones: Record<string, THREE.Bone>, side: 'L' | 'R', rest?: Record<string, THREE.Quaternion>): GripFrame {
  const local = (n: string) => bones[`${side} ${n}`].position.clone(); // finger roots are the hand's children
  const index = local('Finger1'), pinky = local('Finger3'), middle = local('Finger2');
  const axis = index.clone().sub(pinky).normalize();
  const along = middle.clone().normalize(); // wrist to knuckles
  // palm normal: perpendicular to the fingers and the fist axis, on the thumb's side of the hand plane
  const normal = new THREE.Vector3().crossVectors(along, axis).normalize();
  const thumb = local('Finger0');
  if (thumb.dot(normal) < 0) normal.negate();
  const len = middle.length();
  const palm = index.clone().add(pinky).multiplyScalar(0.5).multiplyScalar(0.85).addScaledVector(normal, PALM_DEPTH * len);
  const knuckle = along.clone().sub(axis.clone().multiplyScalar(along.dot(axis))).normalize();
  // the rest rotation: from the caller's rest pose, else the hand as it is now (callers measure at rest)
  return { palm, axis, knuckle, rest: (rest?.[`${side} Hand`] ?? bones[`${side} Hand`].quaternion).clone() };
}

/** A foot's contact frame in the foot bone's local space: the ball of the foot and the toe direction. */
export interface FootFrame { ball: THREE.Vector3; toe: THREE.Vector3 }
export function footFrame(bones: Record<string, THREE.Bone>, side: 'L' | 'R'): FootFrame {
  const toe0 = bones[`${side} Toe0`].position.clone();
  return { ball: toe0, toe: toe0.clone().normalize() };
}

/**
 * The world rotation that turns a hand so its fist axis points along `axis` and its knuckles face `knuckle` (both world),
 * from its current world rotation `cur`.
 */
export function handRotation(frame: GripFrame, axis: THREE.Vector3, knuckle: THREE.Vector3): THREE.Quaternion {
  // build an orthonormal basis for the frame (local) and the target (world), map one onto the other
  const lx = frame.axis.clone().normalize(), ly = frame.knuckle.clone().sub(lx.clone().multiplyScalar(frame.knuckle.dot(lx))).normalize();
  const lz = new THREE.Vector3().crossVectors(lx, ly);
  const wx = axis.clone().normalize(), wy = knuckle.clone().sub(wx.clone().multiplyScalar(knuckle.dot(wx)));
  if (wy.lengthSq() < 1e-8) wy.set(0, 1, 0).sub(wx.clone().multiplyScalar(wx.y));
  wy.normalize();
  const wz = new THREE.Vector3().crossVectors(wx, wy);
  const ml = new THREE.Matrix4().makeBasis(lx, ly, lz), mw = new THREE.Matrix4().makeBasis(wx, wy, wz);
  return new THREE.Quaternion().setFromRotationMatrix(mw.multiply(ml.transpose()));
}

/** The part of rotation q that turns about the unit axis (swing-twist split: q = swing * twist). */
export function twistAbout(q: THREE.Quaternion, axis: THREE.Vector3): THREE.Quaternion {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const t = new THREE.Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w);
  return t.lengthSq() < 1e-12 ? new THREE.Quaternion() : t.normalize();
}

/** How far a hand at world rotation q bends from straight on its forearm (degrees), and how far it twists about it. */
export function wristBend(arm: Limb, frame: GripFrame, q = arm.end.getWorldQuaternion(new THREE.Quaternion())) {
  const straight = arm.mid.getWorldQuaternion(new THREE.Quaternion()).multiply(frame.rest ?? arm.end.quaternion);
  const d = q.clone().multiply(straight.invert());
  const fore = arm.end.getWorldPosition(new THREE.Vector3()).sub(arm.mid.getWorldPosition(new THREE.Vector3())).normalize();
  const twist = twistAbout(d, fore);
  const swing = d.clone().multiply(twist.clone().invert());
  const deg = (r: THREE.Quaternion) => THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(r.w))));
  return { bend: deg(swing), twist: deg(twist) };
}

/**
 * Turns the forearm about its own axis by the hand's twist (a wrist only bends: the forearm rolls the hand), then caps
 * the bend that is left at WRIST_MAX. Returns the hand's new world rotation; the forearm is turned in place.
 */
function forearmTakesTwist(arm: Limb, frame: GripFrame, q: THREE.Quaternion): THREE.Quaternion {
  const straight = arm.mid.getWorldQuaternion(new THREE.Quaternion()).multiply(frame.rest!);
  const d = q.clone().multiply(straight.clone().invert());
  const fore = arm.end.getWorldPosition(new THREE.Vector3()).sub(arm.mid.getWorldPosition(new THREE.Vector3())).normalize();
  const twist = twistAbout(d, fore);
  rotateWorld(arm.mid, twist); // the axis runs through the wrist: the hand stays where it is
  const swing = d.multiply(twist.invert());
  if (swing.w < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
  const ang = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, swing.w)));
  if (ang > WRIST_MAX) swing.copy(new THREE.Quaternion().slerp(swing, WRIST_MAX / ang));
  return swing.multiply(arm.mid.getWorldQuaternion(new THREE.Quaternion()).multiply(frame.rest!));
}

/**
 * Puts a hand's palm on a world point with its fist along `axis` and knuckles toward `knuckle` (both world): turns the
 * hand, solves the arm for the wrist that puts the palm there, gives the hand's twist to the forearm and caps the wrist's
 * bend (WRIST_MAX; frames with a rest rotation). A zero `knuckle` asks for a straight wrist (a punch): the knuckles run
 * along the forearm as solved, the fist turned about it toward `axis`. `own` (0..1) blends between the two: 1 the
 * knuckle's way, 0 the straight wrist (a key easing into a punch). Returns the miss in metres (world units).
 */
export function placeHand(arm: Limb, frame: GripFrame, at: THREE.Vector3, axis: THREE.Vector3, knuckle: THREE.Vector3, pole: THREE.Vector3, weight = 1, own = knuckle.lengthSq() < 1e-10 ? 0 : 1): number {
  if (weight <= 0) return 0;
  const hand = arm.end;
  const q0 = hand.getWorldQuaternion(new THREE.Quaternion());
  const goal = hand.localToWorld(frame.palm.clone()).lerp(at, weight);
  let q = q0.clone();
  // twice: the first pass solves the arm with the hand as asked; the second turns the forearm and caps the wrist from
  // that forearm, then solves again with the hand as it ends up, so the palm lands on the point
  for (let pass = 0; pass < 2; pass++) {
    let want = own > 1e-5 ? handRotation(frame, axis, knuckle) : new THREE.Quaternion();
    if (own < 1 - 1e-6 && frame.rest) {
      // the hand straight on the forearm, rolled about it so its fist axis comes closest to `axis`
      const fore = hand.getWorldPosition(new THREE.Vector3()).sub(arm.mid.getWorldPosition(new THREE.Vector3())).normalize();
      const flat = arm.mid.getWorldQuaternion(new THREE.Quaternion()).multiply(frame.rest);
      const has = frame.axis.clone().applyQuaternion(flat);
      const across = (v: THREE.Vector3) => v.clone().sub(fore.clone().multiplyScalar(v.dot(fore)));
      const a = across(has), b = across(axis);
      if (a.lengthSq() > 1e-10 && b.lengthSq() > 1e-10) {
        const ang = Math.atan2(a.clone().cross(b).dot(fore), a.dot(b));
        flat.premultiply(new THREE.Quaternion().setFromAxisAngle(fore, ang));
      }
      want = own > 1e-5 ? flat.slerp(want, own) : flat;
    } else if (own <= 1e-5) want = handRotation(frame, axis, new THREE.Vector3(0, 1, 0));
    q = q0.clone().slerp(want, weight);
    if (frame.rest && pass) q = forearmTakesTwist(arm, frame, q);
    // wrist = palm goal minus the palm offset turned into world (scaled like the hand)
    const off = frame.palm.clone().multiply(hand.getWorldScale(new THREE.Vector3())).applyQuaternion(q);
    solveTwoBone(arm, goal.clone().sub(off), pole, 1);
  }
  setWorldQuaternion(hand, q);
  return hand.localToWorld(frame.palm.clone()).distanceTo(goal);
}

/** Puts the ball of a foot on a world point, the sole turned toward `toe` (world), knee toward `pole`. */
export function placeFoot(leg: Limb, frame: FootFrame, at: THREE.Vector3, toe: THREE.Vector3, pole: THREE.Vector3, weight = 1): number {
  if (weight <= 0) return 0;
  const foot = leg.end;
  const q0 = foot.getWorldQuaternion(new THREE.Quaternion());
  const cur = frame.toe.clone().applyQuaternion(q0).normalize();
  const q = q0.clone().slerp(new THREE.Quaternion().setFromUnitVectors(cur, toe.clone().normalize()).multiply(q0), weight);
  const goal = foot.localToWorld(frame.ball.clone()).lerp(at, weight);
  const off = frame.ball.clone().multiply(foot.getWorldScale(new THREE.Vector3())).applyQuaternion(q);
  solveTwoBone(leg, goal.clone().sub(off), pole, 1);
  setWorldQuaternion(foot, q);
  return foot.localToWorld(frame.ball.clone()).distanceTo(goal);
}

/** The arm and leg chains of one side, from canonical bones. */
export function limbs(bones: Record<string, THREE.Bone>, side: 'L' | 'R') {
  return {
    arm: { root: bones[`${side} UpperArm`], mid: bones[`${side} Forearm`], end: bones[`${side} Hand`] } as Limb,
    leg: { root: bones[`${side} Thigh`], mid: bones[`${side} Calf`], end: bones[`${side} Foot`] } as Limb,
  };
}

/** Length of a limb in world units (rest or current: bone lengths don't change). */
export function limbLength(l: Limb) {
  return l.root.getWorldPosition(_a).distanceTo(l.mid.getWorldPosition(_b)) + l.mid.getWorldPosition(_b).distanceTo(l.end.getWorldPosition(_c));
}
