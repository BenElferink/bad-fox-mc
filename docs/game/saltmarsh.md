# Saltmarsh Point

The first district ([#23](https://github.com/BenElferink/bad-fox-mc/issues/23)): a working harbour town on the west coast, in the
Sunlit look. How districts work is in [districts.md](districts.md); the data is `data/county/saltmarsh/layout.json`.

## Places

| Place | What stands there | `/play` view |
|---|---|---|
| Harbour town: Harbor Way, Gull Street, the promenade | Named shops wall to wall, sidewalks, lamps, palms, poles and wires, cars at the kerb, cottages behind | `sm_harbor`, `sm_gull`, `sm_promenade`, `sm_over` |
| Fish Market | The market hall, stalls under umbrellas on a paved plaza | `sm_market` |
| Fish quay | A timber quay with trawlers and skiffs alongside, nets and pots | `sm_fishquay` |
| Container docks | A concrete quay, three cranes, container stacks, a ship at berth, warehouses on Dock Road, a wagon siding | `sm_docks`, `sm_quay` |
| Kings' Boathouse | The hall on its deck against the seawall, a jetty with sloops | `sm_boathouse` |
| Gull Pier | 150 m of boardwalk with a café at its end | `sm_pier` |
| Boatyard | Sheds, boats on cradles, a travel lift | `sm_boatyard` |
| Marsh Bait & Fuel | A canopy, a shop, a forecourt | `sm_bait` |
| Causeway and marsh | Guard rails and posts over reeds and cordgrass | `sm_causeway` |
| North Beach | Beach huts, a lifeguard tower, parasols, dunes | `sm_beach` |
| Lighthouse Point | The lighthouse, the keeper's cottage, coast rocks | `sm_light` |
| Old Fort | A ruined square of walls | `sm_fort` |

Open them at `/play?district=saltmarsh&view=<id>`.

## Art list

Nothing here has been downloaded or modelled in Blender yet. The 21 models are approved; the textures wait for
their date. Every fetched item is **CC0 1.0 from [Poly Haven](https://polyhaven.com/license)**,
through `tools/art` to Vercel Blob. "Download" is the size Poly Haven lists for the 1k files. "Shipped" is an estimate from
the models and textures already on Blob, which came out at 0.07–0.55 MB and 0.15–1.2 MB each.

### Already on Blob, to place

`coast_rocks_01`, `grass_medium_01`, `rock_moss_set_01`, `street_lamp_01`, `fire_hydrant`, `utility_box_01`, `metal_trash_can`,
`trashbag`, `exterior_aircon_unit`, `lifebuoy`, `painted_wooden_bench`, `wooden_crate_01`, `plastic_crate_01`, `Barrel_01`, `barrel_03`,
`old_tyre`, `wooden_bucket_01`, `potted_plant_02`, `covered_car`, `propane_tank`. They replace the nearest level of detail of the
matching code-built props; the code-built ones stay for the distance. No download.

### To fetch: models

| Model | Where it goes | Download | Shipped |
|---|---|---|---|
| [shrub_02](https://polyhaven.com/a/shrub_02), [shrub_03](https://polyhaven.com/a/shrub_03), [shrub_04](https://polyhaven.com/a/shrub_04) | Gardens, dunes, verges | 5.5 MB | 1.4 MB |
| [shrub_sorrel_01](https://polyhaven.com/a/shrub_sorrel_01), [weed_plant_02](https://polyhaven.com/a/weed_plant_02), [nettle_plant](https://polyhaven.com/a/nettle_plant) | Foot of walls, fences and kerbs | 5.7 MB | 1.2 MB |
| [grass_bermuda_01](https://polyhaven.com/a/grass_bermuda_01), [dandelion_01](https://polyhaven.com/a/dandelion_01) | Lawns, sidewalk edges | 4.6 MB | 1.0 MB |
| [rock_07](https://polyhaven.com/a/rock_07), [rock_09](https://polyhaven.com/a/rock_09) | Lighthouse Point, the fort | 4.1 MB | 0.8 MB |
| [ocean_buoy](https://polyhaven.com/a/ocean_buoy) | Harbour mouth, boatyard | 3.0 MB | 0.3 MB |
| [hand_truck](https://polyhaven.com/a/hand_truck), [plastic_crate_03](https://polyhaven.com/a/plastic_crate_03), [wooden_crate_02](https://polyhaven.com/a/wooden_crate_02) | Fish Market, quays, shop backs | 8.8 MB | 1.0 MB |
| [wooden_barrels_01](https://polyhaven.com/a/wooden_barrels_01) | Fish quay, boathouse | 7.5 MB | 0.4 MB |
| [outdoor_table_chair_set_01](https://polyhaven.com/a/outdoor_table_chair_set_01), [wooden_picnic_table](https://polyhaven.com/a/wooden_picnic_table) | Cafés, the pier, the beach | 5.6 MB | 0.7 MB |
| [concrete_road_barrier_02](https://polyhaven.com/a/concrete_road_barrier_02), [portable_generator](https://polyhaven.com/a/portable_generator), [wooden_ladder](https://polyhaven.com/a/wooden_ladder) | Docks, boatyard | 9.0 MB | 1.0 MB |
| [dead_tree_trunk](https://polyhaven.com/a/dead_tree_trunk) | Driftwood on North Beach | 4.8 MB | 0.4 MB |
| **21 models** | | **about 58 MB** | **about 8 MB** |

### To fetch: textures (not before 2027-01-03)

| Texture | Replaces | Download | Shipped |
|---|---|---|---|
| [coast_sand_01](https://polyhaven.com/a/coast_sand_01) | `red_sand`, tinted, on the beach | 2.8 MB | 0.6 MB |
| [damp_beach_sand](https://polyhaven.com/a/damp_beach_sand) | The wet band at the waterline | 2.1 MB | 0.5 MB |
| [brown_mud_03](https://polyhaven.com/a/brown_mud_03) | Flat colour on the marsh | 2.0 MB | 0.6 MB |
| [container_side](https://polyhaven.com/a/container_side) | Code-built ribs on containers, up close | 1.6 MB | 0.4 MB |
| [weathered_brown_planks](https://polyhaven.com/a/weathered_brown_planks) | One of two uses of `weathered_planks`, so quays and house boards differ | 0.7 MB | 0.3 MB |
| [concrete_wall_006](https://polyhaven.com/a/concrete_wall_006) | `brushed_concrete` on the seawall and quay faces | 2.9 MB | 0.6 MB |
| [corrugated_iron_02](https://polyhaven.com/a/corrugated_iron_02) | `rusty_corrugated_iron` on sheds that are painted, not rusted | 2.0 MB | 0.4 MB |
| **7 textures** | | **about 14 MB** | **about 3.4 MB** |

### To model (Poly Haven has none)

| Model | Where it goes | How | Shipped |
|---|---|---|---|
| Close-range parked cars, a pickup and a van, no real make | Kerbs, forecourt, market, docks, driveways: the nearest level of the `vehicle` kit | Blender, our own work | 1.5 MB |
| A forklift and a dock tractor with trailer | Docks | Blender, our own work | 0.6 MB |
| A close-range palm (trunk rings, separate fronds) | Streets and promenade; the code-built palm stays for the distance | Blender, our own work | 0.5 MB |
| Gulls, on posts and in the air | Harbour | Blender, our own work | 0.1 MB |

Until then the `vehicle` kit draws all of them in code at every distance: a saloon, a hatchback, a pickup and a van in ten
paints. It stays as the distant levels. Nothing is bought.
