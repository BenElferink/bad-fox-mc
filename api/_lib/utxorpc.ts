// Reads a stake key's assets from Demeter's UTxO RPC port (u5c, served by Dolos), over gRPC.
// One SearchUtxos call per policy: unspent outputs whose address delegates to the stake key AND hold that policy.
// Dolos indexes the delegation part as the full reward-address bytes (header + 28-byte credential hash).
import { CardanoQueryClient } from '@utxorpc/sdk';
import { readTxOut, type Unit } from '../../src/chain/assets.js';
import { hexToBytes } from '../../src/chain/cbor.js';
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

/** The minimal slice of the u5c query API we use (the SDK's `inner` client), so tests can mock it. */
export interface SearchUtxos {
  (request: { address: Uint8Array; policy: Uint8Array }, timeoutMs: number): Promise<{ nativeBytes?: Uint8Array }[]>;
}

export interface ChainReader {
  /** Units of the given policy held by any address that delegates to the stake address (29 bytes). */
  units(stakeAddress: Uint8Array, policyHex: string): Promise<Unit[]>;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export function createChainReader(search: SearchUtxos, timeoutMs = 20_000): ChainReader {
  return {
    async units(stakeAddress, policyHex) {
      let items: { nativeBytes?: Uint8Array }[];
      try {
        items = await search({ address: stakeAddress, policy: hexToBytes(policyHex) }, timeoutMs);
      } catch (e) {
        const code = typeof (e as { code?: unknown })?.code === 'number' ? (e as { code: number }).code : 2;
        throw new ChainError(code);
      }
      const units: Unit[] = [];
      for (const item of items) {
        const out = item.nativeBytes?.length ? readTxOut(item.nativeBytes) : null;
        if (!out) throw new ChainError(13); // an output we can't read: fail rather than show a partial list
        // keep only outputs that really delegate to this stake key
        const stake = stakeAddressBytes(out.address);
        if (!stake || !sameBytes(stake, stakeAddress)) continue;
        units.push(...out.units.filter((u) => u.unit.startsWith(policyHex)));
      }
      return units;
    },
  };
}

/** The real thing: Demeter's UTxO RPC port, authenticated with the `dmtr-api-key` header. */
export function demeterSearch(url: string, apiKey: string): SearchUtxos {
  const client = new CardanoQueryClient({ uri: url, headers: { 'dmtr-api-key': apiKey } });
  return async ({ address, policy }, timeoutMs) => {
    const res = await client.inner.searchUtxos(
      {
        predicate: {
          match: {
            utxoPattern: {
              case: 'cardano',
              value: { address: { delegationPart: address as Uint8Array<ArrayBuffer> }, asset: { policyId: policy as Uint8Array<ArrayBuffer> } },
            },
          },
        },
      },
      { timeoutMs },
    );
    return res.items.map((i) => ({ nativeBytes: i.nativeBytes }));
  };
}
