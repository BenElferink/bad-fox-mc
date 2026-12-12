// Every third-party asset of the /lab/art scenes: all CC0 1.0 from Poly Haven (https://polyhaven.com/license).
// Keep this list and docs/art-direction.md in step. Nothing under any other licence goes in this public repo.
import os from 'node:os';
import path from 'node:path';

export const ASSETS = process.env.ASSETS || path.join(os.tmpdir(), 'bfmc-art-assets');
export const RAW = path.join(ASSETS, 'raw');
export const OUT = path.join(ASSETS, 'out');
export const UA = { 'User-Agent': 'bfmc-art-direction-asset-fetch' };

/** Skies: the 1k HDR lights the scene (PMREM), the 4k one becomes an 8-bit background JPG. */
export const HDRI = {
  evening_road_01_puresky: 'Saltmarsh Point, golden hour',
  kloofendal_28d_misty_puresky: 'Millrace, misty morning',
  qwantani_dusk_2_puresky: 'Dry Wash, dusk',
};

/** PBR textures (colour, GL normal, AO/rough/metal packed as ARM), for the Grit style. size: 1024 or 2048. */
export const TEXTURES = {
  asphalt_02: { size: 2048, use: 'road, Saltmarsh and Millrace' },
  worn_asphalt: { size: 2048, use: 'road, Dry Wash' },
  concrete_pavement: { size: 1024, use: 'sidewalks' },
  brushed_concrete: { size: 1024, use: 'curbs, trim, canopy' },
  cobblestone_pavement: { size: 1024, use: 'Millrace street and yard' },
  brick_pavement_02: { size: 1024, use: 'Millrace sidewalks' },
  red_brick_03: { size: 1024, use: 'Millrace mill walls' },
  white_stucco: { size: 1024, use: 'Saltmarsh stucco' },
  weathered_plank_siding: { size: 1024, use: 'Saltmarsh clapboard' },
  blue_painted_planks: { size: 1024, use: 'Saltmarsh painted boards' },
  concrete_block_wall: { size: 1024, use: 'Dry Wash cinderblock' },
  clay_plaster: { size: 1024, use: 'Dry Wash adobe plaster' },
  rusty_corrugated_iron: { size: 1024, use: 'Dry Wash sheds, roofs' },
  clay_roof_tiles: { size: 1024, use: 'Saltmarsh roofs' },
  roof_slates_02: { size: 1024, use: 'Millrace roofs' },
  weathered_planks: { size: 1024, use: 'boardwalk, dock, loading dock' },
  coast_sand_01: { size: 1024, use: 'Saltmarsh beach sand' },
  cracked_red_ground: { size: 1024, use: 'Dry Wash ground' },
  painted_metal_shutter: { size: 1024, use: 'shop shutters, loading doors' },
  rusty_metal_02: { size: 1024, use: 'Millrace ironwork, water tower' },
};

/** Props, glTF 1k: textures squeezed to WebP at most 512 px (props are small on screen), meshopt-compressed. */
export const MODELS = {
  fire_hydrant: 'street dressing',
  street_lamp_01: 'Saltmarsh and Dry Wash street lights',
  street_lamp_02: 'Millrace street lights',
  modular_fire_escape: 'Millrace fire escape',
  water_manhole_cover: 'road dressing',
  metal_trash_can: 'street dressing',
  trashbag: 'street dressing',
  utility_box_01: 'street dressing',
  power_box_01: 'wall dressing',
  exterior_aircon_unit: 'wall dressing',
  wooden_crate_01: 'shop and dock dressing',
  Barrel_01: 'dock and yard dressing',
  barrel_03: 'yard dressing',
  propane_tank: 'gas station, motel',
  lifebuoy: 'Saltmarsh dock',
  painted_wooden_bench: 'Saltmarsh boardwalk',
  plastic_crate_01: 'shop dressing',
  cardboard_box_01: 'shop dressing',
  metal_jerrycan: 'Dry Wash gas station',
  concrete_road_barrier: 'Millrace and Dry Wash',
  old_tyre: 'Dry Wash yard',
  quiver_tree_01: 'Dry Wash desert tree',
  namaqualand_boulder_02: 'Dry Wash rocks',
  security_light: 'wall lights',
  hanging_industrial_lamp: 'Millrace loading dock light',
};
