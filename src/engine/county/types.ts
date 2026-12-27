// The shape of a county's data (data/county/*.json) and the surface table (data/surfaces.json), as the engine reads
// them. load.ts checks real files against these before anything is built from them.
import type { Light } from '../look/light';

export type XZ = [number, number];

export interface SurfaceSpec {
  label: string;
  /** tyre friction coefficient (dry asphalt 1.0) */
  grip: number;
  /** rolling-resistance coefficient */
  rolling: number;
  /** height of its roughness in metres (suspension) */
  bumps: number;
  /** scales a road class's top speed on it */
  speed: number;
  /** terrain paint */
  color: string;
  /** Poly Haven texture id (src/engine/assets.json) and metres per repeat */
  tex?: string;
  tile?: number;
  /** colour of the dust wheels kick up, if any */
  dust?: string;
  /** loose enough to drift over the edges of the paved roads through it (in its dust colour) */
  drifts?: boolean;
  /** ground cover growing on it (grass blades, engine/cover): density 0..1 of the tier's full blade count, blade height in metres, colour */
  cover?: { density: number; height: number; color: string };
}
export interface SurfaceTable { version: number; surfaces: Record<string, SurfaceSpec> }

export interface Terrain {
  /** metres above sea level, on average */
  base: number;
  /** how far hills rise above the base */
  relief: number;
  /** size of the hills, metres */
  scale: number;
  /** rock strata (three colours) up steep faces */
  strata?: [string, string, string];
}

export interface District {
  id: string;
  name: string;
  club: string;
  ground: string;
  polygon: XZ[];
  /** the surface off the roads */
  offroad: string;
  /** a band of another surface along the sea (beaches) */
  shore?: { surface: string; width: number };
  terrain: Terrain;
}

export interface Water {
  id: string;
  name: string;
  kind: 'sea' | 'river' | 'marsh' | 'reservoir' | 'wash';
  polygon?: XZ[];
  line?: XZ[];
  width?: number;
  /** a rideable bed (marsh mud, the dry wash's gravel); without one the water stops you */
  surface?: string;
}

export interface Node { id: string; name?: string; x: number; z: number; kind?: string }
export interface Road { id: string; name: string; class: string; from: string; to: string; via?: XZ[]; bridges?: string }
export interface Landmark { id: string; name: string; kind: string; x: number; z: number; r?: number; h?: number; [k: string]: unknown }

export interface County {
  version: number;
  name: string;
  light: Light;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  districts: District[];
  water: Water[];
  nodes: Node[];
  roads: Road[];
  landmarks: Landmark[];
  clubs: { id: string; home?: string; player?: boolean }[];
}

export interface RoadClass {
  label: string;
  width?: number;
  topSpeed: number;
  surface?: string;
  /** steepest grade the road is built to (rise over run): its height profile never exceeds it */
  grade?: number;
  /** painted lines: along both edges, and down the middle (dashed, or a solid double line) */
  markings?: { edge?: boolean; centre?: 'dashed' | 'double' };
}
export interface Rules { version: number; roadClasses: Record<string, RoadClass> }
