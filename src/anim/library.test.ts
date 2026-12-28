import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { prepareClip } from './library';

describe('prepareClip', () => {
  it('making one clip additive leaves a clip that shares its track arrays alone', () => {
    // the bake dedups accessors: two clips holding the same constant rest pelvis read one array
    const times = new Float32Array([0, 1]), rest = new Float32Array([0.707, 0.707, 0, 0, 0.707, 0.707, 0, 0]);
    const ride = new THREE.AnimationClip('ride_scooter', 1, [new THREE.QuaternionKeyframeTrack('Pelvis.quaternion', times, rest)]);
    const lean = new THREE.AnimationClip('ride_lean_L', 1, [new THREE.QuaternionKeyframeTrack('Pelvis.quaternion', times, rest)]);
    const delta = prepareClip(lean, { additive: true });
    expect(Array.from(delta.tracks[0].values.slice(0, 4)).map((v) => +v.toFixed(3))).toEqual([0, 0, 0, 1]);
    expect(Array.from(prepareClip(ride, { additive: false }).tracks[0].values.slice(0, 4)).map((v) => +v.toFixed(3))).toEqual([0.707, 0.707, 0, 0]);
  });
});
