# The game engine

The engine behind Turf Wars ([#21](https://github.com/BenElferink/bad-fox-mc/issues/21)). It lives in `src/engine/` and is
shown on the preview-only `/play` page. Gameplay (turf, clubs, objectives) is not part of it: the engine draws Redtail County from
its data, and later gives it physics, streaming, quality tiers and input.

It lands in three PRs:

1. **Look and route**: the Sunlit look shared with `/lab/art`, the county built from data, and `/play`.
2. **Physics and streaming** (planned below, in [Physics and streaming](#physics-and-streaming)): Rapier and ground chunks
   in workers, colliders from the same ground the renderer draws, instancing, and dense ground cover.
3. **Light, tiers and input**: HDR with auto exposure, screen-space GI and reflections, wet surfaces, living water and
   volumetric clouds; desktop and phone tiers that adjust themselves; keyboard, gamepad and touch; the frame-rate budget
   check and a look-dev loop.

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
   4 m above the water. The ground is graded flat across the road and eased back to the hills over a 14 m shoulder. Where
   shoulders overlap, each road pulls the land toward its bed by a weight that fades out across its shoulder, and the pulls
   blend, so the land stays continuous beside a road on fill; each road also caps the land at its bed across the road and
   verge, so at a junction the ground stays under every deck.

`ground(x, z).surface` is a key into `data/surfaces.json`: the road's class surface on a road, the water's surface in the marsh and
the wash, `water` in open water, the district's `shore` surface along the sea, and its `offroad` surface elsewhere. Changing grip is a data edit.

## The meshes

- **Ground tiles** of 256 m, finer near the view (4 m cells close by, 8 m, then 16 m; always 4 m under a mesa, so its walls
  stay sheer from across the county). A tile's edge beside a coarser tile takes that tile's edge heights, so the two meet
  without a step, and skirts hide any crack left. Colour comes from the surface table, blended by district weight; steep faces turn to rock. Up to four
  ground texture sets (the lab's Poly Haven grass, dirt and sand) are blended by a per-vertex weight from the surface data:
  colour grain (each sample over its own blurred self, so only fine detail is boosted and no tile repeat shows), normal,
  roughness and AO, with a finer normal within about 40 m of the camera. The land's cover varies in patches at every
  scale from 5 m to 250 m: on green ground drier straw among the summer grass, on bare ground paler and darker drifts.
  Steep faces elsewhere take scanned rock (`dry_riverbed_rock`), triplanar so it never stretches down a slope.
- **Cliffs** in a district with strata (Dry Wash; the vertex colour's alpha says how much) are drawn per pixel: the lab's
  rust, terracotta, cream and red bands at uneven thicknesses, a dark lip under each harder layer, weathering streaks
  running down the face, and vertical fractures in the normal. The mesas' shape adds a ledge part way down, gullies cut
  back along fractures, and a wandering plan; a mesa's cap is redder caprock.
- **Tracks.** Dirt and gravel roads are the land worn bare: painted like the ground round them, turned toward the
  surface's colour, with wheel ruts, a grassy crown and edges that fray back into the land. Paved decks and the freight
  line's ballast keep the surface table's colour, with the scan adding only its grain; the freight line carries its
  sleepers and rails as a mipmapped texture, like the lane markings.
- **The horizon**: one coarse mesh from the tiles' edge out to 32 km. Past 15 km the haze turns into the sky's own pale horizon colour and closes in by 31 km, so the land fades into the distance and its edge never shows.
- **Roads**: strips along each smoothed road sitting just above a bed graded flat 2.5 m past each edge, with a verge, painted
  like the ground round it, that eases down from just under the deck's edge and ends lying 12 mm under the fine ground
  tile's own triangles, shaded with that tile's interpolated normal, so where the land covers it there is no fold and no
  step in the light; and the class's `markings` (edge lines, a double yellow or a dashed
  centre) as one mipmapped texture over the deck, so far lines fade out instead of breaking up. Narrower
  roads stop square far enough into a junction that both their corners are under the wider road; where just two roads join they share a mitred end. Bridges get a deck, parapets,
  a soffit, and piers every 28 m on footings where they stand in water.
- **Water**: the sea, the reservoir, the marsh and the river as flat sheets with a ripple normal. The river's sheet is coloured by
  the depth beneath it, sandy in the shallows and dark over the channel, and the ground just above any water's edge is damp and darker.

## `/play`

`/play` is left out of production builds, like `/lab` (`vite.preview.ts`; its test checks the gate fails closed). URL options:

| Option | Values |
|---|---|
| `view` | `forks` (default), `rider` (eye height beside the Fort Trail), `harbor`, `ironbridge`, `drywash`, `overview` |
| `tier` | `desktop`, `phone` (default: picked from the device) |
| `backend` | `webgl` forces the WebGL 2 fallback instead of WebGPU |
| `ui` | `0` hides the bar and card, for screenshots |
| `ao`, `shadows`, `verges`, `normals` | Look-dev switches for telling apart what draws a defect: `ao=0` turns off the ambient occlusion, `shadows=0` the sun's shadows, `verges=mark` paints the road verges flat magenta, `normals=1` paints every surface with its own normals (a fold in the geometry shows as an edge) |

```bash
bun run dev
```

Then open <http://localhost:5173/play>.

Screenshots for a PR (one muted headless Chromium; the dev server must be running):

```bash
cd tools/play && bun install && BASE=http://localhost:5173 OUT=/tmp/play-shots bun src/capture.mjs desktop phone
```

`VARIANTS='|ao=0|verges=mark'` shoots each view once per variant in the same browser run (`''` is the plain page), with the
variant in the file name. `LOOKS=<file.json>` adds close-ups after the views, for looking at a defect from near:
`[{ "name", "x", "z", "h", "ax", "az", "ah", "fov" }]` puts the camera `h` metres above the land at (`x`, `z`), looking at `ah`
metres above it at (`ax`, `az`). The page's `window.__play.look(pos, at, fov)` and `window.__play.ground(x, z)` do the same
by hand.

## Physics and streaming

PR 2. What it builds, where each piece lives, and the interfaces the bikes ([#22](https://github.com/BenElferink/bad-fox-mc/issues/22))
and the districts ([#23](https://github.com/BenElferink/bad-fox-mc/issues/23) Saltmarsh first) build on. The look stays
Sunlit, never paler or sparser than `/lab/art`.

### Threads

| Thread | Owns | Never does |
|---|---|---|
| Main | three.js scene, materials, input, camera, the render loop, the streamer's bookkeeping | Builds geometry or steps physics |
| Chunk worker | `buildWorld` (its own copy), chunk geometry, collider heights, scatter placement | Touches three.js objects other than plain arrays |
| Physics worker | Rapier, a fixed 60 Hz step, colliders, bodies, vehicles, surface lookups | Renders, or reads the scene |

The ground function (`county/world.ts`) has no three.js in it, so both workers import it as is and agree with the renderer to
the millimetre. Messages carry plain objects and transferred typed arrays; nothing needs `SharedArrayBuffer` (so no
cross-origin isolation headers).

### Modules

| Path | What | Depends on |
|---|---|---|
| `src/engine/stream/chunks.ts` | Which chunks to hold around a focus, at what detail, and each one's coarser neighbours: a pure function, tested | nothing |
| `src/engine/stream/build.ts` | A chunk's arrays: ground tile (`county/mesh.ts`'s `groundTile`, as arrays), collider heights, cover density | `county/` |
| `src/engine/stream/worker.ts` | The chunk worker: takes requests, posts `ChunkData` back with its buffers transferred | `build.ts` |
| `src/engine/stream/streamer.ts` | Main thread: requests what `chunks.ts` asks for, keeps an LRU of built chunks, swaps meshes in a frame budget, tells listeners | `chunks.ts`, three |
| `src/engine/physics/protocol.ts` | The physics worker's messages, shared by both sides | nothing |
| `src/engine/physics/worker.ts` | Rapier world: heightfield per chunk, road decks and bridges as trimeshes, static and free bodies, vehicles (wheeled and hover), wheel surface lookups, impacts, camera probes | Rapier, `county/world.ts` |
| `src/engine/physics/client.ts` | Main-thread handle: sends inputs and probes, keeps the last two snapshots, interpolates poses and vehicle state for the frame, raises impacts | `protocol.ts` |
| `src/engine/instance/instances.ts` | Instanced sets that add and drop per chunk, culled by distance, a level of detail per range, within a tier budget | three |
| `src/engine/cover/` | Ground cover: grass blades drawn on the GPU around the camera | three (TSL) |

`county/scene.ts`'s one-shot build stays for tests and the overview; `/play` moves to the streamer.

### Interfaces

The shapes below are the contract; field names may still change before PR 2 merges, never after without the issues that use them.

```ts
// stream/chunks.ts
type ChunkKey = string; // `${ix},${iz}` on the 256 m tile grid
interface ChunkPlan { key: ChunkKey; ix: number; iz: number; cells: 16 | 32 | 64; coarser: Coarser }
function planChunks(world: CountyWorld, focus: [number, number], detail?: Detail[]): ChunkPlan[];

// stream/streamer.ts
interface Chunk { plan: ChunkPlan; ground: THREE.Mesh; heights?: Float32Array /* finest chunks: (cells+1)^2 */ }
interface Streamer {
  setFocus(x: number, z: number): void;               // the rider, or the camera's target
  update(budgetMs: number): void;                     // once a frame: swaps in at most budgetMs of built chunks
  on(e: 'load' | 'unload', fn: (c: Chunk) => void): () => void; // districts attach props and colliders per chunk
  ready(): Promise<void>;                             // everything around the focus is built
}

// physics/client.ts (types in physics/protocol.ts)
interface Physics {
  ready: Promise<void>;
  addVehicle(spec: VehicleSpec, at: Pose): Vehicle;
  addBody(spec: BodySpec): Body;                      // a fox thrown off its bike
  addStatic(shape: StaticShape, at: Pose): number;    // props and buildings from #23-#25
  remove(id: number): void;
  probe(p: Omit<Probe, 'id'>): Promise<ProbeHit>;     // the chase camera's sphere cast, answered with the next step
  on(e: 'impact', fn: (i: Impact) => void): () => void;
  frame(now?: number): void;                          // once a frame, before reading poses: picks the two steps to blend
}
interface VehicleSpec {                               // #22 fills this from each bike's rig and ride profile
  mass: number;                                       // kg, bike and rider
  body: BodyShape;                                    // box or capsule in bike space, from rig.bounds
  wheels: { center: Vec3; radius: number; width: number; steered: boolean; driven: boolean }[]; // [] when hovering
  suspension: { travel: number; stiffness: number; damping: number };
  engine: { accel: number; topSpeed: number };        // ride.accel m/s², top speed m/s
  brake: number;                                      // m/s²
  steerMax: number;                                   // radians at walking pace, narrowing with speed
  handling: number;                                   // ride.handling 1..10
  offroadGrip: number;                                // ride.offroadGrip 0..1, scales grip off roads
  lean?: boolean;                                     // two wheels
  hover?: { height: number; bob: number; bobHz: number; maxRoll: number; maxPitch: number }; // ride.hover, radians
}
interface Vehicle {
  id: number;
  input(i: { throttle: number; brake: number; steer: number; lean?: number; hop?: boolean }): void;
  pose(): Pose;                                       // interpolated, for the frame
  state(): { speed: number; steer: number; lean: number; airborne: boolean; rough: number }; // interpolated: RideController.set
  wheels(): { contact: boolean; slip: number; surface: string }[]; // surface: a key into data/surfaces.json
  teleport(at: Pose, velocity?: Vec3): void;
}
interface Body { id: number; pose(): Pose; atRest(): boolean }
interface BodySpec { shape: { kind: 'capsule'; radius: number; halfHeight: number }; mass: number; at: Pose; velocity: Vec3; spin?: Vec3 }
interface Impact {                                    // #22 decides whether it is a crash
  id: number; impulse: number;                        // N·s over the step; under IMPACT_MIN is not reported
  point: Vec3; normal: Vec3;                          // world; the normal points away from what was hit
  hit: { kind: 'ground'; surface: string } | { kind: 'static' | 'vehicle' | 'body'; id: number } | { kind: 'deck'; key: string };
}
interface Probe { from: Vec3; to: Vec3; radius: number; ignore?: number[] }
interface ProbeHit { id: number; hit: boolean; t: number; point?: Vec3; normal?: Vec3 } // t: 0..1 along from → to, 1 if clear
type Pose = { p: Vec3; q: [number, number, number, number] };

// instance/instances.ts
interface InstanceSetSpec {
  key: string;                                        // 'saltmarsh/reed'
  lods: { geometry: THREE.BufferGeometry; material: THREE.Material; until: number }[]; // nearest first; the last's until culls
  budget: number;                                     // most instances drawn, for this tier
  castShadow?: boolean; shadowUntil?: number;         // shadows only for the nearest
}
interface InstanceSet {
  add(chunk: ChunkKey, items: Float32Array): void;    // ITEM_STRIDE floats each: x y z yaw scale tint
  drop(chunk: ChunkKey): void;
  readonly drawn: number;                             // after the last update
}
interface Instances {
  define(spec: InstanceSetSpec): InstanceSet;
  update(camera: THREE.Camera): void;                 // once a frame: re-sorts only after the camera moves a few metres
  dispose(): void;
}
```

**Spaces.** The world is three.js's: metres, +Y up. A vehicle's own space is bike space (`docs/traits.md`): +Y up, facing
+Z, its left +X, the ground at y = 0. Angles are radians, and + steer and + lean are to the left, as
[#19](https://github.com/BenElferink/bad-fox-mc/issues/19)'s `RideController.set` takes them, so a vehicle's `state()` goes to
it as is (with `topSpeed`, `throttle` and `brake` from the input).

- **Grip is data.** Each wheel's contact asks `world.ground(x, z).surface` in the physics worker; its `grip`, `rolling`,
  `bumps` and `speed` scale the tyre model. A surface edit changes the ride with no code change. #22 owns the ride feel on
  top: the engine gives a raycast vehicle with those numbers, #22 tunes it per bike.
- **Colliders match the picture.** A finest chunk's collider is a Rapier heightfield over the same heights its mesh uses;
  road decks, verges and bridges are trimeshes from the same strips. Coarser chunks have no collider: the rider is always
  inside the finest ring.
- **Districts attach per chunk.** #23 listens to `load`/`unload` to place its props (instanced, `instance/`) and their
  colliders (`addStatic`), from data, so leaving a chunk frees both.
- **Snapshots, not calls.** The worker steps at 60 Hz and posts a snapshot each step: every moving body's pose, each
  vehicle's state and wheels, the step's impacts and the answers to that step's probes. The client keeps the last two and
  blends them for the frame, so the render rate and the physics rate are free of each other. Inputs and probes go the
  other way and apply on the next step.
- **Crashes are #22's call.** The engine reports impacts with their impulse, point, normal and what was hit; #22 decides
  what is a crash, takes the fox off (`addBody` with the bike's velocity) and puts it back once `atRest()`.
- **Bikes don't fall over by themselves.** A two-wheeled vehicle is a raycast vehicle whose roll the solver holds; the lean
  in its state is worked out from speed and turn rate (and the rider's `lean` input), so it looks right without the bike
  having to balance. `pose()` is the upright chassis; draw the bike rolled by `state().lean` about its +Z. A hover vehicle rides on four springs to the ground at `hover.height`, rolls and pitches within its
  limits and bobs.
- **The chase camera** asks `probe()` each frame from the bike to where it wants to be, and pulls in to `t` on a hit.

### Ground cover

Grass blades, drawn by the GPU around the camera, never by CPU loops per blade:

- One blade mesh (a few triangles, bent), instanced. Each instance finds its own spot from its index: a grid snapped to the
  camera, jittered by a hash, so blades don't swim as the camera moves.
- Height and cover come from a small texture the chunk worker writes for the finest ring: ground height, and how dense, tall
  and what colour the cover is there, from the surface (new optional `cover` fields in `data/surfaces.json`: `density`,
  `height`, `color`). Roads, tracks, water and rock have none.
- Density falls off with distance and the blades fade into the ground's own colour, so there is no visible edge; past it
  the ground textures carry the look, as now. Wind sways them in the vertex shader.
- Budgets: about **150,000 blades on desktop, 25,000 on phones**, set per tier.

### Budgets per tier

| | Desktop | Phone |
|---|---|---|
| Finest ring (4 m cells) | 420 m | 300 m |
| Grass blades | 150k | 25k |
| Chunk swaps per frame | 2 ms | 1 ms |
| Physics step | 60 Hz, at most 4 ms in the worker | 60 Hz, at most 4 ms |

They are starting points: PR 3's budget check measures them, on a quiet machine, and adjusts.

### Tests

`planChunks` (rings, mesa tiles, coarser neighbours), chunk arrays against `groundTile`, collider heights against
`world.height`, the cover texture against the surface table, and the protocol's round trip. Physics feel is proven by
video, in #22.
