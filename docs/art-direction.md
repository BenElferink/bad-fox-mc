# Art direction (#17)

**Chosen style (Ben, 2026-12-13): Sunlit.** The game looks like Grit's detail and scanned materials with Toy's greens and
turquoise water, under a high, warm sun and a blue sky with fair-weather cumulus and thin high cloud. Grit, Ink and Toy
stay in the lab for reference.

One street corner per district, plus a seven-stop county tour, each in four art styles, rendered live in the
preview-only lab at `/lab/art`
(`?district=saltmarsh|millrace|drywash|forks|docks|causeway|ironbridge|pineridge|route9|oldmine&style=grit|sunlit|toy|ink`). Ben picked the style from these corners; the
frame-rate numbers and the renderer decision follow in a separate step (see the end).

## The corners

| District | Corner | Light | Cast |
|---|---|---|---|
| Saltmarsh Point (coast) | Gull St & Pier Rd on the bay: promenade and seawall with palms, the bait shop on its pile deck, clam shack, the pier with its gate, bunting and harbour master's hut, a dozen boats, beach, rocky headlands with cottages, the lighthouse | sunny day, partly cloudy | foxes #4804, #1165, #77; Vespa and scrambler parked; #911 riding the chopper |
| Millrace (river mill town) | Kiln St & Race Ln: four-storey brick mill and engine house standing in a stone mill race, the turning waterwheel, footbridges, ghost sign, water tower, smokestack, diner with neon, rails; the river winding down a valley of wooded hills | misty morning: blue sky, mist lying in the valley | foxes #3930, #5150, #2650; steampunk parked, #2177 on the hog; #1 riding the dirt bike |
| Dry Wash (desert) | Route 9 & Wash Rd: adobe motel office and rooms, neon pole sign, pool, covered car, gas station canopy and pumps, power lines, the dry wash and culvert, sand drifts, saguaros, agaves, scrub, boulders, mesas with strata and talus | late afternoon, clear | foxes #2177, #3930, #5150; hog parked, #77 on the lowrider; #4804 riding the tron bike |

## The county tour

Seven more places from Redtail County (`data/county/county.json`), in `src/lab/art/scenes.ts`. Each is built like a
corner, so all four styles render it, and borrows its district's light. The proof shoots them in Sunlit, the style
Ben is weighing up; the lab's "County tour" menu shows them in any style.

| Place | Scene | Shot | Cast |
|---|---|---|---|
| Three Forks | The Bad Fox MC clubhouse at Route 9 & Forks Rd: timber roadhouse with a false front carrying the club sign, a pole sign, rendered workshop with a roll-up door, gravel lot, a fingerpost to Saltmarsh, Millrace and Dry Wash where Forks Rd leaves the highway, close oaks with dense crowns, oaks on golden hills, power line | street level, the crew out front | #4804, #1165, #77, #3930; chopper, steampunk, scrambler parked, #2177 on the hog; #911 riding the tron bike |
| Saltmarsh | Container Docks, berth 2: two ship-to-shore cranes in weathered paint (box legs on wheeled bogies with hazard stripes, ladders, sill and portal beams, stiffened box-girder boom with walkways, apex and stays, machinery house, trolley with the operator's cab, hoist ropes, spreader and a box on the hook); the *Redtail Express* at the berth (a lofted hull with raked bow, red bottom and boot-top, plating, her name, deckhouse with rails, stair and a lifeboat hung from davits, wheelhouse, funnel, boxes on hatch covers) moored with lines to the bollards, fenders, a life ring on its post, the box yard | street level on the apron, the crew close | #2650, #5150; scrambler parked, #1 on the lowrider; #3930 riding the dirt bike under the crane |
| Saltmarsh | Marsh Causeway: the road on its embankment across the salt marsh and its pools, guide posts, a guard rail, the power line, the river-mouth bridge, hills round the bay | open road | #77 with the scrambler; #911 riding the chopper |
| Millrace | Iron Bridge: a two-span Pratt truss over the Tallow River on stone abutments, lamps, the mill town and its stack beyond, forested hills | street level onto the bridge | #3930, #2177; steampunk and hog parked; #1 riding the dirt bike |
| Millrace | Pine Ridge: the scenic pull-off on Pine Ridge Rd, close firs in dense whorls, the forested valley falling away to a gorge and Redtail Dam (a concrete arch with a crest road, parapets and lamps, a gated spillway pouring into a plunge pool, the powerhouse, the river below), the reservoir behind it and forested mountains beyond | wide vista | #5150, #2650 at the rail; dirt bike on its kickstand, #4804 on the scrambler; #911 riding the chopper |
| Dry Wash | Route 9: the open highway between the Twin Mesas, guide posts, power line, saguaros and agaves | open road, close fox and bike | #2177 with the hog; #4804 riding the tron bike |
| Dry Wash | Old Mine: Redtail Mine No. 3's headframe and sheave wheels, hoist house, ore bin and track with a cart, tailings heaps | street level under the headframe | #1165, #5150, #77; dirt bike and lowrider parked |

Sunlit adds fair-weather cumulus and thin high cloud to its sky (a shader, no new art). Painted steel and hull plating are
canvas detail maps (plate seams, bolts, chips, rust runs) multiplied into the colour in Grit and Sunlit, so the tour
needs no new files.

Foxes and bikes are the real trait library (the Blob manifest, composed by `src/fox/compose.ts`), posed and
mounted with the same rider rig as the trait preview.

## The four styles

- **Grit**: grounded and cinematic. Scanned CC0 PBR materials (1–2K), real HDR skies for light and background,
  soft sun shadows, ground-truth AO (GTAO), restrained bloom, AgX tone mapping, a filmic split-tone grade, vignette
  and grain. Walls weather in the shader (rising damp, rain streaks, patches); water has rippling normals.
  Closest to a modern open-world game.
- **Sunlit**: Grit's world on a clear, warm day, between Grit and Toy. The same geometry, scanned materials,
  weathering, AO and shadows as Grit, under a higher, warmer and brighter sun and a clear blue sky. The shade is
  lit by the blue sky, so it reads cool and open; there is no haze at street level, only a little blue in the
  distance. Grass, leaves and plants take Toy's richer greens and water takes Toy's turquoise, on Grit's textures.
  ACES tone mapping with a brighter, more saturated and warmer grade. It leaves out Toy's bloom, soft focus, flat
  shading, painted colours and cartoon clouds.
- **Ink**: graphic novel. Three-tone cel shading, ink outlines drawn from depth and normal edges (fading out in the
  distance), halftone dots in the shade, paper grain, a poster sky with flat clouds in each district's palette. No
  textures, so the lightest to download.
- **Toy**: soft stylised. Bevelled toy-box shapes, saturated painted colour with a gentle height gradient, a
  painted sky with soft cloud, warm soft light, deep AO and a tilt-shift focus band on desktop.

All four share the same geometry (Sunlit uses Grit's realistic trees in Millrace). `src/lab/art/kit.ts` builds the town: buildings with recessed windows,
piers, lintels, shop fronts, awnings, shutters, window boxes, doors with steps, downpipes, gutters, chimneys and
rooftop clutter; streets with curbs, crosswalks and stop lines. `src/lab/art/nature.ts` builds the land: noise
terrain painted per vertex (rock strata on steep faces), palms with curved ringed trunks and cut-out fronds,
instanced pine forests, banks of mist, saguaros, agaves and bushes. Kit meshes are merged per material (`bake`);
a whole corner is about 250–410 draw calls including the foxes and bikes.

## Renderer (so far)

three.js `WebGPURenderer` with TSL post-processing: one code path that runs on WebGPU where the browser has it and
falls back to its WebGL2 backend otherwise (`?backend=webgl` forces the fallback). WebGPU is on by default in
Chrome and Edge 113+, Safari 26 and Firefox 141+.

Scene size per corner: 1.1–2.6 M triangles (the composed foxes, the terrain and the forests are most of it;
Toy's bevels add more), 250–410 draw calls. Scanned props are simplified to about 24k triangles each when they are
built. Art per corner on first visit: about 15–30 MB in Grit and Sunlit, less in Ink and Toy (no textures), plus the fox and
bike parts.

**Not measured yet**: frame rates on desktop, a throttled phone profile and the iOS Simulator, per style. That is a
heavy job that waits for its own go-ahead; the decision (WebGPU with WebGL2 fallback, or WebGL only) comes from
those numbers. The lab shows a live fps counter, but it is not a benchmark.

## Assets: what we build, what CC0 covers

**Built in code** (no assets): every building, street, sidewalk, sign, awning, fence, pier, boat, lighthouse,
waterwheel, mill race, water tower, canopy, power line, terrain, palm, pine, cactus and mesa. Signs, posters and
graffiti are canvas textures, so names and neon are free to change.

**CC0 from Poly Haven** (`tools/art`; public domain, safe in this public repo): 3 HDR skies, 24 PBR texture sets
(asphalt, brick, planks, sand, grass, mossy stone, river rocks and more) and 28 props (hydrant, lamp, manhole,
bins, crates, barrels, propane tank, lifebuoy, bench, jerrycan, tyre, quiver tree, succulents, rooibos bush,
boulders, coast rocks, mossy rocks, grass, covered car, potted plant, bucket and more).
`npm run fetch && npm run build && npm run upload` in `tools/art` downloads, compresses (WebP textures,
simplified meshopt GLBs) and uploads them to Vercel Blob under `art/`; only `src/lab/art/assets.json` (the URLs)
is committed. Total: 34.0 MB (skies 4.1, textures 22.0, models 7.9).

Blob URLs carry each file's content hash, so `node src/publish.mjs --plan` writes the manifest without any
credentials and lists the files that are not on Blob yet. Uploading needs the Blob token and is Ben's step; until
then the capture tool serves those files from the local build (`LOCAL_ART`).

**Other CC0 sources** for the full districts: [ambientCG](https://ambientcg.com) (materials),
[Kenney](https://kenney.nl) (city, road and vehicle kits), [Quaternius](https://quaternius.com) (nature, buildings,
props), [KayKit](https://kaylousberg.itch.io) (stylised kits; fits Toy). All CC0.

What CC0 does not cover well: hero vehicles other than the bikes (cars, trucks, boats at close range), dense
vegetation that holds up at street level, and a large consistent set of building facades for Grit.

## Paid options (Ben's call; nothing bought)

Prices re-checked 12 Dec 2026 from store listings and price trackers; sales move them a lot.

| Option | Price | Licence | Fits | Catch |
|---|---|---|---|---|
| Synty POLYGON City Pack | $19.99 list on syntystore.com (Unity store about $10 on sale) | one-time, any engine | Toy (low-poly) | raw asset files may not be redistributed: can't go in this public repo |
| Synty POLYGON Western Pack | $29.99 list, $15 on sale | one-time, any engine | Toy, Dry Wash | same |
| Synty subscription (whole library, 150+ packs) | from $30/month | while subscribed | Toy | same; stopping the subscription matters for new work |
| KitBash3D single kit | from about $47.50 (individual licence) | one-time; Small Business tier for companies of 50 or fewer | Grit | same; no AI training on subscription assets |
| KitBash3D library subscription | about $708/year (individual) | individual; teams need a Teams plan | Grit | same |
| Quixel Megascans on Fab | free since Nov 2026 | Fab Standard Licence, not CC0 | Grit | needs an Epic account; no standalone redistribution, so not in this repo |

**The catch for all paid options**: this repo is public and the game loads its assets from public URLs. Any paid
or Fab asset would need a private source repo for the raw files and a build that ships only optimised, merged
game meshes, and the licence must allow serving those in a web game. Recommendation: build the districts on
code-built geometry plus CC0, and buy only to fill a named gap once a style is picked.

Sources: [Synty City Pack](https://judge.me/reviews/stores/syntystore.com/products/polygon-city-pack),
[City Pack price history](https://asset-prices.xamin.it/asset/polygon-city-pack-art-by-synty-95214),
[Synty Western Pack](https://syntystore.com/products/polygon-western-pack),
[KitBash3D FilmSet kit pricing](https://digitalproduction.com/2026/05/08/filmset-kit-lands-in-kitbash3d/),
[KitBash3D plans](https://www.thegeeksclub.com/platforms/kitbash3d/),
[Megascans free again](https://digitalproduction.com/2026/11/13/quixel-megascans-free-again/),
[Megascans licence notes](https://3dxdev.com/assets/quixel-megascans-free-fab/).

## Proof screenshots

`tools/art/src/capture.mjs` takes every corner in every style at desktop (1600×900) and phone (390×844) size from
one muted headless Chromium against a dev server or preview; `src/grid.mjs` makes the contact sheets.
