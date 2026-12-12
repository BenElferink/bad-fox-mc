# Wallets, holdings and the lab

A player is a **stake key**: every address of a wallet belongs to one player. Connecting is read-only (CIP-30): the
site asks the wallet for its stake key and balance, and never signs or submits anything. Proving that a player owns the
key (a signed message) is not built yet.

## Pieces

- `src/chain/` (no dependencies, used by the browser and the function):
  - `cbor.ts`: a small CBOR reader for what CIP-30 wallets return (indefinite lengths, 64-bit quantities as `bigint`).
  - `bech32.ts`, `stake.ts`: the stake key of a reward or base address (raw hex, CBOR-wrapped or bech32), validation of
    mainnet stake keys (`stake1…`), and the short display form (`stake1uye…ffgw`).
  - `assets.ts`: Bad Fox units (policy `8804474d…3164`, names `BadFox0001`…`BadFox6000`) and the ADA Handle (policy
    `f0ff48bb…fb9a`, CIP-25 or CIP-68 user tokens; the shortest name wins, ties alphabetical).
- `src/wallet/cip30.ts`: lists the injected wallets and connects to one (mainnet only). The stake key comes from
  `getRewardAddresses()`, else from the stake part of a used or change address.
- `api/holdings.ts`: `GET /api/holdings?stake=stake1…` returns
  `{ stake, handle, foxes, readAt }`: the foxes held by any address of the stake key and its ADA Handle (display only,
  `null` when it holds none). Logic and tests in `api/_lib/`.
- `src/fox/compose.ts`, `src/fox/pose.ts`: compose a fox from its traits with the trait library
  ([traits.md](traits.md)), `full` or `lod` parts, only from the library's Blob origin; a standing pose.
- `/lab` (`lab/index.html`, `src/lab/`): connect a wallet or use the demo wallet and see your foxes in 3D.

## The chain read

The function calls a Blockfrost-compatible API (Demeter.run) at `GET /accounts/{stake}/addresses/assets`, 100 per page.

| Env (Vercel project `bad-fox-mc`) | |
|---|---|
| `BLOCKFROST_API_KEY` | the Demeter project key, sent only as the upstream `project_id` header. Never logged, never in a response, never in the browser bundle (only `VITE_*` variables reach the bundle). |
| `BLOCKFROST_API_URL` | optional; defaults to Demeter's mainnet Blockfrost endpoint. |

- No key: `503` "Chain reads are not configured". The lab then shows the foxes in the connected wallet's own balance.
- A stake key the chain has never seen: `200` with no foxes.
- `429` and `5xx` are retried after 1, 2 and 4 s; still busy: `503` with `Retry-After: 60`. Any other failure: `502`.
- Caching: each instance reuses an answer for 60 s (and shares one read between concurrent requests); responses carry
  `Cache-Control: s-maxage=60, stale-while-revalidate=300` so Vercel's CDN serves repeats. Errors are `no-store`.

## The lab is preview-only

`vite.config.ts` adds the `lab` entry only when `VERCEL_ENV` is not `production`, so a production build (the
`release` branch, badfoxmc.com) has no `/lab` at all. Preview deployments, `npm run dev` and local builds include it.
`/api/holdings` is deployed wherever the code is.

## Local development

`npm run dev` serves `/lab` and `/api/holdings` (through the same handler). Without `BLOCKFROST_API_KEY` in your shell
the function answers `503`, and the lab falls back to the wallet's balance; the demo wallet needs no extension and no
key. `npm test` runs the CBOR, stake key and holdings tests against a mocked provider.
