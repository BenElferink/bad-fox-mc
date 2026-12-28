# AGENTS.md

Rules for any agent (or person) working in this repo.

## What this is

badfoxmc.com: the website and, later, the 3D browser game for the 6,000 Bad Fox NFTs on Cardano.
Today it serves a coming-soon page built around the animated 3D Chrome badge.

## Stack

- Vite + React + TypeScript, three.js through React Three Fiber.
- Hosting: Vercel project `bad-fox-mc` (team YuleGent), production on `badfoxmc.com`; `www` redirects to the apex.
  **Production deploys from the `release` branch only.** Merges to `main` and PRs do not deploy (`git.deploymentEnabled` in `vercel.json`),
  so badfoxmc.com stays on the coming-soon page while the game is built on `main`.

## Commands

```bash
bun install --frozen-lockfile  # install
bun run dev                    # local dev server
bun run lint                   # oxlint
bun run build                  # typecheck (tsc -b) + production build into dist/
bun test                       # chain parsing, audio, and /api/holdings (mocked provider)
bun run preview                # serve dist/ locally
```

Before opening or updating a PR: `bun run lint`, `bun run build` and `bun test` must pass.

## Layout

- `src/App.tsx`: the page shell (copy, links, fallbacks). Picks the live 3D badge or the static image.
- `src/badge/`: the 3D badge. `mark.ts` (fox head shapes), `badge.ts` (wings, ribbon, studio reflections),
  `show.ts` (intro timeline, sparks, idle motion, drag-to-turn), `BadgeCanvas.tsx` (the R3F canvas, lazy-loaded).
- `src/chain/`: CBOR, bech32, stake keys, fox and ADA Handle assets (shared by the browser and `api/`).
- `src/wallet/`: CIP-30 connect (read-only) and the `/api/holdings` client. `src/fox/`: the fox composer and poses.
- `api/holdings.ts`: Vercel function reading a stake key's foxes from Demeter's UTxO RPC port (`docs/wallet.md`).
- `lab/index.html`, `src/lab/`: the preview-only `/lab` (left out of production builds by `vite.config.ts`).
  `lab/art/index.html`, `src/lab/art/`: `/lab/art`, the #17 street corners and county tour in four art styles (`docs/art-direction.md`).
- `play/index.html`, `src/play/`: the preview-only `/play`, Redtail County in the game engine (left out of production builds
  like `/lab`; the gate is `vite.preview.ts`). `src/engine/`: the engine (`docs/game/engine.md`): `look/` is the Sunlit look
  shared with `/lab/art`, `county/` builds the county from `data/county/` and `data/surfaces.json`, `assets.json` is the Blob
  art manifest. `tools/play/`: headless proof screenshots of `/play`, its frame-rate budget check (`budget.json`)
  and where a desktop frame's time goes (`cost.mjs`). `ART=<dir>` shows models built here and not uploaded (`local.mjs`).
- `src/districts/`: what stands on the county (`docs/game/districts.md`). `kit/` is the models as code (and the list of those from files), `layout/` places, checks and
  streams them, `<id>/` is one district; its data is `data/county/<id>/layout.json`. `/play?district=saltmarsh` shows the first.
- `tools/art/`: fetches, compresses and uploads the CC0 art (Poly Haven) to Vercel Blob; takes the proof screenshots.
  `blender/`: our own models as scripts (the parked vehicles).
- `src/assets/fonts/`: the Anton subset (content-hashed by Vite, so it can be cached forever); its licence is
  `public/fonts/OFL.txt` (SIL OFL).
- `public/brand/`: the Chrome brand kit PNGs and the WebP fallback badge.
- `vercel.json`: only `/assets/*` (hashed file names) is cached as immutable. Anything in `public/` keeps its name,
  so it must not get a long cache.

## Rules

- **Public repo.** Nothing private in any commit, issue or PR: no keys, tokens, wallet seeds, `.env` files,
  personal data or links to private repos.
- The Demeter key (`DEMETER_API_KEY`) lives only in Vercel env and `api/`: never in `src/`, a `VITE_*` variable,
  a log line or a response.
- The 3D chunk loads lazily; keep the first page load under about 1.5 MB transferred.
- Reduced motion and no-WebGL show the static badge image; keep both paths working.
- Branches `<type>/<issue>-<slug>`, PR titles `<type>(#<issue>): <subject>`. Never push to `main` directly.
- **`release` is production.** Never push to, reset or fast-forward `release`, and never promote a deployment
  to production, without Ben's explicit yes for that release.
- **Nothing but `release` deploys to Vercel until the game is done** (the lab and play must not go live; badfoxmc.com
  stays coming-soon). Review changes from local screenshots, videos and test output. Don't make temporary branches to
  run checks on Vercel. The deploys go back on at the very end, with Ben's yes.
