// The ride feel on top of the physics. The physics worker owns where the bike is and holds it upright; this turns your
// hands into its inputs the way each bike answers them, and works out what the body does that the physics leaves out:
// the lean, the squat and dive, wheelies, slides, shakes and landings. Pure numbers in and out, once a frame.
import type { SurfaceSpec } from '../engine/county/types';
import { BOOST, type VehicleInput, type VehicleSpec, type VehicleState, type WheelState } from '../engine/physics/protocol';
import type { Feel } from './feels';
import { clamp, clamp01, damp, G, lerp, smoothstep, TAU, wave } from './math';

/** what the rider asks for, from any input device (input.ts) */
export interface RideControls {
  throttle: number;
  brake: number;
  /** -1..1, + left */
  steer: number;
  /** -1..1: + pulls back on the bars (front wheel up), - leans over them */
  pull: number;
  boost: boolean;
}
export const HANDS_OFF: RideControls = { throttle: 0, brake: 0, steer: 0, pull: 0, boost: false };

export interface Body {
  /** radians: + nose up, + leans left, + points left of where it is going (the back out to the right) */
  pitch: number;
  lean: number;
  yaw: number;
  /** radians: + the front wheel off the ground (turn about the back tyre), - the back wheel (about the front tyre) */
  lift: number;
  /** metres up or down on the suspension */
  heave: number;
}
/** what #19's RideController.set takes */
export interface RiderPose {
  speed: number; topSpeed: number; lean: number; steer: number; throttle: number; brake: number; rough: number; airborne: boolean;
}
export interface FeelFrame {
  input: VehicleInput;
  body: Body;
  /** the bars, radians, + left: into the slide when the back is out */
  bars: number;
  rider: RiderPose;
  /** 0..1 each, for the camera, dust and sound */
  slide: number;
  loose: number;
  boost: number;
  /** m/s² along the bike */
  accel: number;
  /** a landing this frame: how fast it came down, m/s (0: none) */
  landed: number;
}

type Surfaces = Record<string, Pick<SurfaceSpec, 'rolling' | 'grip'>>;
/** 0..1: how loose a surface is under a tyre. Tarmac, planks and steel are firm; sand, grass and mud give way. */
export const looseness = (s: Pick<SurfaceSpec, 'rolling'> | undefined) => (s ? smoothstep(0.02, 0.04, s.rolling) : 0);

/** the bars at full lock at a speed, radians: how the physics narrows them (physics/sim.ts, stepCar) */
export const lockAt = (spec: Pick<VehicleSpec, 'steerMax'>, v: number) => spec.steerMax / (1 + v / 12);
/** how much of what the back tyre can hold on loose ground the rider asks of it: past it, a powerful bike's tail comes
 *  round and stays round, however it is steered. The rest is what it steers with */
const HOLD = 0.8;
/** how fast a hover bike comes round, radians a second per radian of bars (physics/sim.ts, hover) */
const HOVER_TURN = 2;
/** how much of its pull an engine loses by its top speed, so it runs out of breath instead of hitting a wall */
const BREATH = 0.4;

/** the longest step the springs are solved in */
const SUB = 1 / 120;
/** the shortest hop that counts as a landing, seconds */
const MIN_AIR = 0.12;
/** the furthest the body is drawn down on its springs, of their whole travel */
export const BOTTOM = -0.6;

export class BikeFeel {
  readonly feel: Feel;
  /** changes when the Champ's traits go on or off */
  spec: VehicleSpec;
  private surfaces: Surfaces;
  /** the wheelbase, metres (0: it hovers) */
  private base: number;
  private throttle = 0;
  private steer = 0;
  private boost = 0;
  private lastSpeed: number | null = null;
  private accel = 0;
  private body: Body = { pitch: 0, lean: 0, yaw: 0, lift: 0, heave: 0 };
  private pitchV = 0;
  private heaveV = 0;
  private slide = 0;
  private slideDir = 0;
  private air = 0;
  private wobble = 0;
  /** seconds, metres rolled, and the phases of the engine's shake and its power pulses */
  private t = 0;
  private rolled = 0;
  private shake = 0;
  private pulse = 0;

  constructor(feel: Feel, spec: VehicleSpec, surfaces: Surfaces) {
    this.feel = feel;
    this.spec = spec;
    this.surfaces = surfaces;
    const z = spec.wheels.map((w) => w.center[2]);
    this.base = z.length > 1 ? Math.max(...z) - Math.min(...z) : 0;
  }

  /** a knock that did not throw the rider: the bars flap and settle. strength 0..1 */
  knock(strength: number) { this.wobble = Math.max(this.wobble, clamp01(strength)); }

  step(c: RideControls, s: VehicleState, wheels: WheelState[], dt: number): FeelFrame {
    const f = this.feel, v = Math.abs(s.speed), top = this.spec.engine.topSpeed, fast = clamp01(v / top);
    const hover = !!this.spec.hover, down = !s.airborne;
    if (dt <= 0) return this.frame({ throttle: 0, brake: 0, steer: 0, boost: false }, s, 0, 0, c);
    this.t += dt;
    this.rolled += v * dt;

    const touching = wheels.filter((w) => w.contact);
    const loose = down && touching.length ? touching.reduce((a, w) => a + looseness(this.surfaces[w.surface]), 0) / touching.length : 0;
    // how much loose ground upsets this bike: its off-road grip takes the edge off
    const upset = loose * (1 - this.spec.offroadGrip);

    const raw = this.lastSpeed === null ? 0 : clamp((s.speed - this.lastSpeed) / dt, -20, 20);
    this.lastSpeed = s.speed;
    this.accel = damp(this.accel, down ? raw : 0, 10, dt);
    const g = this.accel / G;

    // ---- the engine: how it answers, and how its power arrives
    this.throttle = damp(this.throttle, c.throttle, 1 / (c.throttle > this.throttle ? f.spool : f.spoolDown), dt);
    let throttle = this.throttle;
    if (f.surge) {
      this.pulse = (this.pulse + (f.surge.base + f.surge.perMetre * v) * dt) % TAU;
      // about its average, so pedals and pistons climb what their bike's acceleration should
      throttle *= 1 - f.surge.depth * (1 - 0.7 * fast) * 0.5 * Math.cos(this.pulse);
    }
    const boosting = c.boost && c.throttle > 0.1 && c.brake < 0.1;
    this.boost = damp(this.boost, boosting ? 1 : 0, 1 / (boosting ? f.boost.ramp : 0.15), dt);
    if (!boosting && this.boost < 0.01) this.boost = 0;
    // boost gives an engine its breath back. The physics knows one boost, times BOOST: over full throttle is that, turned down
    let drive = throttle * (1 - BREATH * fast * fast * (1 - this.boost)) * (1 + (f.boost.push - 1) * this.boost);
    // brakes shut a hover bike's thrust off at once: it takes long to spool down, and would push against them
    if (hover) drive *= 1 - clamp01(c.brake);
    else if (loose) {
      // the physics holds a driven wheel to 2 · grip · G, its grip off the road cut by the bike's own (physics/sim.ts, gripAt)
      const grip = Math.min(...touching.map((w) => this.surfaces[w.surface]?.grip ?? 0.8)) * (0.4 + 0.6 * this.spec.offroadGrip);
      drive = Math.min(drive, (HOLD * 2 * grip * G) / this.spec.engine.accel);
    }
    // a shut throttle slows it, less and less as it rolls to a stop
    const coast = s.speed > 0.3 ? (f.coast / this.spec.brake) * clamp01(v / 6) * clamp01(1 - this.throttle * 5) : 0;
    const brake = Math.max(c.brake, coast);

    // ---- wheelies and stoppies
    let lift = 0;
    if (down && !hover) {
      const pull = c.brake < 0.1 && s.speed > 1 ? this.throttle : 0;
      // by itself off the line, and never while you are turning: the front has to be down to steer
      const own = clamp01((g - f.wheelieAt * (1 - 0.5 * clamp01(c.pull))) * 4) * (1 - smoothstep(0.2, 0.4, fast)) * (1 - smoothstep(0.15, 0.5, Math.abs(c.steer)));
      const pulled = clamp01(c.pull) * smoothstep(1.5, 4, s.speed) * (1 - smoothstep(0.55, 0.85, fast));
      lift = f.wheelie * pull * Math.max(c.pull < -0.3 ? 0 : own, pulled);
      if (c.brake > 0.75 && s.speed > 3) lift = -f.stoppie * clamp01((-g - 0.65) * 4);
      this.body.lift = damp(this.body.lift, lift, Math.abs(lift) > Math.abs(this.body.lift) ? 5 : 7, dt);
    } else this.body.lift = damp(this.body.lift, 0, 1.5, dt);

    // ---- slides: braking into a turn, or the throttle on loose ground, steps the back out
    const turning = smoothstep(0.35, 0.8, Math.abs(this.steer)), rolling = smoothstep(4, 9, s.speed);
    const push = hover
      ? turning * 0.55 + c.brake * turning * f.brakeSlide
      : smoothstep(0.4, 0.9, c.brake) * turning * f.brakeSlide * (1 + 0.4 * loose) + this.throttle * turning * loose * f.powerSlide;
    const out = down ? clamp01(push) * rolling : 0;
    this.slide = damp(this.slide, out, out > this.slide ? 6 : 3, dt);
    if (Math.abs(this.steer) > 0.1) this.slideDir = damp(this.slideDir, Math.sign(this.steer), 5, dt);
    this.body.yaw = this.slide * f.slideAngle * this.slideDir;

    // ---- the bars
    this.steer = damp(this.steer, c.steer, 1 / f.steerLag, dt);
    // full lock is the angle that leans it as far as it goes at this speed, never more: a thumb at its end is the limit of
    // the bike at any speed, and past it the bike runs wide
    const most = this.base ? Math.min(1, Math.atan((Math.tan(f.maxLean) * this.base * G) / Math.max(1, v * v)) / lockAt(this.spec, v)) : 1;
    this.wobble = damp(this.wobble, 0, 2.2, dt);
    const flap = Math.sin(this.t * 31) * this.wobble * 0.35;
    const wander = wave(this.rolled * 0.55, 1) * upset * f.wander * 0.3 * smoothstep(3, 14, v);
    // with the front wheel up there is little left to steer with; with the back out it comes round faster
    const steer = clamp((this.steer * (1 - 0.75 * clamp01(this.body.lift / 0.5)) * (1 + 0.3 * this.slide) + wander + flap) * most, -1, 1);

    // ---- the lean. The physics reports none for a hover bike, which stays level: it banks by how hard it comes round
    const lim = this.spec.hover?.maxRoll ?? f.maxLean;
    const bank = hover ? Math.atan((v * s.steer * HOVER_TURN * clamp01(v / 4)) / G) : s.lean;
    const lean = clamp(bank, -lim, lim) * f.leanLook * (1 - 0.2 * this.slide) + flap * 0.15;
    this.body.lean = damp(this.body.lean, lean, 1 / f.leanLag, dt);

    // ---- the springs: squat, dive, bumps and landings
    let landed = 0;
    if (s.airborne) this.air += dt;
    else {
      if (this.air > MIN_AIR && !hover) {
        landed = (G * this.air) / 2;
        this.heaveV -= Math.min(2.2, landed * 0.45);
      }
      this.air = 0;
    }
    const felt = s.rough * (1 - f.absorb) * smoothstep(1, 12, v) * (down ? 1 : 0);
    const pitchTo = s.airborne ? clamp(c.pull, -1, 1) * 0.22 : g * (g > 0 ? f.squat : f.dive) + wave(this.rolled * 1.9, 4) * felt * 0.05;
    const heaveTo = wave(this.rolled * 2.6, 7) * felt * 0.035;
    const w = TAU * f.springHz, n = Math.ceil(dt / SUB), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.pitchV += ((pitchTo - this.body.pitch) * w * w - 2 * f.damping * w * this.pitchV) * h;
      this.body.pitch += this.pitchV * h;
      this.heaveV += ((heaveTo - this.body.heave) * w * w - 2 * f.damping * w * this.heaveV) * h;
      this.body.heave += this.heaveV * h;
    }
    // it bottoms out rather than sinking through its own wheels
    const bottom = this.spec.suspension.travel * BOTTOM;
    if (this.body.heave < bottom) { this.body.heave = bottom; this.heaveV = Math.max(0, this.heaveV); }
    this.shake = (this.shake + (f.rumbleHz + v * 0.4) * TAU * dt) % TAU;

    return this.frame({ throttle: clamp01(drive > 1 ? drive / BOOST : drive), brake: clamp01(brake), steer, boost: drive > 1 }, s, loose, landed, c);
  }

  private frame(input: VehicleInput, s: VehicleState, loose: number, landed: number, c: RideControls): FeelFrame {
    const f = this.feel, fast = clamp01(Math.abs(s.speed) / this.spec.engine.topSpeed);
    const body = { ...this.body, heave: this.body.heave + Math.sin(this.shake) * f.rumble * lerp(1, 0.25, fast) };
    const bars = clamp(s.steer - body.yaw * 0.9 + Math.sin(this.t * 31) * this.wobble * 0.2, -this.spec.steerMax, this.spec.steerMax);
    return {
      input, body, bars, loose, landed, slide: this.slide, boost: this.boost, accel: this.accel,
      rider: {
        speed: s.speed, topSpeed: this.spec.engine.topSpeed, lean: body.lean, steer: bars,
        throttle: this.throttle, brake: c.brake, rough: s.rough, airborne: s.airborne,
      },
    };
  }
}
