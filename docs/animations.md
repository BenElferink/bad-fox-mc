# Fox animations

Every fox moves on its gender's trait rig: idle, walk and run, riding (lean, steer, tuck, brace, hop on and off,
bail), fighting with its back weapon (draw, holster, light and heavy swings per weapon class), getting hit, knocked down
and getting back up. Clips are baked per gender into a few sets on Vercel Blob, content-hashed like the trait library,
and loaded when a fox needs them. On top of the clips, the runtime solves hands and feet onto grips, pegs and
weapon shafts every frame, springs the tail, and turns the head toward a target.

The quality bar is weight, anticipation and follow-through more than clip count: every swing has a wind-up, a
fast strike and a settle; bones lag their parents (head after chest, hands after arms); the tail is a damped
spring, not a clip.

- `src/anim/`: the runtime (`FoxAnimator`, `RideController`, `WeaponRig`, `TailSpring`), the hand-keyed clips as data
  (`clips/`), the keyed-clip evaluator, IK and the retargeter (shared by the runtime and the bake).
- `tools/anim/`: the pipeline: fetch the source library, read the rigs, retarget, bake, measure weapons, check, upload.
- `data/anim/`: `rigs.json` (both rest rigs), `weapons.json` (the measured weapons), `manifest.json` (the library,
  written by the upload).
- `mockups/anim/`: the preview-only viewer and proof tour (`bun run dev`, then `/mockups/anim/index.html`).

## The rigs

One rig per gender, 66 joints, 3ds Max Biped names (`Pelvis`, `Spine`..`Spine2`, `Neck`, `Head`, per side
`Clavicle`, `UpperArm`, `Forearm`, `Hand`, `Finger0`..`Finger3` with three joints and a nub each, `Thigh`, `Calf`,
`Foot`, `Toe0`, and `Tail`..`Tail7`). Rest pose: an A-pose.

- Bones are named canonically without their prefix (`Female Fox _ L Hand` → `L Hand`). The male rig calls its left
  thigh `Bone`; canonically it is `L Thigh` (`src/anim/rig.ts` `canonical`).
- The thighs and the tail hang off `Spine`, not `Pelvis`. So bending the torso turns `Spine1` and `Spine2` only;
  turning `Spine` would swing the legs and tail with it.
- Every clip is baked per gender, so each set binds to its gender's node names and rest pose. The keyed clips place
  hands by IK on each rig instead of storing rotations.
- The clavicles hang off `Neck`, not `Spine2`. So a correction that turns the neck moves the shoulders and the hands
  with it; the riders' gaze correction turns only the head.
- Fox space: +Y up, +Z forward, +X the fox's left. `src/fox/compose.ts` scales each composed fox to 1.75 m (headwear
  included, so a tall hat makes a fox a few percent smaller). Clips are rotations plus the pelvis position, so they fit
  every fox of a gender.
- Every Back trait is skinned 100 % to `Spine2`. That is what makes drawing a weapon possible: the back mesh is hidden
  and rigid copies are shown in the hand.

## Where the clips come from

| Clips | Source |
|---|---|
| idle, walk, jog, run, hit front, knockdown back | Quaternius' **Universal Animation Library 1 and 2, Standard** (CC0, free, no account), retargeted onto both rigs |
| hit back, knockdown front | hand-keyed (`src/anim/clips/fight.ts` `HITS`): UAL 1 and 2 have no source for them |
| ride (per seat style), lean, tuck, brace, stand, look back, hop on, hop off, bail, airborne | hand-keyed (`src/anim/clips/ride.ts`) |
| weapon draw, holster, idle, light and heavy attacks per class, get up from the back and the front | hand-keyed (`src/anim/clips/fight.ts`) |

The UAL clips (`tools/anim/src/sources.json`), from the root-motion (`_RM`) files:

| Clip | Source | Speed (F / M) |
|---|---|---|
| idle | `ual1:Idle_Loop` | |
| walk | `ual1:Walk_Loop` | 0.56 m/s |
| jog | `ual1:Jog_Fwd_Loop` | 3.09 m/s |
| run | `ual1:Sprint_Loop` | 4.75 / 4.76 m/s |
| hit_front | `ual1:Hit_Chest` | |
| knockdown_back | `ual2:Hit_Knockback` | |

A gait's speed is its authored root motion (the distance the source moves the hips per loop). The planted-feet
estimate is the fallback, and the bake prints both. Clips that travel (the knockdown) keep their root motion as
`curves.rootX` / `rootZ` in the manifest. The clip itself stays in place, and the game moves the fox by
`anim.travel` (see Runtime API; the viewer does), so a knocked-down fox ends where it fell. The bake lifts each clip on its feet until the lowest
ball of the foot meets the rest floor (the retargeted gaits sank 2 to 4 cm).

Mixamo was ruled out (it needs an Adobe account). The UAL zips are fetched into `tools/anim/.cache/`, which git
ignores. `tools/anim/src/ual_pins.json` pins their size and sha256 after the first download, and later fetches refuse
anything else.

### Hand-keyed clips as data

A keyed clip (`src/anim/keyed.ts`) is a list of keys on channels, evaluated on whichever rig it plays on:

- `aim` (a bone points a direction, fox space), `turn` (pitch, yaw, roll in degrees), `twist` (about the bone);
- `root` (pelvis offset, metres) and `height` (pelvis above the soles; ≤ 0 means relative to standing);
- `grip` (a palm position in arm lengths from the shoulders, the fist axis and the knuckle direction, all in the
  chest's frame: solved by IK, so a two-handed hold fits both genders), `elbow` (pole), `curl` (fingers 0..1),
  `wrap` (0..1: the thumb closes round the hilt across the fingers instead of folding in the palm's plane, where it
  stuck out along the hand). A zero knuckle `[0, 0, 0]` keeps the wrist straight: the hand sits straight on the
  forearm, rolled so the fist axis comes as near the asked one as it can (fists: the knuckles run up the forearm, so a
  punch can't droop at the wrist). A key between a knuckle and zero blends the two.

The hand IK (`placeHand`, `src/anim/ik.ts`) never leaves a twist in the wrist: a wrist only bends, so the hand's twist
about the forearm goes to the forearm, and the bend that remains is capped at `WRIST_MAX` (50°). Beyond that the hand
mesh opened at the cuff (the dual blades' guard). The palm then lands on its point with the hand as it ends up, so a
capped hand misses its asked angle, not its position.

Each key has an ease: `smooth` (C1 Catmull-Rom, loops wrap), `linear`, `hold`, `in`, `out`, `inOut`, `back`
(overshoot) or `snap` (a fast strike that settles). Each channel interpolates on its own, and `lag` delays a bone (the
head trails the chest, the hands trail the arms), which gives overlap for free. `events` mark frames the game cares
about (`impact`, `grab`, `release`, `seated`, `foot_down`, `step_L`/`step_R`). `curves` drive the runtime during hop on and
off (`path` from the stand spot to the seat, `lift`, IK weights, foot plants).

## Weapon classes

| Class | Back traits | Foxes | Hold |
|---|---|---|---|
| unarmed | none, Angel Wings, Devil Wings, Gara (a sack) | 3,551 | fists |
| bat | Baseball Bat, Nail Bat, Hockey Stick | 960 | two hands |
| polearm | Trident, Scythe, Blue Flag, White Flag | 644 | two hands, wide |
| rifle | Rifle | 263 | two hands, butt strikes |
| dual | Samurai Swords, Lightsabers | 236 | one blade per hand (the one back mesh is split by its connected pieces, each to the nearer blade: the pairs hang crossed) |
| blade | Machete | 209 | one hand |
| heavy | Big Sword (male only) | 137 | two hands |

`tools/anim/src/weapons.json` holds the class of each Back value. `src/anim/weapons.ts` `CLASS_OF_BACK` mirrors it.
`tools/anim/src/weapons.mjs` measures each armed part into `data/anim/weapons.json`: the handle (where the palm sits),
the tip and the edge direction per blade, in `Spine2` space, plus the support-hand distance. The axis is fitted through
the shaft (`shaft: "piece"` fits it on the pole of a flag). Which end is the handle is declared per part (`handle`: `up`
or `down` as it hangs on the back, per hand for a pair) and checked in a close-up (`bun run stills`, `11-handles`): no
shape rule held, since a sword's guard and pommel make its hilt the wide end. The palm is centred in the shaft's
cross-section at the grip. A sword with a guard (blade, heavy and dual classes) gets its palm in the middle of the hilt
below the guard, found from the width along the blade (a fixed fraction put the F Samurai Sword's palm above its
tsuba). A shaft that carries something (a flag's cloth, a scythe's blade: the pieces off the pole) gets its edge
pointed at it, so the poses can keep it below the pole and out of the face. The bake fails when the palm is more than
3 % of the length from the surface, when the fitted axis missed the shaft by more than 4 %, when the palm is on the
blade side of a guard or within half a hand of it, when either hand would sit on what a shaft carries, or when a pair
splits into unequal blades. Polearms and rifles keep the hands 16 cm apart (`supportM`) on every length, so both reach
the shaft from the guard. It also writes `build/weapon-shapes.json` (a sample of each weapon's points, and what a shaft
carries) for the checks. The geometry cannot tell which end
is the handle (a machete's tip is as thin as its handle), so that stays the declaration and the close-up. Other overrides per part (`roll`, `grip`, `support`) go in
`weapons.json` after a look in the viewer.

## Storage and loading

Clips are baked into **sets**, one GLB per set and gender: `core` (locomotion, hits, knockdowns, get-ups, unarmed
fighting), `ride`, and `weapon_<class>` for each armed class. A fox loads `core` first; it loads `ride` when it gets on
a bike and its weapon set when it draws. Each GLB holds the gender's joint hierarchy at rest, with nodes named exactly
as in the trait GLBs, so three.js binds the tracks to any composed fox of that gender by name. It holds one animation
per clip: a rotation track per bone, plus the pelvis translation for clips that move the body. Redundant keyframes are
dropped and the buffers are meshopt-compressed.

They upload as `anim/<set>_<g>.<hash>.glb` to the same Blob store as the traits. Only `/assets/*` gets an immutable
cache in `vercel.json`, but Blob serves these with a one-year cache, and the hash in the name changes with the content.
`data/anim/manifest.json`:

```jsonc
{
  "version": 1,
  "base": "https://….public.blob.vercel-storage.com/",
  "fps": 30,
  "sets": { "core": { "F": { "url": "…/anim/core_F.<hash>.glb", "bytes": 0 }, "M": { … } }, … },
  "clips": { "walk": { "set": "core", "duration": 1.03, "loop": true, "mask": "full", "additive": false,
                       "source": "ual1:Walk_Loop", "speed": 1.42, "events": [{ "t": 0.48, "name": "step_L" }] }, … },
  "weapons": { "M_Back_Nail_Bat": { "class": "bat", "mesh": "…", "blades": [{ "hand": "R", "handle": […], "tip": […], "edge": […] }], "support": 0.1 } }
}
```

`createAnimLibrary(manifest)` loads sets only from the manifest's own origin over https, as the composer does for
traits.

## Pipeline

```bash
cd tools/anim
bun install                 # after `bun install` at the repo root: the bake runs src/anim on the root's three.js
bun run fetch -- --pin      # first time: downloads UAL 1 + 2 Standard, records their hashes (then just `bun run fetch`)
bun src/ual.mjs --list      # writes build/ual.txt: every source clip and the bone map, to check sources.json
bun run build               # rigs (once) → weapons → envelope → bake → check
bun src/publish.mjs --local # build/manifest.local.json: the local sets, for the viewer's ?baked=local
bun run upload              # needs Ben's env pull first (below); writes data/anim/manifest.json
bun run record -- --local   # the proof video of the local bake (--baked: the uploaded one), with `bun run dev` running
bun run stills              # build/proof/stills/: a contact sheet per clip group, every clip at its key frame
bun src/envelope.mjs        # build/envelope.json: the body and the widest coat round each torso bone (for the check)
bun src/check.mjs held      # one part of the check (clips, ride, held); `bun run check` runs all three
sh proof.sh                 # the proof, step by step: lists the steps in order, each with its deadline
sh proof.sh bake            # runs one step
```

**The proof runs in steps** (`proof.sh <step>`), so that no single job is long. Each ends within its deadline, the dev
server's start-up included, and exits with its own code (124 when the deadline ended it):

| Step | Deadline | Needs | What it does |
|---|---|---|---|
| `weapons` | 300 s | | measures the weapons (`data/anim/weapons.json`, `build/weapon-shapes.json`) |
| `envelope` | 600 s | | measures the body and the clothes (`build/envelope.json`) |
| `bake` | 300 s | | bakes the sets (`build/sets/`, `build/clips.json`) |
| `publish-local` | 120 s | `weapons`, `bake` | `build/manifest.local.json`; uploads nothing |
| `check-clips` | 300 s | `weapons`, `bake` | the check's keyed clips, baked sets and weapon data |
| `check-ride` | 600 s | | the check's 11 bikes on both genders |
| `check-held` | 600 s | `weapons`, `envelope` | the check's held weapons |
| `lint`, `build`, `test` | 120, 300, 300 s | | the root's lint, build and unit tests |
| `stills` | 660 s | `publish-local` | the contact sheets, with its own dev server |
| `record` | 660 s | `publish-local` | the video, with its own dev server |

A step that was ended halfway can run again. It is marked finished (`build/proof/done/`) only when it succeeds, and a
step refuses to run (exit 3) while one it needs is not. Starting a step again unmarks it and everything made from it.
The marks do not know about edits: after changing a clip, run `bake` and `publish-local` again before the stills
(`publish-local` and the check refuse a bake older than the clips). A
failing check, lint, build or test keeps nothing back, so the proof can still be shot. Logs go to `build/proof/run/`.
`CHROMIUM_PATH` picks the headless browser and `PORT` (5193) the dev server's port.

**What the check (`src/check.mjs`) holds the clips to.** Besides the keyed clips, the baked sets and the 11 bikes
(hands and feet on the grips and pegs within 1 cm, the torso within 70° of upright, the hips at least 2 cm off the
seat in the air), it plays every weapon class's clips on both genders with every armed part at 30 fps, while the
weapon is in hand, the support hand placed as the runtime places it, and fails when:

- a hand is more than 1 cm inside the body or the widest coat (`envelope.mjs`: per torso bone, the furthest the skin
  and every Clothes part reach in 24 slices along it and 16 sectors round it; any fox can wear any coat);
- a wrist bends past `WRIST_MAX` + 3° (fists: 25°);
- the thumb tip is more than 4 cm from a held hilt's axis (open);
- the blade leaves the hand on its little-finger side (the grip is on the blade, past the guard);
- a rifle's barrel runs through the fox's head or body, or the 2 m in front of its muzzle comes within 2 cm of them;
- what a shaft carries comes within 4 cm of the face or 3 cm of the body.

On the Tron it also prints how far the rider's joints stand above the glass canopy, seated and tucked.

The bake reads only the two `_RM` GLBs. Once a bake is final, the rest of the download (the zips, FBX and Unity
files) can be deleted; `bun run fetch` brings it back.

The viewer (`/mockups/anim/index.html`) shows the uploaded library by default, `?baked=local` the local bake, and no
`baked` the live keyed clips only. `?foxes=1,4` picks foxes, and `?tour=1` runs the proof tour. `window.viewer` has
the tuning helpers: `pose`, `swing`, `rideShot`, `hopShot`, `sheet` and `cells` freeze the scene and step it by hand, so
a contact sheet shows exact frames. Each cell renders at its own size, and a cell's camera `{ fit: direction }`
(`frameActors`) frames the foxes, their weapons and bikes from that side, so the picture fills the cell. The tour shows
three foxes at a time, the camera following them from the front three-quarter side, with the readout at the top.
`bun run stills` writes the contact sheets, including `11-handles`: a close-up of the hand on the handle for every
armed Back part.

The upload authenticates like the trait upload: link `tools/anim` to the Vercel project and pull its env right before
uploading (`vercel link --project bad-fox-mc && vercel env pull .env.local --yes`). That writes a short-lived OIDC
token and the store id to the gitignored `.env.local`. Ben runs that step.

`bun run check` fails on:

- a keyed clip with keys or events outside it;
- a NaN anywhere;
- a baked clip missing from a set, or with non-unit quaternions or the wrong length;
- a bake older than the clips or the code that bakes them (`build/bake.json` holds a hash of both; the upload and
  `publish.mjs --local` refuse it too), or a hand-keyed clip whose baked tracks are more than 1° or 2 mm off the clip
  sampled live;
- an additive clip that adds nothing;
- missing weapon data;
- a hand more than 1 cm off its grip, or a foot more than 1 cm off its peg, on any of the 11 bikes for either gender.
  The ride check uses the real `FoxAnimator` and `RideController` through hop on, sitting still, leaning both ways,
  steering both ways, braking, tucking, rough ground, in the air and looking aside, then hop off. The bike stands turned
  and away from the origin, and the misses are measured against its own anchors at the end of each frame;
- a rider whose torso (pelvis to neck) leans more than 70° from upright in any of those scenes (a rider folded over
  the tank still reaches the grips, so the contact check alone misses it).

It warns when a standing fight clip pushes a foot more than 3 cm through the floor.

The unit tests (`bun test`) cover IK, channel interpolation, mirroring, every keyed clip, the retargeter, the animator
(cross-fades, one-shots, events, look-at), riding, weapons, the tail and the loader, on a synthetic rig; riding and
look-at also run on both real rigs (`data/anim/rigs.json`).

## Runtime API (for the game, and #22 bike physics)

```ts
import { FoxAnimator, RideController, WeaponRig, createAnimLibrary } from './anim';
import manifest from '../data/anim/manifest.json';

const lib = createAnimLibrary(manifest);            // one per game
const anim = new FoxAnimator(fox, lib);             // one per composed fox
await anim.ready(['core']);
anim.locomote(speed);                               // every frame on foot: idle / walk / run blended by m/s, feet phase-locked
anim.update(dt);                                    // every frame, after the game moves the fox
anim.on((e) => …);                                  // { name, clip, time }: 'impact', 'step_L', 'grab', 'seated', …
anim.play('knockdown_back', { hold: true });        // resolves when the one-shot ends or is cut off; then locomotion (or `next`)
anim.play('getup_back');
anim.toLocomotion();                                // cut a one-shot off (a respawn, a teleport)
anim.lookAt(target, 1);                             // the head turns toward a world point (50° aside, 30° up or down)
```

- `locomote()` lets a one-shot finish: a swing, a hit or a get-up keeps the body until it ends. A loop or a held last
  frame gives way at once. `toLocomotion()` does not wait, and `toLocomotion(0)` is there on the next frame.
- `play()` resolves when a one-shot ends or something takes its place, so nothing waits forever. `run()` is the same and
  says which: `true` when it ran to its end. Both reject for a clip that is unknown or not loaded.
- Events are told at the end of `update()`, when the pose is final: on `impact`, `weapon.tips()` is what the frame shows.
  A clip that is fading out tells nothing more.
- `anim.travel` is how far the clips moved the fox in the last `update()`, in metres in the fox's own space (+X left,
  +Z forward, Y always 0). The animator never moves the fox by it: the owner of the fox's place does, so a wall still
  stops it. The clip being played counts in full from its first frame, however long it fades in, so a blow carries the
  fox the whole distance at any fade and frame rate. A clip that was cut off counts by what is left of its weight, so the
  fox slows down with the fade. On a held last frame it is zero. Live and baked clips are read alike, but only the
  retargeted clips have the curves today (`knockdown_back`, 1.76 m back, and `hit_front`, 1.5 cm), so a library of live
  clips alone never travels; `knockdown_front` falls on the spot.

  On a bike it is zero. **Not for a fox a physics body already carries** (thrown off a bike, sliding on the ground): the
  body is the travel, and adding this would move the fox twice. It is for a fox knocked down while it stands on its feet.

```ts
anim.update(dt);
const go = anim.travel.clone().applyQuaternion(fox.quaternion);    // metres over the ground, this frame
// a physics walker: one move() a frame, the clip's speed on top of the walking (a second call would replace the first)
walker.move({ vx: walk.vx + (dt ? go.x / dt : 0), vz: walk.vz + (dt ? go.z / dt : 0) });
// or, with no physics: fox.position.add(go)
```

**Riding (#22).** The physics owns the bike; the rider follows it.

```ts
const ride = new RideController(anim, bikeObject3D, bike.rig, bike.ride.class);  // data/traits/manifest.json bikes[id]
// make it while the bars point straight ahead: the grips are taken from the steer node as it is then
ride.standSpot();            // the fox's feet to hop on from, in the bike's space; from elsewhere the hop on moves it there
await ride.mount();          // hop on from the bike's left; resolves when seated (state 'riding')
// every frame, before anim.update(dt):
ride.set({ speed, topSpeed, lean, steer, throttle, brake, rough, airborne });
//   speed, topSpeed: m/s · lean: radians, + is to the left (bank, not steer) · steer: radians at the bars, + left
//   throttle, brake: 0..1 · rough: 0..1 ground roughness (offroad riders stand on the pegs) · airborne: off the ground
// the physics also rotates the bike's steer node (bike.rig.steer.node) by the steer angle: the hands follow the node
await ride.dismount();       // hop off to the left; the fox stays beside the bike (state 'off')
ride.bail();                 // thrown off: the fox detaches keeping its world pose, plays bail then airborne;
                             // the game flies it, then plays knockdown_back or knockdown_front and a get-up.
                             // While the clips still load it only calls the mount off (state 'off')
ride.miss;                   // { hands, feet } in metres this frame (debug: should stay under 0.01)
ride.dispose();              // gets a fox that is still on the bike off it
```

- `mount()` rejects when its clips don't load or another clip takes the body halfway; the fox is then off the bike. When
  `bail()` or `dispose()` called it off, or `dismount()` while its clips still loaded, it resolves: read `state`.
  `dismount()` does nothing during the hop itself.
- A one-shot while riding (a hit that does not throw the rider) goes back to the ride loop by itself.

- Seat styles come from the bike class (`STYLE_OF_CLASS`): cruiser (chopper, cruiser, retro), sport (sport,
  lightcycle, hover), offroad (offroad, scrambler), scooter, bicycle (pedals turn with speed).
- `bikeObject3D` is a holder at ground level, moved and turned by the physics. The bike's mesh sits inside it,
  `bike.rig.groundOffset` up, as the lab's cast does. The seat, grips and pegs in `bike.rig` are measured from that
  ground, so the rider adds `groundOffset` to them.
- Each frame the rider sits the pelvis on the seat and leans `Spine1`/`Spine2` toward the grips. It takes the most
  upright lean at which the farther arm reaches its grip at the style's reach. If no lean gets there, it stays upright
  when the grips are close, and otherwise takes the lean that comes closest (at most 30° while the hands are still on
  their way during a hop on). The lean eases toward that (0.1 s), so the torso never pops, and the head takes back most
  of a forward lean so the eyes stay on the road. Then it puts each palm on its grip, through the steer node, with the fist around the bar, and
  the ball of each foot on its peg or pedal. A grip still out of reach lifts the shoulder. The earlier static mount
  (`tools/traits/preview/ride.js`) put the wrist near the grip, solved once with a fixed lean, and ignored the
  steering; that is why hands missed the bars on some bikes.
- The lean, tuck, brace, stand and air layers are additive, so they stack on the seat-style loop and on each other.
- The tuck brings the chest down to the tank. At the tuck layer's weight the lean solver keeps at least the tuck's
  lean (45°) and aims for a shorter reach, so the elbows bend and come in rather than the torso straightening back up.
- The stand lifts the hips straight over the pegs, on the balls of the feet with the knees still bent (90 % of the leg
  from hip to ankle), measured per bike and fox. It comes in with speed (fully at 3 m/s), so a parked rider sits. The foxes' legs are short against the bikes (seated,
  they reach the pegs only by sinking into the seat), so the rise is about 7 cm on the Dirt Bike and 10 cm on the
  Scrambler. A fixed lift would pull the feet off the pegs.
- In the air (`airborne`, any style) the `ride_air` layer lifts the hips 60 % of the way from the seat to standing on
  the pegs and 4 cm back, so the knees give and the body comes off the seat, the chest over the bars. Before, `airborne`
  only added to the stand on offroad bikes, and the still looked seated.

**Fighting.**

```ts
const weapon = new WeaponRig(anim, lib.weaponOf(backSlug));   // backSlug: the fox's Back part slug, or undefined
await weapon.draw();          // reaches over the shoulder, takes it at 'grab', holds the class guard (upper body)
await weapon.attack('light'); // full body standing; { moving: true } swings over walk or run
weapon.tips();                // world handle and tip per blade on the 'impact' frame: hit tests and trails
await weapon.holster();
```

`weapon.drawn` says where the weapon really is: it turns true at `grab` and false at `release`. Getting on a bike puts
it on the back, and `draw()` and `attack()` do nothing there. A hit or a fall may cut in at any time: each call still
resolves, and the guard comes back once the fox stands or walks (so lower it with `holster()`, not `anim.stopUpper()`).

Two-handed classes keep the support hand on the shaft by IK every frame, however the swing bends the arms. Polearms
and rifles are drawn and put back out by the right side, the far end up and away from the head; the support hand takes
the shaft only once it is in front (`SUPPORT_HOLD`), since held out there the left arm would cross the face.

**Layers, per frame:** base clip(s) cross-faded on a three.js `AnimationMixer` → upper-body overlay → additive layers →
post steps in order (ride IK 10, weapon support hand 20) → tail spring → look-at.

- The base weights always add up to 1. three.js fills anything short of 1 with the rest pose, which showed as a flash of
  spread arms when a clip replayed or a third one cut in. `play()` uses its own copies of a clip (the same track
  arrays), so a clip can fade into itself and `idle` can play on its own beside locomotion.
- The look-at turns the head only: the neck carries the clavicles, and would pull the hands off the grips.
- Before the mixer runs, the animator puts back the pose the mixer made last frame, and after it runs it saves the
  result. So the layers on top never accumulate. A paused or clamped action holds its pose (a knockdown with `hold`).
- three.js writes a channel only when its blend differs from the one it made the frame before. A channel that holds
  still while a new clip takes over (curled fingers from the guard into a swing) was never written again, so the
  layers and post steps in between left the fingers open. The animator clears the mixer's last blend before each
  update (a private three.js buffer layout), so every bound channel is written every frame.
- A full-body one-shot (an attack, a hit, a knockdown) fades the upper-body overlay out first, so a swing owns the arms
  instead of the guard holding them.
- Keyed full-body clips keep both feet on the floor: after sampling, a two-bone IK pass lifts an ankle that went below
  the rest floor (`floor: false` turns it off, as on a bike or in the air).
- The loader clones an additive clip before `makeClipAdditive`. The bake's resampling shares identical keyframe arrays
  between clips, and three.js makes a clip additive in place, so without the clone one additive clip zeroed the
  rest tracks of every clip that shared them.

## Not verified yet

- In the game: these were tuned in the viewer only. The hop-on path assumes the fox stands on flat ground at the bike's
  left, and the knockdown's root motion assumes nothing in the way.
- Foot sliding while the gait blend is between two clips (walk to jog): the feet are phase-locked, but the blended
  stride does not exactly match the speed. It reads well up to a run, and was not measured in the game.
- Finger contact on the grips: the fists close around the bars, but the fingers are not solved onto the bar's surface.
- The Tron's canopy: the glass is its own mesh (`Tr_Glass`, transparent, 66 % opaque) over the seat, its top about
  36 cm above the seat. The check prints how far the rider stands through it; the bike is unchanged.
- Standing on the pegs: the rise is limited by the foxes' leg length against the bikes' peg height (see Riding). A
  higher stand needs higher pegs or smaller bikes, a decision outside this work.
