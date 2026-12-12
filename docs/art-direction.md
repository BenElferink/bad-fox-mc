# Art direction (#17)

One street corner per district, each in three art styles, rendered live in the preview-only lab at `/lab/art`
(`?district=saltmarsh|millrace|drywash&style=grit|ink|toy`). Ben picks the style from these corners; the
frame-rate numbers and the renderer decision follow in a separate step (see the end).

## The corners

| District | Corner | Light | Cast |
|---|---|---|---|
| Saltmarsh Point (coast) | Gull St & Pier Rd: a clapboard bait shop, coffee shop, seawall, pier, lighthouse, boats, palms | golden hour, low sun | foxes #4804, #1165, #77; Vespa and scrambler parked; #911 riding the chopper |
| Millrace (river mill town) | Kiln St & Race Ln: four-storey brick mill with a ghost sign, engine house, dock, water tower, smokestack, diner with neon, the mill race and footbridge, rails | misty morning | foxes #3930, #5150, #2650; steampunk parked, #2177 on the hog; #1 riding the dirt bike |
| Dry Wash (desert) | Route 9 & Wash Rd: adobe motel with neon pole sign, gas station canopy and pumps, tin shed, power lines, mesas, quiver trees | dusk | foxes #2177, #3930, #5150; hog parked, #77 on the lowrider; #4804 riding the tron bike |

Foxes and bikes are the real trait library (the Blob manifest, composed by `src/fox/compose.ts`), posed and
mounted with the same rider rig as the trait preview.

## The three styles

- **Grit**: grounded and cinematic. Scanned CC0 PBR materials (1–2K), real HDR skies for light and background,
  soft sun shadows, ground-truth AO (GTAO), restrained bloom, AgX tone mapping, a filmic split-tone grade, vignette
  and grain. Closest to a modern open-world game.
- **Ink**: graphic novel. Three-tone cel shading, ink outlines drawn from depth and normal edges, halftone dots in
  the shade, paper grain, flat poster skies in each district's palette. No textures, so the lightest to download.
- **Toy**: soft stylised. Bevelled toy-box shapes, saturated painted colour with a gentle height gradient, a
  painted sky with drifting cloud, warm soft light, deep AO and a tilt-shift focus band on desktop.

All three share the same kit geometry (`src/lab/art/kit.ts`): buildings with recessed windows, piers, lintels,
shop fronts and awnings; streets with curbs, crosswalks and stop lines. Kit meshes are merged per material
(`bake`), so a whole corner is about 190–220 draw calls including the foxes and bikes.

## Renderer (so far)

three.js `WebGPURenderer` with TSL post-processing: one code path that runs on WebGPU where the browser has it and
falls back to its WebGL2 backend otherwise (`?backend=webgl` forces the fallback). WebGPU is on by default in
Chrome and Edge 113+, Safari 26 and Firefox 141+.

Scene size per corner: 0.9–2.1 M triangles (the composed foxes are most of it; Toy's bevels add the rest),
190–220 draw calls. Art per corner on first visit: about 11–13 MB in Grit, about 4 MB in Ink and Toy (no
textures), plus the fox and bike parts.

**Not measured yet**: frame rates on desktop, a throttled phone profile and the iOS Simulator, per style. That is a
heavy job that waits for its own go-ahead; the decision (WebGPU with WebGL2 fallback, or WebGL only) comes from
those numbers. The lab shows a live fps counter, but it is not a benchmark.

## Assets: what we build, what CC0 covers

**Built in code** (no assets): every building, street, sidewalk, sign, awning, fence, pier, water tower, canopy,
power line, hill and mesa. Signs are canvas textures, so names and neon are free to change.

**CC0 from Poly Haven** (`tools/art`; public domain, safe in this public repo): 3 HDR skies, 20 PBR texture sets
and 25 props (hydrant, lamps, fire escape, manhole, bins, crates, barrels, propane tank, lifebuoy, bench,
jerrycan, barrier, tyre, quiver tree, boulder, lights and more). `npm run fetch && npm run build && npm run upload`
in `tools/art` downloads, compresses (WebP textures, meshopt GLBs) and uploads them to Vercel Blob under `art/`;
only `src/lab/art/assets.json` (the URLs) is committed. Total on Blob: 30.7 MB (skies 4.2, textures 18.3,
models 8.2).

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
