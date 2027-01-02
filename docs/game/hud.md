# The game HUD

The Club Burner HUD ([#30](https://github.com/BenElferink/bad-fox-mc/issues/30)), built from the combined A+B direction Ben chose on
[#18](https://github.com/BenElferink/bad-fox-mc/issues/18) (the mockup is `mockups/hud/`). It lives in `src/hud/` and draws over
the game canvas. It reads **one typed state** and has **one mount function**; the game systems that do not exist yet (turf, combat,
objectives) feed that state with sample data until they land.

## Mounting it

```ts
import { mountHud, sampleState, type HudState } from '../hud'

const hud = mountHud(document.body, {
  state: sampleState(),            // later: the game's own HudState
  portrait: (n) => portraitUrl(n), // a fox portrait for a token number (the engine renders it from the trait files)
  onControl: (c) => bike.touch(c), // touch thumbs: { control: 'l'|'r'|'gas'|'brake'|'boost', down }, { tap: 'swing'|'hop'|'recover' } or { menu: boolean }
  onCommand: (c) => game.command(c), // { type: 'branch' | 'route' | 'rally' | 'fox' | 'bike' | 'ride-out' | 'resume' | … }
})
// every frame:
hud.setState(nextState)
```

`setState` is cheap: numbers, bars, pins and the minimap are patched in place; the markup is redrawn only when its structure
changes (a crew member joins, a bike is picked, a fork appears), and focus is kept. The HUD follows the game by itself
(`screen: 'auto'`: riding, fork, turf fight, attack); `hud.setScreen(...)` forces one, and `onScreen` reports when the player
opens or closes the Burner.

### What the game owns

- **The bike.** Keyboard and gamepad driving stay in the engine. The HUD reads the gamepad only to switch the prompts to gamepad
  glyphs and to run menus (D-pad opens the Burner on the road and steps focus in a menu; the bottom button presses; the east button
  steps back). The on-screen touch thumbs call `onControl`.
- **World pins.** The engine projects the turf pin, the control ring, the road sign and the fighters' health bars to HUD pixels each
  frame (`state.markers`), and gives the minimap world metres (`state.minimap`). The HUD never touches three.js.
- **Portraits.** `portrait(n)` returns an image URL; until it resolves the patch is empty.

## State

`src/hud/state.ts` is the contract. `HudState` carries what is on screen: speed, health, back weapon, district and turf, the crew,
who holds which turf and how firmly, a live attack, the fork's branches, objectives, crew chat, Backlot listings, the garage, the
county geometry, and the pins and minimap. **No words are fixed in the views**: the Burner's lock-screen notes (`inbox`), the Backlot's
chips and footnote (`market`) and the garage footnote (`garage.note`) all come from the state; the views only name controls and labels. `fixture.ts` is the same data as the approved mockup (typed), and `stagedState(screen)`
stages it for each of the ten screens. Everything in the fixture is **sample data**: nothing is for sale or signed, and the county
layout is a stand-in until #20's road graph feeds it.

## The ten screens

Four on the road, six on the Burner or the pause patch, each on desktop and a landscape phone, with keyboard, gamepad and touch
prompts:

| Screen | What |
|---|---|
| ride | the speed strip, health, back weapon, crew patches, chrome minimap with the badge's wings, the turf pin, the district rocker on entry, the Burner peeking |
| junction | the road sign at the fork, one enamel plate per road, and the way back |
| turf | the control ring over the corner, the fight's prompts, health bars over the fighters |
| alert | the Burner buzzes: the attack, the hold clock, and the two answers |
| map, jobs, crew, burner (Backlot), garage | the Burner's apps, with a dock |

The map app (`mapview.ts`): on the phone the whole county fits the card; on desktop it is a window on the county, centred on the player,
`PAN_UNITS_H` map units high, dragged with the mouse, panned with the arrow keys (map focused) or the right stick, its edges faded. Labels are
placed on the node side with no road, node or label under them and inside the map (`placeLabels`); a node's tap circle is `HIT_R` units. A test
holds the on-screen label (11 px) and tap (44 px) minimums.
| pause | your back patch, the menu (Resume, Back on the road, Controls, Settings, Leave to Clubhouse) and the controls for the input in use |

`{ menu: true }` goes to `onControl` when a non-road screen opens (and `{ menu: false }` when it closes, on mount and on dispose), so the ride knows the game is not being driven. Back on the road closes the menu first, then sends `{ tap: 'recover' }` (the button, Enter on it, the pad's bottom button and Backspace all take that path). Opening a menu clears the HUD's copy of what is held and the Boost latch (the ride lets go of them too); a hidden tab, a window that loses focus and `destroy()` release every held control, gas and boost included. The HUD may mount before the ride has loaded, so `onRideControl` (`src/play/plug.ts`) dispatches `ride-listening` on the HUD layer right after the ride starts listening; `plugins/hud.ts` hears it and calls `hud.resend()`, which sends `{ menu }` again, a latched boost and the controls held. The ride has nothing to do for it. What is held lives in `held.ts` (no DOM, tested): one entry per pointer, a control is held while any pointer holds it.

The Burner and Answer buttons on the touch pads act on the press, not the click: a second finger gets no click while a thumb holds the gas (keyboard and pad clicks still work). The prompts (keyboard, pad, touch) change only after a press is over and its click delivered, and for a pad only on a fresh button press. One fork takes one choice (a stick already over when the fork appears, or still over after a choice, chooses nothing; it takes a fresh push). The redraw key (`struct.ts`) is per screen: it holds what the showing screen draws and nothing else.

What the game passes in: `portrait()` returns a URL the caller owns (the HUD never revokes one, so cache by token number); colours in the state are the game's own, never a player's text (they go into `style` attributes). A club, node or listing place the state does not carry draws without a name; it does not throw.

The smallest phone the HUD is drawn and checked for is **667 x 375** CSS px landscape (the layout is a container query: 900 px wide or less, or 500 px tall or less, so a 932 or 956 px iPhone Pro Max is a phone too); the shots cover it and 844 x 390.

## Keys

`R` (or RB) rallies the crew on the road screens. `M` map · `P` Burner · `C` crew · `O` objectives · `G` garage · `Esc` pause or back · `Q`/`E` previous/next Burner app · at a fork `A`
`D` (or the side arrows) take the left and right road, `1` goes straight and `2` turns back (W, S and the up and down arrows are the bike's gas and brake, so they never choose. This differs from the approved mockup, which used W and S; on a pad the left stick steers into a side road, the right button goes straight and the bottom button turns back). Hotkeys are read by key code (`KeyM`), so they work on any keyboard layout; a held key fires once, Esc included. `Backspace` in the pause menu is Back on the road. Arrow keys and Tab move focus in a menu; Tab stays inside the open screen.

## Legibility and accessibility

- **Over bright daylight.** White type on the world sits on a soft dark scrim at the bottom and top of the road screens and carries a
  halo (`--halo`); the control ring and the pins have an enamel disc or a shadow. The Burner and pause are opaque enamel and leather.
- **Safe areas.** Every edge element sits inside `env(safe-area-inset-*)`; on a landscape phone the Burner is the whole screen and its
  dock respects the notch.
- **Focus.** Overlays take focus and keep it (Tab wraps), the road never steals it; one orange focus ring with a dark halo on every
  control. Prompts have screen-reader names ("Map: M", "D-pad up"); health, turf control and the legend are named; a polite live
  region announces each screen.
- **Touch.** Targets are at least 44 px. Boost is a latch in the same column as Swing and Hop, away from the steering and throttle thumbs:
  a tap turns it on (`onControl({ control: 'boost', down: true })`), the next tap off, so one thumb can keep the throttle down. The
  pause legend lists every control that works for the input in use.
- **Reduced motion.** No animation or transition runs; the district rocker simply shows and goes.

## Tokens

`src/hud/tokens.css` holds the colours, type stacks, safe-area variables and the edge gap. A shared element is fixed in one place and
reaches every screen.

## Not done yet

- **Fonts.** `src/hud/fonts.css` has the `@font-face` rules for the self-hosted Latin subsets (Oswald, Barlow, Barlow Condensed,
  Pirata One). `bun tools/hud/fonts.ts` fetches the files into `src/assets/fonts/hud/` and each licence into `public/fonts/`, and
  refuses any family that google/fonts does not list as OFL. The seven files (about 100 KB) are committed.
- **Wiring.** `src/play/plugins/hud.ts` registers the HUD in `/play` (sample state; `?hudscreen=<screen>&hudinput=<kb|pad|touch>`)
  until the engine writes a real `HudState`.

## Preview harness

`tools/hud/` is a review page for the HUD over a bright stand-in for the Sunlit world, with every screen, input and device size one
click away. It is not built into the site: `bun run dev`, then open `/tools/hud/`.
