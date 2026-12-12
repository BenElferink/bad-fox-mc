// Local dev server: serves src/ at /, $ASSETS/dist at /assets and /parts, and saves captures POSTed to /__capture.
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { ASSETS } from './fetch-assets.mjs';

const SRC = new URL('../src/', import.meta.url).pathname, DIST = join(ASSETS, 'dist'), CAP = process.env.CAPTURES || join(ASSETS, 'captures');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const PORT = +process.env.PORT || 5173;
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/__capture') {
    const name = (url.searchParams.get('name') || 'cap').replace(/[^\w.-]/g, '_'); const chunks = [];
    for await (const c of req) chunks.push(c);
    await mkdir(CAP, { recursive: true }); await writeFile(join(CAP, name), Buffer.concat(chunks));
    res.end('ok'); console.log('saved', name); return;
  }
  let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
  const file = p.startsWith('/assets/') ? join(DIST, p.slice(8)) : p.startsWith('/parts/') ? join(DIST, p.slice(1)) : join(SRC, p);
  if (!normalize(file).startsWith(SRC) && !normalize(file).startsWith(DIST)) { res.writeHead(403).end(); return; }
  try { await stat(file); res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(await readFile(file)); }
  catch { res.writeHead(404).end('not found'); }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/  (assets: ${DIST})`));
