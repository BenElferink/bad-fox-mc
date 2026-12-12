// Browser side of /api/holdings: the server reads the chain with its own key; the browser only sends the stake key.
import type { Holdings, HoldingsError } from '../chain/holdings.js';

export async function fetchHoldings(stake: string, signal?: AbortSignal): Promise<Holdings> {
  const res = await fetch(`/api/holdings?stake=${encodeURIComponent(stake)}`, { signal, headers: { Accept: 'application/json' } });
  const body = (await res.json().catch(() => null)) as Holdings | HoldingsError | null;
  if (!res.ok || !body || 'error' in body) throw new Error(body && 'error' in body ? body.error : `holdings unavailable (${res.status})`);
  return body;
}
