// A bike on an empty flat plain, without Rapier: the feel (feel.ts) over the simplest vehicle that obeys the same spec, with the
// worker's own laws for the engine, the bars and the lean (physics/sim.ts, stepCar).
// For the tests and for comparing bikes while tuning. It is not the game's physics: the numbers rank the bikes against
// each other, and the real ones come from riding them in /play.
import type { SurfaceSpec } from '../engine/county/types';
import { BOOST, type VehicleState, type WheelState } from '../engine/physics/protocol';
import { vehicleSpec, type GuestBike, type RideProfile } from './bikes';
import { BikeFeel, HANDS_OFF, lockAt, type FeelFrame, type RideControls } from './feel';
import { feelOf } from './feels';
import { clamp, damp, G, toward } from './math';

const DT = 1 / 60;

export class Plain {
  readonly feel: BikeFeel;
  speed: number;
  yaw = 0;
  x = 0;
  z = 0;
  steer = 0;
  lean = 0;
  airborne = false;
  frame!: FeelFrame;
  private bike: Pick<GuestBike, 'id' | 'rig'>;
  private surface: string;
  private ground: SurfaceSpec;

  constructor(bike: Pick<GuestBike, 'id' | 'rig'>, ride: RideProfile, surfaces: Record<string, SurfaceSpec>, surface = 'asphalt', speed = 0) {
    this.bike = bike;
    this.feel = new BikeFeel(feelOf(bike.id, ride.class), vehicleSpec(bike, ride), surfaces);
    this.surface = surface;
    this.ground = surfaces[surface];
    this.speed = speed;
  }

  step(c: Partial<RideControls>): FeelFrame {
    const { spec } = this.feel, v = this.speed, base = this.bike.rig.wheelbase ?? this.bike.rig.length * 0.7;
    const state: VehicleState = { speed: v, steer: this.steer, lean: this.lean, airborne: this.airborne, rough: Math.min(1, this.ground.bumps / 0.05) };
    const wheels: WheelState[] = spec.wheels.map(() => ({ contact: !this.airborne, slip: 0, surface: this.airborne ? '' : this.surface, press: 0 }));
    const f = (this.frame = this.feel.step({ ...HANDS_OFF, ...c }, state, wheels, DT));
    if (!this.airborne) {
      const drive = f.input.throttle * (f.input.boost ? BOOST : 1), top = spec.engine.topSpeed * Math.max(1, drive) * this.ground.speed;
      const push = v < top ? drive * spec.engine.accel : 0, rolling = spec.hover ? 0 : this.ground.rolling * G;
      const a = push - (f.input.brake * spec.brake + rolling) * Math.sign(v) - 0.05 * v;
      this.speed = v > 0 && v + a * DT < 0 ? 0 : v + a * DT;
      this.steer = toward(this.steer, f.input.steer * lockAt(spec, Math.abs(v)), (0.5 + spec.handling * 0.35) * DT);
      const turn = (v * Math.tan(this.steer)) / base;
      this.lean = damp(this.lean, clamp(Math.atan((v * turn) / G), -0.8, 0.8), 2 + spec.handling * 0.6, DT);
      this.yaw += turn * DT;
    }
    this.x += Math.sin(this.yaw) * this.speed * DT;
    this.z += Math.cos(this.yaw) * this.speed * DT;
    return f;
  }

  run(seconds: number, c: Partial<RideControls>, each?: (f: FeelFrame, t: number) => boolean | void): number {
    for (let t = 0; t < seconds; t += DT) {
      const f = this.step(c);
      if (each?.(f, t)) return t;
    }
    return seconds;
  }
}

export interface Measure {
  /** seconds from rest to 30 km/h */
  launch: number;
  /** metres to stop from 12 m/s, and how far it rolls in 4 s with the throttle shut */
  stop: number;
  roll: number;
  /** seconds from upright to 80% of its steady lean at 12 m/s, and that lean as you see it, radians */
  tip: number;
  lean: number;
  /** the furthest the front comes up and the nose dives, radians */
  wheelie: number;
  dive: number;
  /** how far the back hangs out braking into a turn on tarmac, and on the throttle on dirt, radians */
  slideRoad: number;
  slideDirt: number;
  /** how much a gravel track shakes the body, metres, and pushes the bars, 0..1 */
  shake: number;
  wander: number;
  /** how unevenly the power arrives, 0..1 */
  pulse: number;
  /** the speed boost adds in two seconds from a steady cruise, over full throttle alone, m/s */
  boost: number;
}

export function measure(bike: Pick<GuestBike, 'id' | 'rig'>, ride: RideProfile, surfaces: Record<string, SurfaceSpec>): Measure {
  const at = (surface: string, speed: number) => new Plain(bike, ride, surfaces, surface, speed);
  const cruise = Math.min(12, (ride.topSpeedKmh / 3.6) * 0.9);

  let wheelie = 0, dive = 0, slideRoad = 0, slideDirt = 0, shake = 0, wander = 0, lo = BOOST, hi = 0;
  let b = at('asphalt', 0);
  const launch = b.run(20, { throttle: 1 }, (f) => { wheelie = Math.max(wheelie, f.body.lift); return b.speed > 30 / 3.6; });

  b = at('asphalt', cruise);
  b.run(10, { brake: 1 }, (f) => { dive = Math.max(dive, -f.body.pitch - Math.min(0, f.body.lift)); return b.speed <= 0.05; });
  const stop = Math.hypot(b.x, b.z);
  b = at('asphalt', cruise);
  b.run(4, {});
  const roll = Math.hypot(b.x, b.z);

  b = at('asphalt', cruise);
  const leans: number[] = [];
  b.run(3, { steer: 1, throttle: 0.5 }, (f) => { leans.push(f.body.lean); });
  const lean = leans[leans.length - 1], tip = leans.findIndex((l) => l >= lean * 0.8) * DT;

  b = at('asphalt', cruise);
  b.run(0.5, { steer: 1, throttle: 0.4 });
  b.run(0.8, { steer: 1, brake: 1 }, (f) => { slideRoad = Math.max(slideRoad, Math.abs(f.body.yaw)); });
  b = at('dirt', cruise);
  b.run(1.5, { steer: 1, throttle: 1 }, (f) => { slideDirt = Math.max(slideDirt, Math.abs(f.body.yaw)); });

  b = at('gravel', cruise);
  b.run(4, { throttle: 0.5 }, (f, t) => {
    if (t < 1) return;
    shake = Math.max(shake, Math.abs(f.body.heave));
    wander = Math.max(wander, Math.abs(f.input.steer));
  });
  // held at one speed: the engine's breath going as it speeds up is not a pulse
  b = at('asphalt', cruise / 2);
  b.run(5, { throttle: 1 }, (f, t) => {
    b.speed = cruise / 2;
    const drive = f.input.throttle * (f.input.boost ? BOOST : 1);
    if (t > 4) { lo = Math.min(lo, drive); hi = Math.max(hi, drive); }
  });

  const gain = (boost: boolean) => { b = at('asphalt', cruise); b.run(2, { throttle: 1, boost }); return b.speed; };
  const boost = gain(true) - gain(false);

  return { launch, stop, roll, tip, lean, wheelie, dive, slideRoad, slideDirt, shake, wander, pulse: clamp(hi - lo, 0, 1), boost };
}
