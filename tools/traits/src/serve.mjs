// Local server for the preview pages: tools/traits files, /data -> data/, /ipfs/<cid> (cached minted images),
// POST /save/<name> writes a rendered PNG to build/proof/<name>.
// usage: node src/serve.mjs [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { BUILD, REPO, TOOL } from './config.mjs';
import { ipfs } from './ipfs.mjs';

const port = +(process.argv[2] || 5178);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png' };
http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (req.method === 'POST' && url.startsWith('/save/')) {
      const name = path.basename(url); const chunks = []; for await (const c of req) chunks.push(c);
      fs.mkdirSync(path.join(BUILD, 'proof'), { recursive: true }); fs.writeFileSync(path.join(BUILD, 'proof', name), Buffer.concat(chunks));
      return res.end('saved ' + name);
    }
    let file;
    if (url.startsWith('/ipfs/')) file = await ipfs(path.basename(url));
    else if (url.startsWith('/data/')) file = path.join(REPO, url);
    else file = path.join(TOOL, url === '/' ? 'preview/contact.html' : url);
    if (!file.startsWith(REPO) && !url.startsWith('/ipfs/')) throw new Error('outside repo');
    if (!fs.existsSync(file)) throw new Error('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { res.writeHead(404); res.end(String(e.message)); }
}).listen(port, '127.0.0.1', () => console.log(`preview on http://localhost:${port}/`));
