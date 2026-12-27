// Fetches the HUD's four type families as Latin woff2 subsets into src/assets/fonts/hud/ and their licences into
// public/fonts/. Run once (bun tools/hud/fonts.ts); the files are committed, so builds never touch Google.
// It refuses any family whose METADATA.pb in github.com/google/fonts does not say `license: "OFL"`, and it writes
// nothing until every family has passed. The @font-face rules that use these files are src/hud/fonts.css.
import { mkdir, writeFile } from 'node:fs/promises';

const FAMILIES = [
  { family: 'Oswald', dir: 'oswald', axis: 'wght@400..700', file: () => 'oswald' },
  { family: 'Barlow', dir: 'barlow', axis: 'wght@400;500;600', file: (w: string) => `barlow-${w}` },
  { family: 'Barlow Condensed', dir: 'barlowcondensed', axis: 'wght@600;700', file: (w: string) => `barlow-condensed-${w}` },
  { family: 'Pirata One', dir: 'pirataone', axis: '', file: () => 'pirata-one' },
] as const;

const RAW = 'https://raw.githubusercontent.com/google/fonts/main/ofl';
const OUT = new URL('../../src/assets/fonts/hud/', import.meta.url);
const LICENCES = new URL('../../public/fonts/', import.meta.url);
// a current Chrome user agent, or Google serves woff instead of woff2
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const text = async (url: string, headers: Record<string, string> = {}): Promise<string> => {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.text();
};

// 1. licences first: nothing is written unless every family is OFL
const licences = new Map<string, string>();
for (const f of FAMILIES) {
  const meta = await text(`${RAW}/${f.dir}/METADATA.pb`);
  if (!/license:\s*"OFL"/.test(meta)) throw new Error(`${f.family} is not OFL in google/fonts METADATA.pb: refusing`);
  licences.set(f.dir, await text(`${RAW}/${f.dir}/OFL.txt`));
}

// 2. one css2 request for all four, then the Latin block of each face
const q = FAMILIES.map((f) => `family=${f.family.replace(/ /g, '+')}${f.axis ? ':' + f.axis : ''}`).join('&');
const css = await text(`https://fonts.googleapis.com/css2?${q}&display=swap`, { 'User-Agent': UA });
const faces = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*{([^}]*)}/g)]
  .filter((m) => m[1] === 'latin')
  .map((m) => ({
    family: /font-family:\s*'([^']+)'/.exec(m[2]!)![1]!,
    weight: /font-weight:\s*([\d ]+);/.exec(m[2]!)![1]!.trim(),
    url: /url\(([^)]+\.woff2)\)/.exec(m[2]!)![1]!,
  }));

await mkdir(OUT, { recursive: true });
let n = 0;
for (const face of faces) {
  const f = FAMILIES.find((x) => x.family === face.family);
  if (!f) continue;
  const name = `${f.file(face.weight)}.woff2`;
  const buf = new Uint8Array(await (await fetch(face.url)).arrayBuffer());
  await writeFile(new URL(name, OUT), buf);
  console.log(`${name}  ${face.family} ${face.weight}  ${(buf.length / 1024).toFixed(1)} KB`);
  n++;
}
for (const [dir, body] of licences) await writeFile(new URL(`OFL-${dir}.txt`, LICENCES), body);
console.log(`${n} faces, ${licences.size} licences`);
if (n !== 7) throw new Error(`expected 7 faces (Oswald, Barlow ×3, Barlow Condensed ×2, Pirata One), got ${n}`);
