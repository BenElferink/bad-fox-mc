// Decode any audio file to planar float32 through ffmpeg. opts.rawAac: ignore the m4a edit list so the encoder
// delay stays in the output (what a decoder without edit-list support, such as some Safari versions, hands back).
import { spawnSync } from 'node:child_process';
export function decode(file, { rawAac = false } = {}) {
  const args = ['-v', 'error', ...(rawAac ? ['-ignore_editlist', '1'] : []), '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '44100', '-'];
  const r = spawnSync('ffmpeg', args, { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`ffmpeg decode failed: ${r.stderr}`);
  const inter = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 2);
  const n = inter.length >> 1, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = inter[2 * i]; R[i] = inter[2 * i + 1]; }
  return [L, R];
}
