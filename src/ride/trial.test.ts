// Every guest bike on the game's own simulation (Rapier): it stands, pulls away, turns, brakes and stops as its profile says.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import manifestJson from '../../data/traits/manifest.json';
import { guestBikes, variantOf, type BikeEntry } from './bikes';
import { feelOf } from './feels';
import { redtail } from '../engine/county/redtail';
import { fineGround } from '../engine/county/mesh';
import { G, rad, yawOf } from './math';
import { FACETS } from './session';
import { flatChunks, plain, simulation, Trial } from './trial';

const bikes = guestBikes(manifestJson as unknown as { bikes: Record<string, BikeEntry> })
  .flatMap((b) => (b.variants ? (['base', 'traited'] as const) : (['base'] as const)).map((v) => ({ name: `${b.name} (${v})`, bike: b, ride: variantOf(b, v).ride })));

it('a fox put on its feet beside any road starts above the solid ground', () => {
  const world = redtail(), memo = new Map<number, number>();
  let worst = 0;
  for (const r of world.roads) for (let i = 1; i < r.pts.length - 1; i += 8) {
    if (r.bridge[i]) continue;
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az) || 1;
    for (const side of [1, -1]) for (const out of [3, 5, 8, 11, 14]) {
      const d = (r.width / 2 + out) * side, x = r.pts[i][0] + ((bz - az) / L) * d, z = r.pts[i][1] - ((bx - ax) / L) * d;
      if (!world.ground(x, z).road) worst = Math.max(worst, fineGround(world, memo, x, z) - world.height(x, z));
    }
  }
  expect(worst).toBeLessThan(FACETS);
});

describe('on loose ground', () => {
  for (const surface of ['gravel', 'grass', 'sand']) it(`every bike keeps its line at full throttle on ${surface}, near enough to steer`, async () => {
    const back = plain(surface, false);
    try {
      for (const { bike, ride } of bikes) {
        const sim = await simulation();
        flatChunks(sim.physics, 4);
        const t = new Trial(sim, bike, ride);
        t.run(1);
        t.run(9, { throttle: 1 }, (r) => {
          expect(Math.abs(yawOf(r.pose.q))).toBeLessThan(rad(20));
          expect(Math.abs(r.side)).toBeLessThan(0.6);
        });
        expect(t.now.v).toBeGreaterThan(Math.min(ride.topSpeedKmh / 3.6, 12) * 0.6);
      }
    } finally { back(); }
  });
});

describe('on the real physics', () => {
  let back = () => {};
  beforeEach(() => { back = plain('asphalt'); });
  afterEach(() => back());

  for (const { name, bike, ride } of bikes) {
    const top = ride.topSpeedKmh / 3.6, feel = feelOf(bike.id, ride.class), cruise = Math.min(12, top * 0.85);
    const start = async () => {
      const sim = await simulation();
      flatChunks(sim.physics, 3);
      const t = new Trial(sim, bike, ride);
      t.run(1.5);
      return t;
    };
    it(`${name} stands still and upright`, async () => {
      const t = await start(), from = t.now.pose.p;
      t.run(3, {}, (r) => { expect(Math.abs(r.roll)).toBeLessThan(rad(1)); });
      expect(Math.abs(t.now.pose.p[1])).toBeLessThan(0.05);
      expect(Math.hypot(t.now.pose.p[0] - from[0], t.now.pose.p[2] - from[2])).toBeLessThan(0.05);
      expect(t.impacts.length).toBe(0);
    });
    it(`${name} pulls away straight, boost and all, then brakes to a stop`, async () => {
      const t = await start(), x = t.now.pose.p[0];
      const upright = (r: typeof t.now) => {
        expect(Math.abs(r.roll)).toBeLessThan(rad(3));
        expect(Math.abs(r.pitch)).toBeLessThan(rad(9));
        expect(Math.abs(r.pose.p[1])).toBeLessThan(0.25);
      };
      expect(t.run(12, { throttle: 1, boost: true }, (r) => { upright(r); return r.v >= cruise; })).toBeLessThan(12);
      const v = t.now.v, s = t.run(6, { brake: 1 }, (r) => { upright(r); return r.v < 0.1; });
      expect(v / s).toBeGreaterThan(feel.brake * 0.75);
      expect(v / s).toBeLessThan(feel.brake * 1.3);
      t.run(1, { brake: 1 });
      expect(Math.abs(t.now.v)).toBeLessThan(0.05);
      expect(Math.abs(t.now.pose.p[0] - x)).toBeLessThan(0.3);
    });
    it(`${name} holds its own lean limit at full lock, both ways`, async () => {
      for (const side of [1, -1]) {
        const t = await start();
        t.run(12, { throttle: 1 }, (r) => r.v >= cruise);
        let turn = 0, v = 0, n = 0;
        t.run(4, { steer: side, throttle: 0.4 }, (r, s) => {
          // it gives a little as it tips in, then the lean is all in the drawing
          expect(Math.abs(r.roll)).toBeLessThan(rad(s > 2 ? 2 : 8));
          if (s > 2) { turn += r.turn; v += r.v; n++; }
        });
        const g = Math.abs((v / n) * (turn / n)) / G;
        expect(Math.sign(turn)).toBe(side);
        expect(g).toBeGreaterThan(0.3);
        // a hover bike has no tyres to hold: how hard it comes round is the physics' own
        if (!ride.hover) expect(g).toBeLessThan(Math.tan(feel.maxLean) * 1.15);
      }
    });
  }
});
