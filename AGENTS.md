# AGENTS.md

Rules for any agent (or person) working in this repo.

## What this is

badfoxmc.com: the website and, later, the 3D browser game for the 6,000 Bad Fox NFTs on Cardano.
Today it serves a coming-soon page built around the animated 3D Chrome badge.

## Stack

- Vite + React + TypeScript, three.js through React Three Fiber.
- Hosting: Vercel project `bad-fox-mc` (team YuleGent), production on `badfoxmc.com`; `www` redirects to the apex.
  **Production deploys from the `release` branch only.** Merges to `main` and every PR get preview deployments,
  so badfoxmc.com stays on the coming-soon page while the game is built on `main`.

## Commands

```bash
npm ci            # install
npm run dev       # local dev server
npm run lint      # oxlint
npm run build     # typecheck (tsc -b) + production build into dist/
npm test          # vitest: chain parsing and /api/holdings (mocked provider)
npm run preview   # serve dist/ locally
```

Before opening or updating a PR: `npm run lint`, `npm run build` and `npm test` must pass.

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
  art manifest. `tools/play/`: headless proof screenshots of `/play`.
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
- **`release` is production.** Never push to, reset or fast-forward `release`, and never promote a preview
  deployment to production, without Ben's explicit yes for that release. Don't turn off Git deployments for
  `main` either: its previews are how changes get reviewed.
