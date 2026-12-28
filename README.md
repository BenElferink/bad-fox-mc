# bad-fox-mc

Bad Fox Motorcycle Club: website and browser game for the 6,000 3D Bad Fox NFTs on Cardano.

Live at [badfoxmc.com](https://badfoxmc.com): a coming-soon page with the animated 3D Chrome badge
(drag to turn it, tap to rev). Follow [@BadFoxMC](https://x.com/BadFoxMC) for news.

## Develop

```bash
bun install --frozen-lockfile
bun run dev
```

`bun run lint` and `bun run build` are the checks. Add `?static` to the URL to see the no-WebGL / reduced-motion fallback.
See [AGENTS.md](AGENTS.md) for the repo rules.

## Deploy

badfoxmc.com is deployed from the `release` branch on Vercel. Merges to `main` and pull requests do not deploy
(`git.deploymentEnabled` in `vercel.json`), so the live site stays on the coming-soon page until a release is approved.

## Credits

The ribbon and headline type is [Anton](https://github.com/googlefonts/AntonFont) by The Anton Project Authors,
used under the SIL Open Font License 1.1 (`public/fonts/OFL.txt`); the subset lives in `src/assets/fonts/`.
