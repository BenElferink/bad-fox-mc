# Trait library

Every fox in the game is composed live from its on-chain traits with our own trait library. The library is built
from the raw trait files (never from IPFS, nftcdn or the minted GLBs at runtime) and served from Vercel Blob.

- `data/traits/traits.json`: the on-chain traits of all 6,000 foxes, compact. `foxes[n - 1]` is fox #n: one value
  index per category in `cats` (`-1` = none), values in `values[cat]`.
- `data/traits/manifest.json`: the library. `parts[slug]` gives the `full` and `lod` URLs and their sizes,
  `bikes[id]` the guest bikes (below), `skinColor[slug]` an average colour per skin (for crowds and placeholders),
  `notes` the known workarounds below.
- `tools/traits/`: the pipeline that builds the parts, uploads them and checks them (own `package.json`).
- `tools/traits/preview/compose.js`: a reference composer for three.js.

## Slugs and composing a fox

A part's slug is `<gender>_<category>_<value>`: gender `F` or `M` (from the Gender trait), category one of
`Skin, Clothes, Headwear, Eyewear, Ear, Back`, value the trait value without its `(F)`/`(M)`/`(U)` prefix, every run of
non-alphanumerics replaced by `_` (`(U) Hockey Stick` on a female fox is `F_Back_Hockey_Stick`).

Each part GLB holds the full raw rig of its gender plus that trait's skinned meshes, in the raw rest pose (an A-pose).
To compose a fox: clone the skin part's scene, then for every other part rebind each skinned mesh to the skin's bones
by bone name (strip the `Female Fox _` / `MaleFox` prefix; three.js turns spaces into `_`) with the part's own inverse
bind matrices. `compose.js` does this and normalises the fox to 1.75 m, feet on the ground.

`lod` files are for crowds of NPC foxes: about a quarter of the triangles and textures at a quarter size.

Materials are glTF PBR (base colour, packed metal/rough, normal, emissive; opacity in the base colour's alpha, as in the
raw files). Light them with an environment map (three.js: `scene.environment` from `RoomEnvironment` through
`PMREMGenerator`), not only lamps: lenses and other glossy metal surfaces show their colour only by reflection, and turn
black without one. Lenses are see-through where the raw opacity map says so; the minted GLBs dropped those maps (they
are opaque), but the minted images show the lenses see-through.

## Rebuilding

Needs Bun 1.4+, Python 3.12+ and Blender 5.3 (`BLENDER` overrides the default macOS path). The raw folder
(`Female.fbx`, `Male.fbx`, `Textures/`) is not in git; point `BFMC_TRAITS_DIR` at it.

```bash
cd tools/traits && bun install --frozen-lockfile
BFMC_TRAITS_DIR=/path/to/Traits bun run build    # ~30 min, Blender runs one gender at a time
vercel link --project bad-fox-mc                  # once; then, right before uploading:
vercel env pull .env.local --yes                  # OIDC token (about 12 h) + BLOB_STORE_ID, gitignored
bun run upload
bun run check                                     # every fox resolves and all 6,000 compose (full + lod), one at a time, from the Blob URLs
```

`bun run build --from <step>` resumes at a step. Steps, all writing to `tools/traits/build/` (gitignored):

1. `dump` (Blender): list the meshes and bones of each raw FBX.
2. `minted`: fetch from IPFS the few minted foxes listed in `src/minted.json` (build time only, cached in `.cache/`).
3. `spec`: map every trait value worn by the 6,000 foxes to raw meshes and raw texture maps; fails if any is missing.
4. `tex`: glTF-ready textures (base colour with opacity in alpha, packed metal/rough, normal, emissive; 1024 px, eyes 256). AO is left out, as on the minted foxes.
5. `parts` (Blender): one GLB per trait value, WebP textures.
6. `refit`: the female Iron Suit (below).
7. `squeeze`: `full` (pruned, deduplicated, quantized) and `lod` (welded, simplified, textures ÷ 4).

`upload` names each file by its content hash (`traits/<slug>.<hash>.glb`, `traits/lod/…`, `bikes/<id>.<hash>.glb`,
`bikes/lod/…`), uploads only what the store lacks (cached for a year, immutable) and rewrites the manifest. `bun run upload --dry`
writes the manifest without uploading. Parts come from `build/out` and bikes from `build/bikes`; whichever was not built
stays as in the current manifest, so the bikes can be rebuilt and published without the 30-minute fox build.
`traits.json` is regenerated from a snapshot of the on-chain metadata with `bun src/chain_traits.mjs <fox_meta.json>`.

`bun run preview` serves `preview/contact.html`: composed foxes next to their minted images
(`?src=local` uses `build/out`, `?lod=1` the lod files, `?ids=1,2,3` other foxes, `?sheet=eyewear` one fox per eyewear
value and gender, `?frame=bust` head and shoulders like the minted images, `?save=sheet.png` writes the sheet to `build/proof/`).

## Guest bikes

Until the bike collection mints, everyone rides guest bikes: every base bike model, with no traits, free and never for
sale (`guest: true`). `src/bikes.json` lists them: the source file, which mesh nodes are the wheels and the bars, the
rider's anchors and a ride profile. The 11 base models: Champ (a cruiser bicycle), Chopper, Dirt Bike, Hog, Hover Bike,
Lowrider, Ninja, Scrambler, Steampunk, Tron and Vespa.

```bash
BFMC_BIKES_DIR=/path/to/Base\ GLBs bun run bikes   # ~1 min, one bike at a time; `bun run bikes hog tron` rebuilds some
bun run upload
bun run check:bikes                                   # `--local` checks build/bikes before uploading
```

**Bike space**: metres, +Y up, the bike faces +Z (as the foxes do), the rider's left is +X, the ground at y = 0, the
origin between the wheels. Each bike is built at its real length times `scale` (0.72): the foxes are 1.75 m tall with a
big head and short legs (hips at 0.52 m, legs 41 cm), so real-size bikes would leave their feet dangling. The bikes keep
their real sizes relative to each other.

**Scene**: `bike` > `body` (static meshes), `steer` (pivot) > the bars, `wheel_front` and `wheel_rear` (pivot at the hub)
> the wheel. Spin a wheel about X or turn the bars by rotating its pivot node. Files are meshopt-compressed
(`EXT_meshopt_compression`): in three.js, `new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)`. `full` has WebP textures
at 1024 px and at most 80k triangles, `lod` a quarter of the triangles (Lowrider and Dirt Bike stop near half: many
small separate parts) and 256 px textures.

**Manifest** `bikes[id]`: `name`, `guest`, `full`, `lod`, `bytes`, `lodBytes`, and
- `rig`: `length`, `width`, `height`, `bounds`, `wheelbase`, `wheels.front/rear` (`node`, hub `center`, `radius`,
  `width`), `steer` (`node`, `pivot`), `groundOffset` (how high the bike's origin rides above the ground: 0 on wheels,
  the hover height for the Hover Bike), and `anchors`: `seat` (where the rider's pelvis sits, on the seat surface),
  `grip` and `peg` (the rider's left side; mirror x for the right). Footrests stand in for pegs on the Vespa, pedals on
  the Champ.
- `ride`, data only (the game tunes it): `class`, `topSpeedKmh`, `accel` (m/s²), `handling` (1–10), `weightKg`,
  `offroadGrip` (0–1) and `hover` (Hover Bike only: `height`, `bob`, `bobHz`, `maxRollDeg`, `maxPitchDeg`).
- `variants` (Champ only): `base` (the top level again) and `traited`, the same bike with every trait of a collection
  bike, so players can toggle and feel what a trait upgrade does. Each has `full`, `lod`, `bytes`, `lodBytes`, `traits`
  and `ride`. `traited.traitsFrom` names the collection bike; each trait gives its `category`, `value`, `node` in the
  file (`trait_<category>`, under `body`, or under `steer` when it turns with the bars) and the `ride` it adds;
  `traited.ride` is the base ride plus all of them. The traited file is built from its own source (`traited.src` in
  `src/bikes.json`, relative to `BFMC_BIKES_DIR`), sized and placed by its base parts only, so it lines up exactly with
  the base bike and shares its rig.

`preview/ride.js` mounts a fox: it seats the pelvis 10 cm above `seat`, leans the torso until the hands are at 85 % of the
arm's reach from the grips, then poses arms and legs with two-bone IK. `check:bikes` uses the same maths on the male and
female rest rigs: every bike must load (full and lod), keep its wheels on the ground at their radius, stay in size next
to a 1.75 m fox, and let both reach the grips and pegs.

`bun run preview` then `preview/bikes.html` is the contact sheet: a fox mounted on every bike with its ride profile
(`?src=local` uses `build/bikes`, `?fox=<n>` another rider, `?marks=1` shows the anchors, `?view=measure` draws side and
top views on a 10 cm grid for placing anchors, `?save=bikes.png` writes the sheet to `build/proof/`).

## Known gaps in the raw files and their workarounds

- **Female Iron Suit**: `Female.fbx` has no Iron Suit mesh (its textures exist). The build takes the mesh from minted
  fox #0189 and refits it to the raw rig: the minted export uses the same skeleton in another bind pose, with every bone
  frame turned 90° about the bone axis. `refit.mjs` poses the minted joints onto the raw rest pose, skins the vertices
  there and binds them to the raw rig with the raw textures. It picks the frame correction by measuring how closely the
  suit hugs the fox's raw body and fails the build above 3 cm.
- **Female hockey stick**: only `Male.fbx` has it. The build moves the male mesh onto the same bone of the female rig.
- **Camper (F) and Aqua Crown (F)**: the raw folder has no base colour map; the build takes it from minted foxes #0323 and #0811.
- **Gold Toga (F)**: the raw diffuse is a duller yellow than what was minted (a colour-graded copy not in the raw folder);
  the build takes the base colour from minted fox #0145. Every other part's base colour matches its minted texture.
- **Hotiego and Pink Visor (eyewear)**: the raw maps give a different finish than what was minted (Hotiego's raw lens is
  a pale, fully metallic red that reflects as white; Pink Visor lacks its purple glow). The build takes the minted
  material's colour, metal, roughness and glow (`"use": "material"` in `src/minted.json`) and keeps the raw opacity.
- **Lenses rendered as glass**: the minted images were rendered offline, and a few glossy lenses (Pink Luxury Shades,
  Pink Visor) read lighter and more see-through there than their minted GLB material does in a real-time renderer.
- **Cyborg skin (M)**: the raw skin has only a left eye; foxes show it as minted.
- **Tanned skin (F)**: its texture folder is spelled `F_Tanend`. Texture folders are matched to the raw mesh name
  first, and only among the fox's own gender and unisex folders, so it never picks up `M_Tanned`.
