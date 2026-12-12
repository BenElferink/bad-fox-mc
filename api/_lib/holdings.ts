// GET /api/holdings?stake=stake1… : the Bad Foxes and ADA Handle held by a stake key, read through a
// Blockfrost-compatible API (Demeter.run in production). Read-only. The API key stays on the server: it is sent only as
// the upstream `project_id` header and never appears in a response or a log line.
import { foxesOfUnits, handleOfUnits, type Unit } from '../../src/chain/assets.js';
import type { Holdings, HoldingsError } from '../../src/chain/holdings.js';
import { parseStakeKey } from '../../src/chain/stake.js';

export const DEMETER_MAINNET_URL = 'https://cardano-mainnet.blockfrost-m1.dmtr.host/api/v0';
const PAGE = 100;
/** 300 pages = 30,000 distinct assets; a stake key past that gets a 502 rather than a partial list */
const MAX_PAGES = 300;
const RETRIES = [1_000, 2_000, 4_000];

export interface HoldingsDeps {
  apiKey: string | undefined;
  apiUrl?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** how long one stake key's answer is reused by this instance */
  ttlMs?: number;
  log?: (msg: string) => void;
}

class Upstream extends Error {
  status: number;
  constructor(status: number) {
    super(`upstream ${status}`);
    this.status = status;
  }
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

export function createHoldingsHandler(deps: HoldingsDeps) {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const ttl = deps.ttlMs ?? 60_000;
  const log = deps.log ?? ((m: string) => console.warn(m));
  const base = (deps.apiUrl || DEMETER_MAINNET_URL).replace(/\/+$/, '');
  const cache = new Map<string, { at: number; body: Holdings }>();
  const inflight = new Map<string, Promise<Holdings>>();

  async function get(path: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      let res: Response | null = null;
      try {
        res = await doFetch(base + path, { headers: { project_id: deps.apiKey!, Accept: 'application/json' } });
      } catch {
        res = null; // network error: retried like a 5xx
      }
      if (res?.ok) return res.json();
      const status = res?.status ?? 0;
      if (status === 404) return null;
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt >= RETRIES.length) throw new Upstream(status);
      await sleep(RETRIES[attempt]);
    }
  }

  async function read(stake: string): Promise<Holdings> {
    const units: Unit[] = [];
    for (let page = 1; ; page++) {
      if (page > MAX_PAGES) throw new Upstream(413);
      const rows = await get(`/accounts/${stake}/addresses/assets?count=${PAGE}&page=${page}`);
      if (rows === null) break; // a stake key the chain has never seen holds nothing
      if (!Array.isArray(rows)) throw new Upstream(502);
      for (const r of rows) if (r && typeof r.unit === 'string' && r.quantity != null) units.push({ unit: r.unit, quantity: String(r.quantity) });
      if (rows.length < PAGE) break;
    }
    return { stake, handle: handleOfUnits(units), foxes: foxesOfUnits(units), readAt: new Date(now()).toISOString() };
  }

  function holdings(stake: string): Promise<Holdings> {
    const hit = cache.get(stake);
    if (hit && now() - hit.at < ttl) return Promise.resolve(hit.body);
    let p = inflight.get(stake);
    if (!p) {
      p = read(stake)
        .then((body) => {
          cache.delete(stake);
          cache.set(stake, { at: now(), body });
          if (cache.size > 1000) cache.delete(cache.keys().next().value!);
          return body;
        })
        .finally(() => inflight.delete(stake));
      inflight.set(stake, p);
    }
    return p;
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Use GET.' }, 405, { Allow: 'GET, HEAD' });
    const stake = parseStakeKey(new URL(req.url).searchParams.get('stake'));
    if (!stake) return json({ error: 'Pass a mainnet stake key: ?stake=stake1…' }, 400);
    if (!deps.apiKey) {
      log('holdings: BLOCKFROST_API_KEY is not set');
      return json({ error: 'Chain reads are not configured on this deployment.' }, 503);
    }
    try {
      const body = await holdings(stake);
      // one minute on Vercel's CDN (keyed by the URL), then served stale for up to five while it refreshes
      return json(body, 200, { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' });
    } catch (e) {
      const status = e instanceof Upstream ? e.status : -1;
      log(`holdings: chain read failed (upstream status ${status})`);
      if (status === 429) return json({ error: 'The chain provider is busy. Try again in a minute.' }, 503, { 'Retry-After': '60' });
      return json({ error: 'Could not read the chain right now.' }, 502);
    }
  };
}
