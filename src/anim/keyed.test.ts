import { describe, expect, it } from 'bun:test';
import { compile, mirrorClip, sampleChannel, sampleClip, type KeyedClip, type Mask } from './keyed';
import { buildSkeleton, UPPER, LOWER, type Q4 } from './rig';
import { KEYED_CLIPS } from './clips';
import { syntheticRig } from './fixtures/rig';
import * as THREE from 'three';
import { applySampled } from './measure';

const maskOf = (m: Mask) => (m === 'upper' ? UPPER : m === 'lower' ? LOWER : null);

describe('channel interpolation', () => {
  const pts = [{ t: 0, v: [0], ease: 'smooth' as const }, { t: 1, v: [10], ease: 'smooth' as const }, { t: 2, v: [0], ease: 'smooth' as const }];
  it('passes through every key and holds outside', () => {
    expect(sampleChannel(pts, 0)[0]).toBe(0);
    expect(sampleChannel(pts, 1)[0]).toBeCloseTo(10, 9);
    expect(sampleChannel(pts, -1)[0]).toBe(0);
    expect(sampleChannel(pts, 3)[0]).toBe(0);
  });
  it('eases: hold keeps the previous key, linear is a straight line', () => {
    expect(sampleChannel([pts[0], { ...pts[1], ease: 'hold' }], 0.9)[0]).toBe(0);
    expect(sampleChannel([pts[0], { ...pts[1], ease: 'linear' }], 0.25)[0]).toBeCloseTo(2.5, 9);
  });
  it('a loop is smooth across its seam', () => {
    const d = 2, e = 1e-4;
    const loopPts = [{ t: 0, v: [0], ease: 'smooth' as const }, { t: 0.5, v: [1], ease: 'smooth' as const }, { t: 1.5, v: [-1], ease: 'smooth' as const }, { t: 2, v: [0], ease: 'smooth' as const }];
    const slopeEnd = (sampleChannel(loopPts, d, true, d)[0] - sampleChannel(loopPts, d - e, true, d)[0]) / e;
    const slopeStart = (sampleChannel(loopPts, e, true, d)[0] - sampleChannel(loopPts, 0, true, d)[0]) / e;
    expect(Math.abs(slopeEnd - slopeStart)).toBeLessThan(0.05);
  });
});

describe('compile', () => {
  it('starts a channel first keyed later from its base, or from rest', () => {
    const clip: KeyedClip = { name: 't', duration: 1, base: { twist: { Head: 30 } }, keys: [{ t: 0.5, twist: { Head: 60 }, turn: { Spine1: [10, 0, 0] } }] };
    const c = compile(clip, 1);
    expect(c.ch.get('twist|Head')![0]).toMatchObject({ t: 0, v: [30] });
    expect(c.ch.get('turn|Spine1')![0]).toMatchObject({ t: 0, v: [0, 0, 0] });
  });
  it('resolves relative heights against the standing height', () => {
    const c = compile({ name: 't', duration: 1, keys: [{ t: 0, height: -0.4 }, { t: 1, height: 0.2 }] }, 1);
    expect(c.ch.get('height|Pelvis')!.map((p) => p.v[0])).toEqual([0.6, 0.2]);
  });
});

describe('mirroring', () => {
  it('mirroring twice gives the clip back', () => {
    for (const c of KEYED_CLIPS) {
      const back = mirrorClip(mirrorClip(c, 'x'), c.name);
      expect(JSON.parse(JSON.stringify(back.keys))).toEqual(JSON.parse(JSON.stringify(c.keys)));
    }
  });
  it('swaps sides and flips X', () => {
    const m = mirrorClip({ name: 'a', duration: 1, keys: [{ t: 0, aim: { 'L UpperArm': [0.5, -0.8, 0.1] }, curl: { L: 1, R: 0 }, twist: { 'L Forearm': 20 } }] }, 'b');
    expect(m.keys[0].aim).toEqual({ 'R UpperArm': [-0.5, -0.8, 0.1] });
    expect(m.keys[0].curl).toEqual({ L: 0, R: 1 });
    expect(m.keys[0].twist).toEqual({ 'R Forearm': -20 });
  });
});

describe('every hand-keyed clip samples cleanly on both rigs', () => {
  for (const g of ['F', 'M'] as const) {
    const sk = buildSkeleton(syntheticRig(g));
    for (const clip of KEYED_CLIPS)
      it(`${clip.name} (${g})`, () => {
        const s = sampleClip(sk, clip, 30, maskOf);
        expect(s.times.length).toBeGreaterThanOrEqual(2);
        expect(s.times[s.times.length - 1]).toBeCloseTo(clip.duration, 6);
        for (const r of Object.values(s.rot)) {
          for (let i = 0; i < r.length; i += 4) {
            const q = r.slice(i, i + 4) as Q4;
            expect(q.every(Number.isFinite)).toBe(true);
            expect(Math.abs(Math.hypot(...q) - 1)).toBeLessThan(1e-5);
            if (i) expect(q[0] * r[i - 4] + q[1] * r[i - 3] + q[2] * r[i - 2] + q[3] * r[i - 1]).toBeGreaterThanOrEqual(0);
          }
        }
        if (clip.mask === 'upper') expect(Object.keys(s.rot).every((b) => UPPER.has(b))).toBe(true);
        for (const e of clip.events ?? []) expect(e.t).toBeLessThanOrEqual(clip.duration);
      });
  }
});

describe('feet on the floor', () => {
  const sk = buildSkeleton(syntheticRig('M'));
  const ballY = () => Math.min(sk.bones['L Toe0'].getWorldPosition(new THREE.Vector3()).y, sk.bones['R Toe0'].getWorldPosition(new THREE.Vector3()).y);
  applySampled(sk, { name: 'rest', duration: 0, fps: 30, times: [0], rot: {} }, 0);
  const floor = ballY();
  const lowest = (s: ReturnType<typeof sampleClip>) => Math.min(...s.times.map((_, i) => (applySampled(sk, s, i), ballY())));
  // straight legs and the hips dropped 12 cm: without the floor pass both feet would go about 12 cm through it
  const squat: KeyedClip = { name: 'sink', duration: 1, keys: [{ t: 0 }, { t: 1, height: -0.12, aim: { 'L Thigh': [0, -1, 0], 'R Thigh': [0, -1, 0], 'L Calf': [0, -1, 0], 'R Calf': [0, -1, 0] } }] };
  it('bends the knees instead of pushing a foot through', () => {
    expect(floor - lowest(sampleClip(sk, squat, 30, maskOf))).toBeLessThan(0.001);
  });
  it('leaves clips that ask for no floor alone', () => {
    expect(floor - lowest(sampleClip(sk, { ...squat, floor: false }, 30, maskOf))).toBeGreaterThan(0.05);
  });
});
