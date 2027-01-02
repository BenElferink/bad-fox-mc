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

`buildWorld(county, rules, surfaces)` turns the data into `height(x, z)` and `ground(x, z)` (height, surface, road, water; `land(x, z)`
is the same under the bridges). It is deterministic and has no three.js in it, so the physics worker and tests use it as is. Height is built in three layers:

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
  without a step, and skirts hide any crack left. Coarse tiles keep their corners under a river, and every tile keeps the
  land under a junction's apron out to its kerbs. Colour comes from the surface table, blended by district weight; steep faces turn to rock. Up to four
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
| Main | three.js scene, materials, input, camera, the render loop, the streamer's bookkeeping; the county's data and ground function (for the camera and the plugins) | Builds geometry or steps physics |
| Chunk worker | `buildWorld` (its own copy), chunk geometry, collider heights, the cover map, the roads (in two parts: round the first focus, then the rest), water and horizon (once, at the start), scatter placement | Posts anything but plain objects and typed arrays |
| Physics worker | Rapier, a fixed 60 Hz step, colliders, bodies, vehicles, surface lookups | Renders, or reads the scene |

The ground function (`county/world.ts`) has no three.js in it, so both workers import it as is and agree with the renderer to
the millimetre. Messages carry plain objects and transferred typed arrays; nothing needs `SharedArrayBuffer` (so no
cross-origin isolation headers).

### Modules

| Path | What | Depends on |
|---|---|---|
| `src/engine/stream/chunks.ts` | Which chunks to hold around a focus, at what detail, and each one's coarser neighbours: a pure function, tested | nothing |
| `src/engine/stream/build.ts` | A chunk's arrays: ground tile (`county/mesh.ts`'s `groundTile`, as arrays); for the finest, collider heights and the road decks, verges and bridges as triangles | `county/` |
| `src/engine/stream/worker.ts` | The chunk worker: takes requests, posts `ChunkData` back with its buffers transferred, the cover map first and, when asked, the scenery; reports each stage's time | `build.ts`, `scenery.ts` |
| `src/engine/stream/scenery.ts` | The roads, water and horizon as plain arrays (geometry in world space, Surface, shadow flags) and back to meshes on the main thread | three |
| `src/engine/stream/streamer.ts` | Main thread: requests what `chunks.ts` asks for, keeps an LRU of built chunks, swaps meshes in a frame budget, tells listeners; `ready(within)` for the near ground only; the worker's stage times (`stats`) | `chunks.ts`, three |
| `src/engine/physics/protocol.ts` | The physics worker's messages, shared by both sides | nothing |
| `src/engine/physics/sim.ts` | The simulation, which the worker runs and the tests drive: Rapier world: heightfield per chunk, road decks and bridges as trimeshes, static and free bodies, vehicles (wheeled and hover), wheel surface lookups, impacts, camera probes | Rapier, `county/world.ts`, `floor.ts` |
| `src/engine/physics/worker.ts` | The physics worker: the simulation on its own 60 Hz clock, a snapshot per tick | `sim.ts` |
| `src/engine/physics/floor.ts` | What is under a point (ground, decks, water) for game code, and the rule for a surface that the wheels share | `county/world.ts` (types) |
| `src/engine/physics/client.ts` | Main-thread handle: sends inputs and probes, keeps the last two snapshots, interpolates poses and vehicle state for the frame, raises impacts | `protocol.ts`, `floor.ts` |
| `src/engine/instance/instances.ts` | Instanced sets that add and drop per chunk, culled by distance, a level of detail per range, within a tier budget | three |
| `src/engine/cover/` | Ground cover: grass blades drawn on the GPU around the camera | three (TSL) |

`county/scene.ts`'s one-shot build stays for tests and for `/play?stream=0`; `/play` streams. Its main thread builds nothing
at the start: the worker sends the roads round the first focus (any whose triangles can reach the finest ring's tiles)
with the water and horizon, then the finest ground nearest first, then the other roads, then the rest of the ground; the
first view shows once the finest ring (420 m) is in, and the rest streams in while it shows. The two parts of the roads
are the very meshes one build of them makes (`stream/split.test.ts`); no finest chunk beyond the first ring is built
before the rest of the roads, whose decks it may collide with. The other roads join the scene after the first view shows,
once their shaders are built and their geometry is on the GPU, in small steps between frames (`compile` in `look/sunlit.ts`);
only a ride that starts away from the view waits for them. `__play.info().stages` says when each start-up stage ended and
`worker` where the worker's time went; `roadsRest` is when the other roads were in, and `all` when they and every ground
tile were. `all`, `__play.view()` and `__play.look()` wait for the other roads for at most 90 s after the first part
arrived: if they fail or don't come, the card and the console say so and the wait ends.

### Interfaces

The shapes below are the contract; field names may still change before PR 2 merges, never after without the issues that use them.

```ts
// stream/chunks.ts
type ChunkKey = string; // `${ix},${iz}` on the 256 m tile grid
interface ChunkPlan { key: ChunkKey; ix: number; iz: number; cells: 16 | 32 | 64; coarser: Coarser }
function planChunks(world: CountyWorld, focus: [number, number], detail?: Detail[]): ChunkPlan[];

// stream/streamer.ts
interface Chunk {
  plan: ChunkPlan; ground: THREE.Mesh;
  heights?: Float32Array;                             // finest chunks: (cells+1)^2
  decks?: { surface: string; vertices: Float32Array; indices: Uint32Array }[]; // finest chunks: road decks, verges, bridges
}
interface Streamer {
  setFocus(x: number, z: number): boolean;            // the rider, or the camera's target; true when it planned again
  update(budgetMs: number): void;                     // once a frame: swaps in at most budgetMs of built chunks
  on(e: 'load' | 'unload', fn: (c: Chunk) => void): () => void; // districts attach props and colliders per chunk
  ready(): Promise<void>;                             // everything around the focus is built
  setCoverMask(key: ChunkKey, shapes: Footprint[]): void; // where no grass grows in a chunk; [] clears it
  chunks(): Chunk[];
}

// cover/mask.ts
type Footprint =
  | { kind: 'rect'; x: number; z: number; halfW: number; halfD: number; yaw: number } // yaw turns it as three.js turns about +Y
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'poly'; pts: [number, number][] };

// physics/client.ts (types in physics/protocol.ts)
interface Physics {
  ready: Promise<void>;
  addVehicle(spec: VehicleSpec, at: Pose): Vehicle;
  addBody(spec: BodySpec): Body;                      // a fox thrown off its bike
  addWalker(spec: WalkerSpec): Walker;                // the fox on foot
  addStatic(shape: StaticShape, at: Pose): number;    // props and buildings from #23-#25
  remove(id: number): void;
  probe(p: Omit<Probe, 'id'>): Promise<ProbeHit>;     // the chase camera's sphere cast, answered with the next step
  on(e: 'impact', fn: (i: Impact) => void): () => void;
  frame(now?: number): void;                          // once a frame, before reading poses: picks the two steps to blend
  addDeck(key: string, vertices: Float32Array, indices: Uint32Array, surface: string): void; // ridden and walked on, in
  removeDeck(key: string): void;                      // world space; the arrays are kept and read: leave them as they are
  readonly solids: Solids;                            // for Floor
}
// physics/floor.ts: what is under a point, on the main thread
class Floor {                                         // new Floor(world, physics): one for as long as you like
  height(x: number, y: number, z: number): number;    // of what a point at height y is on or over
  at(x: number, y: number, z: number): { y: number; surface: string; water: { id: string; level: number } | null }; // one
}                                                     // object, used again by the next call; water: null on a deck
interface VehicleSpec {                               // #22 fills this from each bike's rig and ride profile
  mass: number;                                       // kg, bike and rider
  body: BodyShape;                                    // box or capsule in bike space, from rig.bounds
  wheels: { center: Vec3; radius: number; width: number; steered: boolean; driven: boolean }[]; // [] when hovering
  suspension: { travel: number; stiffness: number; damping: number }; // per wheel, Rapier's per-kilogram values
  engine: { accel: number; topSpeed: number };        // ride.accel m/s², top speed m/s
  brake: number;                                      // m/s²
  steerMax: number;                                   // radians at walking pace, narrowing with speed
  handling: number;                                   // ride.handling 1..10
  offroadGrip: number;                                // ride.offroadGrip 0..1, scales grip off roads
  lean?: boolean;                                     // two wheels
  hover?: { height: number; bob: number; bobHz: number; maxRoll: number; maxPitch: number }; // ride.hover, radians:
                                                      // the origin at ground level, the collider (body.at) above it
}
interface Vehicle {
  id: number;
  input(i: { throttle: number; brake: number; steer: number; boost?: boolean }): void; // boost: throttle × BOOST (1.6)
  pose(): Pose;                                       // interpolated, for the frame
  state(): { speed: number; steer: number; lean: number; airborne: boolean; rough: number }; // interpolated: RideController.set
  wheels(): { contact: boolean; slip: number; surface: string; press: number }[]; // surface: a key into data/surfaces.json;
                                                      // press: how far the spring is pressed past its rest, metres along
                                                      // the bike's up, interpolated with the pose: the hub is drawn that much
                                                      // above its center (travel / 2 at most, -travel / 2 in the air)
  teleport(at: Pose, velocity?: Vec3): void;
}
interface Body { id: number; pose(): Pose; atRest(): boolean }
interface BodySpec {
  shape: { kind: 'capsule'; radius: number; halfHeight: number }; mass: number; at: Pose; velocity: Vec3; spin?: Vec3;
  ignore?: number[];                                  // what it passes through: the bike it came off
}
interface Walker { id: number; move(i: WalkInput): void; pose(): Pose; grounded(): boolean; teleport(feet: Vec3): void } // pose().p: the feet
interface WalkerSpec {
  radius: number; halfHeight: number;                 // a capsule standing radius * 2 + halfHeight * 2 tall
  maxSlope: number; stepHeight: number;               // radians; metres it steps up without jumping
  at: Vec3;                                           // its feet
  ignore?: number[];                                  // the bike it is getting on or off
}
interface WalkInput { vx: number; vz: number; jump?: boolean } // world velocity on the ground, m/s
interface Impact {                                    // #22 decides whether it is a crash
  id: number; impulse: number;                        // N·s over the step; under IMPACT_MIN is not reported
  point: Vec3; normal: Vec3;                          // world; the normal points away from what was hit
  hit: { kind: 'ground'; surface: string } | { kind: 'static' | 'vehicle' | 'body' | 'walker'; id: number } | { kind: 'deck'; key: string };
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
  radius?: number;                                    // the largest item's radius: how far behind the camera it still draws
}
interface InstanceSet {
  add(chunk: ChunkKey, items: Float32Array): void;    // ITEM_STRIDE floats each: x y z yaw scale tint
  drop(chunk: ChunkKey): void;
  readonly drawn: number;                             // after the last update
}
interface Instances {
  define(spec: InstanceSetSpec): InstanceSet;
  update(camera: THREE.Camera): void;                 // once a frame: picks again only after the camera moves 4 m or turns 20°
  dispose(): void;
}
```

**Spaces.** The world is three.js's: metres, +Y up. A vehicle's own space is bike space (`docs/traits.md`): +Y up, facing
+Z, its left +X, the ground at y = 0. Angles are radians, and + steer and + lean are to the left, as
[#19](https://github.com/BenElferink/bad-fox-mc/issues/19)'s `RideController.set` takes them, so a vehicle's `state()` goes to
it as is (with `topSpeed`, `throttle` and `brake` from the input).

- **Grip is data.** Each wheel's ray says what it stands on: a deck's own surface (the one given to `addDeck`), else what
  the county has there, which for the ground itself is the land, not a bridge over it (`world.land`). The surface's `grip`,
  `rolling`, `bumps` and `speed` scale the tyre model. Roads and decks are made ground: `offroadGrip` doesn't lower their
  grip. The roads' own `verge` and `bridge` decks are no surfaces, so they ride as the county says. A hover bike takes its
  grip the same way, from its own four rays. A surface edit changes the ride with no code change. #22 owns the ride feel on
  top: the engine gives a raycast vehicle with those numbers, #22 tunes it per bike.
- **Colliders match the picture.** A finest chunk's collider is a Rapier heightfield over the same heights its mesh uses;
  road decks, verges and bridges (parapets and piers too) are trimeshes from the very triangles drawn, each in the chunk
  its centre falls in. `/play` adds them on `load` (keys `road:<chunk>:<surface>`) and takes them out on `unload`. Coarser chunks have no collider: the rider is always
  inside the finest ring.
- **What is under a point.** `Floor` answers from the ground and decks the physics was given, the districts' included, so
  it forgets a deck when `removeDeck` does. It is the highest deck no more than 0.5 m above the point, or
  the ground where that is higher: on a pier the pier, under it the bed and its water. Props added with `addStatic` are not in it. `height()` makes nothing and looks at
  the triangles in one 8 m square (some dozens on a road); `at()` does too on a deck with a surface of its own, and elsewhere costs a
  `world.ground()`. Where no finest chunk is loaded it is the county's answer. The roads and the ground are read from the chunks' own
  arrays, and a district's decks from the arrays it passed, so what it adds is those and an index: 4 bytes for every 8 m square a triangle touches and 4 for every square, an estimated half a megabyte for the densest ring
  of roads.
- **Districts attach per chunk.** #23 listens to `load`/`unload` to place its props (instanced, `instance/`) and their
  colliders (`addStatic`), from data, so leaving a chunk frees both.
- **Instanced sets cost what they draw.** Each level of detail starts sized by the share of the budget its ring can hold
  and grows only on overflow, never past the budget. A pick allocates nothing: a histogram by distance finds the nearest
  within budget without sorting. Items more than 10 m (plus `radius`) behind the camera are not drawn; nearer ones are,
  since their shadows can fall in view.
- **Snapshots, not calls.** The worker steps at 60 Hz and posts a snapshot each step: every moving body's pose, each
  vehicle's state and wheels, the step's impacts and the answers to that step's probes. The client keeps the last two and
  blends them for the frame, so the render rate and the physics rate are free of each other. Inputs and probes go the
  other way and apply on the next step.
- **Crashes are #22's call.** The engine reports impacts with their impulse, point, normal and what was hit; #22 decides
  what is a crash, takes the fox off (`addBody` with the bike's velocity) and puts it back once `atRest()`.
- **Bikes don't fall over by themselves.** A two-wheeled vehicle is a raycast vehicle whose roll the solver holds; the lean
  in its state is worked out from speed and turn rate, so it looks right without the bike
  having to balance. `pose()` is the upright chassis; draw the bike rolled by `state().lean` about its +Z. A hover vehicle rides on four springs to the ground at `hover.height`, rolls and pitches within its
  limits and bobs.
- **Suspension** values go to Rapier's raycast vehicle as they are: stiffness and damping per wheel and per kilogram of
  the vehicle (the solver multiplies them by its mass), `travel` the spring's rest length and its most travel.
- **Origins at the ground.** A vehicle's origin sits at ground level, wheels or not. A hover vehicle's springs hold its
  origin there (plus the bob) and its collider rides above it, placed by `body.at` at `hover.height`.
- **The fox on foot** is a kinematic capsule moved by Rapier's character controller: it slides along walls, climbs steps
  up to `stepHeight`, stops at slopes past `maxSlope`, falls and jumps. #22 swaps between it and the bike.
- **The chase camera** asks `probe()` each frame from the bike to where it wants to be, and pulls in to `t` on a hit.

### Plugging into `/play`

`src/play/main.ts` stays #21's. A district (#23-#25), a HUD (#30) and a ride session (#22) each plug in with one small file
of their own in `src/play/plugins/`, which `/play` loads by itself, so no issue edits `main.ts` and none conflicts with
another. The file only registers, and loads its real code when asked:

```ts
// src/play/plugins/saltmarsh.ts
import { registerDistrict } from '../plug';
registerDistrict({ id: 'saltmarsh', views: (w) => saltmarshViews(w), attach: async (ctx) => (await import('../../districts/saltmarsh')).attachSaltmarsh(ctx) });

// src/play/plug.ts
interface PlayContext {
  world: CountyWorld; scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGPURenderer;
  controls: OrbitControls;                            // off while a ride session runs
  tier: 'desktop' | 'phone'; params: URLSearchParams;
  streamer: Streamer; instances: Instances;
  physics(): Physics;                                 // started on first call, with the finest chunks' ground
  hud: HTMLElement;                                   // over the canvas; pointer events off until a HUD turns them on
}
registerDistrict(p: { id: string; views?(world): Record<string, View>; attach(ctx): Promise<DistrictHandle> }): void;
registerHud(p: { id: string; mount(layer: HTMLElement, ctx): HudHandle }): void;
registerRide(p: { id: string; start(ctx): Promise<RideSession> }): void;
interface DistrictHandle { update(camera): void; ready(): Promise<void>; stats?(): Record<string, unknown>; dispose?(): void }
interface HudHandle { update?(dt: number): void; dispose?(): void }
interface RideSession { focus(): [number, number]; update(dt: number): void; ready?(): Promise<void>; dispose?(): void }
interface View { name: string; pos: Vec3; look: Vec3; fov: number }

// touch controls, HUD → ride session: a 'ride-control' CustomEvent on ctx.hud carrying the HUD's control object.
// tap 'recover' puts the player back on the road. menu: true means a HUD screen has the controls, so the ride reads every
// control as let go; menu: false gives them back. The HUD sends menu whenever it moves between a road screen and any other.
type RideControl = { control: 'l' | 'r' | 'gas' | 'brake' | 'boost'; down: boolean } | { tap: 'swing' | 'hop' | 'recover' } | { menu: boolean };
sendRideControl(from: HTMLElement, c: RideControl): void;            // #30: from ctx.hud or anything in it (it bubbles)
onRideControl(layer: HTMLElement, fn: (c: RideControl) => void): () => void; // #22: on ctx.hud; returns the unsubscribe
```

The URL picks them: `?district=<id>[,<id>…]` or `all`, `?ride=<id>`, and `&hud=0` leaves the HUDs out (`ui=0` only hides
the preview's own bar and card). Any of them streams the ground. While a ride session runs it owns the camera, and the
ground streams around its `focus()`. Captures wait for every district's and the ride's `ready()`.

### Ground cover

Grass blades, drawn by the GPU around the camera, never by CPU loops per blade:

- One blade mesh (a few triangles), instanced, in clumps. Each clump has its own cell on a grid snapped to the camera, and
  each blade in it is placed, sized, bent and turned by an integer hash of its clump's cell and its own number (TSL's `hash`
  takes a whole number: a seed made of metres would repeat over whole bands of cells). Nothing swims as the camera moves.
- Height and cover come from a small texture the chunk worker writes for the finest ring: ground height, how dense and tall
  the cover is (optional `cover` fields in `data/surfaces.json`: `density`, `height`), and the land's own colour as the
  ground tile paints it. Each blade takes that colour through the same field patches as the ground (`look/materials.ts`'s
  `landTint`), darker at the root, and is lit as the ground under it. Roads, tracks, water and rock have none, and neither does anything under a district's footprints:
  #23-#25 hand them per chunk to `Streamer.setCoverMask` (rectangles, circles, polygons) and the chunk worker clears them
  from the map, 0.3 m wide of the edge, and builds it again when they change.
- Blades widen with distance as they thin out, and their colour fades into the ground's from a few metres out, so far
  blades never shimmer and there is no visible edge; past it the ground textures carry the look, as now. Wind sways them in the vertex shader.
- Budgets: **400,000 blades within 22 m on desktop, 64,000 within 9 m on phones**, set per tier. Blades within 7 m (phones
  4.5 m) have five segments, the rest two, so the far grass draws a third of the triangles. With the eye more than twice
  that radius above the ground (the county overview) the grass isn't drawn.

### Budgets per tier

| | Desktop | Phone |
|---|---|---|
| Finest ring (4 m cells) | 420 m | 300 m |
| Grass blades | 400k (22 m) | 64k (9 m) |
| Chunk swaps per frame | 2 ms | 1 ms |
| Physics step | 60 Hz, at most 4 ms in the worker | 60 Hz, at most 4 ms |

They are starting points: the frame-rate budget check measures them, on a quiet machine, and adjusts.

### Frame-rate budget

`tools/play/src/budget.mjs` (`bun run budget` in `tools/play`, against a running preview) loads `/play` per tier in a muted,
uncapped headless Chromium on the GPU, phones with the CPU slowed 4×, and fails over `tools/play/budget.json`: each view's
median and 95th-percentile frame time while the camera orbits it, its triangles and draw calls, and the time to the first
view and to the whole county. The numbers there are starting points until a quiet run confirms them.

`tools/play/src/cost.mjs` (`bun run cost [view]`) says where a desktop frame's time goes: it loads `/play` at the
desktop tier as it is, then with each desktop-only spend switched off or down to the phone's (`&ao=0`, `&bloom=0`,
`&shadows=0`, `&shadow=1024`, `&extent=45`, `&grass=phone`, `&pr=0.72`, the phone's pixel count), and prints each run's
frame times beside the plain run's.

### Tests

`planChunks` (rings, mesa tiles, coarser neighbours), chunk arrays against `groundTile`, collider heights against
`world.height`, the cover texture against the surface table, and the protocol's round trip. Physics feel is proven by
video, in #22.
