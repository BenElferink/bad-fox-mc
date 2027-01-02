# Riding the bikes

How the 11 guest bikes ride ([#22](https://github.com/BenElferink/bad-fox-mc/issues/22)). It lives in `src/ride/`, on top of the engine's
physics ([engine.md](engine.md), "Physics and streaming") and the fox animations ([#19](https://github.com/BenElferink/bad-fox-mc/issues/19)).

The physics worker owns where a bike is: engine, tyres, suspension, collisions. It holds a two-wheeled bike upright. `src/ride/` owns
how it feels: what each bike does with your hands, how its body moves, when the rider comes off, and the camera.

| File | What |
|---|---|
| `bikes.ts` | The bikes from `data/traits/manifest.json`, and `vehicleSpec()`: a rig and ride profile as the physics' `VehicleSpec` |
| `feels.ts` | The feel of each class, as data. **Tune here** |
| `feel.ts` | Applies it every frame: hands to physics inputs, and the lean, squat, dive, wheelies, slides, bumps and landings |
| `crash.ts` | Which impacts are crashes, and how the fox flies |
| `rider.ts` | The rider's states: on foot, walking up, hopping on, riding, stopping, hopping off, thrown, down, getting up |
| `foot.ts` | Walking, and walking round to a bike's left side. The physics' walker does the moving, so walls and kerbs count |
| `camera.ts` | The chase camera |
| `input.ts` | Keyboard, gamepad and touch as one action map |
| `session.ts` | One fox and one bike, tied together. Everything it drives is behind an interface (physics, view, fox) |
| `view.ts`, `fox.ts` | Those interfaces over three.js and over #19's `FoxAnimator` and `RideController` |
| `still.ts`, `hold.ts` | A fox with no animations, until #19's clips are in the build; its hands stay round the grips as the bars turn |
| `under.ts`, `tuck.ts` | What of each bike comes near the road as it leans; the inside foot off its peg (`bones.ts`: the fox's bones in the bike's space) |
| `lie.ts` | The ground under a bike as it is drawn, from how far the physics' springs are pressed |
| `play.ts` | The ride in `/play`; `src/play/plugins/ride.ts` registers it |
| `bench.ts` | A bike on a flat plain without Rapier, to compare bikes in tests |

Only `view.ts`, `fox.ts`, `still.ts`, `hold.ts`, `tuck.ts`, `bones.ts` and `play.ts` use three.js. Angles are radians; + is to the left, for bars, lean and yaw.

## In `/play`

`/play?ride=<bike>`: `champ`, `chopper`, `dirt_bike`, `hog`, `hover_bike`, `lowrider`, `ninja`, `scrambler`, `steampunk`, `tron` or
`vespa`; `&fox=<n>` picks the rider. The bike waits in the right lane of the road nearest the view (`&view=`), or nearest
`&at=<x>,<z>[,<heading in degrees>]`, the fox beside it: `E` gets on. The fox stands and sits still until the build has #19's runtime (`src/anim/`) and its baked clips (`data/anim/manifest.json`);
then it uses them, with nothing to change here. A HUD's touch controls reach the ride as events on `/play`'s HUD layer:

```ts
sendRideControl(ctx.hud, { control: 'boost', down: true }); // src/play/plug.ts; play.ts listens with onRideControl
sendRideControl(ctx.hud, { tap: 'recover' });               // back on the road
sendRideControl(ctx.hud, { menu: true });                   // a screen opened; false when the last one closes
```

While a menu is open nobody is on the controls: the bike rolls on without its brakes (one that was stopping too), and presses and taps
do nothing, `recover` included. A HUD that has "back on the road" in a menu sends `menu: false` first. As the menu closes, a trigger or
stick still held counts again, a key or a thumb has to be pressed again, and no button still down hops, swaps traits or recovers.

Back on the road is Backspace (`R` is the HUD's). It goes to the last firm ground the bike was moving on, about a second back.

## Using it

```ts
import { BikeModel, FoxActor, guestBikes, listen, RideInput, RideSession, Tuck } from '../ride';

const model = new BikeModel(bike);
model.add('base', gltf.scene);                    // and 'traited' for the Champ
scene.add(model.chassis);                         // straight into the scene: the fox leaves the bike into its parent
await anim.ready(['core', 'ride']);
const rider = new RideController(anim, model.chassis, bike.rig, bike.ride.class);
const actor = new FoxActor(anim, rider, scene, new Tuck(fox, model.chassis)); // the tuck keeps its feet off the road
const ride = new RideSession({ bike, physics, world, view: model, actor, at, calm: reducedMotion });
const input = new RideInput();
const stop = listen(input);                       // and onRideControl(ctx.hud, (c) => input.touch(c))
// every frame, after physics.frame():
const cam = ride.update(input.read(dt, navigator.getGamepads()), dt, real); // `dt` may be capped; `real` seconds since the last frame
camera.position.set(...cam.pos); camera.lookAt(...cam.look); camera.rotateZ(-cam.roll); camera.fov = cam.fov; // then updateProjectionMatrix()
```

Call `ride.hide()` when the page is hidden: the physics runs on without frames, so the bike brakes and the fox stands still until the next `update`. Call `input.release()` with it:
a key let go meanwhile is never heard.

`input.enabled = false` while a menu is open (`{ menu: true }` does it). `ride.frame` has the slide, the loose ground, the acceleration and the landing for
dust and sound.

To check the bikes in a real page, with a preview running (`bun run build && bun run preview --port 5198`):

```bash
cd tools/play && bun install && BASE=http://localhost:5198 OUT=/tmp/rides bun src/ride.mjs keys pad touch film
```

It rides every bike with the keyboard, one with a gamepad and two on the phone tier with touch events, and films one take for a PR.

## The bikes

| Bike | Class | How it rides |
|---|---|---|
| Champ | bicycle | Flicks over at once, power comes in pedal strokes, weak brakes, rolls for ever; wheelies only if you pull it up |
| Chopper | chopper | Slow to tip in, runs wide, squats and shakes, rolls on. No bars to turn: it steers by its lean and the rider |
| Lowrider | chopper | A boat: soft, bouncing, floating, and it scrapes before it leans far |
| Dirt Bike | offroad | Tall and loose, front up at every chance, best sideways on dirt |
| Hog | cruiser | A shove of torque, heavy engine braking, dives hard on its nose, hard to knock you off |
| Hover Bike | hover | Glides on after you turn, coasts for ever, and the ground never reaches it |
| Ninja | sport | Instant, leans furthest, stands on its nose under brakes; loose ground pushes it about |
| Scrambler | scrambler | Backs into corners on tarmac, slides on dirt, a small wheelie off the line |
| Steampunk | retro | Slow to build, comes in piston strokes, and the flywheel keeps pushing after you let go |
| Tron | lightcycle | Full power at once, corners nearly flat, never slides, stops dead when you shut off |
| Vespa | scooter | A gentle pull, darts through gaps, and its tiny wheels find every hole |

`trial.test.ts` rides every bike on the game's own simulation (Rapier, no page): it stands, pulls away with boost, brakes, holds
full lock both ways, and keeps its line at full throttle on gravel, grass and sand. `trial.ts` is what it rides them with.

`ride.test.ts` measures every bike on ten things that are not speed (roll, tip-in, lean, wheelie, dive, slides, shake, wander, pulse)
and fails if any two come out close.

**Boost** is full throttle and more: `boost.push` in `feels.ts`, from 1.25 (Ninja, Lowrider) to the physics' limit of 1.6 (Steampunk), after
`boost.ramp` seconds, from the Tron's at once to the Steampunk's 1.2 s. The top speed goes up as much. It needs the throttle, and the brake
ends it. Without it an engine loses up to 40% of its pull on the way to its top speed; boost gives that back too.

**Suspension.** `springHz` and `damping` set how a bike bounces. The travel follows from the bounce: the physics hangs the hubs half way down
the travel, so half of it has to be what the bike sinks under its own weight, or it rides too high or too low.

**Full lock** is the lean limit at any speed: past walking pace the bars turn only as far as leans the bike to its `maxLean`. The physics
reports 46° at most, so the Ninja's `leanLook` stretches that to its 56°. The physics keeps the Hover Bike level; its bank is drawn here.

**Nothing goes through the road.** `under.ts` holds what of each bike comes near the road as it leans, measured on its model: the tyres'
cross-sections and the low points of the frame. From it `view.ts` stands a leaning bike on the edge of its tyres, up to 4 cm higher, and stops
the springs where the frame would touch. The road is where the two tyres stand (`lie.ts`): the physics says how far each spring is pressed
(`WheelState.press`), so the body moves as it does there while each tyre stays on the ground, on a landing or a dip too, and hangs under the bike
in the air. Across the bike the road is the ground's own slope, as the physics stays level on it. A brow between the tyres lifts the frame off it. A dropped bike lies on what sticks out of it.
A wheelie or a stoppie turns it about the hub of the wheel that stays down. Where the frame scrapes before the lean limit, `leanLook` shows
less of the lean (Tron 2°, Steampunk 13°, Chopper 26°, Champ 36°); the bike turns as before. The foot on the inside comes up off its peg to
stay 1 cm clear (`tuck.ts`), up to 9 cm on the Vespa; it works on the bones after the rider has posed them, so it serves the stand-in and
#19's rider alike. A new model of a bike needs new numbers in `under.ts`.

**Decks.** What is under the bike and the fox comes from the engine's `Floor`: a pier or a quay is ridden and walked on as what it is made of,
and is dry. Under it, or off its side, is the water. At its edge the fox gets off on the side that is there, and never walks over the edge to its bike.

**Ground.** How loose a surface is comes from its `rolling` in `data/surfaces.json`: up to 0.02 it is firm, from 0.04 it gives way.
Loose ground lets the back slide on the throttle and pushes the bars about, less on a bike with more `offroadGrip`. Grip, rolling
resistance and top speed on a surface are the physics' part.

**The Champ's toggle** ([#14](https://github.com/BenElferink/bad-fox-mc/issues/14)). `T`, the left stick's click, or `ride.toggle()` swaps it between
the plain bike and #0001's traits mid-ride: new model and new physics at the same place and speed.

## Controls

| | Keyboard | Gamepad | Touch (HUD) |
|---|---|---|---|
| Throttle, brake | `W` `S` or arrows | Right, left trigger | Right thumb |
| Steer | `A` `D` or arrows | Left stick | Left thumb |
| Front up, front down | `F` `V` | Left stick back, forward | |
| Hop on or off | `E` | Top button | Hop |
| Look, look back | `B` (back) | Right stick, its click | |
| Boost | `Shift` | Left bumper | Boost (tap on, tap off) |
| Champ's traits | `T` | Left stick click | |
| Back on the road | Backspace | | the HUD's tap |

On foot the same controls walk, and boost (`Shift`, left bumper) runs. A tap of hop while rolling brakes to a stop first and the
throttle cancels it; holding it above 4 m/s jumps off. Slides need no button: brake while turning.

## Coming off

Impacts add up over about a tenth of a second and count as the speed they took from the bike: 7.5 m/s head on, 5.5 from the side
or 9 from below throws the rider, scaled by how tough the class is. A third of that shakes the bars. The fox flies on with the speed
it had before the hit (15 m/s at most), lands, slides, and gets up; the bike drops on its side and is stood up again when the fox
walks back to it. It passes through its own bike on the way off. Deep water puts bike and rider back on the last firm ground they rode over.
The ground is solid only within a few hundred metres of the fox: a bike left farther off is kept where it was parked.

**Foxes on foot** stand in the physics like posts. A bike that hits one at 4 m/s or more gets its speed back, less the share a fox weighs
(13% on the Hog, 43% on the Champ), and shakes its bars at most; slower, it stops. The fox it hit is thrown the way the bike was going
and gets up again. That is for whoever runs that fox: a `RideSession` does it for its own. A fox walking into its own parked bike just stops.

## The camera

Behind and above, 3.6 m back at rest to 5.4 m at 45 m/s, with the lens opening from 58° to 80°. It follows where the bike is going rather
than where it points, so a slide shows the bike side on. It looks into turns, smooths bumps out of the view, and shakes a little on
rough ground. It sweeps a ball from the bike to where it wants to be (`physics.probe`) and comes in at once when something is in the way.
With reduced motion there is no shake or roll and the lens barely opens.
