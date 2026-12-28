# Club music

The club's own songs, remixed into game loops (#34), played by one shared Web Audio player on the site and in the game.
The audio never goes into git: the files live on the same public Vercel Blob store as the trait library, content-hashed
(`audio/<id>.<hash>.m4a`, cached for a year). The repo holds only the manifest.

## What is hosted

`data/audio/manifest.json` (written by `tools/audio`), one entry per track:

| Slot | Track | Loop |
|---|---|---|
| `coming-soon` | Out The Cage, dark and drumless | 8 bars, 70 BPM |
| `lobby` | Welcome To The Club, instrumental | 16 bars, 88 BPM |
| `garage` | Riding Around Town, laid back | 8 bars, 75 BPM |
| `free-ride` | Riding Around Town, instrumental | 16 bars, 75 BPM |
| `turf-fight` layers 1-3 | Out The Cage: tension, fight, climax | 8 bars each, 70 BPM, same length and start |
| `win` | Welcome to the club, twice | one-shot, 5.4 s |

Each entry stores `frames`, `loopStart`, `loopEnd` (sample frames), `priming` (encoder delay), `bpm`, `bars`, `bytes`, `url`.
Total about 3.9 MB. The race and crew-job slots were not picked, so they are not hosted; add them to `tools/audio/src/tracks.mjs`.

## Encoding (`tools/audio`)

```bash
cd tools/audio && bun install --frozen-lockfile
BFMC_MUSIC_DIR="<Music Remixes folder>" bun run build   # encode, measure, write data/audio/manifest.json
bun run seams                                            # seam measurement (must print OK)
# upload: vercel link --yes --project bad-fox-mc --scope yulegent && vercel env pull .env.local --yes
BFMC_MUSIC_DIR="<Music Remixes folder>" bun run upload   # puts only the files the store lacks, then rewrites the manifest
```

- Source: the 24-bit 44.1 kHz WAV masters, encoded to AAC-LC 128 kbps `.m4a` (plays in Chrome, Firefox, Safari, iOS). An
  Opus `.webm` was not added: at this bitrate it saves little and AAC plays everywhere.
- **Loop context.** AAC is least accurate at the two ends of a file, which is where a loop wraps. A loop is encoded with
  4096 frames of its own tail in front and of its own head behind; `loopStart`/`loopEnd` sit inside the file, so the codec
  sees the true neighbours on both sides of the seam. Without this the seam was up to 1.9x the music's own sample steps; with it,
  at most 0.6x (the masters themselves score 0.01-0.5x).
- **Priming delay.** The encoder adds 1024 frames of silence at the start, recorded as `priming`. The m4a edit list tells
  decoders to drop it, and most do (the decoded length then equals `frames`). A decoder that ignores the edit list returns
  `frames + priming` or more; the player detects that from the buffer length (`decoderLead` in `src/audio/loops.ts`)
  and shifts the loop points by `priming`. `decodeAudioData` resamples to the context rate (48 kHz on most devices), so the
  length is compared at the buffer's own rate, not 44.1 kHz.

## Player (`src/audio`)

`createPlayer(audioContext)` from `src/audio/player.ts`; the caller creates the `AudioContext` inside a click or tap.

```ts
const player = createPlayer(ctx);
await player.play('turf-fight', { intensity: 1 });  // all layers start together; 1 tension, 2 fight, 3 climax
player.setIntensity(2.5);                           // equal-power crossfade between layers
await player.play('free-ride');                     // crossfades out the previous slot (1.6 s)
await player.stinger('win');                        // one-shot over the music
player.setMuted(true);                              // remembered in localStorage (bfmc.muted)
```

- Nothing plays or loads before a gesture. `player.ts`, the manifest and the audio files are one dynamic import and
  fetch, started by the click; the first page load only carries the toggle's few hundred bytes.
- Gapless: `AudioBufferSourceNode.loop` with the stored loop points. Layers share one start time.
- Pauses with the tab (`visibilitychange`), resumes unless muted.
- Blob serves `access-control-allow-origin: *`, so `fetch` + `decodeAudioData` works from any origin.

## The coming-soon toggle

`src/audio/SoundToggle.tsx`: a pill button matching the social links, a native `<button aria-pressed>` named "Sound",
with a visible Off/On state, a polite `role=status` announcement and a retry message if the load fails. It works the
same in the reduced-motion and no-WebGL paths (only its glow pulse is turned off by reduced motion).

### Click anywhere

The first pointerdown or non-modifier key press anywhere on the page starts the loop (`armFirstGesture` in
`src/audio/gesture.ts`, one capture listener on `document`, removed after it fires). The toggle's own press is skipped, so
its click is the only gesture that counts there. A remembered off (`bfmc.muted` = `1`) means nothing is armed: the toggle
shows Off and no hint. While armed the toggle shows a quiet "Tap anywhere for sound" line, hidden once the music loads. Nothing
is fetched before the gesture; the `AudioContext` is still created synchronously inside it.
