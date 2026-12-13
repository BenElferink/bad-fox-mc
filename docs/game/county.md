# Redtail County: the Turf Wars map and its rules

Design for [#20](https://github.com/BenElferink/bad-fox-mc/issues/20), part of the Turf Wars design in [#6](https://github.com/BenElferink/bad-fox-mc/issues/6).
It sets the layout and the rules the engine (#21), the districts (#23–#25), holding turf (#28) and the road objectives (#31) build on.
Final art, the HUD design (#18) and multiplayer are out of scope here.

**In one breath:** one county of 5.2 × 3.6 km. The coast (Saltmarsh Point), the river mill town (Millrace) and the desert (Dry Wash)
meet at Three Forks, where the Bad Fox MC clubhouse stands. 42 km of road join them through 34 junctions, each with three or more ways
to go. Three computer clubs hold 18 turfs between them, and a fourth rides in from the county's edges. You take turf by riding in and
fighting for it. You keep it only while it's fortified, supplied and defended, because every club saves up a war chest and rides back
on what you took, often while you're two turfs further down the road.

![Redtail County design map: three districts, roads by class, junctions, turfs coloured by the club that starts with them, strongholds, objectives and supply links](county-map.svg)

The map is drawn from the data (`data/county/county.json`) by `mockups/county-greybox/tools/map-svg.mjs`. The greybox lets you ride it:
`mockups/county-greybox/` (see [Greybox](#greybox-and-tools)).

## The county

The land tells one story, so riders always know roughly where they are. The **Tallow River** comes down out of the pine hills in the
north-east, runs through **Millrace** and reaches the sea at the **salt marsh** north of the harbour, in **Saltmarsh Point**. The
desert in the south-east, **Dry Wash**, is named for the dry riverbed that runs out from under the **Redtail Dam** past the motel strip
and down to the canyon. **Route 9**, the only highway, runs east to west from the state line to the harbour, and **Three Forks** sits
on it where the three districts meet.

| | Saltmarsh Point | Millrace | Dry Wash |
|---|---|---|---|
| Setting | Coast at golden hour: harbour, fish market, container docks, the salt marsh, the lighthouse on the point | Misty brick mill town on both banks of the river, pine ridges above, the freight line on the south bank | Desert at dusk: motel strip and truck stop on Route 9, the reservoir dam, the wash, mesas, a canyon, an old mine |
| Home club | Dockside Kings (blue), *raiders* | Ironworks Crows (green), *the wall* | Mesa Vultures (gold), *scavengers* |
| Stronghold | Kings' Boathouse, on the seawall | Crows' Foundry, on Kiln Street | Vultures' Hangar, at the airstrip |
| Turfs | 6, value 11 | 6, value 12 | 6, value 11 |
| Road | 13.5 km: town grid, the causeway, beach and dune tracks | 11.1 km: river roads, two bridges, a ridge loop, switchbacks | 17.7 km: highway, long straight back roads, dirt through the canyon |
| Landmarks | Saltmarsh Light, container cranes, the Old Fort, the marsh | The mill and its wheel, the Iron Bridge, the Weir, the water tower, the fire lookout | Redtail Dam and reservoir, the drive-in screen, the mine headframe, four mesas, the state line |

The **Gravel Saints** (violet) have no district. They ride in from the Old Fort, the state line and Red Canyon, take whatever is
weakest and let it rot to neutral: a wildcard that keeps the map moving when nobody else does.

## Roads and junctions

Every road is a polyline between two nodes, so the engine gets the network as a graph: 42 nodes and 65 roads.

| Class | Top speed | Width | Where, and what it's for | Length |
|---|---|---|---|---|
| Highway | 144 km/h | 14 m | Route 9 only. Fastest way across, wide open, ambushes wait on it | 4.4 km |
| Main road | 115 km/h | 11 m | River Road, Canal Road, Dam Road, Mesa Drive, Coast Road, Mill Hill Road, Arroyo Road, River Drive | 7.0 km |
| Town street | 86 km/h | 9 m | The harbour, Mill Square and Kiln Street, the bridges, the dam crest | 4.6 km |
| Back road | 101 km/h | 8 m | The loops between: Dune Road, Pine Ridge Road, Weir Road, Wash Road, Quarry Road and more | 14.3 km |
| Dirt track | 72 km/h | 6 m | Shortcuts and hideouts: Beach Run, Salt Flats Road, the Switchback, Logging Road, the canyon | 8.3 km |
| Freight line | 94 km/h | 5 m | The old rail line from the docks to the water tower, rideable: a hidden third route | 3.5 km |
| Off road | 47 km/h | | Anywhere else that isn't water or a wall | |

How the network gives real choices:

- **Every junction has three or more ways out** (22 three-way, 11 four-way, and the five-way Truck Stop), and turning back is always
  the fourth or fifth choice. The only nodes with two roads are turfs, strongholds and spawn points. The only dead end is Lighthouse
  Point, on purpose: one road in makes it easy to hold and a trap to be caught in.
- **Every pair of districts is joined by three or more routes, each with a different character.** Saltmarsh to Millrace: River Road
  (fast, open), the freight line (hidden), Marsh Causeway onto Pine Ridge Road (scenic, long), the Fort Trail (dirt). Millrace to Dry
  Wash: Canal Road, Dam Road, the freight line to the water tower, and the Logging Road round the reservoir. Saltmarsh to Dry Wash:
  Route 9 all the way, Route 9 to Three Forks then Quarry Road, or Dune Road onto the Salt Flats to the quarry.
- **Choke points** are where the fights are: the Iron Bridge (a turf), Marsh Causeway, the Dam Crest and the Weir are the only ways
  over water. Clubs put roadblocks on them, so the quickest route changes while you ride.
- **Every turf can be reached two ways or more**, except the Point, so a club can't wall you off with one squad.
- At each junction a signpost has one board per road, naming the road, where it goes and how far. The HUD shows the same choices as
  you come up to a junction (left, straight, right, back), with the turf at the far end and who holds it. With a route set, the
  board to take is marked.

The roads were checked by `tools/check.mjs`: every road connects, none runs through water without a bridge, and no two roads cross
without a junction. Rides at 80% of top speed: from the clubhouse to any turf takes 42 s (Gravel Quarry) to 2:17 (Lookout Tower);
across the county, Lighthouse Point to the Old Mine, 3:51.

## Turfs

18 turfs, six in each district. **Value** (1–3) is what a turf is worth per minute held and how much the clubs want it back.
**Defense** scales how long it takes to take it. **Links** are the turfs close enough by road to carry supply (1,450 m or less).

| District | Turf | Kind | Value | Defense | Roads in | Links to |
|---|---|---|---|---|---|---|
| Saltmarsh Point | Gull Street corner store | Corner store | 1 | 1.0 | 3 | Kings' Boathouse, Boatyard, Fish Market |
| | Fish Market | Market | 2 | 1.2 | 3 | Kings' Boathouse, Container Docks, Gull Street |
| | Container Docks | Docks | 3 | 1.4 | 3 | Fish Market, Marsh Bait & Fuel |
| | Marsh Bait & Fuel | Gas station | 2 | 1.1 | 4 | Container Docks, **Three Forks** |
| | Boatyard | Yard | 1 | 1.0 | 3 | Gull Street, Lighthouse Point |
| | Lighthouse Point | Landmark | 2 | 0.9 | 1 | Boatyard |
| Millrace | Kiln Street loading yard | Yard | 2 | 1.2 | 3 | Crows' Foundry, Sawmill |
| | The Millwheel, Mill Square | Bar | 2 | 1.1 | 3 | Crows' Foundry, Iron Bridge |
| | Station Yard | Rail yard | 3 | 1.4 | 4 | Iron Bridge, **Three Forks**, Route 9 motel lot |
| | Iron Bridge | Choke point | 2 | 1.3 | 2 | Mill Square, Station Yard, **Three Forks** |
| | Sawmill | Yard | 2 | 1.1 | 3 | Lookout Tower, Kiln Street |
| | Lookout Tower | Landmark | 1 | 0.9 | 2 | Sawmill |
| Dry Wash | Route 9 motel lot | Motel | 2 | 1.1 | 3 | Truck stop, Drive-in, **Three Forks**, Station Yard |
| | Truck stop | Gas station | 3 | 1.4 | 5 | Route 9 motel lot, Vultures' Hangar, Old Mine, Boat ramp |
| | Drive-in | Lot | 2 | 1.1 | 4 | Gravel Quarry, Route 9 motel lot |
| | Old Mine | Landmark | 2 | 1.2 | 3 | Vultures' Hangar, Truck stop |
| | Boat ramp | Marina | 1 | 1.0 | 3 | Truck stop |
| | Gravel Quarry | Quarry | 1 | 1.0 | 3 | **Three Forks**, Drive-in |

The links make each district a chain with a way in from the clubhouse: Marsh Bait & Fuel opens the coast, the Iron Bridge and Station
Yard open Millrace, the motel lot and the quarry open Dry Wash. Station Yard and the motel lot link Millrace and Dry Wash, which is
where the Crows and the Vultures fight each other.

## Holding turf

Every turf has a **hold** from 0 to 100 and an owner (or none: neutral). All numbers are in `data/county/rules.json`, and the greybox
runs these rules live.

**Taking it.** Ride into the turf and fight for it. In the greybox, stopping (under 36 km/h) inside the ring stands in for the brawl
(#29). The owner's hold drains at 3 per second × your crew's power ÷ the turf's defense; at 0 the turf is yours at hold 50. A solo
rider with three crew foxes takes the Gull Street corner store in about 13 s and full-strength Container Docks in about 23 s. A neutral turf
takes 8 s.

**Fortifying.** Staying in your own turf raises its hold by 2 per second, so 50 → 100 takes 25 s. That's the first choice after every
capture: dig in, or ride on at half strength.

**Grace.** A turf you just took can't be counter-attacked for 2 minutes.

**Supply and decay.** A turf is **linked** when a chain of your turfs, each a link from the next, reaches your clubhouse. Linked turf
decays 0.5 a minute and holds out longer under attack (the siege drains it at 70%). A turf that's **cut off** decays 3 a minute: a
fresh one goes neutral in about 17 minutes with nobody attacking it. Computer clubs work the same way from their strongholds: their
linked turf regains 1 a minute, cut-off turf decays. So taking the turf between a club's stronghold and its far turfs (the Iron
Bridge, the motel lot) starves the far ones.

**War chests.** Each club fills a war chest: 1 a second, plus 0.15 a second per point of turf value it holds, times its style (raiders
1.2, the wall 0.8, scavengers 1.0, wildcard 0.7), and 12% faster for every turf you hold (rubber band). At 600 it sends a squad. A club
holding its whole district rides out every 3 to 4½ minutes; once you hold three turfs, every 2½ to 3½.

**Counter-attacks.** The club picks a target it can reach by road: your turf (+25 priority), another club's, or a neutral one. It
scores open hold (100 − hold), value (×12), a grudge for turf taken from it in the last 10 minutes (+40) and distance (−10 per km).
Home clubs only reach outside their district for turf linked to their own; scavengers go twice as hard for weak turf; the Saints go
anywhere. Then:

1. **Warning.** "Ironworks Crows are riding on Station Yard". A squad of 3 to 6 bikes musters so you get at least 60 s of warning
   solo (40 s with a crew), then **rides the real roads** to the target at about 86 km/h. Its route is on the map.
2. **Cut them off.** Ride with the squad for 6 s within 25 m, anywhere on the road, and it scatters. The road network makes this a
   real choice: the junction where their route meets yours is the place to wait.
3. **Siege.** If it arrives, the hold drains at 3 per second per four bikes. Unlinked, a value-1 turf at hold 50 falls in 17 s; linked
   in 24 s; with a crew fox on guard in 60 s. At hold 100: 33 s, 48 s, 2 minutes.
4. **Repel.** Be inside the turf for 8 s while they're there and they're driven off.
   A squad that's cut off or driven off costs its club half its war chest, and that turf gets a minute's respite before anyone rides
   on it again, so a defence buys you time and not just a rematch.
5. **Lost.** At 0 the turf is theirs at hold 50, with its own 2-minute grace.

Solo, only one squad rides on you at a time; the next waits in the war chest. Clubs also hit each other (at 60% of the drain), so the
map changes while you're away.

**Guards.** Press C in your turf to leave one of your crew foxes there. A guarded turf regains 2 hold a minute and drains at 40% under
siege, but that fox no longer rides with you, so you take turf more slowly. Where to spend the crew is the main solo strategy.

**Strongholds.** Hold 4 of a district's 6 turfs and its club's stronghold can be raided: stop inside it for 45 s. The club is then
*shaken* for 10 minutes: its war chest stays empty and its squads ride home. Strongholds are never held, only raided.

**District control.** Hold all six turfs of a district and they score ×1.5, and the home club's war chest fills at half speed.

**While you're offline** (multiplayer and persistence, later): the county keeps running at a quarter speed, and you can lose at most a
third of your turf before you're back.

**What it feels like.** `tools/simulate.mjs` runs the rules with the autopilot bot riding, which takes the nearest linked turf,
defends when it can make it in time and leaves guards on turf worth 2 or more. In 30 minutes solo it took 10 turfs, lost 6, drove 4
attacks off, held at most 5 and ended with 4. The first squad rode out under 4 minutes after the first capture, when the bot was
already two turfs further on, and the turf it hit fell while the bot took the next one. That is the target from #6: turf you took can be lost by the time you've ridden on to the next few,
and holding a growing patch takes route choices, guards and riding back. A human who cuts squads off on the road should do better
than the bot, which never does.

## Objectives along the roads

Placed in `county.json`, typed in `rules.json`. Encounters sit on the roads between turfs, so the route you choose decides what you
meet: the highway is quick but has the ambushes; the dirt tracks hide the stashes and stranded foxes.

| Type | Where | How it plays | Reward, and how it feeds holding |
|---|---|---|---|
| Ambush (5) | On Route 9, Dam Road, River Road, Arroyo Road | Rivals wait at the roadside. Keep above 70% of the road's top speed for 250 m to break through, or stop and fight for 8 s | 30 points |
| Roadblock (3) | Iron Bridge, Marsh Causeway, Dam Crest | Closes the road. Route round it, or stop at it for 6 s to clear it. Routes, and the bot, treat a closed road as a long detour | 40 points; opens the choke point again for 5 minutes |
| Sprint (4) | Route 9 Run, Pine Ridge Run, Canyon Dash, Harbor Loop | Checkpoints at junctions in order, any roads between them, under par (125% of the quickest ride) | 60 points; +20 hold on the finish turf if it's yours |
| Run (4) | Job boards at the Fish Market, Station Yard, the truck stop and the clubhouse | Pick up, deliver to your nearest turf (or the clubhouse) within 140% of the quickest ride | 50 points; +30 hold on that turf. The way to top up turf without riding back to fight |
| Stranded fox (4) | Dune Road, Fort Trail, Logging Road, Desert Road | Stop beside them for 4 s | A prospect joins your crew while a seat is free: more crew power, or another guard |
| Stash (6) | Beach Run, Salt Flats, the Switchback, Canyon Trail, Coast Road, the freight line | Ride through it | 15 points (cosmetics later) |
| Bounty (3) | One lieutenant per home club, riding a patrol loop through its district | Catch them (get within 12 m) | Their club's war chest halves: the way to delay a counter-attack |
| Defend | Wherever a squad is riding on your turf | Cut them off on the road, or be there when they arrive | 40 points |

The jobs and races of #6's later milestones (crew jobs, races for turf) build on the same anchors.

## Solo and crew

- **Seats:** four per crew. Solo, you ride with three of your own foxes on their bikes; prospects fill seats you can't (#6). Friends
  take seats.
- **Crew power** (how fast you take turf): you 1.0, each crew fox 0.35, each friend 0.8. Solo with three foxes: 2.05.
- **The clubs answer a bigger crew:** war chests fill 30% faster for each friend beyond you; squads ride on you two at a time with 2–3
  players, three at a time with 4; warnings drop from 60 s to 40 s.
- **Why it balances:** a crew can split up (one guards, one cuts off the squad, two take the next turf), which a solo rider can't, so
  the counter-pressure rises with the number of people. Solo stays winnable because only one squad comes at a time, with a longer
  warning, and guards and runs give a solo rider other ways to hold.

## Greybox and tools

`mockups/county-greybox/` is a rideable greybox of all of this: blocks and flat colours, no art. Ride with WASD or arrows, or watch the
autopilot (P). M opens the county map, where clicking a turf or junction sets a route. T triples rival pressure to see counter-attacks
sooner. It's preview-only and not part of the site build.

| File | What |
|---|---|
| `data/county/county.json` | The map: districts, water, clubs, nodes, roads (polylines), turfs, landmarks, objective placements |
| `data/surfaces.json` | What the ground is made of (grip, rolling, bumps, look), shared by the engine ([engine.md](engine.md)) |
| `data/county/rules.json` | The numbers: road classes, hold, decay, crew, counter-attacks, club styles, strongholds, scoring, objective types |
| `js/graph.js` | The graph: smoothed roads, nearest-road lookup, routing, turf links. No DOM: the engine can take it as is |
| `js/sim.js` | The holding rules and objectives, running live |
| `js/ride.js` | Bike physics, where you are on the network, the autopilot bot |
| `js/world.js`, `js/hud.js`, `js/main.js` | The greybox scene, the placeholder HUD, the loop |
| `tools/check.mjs` | Validates the data and prints the numbers in this doc |
| `tools/simulate.mjs` | Plays the rules headless for N minutes |
| `tools/map-svg.mjs` | Draws `docs/game/county-map.svg` from the data |
| `tools/serve.mjs` | Serves the greybox locally with the data |

```bash
node mockups/county-greybox/tools/check.mjs
```

```bash
node mockups/county-greybox/tools/simulate.mjs 30
```

```bash
node mockups/county-greybox/tools/serve.mjs
```

Then open <http://localhost:5180/> (or `#demo` for the autopilot with pressure ×3, `#map` for the map).

## Decisions

Ben approved this layout and these rules on [#36](https://github.com/BenElferink/bad-fox-mc/pull/36), including the rule that
beating a squad costs its club half its war chest and gives that turf a minute's respite. He also settled the three questions the
first draft left open:

1. **One county per crew.** Each crew, solo or with friends, gets its own county: the clubs, counter-attacks and turf are theirs,
   saved for the week. Crews are ranked against each other on weekly leaderboards (#33). One county shared by every player comes
   later, as a season event, since it needs a server running the rules for everyone.
2. **The name stays "Redtail County".**
3. **The size stays 5.2 × 3.6 km:** 1–2 minute rides between neighbouring turfs and about 4 minutes corner to corner.
