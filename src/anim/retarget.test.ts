import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { retarget, type SourceClip, type SourceRig } from './retarget';
import { buildSkeleton, BONES } from './rig';
import { syntheticRig } from './fixtures/rig';

// The source is the synthetic rig itself under UE-style names, so a retarget must hand back what the source does.
const fox = syntheticRig('F');
const ue = (b: string) => b.replace(/^([LR]) (.*)$/, (_, s, n) => `${n.toLowerCase()}_${s.toLowerCase()}`).toLowerCase();
const source: SourceRig = { joints: fox.joints.map((j) => ({ name: ue(j.name), parent: j.parent && ue(j.parent), t: j.t, r: j.r, s: j.s })) };
const map = Object.fromEntries(BONES.map((b) => [b, ue(b)]));

function clipOf(frames: number, rot: Record<string, (f: number) => THREE.Quaternion>, hips?: (f: number) => [number, number, number]): SourceClip {
  const out: Record<string, number[]> = {};
  for (const [b, q] of Object.entries(rot)) out[ue(b)] = Array.from({ length: frames }, (_, f) => q(f).toArray()).flat();
  return { name: 'test', fps: 30, frames, rot: out, hips: hips && Array.from({ length: frames }, (_, f) => hips(f)).flat() };
}

describe('retarget', () => {
  it('reproduces a bend on an identical rig', () => {
    const sk = buildSkeleton(fox);
    const bend = (f: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (f / 10) * 1.2);
    const r = retarget(sk, source, clipOf(11, { 'L Forearm': bend }), map, { root: 'inPlace' });
    const got = new THREE.Quaternion().fromArray(r.rot['L Forearm'], 10 * 4);
    expect(got.angleTo(bend(10))).toBeLessThan(0.02);
    const still = new THREE.Quaternion().fromArray(r.rot['R Forearm'], 10 * 4);
    expect(still.angleTo(new THREE.Quaternion())).toBeLessThan(0.02);
  });

  it('takes the drift out of an in-place loop and reports its speed', () => {
    const sk = buildSkeleton(fox);
    const r = retarget(sk, source, clipOf(31, {}, (f) => [0, 1 + 0.02 * Math.sin(f), f * 0.05]), map, { root: 'inPlace' });
    expect(r.speed[2]).toBeCloseTo(1.5, 1); // 1.5 m over 1 s (both rigs are 1 m to the hips)
    const first = r.pelvis!.slice(0, 3), last = r.pelvis!.slice(-3);
    expect(Math.abs(first[2] - last[2])).toBeLessThan(1e-3);
  });

  it('takes a source that lies on its back in centimetres and is twice as tall', () => {
    const sk = buildSkeleton(fox);
    const root = new THREE.Matrix4().makeRotationX(Math.PI / 2).scale(new THREE.Vector3(0.01, 0.01, 0.01));
    const big: SourceRig = { root: root.toArray(), joints: source.joints.map((j) => ({ ...j, t: [j.t[0] * 200, j.t[1] * 200, j.t[2] * 200] })) };
    const bend = (f: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (f / 30) * 1.2);
    const r = retarget(sk, big, clipOf(31, { 'L Forearm': bend }, (f) => [0, 200, f * 10]), map, { root: 'inPlace' });
    expect(new THREE.Quaternion().fromArray(r.rot['L Forearm'], 30 * 4).angleTo(bend(30))).toBeLessThan(0.02);
    expect(r.speed[2]).toBeCloseTo(1.5, 1); // 3 m/s on a source of twice the height
  });

  it('keeps the drift of a knockdown and reports where it ends', () => {
    const sk = buildSkeleton(fox);
    const r = retarget(sk, source, clipOf(31, {}, (f) => [0, 1 - f * 0.02, -f * 0.03]), map, { root: 'keep' });
    // the travel goes to the game (rootMotion); the drop stays in the pelvis, which ends over the spot it started on
    expect(r.rootOffset[2]).toBeCloseTo(-0.9, 2);
    expect(r.rootOffset[1]).toBeCloseTo(0, 6);
    expect(r.rootMotion!.length).toBe(31 * 3);
    const first = r.pelvis!.slice(0, 3), last = r.pelvis!.slice(-3);
    expect(Math.hypot(last[0] - first[0], last[2] - first[2])).toBeLessThan(1e-3);
  });

  it('refuses a source without the required bones', () => {
    const sk = buildSkeleton(fox);
    const partial = { ...map };
    delete partial['L Hand'];
    expect(() => retarget(sk, source, clipOf(2, {}), partial)).toThrow(/L Hand/);
  });
});
