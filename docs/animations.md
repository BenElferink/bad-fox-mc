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
- The genders' proportions differ (clavicle offset, forearm length), so every clip is baked per gender, and the keyed
  clips place hands by IK on each rig instead of storing rotations.
- Fox space: +Y up, +Z forward, +X the fox's left. `src/fox/compose.ts` scales each composed fox to 1.75 m (headwear
  included, so a tall hat makes a fox a few percent smaller). Clips are rotations plus the pelvis position, so they fit
  every fox of a gender.
- Every Back trait is skinned 100 % to `Spine2`. That is what makes drawing a weapon possible: the back mesh is hidden
  and rigid copies are shown in the hand.

## Where the clips come from

| Clips | Source |
|---|---|
| idle, walk, jog, run, hit front and back, knockdown back and front | Quaternius' **Universal Animation Library 1 and 2, Standard** (CC0, free, no account), retargeted onto both rigs |
| ride (per seat style), lean, tuck, brace, stand, look back, hop on, hop off, bail, airborne | hand-keyed (`src/anim/clips/ride.ts`) |
| weapon draw, holster, idle, light and heavy attacks per class, get up from the back and the front | hand-keyed (`src/anim/clips/fight.ts`) |

Mixamo was ruled out (it needs an Adobe account). The UAL zips are fetched into `tools/anim/.cache/`, which git
ignores. `tools/anim/src/ual_pins.json` pins their size and sha256 after the first download, and later fetches refuse
anything else.

### Hand-keyed clips as data

A keyed clip (`src/anim/keyed.ts`) is a list of keys on channels, evaluated on whichever rig it plays on:

- `aim` (a bone points a direction, fox space), `turn` (pitch, yaw, roll in degrees), `twist` (about the bone);
- `root` (pelvis offset, metres) and `height` (pelvis above the soles; ≤ 0 means relative to standing);
- `grip` (a palm position in arm lengths from the shoulders, the fist axis and the knuckle direction, all in the
  chest's frame: solved by IK, so a two-handed hold fits both genders), `elbow` (pole), `curl` (fingers 0..1).

Each key has an ease: `smooth` (C1 Catmull-Rom, loops wrap), `linear`, `hold`, `in`, `out`, `inOut`, `back`
(overshoot) or `snap` (a fast strike that settles). Each channel interpolates on its own, and `lag` delays a bone (the
head trails the chest, the hands trail the arms), which gives overlap for free. `events` mark frames the game cares
about (`impact`, `grab`, `release`, `seated`, `foot_down`, `step_L`/`step_R`). `curves` drive the runtime during hop on and
off (`path` from the stand spot to the seat, `lift`, IK weights, foot plants).

## Weapon classes

| Class | Back traits | Foxes | Hold |
|---|---|---|---|
| unarmed | none, Angel Wings, Devil Wings | 3,521 | fists |
| bat | Baseball Bat, Nail Bat, Hockey Stick | 960 | two hands |
| polearm | Trident, Scythe, Blue Flag, White Flag, Gara | 674 | two hands, wide |
| rifle | Rifle | 263 | two hands, butt strikes |
| dual | Samurai Swords, Lightsabers | 236 | one blade per hand (the one back mesh is split in two) |
| blade | Machete | 209 | one hand |
| heavy | Big Sword (male only) | 137 | two hands |

`tools/anim/src/weapons.json` holds the class of each Back value. `src/anim/weapons.ts` `CLASS_OF_BACK` mirrors it.
`tools/anim/src/weapons.mjs` measures each armed part into `data/anim/weapons.json`: the handle (where the palm sits),
the tip and the edge direction per blade, in `Spine2` space, plus the support-hand distance. Overrides per part
(`flip`, `roll`, `grip`, `support`) go in `weapons.json` after a look in the viewer.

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
bun run build               # rigs (once) → weapons → bake → check
bun run upload              # needs Ben's env pull first (below); writes data/anim/manifest.json
bun run record              # the proof video, with `bun run dev` running at the repo root
```

The upload authenticates like the trait upload: link `tools/anim` to the Vercel project and pull its env right before
uploading (`vercel link --project bad-fox-mc && vercel env pull .env.local --yes`). That writes a short-lived OIDC
token and the store id to the gitignored `.env.local`. Ben runs that step.

`bun run check` fails on:

- a keyed clip with keys or events outside it;
- a NaN anywhere;
- a baked clip missing from a set, or with non-unit quaternions or the wrong length;
- a hand more than 1 cm off its grip, or a foot more than 1 cm off its peg, on any of the 11 bikes for either gender.
  The ride check uses the real `FoxAnimator` and `RideController` through hop on, sitting still, leaning both ways,
  steering both ways, braking, tucking and rough ground, then hop off.

It warns when a standing fight clip pushes a foot more than 3 cm through the floor.

The unit tests (`bun test`) cover IK, channel interpolation, mirroring, every keyed clip on both rigs, the retargeter
and riding on a synthetic rig.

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
anim.play('knockdown_back', { hold: true });        // one-shots resolve when they end; then locomotion (or `next`)
anim.play('getup_back');
anim.lookAt(target, 1);                             // head and neck turn toward a world point
```

**Riding (#22).** The physics owns the bike; the rider follows it.

```ts
const ride = new RideController(anim, bikeObject3D, bike.rig, bike.ride.class);  // data/traits/manifest.json bikes[id]
await ride.mount();          // hop on from the bike's left; resolves when seated (state 'riding')
// every frame, before anim.update(dt):
ride.set({ speed, topSpeed, lean, steer, throttle, brake, rough, airborne });
//   speed, topSpeed: m/s · lean: radians, + is to the left (bank, not steer) · steer: radians at the bars, + left
//   throttle, brake: 0..1 · rough: 0..1 ground roughness (offroad riders stand on the pegs) · airborne: off the ground
// the physics also rotates the bike's steer node (bike.rig.steer.node) by the steer angle: the hands follow the node
await ride.dismount();       // hop off to the left; the fox stays beside the bike (state 'off')
ride.bail();                 // thrown off: the fox detaches keeping its world pose, plays bail then airborne;
                             // the game flies it, then plays knockdown_back or knockdown_front and a get-up
ride.miss;                   // { hands, feet } in metres this frame (debug: should stay under 0.01)
ride.dispose();
```

- Seat styles come from the bike class (`STYLE_OF_CLASS`): cruiser (chopper, cruiser, retro), sport (sport,
  lightcycle, hover), offroad (offroad, scrambler), scooter, bicycle (pedals turn with speed).
- Each frame the rider sits the pelvis on the seat and leans `Spine1`/`Spine2` until the shoulders are at the style's
  reach from the grips. Then it puts each palm on its grip, through the steer node, with the fist around the bar, and
  the ball of each foot on its peg or pedal. A grip still out of reach lifts the shoulder. The earlier static mount
  (`tools/traits/preview/ride.js`) put the wrist near the grip, solved once with a fixed lean, and ignored the
  steering; that is why hands missed the bars on some bikes.
- The lean, tuck, brace and stand layers are additive, so they stack on the seat-style loop and on each other.

**Fighting.**

```ts
const weapon = new WeaponRig(anim, lib.weaponOf(backSlug));   // backSlug: the fox's Back part slug, or undefined
await weapon.draw();          // reaches over the shoulder, takes it at 'grab', holds the class guard (upper body)
await weapon.attack('light'); // full body standing; { moving: true } swings over walk or run
weapon.tips();                // world handle and tip per blade on the 'impact' frame: hit tests and trails
await weapon.holster();
```

Two-handed classes keep the support hand on the shaft by IK every frame, however the swing bends the arms.

**Layers, per frame:** base clip(s) cross-faded on a three.js `AnimationMixer` → upper-body overlay → additive layers →
post steps in order (ride IK 10, weapon support hand 20) → tail spring → look-at. Full-body clips write all 66 bones,
so nothing accumulates between frames.

## Not verified yet

The code above was written before any of it ran. These need the first bake, the check and a look in the viewer:

- UAL file format, clip names and bone names (`sources.json`, `ual_map.json` hold candidates).
- The finger curl sign (`FINGER_BEND`), the palm depth, and the grip and knuckle numbers in the keyed clips.
- How every swing reads: timing, arcs, the dual spin, the rifle butt strikes.
- Whether legs reach the pegs on the tallest bikes without the seat slide hitting its limit.
- Gara's class (filed as a polearm), and which end of each weapon is the handle (`weapons.json` `flip`).
- The itch.io download flow in `fetch_ual.mjs`. If it changed, download the two Standard zips in a browser into
  `tools/anim/.cache/ual1.zip` and `ual2.zip` and rerun.
