// A district's layout: what stands where, as data (data/county/<district>/layout.json). It names kits (kit/index.ts)
// and says where they go: by hand (sites), along a line (lines), filling a street (rows) or scattered over open ground
// (scatters). resolve.ts turns it into placements on the county's own ground and roads.
// Frames: x is east, z is south. A model's front is its +z; `yaw` is degrees, 0 facing south, 90 facing east.
import type { Params } from '../kit/kit';
import type { XZ } from '../../engine/county/types';

/** one thing in a site's frame */
export interface Item {
  id?: string;
  kit: string;
  p?: Params;
  /** metres in the site's frame: [right along its x, out along its front] */
  at?: [number, number];
  yaw?: number;
  /** stands on this deck (an earlier item's id, "site/item"), not on the ground */
  deck?: string;
  /** decks: not lower than this above the sea, metres */
  y?: number;
  /** decks: at least as high as this earlier one, so they run on from it */
  level?: string;
  /** n × m of them, `step` apart, centred on `at`; each gets its own seed; `skip`: the share left out */
  grid?: { n: [number, number]; step: [number, number]; skip?: number };
  /** seeds to vary over (default 6): each is one more model to hold */
  vary?: number;
  /** clutter: leave it out quietly where it doesn't fit (grids always do) */
  loose?: boolean;
}
export interface Site { id: string; at: XZ; yaw: number; items: Item[] }

export interface Choice { kit: string; p?: Params; weight?: number; vary?: number; /** clutter in its own frame, always loose */ with?: Item[] }
/** buildings and the like, side by side along a road, facing it */
export interface Row {
  id: string;
  road: string;
  /** right or left of the road as its data runs, `from` node to `to` node */
  side: 'r' | 'l';
  /** metres along the road (a negative number counts back from its end) */
  from?: number;
  to?: number;
  kits: Choice[];
  /** between neighbours, metres */
  gap: [number, number];
  /** from the road's edge to the fronts */
  setback: [number, number];
  /** names handed out in order to the kits that carry a sign */
  names?: string[];
  /** turned this far from facing the road, degrees (a billboard, toward the traffic) */
  turn?: number;
  seed?: number;
}

/** one thing after another along a road's edge or a path */
export interface Line {
  id: string;
  along: { road: string; side: 'r' | 'l'; off: number; from?: number; to?: number } | { path: XZ[] };
  kit: string;
  p?: Params;
  /** metres from one to the next; kits with a `w` are cut to fit when `fit` */
  step: number;
  fit?: boolean;
  /** which way fronts look: at the road, away from it, or down the line (`against`: back up it); paths: r and l of their direction */
  face?: 'road' | 'away' | 'along' | 'against' | 'r' | 'l';
  /** hang wires from each to the next */
  wires?: boolean;
  /** one height for neighbours, stepping only as the ground does (a seawall) */
  level?: boolean;
  /** the share left out, picked by the seed (cars at a kerb) */
  skip?: number;
  /** every nth gets these parameters too */
  every?: { n: number; p: Params };
  vary?: number;
}

/** plants and litter over open ground, worked out per chunk */
export interface Scatter {
  id: string;
  poly: XZ[];
  kits: Choice[];
  /** per hectare, before what is on a road, in water or under something is left out */
  perHa: number;
  /** only on these surfaces (data/surfaces.json) */
  on: string[];
  /** 0 even, 1 all in clumps with bare ground between */
  clump?: number;
  /** size of the clumps, metres */
  clumpSize?: number;
  /** metres from a road's edge */
  clear?: number;
  scale?: [number, number];
  /** not above or below these heights, metres */
  y?: [number, number];
  seed?: number;
}

export interface Layout {
  version: number;
  district: string;
  /** the junctions to sign: every road out gets a board and side roads get stop signs (default: all in the polygon) */
  signposts?: { nodes?: string[]; skip?: string[] };
  /** more names, handed out in order once a row's own run out: no two shops share one */
  names?: string[];
  sites: Site[];
  lines: Line[];
  rows: Row[];
  scatters: Scatter[];
}
