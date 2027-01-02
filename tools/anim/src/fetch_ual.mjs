// Fetches Quaternius' Universal Animation Library 1 and 2, Standard tier (CC0, "name your own price" on itch.io, no
// account) into .cache/ual<n>/, checks size and sha256, and unzips into a fresh folder.
// Usage: bun src/fetch_ual.mjs [--pin] [1|2]
//   --pin  record the hashes of this download in src/ual_pins.json (first download only; review the diff).
// If itch.io changes its download flow, download the Standard zip in a browser, put it at .cache/ual<n>.zip and rerun:
// a zip already there is checked against the pins instead of downloaded again.
// Only these two packs: nothing else may be downloaded with this script (Ben's approval covers exactly them).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { CACHE, TOOL, readJSON, writeJSON } from './config.mjs';

const PACKS = {
  1: { page: 'https://quaternius.itch.io/universal-animation-library', match: /standard/i },
  2: { page: 'https://quaternius.itch.io/universal-animation-library-2', match: /standard/i },
};
const MAX_BYTES = 150e6; // the Standard zips are tens of MB; anything bigger is not what we expect
const PINS = path.join(TOOL, 'src/ual_pins.json');
const PIN = process.argv.includes('--pin');
const only = process.argv.slice(2).filter((a) => /^[12]$/.test(a));
const UA = 'bad-fox-mc-anim-fetch';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// itch.io's free-download flow (checked 2026-12-28): the game page carries a CSRF token; POSTing it to
// <page>/download_url returns a one-time download page; that page lists the uploads with their ids; POSTing the token
// to <page>/file/<id>?source=game_download&after_download_lightbox=1 returns the CDN URL of that file (sending the
// download page's key there is refused as "invalid key").
async function itchDownload(page, match) {
  const jar = [];
  const req = async (url, opts = {}) => {
    const r = await fetch(url, { ...opts, redirect: 'follow', headers: { 'user-agent': UA, cookie: jar.join('; '), ...(opts.headers || {}) } });
    for (const c of r.headers.getSetCookie?.() ?? []) jar.push(c.split(';')[0]);
    if (!r.ok) throw new Error(`${opts.method || 'GET'} ${url}: HTTP ${r.status}`);
    return r;
  };
  const html = await (await req(page)).text();
  const csrf = html.match(/name="csrf_token"\s+value="([^"]+)"/)?.[1] ?? html.match(/csrf_token&quot;:&quot;([^&]+)/)?.[1];
  if (!csrf) throw new Error(`no csrf token on ${page}: download the Standard zip by hand (see the header)`);
  const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest' }, body: new URLSearchParams(o).toString() });
  const { url: dl } = await (await req(`${page}/download_url`, form({ csrf_token: csrf }))).json();
  if (!dl || new URL(dl).origin !== new URL(page).origin) throw new Error(`unexpected download page ${dl}`);
  const dhtml = await (await req(dl)).text();
  // each upload: <div class="upload"> ... data-upload_id="123" ... <strong class="name" title="...">File name</strong>
  const uploads = [...dhtml.matchAll(/data-upload_id="(\d+)"[\s\S]*?class="name"[^>]*title="([^"]+)"/g)].map((m) => ({ id: m[1], name: m[2] }));
  const pick = uploads.filter((u) => match.test(u.name) && /\.zip$/i.test(u.name));
  if (pick.length !== 1) throw new Error(`expected one Standard zip on ${dl}, found: ${uploads.map((u) => u.name).join(', ') || 'none'}`);
  const { url: cdn } = await (await req(`${page}/file/${pick[0].id}?source=game_download&after_download_lightbox=1`, form({ csrf_token: csrf }))).json();
  if (!cdn || new URL(cdn).protocol !== 'https:') throw new Error(`unexpected file URL ${cdn}`);
  const r = await req(cdn);
  const len = +(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error(`${pick[0].name} is ${len} bytes, over the ${MAX_BYTES} limit`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { name: pick[0].name, buf };
}

function unzip(zip, dest) {
  const list = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const bad = list.filter((e) => e.startsWith('/') || e.split(/[\\/]/).includes('..'));
  if (bad.length) throw new Error(`refusing ${zip}: unsafe paths ${bad.slice(0, 3).join(', ')}`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zip, '-d', dest]);
  return list.length;
}

const pins = readJSON(PINS);
fs.mkdirSync(CACHE, { recursive: true });
for (const n of only.length ? only : ['1', '2']) {
  const zip = path.join(CACHE, `ual${n}.zip`);
  let buf;
  if (fs.existsSync(zip)) {
    buf = fs.readFileSync(zip);
    console.log(`ual${n}: using ${path.relative(TOOL, zip)}`);
  } else {
    const got = await itchDownload(PACKS[n].page, PACKS[n].match);
    buf = got.buf;
    console.log(`ual${n}: downloaded ${got.name}`);
  }
  if (buf.length > MAX_BYTES) throw new Error(`ual${n}: ${buf.length} bytes, over the ${MAX_BYTES} limit`);
  const h = sha256(buf);
  if (pins[n] && (pins[n].sha256 !== h || pins[n].bytes !== buf.length))
    throw new Error(`ual${n}: sha256 ${h} (${buf.length} B) does not match the pin ${pins[n].sha256} (${pins[n].bytes} B)`);
  if (!pins[n]) {
    if (!PIN) throw new Error(`ual${n}: no pin yet (sha256 ${h}, ${buf.length} B). Rerun with --pin to record it.`);
    pins[n] = { sha256: h, bytes: buf.length };
  }
  fs.writeFileSync(zip, buf);
  const files = unzip(zip, path.join(CACHE, `ual${n}`));
  console.log(`ual${n}: ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${h.slice(0, 16)}…, ${files} entries`);
}
if (PIN) writeJSON(PINS, pins);
