// Contact sheet of the capture.mjs shots: node src/grid.mjs <shots dir> <desktop|phone> <out.jpg>
import sharp from 'sharp';
const [dir, size, out] = process.argv.slice(2);
const D = ['saltmarsh', 'millrace', 'drywash'], S = ['grit', 'sunlit', 'toy', 'ink'];
const w = size === 'phone' ? 390 : 800, h = size === 'phone' ? 844 : 450;
const tiles = [];
for (const [i, d] of D.entries()) for (const [j, s] of S.entries()) {
  try { tiles.push({ input: await sharp(`${dir}/${d}-${s}-${size}.png`).resize(w, h).toBuffer(), left: j * w, top: i * h }); } catch {}
}
await sharp({ create: { width: w * S.length, height: h * D.length, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 82 }).toFile(out);
