// Local server for the greybox: serves mockups/county-greybox/ at /, data/county/ at /data/, and saves PNG/WebM captures
// POSTed to /__capture into $CAPTURES. Usage: CAPTURES=/path/to/scratch PORT=5180 node mockups/county-greybox/tools/serve.mjs
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const SRC = new URL('../', import.meta.url).pathname, DATA = new URL('../../../data/county/', import.meta.url).pathname;
const CAP = process.env.CAPTURES || join(SRC, '.captures'), PORT = +process.env.PORT || 5180;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/__capture') {
    const name = (url.searchParams.get('name') || 'cap').replace(/[^\w.-]/g, '_'), chunks = [];
    for await (const c of req) chunks.push(c);
    await mkdir(CAP, { recursive: true }); await writeFile(join(CAP, name), Buffer.concat(chunks)); res.end('ok'); console.log('saved', join(CAP, name)); return;
  }
  let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
  const file = normalize(p.startsWith('/data/') ? join(DATA, p.slice(6)) : join(SRC, p));
  if (!file.startsWith(SRC) && !file.startsWith(DATA)) { res.writeHead(403).end(); return; }
  try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(body); }
  catch { res.writeHead(404).end('not found'); }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/`));
