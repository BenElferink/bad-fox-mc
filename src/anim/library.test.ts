import { afterEach, describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createAnimLibrary, prepareClip, type AnimManifest } from './library';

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

describe('createAnimLibrary', () => {
  const manifest = (base: string, url: string): AnimManifest => ({
    version: 1, base, fps: 30, weapons: {}, sets: { core: { F: { url, bytes: 1 } } },
    clips: { idle: { set: 'core', duration: 1, loop: true, mask: 'full', additive: false, source: 'keyed' } },
  });
  const real = GLTFLoader.prototype.loadAsync;
  afterEach(() => { GLTFLoader.prototype.loadAsync = real; });
  /** stands in for the download: fails the first `bad` times */
  const serve = (bad = 0) => {
    const asked: string[] = [];
    GLTFLoader.prototype.loadAsync = (async (url: string) => {
      asked.push(url);
      if (asked.length <= bad) throw new Error('offline');
      return { animations: [new THREE.AnimationClip('idle', 1, [])] };
    }) as unknown as typeof real;
    return asked;
  };
  const OURS = 'https://blob.example/anim/core_F.1.glb';

  it('takes clips only over https and only from its own library', async () => {
    const asked = serve();
    expect(() => createAnimLibrary(manifest('http://blob.example/', OURS))).toThrow(/https/);
    await expect(createAnimLibrary(manifest('https://blob.example/', 'https://else.example/core_F.1.glb')).preload(['core'], 'F')).rejects.toThrow(/library/);
    expect(asked).toEqual([]);
  });
  it('loads a set once, however many foxes ask for it', async () => {
    const asked = serve(), lib = createAnimLibrary(manifest('https://blob.example/', OURS));
    expect(lib.get('idle', 'F')).toBeNull();
    await Promise.all([lib.preload(['core'], 'F'), lib.preload(['core'], 'F')]);
    expect(asked).toEqual([OURS]);
    expect(lib.get('idle', 'F')?.name).toBe('idle');
    expect(lib.get('idle', 'M')).toBeNull();
  });
  it('tries again after a failed download', async () => {
    const asked = serve(1), lib = createAnimLibrary(manifest('https://blob.example/', OURS));
    await expect(lib.preload(['core'], 'F')).rejects.toThrow(/offline/);
    await lib.preload(['core'], 'F');
    expect(asked.length).toBe(2);
    expect(lib.get('idle', 'F')).not.toBeNull();
  });
});
