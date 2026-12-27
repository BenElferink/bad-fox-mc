# Bad Fox MC: Turf Wars mockup

A playable three.js mockup of Bad Fox MC: Turf Wars, in three directions for the world's look and setting. Each direction has the same three views:

- **Lobby**: the clubhouse lot as the Roll Call lobby. In a solo session the crew fills with your own foxes on their bikes (a demo wallet; pick how many foxes it holds), and only seats the wallet can't fill go to prospects, random foxes from the 6,000. A weekly leaderboard shows players by ADA Handle, or a shortened stake key without one. The job board, turf map and race start line are props.
- **Garage**: pick a fox and a guest bike. All 6,000 foxes hang as keys on the wall, coloured by skin, Den-style: click one, search by number, or light up a trait.
- **Game**: a playable Turf War slice. Ride out of the lot with your crew into a computer club's turf, hop off at their corner and take it in a brawl with your fox's back weapon (fists for wings and bare hands), with a HUD for turf control, crew, weapon and the minimap. Then ride on through the trees to the water. Autopilot plays it hands-free; take control any time (WASD or arrows, Space or click to swing, E to hop on or off; touch pads on phones).

| Direction | Setting | Rival club and corner | Waterfront |
|---|---|---|---|
| Saltmarsh Point (`harbor`) | Coastal town at golden hour, clapboard and stucco, palms and pines | Dockside Kings, the corner store on Gull Street | Marina with piers, boats and a lighthouse |
| Millrace (`mill`) | Misty brick mill town in a pine valley | Ironworks Crows, the loading yard on Kiln Street | Brick quay on a river, with a steel truss footbridge |
| Dry Wash (`desert`) | Desert strip at dusk, adobe shops, mesas | Mesa Vultures, the motel lot on Route 9 | Reservoir with a boat ramp and a curved dam |

Mockup only: one solo fight against a computer club, no multiplayer, no real game systems. The wallet, handles, stake keys and leaderboard are sample data.

URLs pick the view: `#harbor-lobby`, `#mill-garage`, `#desert-game`, and so on.

## Run it locally

The assets are not in git. Fetch the CC0 assets, prepare them with the project's own fox and bike files, then serve:

```bash
cd mockups/world-slice/tools && bun install --frozen-lockfile
```

```bash
ASSETS=/path/to/scratch bun fetch-assets.mjs
```

```bash
ASSETS=/path/to/scratch SEED=/path/to/.seed/prototype bun build-assets.mjs
```

```bash
ASSETS=/path/to/scratch PORT=5173 bun serve.mjs
```

Then open <http://localhost:5173/#harbor-lobby>. On localhost the page also exposes `window.__cap.shot(name)` and `window.__cap.record(seconds, name)`, which save PNG screenshots and WebM clips into `$ASSETS/captures`.

`SEED` is the project's prototype folder (fox parts, `traits.json`, `parts_local.json`, the guest bikes `moto0003/0004/0005/0007.glb` and the brand badge). Those are Bad Fox MC's own assets and stay out of this folder too.

## Published copy

The mockup is also published as a private Claude artifact. Artifacts can't serve `.glb` or `.hdr` files, so:

- the 1k lighting HDRs ship as RGBE-packed PNGs (`build-assets.mjs` writes them; `lib.js` `loadHDR` decodes them);
- the bikes, props and fox parts are uploaded as artifact assets, and `assets/manifest.json` maps each local path (`assets/bikes/…`, `assets/models/…`, `parts/…`) to its asset URL. `lib.js` resolves every model through that map. Locally there is no manifest, so the plain paths are used.

## Layout

- `src/index.html`: UI shell (direction and view switches, panels, leaderboard, game HUD, touch controls).
- `src/js/app.js`: renderer, post-processing, the three views, routing, the ride physics and the Turf War slice (crew, rivals, capture point, HUD).
- `src/js/fight.js`: back weapons taken from the back into the hands, weapon stats (reach, speed, damage), and the procedural walk, guard, swing and knockdown poses.
- `src/js/sample.js`: the demo wallet, rival clubs and the weekly leaderboard (sample data).
- `src/js/directions.js`: everything that differs between directions (sky, light, fog, palette, road path, terrain, water, building style, trees).
- `src/js/world.js`: sky dome, terrain, road ribbons, water, foliage placement.
- `src/js/town.js`: buildings, clubhouse, garage and key wall, waterfronts, props, signs.
- `src/js/foliage.js`: instanced trees, shrubs and grass with wind.
- `src/js/riders.js`, `src/js/fox.js`: bikes and the fox composer (`fox.js` is copied unchanged from the prototype).
- `tools/`: fetch, build and serve scripts.

## Assets and licences

Every third-party asset is CC0 1.0 (public domain), from [Poly Haven](https://polyhaven.com/license) and [ambientCG](https://docs.ambientcg.com/license/). `tools/fetch-assets.mjs` holds the exact list; keep it and this table in step.

| Source | Kind | Assets |
|---|---|---|
| Poly Haven | HDRI skies (4k sky dome as JPG, 1k lighting as an RGBE-packed PNG) | `evening_road_01_puresky` (Saltmarsh Point), `kloofendal_28d_misty_puresky` (Millrace), `qwantani_dusk_2_puresky` (Dry Wash) |
| ambientCG | PBR materials, 1K | `Asphalt026C`, `Asphalt031`, `Concrete034`, `Concrete046`, `Grass004`, `Ground037`, `Ground054`, `Ground080`, `Rock030`, `Gravel022`, `Bricks097`, `Plaster001`, `WoodSiding005`, `WoodSiding008`, `RoofingTiles006`, `CorrugatedSteel005`, `Planks012`, `PavingStones070` |
| ambientCG | Leaf atlases, 1K PNG | `LeafSet013`, `LeafSet019`, `LeafSet024` (cut into sprites for tree crowns) |
| Poly Haven | Models, glTF 1k (simplified, WebP textures) | `rollershutter_door`, `covered_car`, `Barrel_01`, `barrel_03`, `old_tyre`, `metal_trash_can`, `exterior_aircon_unit`, `metal_tool_chest`, `tool_cart`, `steel_frame_shelves_01`, `wooden_crate_01`, `painted_wooden_bench`, `wooden_picnic_table`, `standing_chalkboard_01`, `lifebuoy`, `ocean_buoy`, `utility_box_01`, `security_light`, `rock_07`, `rock_09`, `propane_tank`, `boombox` |

Code libraries: three.js 0.170 (MIT) from jsDelivr at runtime; gltf-transform, meshoptimizer and sharp (MIT / Apache-2.0) in the build tools. Fonts: Anton and Barlow (SIL OFL) from Google Fonts.

Everything else (buildings, roads, terrain, water normals, tree crowns, signs and the shop names on them) is generated in code. Shop and crew names are made up.
