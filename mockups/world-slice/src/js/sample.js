// Sample data for the mockup: a demo wallet, the rival club in each direction, and a weekly leaderboard. None of it is real.
import { rng } from './lib.js';

// The player is the wallet's stake key, shown by its ADA Handle (display only), or a shortened stake key without one.
const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const fakeStake = seed => { const r = rng(seed); let s = 'stake1u'; for (let i = 0; i < 52; i++) s += B32[Math.floor(r() * 32)]; return s; };
export const shortStake = k => `${k.slice(0, 9)}…${k.slice(-4)}`;
export const who = p => p.handle ? '$' + p.handle : shortStake(p.stake);

export const WALLET = { handle: 'sidecar', stake: fakeStake(7), foxes: [1072, 3330, 5132, 4378, 2216] };

export const RIVALS = {
  harbor: { club: 'Dockside Kings', color: '#3b7bd6', corner: 'the corner store on Gull Street' },
  mill: { club: 'Ironworks Crows', color: '#5aa06a', corner: 'the loading yard on Kiln Street' },
  desert: { club: 'Mesa Vultures', color: '#c9a227', corner: 'the motel lot on Route 9' },
};

// weekly board: club standing, turf held, races and jobs
const CLUBS = ['Bad Fox MC', 'Dockside Kings', 'Ironworks Crows', 'Mesa Vultures', 'Night Shift', 'Gravel Saints', 'Low Tide', 'Copper Hounds'];
const NAMES = ['tankslapper', null, 'nightowl', 'kickstand', null, 'oilspot', 'redline', null, 'crosswind', 'gearjammer'];
export function leaderboard() {
  const r = rng(50), rows = NAMES.map((h, i) => ({ handle: h, stake: fakeStake(100 + i), club: CLUBS[(i * 3 + 1) % CLUBS.length], turf: 0, races: Math.floor(r() * 9), jobs: Math.floor(r() * 14) }));
  rows.forEach((p, i) => { p.turf = 11 - i + Math.floor(r() * 2); p.pts = p.turf * 120 + p.races * 45 + p.jobs * 30; });
  rows.sort((a, b) => b.pts - a.pts);
  const me = { handle: WALLET.handle, stake: WALLET.stake, club: 'Bad Fox MC', turf: 3, races: 2, jobs: 5, me: true }; me.pts = me.turf * 120 + me.races * 45 + me.jobs * 30;
  return { week: 'Week 50 · 7–13 Dec', top: rows.slice(0, 8).map((p, i) => ({ ...p, rank: i + 1 })), me: { ...me, rank: 23 } };
}
