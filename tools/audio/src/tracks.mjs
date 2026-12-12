// The picked club remixes (#34, picked 2026-12-12). `src` is relative to BFMC_MUSIC_DIR (the local masters folder,
// never in git). Loops are an exact number of bars: loop = [0, frames) of the WAV.
export const TRACKS = [
  { id: 'coming-soon', slot: 'coming-soon', kind: 'loop', bpm: 70, bars: 8, src: '07-coming-soon/coming-soon-loop_out-the-cage_dark-drumless_8bar.wav', title: 'Out The Cage, dark and drumless' },
  { id: 'lobby', slot: 'lobby', kind: 'loop', bpm: 88, bars: 16, src: '01-lobby/lobby-loop_welcome-to-the-club_instrumental_16bar.wav', title: 'Welcome To The Club, instrumental' },
  { id: 'garage', slot: 'garage', kind: 'loop', bpm: 75, bars: 8, src: '02-garage/garage-loop_riding-around-town_laid-back_8bar.wav', title: 'Riding Around Town, laid back' },
  { id: 'free-ride', slot: 'free-ride', kind: 'loop', bpm: 75, bars: 16, src: '03-free-ride/free-ride-loop_riding-around-town_instrumental_16bar.wav', title: 'Riding Around Town, instrumental' },
  { id: 'fight-1-tension', slot: 'turf-fight', layer: 1, kind: 'loop', bpm: 70, bars: 8, src: '05-turf-fight/turf-fight-loop_out-the-cage_1-tension_8bar.wav', title: 'Out The Cage, tension' },
  { id: 'fight-2-fight', slot: 'turf-fight', layer: 2, kind: 'loop', bpm: 70, bars: 8, src: '05-turf-fight/turf-fight-loop_out-the-cage_2-fight_8bar.wav', title: 'Out The Cage, fight' },
  { id: 'fight-3-climax', slot: 'turf-fight', layer: 3, kind: 'loop', bpm: 70, bars: 8, src: '05-turf-fight/turf-fight-loop_out-the-cage_3-climax_8bar.wav', title: 'Out The Cage, climax' },
  { id: 'win-stinger', slot: 'win', kind: 'oneshot', src: '08-win-stinger/win-stinger_welcome-to-the-club_2x-hook.wav', title: 'Welcome to the club, twice' },
];
export const BITRATE = '128k';
