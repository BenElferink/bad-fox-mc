# Bad Fox MC: HUD and UI mockup

Game HUD and menus, drawn live over the running Turf Wars slice (`mockups/world-slice`): the combined direction
**A+B** (the default) and the three directions it was picked from, all over
the real world, the real foxes and bikes built from the trait files, with the crew riding, fighting and taking the
corner while the HUD reads the game's own state every frame.

| Direction | Idea | Where things live |
|---|---|---|
| **A+B · Club Burner** (`ab`, default) | A's clean ride and Burner, in B's club colours. Nothing sits mid-screen while you ride: in-world pins and enamel signposts, the crew as stitched patches bottom-left, a chrome minimap with the badge's wings top-right, and the district rocker only for a moment as you enter. | Map (A's dark county map), jobs, crew chat, Backlot, garage are apps on a leather-cased Burner; turf alerts buzz it; pause is B's back patch. |
| **A · Burner first** (`a`) | Almost no HUD. Markers live in the world (a pin over the turf, a signpost at the fork, a ring over the flag); everything else is an app on your Burner phone, which peeks from the corner and buzzes when your turf is hit. | Map, jobs, crew chat, Backlot market, garage and settings are phone apps. |
| **B · Club colours** (`b`) | The HUD is the club's kit: arched patch rockers for where you are, crew as round patches with stitched health, a chrome tach with the back weapon tag, enamel road signs at the fork. | Map is a war table, jobs a cork board, crew a leather vest, the Burner a leather-cased phone, pause the back patch. |
| **C · Broadcast** (`c`) | Turf Wars as a live sports broadcast: a ticker with the week's standings, lower thirds, a rundown of objectives, a score bug and event feed in fights, telestrator arrows at the fork, a breaking-news chyron for attacks. | Map, objectives, crew, Burner, garage and menu are tabs of one full-screen shell with live data panels. |

Every direction has ten screens: **ride**, **junction** (choose a road at a fork), **turf** (the fight), **alert** (your
turf is under attack), **map**, **jobs**, **crew**, **burner** (the in-game marketplace), **garage** and **pause**.
Every screen works on desktop and phone (landscape), with keyboard, gamepad (generic glyphs, no console branding) and
touch prompts. A real gamepad switches the prompts to gamepad by itself.

Mockup only: the turf map, objectives, standings, chat and Backlot listings are sample data, and nothing is for sale
or signed. The fork is staged on the slice's single road until the road graph exists.

## Run it locally

It needs the world-slice assets (not in git). Build them once as `mockups/world-slice/README.md` describes, then:

```bash
ASSETS=/path/to/scratch PORT=5174 node mockups/hud/tools/serve.mjs
```

Open <http://localhost:5174/>. The bar at the top picks the direction, screen, district, device and input; **Hide**
(or `H`) hides the bar and the about panel.

The URL holds the whole state: `#<direction>-<screen>-<district>-<device>-<input>`, for example
`#ab-ride-harbor-desktop-kb`, `#b-turf-mill-phone-touch` or `#c-map-harbor-desktop-pad`. Add `-clean` to hide the bar.

In game: `M` map, `P` Burner, `C` crew, `O` objectives, `G` garage, `Esc` pause or back. At the fork, `A` `W` `D`
(or the arrows, or a click) choose a road. The slice's own controls still drive the fox: WASD or arrows, Space to
swing, E to hop on or off.

## How it is put together

- `src/js/game.js` is the world-slice `app.js` with small patches: it renders into the stage, exposes the game state,
  and calls the HUD every frame. The other world-slice modules load unchanged from `/ws/`.
- `src/js/core.js` turns game state into one model per frame (speed, health, weapon, turf control, crew, standings)
  and holds the shared helpers: input glyphs, fox portraits rendered from the trait parts, the minimap and the county
  map.
- `src/js/dir-a.js`, `dir-b.js`, `dir-c.js` are the three directions; `src/css/a.css`, `b.css`, `c.css` style them,
  each scoped under its own `.dir-*` root.
- `src/js/dir-ab.js` builds A+B from A's and B's own pieces (A's road screens and Burner apps, B's patches, minimap,
  rocker and pause). `a.css` and `b.css` are scoped to `.dir-ab` too, and `src/css/ab.css` settles the overlap and
  re-skins A's pieces in B's colours.
- `src/js/data.js` is the sample county, objectives, standings, chat and listings.
