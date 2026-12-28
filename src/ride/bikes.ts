// The guest bikes as the ride reads them from data/traits/manifest.json (docs/traits.md, "Guest bikes"), and what each
// one's rig and ride profile become in the physics (VehicleSpec, docs/game/engine.md).
import type { VehicleSpec, Vec3, WheelSpec } from '../engine/physics/protocol';
import { feelOf } from './feels';
import { G, rad, TAU } from './math';

export type RideClass =
  | 'bicycle' | 'chopper' | 'offroad' | 'cruiser' | 'hover' | 'sport' | 'scrambler' | 'retro' | 'lightcycle' | 'scooter';

export interface RideProfile {
  class: RideClass;
  topSpeedKmh: number;
  /** m/s² */
  accel: number;
  /** 1..10 */
  handling: number;
  weightKg: number;
  /** 0..1 */
  offroadGrip: number;
  hover: { height: number; bob: number; bobHz: number; maxRollDeg: number; maxPitchDeg: number } | null;
}

interface Wheel { node: string; center: Vec3; radius: number; width: number }
export interface BikeRig {
  /** empty on the Hover Bike */
  wheels: { front?: Wheel; rear?: Wheel };
  /** null on the Chopper: its bars are part of its body, so it steers by lean and the rider's pose alone */
  steer: { node: string; pivot: Vec3 } | null;
  length: number;
  width: number;
  height: number;
  bounds: { min: Vec3; max: Vec3 };
  wheelbase: number | null;
  groundOffset: number;
  anchors: { seat: Vec3; grip: Vec3; peg: Vec3 };
}

export interface BikeTrait { category: string; value: string; about: string; node: string | null; ride: Partial<RideProfile> }
export interface BikeVariant { full: string; lod: string; traits: BikeTrait[]; ride: RideProfile }
export type VariantName = 'base' | 'traited';

export interface BikeEntry {
  name: string;
  guest: boolean;
  full: string;
  lod: string;
  rig: BikeRig;
  ride: RideProfile;
  /** the Champ only */
  variants?: Record<VariantName, BikeVariant>;
}
export interface GuestBike extends BikeEntry { id: string }

/** the bikes in a loaded manifest (fetch it by URL, as src/lab/library.ts does: it also holds every fox part) */
export const guestBikes = (manifest: { bikes: Record<string, BikeEntry> }): GuestBike[] =>
  Object.entries(manifest.bikes).map(([id, b]) => ({ id, ...b }));

/** The files and profile to ride: the bike's own, or one of its variants. A bike without variants only has `base`. */
export function variantOf(bike: GuestBike, name: VariantName): BikeVariant {
  return bike.variants?.[name] ?? { full: bike.full, lod: bike.lod, traits: [], ride: bike.ride };
}
/** what the toggle switches to, or null when the bike has nothing to toggle */
export const otherVariant = (bike: GuestBike, now: VariantName): VariantName | null =>
  bike.variants ? (now === 'base' ? 'traited' : 'base') : null;

export const RIDER_KG = 60;
/** the body collider is this narrow at most (half, metres): bars and mirrors brush past what the frame would hit */
const HALF_WIDTH = 0.22;

// on the centre line: a model's wheel a millimetre to one side would pull the bike round under power
const wheel = (w: Wheel, steered: boolean): WheelSpec => ({ center: [0, w.center[1], w.center[2]], radius: w.radius, width: w.width, steered, driven: !steered });

/**
 * A bike's physics from its rig and ride profile. Suspension is per kilogram of the whole vehicle and per wheel, as
 * Rapier's raycast vehicle takes it (stiffness 1/s², damping 1/s), so it does not change with a bike's weight: two
 * wheels each carry half, at the class's own bounce rate and damping. The physics hangs the hubs so that a spring at half
 * its travel puts the wheels where the model has them, so the travel is twice what the bike sinks under its own weight.
 */
export function vehicleSpec(bike: Pick<GuestBike, 'id' | 'rig'>, ride: RideProfile): VehicleSpec {
  const { rig } = bike, f = feelOf(bike.id, ride.class), { front, rear } = rig.wheels, [min, max] = [rig.bounds.min, rig.bounds.max];
  const w = TAU * f.springHz;
  // the collider's belly clears what the wheels roll over
  const belly = rig.groundOffset + min[1] + (front && rear ? Math.min(front.radius, rear.radius) * 0.9 : 0.05);
  const top = Math.max(belly + 0.2, rig.groundOffset + max[1] * 0.85);
  return {
    mass: ride.weightKg + RIDER_KG,
    body: {
      kind: 'box',
      half: [Math.min(HALF_WIDTH, rig.width / 2), (top - belly) / 2, (max[2] - min[2]) / 2],
      at: [0, (top + belly) / 2, (max[2] + min[2]) / 2],
    },
    wheels: front && rear ? [wheel(front, true), wheel(rear, false)] : [],
    suspension: { travel: (2 * G) / (w * w), stiffness: (w * w) / 2, damping: f.damping * w },
    engine: { accel: ride.accel, topSpeed: ride.topSpeedKmh / 3.6 },
    brake: f.brake,
    steerMax: rad(14 + 3 * ride.handling),
    handling: ride.handling,
    offroadGrip: ride.offroadGrip,
    lean: !ride.hover,
    ...(ride.hover && {
      hover: {
        height: ride.hover.height, bob: ride.hover.bob, bobHz: ride.hover.bobHz,
        maxRoll: rad(ride.hover.maxRollDeg), maxPitch: rad(ride.hover.maxPitchDeg),
      },
    }),
  };
}
