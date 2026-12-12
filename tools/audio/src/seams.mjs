// Seam measurement: play each loop the way the player does (decode the m4a, honour the stored loop points,
// wrap loopEnd -> loopStart) and compare the step across the wrap with the music itself.
//   node src/seams.mjs        (needs the encoded files in build/ and the masters, for the reference column)
// seam step = |sample jump| across the wrap, max over both channels. interior = 99.99th percentile of the same
// jump inside the loop. ratio <= 1 means the wrap is no harder a step than the music makes by itself (no click).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TRACKS } from './tracks.mjs';
import { decode } from './pcm.mjs';

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.BFMC_MUSIC_DIR || '/Users/ben/Documents/BFMC/Music Remixes';
const manifest = JSON.parse(fs.readFileSync(path.resolve(TOOL, '../../data/audio/manifest.json'), 'utf8'));

const steps = ch => { const d = new Float32Array(ch.length - 1); for (let i = 1; i < ch.length; i++) d[i - 1] = Math.abs(ch[i] - ch[i - 1]); return d; };
const pct = (d, p) => { const s = Float32Array.from(d).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function seam(chs, start, end) {
  let jump = 0, interior = 0;
  for (const ch of chs) {
    jump = Math.max(jump, Math.abs(ch[start] - ch[end - 1]));
    interior = Math.max(interior, pct(steps(ch.subarray(start, end)), 0.9999));
  }
  return { jump, interior, ratio: jump / interior };
}
const f = v => v.toFixed(4);
console.log('track'.padEnd(16), 'master'.padEnd(10), 'aac (edit list)'.padEnd(18), 'aac (priming trimmed)'.padEnd(22), 'loop frames ok');
let worst = 0;
for (const t of TRACKS.filter(t => t.kind === 'loop')) {
  const e = manifest.tracks[t.id];
  const file = path.join(TOOL, 'build', path.basename(e.url));
  const m = seam(decode(path.join(SRC, t.src)), 0, e.loopEnd - e.loopStart);
  const a = decode(file), b = decode(file, { rawAac: true });
  const exact = a[0].length === e.frames;
  const A = seam(a, e.loopStart, e.loopEnd);
  const B = seam(b.map(c => c.subarray(e.priming)), e.loopStart, e.loopEnd);
  worst = Math.max(worst, m.ratio, A.ratio, B.ratio);
  const cell = r => `${f(r.jump)} (${r.ratio.toFixed(2)}x)`;
  console.log(t.id.padEnd(16), cell(m).padEnd(10), cell(A).padEnd(18), cell(B).padEnd(22), exact ? `yes (${a[0].length}, ${((e.loopEnd - e.loopStart) / 44100 * t.bpm / 60 / 4).toFixed(3)} bars)` : `NO ${a[0].length} vs ${e.frames}`);
}
console.log('worst ratio', worst.toFixed(2), worst <= 1.5 ? 'OK' : 'CLICK RISK');
process.exit(worst <= 1.5 ? 0 : 1);
