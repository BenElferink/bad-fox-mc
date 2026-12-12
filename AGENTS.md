# AGENTS.md

Rules for any agent (or person) working in this repo.

## What this is

badfoxmc.com: the website and, later, the 3D browser game for the 6,000 Bad Fox NFTs on Cardano.
Today it serves a coming-soon page built around the animated 3D Chrome badge.

## Stack

- Vite + React + TypeScript, three.js through React Three Fiber.
- Hosting: Vercel project `bad-fox-mc` (team YuleGent), production on `badfoxmc.com`; `www` redirects to the apex.
  Every push to `main` deploys production; every PR gets a preview deployment.

## Commands

```bash
npm ci            # install
npm run dev       # local dev server
npm run lint      # oxlint
npm run build     # typecheck (tsc -b) + production build into dist/
npm run preview   # serve dist/ locally
```

Before opening or updating a PR: `npm run lint` and `npm run build` must pass.

## Layout

- `src/App.tsx`: the page shell (copy, links, fallbacks). Picks the live 3D badge or the static image.
- `src/badge/`: the 3D badge. `mark.ts` (fox head shapes), `badge.ts` (wings, ribbon, studio reflections),
  `show.ts` (intro timeline, sparks, idle motion, drag-to-turn), `BadgeCanvas.tsx` (the R3F canvas, lazy-loaded).
- `public/brand/`: the Chrome brand kit PNGs and the WebP fallback badge. `public/fonts/`: Anton (SIL OFL, see `OFL.txt`).

## Rules

- **Public repo.** Nothing private in any commit, issue or PR: no keys, tokens, wallet seeds, `.env` files,
  personal data or links to private repos.
- The 3D chunk loads lazily; keep the first page load under about 1.5 MB transferred.
- Reduced motion and no-WebGL show the static badge image; keep both paths working.
- Branches `<type>/<issue>-<slug>`, PR titles `<type>(#<issue>): <subject>`. Never push to `main` directly.
