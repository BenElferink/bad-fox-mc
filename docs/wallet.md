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

The function reads Demeter's **UTxO RPC** port (u5c, served by Dolos) over gRPC with `@utxorpc/sdk`. It makes one
`SearchUtxos` call per stake key, matching every unspent output whose address delegates to it, and picks the Bad Fox and
ADA Handle units out of those outputs itself. Asking the port for "delegates here **and** holds this policy" would make
Dolos build that policy's whole UTxO set first, and the ADA Handle policy alone has a very large one. Dolos indexes the
delegation part as the full reward-address bytes (header + credential hash), so that is what we send. Each output's raw
CBOR is decoded with `src/chain/` and kept only if its address really carries the stake key. The request asks only for each output's raw CBOR (`field_mask: native_bytes`) and follows `next_token` if a port ever pages (up to 10 pages, all within one 10 s deadline; past that the read fails rather than shows a partial list).

Why UTxO RPC: it is Demeter's native, typed interface; Dolos answers "everything delegating to this stake key" as one indexed query,
with no paging; and the SDK's gRPC client (HTTP/2) runs in a Vercel function (on Bun). Kupo
would also work (`/matches/*/<stake key hash>?unspent&policy_id=…`) and is the fallback if the UTxO RPC port ever can't
serve us. The Blockfrost-compatible port is only a migration path and pages through every asset an account holds.

| Env (Vercel project `bad-fox-mc`, Preview) | |
|---|---|
| `DEMETER_API_KEY` | the UTxO RPC port's key, sent only as the `dmtr-api-key` gRPC header to the port. Never logged, never in a response, never in the browser bundle (only `VITE_*` variables reach the bundle). |
| `DEMETER_UTXORPC_URL` | the port's endpoint as Demeter's console shows it: `https://host[:port]`, or a bare `host[:port]`, which means https. Any other scheme is refused, so the key is never sent without TLS. |

- Either missing or unusable: `503` "Chain reads are not configured", and the log names which variable (never its value). The lab then shows the foxes in the connected wallet's own
  balance.
- A stake key that holds nothing: `200` with no foxes.
- gRPC `RESOURCE_EXHAUSTED` (rate limit), `UNAVAILABLE` and `DEADLINE_EXCEEDED` are retried after 0.5 and 1.5 s (each
  read has a 10 s deadline, so even three timeouts end well inside the function's 60 s limit); still rate-limited: `503` with `Retry-After: 60`. Any other failure: `502`.
- Caching: each instance reuses an answer for 60 s, a failure for 10 s, and shares one read between concurrent requests;
  answers carry `Cache-Control: s-maxage=60, stale-while-revalidate=300` so Vercel's CDN serves repeats. Errors are
  `no-store`.
- Demeter's free UTxO RPC tier allows 5 requests a second and 430,000 a day, and a wallet read is one request.
- Each client IP (an IPv6 client by its /64) may start 20 fresh reads (cache misses) a minute on an instance; past that it gets `429` with
  `Retry-After: 60`, so a flood of made-up stake keys can't drain the daily quota. Cached answers are always served. A
  Vercel WAF rate-limit rule on `/api/holdings` would add a limit across instances.

## The lab is preview-only

`vite.config.ts` adds the `lab` entry only for Vercel preview builds (`VERCEL_ENV=preview`) and local builds (no
`VERCEL`, `VERCEL_ENV` or `CI`), and logs which it did. Any other Vercel build, production (the `release` branch, badfoxmc.com)
included, has no `/lab`. `/api/holdings` is deployed wherever the code is.

## Local development

On Vercel the function runs on Bun (`bunVersion` in `vercel.json`). The Bun runtime does not trace its npm dependencies into the function on its own, so `functions."api/holdings.ts".includeFiles` lists the closure of `@utxorpc/sdk`; add a package there when that closure changes.

`bun run dev` serves `/lab` and `/api/holdings` (the same function). Without the Demeter env in your shell the
function answers `503` and the lab falls back to the wallet's balance; the demo wallet needs no extension and no key.
`bun test` runs the CBOR, stake key and holdings tests against a mocked port, plus one over a local gRPC server.
