import { describe, expect, it } from 'bun:test';
import type { CoverMap } from './map';
import { covered, maskCover } from './mask';

const map = (): CoverMap => {
  const res = 32, data = new Float32Array(res * res * 4);
  for (let k = 0; k < res * res; k++) data[k * 4 + 1] = 1;
  return { x0: 0, z0: 0, res, texel: 1, data };
};
const density = (m: CoverMap, x: number, z: number) => m.data[(Math.floor(z) * m.res + Math.floor(x)) * 4 + 1];

describe('cover mask', () => {
  it('clears a turned rectangle, a circle and a polygon, with a small edge, and nothing else', () => {
    const m = map();
    maskCover(m, [
      { kind: 'rect', x: 8, z: 8, halfW: 3, halfD: 1, yaw: Math.PI / 2 },
      { kind: 'circle', x: 24, z: 8, r: 2 },
      { kind: 'poly', pts: [[4, 20], [12, 20], [8, 28]] },
    ]);
    expect([density(m, 8, 10), density(m, 10, 8)]).toEqual([0, 1]); // turned a quarter: long along z
    expect([density(m, 24, 9), density(m, 24, 12)]).toEqual([0, 1]);
    expect([density(m, 8, 22), density(m, 4, 27)]).toEqual([0, 1]);
    expect(density(m, 16, 16)).toBe(1);
  });
  it('counts the edge as covered', () => {
    expect(covered({ kind: 'circle', x: 0, z: 0, r: 1 }, 1.2, 0)).toBe(true);
    expect(covered({ kind: 'circle', x: 0, z: 0, r: 1 }, 1.5, 0)).toBe(false);
  });
});
