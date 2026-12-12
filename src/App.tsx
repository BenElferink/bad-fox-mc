import { Component, lazy, Suspense, useCallback, useRef, useState, type ReactNode } from 'react';

import SoundToggle from './audio/SoundToggle';

const BadgeCanvas = lazy(() => import('./badge/BadgeCanvas'));

const X_URL = 'https://x.com/BadFoxMC';
const DISCORD_URL = 'https://discord.gg/bad-fox-motorcycle-club-951826641695432734';

function canUse3D() {
  if (new URLSearchParams(location.search).has('static')) return false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

class Fallback extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function StaticBadge() {
  return (
    <img
      className="static-badge"
      src="/brand/bfmc-badge-1200.webp"
      srcSet="/brand/bfmc-badge-1200.webp 1200w, /brand/bfmc-badge-1600.webp 1600w"
      sizes="(max-width: 700px) 96vw, 70vw"
      alt="The Bad Fox MC badge: a chrome-winged fox head over a ribbon reading BAD FOX MC"
    />
  );
}

export default function App() {
  const [mode, setMode] = useState<'live' | 'static'>(() => (canUse3D() ? 'live' : 'static'));
  const [ready, setReady] = useState(false);
  const [revealed, setRevealed] = useState(mode === 'static');
  const stage = useRef<HTMLDivElement>(null);
  const toStatic = useCallback(() => { setMode('static'); setRevealed(true); }, []);
  const onReady = useCallback(() => setReady(true), []);
  const onAssembled = useCallback(() => setRevealed(true), []);

  return (
    <main className={`page ${mode} ${ready ? 'ready' : ''} ${revealed ? 'revealed' : ''}`}>
      <div className="backdrop" aria-hidden="true"><div className="rays" /></div>
      {mode === 'live' && (
        <Fallback onError={toStatic}>
          <Suspense fallback={null}>
            <BadgeCanvas stage={stage} onReady={onReady} onAssembled={onAssembled} onError={toStatic} />
          </Suspense>
        </Fallback>
      )}
      <div className="stage" ref={stage}>
        {mode === 'static' ? <StaticBadge /> : <span className="sr-only">The Bad Fox MC badge, a chrome-winged fox head, in 3D</span>}
      </div>
      <section className="copy">
        <h1 className="sr-only">Bad Fox Motorcycle Club</h1>
        <p className="eyebrow">Turf Wars <i>·</i> Cardano</p>
        <h2 className="coming"><span>Coming soon</span></h2>
        <p className="tagline">
          <span>Turf fights, crew jobs and street races.</span> <span>Ride with the club or solo, right in your browser.</span>
        </p>
        <nav className="links" aria-label="Bad Fox MC on social media">
          <a href={X_URL} target="_blank" rel="noopener">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23 22h-6.2l-4.8-6.3L6.4 22H3.3l7.3-8.3L1 2h6.3l4.4 5.8L18.9 2Zm-1.1 18h1.7L6.3 3.9H4.5L17.8 20Z" /></svg>
            <span>@BadFoxMC</span>
          </a>
          <a href={DISCORD_URL} target="_blank" rel="noopener">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.8 19.8 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" /></svg>
            <span>Discord</span>
          </a>
        </nav>
        <SoundToggle />
      </section>
      {mode === 'live' && (
        <footer className="foot" aria-hidden="true">
          <span>Drag to turn · tap to rev</span>
        </footer>
      )}
    </main>
  );
}
