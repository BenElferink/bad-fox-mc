// Fetch a file from IPFS through public gateways, cached under .cache/ipfs.
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, GATEWAYS } from './config.mjs';

export async function ipfs(cid) {
  const f = path.join(CACHE, 'ipfs', cid);
  if (fs.existsSync(f)) return f;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const errs = [];
  for (const gw of GATEWAYS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(`${gw}/${cid}`, { signal: AbortSignal.timeout(120_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        fs.writeFileSync(f + '.part', buf); fs.renameSync(f + '.part', f);
        return f;
      } catch (e) { errs.push(`${gw}: ${e.message}`); await new Promise(r => setTimeout(r, 1500)); }
    }
  }
  throw new Error(`IPFS ${cid} failed: ${errs.join('; ')}`);
}
