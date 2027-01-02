// The models that stand in for code-built ones up close: our own vehicles (Blender) and the scanned things and plants
// of tools/art's `saltmarsh` set. Data only: which files there are, how big each thing is and from how near it is drawn.
// Where a file isn't there (not uploaded, or it failed to load) the code-built one is drawn at every distance.

/** the parked vehicles' files, by kind; each holds its own levels L0 to L2 */
export const VEHICLE_MODELS = { car: 'vehicle_car', hatch: 'vehicle_hatch', pickup: 'vehicle_pickup', van: 'vehicle_van' } as const;

export interface Thing {
  /** width, depth and height, metres (Poly Haven's listed size; of a file that holds several side by side, one's) */
  size: [w: number, d: number, h: number];
  /** the model is drawn to here, a code-built one from here to `far`, metres (scaled by the tier's reach) */
  near: number;
  far: number;
  /** the file holds several, side by side: each is a model of its own, and a placement's seed picks one */
  split?: boolean;
}

/** things that stand by themselves (kit `gear`) */
export const GEAR: Record<string, Thing> = {
  ocean_buoy: { size: [1.07, 0.95, 2.66], near: 34, far: 260 },
  hand_truck: { size: [0.6, 0.7, 1.41], near: 26, far: 130 },
  plastic_crate_03: { size: [0.49, 0.27, 0.27], near: 18, far: 80 },
  wooden_crate_02: { size: [1.17, 0.53, 0.47], near: 26, far: 130 },
  wooden_barrels_01: { size: [0.72, 0.72, 0.96], near: 26, far: 150, split: true },
  outdoor_table_chair_set_01: { size: [0.78, 1.84, 0.86], near: 26, far: 130 },
  wooden_picnic_table: { size: [2.25, 3.03, 0.75], near: 32, far: 200 },
  concrete_road_barrier_02: { size: [1.57, 0.45, 1.12], near: 30, far: 260 },
  portable_generator: { size: [0.82, 0.57, 0.58], near: 24, far: 110 },
  wooden_ladder: { size: [0.96, 0.5, 1.34], near: 24, far: 120 },
};

/** plants and loose pieces that lie about and block nothing (kit `wild`) */
export const WILD: Record<string, Thing> = {
  shrub_02: { size: [1.7, 1.7, 2.0], near: 26, far: 260, split: true },
  shrub_03: { size: [0.35, 0.2, 0.4], near: 14, far: 60, split: true },
  shrub_04: { size: [0.3, 0.2, 0.28], near: 14, far: 50, split: true },
  shrub_sorrel_01: { size: [0.18, 0.15, 0.07], near: 9, far: 24, split: true },
  weed_plant_02: { size: [0.35, 0.29, 0.08], near: 10, far: 28, split: true },
  nettle_plant: { size: [0.2, 0.12, 0.22], near: 12, far: 44, split: true },
  grass_bermuda_01: { size: [1.0, 1.0, 0.3], near: 11, far: 40, split: true },
  dandelion_01: { size: [0.4, 0.26, 0.17], near: 11, far: 32, split: true },
  rock_07: { size: [0.17, 0.32, 0.15], near: 14, far: 55 },
  rock_09: { size: [0.08, 0.15, 0.05], near: 9, far: 26 },
  dead_tree_trunk: { size: [3.06, 0.3, 0.3], near: 28, far: 170 },
};

/** every file there may be, by its id under models/ */
export const CLOSEUPS: readonly string[] = [...Object.values(VEHICLE_MODELS), ...Object.keys(GEAR), ...Object.keys(WILD)];

/** whether a file is on Blob, by the art manifest's own keys (src/engine/assets.json, "models/<id>") */
export const isPublished = (files: Record<string, unknown>, id: string) => `models/${id}` in files;

export interface CloseTier {
  /** a modelled vehicle's levels are drawn to these distances, metres; the last goes on until its cell steps down to
   * code-built ones (0: never drawn) */
  vehicles: [number, number, number];
  /** most triangles of each at once, near and far, in view or not. Up to 94 vehicles stand in the cells drawn at level 0
   * at once on a desktop and 67 on a phone, and each has at least its last level: that alone is 65,000 and 46,000 */
  most: { vehicle: number; thing: number };
}
export const CLOSE_TIERS: Record<'desktop' | 'phone', CloseTier> = {
  desktop: { vehicles: [14, 40, Infinity], most: { vehicle: 85000, thing: 50000 } },
  phone: { vehicles: [0, 22, Infinity], most: { vehicle: 52000, thing: 10000 } },
};
