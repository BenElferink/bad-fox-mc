// Reads a stake key's assets from Demeter's UTxO RPC port (u5c, served by Dolos), over gRPC.
// One SearchUtxos call per stake key: every unspent output whose address delegates to it. The policies we want are
// filtered here, not on the port: an asset-policy match makes Dolos build that policy's whole UTxO set first, and the
// ADA Handle policy alone has a very large one. Dolos indexes the delegation part as the full reward-address bytes
// (header + 28-byte credential hash).
import { CardanoQueryClient } from '@utxorpc/sdk';
import { readTxOut, type Unit } from '../../src/chain/assets.js';
import { stakeAddressBytes } from '../../src/chain/stake.js';

/** gRPC status codes worth another try: deadline exceeded, resource exhausted (rate limit), unavailable */
const RETRYABLE = new Set([4, 8, 14]);
export const RATE_LIMITED = 8;

export class ChainError extends Error {
  code: number;
  constructor(code: number) {
    super(`chain read failed (grpc ${code})`);
    this.code = code;
  }
  get retryable() {
    return RETRYABLE.has(this.code);
  }
}

/** One page of the u5c search (the SDK's `inner` client), so tests can mock it. */
export interface SearchUtxos {
  (
    request: { address: Uint8Array; startToken: string },
    timeoutMs: number,
  ): Promise<{ items: { nativeBytes?: Uint8Array }[]; nextToken: string }>;
}

export interface ChainReader {
  /** Units of the given policies held by any address that delegates to the stake address (29 bytes). */
  units(stakeAddress: Uint8Array, policiesHex: string[]): Promise<Unit[]>;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Per read, across all its pages. With the retries in holdings.ts the worst case stays well under the 60 s limit. */
export const CALL_TIMEOUT_MS = 10_000;
/** Dolos answers in one page today; if a port ever pages, a wallet past this many pages fails rather than shows a partial list. */
export const MAX_PAGES = 10;

const grpcCode = (e: unknown) => (typeof (e as { code?: unknown })?.code === 'number' ? (e as { code: number }).code : 2);

export function createChainReader(search: SearchUtxos, timeoutMs = CALL_TIMEOUT_MS, clock: () => number = Date.now): ChainReader {
  return {
    async units(stakeAddress, policiesHex) {
      const items: { nativeBytes?: Uint8Array }[] = [];
      const deadline = clock() + timeoutMs;
      let startToken = '';
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) throw new ChainError(13);
        const left = deadline - clock();
        if (left <= 0) throw new ChainError(4); // deadline exceeded
        let res: Awaited<ReturnType<SearchUtxos>>;
        try {
          res = await search({ address: stakeAddress, startToken }, left);
        } catch (e) {
          throw new ChainError(grpcCode(e));
        }
        items.push(...res.items);
        if (!res.nextToken || res.nextToken === startToken) break;
        startToken = res.nextToken;
      }
      const units: Unit[] = [];
      for (const item of items) {
        const out = item.nativeBytes?.length ? readTxOut(item.nativeBytes) : null;
        if (!out) throw new ChainError(13); // an output we can't read: fail rather than show a partial list
        // keep only outputs that really delegate to this stake key
        const stake = stakeAddressBytes(out.address);
        if (!stake || !sameBytes(stake, stakeAddress)) continue;
        units.push(...out.units.filter((u) => policiesHex.some((p) => u.unit.startsWith(p))));
      }
      return units;
    },
  };
}

/**
 * The port URL to send the key to, or null. Demeter's console may show the endpoint as a bare `host[:port]`; that
 * means https. Any other scheme, credentials in the URL, or anything unparsable is refused, so the key only ever
 * travels over TLS.
 */
export function portUrl(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) return null;
  return u.origin;
}

/** Why a deployment can't read the chain (names only, never values), or null when it can. */
export function configProblem(key: string | undefined, rawUrl: string | undefined): string | null {
  if (!key?.trim()) return 'DEMETER_API_KEY is not set';
  if (!rawUrl?.trim()) return 'DEMETER_UTXORPC_URL is not set';
  if (!portUrl(rawUrl)) return 'DEMETER_UTXORPC_URL is not an https URL or host';
  return null;
}

/** The real thing: Demeter's UTxO RPC port, authenticated with the `dmtr-api-key` header. */
export function demeterSearch(url: string, apiKey: string): SearchUtxos {
  const client = new CardanoQueryClient({ uri: url, headers: { 'dmtr-api-key': apiKey } });
  return async ({ address, startToken }, timeoutMs) => {
    const res = await client.inner.searchUtxos(
      {
        // only the raw output CBOR: we decode it ourselves, so the parsed copy would just be extra bytes
        fieldMask: { paths: ['native_bytes'] },
        startToken,
        predicate: {
          match: {
            utxoPattern: {
              case: 'cardano',
              value: { address: { delegationPart: address as Uint8Array<ArrayBuffer> } },
            },
          },
        },
      },
      { timeoutMs },
    );
    return { items: res.items.map((i) => ({ nativeBytes: i.nativeBytes })), nextToken: res.nextToken };
  };
}
