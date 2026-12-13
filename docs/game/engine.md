# The game engine

The engine behind Turf Wars ([#21](https://github.com/BenElferink/bad-fox-mc/issues/21)). It lives in `src/engine/` and is
shown on the preview-only `/play` page. Gameplay (turf, clubs, objectives) is not part of it: the engine draws Redtail County from
its data, and later gives it physics, streaming, quality tiers and input.

It lands in three PRs:

1. **Look and route** (this one): the Sunlit look shared with `/lab/art`, the county built from data, and `/play`.
2. **Physics and streaming**: Rapier, a bike whose grip comes from the surface table, ground chunks built in a worker with
   colliders.
3. **Tiers and input**: desktop and phone quality tiers that adjust themselves, keyboard, gamepad and touch, and the frame-rate
   budget check.

## Files

| Path | What |
|---|---|
| `data/surfaces.json` | What the ground is made of: grip, rolling resistance, bumps, top-speed factor, colour and texture per surface |
| `data/county/county.json` | The map. The engine also reads `light` (sky, sun, fog), each district's `offroad`, `shore` and `terrain`, and water `surface` |
| `data/county/rules.json` | Road classes: width, top speed, `surface` and `grade` (the steepest slope the road may have) |
| `src/engine/assets.ts`, `assets.json` | The Vercel Blob manifest of CC0 Poly Haven art, shared with `/lab/art` |
| `src/engine/noise.ts` | Value noise and fbm, shared with `/lab/art` |
| `src/engine/look/` | The Sunlit look: `surface.ts` (the material description), `light.ts` (sun, shadows, sky), `materials.ts` (PBR materials, terrain colour and texture blend), `sunlit.ts` (the post pipeline: GTAO, bloom, grading) |
| `src/engine/county/load.ts` | Checks the three data files against each other and names every problem with its path |
| `src/engine/county/world.ts` | The county as functions: height, surface and road at any point |
| `src/engine/county/mesh.ts`, `scene.ts` | Ground tiles, the land out to the horizon, roads, bridges and water as meshes |
| `src/play/` | `/play`: loads the county, picks the quality tier, frames a view |
| `tools/play/` | Headless screenshots of `/play` for PR proof |

## One look, two pages

`/lab/art` picked **Sunlit** on [#17](https://github.com/BenElferink/bad-fox-mc/issues/17). Its code moved to `src/engine/look/`
and the lab now calls it from there, so there is one Sunlit and the lab keeps showing what the game will look like. The move was
proven by identical draw and triangle counts and before/after shots of a corner and a tour stop.

## The ground

`buildWorld(county, rules, surfaces)` turns the data into `height(x, z)` and `ground(x, z)` (height, surface, road, water). It is
deterministic and has no three.js in it, so the physics worker and tests use it as is. Height is built in three layers:

1. **Natural ground.** Each district's `terrain` (base height, relief, feature scale, optional mesa strata) as fbm hills. Districts
   blend over 300 m along borders that wander by up to 160 m, so no border is a straight line. The mesa landmarks stand on
   it as the lab's Dry Wash mesas: a flat, slightly uneven cap on sheer walls over a talus apron, stretched along whichever
   bearing keeps them clear of every road.
2. **Water.** The sea sits at 0 m and its polygon carries on past the county's edge. The reservoir, the marsh and the wash are carved
   into the ground. A lake's or marsh's polygon is only a guide: its shore is rounded off and wanders in coves and headlands
   (`shoreline`), and a lake's bed shelves gently from a shore just above the water. A river's level falls downstream and stays under both its banks; its channel shelves up to the water's edge,
   then a low bank, a floodplain whose width wanders, and valley sides that start gentle and steepen into the hills.
3. **Roads.** Each road gets a height profile: its ends meet at the junction's height, the profile is smoothed per class and then
   held under the class `grade` (a highway never climbs more than 6%). Where a road crosses open water it becomes a deck at least
   4 m above the water. The ground is graded flat across the road and eased back to the hills over a 14 m shoulder.

`ground(x, z).surface` is a key into `data/surfaces.json`: the road's class surface on a road, the water's surface in the marsh and
the wash, `water` in open water, the district's `shore` surface along the sea, and its `offroad` surface elsewhere. Changing grip is a data edit.

## The meshes

- **Ground tiles** of 256 m, finer near the view (4 m cells close by, 8 m, then 16 m; always 4 m under a mesa, so its walls
  stay sheer from across the county), with skirts so tiles of different detail
  meet without cracks. Colour comes from the surface table, blended by district weight; steep faces turn to rock; in a district with strata (Dry Wash) they take the lab's cliff colours, bands of rust,
  terracotta, cream and red wandering up the face, and a mesa's cap is redder caprock. Up to four
  ground texture sets (the lab's Poly Haven grass, dirt and sand) are blended by a per-vertex weight from the surface data:
  colour grain (each set over its own average colour, so the data keeps the hue), normal, roughness and AO, with a finer
  normal within about 40 m of the camera. Steep faces, and more of the slopes the higher the ground, take scanned rock
  (`dry_riverbed_rock`) projected from the side (triplanar), so it never stretches down a cliff. Wide, slow patches of
  tint (drier and warmer, or deeper and cooler) keep a field from reading as one flat colour.
- **The horizon**: one coarse mesh from the tiles' edge out to 32 km. Past 15 km the haze turns into the sky's own pale horizon colour and closes in by 31 km, so the land fades into the distance and its edge never shows.
- **Roads**: strips along each smoothed road sitting just above a bed graded flat 2.5 m past each edge, with a verge, painted and
  shaded like the ground round it, sloping down into the land, and the class's `markings` (edge lines, a double yellow or a dashed
  centre) as one mipmapped texture over the deck, so far lines fade out instead of breaking up. Narrower
  roads stop square far enough into a junction that both their corners are under the wider road; where just two roads join they share a mitred end. Bridges get a deck, parapets,
  a soffit, and piers every 28 m on footings where they stand in water.
- **Water**: the sea, the reservoir, the marsh and the river as flat sheets with a ripple normal. The river's sheet is coloured by
  the depth beneath it, sandy in the shallows and dark over the channel, and the ground just above any water's edge is damp and darker.

## `/play`

`/play` is left out of production builds, like `/lab` (`vite.preview.ts`; its test checks the gate fails closed). URL options:

| Option | Values |
|---|---|
| `view` | `forks` (default), `harbor`, `ironbridge`, `drywash`, `overview` |
| `tier` | `desktop`, `phone` (default: picked from the device) |
| `backend` | `webgl` forces the WebGL 2 fallback instead of WebGPU |
| `ui` | `0` hides the bar and card, for screenshots |

```bash
npm run dev
```

Then open <http://localhost:5173/play>.

Screenshots for a PR (one muted headless Chromium; the dev server must be running):

```bash
cd tools/play && npm ci && BASE=http://localhost:5173 OUT=/tmp/play-shots node src/capture.mjs desktop phone
```
