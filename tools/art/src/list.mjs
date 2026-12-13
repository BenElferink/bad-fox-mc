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
  kloofendal_48d_partly_cloudy_puresky: 'Saltmarsh Point, sunny afternoon',
  qwantani_morning_puresky: 'Millrace, misty morning',
  qwantani_late_afternoon_puresky: 'Dry Wash, late afternoon',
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
  cracked_red_ground: { size: 1024, use: 'Dry Wash ground' },
  painted_metal_shutter: { size: 1024, use: 'shop shutters, loading doors' },
  rusty_metal_02: { size: 1024, use: 'Millrace ironwork, water tower' },
  leafy_grass: { size: 1024, use: 'Millrace verges and hills' },
  red_sand: { size: 1024, use: 'Dry Wash sand drifts' },
  dry_riverbed_rock: { size: 1024, use: 'the dry wash' },
  mossy_stone_wall: { size: 1024, use: 'Millrace race walls' },
  river_small_rocks: { size: 1024, use: 'Millrace race bed' },
};

/** Props, glTF 1k: meshes simplified to at most about 24k triangles, textures squeezed to WebP at most 512 px (props
 * are small on screen), meshopt-compressed. */
export const MODELS = {
  fire_hydrant: 'street dressing',
  street_lamp_01: 'Saltmarsh and Dry Wash street lights',
  water_manhole_cover: 'road dressing',
  metal_trash_can: 'street dressing',
  trashbag: 'street dressing',
  utility_box_01: 'street dressing',
  exterior_aircon_unit: 'wall dressing',
  wooden_crate_01: 'shop and dock dressing',
  Barrel_01: 'dock and yard dressing',
  barrel_03: 'yard dressing',
  propane_tank: 'gas station, motel',
  lifebuoy: 'Saltmarsh dock',
  painted_wooden_bench: 'Saltmarsh boardwalk',
  plastic_crate_01: 'shop dressing',
  metal_jerrycan: 'Dry Wash gas station',
  old_tyre: 'Dry Wash yard',
  quiver_tree_01: 'Dry Wash desert tree',
  namaqualand_boulder_02: 'Dry Wash rocks',
  cheiridopsis_succulent: 'Dry Wash and Saltmarsh succulents',
  wild_rooibos_bush: 'Dry Wash scrub',
  namaqualand_boulder_03: 'Dry Wash rocks',
  namaqualand_rocks_01: 'Dry Wash stones',
  coast_rocks_01: 'Saltmarsh shore rocks',
  rock_moss_set_01: 'Millrace mossy stones',
  grass_medium_01: 'Millrace and Saltmarsh grass tufts',
  covered_car: 'Dry Wash and Millrace lots',
  potted_plant_02: 'Saltmarsh shop plants',
  wooden_bucket_01: 'Saltmarsh dock dressing',
};
