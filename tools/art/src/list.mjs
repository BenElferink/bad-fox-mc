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

/** What a district adds, fetched by its name (`bun src/fetch.mjs saltmarsh`). mb: what Poly Haven lists for the 1k
 * files; tris: the triangles it is simplified to (small things that stand in their hundreds get few). */
export const SETS = {
  // #23, docs/game/saltmarsh.md: 21 models, 58.5 MB
  saltmarsh: {
    models: {
      shrub_02: { mb: 2.0, tris: 6000, use: 'gardens, dunes, verges' },
      shrub_03: { mb: 1.6, tris: 3000, use: 'gardens, dunes, verges' },
      shrub_04: { mb: 1.9, tris: 4000, use: 'gardens, dunes, verges' },
      shrub_sorrel_01: { mb: 1.2, tris: 1500, use: 'the foot of walls and fences' },
      weed_plant_02: { mb: 2.0, tris: 2500, use: 'the foot of walls, kerbs' },
      nettle_plant: { mb: 2.5, tris: 3000, use: 'the foot of walls and fences' },
      grass_bermuda_01: { mb: 1.5, tris: 6000, use: 'lawns, sidewalk edges' },
      dandelion_01: { mb: 3.1, tris: 2500, use: 'lawns, sidewalk edges' },
      rock_07: { mb: 2.2, tris: 1200, use: 'loose stones (30 cm), Lighthouse Point and the fort' },
      rock_09: { mb: 2.0, tris: 600, use: 'loose stones (15 cm), Lighthouse Point and the fort' },
      ocean_buoy: { mb: 3.0, tris: 8000, use: 'harbour mouth, boatyard' },
      hand_truck: { mb: 3.2, tris: 6000, use: 'Fish Market, quays, shop backs' },
      plastic_crate_03: { mb: 3.3, tris: 3000, use: 'Fish Market, quays, shop backs' },
      wooden_crate_02: { mb: 2.2, tris: 3000, use: 'Fish Market, quays, shop backs' },
      wooden_barrels_01: { mb: 7.5, tris: 10000, use: 'fish quay, boathouse' },
      outdoor_table_chair_set_01: { mb: 1.2, tris: 8000, use: 'cafés, the pier' },
      wooden_picnic_table: { mb: 4.3, tris: 6000, use: 'the pier, the beach' },
      concrete_road_barrier_02: { mb: 2.9, tris: 3000, use: 'docks' },
      portable_generator: { mb: 3.4, tris: 8000, use: 'docks, boatyard' },
      wooden_ladder: { mb: 2.6, tris: 3000, use: 'boatyard' },
      dead_tree_trunk: { mb: 4.8, tris: 8000, use: 'driftwood, North Beach' },
    },
  },
  // #23: 7 texture sets, 14.1 MB; the disk has no room for new textures before this date
  'saltmarsh-textures': {
    notBefore: '2027-01-03T00:10:00Z',
    textures: {
      coast_sand_01: { mb: 2.8, size: 1024, use: 'beaches and dunes' },
      damp_beach_sand: { mb: 2.1, size: 1024, use: 'the wet band at the waterline' },
      brown_mud_03: { mb: 2.0, size: 1024, use: 'the marsh' },
      container_side: { mb: 1.6, size: 1024, use: 'containers up close' },
      weathered_brown_planks: { mb: 0.7, size: 1024, use: 'quays and piers' },
      concrete_wall_006: { mb: 2.9, size: 1024, use: 'seawall and quay faces' },
      corrugated_iron_02: { mb: 2.0, size: 1024, use: 'painted sheds' },
    },
  },
};

/** Our own models, written to $ASSETS/raw/own by Blender (tools/art/blender). They come with their levels of detail in
 * them (meshes L0 to L3), so the build only packs them. */
export const OWN = {
  vehicle_car: 'Saltmarsh kerbs and drives: a saloon of no real make',
  vehicle_hatch: 'Saltmarsh kerbs and drives: a hatchback of no real make',
  vehicle_pickup: 'Saltmarsh docks, boatyard and drives: a pickup of no real make',
  vehicle_van: 'Saltmarsh market, docks and shops: a van of no real make',
};

/** the lab's own assets and every set's, by id */
const sets = Object.values(SETS);
export const ALL_TEXTURES = Object.assign({}, TEXTURES, ...sets.map((s) => s.textures ?? {}));
export const ALL_MODELS = Object.assign({}, Object.fromEntries(Object.entries(MODELS).map(([id, use]) => [id, { use }])), ...sets.map((s) => s.models ?? {}));
