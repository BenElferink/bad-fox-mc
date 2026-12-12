import { describe, expect, it, vi } from 'vitest';
import { FOX_POLICY, HANDLE_POLICY } from '../../src/chain/assets.js';
import { createHoldingsHandler } from './holdings.js';

const STAKE = 'stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw'; // CIP-19 test vector
const KEY = 'test-key-not-a-secret-0123456789';
const URL_BASE = 'https://provider.test/api/v0';
const hexAscii = (s: string) => Buffer.from(s).toString('hex');
const foxUnit = (n: number) => FOX_POLICY + hexAscii(`BadFox${String(n).padStart(4, '0')}`);
const req = (q: string, method = 'GET') => new Request(`https://lab.test/api/holdings${q}`, { method });

type Page = { status: number; body?: unknown };
/** A mocked Blockfrost-compatible provider: answers pages in order and records every call. */
function provider(pages: Page[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
    const p = pages.shift() ?? { status: 200, body: [] };
    return new Response(p.body === undefined ? '' : JSON.stringify(p.body), { status: p.status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const make = (pages: Page[], extra: Partial<Parameters<typeof createHoldingsHandler>[0]> = {}) => {
  const p = provider(pages);
  const logs: string[] = [];
  const sleep = vi.fn(async () => {});
  const handler = createHoldingsHandler({ apiKey: KEY, apiUrl: URL_BASE + '/', fetch: p.fetch, sleep, log: (m) => logs.push(m), now: () => 1_700_000_000_000, ...extra });
  return { handler, calls: p.calls, logs, sleep };
};

describe('/api/holdings', () => {
  it('returns the foxes and ADA Handle of a stake key, paging through its assets', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ unit: 'cd'.repeat(28) + hexAscii(`T${i}`), quantity: '1' }));
    page1[10] = { unit: foxUnit(4804), quantity: '1' };
    page1[20] = { unit: HANDLE_POLICY + '000de140' + hexAscii('foxrider'), quantity: '1' };
    const page2 = [{ unit: foxUnit(77), quantity: '1' }, { unit: HANDLE_POLICY + hexAscii('fox'), quantity: '1' }];
    const { handler, calls } = make([{ status: 200, body: page1 }, { status: 200, body: page2 }]);

    const res = await handler(req(`?stake=${STAKE}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stake: STAKE, handle: '$fox', foxes: [77, 4804], readAt: '2023-11-14T22:13:20.000Z' });
    expect(res.headers.get('cache-control')).toContain('s-maxage=60');
    expect(calls.map((c) => c.url)).toEqual([
      `${URL_BASE}/accounts/${STAKE}/addresses/assets?count=100&page=1`,
      `${URL_BASE}/accounts/${STAKE}/addresses/assets?count=100&page=2`,
    ]);
    expect(calls[0].headers.project_id).toBe(KEY);
  });

  it('treats a stake key the chain has never seen as holding nothing', async () => {
    const { handler } = make([{ status: 404, body: { status_code: 404 } }]);
    const res = await handler(req(`?stake=${STAKE}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ handle: null, foxes: [] });
  });

  it('rejects anything but a mainnet stake key, without calling the provider', async () => {
    const { handler, calls } = make([]);
    for (const q of ['', '?stake=', '?stake=addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x', `?stake=${STAKE.slice(0, -1)}x`, '?stake=../../epochs/latest']) {
      expect((await handler(req(q))).status, q).toBe(400);
    }
    expect((await handler(req(`?stake=${STAKE}`, 'POST'))).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it('answers 503 when the key is not configured, and never calls the provider', async () => {
    const { handler, calls } = make([], { apiKey: undefined });
    const res = await handler(req(`?stake=${STAKE}`));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls).toHaveLength(0);
  });

  it('serves a repeat request from its cache, and shares one read between concurrent requests', async () => {
    const { handler, calls } = make([{ status: 200, body: [{ unit: foxUnit(1), quantity: '1' }] }]);
    const [a, b] = await Promise.all([handler(req(`?stake=${STAKE}`)), handler(req(`?stake=${STAKE}`))]);
    const c = await handler(req(`?stake=${STAKE.toUpperCase()}`));
    for (const r of [a, b, c]) expect((await r.json()).foxes).toEqual([1]);
    expect(calls).toHaveLength(1);
  });

  it('reads again once the cached answer is older than its TTL', async () => {
    let t = 0;
    const { handler, calls } = make([{ status: 200, body: [] }, { status: 200, body: [{ unit: foxUnit(2), quantity: '1' }] }], { now: () => t, ttlMs: 1000 });
    expect((await (await handler(req(`?stake=${STAKE}`))).json()).foxes).toEqual([]);
    t = 1500;
    expect((await (await handler(req(`?stake=${STAKE}`))).json()).foxes).toEqual([2]);
    expect(calls).toHaveLength(2);
  });

  it('retries rate limits and server errors, then succeeds', async () => {
    const { handler, sleep } = make([{ status: 429 }, { status: 503 }, { status: 200, body: [{ unit: foxUnit(5), quantity: '1' }] }]);
    const res = await handler(req(`?stake=${STAKE}`));
    expect((await res.json()).foxes).toEqual([5]);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('gives up after its retries with a generic error that leaks neither the key nor the provider', async () => {
    const { handler, logs } = make([{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }]);
    const res = await handler(req(`?stake=${STAKE}`));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    const text = await res.text();
    for (const secret of [KEY, 'provider.test']) {
      expect(text).not.toContain(secret);
      expect(logs.join('\n')).not.toContain(secret);
    }
  });

  it('does not retry a 403 (bad key) and does not cache failures', async () => {
    const { handler, calls } = make([{ status: 403 }, { status: 200, body: [] }]);
    expect((await handler(req(`?stake=${STAKE}`))).status).toBe(502);
    expect(calls).toHaveLength(1);
    expect((await handler(req(`?stake=${STAKE}`))).status).toBe(200);
  });

  it('survives network errors and a malformed provider answer', async () => {
    const p = provider([{ status: 200, body: { not: 'a list' } }]);
    let first = true;
    const fetch = (async (u: string, i?: RequestInit) => {
      if (first) { first = false; throw new TypeError('fetch failed'); }
      return p.fetch(u, i);
    }) as unknown as typeof globalThis.fetch;
    const handler = createHoldingsHandler({ apiKey: KEY, fetch, sleep: async () => {}, log: () => {} });
    expect((await handler(req(`?stake=${STAKE}`))).status).toBe(502);
  });
});
