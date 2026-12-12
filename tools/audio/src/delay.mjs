/** Encoder delay in frames: the offset where the decoded AAC (edit list ignored) best matches the master. */
export function measureDelay(ref, dec, max = 4096) {
  const n = Math.min(ref[0].length, 44100 * 2);
  // skip the first second so a quiet intro does not make the match ambiguous: use the loudest 16k-frame window
  let best = 0, bestE = -1;
  for (let s = 0; s + 16384 < n; s += 4096) { let e = 0; for (let i = s; i < s + 16384; i++) e += ref[0][i] ** 2; if (e > bestE) { bestE = e; best = s; } }
  let arg = 0, min = Infinity;
  for (let d = 0; d <= max; d++) {
    let err = 0; for (let i = best; i < best + 4096; i++) { const x = dec[0][i + d] - ref[0][i]; err += x * x; }
    if (err < min) { min = err; arg = d; }
  }
  return arg;
}
