// Seats a composed fox on a guest bike: a TypeScript port of tools/traits/preview/ride.js (planMount + mountFox),
// the same maths check:bikes verifies. Bike space: metres, +Y up, the bike faces +Z, the rider's left is +X.
import * as THREE from 'three/webgpu';
import type { Fox } from '../../fox/compose';

type V = [number, number, number];
export interface Anchors { seat: V; grip: V; peg: V }
export interface BikeRig { anchors: Anchors; groundOffset: number; wheels: { front: { node: string; radius: number }; rear: { node: string; radius: number } }; steer: { node: string } }

const SEAT_DROP = 0.1;
const FOOT_ON_PEG: V = [0, 0.13, -0.06];
const WRIST_ON_GRIP: V = [0, 0.02, -0.05];
const LEAN: [number, number] = [-5, 55];

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v: V) => Math.hypot(v[0], v[1], v[2]);
const tipX = (v: V, deg: number): V => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
};

interface Metrics { hip: V; shoulder: V; spine: V; thigh: number; shin: number; upperArm: number; forearm: number; pelvisY: number }

function metrics(fox: Fox): Metrics {
  const b = fox.userData.bones;
  fox.updateMatrixWorld(true);
  const origin = fox.getWorldPosition(new THREE.Vector3());
  const wv = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).sub(origin).toArray() as V;
  const pel = wv(b.Pelvis);
  const thigh = b['L Calf'].parent!, upper = b['L Forearm'].parent!; // male rigs name the left thigh "Bone"
  return {
    hip: sub(wv(thigh), pel), shoulder: sub(wv(b['L UpperArm']), pel), spine: sub(wv(b.Spine), pel),
    thigh: len(sub(wv(thigh), wv(b['L Calf']))), shin: len(sub(wv(b['L Calf']), wv(b['L Foot']))),
    upperArm: len(sub(wv(upper), wv(b['L Forearm']))), forearm: len(sub(wv(b['L Forearm']), wv(b['L Hand']))),
    pelvisY: pel[1],
  };
}

function plan(a: Anchors, m: Metrics) {
  const pelvis = add(a.seat, [0, SEAT_DROP, 0]);
  const ankle = add(a.peg, FOOT_ON_PEG), wrist = add(a.grip, WRIST_ON_GRIP), arm = m.upperArm + m.forearm;
  const spine = add(pelvis, m.spine);
  const shoulderAt = (d: number) => add(spine, tipX(sub(m.shoulder, m.spine), d));
  let lean = 0, best = Infinity;
  for (let d = LEAN[0]; d <= LEAN[1]; d += 0.5) {
    const e = Math.abs(len(sub(wrist, shoulderAt(d))) - 0.85 * arm);
    if (e < best) { best = e; lean = d; }
  }
  return { pelvis, lean, ankle, wrist };
}

/** Puts a composed fox (feet on the ground, at rest) on the bike, posed with two-bone IK. Call with both unrotated. */
export function mountFox(fox: Fox, rig: BikeRig) {
  const m = metrics(fox), p = plan(rig.anchors, m);
  const lift = new THREE.Vector3(0, rig.groundOffset, 0);
  fox.position.set(p.pelvis[0], p.pelvis[1] - m.pelvisY, p.pelvis[2]).add(lift);
  fox.updateMatrixWorld(true);
  const b = fox.userData.bones;
  const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const keep = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
  const restore = (o: THREE.Object3D, q: THREE.Quaternion) => {
    o.quaternion.copy(o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    o.updateMatrixWorld(true);
  };
  const turn = (o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
    const dq = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
    restore(o, dq.multiply(keep(o)));
  };
  const twoBone = (a: THREE.Object3D, bb: THREE.Object3D, c: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) => {
    const A = wp(a), B = wp(bb), C = wp(c), l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    const toT = target.clone().sub(A), dist = Math.min(toT.length(), (l1 + l2) * 0.999), dir = toT.normalize();
    const ang = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist))));
    const pv = pole.clone().sub(A);
    pv.sub(dir.clone().multiplyScalar(pv.dot(dir))).normalize();
    const B2 = A.clone().add(dir.clone().multiplyScalar(Math.cos(ang) * l1)).add(pv.multiplyScalar(Math.sin(ang) * l1));
    turn(a, B.clone().sub(A), B2.clone().sub(A));
    turn(bb, wp(c).sub(wp(bb)), A.clone().add(dir.clone().multiplyScalar(dist)).sub(wp(bb)));
    void C;
  };
  const sq = keep(b.Spine);
  restore(b.Spine, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (p.lean * Math.PI) / 180).multiply(sq));
  for (const [s, sx] of [['L', 1], ['R', -1]] as const) {
    const foot = b[`${s} Foot`], hand = b[`${s} Hand`];
    const fq = keep(foot), hq = keep(hand);
    const mir = (v: V) => new THREE.Vector3(v[0] * sx, v[1], v[2]).add(lift);
    const hip = wp(b[`${s} Calf`].parent!), sh = wp(b[`${s} Forearm`].parent!);
    twoBone(b[`${s} Calf`].parent!, b[`${s} Calf`], foot, mir(p.ankle), hip.clone().add(new THREE.Vector3(0.15 * sx, 0.2, 1)));
    twoBone(b[`${s} Forearm`].parent!, b[`${s} Forearm`], hand, mir(p.wrist), sh.clone().add(new THREE.Vector3(0.6 * sx, -0.6, -0.4)));
    restore(foot, fq);
    restore(hand, hq);
  }
}
