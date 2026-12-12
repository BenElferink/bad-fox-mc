// Pure loop and manifest maths for the shared player (no Web Audio, so it is unit-tested).

export interface TrackEntry {
  slot: string;
  kind: 'loop' | 'oneshot';
  layer?: number;
  title: string;
  sampleRate: number;
  /** frames in the encoded file as decoded with its edit list applied (a loop includes its context padding) */
  frames: number;
  /** encoder delay in frames: how many frames of silence a decoder that ignores the edit list puts in front */
  priming: number;
  bpm?: number;
  bars?: number;
  loopStart?: number;
  loopEnd?: number;
  url: string;
  bytes: number;
}

/**
 * Frames (in the file's own 44.1 kHz frames) to skip at the start of a decoded buffer. decodeAudioData resamples to the
 * context's rate (48 kHz on most devices), so the buffer is compared with the expected length at ITS rate. A decoder
 * that honours the m4a edit list returns exactly that; one that does not returns the priming silence and end padding on
 * top, so the buffer is at least `frames + priming` long (scaled).
 */
export function decoderLead(bufferLength: number, bufferRate: number, e: Pick<TrackEntry, 'frames' | 'priming' | 'sampleRate'>): number {
  const scale = bufferRate / e.sampleRate;
  return bufferLength >= (e.frames + e.priming) * scale - 2 ? e.priming : 0;
}

/** Loop points in seconds for AudioBufferSourceNode.loopStart / loopEnd. */
export function loopWindow(e: TrackEntry, bufferLength: number, bufferRate = e.sampleRate): { start: number; end: number } {
  if (e.kind !== 'loop' || e.loopStart === undefined || e.loopEnd === undefined) throw new Error(`${e.title} is not a loop`);
  const lead = decoderLead(bufferLength, bufferRate, e);
  return { start: (lead + e.loopStart) / e.sampleRate, end: (lead + e.loopEnd) / e.sampleRate };
}

/** The loop's length in bars at its BPM, from the stored loop points (equals `bars` for a correct manifest). */
export function loopBars(e: TrackEntry): number {
  if (e.loopStart === undefined || e.loopEnd === undefined || !e.bpm) throw new Error(`${e.title} has no loop points`);
  return ((e.loopEnd - e.loopStart) / e.sampleRate) * (e.bpm / 60) / 4;
}

/** The track list of a slot, ordered by layer (a slot without layers has one track). */
export function slotTracks(tracks: Record<string, TrackEntry>, slot: string): TrackEntry[] {
  return Object.values(tracks).filter(t => t.slot === slot).sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
}

/**
 * Layer gains for an intensity from 1 to the layer count. The layers of a slot are premixed to build on each other
 * (tension, then the full fight, then the climax), so exactly one plays at a time and a fractional intensity
 * crossfades between its two neighbours with equal power.
 */
export function layerGains(intensity: number, layers: number): number[] {
  const x = Math.min(layers, Math.max(1, intensity)) - 1;
  const lo = Math.floor(x), f = x - lo;
  return Array.from({ length: layers }, (_, i) => (i === lo ? Math.cos(f * Math.PI / 2) : i === lo + 1 ? Math.sin(f * Math.PI / 2) : 0));
}
