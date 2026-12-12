// The one shared music player for the site and the game: Web Audio, gapless loops, crossfades between slots, layered
// intensity, a persisted mute. Nothing here runs before a user gesture: the caller creates the AudioContext inside
// the click and passes it in. This module, the manifest and every audio file load only then (dynamic import).
import manifest from '../../data/audio/manifest.json';
import { decoderLead, layerGains, loopWindow, slotTracks, type TrackEntry } from './loops';

const tracks = manifest.tracks as Record<string, TrackEntry>;
const MUTE_KEY = 'bfmc.muted';
const LEVEL = 0.8; // headroom under the masters' -16 LUFS loops and -14 LUFS stingers

interface Running { slot: string; gain: GainNode; layers: { gain: GainNode; src: AudioBufferSourceNode }[] }

export class Player {
  private master: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private current: Running | null = null;
  private token = 0;
  private hiddenSuspend = () => {
    if (document.hidden) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  };
  muted: boolean;
  readonly ctx: AudioContext;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { this.muted = false; }
    this.master.gain.value = this.muted ? 0 : LEVEL;
    document.addEventListener('visibilitychange', this.hiddenSuspend);
  }

  private load(id: string): Promise<AudioBuffer> {
    let p = this.buffers.get(id);
    if (!p) {
      p = fetch(tracks[id].url).then(r => { if (!r.ok) throw new Error(`audio ${id}: HTTP ${r.status}`); return r.arrayBuffer(); }).then(b => this.ctx.decodeAudioData(b));
      p.catch(() => this.buffers.delete(id));
      this.buffers.set(id, p);
    }
    return p;
  }

  private idsOf(slot: string) {
    const ids = Object.keys(tracks).filter(k => tracks[k].slot === slot).sort((a, b) => (tracks[a].layer ?? 0) - (tracks[b].layer ?? 0));
    if (!ids.length) throw new Error(`no audio for slot ${slot}`);
    return ids;
  }

  /** Start a looping slot (all its layers together, in sync), fading out whatever plays. Layered slots start at `intensity`. */
  async play(slot: string, { fade = 1.6, intensity = 1 } = {}): Promise<void> {
    if (this.current?.slot === slot) return;
    const mine = ++this.token;
    const ids = this.idsOf(slot);
    if (ids.some(id => tracks[id].kind !== 'loop')) throw new Error(`${slot} is not a loop slot`);
    const bufs = await Promise.all(ids.map(id => this.load(id)));
    if (mine !== this.token) return; // a newer play() or stop() won while loading
    const ctx = this.ctx, now = ctx.currentTime + 0.05;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + fade);
    gain.connect(this.master);
    const gains = layerGains(intensity, ids.length);
    const layers = ids.map((id, i) => {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      const w = loopWindow(tracks[id], bufs[i].length, bufs[i].sampleRate);
      src.buffer = bufs[i]; src.loop = true; src.loopStart = w.start; src.loopEnd = w.end;
      g.gain.value = gains[i];
      src.connect(g).connect(gain);
      src.start(now, w.start);
      return { gain: g, src };
    });
    this.fadeOut(this.current, fade);
    this.current = { slot, gain, layers };
  }

  /** Fade the layers of the running slot to a new intensity (1 = lightest layer). */
  setIntensity(intensity: number, seconds = 1.2) {
    const cur = this.current; if (!cur) return;
    const gains = layerGains(intensity, cur.layers.length), t = this.ctx.currentTime;
    cur.layers.forEach((l, i) => { l.gain.gain.cancelScheduledValues(t); l.gain.gain.setTargetAtTime(gains[i], t, seconds / 3); });
  }

  /** Play a one-shot (a stinger) over whatever is running. */
  async stinger(slot: string): Promise<void> {
    const [id] = this.idsOf(slot);
    const buf = await this.load(id), src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);
    src.start(this.ctx.currentTime + 0.02, Math.min(decoderOffset(buf, tracks[id]), buf.duration));
  }

  stop(fade = 0.8) { this.token++; this.fadeOut(this.current, fade); this.current = null; }

  setMuted(muted: boolean, seconds = 0.35) {
    this.muted = muted;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* storage blocked: the choice lasts for the visit */ }
    if (!muted) void this.ctx.resume();
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(muted ? 0 : LEVEL, this.ctx.currentTime, seconds / 3);
  }

  private fadeOut(r: Running | null, fade: number) {
    if (!r) return;
    const t = this.ctx.currentTime;
    r.gain.gain.cancelScheduledValues(t);
    r.gain.gain.setValueAtTime(r.gain.gain.value, t);
    r.gain.gain.linearRampToValueAtTime(0, t + fade);
    for (const l of r.layers) l.src.stop(t + fade + 0.05);
  }

  slots() { return [...new Set(Object.values(tracks).map(t => t.slot))]; }
  layers(slot: string) { return slotTracks(tracks, slot).length; }
}

function decoderOffset(buf: AudioBuffer, e: TrackEntry) {
  return decoderLead(buf.length, buf.sampleRate, e) / e.sampleRate;
}

export function createPlayer(ctx: AudioContext) { return new Player(ctx); }
