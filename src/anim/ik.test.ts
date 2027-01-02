import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { buildSkeleton } from './rig';
import { WRIST_MAX, footFrame, gripFrame, limbLength, limbs, placeFoot, placeHand, solveTwoBone, wristBend } from './ik';
import { syntheticRig } from './fixtures/rig';

const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe('two-bone IK', () => {
  it('puts the end on a reachable target, bending toward the pole', () => {
    const sk = buildSkeleton(syntheticRig());
    const { arm } = limbs(sk.bones, 'L');
    const shoulder = wp(arm.root);
    const target = shoulder.clone().add(new THREE.Vector3(0.15, -0.2, 0.25));
    const pole = shoulder.clone().add(new THREE.Vector3(0.5, -0.3, -0.5));
    expect(solveTwoBone(arm, target, pole)).toBeLessThan(1e-4);
    expect(wp(arm.end).distanceTo(target)).toBeLessThan(1e-4);
    // the elbow ends on the pole's side of the shoulder-target line
    const elbow = wp(arm.mid).sub(shoulder), dir = target.clone().sub(shoulder).normalize();
    const off = elbow.sub(dir.multiplyScalar(elbow.dot(dir)));
    expect(off.dot(pole.clone().sub(shoulder))).toBeGreaterThan(0);
  });

  it('straightens toward an out-of-reach target and reports the miss', () => {
    const sk = buildSkeleton(syntheticRig());
    const { arm } = limbs(sk.bones, 'R');
    const len = limbLength(arm);
    const shoulder = wp(arm.root);
    const target = shoulder.clone().add(new THREE.Vector3(0, 0, len * 1.5));
    const miss = solveTwoBone(arm, target, shoulder.clone().add(new THREE.Vector3(0, -1, 0)));
    expect(miss).toBeGreaterThan(len * 0.45);
    expect(wp(arm.end).sub(shoulder).normalize().z).toBeGreaterThan(0.99);
  });

  it('places a palm on a grip with the fist along the bar', () => {
    const sk = buildSkeleton(syntheticRig());
    const { arm } = limbs(sk.bones, 'L');
    const frame = gripFrame(sk.bones, 'L');
    const at = wp(arm.root).add(new THREE.Vector3(0.1, -0.15, 0.35));
    const axis = new THREE.Vector3(-1, 0, 0), knuckle = new THREE.Vector3(0, 0.6, 0.8).normalize();
    const miss = placeHand(arm, frame, at, axis, knuckle, wp(arm.root).add(new THREE.Vector3(0.6, -0.6, -0.2)));
    expect(miss).toBeLessThan(1e-3);
    const q = arm.end.getWorldQuaternion(new THREE.Quaternion());
    // the fist lies along the bar, unless that bends the wrist past its cap (then the cap holds)
    const along = frame.axis.clone().applyQuaternion(q).dot(axis) > 0.999;
    expect(along || wristBend(arm, frame).bend > WRIST_MAX - 0.5).toBe(true);
  });

  it('turns the forearm for the hand and caps the wrist bend, the palm still on the point', () => {
    const sk = buildSkeleton(syntheticRig());
    const { arm } = limbs(sk.bones, 'R');
    const frame = gripFrame(sk.bones, 'R');
    const at = wp(arm.root).add(new THREE.Vector3(-0.1, -0.1, 0.4));
    // the knuckles straight back toward the shoulder and the fist rolled over: far past what a wrist bends
    const miss = placeHand(arm, frame, at, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), wp(arm.root).add(new THREE.Vector3(-0.6, -0.6, -0.2)));
    expect(miss).toBeLessThan(1e-3);
    const w = wristBend(arm, frame);
    expect(w.twist).toBeLessThan(1);
    expect(w.bend).toBeLessThan(WRIST_MAX + 3);
  });

  it('a zero knuckle keeps the wrist straight (a punch)', () => {
    const sk = buildSkeleton(syntheticRig());
    const { arm } = limbs(sk.bones, 'L');
    const frame = gripFrame(sk.bones, 'L');
    const at = wp(arm.root).add(new THREE.Vector3(0.05, 0.05, 0.42));
    const miss = placeHand(arm, frame, at, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(), wp(arm.root).add(new THREE.Vector3(0.4, -1, 0)));
    expect(miss).toBeLessThan(1e-3);
    expect(wristBend(arm, frame).bend).toBeLessThan(3);
    // rolled about the forearm so the fist lies as near the asked axis as it can
    const fore = wp(arm.end).sub(wp(arm.mid)).normalize();
    const across = (v: THREE.Vector3) => v.sub(fore.clone().multiplyScalar(v.dot(fore))).normalize();
    const fist = frame.axis.clone().applyQuaternion(arm.end.getWorldQuaternion(new THREE.Quaternion()));
    expect(across(fist).dot(across(new THREE.Vector3(-1, 0, 0)))).toBeGreaterThan(0.99);
  });

  it('places the ball of a foot on a peg', () => {
    const sk = buildSkeleton(syntheticRig());
    const { leg } = limbs(sk.bones, 'R');
    const ff = footFrame(sk.bones, 'R');
    const at = wp(leg.root).add(new THREE.Vector3(-0.05, -0.55, 0.35));
    const miss = placeFoot(leg, ff, at, new THREE.Vector3(0, -0.2, 1), wp(leg.root).add(new THREE.Vector3(0, 0.3, 1)));
    expect(miss).toBeLessThan(1e-3);
    const ball = wp(sk.bones['R Toe0']);
    expect(ball.distanceTo(at)).toBeLessThan(1e-3);
    expect(ball.sub(wp(leg.end)).normalize().dot(new THREE.Vector3(0, -0.2, 1).normalize())).toBeGreaterThan(0.999);
  });

  it('a grip frame is orthonormal with the palm on the thumb side', () => {
    const sk = buildSkeleton(syntheticRig());
    for (const s of ['L', 'R'] as const) {
      const f = gripFrame(sk.bones, s);
      expect(Math.abs(f.axis.length() - 1)).toBeLessThan(1e-6);
      expect(Math.abs(f.axis.dot(f.knuckle))).toBeLessThan(1e-6);
      const p = (n: string) => sk.bones[`${s} ${n}`].position;
      const inFront = f.palm.clone().sub(p('Finger1').clone().add(p('Finger3')).multiplyScalar(0.5 * 0.85));
      expect(inFront.dot(p('Finger0'))).toBeGreaterThan(0);
      expect(f.axis.dot(p('Finger1').clone().sub(p('Finger3')))).toBeGreaterThan(0); // little finger to index
    }
  });
});
