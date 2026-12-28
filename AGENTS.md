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
- `src/anim/`: the fox animation runtime (`docs/animations.md`): `FoxAnimator` (clips, cross-fades, lean layers),
  `RideController` (hands and feet on a bike's grips and pegs), `WeaponRig` (back weapon to hand), and the
  hand-keyed clips in `clips/`.
- `tools/anim/`: fetches the CC0 source clips (Quaternius UAL), retargets and bakes every clip per gender, checks
  the ride contacts, uploads the sets to Vercel Blob (`data/anim/manifest.json`) and records the proof video.
- `mockups/anim/`: the preview-only animation viewer the clips are tuned in.
- `api/holdings.ts`: Vercel function reading a stake key's foxes from Demeter's UTxO RPC port (`docs/wallet.md`).
- `lab/index.html`, `src/lab/`: the preview-only `/lab` (left out of production builds by `vite.config.ts`).
  `lab/art/index.html`, `src/lab/art/`: `/lab/art`, the #17 street corners and county tour in four art styles (`docs/art-direction.md`).
- `tools/art/`: fetches, compresses and uploads the CC0 art (Poly Haven) to Vercel Blob; takes the proof screenshots.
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
