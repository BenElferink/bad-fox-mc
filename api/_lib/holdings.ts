// GET /api/holdings?stake=stake1… : the Bad Foxes and ADA Handle held by a stake key, read from Demeter's UTxO RPC
// port. Read-only. The Demeter key stays on the server: it is sent only as the `dmtr-api-key` header to the configured
// port, and never appears in a response or a log line.
import { FOX_POLICY, HANDLE_POLICY, foxesOfUnits, handleOfUnits } from '../../src/chain/assets.js';
import { bech32Decode } from '../../src/chain/bech32.js';
import type { Holdings, HoldingsError } from '../../src/chain/holdings.js';
import { parseStakeKey } from '../../src/chain/stake.js';
import { ChainError, RATE_LIMITED, type ChainReader } from './utxorpc.js';

const RETRIES = [500, 1_500];
/** Fresh chain reads (cache misses) one client may start per minute on one instance. */
const READS_PER_MINUTE = 20;

export interface HoldingsDeps {
  /** null when the deployment has no usable Demeter key or port URL */
  reader: ChainReader | null;
  /** why `reader` is null, for the log (env names only, never values) */
  problem?: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** how long one stake key's answer is reused by this instance */
  ttlMs?: number;
  /** how long a failed read is remembered, so a hammered stake key doesn't hammer the port */
  failTtlMs?: number;
  log?: (msg: string) => void;
  /** fresh chain reads one client IP may start per minute (default 20) */
  readsPerMinute?: number;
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

/**
 * The rate-limit key for a client IP (Vercel sets `x-real-ip`). IPv6 clients usually hold a whole /64, so they are
 * keyed by it; otherwise one client could rotate addresses past the limit.
 */
export function clientKey(ip: string): string {
  const v = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!v.includes(':') || v.includes('.')) return v; // IPv4, or IPv4-mapped/embedded IPv6
  const [head, tail = ''] = v.split('::');
  const h = head ? head.split(':') : [];
  const t = v.includes('::') && tail ? tail.split(':') : [];
  const groups = v.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return v;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export function createHoldingsHandler(deps: HoldingsDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const ttl = deps.ttlMs ?? 60_000;
  const failTtl = deps.failTtlMs ?? 10_000;
  const log = deps.log ?? ((m: string) => console.warn(m));
  const perMinute = deps.readsPerMinute ?? READS_PER_MINUTE;
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Holdings>>();
  const clients = new Map<string, { start: number; reads: number }>();

  /** Fixed one-minute window per client IP, so random stake keys can't drain the port's daily quota. */
  function allowRead(ip: string): boolean {
    const t = now();
    let c = clients.get(ip);
    if (!c || t - c.start >= 60_000) {
      clients.delete(ip); // a renewed window moves to the back, so eviction takes the oldest window first
      if (clients.size >= 5000) {
        for (const [k, v] of clients) if (t - v.start >= 60_000) clients.delete(k);
        if (clients.size >= 5000) clients.delete(clients.keys().next().value!);
      }
      c = { start: t, reads: 0 };
      clients.set(ip, c);
    }
    if (c.reads >= perMinute) return false;
    c.reads++;
    return true;
  }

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
    const units = await withRetry(() => reader.units(stakeAddress, [FOX_POLICY, HANDLE_POLICY]));
    return { stake, handle: handleOfUnits(units), foxes: foxesOfUnits(units), readAt: new Date(now()).toISOString() };
  }

  function remember(stake: string, entry: Entry) {
    cache.delete(stake);
    cache.set(stake, entry);
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
  }

  function holdings(reader: ChainReader, stake: string, ip: string): Promise<Holdings> | null {
    const hit = cache.get(stake);
    if (hit && 'body' in hit && now() - hit.at < ttl) return Promise.resolve(hit.body);
    if (hit && 'error' in hit && now() - hit.at < failTtl) return Promise.reject(hit.error);
    let p = inflight.get(stake);
    if (!p) {
      if (!allowRead(ip)) return null;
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
      log(`holdings: chain reads are off (${deps.problem ?? 'DEMETER_API_KEY or DEMETER_UTXORPC_URL is not set'})`);
      return json({ error: 'Chain reads are not configured on this deployment.' }, 503);
    }
    const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
    const pending = holdings(deps.reader, stake, clientKey(ip));
    if (!pending) return json({ error: 'Too many lookups. Try again in a minute.' }, 429, { 'Retry-After': '60' });
    try {
      const body = await pending;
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
