// What the kits are made of. Each material is one draw per chunk, so there are few of them: paint, colour and wear are
// vertex colours (kit/shape.ts), and the table says only what the surface underneath is. Texture ids are the CC0 Poly
// Haven sets already on Blob (src/engine/assets.json); nothing here needs a download. No three.js: materials.ts turns
// these into the look's own materials on the page.
import type { Surface } from '../../engine/look/surface';

/** a material: a Surface minus what is made on the page (its canvas maps) */
export type MatSpec = Omit<Surface, 'key' | 'map' | 'detail'> & {
  /** drawn on a canvas by materials.ts */
  canvas?: 'frond' | 'deadfrond' | 'reeds' | 'dunegrass' | 'leaves' | 'signs' | 'net' | 'chainlink' | 'interior' | 'stripes';
  /** the vertex colour is laid over a texture whose own colour is taken out first (only its grain stays) */
  painted?: boolean;
};

export const MATERIALS = {
  // walls
  siding: { color: '#ffffff', tex: 'weathered_plank_siding', tile: 2.4, painted: true },
  boards: { color: '#ffffff', tex: 'weathered_planks', tile: 2.2, painted: true },
  stucco: { color: '#ffffff', tex: 'white_stucco', tile: 3, painted: true },
  brick: { color: '#ffffff', tex: 'red_brick_03', tile: 2.2 },
  block: { color: '#ffffff', tex: 'concrete_block_wall', tile: 2.4, painted: true },
  stone: { color: '#ffffff', tex: 'mossy_stone_wall', tile: 3 },
  corrugated: { color: '#ffffff', tex: 'rusty_corrugated_iron', tile: 2.4, painted: true },
  shutter: { color: '#ffffff', tex: 'painted_metal_shutter', tile: 2, painted: true },
  // roofs
  rooftile: { color: '#ffffff', tex: 'clay_roof_tiles', tile: 2.2 },
  slate: { color: '#ffffff', tex: 'roof_slates_02', tile: 2.4 },
  // ground and structures
  concrete: { color: '#ffffff', tex: 'brushed_concrete', tile: 2.5 },
  paving: { color: '#ffffff', tex: 'concrete_pavement', tile: 2.2 },
  asphalt: { color: '#ffffff', tex: 'asphalt_02', tile: 7 }, // (as the roads')
  timber: { color: '#ffffff', tex: 'weathered_planks', tile: 2 },
  rust: { color: '#ffffff', tex: 'rusty_metal_02', tile: 2 },
  rock: { color: '#ffffff', tex: 'dry_riverbed_rock', tile: 4 },
  // plain, coloured by vertex
  paint: { color: '#ffffff', rough: 0.55 },
  gloss: { color: '#ffffff', rough: 0.28 },
  matte: { color: '#ffffff', rough: 0.9 },
  steel: { color: '#ffffff', rough: 0.42, metal: 0.75 },
  glass: { color: '#24343d', glass: true, flat: true, rough: 0.06 },
  room: { color: '#ffffff', canvas: 'interior', rough: 0.2, flat: true, glow: '#ffffff', glowI: 0.35 },
  lamp: { color: '#fff4dc', glow: '#ffe7b8', glowI: 1.6, flat: true },
  // drawn on a canvas
  signs: { color: '#ffffff', canvas: 'signs', rough: 0.6, flat: true },
  canvas: { color: '#ffffff', canvas: 'stripes', rough: 0.9 },
  frond: { color: '#ffffff', canvas: 'frond', cut: true, rough: 0.75 },
  deadfrond: { color: '#ffffff', canvas: 'deadfrond', cut: true, rough: 0.9 },
  reeds: { color: '#ffffff', canvas: 'reeds', cut: true, rough: 0.85 },
  dunegrass: { color: '#ffffff', canvas: 'dunegrass', cut: true, rough: 0.85 },
  leaves: { color: '#ffffff', canvas: 'leaves', cut: true, rough: 0.8 },
  net: { color: '#ffffff', canvas: 'net', cut: true, rough: 0.95 },
  chainlink: { color: '#ffffff', canvas: 'chainlink', cut: true, rough: 0.5, metal: 0.5 },
} satisfies Record<string, MatSpec>;

export type MatId = keyof typeof MATERIALS;

/** faded coastal paint: walls, then the trims that go with them */
export const COAST = {
  walls: ['#e9e2d3', '#a9c4cf', '#d9b98c', '#8fb0a3', '#e3cdb0', '#c9d3cf', '#d98f77', '#6f97ad', '#efe9dc', '#bfa98a'],
  trims: ['#f4f0e8', '#ffffff', '#2f4a57', '#efe3cc', '#33504b'],
  doors: ['#a8372c', '#1f5a66', '#d99a2b', '#274a6d', '#3f6a47', '#6e3b2c'],
  sheds: ['#8d9a9e', '#6f8a94', '#a65a45', '#c9c3b4', '#54707d', '#94a08c'],
  roofs: ['#b4664a', '#8e4f3c', '#a9785a'],
  containers: ['#a13a2b', '#24507a', '#2f6e5b', '#c98a2b', '#6b6f73', '#7e2f3a', '#d5d2c8', '#3a7f94'],
  hulls: ['#f0ede4', '#1f4d74', '#b03a2e', '#2f6f63', '#e2b13c', '#22303a'],
} as const;
