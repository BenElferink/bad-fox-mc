// What a kit is: a named, parametric model that the layout places. A kit is a pure function of its parameters and the
// level of detail, so the same placement always comes out the same, on any thread.
import { Shape, type Part, type V3 } from './shape';
import type { MatId } from './palette';
import type { SignSheet } from './signs';

/** a placement's parameters, straight from the layout data */
export type Params = Record<string, number | string | boolean | number[] | undefined>;
export const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const str = (p: Params, k: string, d: string) => (typeof p[k] === 'string' ? (p[k] as string) : d);
export const flag = (p: Params, k: string, d = false) => (typeof p[k] === 'boolean' ? (p[k] as boolean) : d);

export type Lod = 0 | 1 | 2;
export const LODS: Lod[] = [0, 1, 2];

/** a solid the physics gets, in the model's own frame; `half` sizes, its centre at `at` */
export interface Solid { half: V3; at: V3; ry?: number; /** what tyres feel on top of it (data/surfaces.json) */ surface?: string }

/** a model from a file (kit/closeups.ts) that stands in for the code-built one up close, on the same footprint */
export interface Closeup {
  /** its id under models/ */
  model: string;
  /** the colour of what is painted on it (vehicles) */
  tint?: string;
  /** which of the pieces its file holds side by side; any whole number, it wraps round */
  piece?: number;
}

export interface Kit {
  id: string;
  /** the ground it covers: width along its x, depth along its z, and its height, metres */
  size(p: Params): { w: number; d: number; h: number };
  /** where it may stand: on the land, floating on open water, or (either way) on a deck another placement gives */
  on: 'land' | 'water';
  /** how far its foundations reach below its base: the ground under its footprint may fall away by this much */
  foundation?: number;
  /** water at least this deep under it (kits on water) */
  draft?: number;
  /** metres to keep between its footprint and any road's edge (default 0.4; negative lets it stand on the verge) */
  clear?: number;
  /** the same where it depends on the parameters (a car parked at the kerb) */
  clearOf?(p: Params): number;
  /** it spans over things (wires, canopies): it blocks nothing under it and nothing blocks it */
  overhead?: boolean;
  /** small enough that it may stand among others without a footprint check (grass, litter) */
  ghost?: boolean;
  /** laid on the ground: every vertex follows the land under it (paving) */
  drape?: boolean;
  /** laid along a road's edge (sidewalks): it follows the road's bed, not the land */
  kerbside?: boolean;
  /** and this much above it: what small things standing on it are lifted by */
  lift?: number;
  /** it leans with the ground instead of standing level (vehicles, wagons); such kits are merged, not instanced */
  tilt?: boolean;
  /** share one mesh per variant and draw it instanced, instead of merging it into its chunk */
  instanced?: boolean;
  /** metres at which it steps down to LOD 1, to LOD 2, and stops being drawn */
  range: [number, number, number];
  /** the range where it depends on the parameters (a beach hut is seen from farther off than a coil of rope) */
  rangeOf?(p: Params): [number, number, number];
  build(m: Kitting, p: Params, lod: Lod): void;
  /** the model drawn in its place up close, where that file is there */
  closeup?(p: Params): Closeup;
  /** what code still adds to that model (lettering, a load) */
  dress?(m: Kitting, p: Params): void;
  solids?(p: Params): Solid[];
  /** what is ridden on as it is drawn, where boxes would not follow it (sidewalks on the road's bed, ramps): the faces of
   * these materials at the finest level, and what tyres feel on them (data/surfaces.json) */
  ridden?(p: Params): { surface: string; mats: readonly MatId[] };
  /** whether every seed gives the same model: placements then share one, whatever their seeds */
  single?(p: Params): boolean;
}

/** the shape a kit draws on, with the district's sign sheet */
export class Kitting extends Shape {
  readonly signs: SignSheet;
  constructor(signs: SignSheet) {
    super();
    this.signs = signs;
  }
  /** an upright sign face w × h centred on (x, y, z), facing +z */
  sign(spec: Parameters<SignSheet['uvs']>[0], w: number, h: number, x: number, y: number, z: number, both = false) {
    const uvs = this.signs.uvs(spec);
    this.quad('signs' satisfies MatId, [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], { uvs });
    if (both) this.quad('signs' satisfies MatId, [x + w / 2, y - h / 2, z - 0.03], [x - w / 2, y - h / 2, z - 0.03], [x - w / 2, y + h / 2, z - 0.03], [x + w / 2, y + h / 2, z - 0.03], { uvs });
  }
}

/** the parts of a kit's model at one level of detail */
export function buildKit(kit: Kit, p: Params, lod: Lod, signs: SignSheet): Part[] {
  const m = new Kitting(signs);
  kit.build(m, p, lod);
  return m.parts();
}

/** what code adds to a kit's modelled close-up */
export function dressing(kit: Kit, p: Params, signs: SignSheet): Part[] {
  const m = new Kitting(signs);
  kit.dress?.(m, p);
  return m.parts();
}

/** a key that is the same for placements that share a model */
export const modelKey = (kit: string, p: Params) => `${kit}|${Object.keys(p).sort().filter((k) => p[k] !== undefined).map((k) => `${k}=${JSON.stringify(p[k])}`).join(',')}`;

/** a box w (x) × d (z) from height `y0` to `y1`, its middle at (x, z) */
export const solidAt = (w: number, y0: number, y1: number, d: number, x = 0, z = 0, more: { ry?: number; surface?: string } = {}): Solid => ({ half: [w / 2, (y1 - y0) / 2, d / 2], at: [x, (y0 + y1) / 2, z], ...more });
/** one solid box over the whole footprint: what most kits need; `below`: how deep its foundation is drawn */
export const solidBox = (w: number, h: number, d: number, surface?: string, below = 0): Solid[] => [solidAt(w, -below, h, d, 0, 0, surface ? { surface } : {})];

export const DEFAULT_CLEAR = 0.4;
export const clearOf = (kit: Kit, p: Params) => kit.clearOf?.(p) ?? kit.clear ?? DEFAULT_CLEAR;

/** the distances a placement's model steps down and drops out at */
export const rangeOf = (kit: Kit, p: Params) => kit.rangeOf?.(p) ?? kit.range;
