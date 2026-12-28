// The rider's states: on foot, hopping on, riding, hopping off, bailing, thrown, down and getting up. A pure step: it
// reads what is true this frame and says what to start; session.ts does it. Timed only where nothing else can tell it
// that a thing has finished.
import type { Verdict } from './crash';

export type RiderMode =
  | 'foot'
  /** walking to the bike's side */
  | 'approach'
  | 'mounting'
  | 'riding'
  /** asked to get off while rolling: the bike brakes first */
  | 'stopping'
  | 'dismounting'
  /** in the air: off the bike, or knocked off its feet */
  | 'thrown'
  /** on the ground: the knockdown plays while the fox slides to a stop */
  | 'down'
  | 'rising';

export type Face = 'back' | 'front';
export interface RiderState {
  mode: RiderMode;
  /** seconds in this mode */
  t: number;
  /** which side the fox landed on */
  face: Face;
  /** seconds since it sat down: a hit in the first moment does not throw it */
  seated: number;
}
export const ON_FOOT: RiderState = { mode: 'foot', t: 0, face: 'back', seated: 0 };

export interface RiderSense {
  /** the hop button: pressed this frame, and for how long it has been held */
  hop: boolean;
  hopHeld: number;
  throttle: number;
  /** a menu has the controls */
  away: boolean;
  /** the bike's speed, m/s */
  speed: number;
  /** a bike is close enough to get on */
  near: boolean;
  /** the walk to the bike has arrived, or cannot */
  arrived: boolean;
  blocked: boolean;
  /** the animation this mode waits for has ended, or could not play */
  done: boolean;
  failed: boolean;
  verdict: Verdict;
  /** something hit the fox on foot hard enough to knock it down */
  struck: boolean;
  /** the thrown fox has touched the ground, which side is up, and that it has stopped */
  grounded: boolean;
  faceDown: boolean;
  atRest: boolean;
  /** the bike or the fox is in water it cannot get out of, or the player asked to be put back on the road */
  lost: boolean;
}

export type RiderEffect =
  | { type: 'approach' }
  | { type: 'mount' }
  | { type: 'dismount' }
  /** off the bike, thrown by a hit or jumping by choice */
  | { type: 'throw'; chosen: boolean }
  /** knocked off its feet */
  | { type: 'struck' }
  | { type: 'knockdown'; face: Face }
  | { type: 'getup'; face: Face }
  | { type: 'foot' }
  /** back to the last safe spot: still riding, or beside the bike */
  | { type: 'recover' };

/** slow enough to step off */
export const STEP_OFF = 1.2;
/** faster than this, holding the hop button jumps off */
export const JUMP_OFF = 4;
/** no hop on, hop off or getting up takes this long, seconds: one that never answers has failed */
const LONGEST_WAIT = 6;
const HOLD = 0.45, GRACE = 0.6, GIVE_UP_WALK = 5, LONGEST_FLIGHT = 5, SHORTEST_DOWN = 0.9, LONGEST_DOWN = 4;

export function stepRider(s: RiderState, i: RiderSense, dt: number): { state: RiderState; effects: RiderEffect[] } {
  const t = s.t + dt, stay = { state: { ...s, t }, effects: [] as RiderEffect[] };
  const go = (mode: RiderMode, ...effects: RiderEffect[]) => ({ state: { ...s, mode, t: 0 }, effects });
  // mid-hop the animation has the fox: it can wait a second
  if (i.lost && s.mode !== 'mounting' && s.mode !== 'dismounting') {
    return driving(s.mode) ? { state: { ...s, t, mode: 'riding' }, effects: [{ type: 'recover' }] } : go('foot', { type: 'recover' });
  }

  switch (s.mode) {
    case 'foot':
      if (i.struck) return go('thrown', { type: 'struck' });
      return i.hop && i.near ? go('approach', { type: 'approach' }) : stay;
    case 'approach':
      if (i.struck) return go('thrown', { type: 'struck' });
      if (i.arrived) return go('mounting', { type: 'mount' });
      return i.blocked || i.hop || t > GIVE_UP_WALK ? go('foot', { type: 'foot' }) : stay;
    case 'mounting':
      if (i.failed || t > LONGEST_WAIT) return go('foot', { type: 'foot' });
      return i.done ? { state: { ...s, mode: 'riding', t: 0, seated: 0 }, effects: [] } : stay;
    case 'riding':
    case 'stopping': {
      const seated = s.seated + dt, here = { state: { ...s, t, seated }, effects: [] as RiderEffect[] };
      if (i.verdict === 'thrown' && seated > GRACE) return go('thrown', { type: 'throw', chosen: false });
      if (i.hopHeld > HOLD && Math.abs(i.speed) > JUMP_OFF) return go('thrown', { type: 'throw', chosen: true });
      if (s.mode === 'riding') {
        if (!i.hop) return here;
        return Math.abs(i.speed) <= STEP_OFF ? go('dismounting', { type: 'dismount' }) : { state: { ...here.state, mode: 'stopping', t: 0 }, effects: [] };
      }
      // the throttle, or the button again, changes your mind; behind a menu it rolls on
      if (i.throttle > 0.3 || i.hop || i.away) return { state: { ...here.state, mode: 'riding', t: 0 }, effects: [] };
      return Math.abs(i.speed) <= STEP_OFF ? go('dismounting', { type: 'dismount' }) : here;
    }
    case 'dismounting':
      return i.done || i.failed || t > LONGEST_WAIT ? go('foot', { type: 'foot' }) : stay;
    case 'thrown': {
      if (!i.grounded && t < LONGEST_FLIGHT) return stay;
      const face: Face = i.faceDown ? 'front' : 'back';
      return { state: { ...s, mode: 'down', t: 0, face }, effects: [{ type: 'knockdown', face }] };
    }
    case 'down':
      return (i.atRest && t > SHORTEST_DOWN) || t > LONGEST_DOWN ? go('rising', { type: 'getup', face: s.face }) : stay;
    case 'rising':
      return i.done || i.failed || t > LONGEST_WAIT ? go('foot', { type: 'foot' }) : stay;
  }
}

/** the rider is on the bike and its hands are on the bars */
export const driving = (m: RiderMode) => m === 'riding' || m === 'stopping';
