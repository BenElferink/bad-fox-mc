// How each class of bike feels, on top of the numbers its ride profile gives the physics: what it does with your
// throttle and your bars, how its body moves, and what it does when you push it. Data only: feel.ts applies it.
import type { RideClass } from './bikes';
import { rad } from './math';

export interface Feel {
  // ---- your hands ----
  /** seconds for the engine to answer the throttle, opening and closing */
  spool: number;
  spoolDown: number;
  /** power that comes in pulses (pedal strokes, steam pistons): depth 0..1, and radians per second at rest and per m/s */
  surge?: { depth: number; base: number; perMetre: number };
  /** slowing with the throttle shut, m/s² */
  coast: number;
  /** full braking, m/s² */
  brake: number;
  /** what boost adds: full throttle times `push` (1 to the physics' BOOST), which raises the top speed as much, after `ramp` seconds */
  boost: { push: number; ramp: number };
  /** seconds for the bars to answer your thumb */
  steerLag: number;
  // ---- the lean ----
  /** the furthest it leans before it runs wide, radians */
  maxLean: number;
  /** seconds for the body to roll into the lean */
  leanLag: number;
  /**
   * How much of the lean shows. The Ninja goes past the 46° the physics reports at most. Under 1 its frame would scrape first
   * (under.ts): it still turns as if it leaned to `maxLean`, and shows as much of that as clears the road
   */
  leanLook: number;
  // ---- suspension ----
  /** bounces per second and damping ratio (under 1 it wallows). Its travel follows from the bounce (bikes.ts) */
  springHz: number;
  damping: number;
  /** 0..1 of the ground's roughness the suspension swallows */
  absorb: number;
  /** nose up under power and down under brakes, radians per g */
  squat: number;
  dive: number;
  /** engine shake at rest: metres and Hz */
  rumble: number;
  rumbleHz: number;
  // ---- pushing it ----
  /** forward g at which the front wheel comes up by itself, and how far it comes up, radians (0: never, even pulled) */
  wheelieAt: number;
  wheelie: number;
  /** how far the back lifts under full braking, radians */
  stoppie: number;
  /** 0..1 how readily the back steps out: braking into a turn, and on the throttle on loose ground */
  brakeSlide: number;
  powerSlide: number;
  /** how far round it hangs when it does, radians */
  slideAngle: number;
  /** 0..1 how much loose ground pushes the bars about */
  wander: number;
  /** scales how hard a hit it takes before the rider comes off */
  tough: number;
}

const NEVER = 99;

export const FEELS: Record<RideClass, Feel> = {
  // featherweight: flicks over, pedal strokes you can feel, weak brakes, rolls for ever; pulls a wheelie only by hand
  bicycle: {
    spool: 0.12, spoolDown: 0.05, surge: { depth: 0.4, base: 2, perMetre: 3.75 }, coast: 0.25, brake: 5.5, boost: { push: 1.35, ramp: 0.25 }, steerLag: 0.03,
    maxLean: rad(38), leanLag: 0.07, leanLook: 0.95,
    springHz: 3.2, damping: 0.8, absorb: 0.15, squat: 0.02, dive: 0.05, rumble: 0, rumbleHz: 0,
    wheelieAt: NEVER, wheelie: 0.5, stoppie: 0, brakeSlide: 0.7, powerSlide: 0.05, slideAngle: rad(22), wander: 0.5, tough: 0.8,
  },
  // the long fork: slow to tip, runs wide, squats and shakes, rolls on for ever, and its raked front never dips
  chopper: {
    spool: 0.3, spoolDown: 0.35, coast: 0.9, brake: 6.2, boost: { push: 1.3, ramp: 0.5 }, steerLag: 0.22,
    maxLean: rad(31), leanLag: 0.34, leanLook: 0.85,
    springHz: 2, damping: 0.45, absorb: 0.4, squat: 0.13, dive: 0.02, rumble: 0.0035, rumbleHz: 13,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0.45, powerSlide: 0.35, slideAngle: rad(14), wander: 0.35, tough: 1,
  },
  // tall, light and loose: long soft travel, the front up at every chance, happiest sideways in the dirt
  offroad: {
    spool: 0.06, spoolDown: 0.08, coast: 2.4, brake: 7.5, boost: { push: 1.35, ramp: 0.12 }, steerLag: 0.05,
    maxLean: rad(44), leanLag: 0.1, leanLook: 1,
    springHz: 1.55, damping: 0.55, absorb: 0.9, squat: 0.16, dive: 0.15, rumble: 0.0015, rumbleHz: 24,
    wheelieAt: 0.5, wheelie: 0.75, stoppie: 0.12, brakeSlide: 0.8, powerSlide: 1, slideAngle: rad(34), wander: 0.15, tough: 1.4,
  },
  // the freight train: a shove of torque, heavy engine braking, all its weight on the nose when you stop, hard to knock over
  cruiser: {
    spool: 0.2, spoolDown: 0.25, coast: 3.4, brake: 7, boost: { push: 1.4, ramp: 0.45 }, steerLag: 0.15,
    maxLean: rad(33), leanLag: 0.27, leanLook: 1,
    springHz: 1.9, damping: 0.7, absorb: 0.6, squat: 0.09, dive: 0.15, rumble: 0.005, rumbleHz: 11,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0.35, powerSlide: 0.4, slideAngle: rad(12), wander: 0.2, tough: 1.35,
  },
  // no tyres: glides on after you turn, coasts for ever, and the ground does not reach it
  hover: {
    spool: 0.35, spoolDown: 0.5, coast: 0.3, brake: 5, boost: { push: 1.45, ramp: 0.6 }, steerLag: 0.14,
    maxLean: rad(40), leanLag: 0.3, leanLook: 1,
    springHz: 0.9, damping: 0.5, absorb: 1, squat: 0.1, dive: 0.14, rumble: 0, rumbleHz: 0,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0.9, powerSlide: 0, slideAngle: rad(28), wander: 0, tough: 1.1,
  },
  // the razor: instant, leans past everything, stands on its nose under brakes; loose ground terrifies it
  sport: {
    spool: 0.04, spoolDown: 0.05, coast: 2, brake: 10.5, boost: { push: 1.25, ramp: 0.06 }, steerLag: 0.04,
    maxLean: rad(56), leanLag: 0.11, leanLook: 1.22,
    springHz: 2.8, damping: 0.75, absorb: 0.25, squat: 0.05, dive: 0.12, rumble: 0.001, rumbleHz: 30,
    wheelieAt: 0.85, wheelie: 0.45, stoppie: 0.2, brakeSlide: 0.2, powerSlide: 0.6, slideAngle: rad(16), wander: 1, tough: 0.9,
  },
  // a bit of everything, and playful: backs into corners on tarmac, slides on dirt, a small wheelie off the line
  scrambler: {
    spool: 0.1, spoolDown: 0.12, coast: 2.2, brake: 8, boost: { push: 1.35, ramp: 0.15 }, steerLag: 0.08,
    maxLean: rad(45), leanLag: 0.16, leanLook: 1,
    springHz: 1.9, damping: 0.6, absorb: 0.7, squat: 0.11, dive: 0.11, rumble: 0.0025, rumbleHz: 16,
    wheelieAt: 0.6, wheelie: 0.3, stoppie: 0.06, brakeSlide: 1, powerSlide: 0.75, slideAngle: rad(30), wander: 0.25, tough: 1.15,
  },
  // steam: takes its time to build, comes in piston strokes, and the flywheel keeps pushing after you let go
  retro: {
    spool: 0.9, spoolDown: 1.1, surge: { depth: 0.3, base: 5, perMetre: 0.7 }, coast: 0.6, brake: 6, boost: { push: 1.6, ramp: 1.2 }, steerLag: 0.12,
    maxLean: rad(36), leanLag: 0.22, leanLook: 0.37,
    springHz: 2.1, damping: 0.35, absorb: 0.35, squat: 0.07, dive: 0.07, rumble: 0.004, rumbleHz: 5,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0.5, powerSlide: 0.3, slideAngle: rad(16), wander: 0.4, tough: 1.2,
  },
  // on rails: full power at once, corners nearly flat, never steps out of line, and stops dead when you shut off
  lightcycle: {
    spool: 0.02, spoolDown: 0.02, coast: 4.5, brake: 10, boost: { push: 1.3, ramp: 0.02 }, steerLag: 0.02,
    maxLean: rad(47), leanLag: 0.06, leanLook: 0.044,
    springHz: 4.5, damping: 1, absorb: 0.05, squat: 0.01, dive: 0.01, rumble: 0, rumbleHz: 0,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0, powerSlide: 0, slideAngle: 0, wander: 0.7, tough: 1,
  },
  // the town bike: a smooth gentle pull, darts through gaps, and its tiny wheels find every hole
  scooter: {
    spool: 0.25, spoolDown: 0.15, coast: 1.2, brake: 6.5, boost: { push: 1.5, ramp: 0.3 }, steerLag: 0.03,
    maxLean: rad(40), leanLag: 0.08, leanLook: 1,
    springHz: 2.4, damping: 0.5, absorb: 0.05, squat: 0.06, dive: 0.14, rumble: 0.0015, rumbleHz: 18,
    wheelieAt: NEVER, wheelie: 0, stoppie: 0, brakeSlide: 0.55, powerSlide: 0.1, slideAngle: rad(18), wander: 0.6, tough: 0.9,
  },
};

/** Bikes that differ from the rest of their class. */
const BIKES: Record<string, Partial<Feel>> = {
  // rides like a boat: soft, bouncing and floating, and it scrapes its frame before it leans far
  lowrider: {
    spool: 0.4, coast: 1.2, brake: 5.8, boost: { push: 1.25, ramp: 0.6 }, steerLag: 0.12, maxLean: rad(25), leanLag: 0.2, leanLook: 1, springHz: 1.7, damping: 0.18, absorb: 0.75,
    squat: 0.2, dive: 0.18, rumble: 0.002, rumbleHz: 9, brakeSlide: 0.25, powerSlide: 0.2, slideAngle: rad(8), wander: 0.5,
  },
};

export const feelOf = (id: string, cls: RideClass): Feel => ({ ...FEELS[cls], ...BIKES[id] });
