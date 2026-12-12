import { useCallback, useEffect, useRef, useState } from 'react';
import { armFirstGesture, mutedBefore } from './gesture';
import type { Player } from './player';

type State = 'off' | 'loading' | 'on' | 'error';

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}

const SLOT = 'coming-soon';
const Ctor = typeof window === 'undefined' ? undefined : window.AudioContext ?? window.webkitAudioContext;

/**
 * The coming-soon page's sound switch. Nothing audio-related loads until the first click: the player, the manifest
 * and the track are fetched then. The AudioContext is created inside the click itself (iOS Safari only lets a context
 * start from a gesture), before any await.
 */
export default function SoundToggle() {
  const [state, setState] = useState<State>('off');
  const player = useRef<Player | null>(null);
  const busy = useRef(false);
  const [armed, setArmed] = useState(() => !!Ctor && !mutedBefore()); // a first tap anywhere will start the music
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => () => player.current?.stop(0.1), []);

  const start = useCallback(async () => {
    if (!Ctor || busy.current) return;
    busy.current = true;
    setState('loading');
    const ctx = new Ctor();
    void ctx.resume();
    try {
      const silent = ctx.createBufferSource(); // unlocks output on iOS
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(ctx.destination); silent.start();
      const { createPlayer } = await import('./player');
      const next = createPlayer(ctx);
      next.setMuted(false);
      await next.play(SLOT, { fade: 2.5 });
      player.current = next;
      setState('on');
    } catch {
      void ctx.close().catch(() => {});
      setState('error');
    } finally {
      busy.current = false;
    }
  }, []);

  const onClick = useCallback(() => {
    setArmed(false);
    const p = player.current;
    if (!p) return void start();
    p.setMuted(!p.muted);
    setState(p.muted ? 'off' : 'on');
  }, [start]);

  // The first click, tap or key press anywhere starts the music, unless the visitor turned it off before.
  useEffect(() => {
    if (!armed) return;
    const disarm = armFirstGesture(document, () => { setArmed(false); void start(); }, t => btn.current?.contains(t as Node) ?? false);
    return disarm;
  }, [armed, start]);

  if (!Ctor) return null;
  const on = state === 'on';
  return (
    <div className="sound">
      <button ref={btn} type="button" className={`sound-btn ${state}`} aria-pressed={on} aria-busy={state === 'loading'} onClick={onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 9.5v5h3.6L11.5 19V5L6.6 9.5H3Z" />
          {on ? <path className="wave" d="M14.5 8.5a5 5 0 0 1 0 7M17 6a8.5 8.5 0 0 1 0 12" /> : <path className="wave" d="m15 9.5 5 5m0-5-5 5" />}
        </svg>
        <span>Sound</span>
        <i className="state" aria-hidden="true">{state === 'loading' ? '…' : on ? 'On' : 'Off'}</i>
      </button>
      <span className="sr-only" role="status">
        {state === 'loading' ? 'Loading the music' : on ? 'Music on' : state === 'error' ? 'The music could not load' : 'Music off'}
      </span>
      <span className={`sound-hint${armed && state === 'off' ? '' : ' gone'}`} aria-hidden="true"><span className="tap">Click</span><span className="touch">Tap</span> anywhere for sound</span>
      {state === 'error' && <span className="sound-err" aria-hidden="true">Couldn’t load the music. Tap to retry.</span>}
    </div>
  );
}
