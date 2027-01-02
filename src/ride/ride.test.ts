import { describe, expect, it } from 'bun:test';
import manifestJson from '../../data/traits/manifest.json';
import surfacesJson from '../../data/surfaces.json';
import type { SurfaceSpec } from '../engine/county/types';
import { BOOST, type Impact, type Vec3 } from '../engine/physics/protocol';
import { measure, Plain, type Measure } from './bench';
import { guestBikes, otherVariant, variantOf, vehicleSpec, type BikeEntry, type GuestBike } from './bikes';
import { ChaseCamera, type ChaseInput, type ChaseWorld } from './camera';
import { CrashJudge, foxShare, struckBy, throwOff } from './crash';
import { BikeFeel, HANDS_OFF, looseness } from './feel';
import { FEELS, feelOf } from './feels';
import { Approach, OnFoot, standSpot, walk, type Stride, type Walker } from './foot';
import { listen, RideInput, stick, type PadLike } from './input';
import { RIDES } from './rides';
import { ahead, G, rad, rotate, yawOf, yawQuat } from './math';
import { ON_FOOT, stepRider, type RiderSense, type RiderState } from './rider';

const bikes = guestBikes(manifestJson as unknown as { bikes: Record<string, BikeEntry> });
const surfaces = surfacesJson.surfaces as unknown as Record<string, SurfaceSpec>;
const bike = (id: string): GuestBike => bikes.find((b) => b.id === id)!;
const measured = new Map<string, Measure>(bikes.map((b) => [b.id, measure(b, b.ride, surfaces)]));
const m = (id: string) => measured.get(id)!;
const DT = 1 / 60;

describe('ride profile to vehicle', () => {
  it('covers the 11 guest bikes, and every class has a feel', () => {
    expect(bikes.length).toBe(11);
    for (const b of bikes) expect(FEELS[b.ride.class]).toBeDefined();
    expect([...RIDES].sort()).toEqual(bikes.map((b) => b.id).sort()); // what /play offers
  });
  it('keeps the profile: accel, top speed in m/s, handling, off-road grip, and the rider aboard', () => {
    const s = vehicleSpec(bike('ninja'), bike('ninja').ride);
    expect(s.engine.accel).toBe(10.5);
    expect(s.engine.topSpeed).toBeCloseTo(285 / 3.6, 5);
    expect(s.handling).toBe(9);
    expect(s.offroadGrip).toBe(0.1);
    expect(s.mass).toBe(195 + 60);
  });
  it('wheels come from the rig: the front steers, the back drives', () => {
    for (const b of bikes.filter((b) => !b.ride.hover)) {
      const s = vehicleSpec(b, b.ride), [front, rear] = s.wheels;
      expect(s.wheels.length).toBe(2);
      expect(front.steered && !front.driven && rear.driven && !rear.steered).toBe(true);
      expect(front.center[2]).toBeGreaterThan(rear.center[2]);
      expect(front.radius).toBe(b.rig.wheels.front!.radius);
      expect(s.lean).toBe(true);
    }
  });
  it('the Hover Bike has no wheels, and its limits are in radians', () => {
    const s = vehicleSpec(bike('hover_bike'), bike('hover_bike').ride);
    expect(s.wheels).toEqual([]);
    expect(s.lean).toBe(false);
    expect(s.hover!.height).toBe(0.45);
    expect(s.hover!.maxRoll).toBeCloseTo(rad(35), 6);
  });
  it('the body clears the ground, and every bike rests at half its travel, where the physics hangs its hubs', () => {
    for (const b of bikes) {
      const s = vehicleSpec(b, b.ride), box = s.body;
      if (box.kind !== 'box') throw new Error('expected a box');
      expect(box.at![1] - box.half[1]).toBeGreaterThan(0.1);
      if (s.hover) continue;
      const sag = G / (s.suspension.stiffness * 2); // two wheels share the weight
      expect(sag).toBeCloseTo(s.suspension.travel / 2, 6);
    }
  });
});

describe('the Champ', () => {
  it('is the only bike that toggles, and its traits make it a faster, heavier, clumsier bicycle', () => {
    for (const b of bikes) expect(otherVariant(b, 'base')).toBe(b.id === 'champ' ? 'traited' : null);
    const champ = bike('champ'), base = vehicleSpec(champ, variantOf(champ, 'base').ride), traited = vehicleSpec(champ, variantOf(champ, 'traited').ride);
    expect(otherVariant(champ, 'traited')).toBe('base');
    expect(traited.engine.topSpeed).toBeGreaterThan(base.engine.topSpeed);
    expect(traited.mass).toBeGreaterThan(base.mass);
    expect(traited.steerMax).toBeLessThan(base.steerMax);
    expect(traited.wheels).toEqual(base.wheels);
  });
  it('a bike without variants rides as itself', () => {
    expect(variantOf(bike('hog'), 'traited').full).toBe(bike('hog').full);
  });
});

describe('every bike feels different', () => {
  // everything but speed: two bikes that differ only in pace would score 0 here
  const FEEL: (keyof Measure)[] = ['roll', 'tip', 'lean', 'wheelie', 'dive', 'slideRoad', 'slideDirt', 'shake', 'wander', 'pulse'];
  it('no two are close on the ten things that are not speed', () => {
    const range = FEEL.map((k) => { const v = bikes.map((b) => m(b.id)[k]); return Math.max(...v) - Math.min(...v); });
    const close: string[] = [];
    bikes.forEach((a, i) => bikes.slice(i + 1).forEach((b) => {
      const d = Math.hypot(...FEEL.map((k, n) => (m(a.id)[k] - m(b.id)[k]) / (range[n] || 1)));
      if (d < 0.45) close.push(`${a.id} and ${b.id}: ${d.toFixed(2)}`);
    }));
    expect(close).toEqual([]);
  });
  it('the measurements are sane for all of them', () => {
    for (const b of bikes) {
      const x = m(b.id);
      for (const v of Object.values(x)) expect(Number.isFinite(v)).toBe(true);
      expect(x.launch).toBeLessThan(12);
      expect(x.stop).toBeLessThan(25);
    }
  });
  it('the Dirt Bike lifts its front off the line; the Hog, the Chopper and the Vespa never do', () => {
    expect(m('dirt_bike').wheelie).toBeGreaterThan(0.2);
    for (const id of ['hog', 'chopper', 'lowrider', 'vespa', 'tron', 'hover_bike']) expect(m(id).wheelie).toBeLessThan(0.02);
  });
  it('the Ninja leans furthest, the Lowrider scrapes first, and the Tron corners nearly flat', () => {
    const wheeled = bikes.filter((b) => !b.ride.hover).map((b) => b.id);
    expect(Math.max(...wheeled.map((id) => m(id).lean))).toBe(m('ninja').lean);
    expect(m('lowrider').lean).toBeLessThan(m('chopper').lean);
    expect(m('tron').lean).toBeLessThan(m('ninja').lean / 2);
  });
  it('the Chopper takes its time to tip in; the Champ flicks', () => {
    expect(m('chopper').tip).toBeGreaterThan(m('champ').tip * 1.8);
  });
  it('the Scrambler backs into corners, the Dirt Bike slides on dirt, and the Tron never steps out', () => {
    expect(m('scrambler').slideRoad).toBeGreaterThan(m('ninja').slideRoad * 2);
    expect(Math.max(...bikes.map((b) => m(b.id).slideDirt))).toBe(m('dirt_bike').slideDirt);
    expect(m('tron').slideRoad + m('tron').slideDirt).toBe(0);
  });
  it('loose ground pushes the Ninja about and leaves the Dirt Bike alone; the Hover Bike does not feel it', () => {
    expect(m('ninja').wander).toBeGreaterThan(m('dirt_bike').wander * 5);
    expect(m('hover_bike').shake).toBeLessThan(0.002);
  });
  it('steam and pedals come in pulses, and the Steampunk rolls on where the Tron stops', () => {
    expect(m('steampunk').pulse).toBeGreaterThan(0.1);
    expect(m('champ').pulse).toBeGreaterThan(0.1);
    // the average is the bike's own acceleration: at full throttle the bicycle climbs a 14% dirt track, the county's steepest
    const p = new Plain(bike('champ'), bike('champ').ride, surfaces, 'dirt', 2);
    let sum = 0, n = 0;
    p.run(10, { throttle: 1 }, ({ input }) => { p.speed = 2; sum += input.throttle * (input.boost ? BOOST : 1); n++; });
    expect((sum / n) * bike('champ').ride.accel).toBeGreaterThan(G * (0.14 + surfaces.dirt.rolling));
    expect(m('ninja').pulse).toBeLessThan(0.01);
    expect(m('steampunk').roll).toBeGreaterThan(m('tron').roll * 1.2);
  });
});

describe('the feel', () => {
  it('reads how loose the ground is from the surface table', () => {
    for (const s of ['asphalt', 'concrete', 'planks', 'steel_deck']) expect(looseness(surfaces[s])).toBe(0);
    for (const s of ['sand', 'grass', 'marsh_mud', 'ballast']) expect(looseness(surfaces[s])).toBe(1);
    expect(looseness(surfaces.gravel)).toBeGreaterThan(looseness(surfaces.cobbles));
  });
  it('runs wide instead of leaning past its limit, without hunting', () => {
    for (const b of bikes.filter((b) => !b.ride.hover)) {
      const p = new Plain(b, b.ride, surfaces, 'asphalt', Math.min(20, b.ride.topSpeedKmh / 4));
      const leans: number[] = [];
      p.run(5, { steer: 1, throttle: 0.6 }, (_f, t) => { if (t > 2.5) leans.push(Math.abs(p.lean)); });
      expect(Math.max(...leans)).toBeLessThan(feelOf(b.id, b.ride.class).maxLean + rad(4));
      // and it settles there: no hunting in and out of a long corner
      expect(Math.max(...leans) - Math.min(...leans)).toBeLessThan(rad(4));
    }
  });
  it('boost pushes every bike past its full throttle, by its own measure, and never past what the physics knows', () => {
    for (const b of bikes) {
      const f = feelOf(b.id, b.ride.class), p = new Plain(b, b.ride, surfaces, 'asphalt', 3);
      expect(f.boost.push).toBeGreaterThan(1);
      expect(f.boost.push).toBeLessThanOrEqual(BOOST);
      let most = 0;
      p.run(3, { throttle: 1, boost: true }, ({ input }) => {
        expect(input.throttle).toBeLessThanOrEqual(1);
        most = Math.max(most, input.throttle * (input.boost ? BOOST : 1));
      });
      expect(most).toBeGreaterThan(1);
      // a stroke of the pedals or a piston goes over its average by half its depth
      expect(most).toBeLessThanOrEqual(f.boost.push * (1 + (f.surge?.depth ?? 0) / 2) + 1e-9);
      expect(m(b.id).boost).toBeGreaterThan(0.3);
      // it needs the throttle, and the brake ends it
      p.run(1, { boost: true });
      expect(p.frame.input.boost).toBe(false);
      p.run(1, { throttle: 1, boost: true, brake: 1 });
      expect(p.frame.input.boost).toBe(false);
    }
  });
  it('the Hover Bike banks into its turns, by itself: the physics keeps it level', () => {
    const b = bike('hover_bike'), spec = vehicleSpec(b, b.ride), feel = new BikeFeel(feelOf(b.id, b.ride.class), spec, surfaces);
    let lean = 0;
    for (let i = 0; i < 120; i++) lean = feel.step({ ...HANDS_OFF, throttle: 0.5 }, { speed: 15, steer: 0.2, lean: 0, airborne: false, rough: 0 }, [], DT).body.lean;
    expect(lean).toBeGreaterThan(0.2);
    expect(lean).toBeLessThanOrEqual(spec.hover!.maxRoll);
  });
  it('mirrors left and right', () => {
    const l = new Plain(bike('scrambler'), bike('scrambler').ride, surfaces, 'asphalt', 12), r = new Plain(bike('scrambler'), bike('scrambler').ride, surfaces, 'asphalt', 12);
    l.run(1.5, { steer: 1, throttle: 0.5 });
    r.run(1.5, { steer: -1, throttle: 0.5 });
    expect(l.frame.body.lean).toBeGreaterThan(0);
    expect(r.frame.body.lean).toBeCloseTo(-l.frame.body.lean, 6);
    expect(r.x).toBeCloseTo(-l.x, 6);
  });
  it('the bars turn into the slide while the bike turns the other way', () => {
    const p = new Plain(bike('dirt_bike'), bike('dirt_bike').ride, surfaces, 'dirt', 12);
    p.run(1.2, { steer: 1, throttle: 1 });
    expect(p.frame.body.yaw).toBeGreaterThan(0.2);
    expect(p.frame.bars).toBeLessThan(p.steer);
  });
  it('lands on its springs: down, then back', () => {
    const p = new Plain(bike('dirt_bike'), bike('dirt_bike').ride, surfaces, 'dirt', 10);
    p.run(0.5, { throttle: 0.5 });
    p.airborne = true;
    p.run(0.8, { throttle: 0.5 });
    p.airborne = false;
    expect(p.step({ throttle: 0.5 }).landed).toBeGreaterThan(3);
    let low = 0;
    p.run(2, { throttle: 0.2 }, (f) => { low = Math.min(low, f.body.heave); });
    expect(low).toBeLessThan(-0.04);
    expect(low).toBeGreaterThan(-0.2);
    expect(Math.abs(p.frame.body.heave)).toBeLessThan(0.02);
  });
  it('comes to nearly the same place at 30, 60 and 144 frames a second', () => {
    const run = (hz: number) => {
      const p = new Plain(bike('hog'), bike('hog').ride, surfaces);
      const s = { speed: 15, steer: 0.1, lean: 0.4, airborne: false, rough: 0 }, w = [{ contact: true, slip: 0, surface: 'asphalt', press: 0 }];
      let f = p.feel.step({ throttle: 1, brake: 0, steer: 1, pull: 0, boost: false }, s, w, 1 / hz);
      for (let i = 1; i < hz / 2; i++) f = p.feel.step({ throttle: 1, brake: 0, steer: 1, pull: 0, boost: false }, s, w, 1 / hz);
      return f;
    };
    const a = run(30), b = run(60), c = run(144);
    for (const f of [a, c]) {
      expect(f.body.lean).toBeCloseTo(b.body.lean, 3);
      expect(f.input.throttle).toBeCloseTo(b.input.throttle, 3);
    }
  });
});

const hit = (impulse: number, normal: Vec3): Impact => ({ id: 1, impulse, normal, point: [0, 0, 0], hit: { kind: 'static', id: 9 } });

describe('crashes', () => {
  const MASS = 250;
  it('a wall at speed throws the rider; a bump shakes the bars; a scrape does nothing', () => {
    expect(new CrashJudge().judge([hit(MASS * 12, [0, 0, -1])], MASS, 0, 1, DT)).toBe('thrown');
    expect(new CrashJudge().judge([hit(MASS * 4, [0, 0, -1])], MASS, 0, 1, DT)).toBe('wobble');
    const j = new CrashJudge();
    for (let i = 0; i < 120; i++) expect(j.judge([hit(60, [1, 0, 0])], MASS, 0, 1, DT)).toBe('none');
  });
  it('adds up a crash spread over a few steps', () => {
    const j = new CrashJudge(), seen = [];
    for (let i = 0; i < 4; i++) seen.push(j.judge([hit(MASS * 3, [0, 0, -1])], MASS, 0, 1, DT));
    expect(seen[0]).not.toBe('thrown');
    expect(seen).toContain('thrown');
  });
  it('a frame that took half a second judges its steps one by one: leaning on a wall is no crash, hitting one in the middle is', () => {
    const push = hit(MASS * 0.9, [0, 0, -1]), wall = hit(MASS * 12, [0, 0, -1]), j = new CrashJudge();
    for (let i = 0; i < 60; i++) expect(j.judge([push], MASS, 0, 1, DT)).not.toBe('thrown');
    expect(j.judge(Array(30).fill(push), MASS, 0, 1, 0.1)).not.toBe('thrown');
    expect(new CrashJudge().judge([...Array(10).fill(push), wall, ...Array(20).fill(push)], MASS, 0, 1, 0.1)).toBe('thrown');
  });
  it('takes less from the side than head on, and more on a tough bike', () => {
    const side = hit(MASS * 6.5, [1, 0, 0]), head = hit(MASS * 6.5, [0, 0, -1]);
    expect(new CrashJudge().judge([side], MASS, 0, 1, DT)).toBe('thrown');
    expect(new CrashJudge().judge([head], MASS, 0, 1, DT)).toBe('wobble');
    expect(new CrashJudge().judge([side], MASS, 0, 1.4, DT)).toBe('wobble');
  });
  it('never throws when it is not armed', () => {
    expect(new CrashJudge().judge([hit(MASS * 50, [0, 0, -1])], MASS, 0, 1, DT, false)).toBe('none');
  });
  it('throws the fox on the way it was going, up, head first, and not into the next district', () => {
    const { velocity, spin } = throwOff([0, 0, 60]);
    expect(velocity[1]).toBeGreaterThan(1.5);
    expect(velocity[2]).toBeGreaterThan(5);
    expect(velocity[2]).toBeLessThanOrEqual(15);
    expect(spin[0]).toBeGreaterThan(0); // +X spin takes the head (+Y) toward +Z
    expect(throwOff([0, 0, 0]).velocity.every(Number.isFinite)).toBe(true);
  });
});

describe('a fox on foot in the way', () => {
  const fox = (impulse: number, normal: Vec3): Impact => ({ ...hit(impulse, normal), hit: { kind: 'walker', id: 9 } });
  it('costs the bike no more speed than a fox weighs, and does not throw its rider', () => {
    expect(foxShare(240)).toBeCloseTo(0.2, 6);
    expect(new CrashJudge().judge([fox(240 * 15, [0, 0, -1])], 240, 0, 1, DT)).not.toBe('thrown');
    expect(new CrashJudge().judge([hit(240 * 15, [0, 0, -1])], 240, 0, 1, DT)).toBe('thrown');
  });
  it('is sent away from what struck it, faster the harder the hit', () => {
    const slow = struckBy(fox(1200, [0, 0, -1])), quick = struckBy(fox(3000, [0, 0, -1]));
    expect(slow[2]).toBeGreaterThan(0);
    expect(quick[2]).toBeGreaterThan(slow[2]);
    expect(struckBy(fox(500, [0, 1, 0])).every(Number.isFinite)).toBe(true);
  });
});

const calm: RiderSense = {
  hop: false, hopHeld: 0, throttle: 0, away: false, speed: 0, near: true, arrived: false, blocked: false, done: false, failed: false,
  verdict: 'none', struck: false, grounded: false, faceDown: false, atRest: false, lost: false,
};
/** runs the states through a list of moments; returns the modes it went through and what it asked for */
function play(from: Partial<RiderState>, moments: [Partial<RiderSense>, number?][]) {
  let s: RiderState = { ...ON_FOOT, ...from };
  const modes: string[] = [], asked: string[] = [];
  for (const [i, dt = DT] of moments) {
    const r = stepRider(s, { ...calm, ...i }, dt);
    s = r.state;
    if (modes[modes.length - 1] !== s.mode) modes.push(s.mode);
    asked.push(...r.effects.map((e) => e.type));
  }
  return { s, modes, asked };
}

describe('the rider', () => {
  it('walks up, hops on, rides, stops and hops off', () => {
    const r = play({}, [[{ hop: true }], [{ arrived: true }], [{ done: true }], [{ speed: 9 }], [{ speed: 9, hop: true }], [{ speed: 6 }], [{ speed: 1 }], [{ done: true }]]);
    expect(r.modes).toEqual(['approach', 'mounting', 'riding', 'stopping', 'dismounting', 'foot']);
    expect(r.asked).toEqual(['approach', 'mount', 'dismount', 'foot']);
  });
  it('needs a bike in reach', () => expect(play({}, [[{ hop: true, near: false }]]).modes).toEqual(['foot']));
  it('the throttle takes back a stop', () => {
    expect(play({ mode: 'riding', seated: 5 }, [[{ hop: true, speed: 15 }], [{ throttle: 1, speed: 14 }]]).modes).toEqual(['stopping', 'riding']);
  });
  it('a menu takes back a stop: it rolls on', () => {
    expect(play({ mode: 'riding', seated: 5 }, [[{ hop: true, speed: 15 }], [{ away: true, speed: 14 }, 1]]).modes).toEqual(['stopping', 'riding']);
  });
  it('holding hop at speed jumps off, by choice', () => {
    const r = play({ mode: 'riding', seated: 5 }, [[{ hop: true, speed: 15 }], [{ hopHeld: 0.5, speed: 14 }]]);
    expect(r.s.mode).toBe('thrown');
    expect(stepRider({ ...ON_FOOT, mode: 'riding', seated: 5 }, { ...calm, hopHeld: 0.5, speed: 14 }, DT).effects).toEqual([{ type: 'throw', chosen: true }]);
  });
  it('is thrown, goes down on the side it lands on, and gets up', () => {
    const r = play({ mode: 'riding', seated: 5 }, [[{ verdict: 'thrown', speed: 15 }], [{}, 0.4], [{ grounded: true, faceDown: true }], [{ atRest: true }], [{ atRest: true }, 1], [{ done: true }]]);
    expect(r.modes).toEqual(['thrown', 'down', 'rising', 'foot']);
    expect(r.s.face).toBe('front');
    expect(r.asked).toEqual(['throw', 'knockdown', 'getup', 'foot']);
  });
  it('is knocked off its feet by a hit, walking about or on the way to a bike, and gets up', () => {
    for (const mode of ['foot', 'approach'] as const) {
      const r = play({ mode }, [[{ struck: true }], [{}, 0.4], [{ grounded: true }], [{ atRest: true }, 1], [{ done: true }]]);
      expect(r.modes).toEqual(['thrown', 'down', 'rising', 'foot']);
      expect(r.asked).toEqual(['struck', 'knockdown', 'getup', 'foot']);
    }
  });
  it('a knock in the first moment on the bike does not throw it', () => {
    expect(play({ mode: 'riding', seated: 0 }, [[{ verdict: 'thrown' }]]).s.mode).toBe('riding');
  });
  it('never gets stuck: in the air, on the ground, or walking to a bike it cannot reach', () => {
    expect(play({ mode: 'thrown' }, [[{}, 5]]).s.mode).toBe('down');
    expect(play({ mode: 'down' }, [[{}, 5]]).s.mode).toBe('rising');
    expect(play({ mode: 'approach' }, [[{}, 6]]).s.mode).toBe('foot');
    expect(play({ mode: 'mounting' }, [[{ failed: true }]]).s.mode).toBe('foot');
    // nor in a hop or a getting up whose animation never says it has ended
    for (const mode of ['mounting', 'dismounting', 'rising'] as const) {
      expect(play({ mode }, [[{}, 5]]).s.mode).toBe(mode);
      expect(play({ mode }, [[{}, 7]]).s.mode).toBe('foot');
    }
  });
  it('put back on the road, it is still riding, or standing by the bike; never in the middle of a hop', () => {
    expect(play({ mode: 'riding', seated: 3 }, [[{ lost: true }]])).toMatchObject({ s: { mode: 'riding' }, asked: ['recover'] });
    expect(play({ mode: 'thrown' }, [[{ lost: true }]])).toMatchObject({ s: { mode: 'foot' }, asked: ['recover'] });
    expect(play({ mode: 'mounting' }, [[{ lost: true }]]).asked).toEqual([]);
  });
});

describe('on foot', () => {
  const dry = () => false;
  /** the physics on an empty plain: it goes where it wants to */
  const moved = (w: Walker, s: Stride): Walker => ({ p: [w.p[0] + s.vx * DT, w.p[1], w.p[2] + s.vz * DT], yaw: s.yaw, pace: s.pace });
  it('walks where the camera looks, and stops at the water', () => {
    let w: Walker = { p: [0, 0, 0], yaw: 0, pace: 0 };
    for (let i = 0; i < 120; i++) w = moved(w, walk(w, { forward: 1, left: 0, run: false }, Math.PI / 2, dry, DT));
    expect(w.p[0]).toBeGreaterThan(2);
    expect(Math.abs(w.p[2])).toBeLessThan(0.5);
    expect(walk(w, { forward: 1, left: 0, run: true }, 0, () => true, DT)).toMatchObject({ vx: 0, vz: 0, pace: 0 });
  });
  it('gets on from where it stands when something keeps it from the spot', () => {
    const at = { p: [0, 0, 0] as Vec3, q: yawQuat(0) }, b = bike('hog'), spot = standSpot(at, b.rig), go = new Approach(), stop = spot.p[0] + 0.4;
    let w: Walker = { p: [stop + 0.8, 0, spot.p[2]], yaw: 0, pace: 0 }, arrived = false, t = 0;
    for (; t < 4 && !arrived; t += DT) { const s = go.step(w, at, b.rig, DT); arrived = s.arrived; w = moved(w, s); w.p[0] = Math.max(stop, w.p[0]); }
    expect(arrived).toBe(true);
    expect(t).toBeLessThan(2.5);
  });
  it('gets to the left side of every bike from anywhere round it, facing the way the bike does', () => {
    const at = { p: [10, 0, -4] as Vec3, q: yawQuat(2.2) };
    for (const b of bikes) for (let a = 0; a < 8; a++) {
      const dir = ahead((a * Math.PI) / 4), go = new Approach(), spot = standSpot(at, b.rig);
      let w: Walker = { p: [at.p[0] + dir[0] * 2, 0, at.p[2] + dir[2] * 2], yaw: a, pace: 0 }, arrived = false;
      for (let t = 0; t < 4 && !arrived; t += DT) { const s = go.step(w, at, b.rig, DT); arrived = s.arrived; w = moved(w, s); }
      expect(arrived).toBe(true);
      expect(Math.hypot(w.p[0] - spot.p[0], w.p[2] - spot.p[2])).toBeLessThan(0.05);
    }
  });
  it('climbs a kerb smoothly, and does not walk on the spot against a wall', () => {
    let p: Vec3 = [0, 0, 0];
    const f = new OnFoot({
      addWalker: () => ({ id: 1, move() {}, pose: () => ({ p, q: [0, 0, 0, 1] }), grounded: () => true, teleport() {} }), remove() {},
    }, p, 0);
    f.take({ vx: 0, vz: 1.7, yaw: 0, pace: 1.7 });
    f.look(DT);
    expect(f.speed).toBe(0);
    p = [0, 0.2, 0.02];
    f.look(DT);
    expect(f.p[1]).toBeLessThan(0.1);
    for (let i = 0; i < 60; i++) f.look(DT);
    expect(f.p[1]).toBeCloseTo(0.2, 3);
  });
});

describe('the chase camera', () => {
  const chase = (o: Partial<ChaseInput> = {}): ChaseInput => ({
    at: [0, 0, 0], yaw: 0, velocity: [0, 0, 0], fast: 0, lean: 0, rough: 0, slide: 0, jolt: 0, look: [0, 0], lookBack: false, near: false, ...o,
  });
  const flat: ChaseWorld = { height: () => 0, clear: 1 };
  const settle = (c: ChaseCamera, i: ChaseInput, world = flat, seconds = 4) => {
    let f = c.step(i, world, DT);
    for (let t = 0; t < seconds; t += DT) f = c.step(i, world, DT);
    return f;
  };
  const back = (f: { pos: Vec3 }) => Math.hypot(f.pos[0], f.pos[2]);

  it('sits behind, and further back and wider with speed', () => {
    const slow = settle(new ChaseCamera(), chase()), fast = settle(new ChaseCamera(), chase({ velocity: [0, 0, 45], fast: 1 }));
    expect(slow.pos[2]).toBeLessThan(-3);
    expect(back(fast)).toBeGreaterThan(back(slow) + 1);
    expect(fast.fov).toBeGreaterThan(slow.fov + 15);
  });
  it('looks into the turn', () => {
    const c = new ChaseCamera();
    let yaw = 0, f = c.step(chase(), flat, DT);
    for (let i = 0; i < 90; i++) { yaw += 0.8 * DT; f = c.step(chase({ yaw, velocity: [Math.sin(yaw) * 15, 0, Math.cos(yaw) * 15] }), flat, DT); }
    // left of straight ahead from the camera
    const toBike = Math.atan2(-f.pos[0], -f.pos[2]), toLook = Math.atan2(f.look[0] - f.pos[0], f.look[2] - f.pos[2]);
    expect(toLook).toBeGreaterThan(toBike);
  });
  it('comes in at once for a wall, and eases back out', () => {
    const c = new ChaseCamera(), open = back(settle(c, chase()));
    const wall = c.step(chase(), { ...flat, clear: 0.4 }, DT);
    expect(back(wall)).toBeLessThan(open * 0.42);
    const after = c.step(chase(), flat, DT);
    expect(back(after)).toBeLessThan(open * 0.5);
    expect(back(settle(c, chase()))).toBeCloseTo(open, 1);
  });
  it('is never under a hill, and sees the bike over its brow', () => {
    const hill = { height: (_x: number, z: number) => (z < -1 ? 3 : 0), clear: 1 };
    const f = settle(new ChaseCamera(), chase({ rough: 1, velocity: [0, 0, 20], fast: 0.4 }), hill);
    expect(f.pos[1]).toBeGreaterThan(3.4);
  });
  it('with reduced motion it neither shakes nor rolls, and widens little', () => {
    const c = new ChaseCamera(true), i = chase({ velocity: [0, 0, 45], fast: 1, rough: 1, slide: 1, lean: 0.8, jolt: 1 });
    const a = settle(c, i), b = c.step(i, flat, DT);
    expect(a.roll).toBe(0);
    expect(b.pos[1]).toBeCloseTo(a.pos[1], 4);
    expect(a.fov).toBeLessThan(64);
  });
});

describe('input', () => {
  const pad = (axes: number[], pressed: Record<number, number> = {}): PadLike => ({
    connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (pressed[i] ?? 0) > 0.1, value: pressed[i] ?? 0 })),
  });
  const hold = (i: RideInput, seconds: number, pads: PadLike[] = []) => {
    let r = i.read(DT, pads);
    for (let t = DT; t < seconds; t += DT) r = i.read(DT, pads);
    return r;
  };
  it('a tap of a key is a nudge; holding it is full lock; left is +', () => {
    const i = new RideInput();
    i.key('KeyA', true);
    expect(i.read(DT).steer).toBeLessThan(0.1);
    expect(hold(i, 0.5).steer).toBe(1);
    i.key('KeyA', false);
    i.key('ArrowRight', true);
    expect(hold(i, 0.5).steer).toBe(-1);
  });
  it('triggers and the stick are as deep as you push them', () => {
    const r = new RideInput().read(DT, [pad([0.5, 0, 0, 0], { 7: 0.6 })]);
    expect(r.throttle).toBe(0.6);
    expect(r.steer).toBeLessThan(0);
    expect(r.steer).toBeGreaterThan(-0.5);
    expect(stick(0.1)).toBe(0);
    expect(stick(-1)).toBe(-1);
  });
  it("takes the HUD's touch controls as they come", () => {
    const i = new RideInput();
    i.touch({ control: 'gas', down: true });
    i.touch({ control: 'l', down: true });
    expect(hold(i, 0.5)).toMatchObject({ throttle: 1, steer: 1 });
    i.touch({ control: 'boost', down: true });
    expect(i.read(DT).boost).toBe(true);
    i.touch({ control: 'boost', down: false });
    expect(i.read(DT).boost).toBe(false);
    i.touch({ control: 'gas', down: false });
    expect(hold(i, 0.5).throttle).toBe(0);
    i.touch({ tap: 'swing' });
    expect(i.read(DT).hop).toBe(false);
    i.touch({ tap: 'hop' });
    expect(i.read(DT).hop).toBe(true);
    expect(i.read(DT).hop).toBe(false);
  });
  it('a press counts once, however long it is held or repeats', () => {
    const i = new RideInput();
    i.key('KeyE', true);
    i.key('KeyE', true, true);
    expect(i.read(DT).hop).toBe(true);
    const r = hold(i, 0.5);
    expect(r.hop).toBe(false);
    expect(r.hopHeld).toBeGreaterThan(0.45);
    const p = new RideInput();
    expect(p.read(DT, [pad([0, 0, 0, 0], { 3: 1 })]).hop).toBe(true);
    expect(p.read(DT, [pad([0, 0, 0, 0], { 3: 1 })]).hop).toBe(false);
  });
  it('lets go of everything when a menu opens', () => {
    const i = new RideInput();
    i.key('KeyW', true);
    hold(i, 0.5);
    i.enabled = false;
    expect(i.read(DT).throttle).toBe(0);
    i.enabled = true;
    expect(i.read(DT).throttle).toBe(0);
    expect(i.key('KeyM', true)).toBe(false); // the HUD's
    expect(i.key('KeyR', true)).toBe(false); // the HUD's too: Rally the crew
  });
  it('back on the road: Backspace, or a tap on the HUD', () => {
    const i = new RideInput();
    i.key('Backspace', true);
    expect(i.read(DT).recover).toBe(true);
    expect(i.read(DT).recover).toBe(false);
    i.touch({ tap: 'recover' });
    expect(i.read(DT)).toMatchObject({ recover: true, hop: false });
    expect(i.read(DT).recover).toBe(false);
  });
  it("a menu takes the controls: nothing is held or pressed until it closes", () => {
    const i = new RideInput(), all = pad([1, 1, 0, 0], { 3: 1, 6: 1, 7: 1, 4: 1 });
    i.touch({ control: 'gas', down: true });
    i.key('KeyS', true);
    hold(i, 0.5);
    i.touch({ menu: true });
    expect(i.enabled).toBe(false);
    i.touch({ control: 'brake', down: true });
    i.touch({ tap: 'hop' });
    i.touch({ tap: 'recover' });
    i.key('KeyE', true);
    expect(hold(i, 0.5, [all])).toEqual({
      throttle: 0, brake: 0, steer: 0, pull: 0, boost: false, hop: false, hopHeld: 0, variant: false, recover: false, look: [0, 0], lookBack: false, away: true,
    });
    i.touch({ menu: false });
    expect(i.enabled).toBe(true);
    expect(hold(i, 0.5)).toMatchObject({ throttle: 0, brake: 0, hop: false, hopHeld: 0, recover: false, away: false });
  });
  it('a button still down when the menu closes does nothing until it is pressed again', () => {
    const down = [pad([0, 0, 0, 0], { 3: 1 })], up = [pad([0, 0, 0, 0])];
    // pressed while it was open, or by the very press that closed it, before the ride has looked
    for (const early of [true, false]) {
      const i = new RideInput();
      i.touch({ menu: true });
      i.read(DT, early ? down : up);
      i.touch({ menu: false });
      expect(i.key('KeyE', true)).toBe(true);
      expect(i.read(DT, down)).toMatchObject({ hop: false, hopHeld: 0 });
      i.key('KeyE', true, true);
      expect(hold(i, 1, down)).toMatchObject({ hop: false, hopHeld: 0 });
      i.key('KeyE', false);
      i.read(DT, up);
      expect(i.read(DT, down).hop).toBe(true);
      i.read(DT, up);
      i.key('KeyE', true);
      expect(i.read(DT, up).hop).toBe(true);
    }
  });
  it('a hidden tab lets go of every control', () => {
    const on: Record<string, (e: unknown) => void> = {}, to = { addEventListener: (k: string, f: (e: unknown) => void) => { on[k] = f; }, removeEventListener() {} };
    const document = { ...to, hidden: false }, i = new RideInput(), stop = listen(i, { ...to, document } as unknown as Window);
    i.key('KeyW', true);
    expect(i.read(1).throttle).toBeGreaterThan(0.9);
    on.visibilitychange({});
    expect(i.read(DT).throttle).toBeGreaterThan(0.9); // it shows again
    document.hidden = true;
    on.visibilitychange({});
    expect(i.read(DT).throttle).toBe(0);
    stop();
  });
  it('Backspace never leaves the page, but still types in a text field', () => {
    const on: Record<string, (e: unknown) => void> = {}, to = { addEventListener: (k: string, f: (e: unknown) => void) => { on[k] = f; }, removeEventListener() {} }, w = { ...to, document: to };
    const g = globalThis as { HTMLElement?: unknown }, was = g.HTMLElement;
    class Field { tagName = 'INPUT'; }
    g.HTMLElement = Field;
    try {
      const i = new RideInput(), stop = listen(i, w as unknown as Window);
      const press = (target: unknown, repeat = false) => {
        let kept = false;
        on.keydown({ code: 'Backspace', repeat, target, preventDefault() { kept = true; } });
        return kept;
      };
      expect(press(null)).toBe(true);
      expect(i.read(DT).recover).toBe(true);
      expect(press(null, true)).toBe(true);
      expect(i.read(DT).recover).toBe(false);
      i.touch({ menu: true });
      expect(press(null)).toBe(true);
      expect(press(new Field())).toBe(false);
      expect(i.read(DT).recover).toBe(false);
      stop();
    } finally { g.HTMLElement = was; }
  });
});

describe('maths', () => {
  it('a yaw and its quaternion agree, + to the left', () => {
    for (const y of [-2, 0, 0.7, 3]) expect(yawOf(yawQuat(y))).toBeCloseTo(y, 6);
    const f = rotate(yawQuat(Math.PI / 2), [0, 0, 1]);
    expect(f[0]).toBeCloseTo(1, 6); // +X is the bike's left (docs/traits.md)
  });
});
