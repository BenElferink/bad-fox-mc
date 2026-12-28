import { describe, expect, it } from 'bun:test';
import manifest from '../../data/audio/manifest.json';
import { decoderLead, layerGains, loopBars, loopWindow, slotTracks, type TrackEntry } from './loops';

const tracks = manifest.tracks as Record<string, TrackEntry>;
const loops = Object.entries(tracks).filter(([, t]) => t.kind === 'loop');

describe('audio manifest', () => {
  it('has the six picked slots', () => {
    expect([...new Set(Object.values(tracks).map(t => t.slot))].sort()).toEqual(['coming-soon', 'garage', 'free-ride', 'lobby', 'turf-fight', 'win'].sort());
  });
  it('serves every file from the public Blob store, content-hashed', () => {
    for (const [id, t] of Object.entries(tracks)) {
      expect(t.url.startsWith(manifest.base), id).toBe(true);
      expect(t.url).toMatch(/\/audio\/[a-z0-9-]+\.[0-9a-f]{12}\.m4a$/);
      expect(t.sampleRate).toBe(44100);
      expect(t.bytes).toBeGreaterThan(10_000);
    }
  });
  it.each(loops)('%s loops an exact number of bars', (_id, t) => {
    // lobby is 16 bars at 88 BPM = 1924363.6 frames: the master is cut to the nearest frame, so allow half a frame
    const bars = loopBars(t);
    expect(Math.abs(bars - t.bars!) * 4 * 60 / t.bpm! * t.sampleRate).toBeLessThanOrEqual(0.5);
  });
  it.each(loops)('%s keeps its loop points inside the file, with context either side', (_id, t) => {
    expect(t.loopStart!).toBeGreaterThan(0);
    expect(t.loopEnd!).toBeLessThan(t.frames);
    expect(t.frames - t.loopEnd!).toBe(t.loopStart!);
  });
  it('layers of a slot share one length and start', () => {
    const layers = slotTracks(tracks, 'turf-fight');
    expect(layers.map(t => t.layer)).toEqual([1, 2, 3]);
    expect(new Set(layers.map(t => t.loopEnd! - t.loopStart!)).size).toBe(1);
    expect(new Set(layers.map(t => t.loopStart)).size).toBe(1);
  });
});

describe('loop maths', () => {
  const e = tracks['coming-soon'];
  it('uses the stored points when the decoder applies the edit list', () => {
    expect(decoderLead(e.frames, 44100, e)).toBe(0);
    const w = loopWindow(e, e.frames, 44100);
    expect(w.start).toBeCloseTo(e.loopStart! / 44100, 9);
    expect(w.end - w.start).toBeCloseTo(8 * 4 * 60 / 70, 4);
  });
  it('adds the priming delay when the decoder returns it', () => {
    const len = e.frames + e.priming + 700; // encoder delay plus end padding
    expect(decoderLead(len, 44100, e)).toBe(e.priming);
    const w = loopWindow(e, len, 44100);
    expect(w.start).toBeCloseTo((e.priming + e.loopStart!) / 44100, 9);
    expect(w.end - w.start).toBeCloseTo(8 * 4 * 60 / 70, 4); // length unchanged
  });
  it('compares at the context rate: a 48 kHz context resamples the buffer', () => {
    // measured in Chromium at 48 kHz: the edit-list-trimmed buffer is 1325487 frames for 1217792 at 44.1 kHz
    expect(decoderLead(1325487, 48000, e)).toBe(0);
    expect(decoderLead(Math.round((e.frames + e.priming + 700) * 48000 / 44100), 48000, e)).toBe(e.priming);
    // Firefox trims the start but keeps the end padding: 1326324 frames measured at 48 kHz, no shift
    expect(decoderLead(1326324, 48000, e)).toBe(0);
    const w = loopWindow(e, 1325487, 48000);
    expect(w.end - w.start).toBeCloseTo(8 * 4 * 60 / 70, 4);
  });
  it('refuses a one-shot', () => expect(() => loopWindow(tracks['win-stinger'], 100)).toThrow());
});

describe('layer gains', () => {
  it('plays exactly the chosen layer at whole intensities', () => {
    expect(layerGains(1, 3)).toEqual([1, 0, 0]);
    expect(layerGains(3, 3).map(g => +g.toFixed(6))).toEqual([0, 0, 1]);
  });
  it('crossfades with constant power in between and clamps', () => {
    for (const x of [1.25, 1.5, 2.75]) { const g = layerGains(x, 3); expect(g.reduce((a, v) => a + v * v, 0)).toBeCloseTo(1, 9); }
    expect(layerGains(0, 3)).toEqual([1, 0, 0]);
    expect(layerGains(9, 3).map(g => +g.toFixed(6))).toEqual([0, 0, 1]);
  });
});
