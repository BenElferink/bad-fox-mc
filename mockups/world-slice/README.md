# World slice mockup

A playable three.js mockup of one slice of the Bad Fox MC world, in three directions for the look and setting. Each direction has the same three spots:

- **Lot**: the clubhouse lot as the Roll Call lobby. Your fox and four NPC foxes (solo session) stand beside their bikes, with a job board, a turf map and a street-race start line as props.
- **Garage**: pick a fox and a guest bike. All 6,000 foxes hang as keys on the wall, coloured by skin, Den-style: click one, search by number, or light up a trait.
- **Ride**: a short ride from the hood, through the trees, over a crest and down to the water. Cruise on autopilot or take the bars (WASD or arrows; touch pads on phones).

| Direction | Setting | Waterfront |
|---|---|---|
| Saltmarsh Point (`harbor`) | Coastal town at golden hour, clapboard and stucco, palms and pines | Marina with piers, boats and a lighthouse |
| Millrace (`mill`) | Misty brick mill town in a pine valley | Brick quay on a river, with a steel truss footbridge |
| Dry Wash (`desert`) | Desert strip at dusk, adobe shops, mesas | Reservoir with a boat ramp and a curved dam |

Mockup only: no multiplayer and no game modes. Jobs, races and turf on the props are set dressing.

URLs pick the view: `#harbor-lot`, `#mill-garage`, `#desert-ride`, and so on.

## Run it locally

The assets are not in git. Fetch the CC0 assets, prepare them with the project's own fox and bike files, then serve:

```bash
cd mockups/world-slice/tools && npm ci
```

```bash
ASSETS=/path/to/scratch node fetch-assets.mjs
```

```bash
ASSETS=/path/to/scratch SEED=/path/to/.seed/prototype node build-assets.mjs
```

```bash
ASSETS=/path/to/scratch PORT=5173 node serve.mjs
```

Then open <http://localhost:5173/#harbor-lot>. On localhost the page also exposes `window.__cap.shot(name)` and `window.__cap.record(seconds, name)`, which save PNG screenshots and WebM clips into `$ASSETS/captures`.

`SEED` is the project's prototype folder (fox parts, `traits.json`, `parts_local.json`, the guest bikes `moto0003/0004/0005/0007.glb` and the brand badge). Those are Bad Fox MC's own assets and stay out of this folder too.

## Published copy

The mockup is also published as a private Claude artifact. Artifacts can't serve `.glb` or `.hdr` files, so:

- the 1k lighting HDRs ship as RGBE-packed PNGs (`build-assets.mjs` writes them; `lib.js` `loadHDR` decodes them);
- the bikes, props and fox parts are uploaded as artifact assets, and `assets/manifest.json` maps each local path (`assets/bikes/…`, `assets/models/…`, `parts/…`) to its asset URL. `lib.js` resolves every model through that map. Locally there is no manifest, so the plain paths are used.

## Layout

- `src/index.html`: UI shell (direction and spot switches, panels, HUD, touch controls).
- `src/js/app.js`: renderer, post-processing, the three spots, routing and the ride physics.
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
