import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { foxFromRig } from './headless';
import { TailSpring } from './secondary';
import { syntheticRig } from './fixtures/rig';

/** The tail's first bone after each frame, its pose put back to rest before each (as the animator does). */
function swing(frames: number, move: (fox: THREE.Object3D, i: number) => number, tail?: (t: TailSpring, i: number) => void) {
  const { fox, sk } = foxFromRig(syntheticRig());
  const t = new TailSpring(sk.bones, fox), out: number[] = [];
  for (let i = 0; i < frames; i++) {
    const dt = move(fox, i);
    for (const b in sk.rest) sk.bones[b].quaternion.copy(sk.rest[b]);
    fox.updateMatrixWorld(true);
    tail?.(t, i);
    t.update(dt);
    out.push(sk.bones.Tail.quaternion.angleTo(sk.rest.Tail));
  }
  return out;
}

describe('the tail', () => {
  it('swings the same through a turn past half a circle as through any other', () => {
    const turn = (from: number) => swing(40, (fox, i) => { fox.rotation.y = from + i * 0.03; return 1 / 30; });
    const a = turn(0), b = turn(Math.PI - 0.6);
    expect(Math.max(...a)).toBeGreaterThan(0.01);
    a.forEach((x, i) => expect(b[i]).toBeCloseTo(x, 5));
  });
  it('hangs still at a steady speed, however uneven the frames', () => {
    const got = swing(60, (fox, i) => { const dt = i % 3 ? 0.016 : 0.12; fox.position.z += 20 * dt; return dt; });
    expect(Math.max(...got)).toBeLessThan(1e-4);
  });
  it('forgets everything on reset()', () => {
    const got = swing(20, (fox, i) => { fox.rotation.y += i < 15 ? 0.1 : 0; return 1 / 30; }, (t, i) => { if (i === 15) t.reset(); });
    expect(got[14]).toBeGreaterThan(0.01);
    expect(Math.max(...got.slice(15))).toBeLessThan(1e-4);
  });
  it('keeps its swing through a frame of no time', () => {
    const got = swing(20, (fox, i) => { if (i === 15) return 0; fox.rotation.y += 0.1; return 1 / 30; });
    expect(got[15]).toBeCloseTo(got[14], 6);
  });
});
