# Districts

How a district of Redtail County is built: what is shared code, what is data, and how to make the next one. Saltmarsh Point
([#23](https://github.com/BenElferink/bad-fox-mc/issues/23)) is the first; its places and art list are in [saltmarsh.md](saltmarsh.md).

The county ([county.md](county.md)) already gives the land, water and roads. A district adds what stands on them.

## What is shared, what is a district's own

| | Path | For Millrace and Dry Wash |
|---|---|---|
| **District data** | `data/county/<id>/layout.json` | New file. Nearly all of a district's work |
| **Entry points** | `src/districts/<id>/`: `layout.ts` (loads the data), `worker.ts` and `index.ts` (a few lines each), `views.ts` (cameras), `<id>.test.ts`; and `src/play/plugins/<id>.ts`, which registers it with `/play` | Copy Saltmarsh's and change the names and the `id` |
| **Kits** | `src/districts/kit/`: models as code | Reuse; add what the district lacks (a mill, a mesa motel) |
| **Layout engine** | `src/districts/layout/` | Reuse as is |
| **Engine** | `src/engine/` | Not touched by districts |

## The layout file

Coordinates are county metres: x east, z south. A model's front is its +z. `yaw` is in degrees: 0 faces south, 90 faces east.
The types, with a comment on each field, are in `src/districts/layout/types.ts`.

| Part | What it places | Where it doesn't fit |
|---|---|---|
| `sites` | Things set by hand in a local frame (a market, a quay): `at` is [right, out]. `deck` stands an item on a deck, `grid` repeats it | Reported in `dropped`, and the test fails. Grids and `loose` clutter are left out |
| `lines` | One thing after another along a road's edge or a path: poles and wires, lamps, sidewalks, fences, seawalls, cars at the kerb (`skip` leaves some out) | That one is skipped |
| `rows` | Buildings side by side along a road, facing it, picked by weight, with clutter (`with`) round each | It moves on 2 m and tries again |
| `scatters` | Plants and litter over a polygon, by surface, height and clumping | Left out |

Placed in this order: sites, paving, signposts and stop signs at every junction of three or more roads, the other lines, rows.
Earlier things win their ground. Where the sidewalks of two streets meet at a junction, they run to its kerb arc and on round
the corner by themselves; a sidewalk lies on the road's bed, not on the land beside it. Signposts take their road names, places and distances from `county.json`, so they can't disagree with the map.
Scatters are worked out last, per chunk.

## The rules of standing

`place.ts` holds them once. The resolver places by them and `check.ts` reads the finished district back and measures it again:

- no footprint nearer a road's edge than its kit's `clear`; a junction's plate, out to its kerb arcs, is road too;
- land kits not in water, and with the ground under every corner within reach of their foundation;
- vehicles and wagons (`tilt`) lean with the ground, all four corners on it, and not on a steep slope;
- boats and ships wholly over water deep enough for their `draft`;
- things on a deck wholly on it, at its height;
- every deck can be ridden onto: from a `ramp`, over a kerb of 20 cm at most, or from a deck that can (`deckWays`). A deck higher
  than that over the land needs a `ramp` item at its edge: its top at the edge (+z), `level` naming the deck, and its foot finds the ground itself;
- small things at the height the finest ground tile draws (4 m cells), not the land's own height between its corners;
- no two footprints in each other, except lengths of one wall or fence meeting at a bend;
- no plant on a road, in water, under a building or through paving.

The result depends only on the data and its seeds, so the page, the worker and the test get the same district.

## Kits

A kit is a function from parameters to a mesh at three levels of detail, with no three.js in it (it runs in the worker and in
tests). The layout takes the junctions' plates from the engine's `county/mesh.ts`, which does import three.js. It declares its footprint, solids for the physics, where it may stand, and the distances its detail steps down at.

- `solids` are boxes as big as what is drawn where a bike meets it (the test compares them). What is soft or light has none: plants,
  cones, bins, benches, nets. `ridden` is for what is ridden on as drawn (sidewalks, track, ramps): those triangles go to the physics.
- `single` says every seed gives the same model; the layout then uses one, so there are fewer models to build and hold.

- `shape.ts` builds the mesh. `weather()` paints wear into vertex colours: dirt at the foot, sun-bleached tops, patches, and
  a tint per seed. Vary by `seed`, not by copying a kit.
- `palette.ts` names every material and its texture on Blob. A new texture goes there and in `tools/art/src/list.mjs`,
  in the district's set (`SETS`), which is fetched, built and published on its own.
- `closeups.ts` lists the models from files (our own vehicles, scanned things and plants) that stand in for a kit's nearest level,
  how near, and their triangle caps. A kit names its own with `closeup()`; `dress()` is what code still adds to it.
  `library.ts` loads those that are published; one that is missing, late or doesn't fit its footprint is drawn in code.
- `signs.ts` packs every sign of a district onto one sheet, so lettering costs one texture and one material.
- Names on signs are invented. No real brands, and nothing recreated from another game.

## How it reaches the screen

The district's worker resolves the layout once, as soon as it starts, while the page loads the materials and models. As the streamer loads a chunk, `attach.ts` asks the worker for it and adds:

- **cells** of 128 m, merged into one mesh per material, at four levels by distance (0, 80, 260 and 900 m);
- **repeats** (any model used six times or more, and all scatters) through the engine's `Instances`;
- **close-ups** (`layout/closeups.ts`): the modelled vehicles of the nearest cells, which leave them out, and the modelled repeats.
  `layout/choose.ts` picks each one's level by distance and keeps the whole under the tier's cap;
- **solids** on the finest chunks: boxes for walls, turned and leaning as drawn, and decks and ridden pieces with their surface. The
  first one starts the physics worker. (The engine's grip still comes from the land or water under a deck, not from its
  surface: `gripAt` in `src/engine/physics/sim.ts`. Until that changes a bike slides on a pier over water);
- **bare ground**: the footprints of decks, buildings, paving and quays, which keep the engine's grass out
  (`Streamer.setCoverMask`). A footprint is listed under every chunk it touches. The streamer keeps one mask per chunk, so
  `masks.ts` joins those of districts that meet on one.

Cells that arrive go into the scene one a frame, except while somebody waits for `ready()`.

What fails is left out and said in the console and in `stats()`, and the rest goes on: a texture or model that doesn't come in
45 s (plain colour, code-built model), a chunk or cell the worker can't build (the chunk is asked for again when it next loads),
the worker itself. `ready()` never rejects, and gives up after 50 s.

Leaving a chunk frees all of it, and its grass grows back. `District.dispose()` frees the district's materials
and drawn textures too. `DISTRICT_TIERS` sets the desktop and phone budgets, for each district by itself: two in view at once add up.

## Making the next one

1. Write `layout.json`: sites for the landmarks in `county.json`, then lines and rows per street, then scatters.
2. Copy `src/districts/saltmarsh/`, its test and `src/play/plugins/saltmarsh.ts`. The test lists every placement
   the rules refuse, with the reason.
3. Add the kits it lacks. The test builds every model at every level and checks its size, winding and triangle count.
4. Add views, open `/play?district=<id>`, and look at every place near and far, on desktop and phone.
