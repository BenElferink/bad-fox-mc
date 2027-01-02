// Measurements on baked clips, shared by tools/anim's bake and check: ground speed and footsteps of a locomotion loop,
// how a knockdown ends (face up or face down), and how far a clip pushes a foot through the ground.
import * as THREE from 'three';
import type { Sampled } from './keyed';
import type { Skeleton } from './rig';

/** Poses a skeleton at frame i of a sampled clip. */
export function applySampled(sk: Skeleton, s: Sampled, i: number) {
  for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
  sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
  for (const [b, r] of Object.entries(s.rot)) sk.bones[b]?.quaternion.fromArray(r, i * 4);
  if (s.pelvis) sk.bones.Pelvis.position.fromArray(s.pelvis, i * 3);
  sk.root.updateMatrixWorld(true);
}

const ball = (sk: Skeleton, side: 'L' | 'R') => sk.bones[`${side} Toe0`].getWorldPosition(new THREE.Vector3());

/**
 * Ground speed of an in-place loop (metres per second, fox scale) from its planted feet: while a foot is the lower one
 * and near its lowest, it slides backward at the speed the fox would move. Also the frames each foot lands (step events).
 */
export function measureLocomotion(sk: Skeleton, s: Sampled) {
  const n = s.times.length;
  const L: THREE.Vector3[] = [], R: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) { applySampled(sk, s, i); L.push(ball(sk, 'L')); R.push(ball(sk, 'R')); }
  const low = Math.min(...L.map((v) => v.y), ...R.map((v) => v.y));
  let dist = 0, time = 0;
  const steps: { t: number; name: string }[] = [];
  for (const [side, P] of [['L', L], ['R', R]] as const) {
    for (let i = 1; i < n; i++) {
      const other = side === 'L' ? R[i] : L[i];
      const planted = P[i].y <= other.y && P[i].y - low < 0.025;
      if (planted) { dist += P[i - 1].z - P[i].z; time += s.times[i] - s.times[i - 1]; }
      const wasUp = P[i - 1].y - low >= 0.025, isDown = P[i].y - low < 0.025;
      if (wasUp && isDown) steps.push({ t: +s.times[i].toFixed(3), name: `step_${side}` });
    }
  }
  return { speed: time > 0 ? Math.max(0, dist / time) : 0, events: steps.sort((a, b) => a.t - b.t) };
}

/** How a clip ends: 'up' lying face up, 'down' face down, null on its feet. */
export function endsLying(sk: Skeleton, s: Sampled): 'up' | 'down' | null {
  applySampled(sk, s, s.times.length - 1);
  const pel = sk.bones.Pelvis, spine = sk.bones.Spine1;
  const up = spine.getWorldPosition(new THREE.Vector3()).sub(pel.getWorldPosition(new THREE.Vector3())).normalize();
  if (Math.abs(up.y) > 0.6) return null; // spine still mostly vertical
  // the chest's facing: the direction from the spine toward the front, i.e. perpendicular to the spine and the shoulders
  const across = sk.bones['L UpperArm'].getWorldPosition(new THREE.Vector3()).sub(sk.bones['R UpperArm'].getWorldPosition(new THREE.Vector3())).normalize();
  const front = new THREE.Vector3().crossVectors(across, up);
  return front.y > 0 ? 'up' : 'down';
}

/** The deepest a foot (ball or ankle) goes below the clip's first-frame ground, metres (positive = through the floor). */
export function groundPenetration(sk: Skeleton, s: Sampled): number {
  applySampled(sk, s, 0);
  const ground = Math.min(ball(sk, 'L').y, ball(sk, 'R').y);
  let worst = 0;
  for (let i = 0; i < s.times.length; i++) {
    applySampled(sk, s, i);
    for (const side of ['L', 'R'] as const) worst = Math.max(worst, ground - ball(sk, side).y);
  }
  return worst;
}

/**
 * Puts a clip's feet on the fox's floor: the source's feet are shaped differently, so a retargeted clip can push the
 * balls of the feet below where they rest. Raises the pelvis track (every frame alike) until the lowest ball of the foot
 * is at its rest height. Returns the lift in metres (0 if none was needed).
 */
export function liftOntoFloor(sk: Skeleton, s: Sampled): number {
  if (!s.pelvis) return 0;
  for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
  sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
  sk.root.updateMatrixWorld(true);
  const rest = Math.min(ball(sk, 'L').y, ball(sk, 'R').y);
  let low = Infinity;
  for (let i = 0; i < s.times.length; i++) { applySampled(sk, s, i); low = Math.min(low, ball(sk, 'L').y, ball(sk, 'R').y); }
  const lift = rest - low;
  if (lift <= 0.002) return 0;
  const parent = sk.bones.Pelvis.parent!;
  const p = new THREE.Vector3();
  for (let i = 0; i < s.times.length; i++) {
    p.fromArray(s.pelvis, i * 3);
    parent.localToWorld(p).y += lift;
    parent.worldToLocal(p).toArray(s.pelvis, i * 3);
  }
  return lift;
}
