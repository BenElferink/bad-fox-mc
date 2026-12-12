// GET /api/holdings?stake=stake1… : the Bad Foxes and ADA Handle held by a stake key, read from Demeter's UTxO RPC
// port. Read-only. The Demeter key stays on the server: it is sent only as the `dmtr-api-key` header to the configured
// port, and never appears in a response or a log line.
import { FOX_POLICY, HANDLE_POLICY, foxesOfUnits, handleOfUnits } from '../../src/chain/assets.js';
import { bech32Decode } from '../../src/chain/bech32.js';
import type { Holdings, HoldingsError } from '../../src/chain/holdings.js';
import { parseStakeKey } from '../../src/chain/stake.js';
import { ChainError, RATE_LIMITED, type ChainReader } from './utxorpc.js';

const RETRIES = [500, 1_500];

export interface HoldingsDeps {
  /** null when the deployment has no Demeter key or port URL */
  reader: ChainReader | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** how long one stake key's answer is reused by this instance */
  ttlMs?: number;
  /** how long a failed read is remembered, so a hammered stake key doesn't hammer the port */
  failTtlMs?: number;
  log?: (msg: string) => void;
}

const json = (body: Holdings | HoldingsError, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });

type Entry = { at: number; body: Holdings } | { at: number; error: ChainError };

export function createHoldingsHandler(deps: HoldingsDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const ttl = deps.ttlMs ?? 60_000;
  const failTtl = deps.failTtlMs ?? 10_000;
  const log = deps.log ?? ((m: string) => console.warn(m));
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Holdings>>();

  async function withRetry<T>(read: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (e) {
        const err = e instanceof ChainError ? e : new ChainError(2);
        if (!err.retryable || attempt >= RETRIES.length) throw err;
        await sleep(RETRIES[attempt]);
      }
    }
  }

  async function read(reader: ChainReader, stake: string): Promise<Holdings> {
    const stakeAddress = bech32Decode(stake)!.bytes;
    const [foxUnits, handleUnits] = await Promise.all([
      withRetry(() => reader.units(stakeAddress, FOX_POLICY)),
      withRetry(() => reader.units(stakeAddress, HANDLE_POLICY)),
    ]);
    return { stake, handle: handleOfUnits(handleUnits), foxes: foxesOfUnits(foxUnits), readAt: new Date(now()).toISOString() };
  }

  function remember(stake: string, entry: Entry) {
    cache.delete(stake);
    cache.set(stake, entry);
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
  }

  function holdings(reader: ChainReader, stake: string): Promise<Holdings> {
    const hit = cache.get(stake);
    if (hit && 'body' in hit && now() - hit.at < ttl) return Promise.resolve(hit.body);
    if (hit && 'error' in hit && now() - hit.at < failTtl) return Promise.reject(hit.error);
    let p = inflight.get(stake);
    if (!p) {
      p = read(reader, stake)
        .then(
          (body) => {
            remember(stake, { at: now(), body });
            return body;
          },
          (e) => {
            const error = e instanceof ChainError ? e : new ChainError(2);
            remember(stake, { at: now(), error });
            throw error;
          },
        )
        .finally(() => inflight.delete(stake));
      inflight.set(stake, p);
    }
    return p;
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405, { Allow: 'GET' });
    const stake = parseStakeKey(new URL(req.url).searchParams.get('stake'));
    if (!stake) return json({ error: 'Pass a mainnet stake key: ?stake=stake1…' }, 400);
    if (!deps.reader) {
      log('holdings: DEMETER_API_KEY or DEMETER_UTXORPC_URL is not set');
      return json({ error: 'Chain reads are not configured on this deployment.' }, 503);
    }
    try {
      const body = await holdings(deps.reader, stake);
      // one minute on Vercel's CDN (keyed by the URL), then served stale for up to five while it refreshes
      return json(body, 200, { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' });
    } catch (e) {
      const code = e instanceof ChainError ? e.code : -1;
      log(`holdings: chain read failed (grpc status ${code})`);
      if (code === RATE_LIMITED) return json({ error: 'The chain provider is busy. Try again in a minute.' }, 503, { 'Retry-After': '60' });
      return json({ error: 'Could not read the chain right now.' }, 502);
    }
  };
}
