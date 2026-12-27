import { describe, expect, it, mock } from 'bun:test';
import { FOX_POLICY, HANDLE_POLICY } from '../../src/chain/assets.js';
import { bech32Encode } from '../../src/chain/bech32.js';
import { clientKey, createHoldingsHandler } from './holdings.js';
import { CALL_TIMEOUT_MS, MAX_PAGES, configProblem, createChainReader, demeterSearch, portUrl, type SearchUtxos } from './utxorpc.js';

// CIP-19 test vectors (public): a stake key and a payment key hash
const STAKE = 'stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw';
const STAKE_HASH = '337b62cfff6403a06a3acbc34f8c46003c69fe79a3628cefa9c47251';
const PAY_HASH = '9493315cd92eb5d8c4304e67b7e16ae36d61d34502694657811a2c8e';
const OTHER_STAKE_HASH = 'ab'.repeat(28);

const hex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const ascii = (s: string) => Buffer.from(s).toString('hex');
const foxName = (n: number) => ascii(`BadFox${String(n).padStart(4, '0')}`);

// --- a tiny CBOR writer for transaction outputs ---
const head = (mt: number, n: number) => (n < 24 ? [(mt << 5) | n] : n < 256 ? [(mt << 5) | 24, n] : [(mt << 5) | 25, n >> 8, n & 255]);
const bstr = (h: string) => [...head(2, h.length / 2), ...hex(h)];
/** a post-Alonzo output `{0: address, 1: [coin, {policy: {name: 1}}]}` (or the legacy array form) */
function txOut(addressHex: string, assets: Record<string, string[]>, legacy = false): Uint8Array {
  const pols = Object.entries(assets);
  const value = [0x82, 0x1a, 0, 0x1e, 0x84, 0x80, ...head(5, pols.length)];
  for (const [pol, names] of pols) {
    value.push(...bstr(pol), ...head(5, names.length));
    for (const n of names) value.push(...bstr(n), 0x01);
  }
  const addr = bstr(addressHex);
  return Uint8Array.from(legacy ? [0x82, ...addr, ...value] : [0xa2, 0x00, ...addr, 0x01, ...value]);
}
const baseAddr = (stakeHash = STAKE_HASH) => '01' + PAY_HASH + stakeHash;

type Items = { nativeBytes?: Uint8Array }[];
type Answer = Items | { code: number } | { items: Items; nextToken: string };
/** A mocked UTxO RPC search: answers in order (then empty), and records every call. */
function port(answers: Answer[]) {
  const calls: { address: string; startToken: string; timeoutMs: number }[] = [];
  const search: SearchUtxos = async ({ address, startToken }, timeoutMs) => {
    calls.push({ address: Buffer.from(address).toString('hex'), startToken, timeoutMs });
    const a = answers.shift() ?? [];
    if ('code' in a) throw Object.assign(new Error('grpc'), { code: a.code });
    return Array.isArray(a) ? { items: a, nextToken: '' } : a;
  };
  return { search, calls };
}

const make = (answers: Answer[], extra: Partial<Parameters<typeof createHoldingsHandler>[0]> = {}) => {
  const p = port(answers);
  const logs: string[] = [];
  const sleep = mock(async () => {});
  const handler = createHoldingsHandler({ reader: createChainReader(p.search, CALL_TIMEOUT_MS, () => 0), sleep, log: (m) => logs.push(m), now: () => 1_700_000_000_000, ...extra });
  return { handler, calls: p.calls, logs, sleep };
};
const req = (q: string, method = 'GET', ip = '203.0.113.7') => new Request(`https://lab.test/api/holdings${q}`, { method, headers: { 'x-real-ip': ip } });
const get = (h: (r: Request) => Promise<Response>, stake = STAKE, ip?: string) => h(req(`?stake=${stake}`, 'GET', ip));
const fox = (n: number) => [{ nativeBytes: txOut(baseAddr(), { [FOX_POLICY]: [foxName(n)] }) }];

describe('/api/holdings', () => {
  it('returns the foxes and ADA Handle of a stake key from one search by delegation part', async () => {
    const { handler, calls } = make([[
      { nativeBytes: txOut(baseAddr(), { [FOX_POLICY]: [foxName(4804), foxName(77)], ['cd'.repeat(28)]: [ascii('X')] }) },
      { nativeBytes: txOut('e1' + STAKE_HASH, { [FOX_POLICY]: [foxName(1)] }, true) },
      { nativeBytes: txOut(baseAddr(), { [HANDLE_POLICY]: ['000de140' + ascii('foxrider'), ascii('fox')] }) },
      { nativeBytes: txOut(baseAddr(), {}) },
    ]]);

    const res = await get(handler);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stake: STAKE, handle: '$fox', foxes: [1, 77, 4804], readAt: '2023-11-14T22:13:20.000Z' });
    expect(res.headers.get('cache-control')).toContain('s-maxage=60');
    // the delegation part is the full reward address (header e1 + key hash), as Dolos indexes it
    expect(calls).toEqual([{ address: 'e1' + STAKE_HASH, startToken: '', timeoutMs: CALL_TIMEOUT_MS }]);
  });

  it('ignores outputs that delegate to another stake key', async () => {
    const { handler } = make([[{ nativeBytes: txOut(baseAddr(OTHER_STAKE_HASH), { [FOX_POLICY]: [foxName(9)] }) }]]);
    expect((await (await get(handler)).json()).foxes).toEqual([]);
  });

  it('answers an empty list for a stake key that holds nothing', async () => {
    const { handler } = make([]);
    expect(await (await get(handler)).json()).toMatchObject({ handle: null, foxes: [] });
  });

  it('rejects anything but a mainnet stake key, without calling the port', async () => {
    const { handler, calls } = make([]);
    for (const q of ['', '?stake=', '?stake=addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x', `?stake=${STAKE.slice(0, -1)}x`, '?stake=../../epochs/latest']) {
      expect((await handler(req(q))).status, q).toBe(400);
    }
    expect((await handler(req(`?stake=${STAKE}`, 'POST'))).status).toBe(405);
    expect((await handler(req(`?stake=${STAKE}`, 'HEAD'))).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it('answers 503 when the deployment has no Demeter key', async () => {
    const handler = createHoldingsHandler({ reader: null, log: () => {} });
    const res = await get(handler);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('serves a repeat request from its cache, and shares one read between concurrent requests', async () => {
    const { handler, calls } = make([fox(1)]);
    const [a, b] = await Promise.all([get(handler), get(handler)]);
    const c = await get(handler, STAKE.toUpperCase());
    for (const r of [a, b, c]) expect((await r.json()).foxes).toEqual([1]);
    expect(calls).toHaveLength(1);
  });

  it('reads again once the cached answer is older than its TTL', async () => {
    let t = 0;
    const { handler, calls } = make([[], fox(2)], { now: () => t, ttlMs: 1000 });
    expect((await (await get(handler)).json()).foxes).toEqual([]);
    t = 1500;
    expect((await (await get(handler)).json()).foxes).toEqual([2]);
    expect(calls).toHaveLength(2);
  });

  it('limits fresh reads per client IP, but still serves cached answers', async () => {
    let t = 0;
    const { handler, calls } = make([fox(1)], { now: () => t, readsPerMinute: 2 });
    expect((await handler(req('?stake=stake1nope'))).status).toBe(400); // rejected keys never count
    expect((await get(handler)).status).toBe(200);
    // two more fresh reads from this IP: the second is over the limit
    const keys = ['11', '22'].map((b) => bech32Encode('stake', hex('e1' + b.repeat(28))));
    expect((await get(handler, keys[0])).status).toBe(200);
    const limited = await get(handler, keys[1]);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect((await get(handler)).status).toBe(200); // cached: no read, no limit
    expect((await get(handler, keys[1], '198.51.100.9')).status).toBe(200); // another client
    t = 60_000;
    expect((await get(handler, keys[1])).status).toBe(200); // a new minute
    expect(calls).toHaveLength(4);
  });

  it('follows next tokens across pages, and fails rather than show a partial list past the page cap', async () => {
    const paged = make([{ items: fox(1), nextToken: 'p2' }, { items: fox(2), nextToken: '' }]);
    expect((await (await get(paged.handler)).json()).foxes).toEqual([1, 2]);
    expect(paged.calls.map((c) => c.startToken)).toEqual(['', 'p2']);
    const endless = make(Array.from({ length: MAX_PAGES + 1 }, (_, i) => ({ items: [], nextToken: `p${i + 1}` })));
    expect((await get(endless.handler)).status).toBe(502);
    expect(endless.calls).toHaveLength(MAX_PAGES);
  });

  it('shares one deadline across pages', async () => {
    let t = 0;
    const p = port([{ items: fox(1), nextToken: 'p2' }, { items: fox(2), nextToken: '' }]);
    const slow: SearchUtxos = async (r, ms) => {
      const res = await p.search(r, ms);
      t += 6_000;
      return res;
    };
    const reader = createChainReader(slow, CALL_TIMEOUT_MS, () => t);
    await reader.units(hex('e1' + STAKE_HASH), [FOX_POLICY]);
    expect(p.calls.map((c) => c.timeoutMs)).toEqual([10_000, 4_000]);
    t = 0;
    const p2 = port([{ items: [], nextToken: 'a' }, { items: [], nextToken: 'b' }]);
    const slower: SearchUtxos = async (r, ms) => {
      const res = await p2.search(r, ms);
      t += 11_000;
      return res;
    };
    await expect(createChainReader(slower, CALL_TIMEOUT_MS, () => t).units(hex('e1' + STAKE_HASH), [FOX_POLICY])).rejects.toMatchObject({ code: 4 });
    expect(p2.calls).toHaveLength(1);
  });

  it('retries rate limits and unavailable, then succeeds', async () => {
    const { handler, sleep } = make([{ code: 8 }, { code: 14 }, fox(5)]);
    expect((await (await get(handler)).json()).foxes).toEqual([5]);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('keeps the worst case (every try timing out) inside the function limit', () => {
    // three tries of CALL_TIMEOUT_MS plus the two back-offs, against vercel.json's maxDuration of 60 s
    expect(3 * CALL_TIMEOUT_MS + 500 + 1_500).toBeLessThan(45_000);
  });

  it('gives up after its retries with a generic error, and remembers the failure briefly', async () => {
    let t = 0;
    const { handler, logs, calls } = make([{ code: 8 }, { code: 8 }, { code: 8 }], { now: () => t });
    const res = await get(handler);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await res.text()).not.toMatch(/demeter|grpc|key/i);
    expect(logs.join('\n')).toContain('grpc status 8');
    expect(calls).toHaveLength(3);
    t = 5_000;
    expect((await get(handler)).status).toBe(503); // within the failure TTL: no new chain calls
    expect(calls).toHaveLength(3);
  });

  it('does not retry an auth failure, and fails on an output it cannot read', async () => {
    const auth = make([{ code: 16 }]);
    expect((await get(auth.handler)).status).toBe(502);
    expect(auth.calls).toHaveLength(1);
    const junk = make([[{ nativeBytes: Uint8Array.from([0x01]) }]]);
    expect((await get(junk.handler)).status).toBe(502);
  });
});

describe('demeterSearch (over the wire)', () => {
  it('calls SearchUtxos with the dmtr-api-key header and the delegation part only', async () => {
    const http2 = await import('node:http2');
    const { SearchUtxosRequest } = (await import('@utxorpc/spec')).query;
    const seen: { path?: string; key?: string; body?: Buffer } = {};
    const server = http2.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        seen.path = req.url;
        seen.key = String(req.headers['dmtr-api-key']);
        seen.body = Buffer.concat(chunks);
        res.writeHead(200, { 'content-type': 'application/grpc' });
        res.addTrailers({ 'grpc-status': '0' });
        res.end(Buffer.from([0, 0, 0, 0, 0])); // one empty SearchUtxosResponse
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port: p } = server.address() as { port: number };
    try {
      const search = demeterSearch(`http://127.0.0.1:${p}`, 'test-key');
      expect(await search({ address: hex('e1' + STAKE_HASH), startToken: '' }, 5_000)).toEqual({ items: [], nextToken: '' });
      expect(seen.path).toBe('/utxorpc.v1alpha.query.QueryService/SearchUtxos');
      expect(seen.key).toBe('test-key');
      const msg = SearchUtxosRequest.fromBinary(seen.body!.subarray(5));
      const pattern = msg.predicate?.match?.utxoPattern;
      expect(pattern?.case).toBe('cardano');
      const cardano = pattern?.value as { address?: { delegationPart: Uint8Array }; asset?: { policyId: Uint8Array } };
      expect(Buffer.from(cardano.address!.delegationPart).toString('hex')).toBe('e1' + STAKE_HASH);
      expect(cardano.asset).toBeUndefined();
      expect(msg.fieldMask?.paths).toEqual(['native_bytes']);
    } finally {
      server.close();
    }
  });
});

describe('Demeter config', () => {
  it('takes an https URL or a bare host as the port, and refuses anything else', () => {
    expect(portUrl('https://port.example.run')).toBe('https://port.example.run');
    expect(portUrl(' port.example.run:443 \n')).toBe('https://port.example.run');
    expect(portUrl('port.example.run:9443')).toBe('https://port.example.run:9443');
    expect(portUrl('https://port.example.run/')).toBe('https://port.example.run');
    for (const bad of [undefined, '', '  ', 'http://port.example.run', 'grpc://port.example.run', 'https://user:pw@port.example.run', 'https://']) {
      expect(portUrl(bad), String(bad)).toBeNull();
    }
  });

  it('names the missing or unusable variable, never its value', () => {
    expect(configProblem(undefined, 'port.example.run')).toBe('DEMETER_API_KEY is not set');
    expect(configProblem('k', ' ')).toBe('DEMETER_UTXORPC_URL is not set');
    expect(configProblem('secret-k', 'http://port.example.run')).toBe('DEMETER_UTXORPC_URL is not an https URL or host');
    expect(configProblem('k', 'port.example.run')).toBeNull();
  });
});

describe('clientKey', () => {
  it('keys IPv4 by address and IPv6 by its /64', () => {
    expect(clientKey('203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:0DB8:0001:0002:ffff:1:2:3')).toBe('2001:db8:1:2::/64');
    expect(clientKey('[2001:db8::5]')).toBe('2001:db8:0:0::/64');
    expect(clientKey('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7');
    expect(clientKey('unknown')).toBe('unknown');
  });

  it('counts two addresses of one IPv6 /64 as one client', async () => {
    const { handler } = make([fox(1)], { readsPerMinute: 1 });
    expect((await get(handler, STAKE, '2001:db8:1:2::a')).status).toBe(200);
    const other = bech32Encode('stake', hex('e1' + '33'.repeat(28)));
    expect((await get(handler, other, '2001:db8:1:2::b')).status).toBe(429);
    expect((await get(handler, other, '2001:db8:1:3::b')).status).toBe(200);
  });
});
