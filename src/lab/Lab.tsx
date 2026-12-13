// /lab (preview deployments only): connect a wallet, read its foxes through /api/holdings, see them in 3D.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shortStakeKey } from '../chain/stake';
import { plain } from '../fox/compose';
import { connectWallet, listWallets, type WalletInfo } from '../wallet/cip30';
import { fetchHoldings } from '../wallet/holdings';
import { loadLibrary, type Library } from './library';

const FoxStage = lazy(() => import('./FoxStage'));

/** The seed prototype's demo wallet: nine foxes across both genders and most trait categories. */
const DEMO_FOXES = [1, 4804, 1165, 77, 2177, 3930, 5150, 2650, 911];
const NARROW = '(max-width: 600px)';

/** seven foxes on a wide screen, three on a phone */
function usePerPage() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow ? 3 : 7;
}

type Source = 'demo' | 'chain' | 'wallet';
interface Player {
  source: Source;
  /** the ADA Handle, else the shortened stake key, else 'Demo wallet' */
  name: string;
  stake: string | null;
  wallet: string | null;
  foxes: number[];
  note?: string;
}

const DEMO: Player = { source: 'demo', name: 'Demo wallet', stake: null, wallet: null, foxes: DEMO_FOXES };

const SOURCE_LABEL: Record<Source, string> = {
  demo: 'Demo wallet, no extension needed',
  chain: 'Read from the chain by stake key, through Demeter',
  wallet: "Read from this wallet's balance (the chain read failed)",
};

function WalletDialog({ onClose, onPlayer, attempt }: { onClose: () => void; onPlayer: (p: Player) => void; attempt: () => () => boolean }) {
  const [wallets, setWallets] = useState<WalletInfo[]>(() => listWallets());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // some extensions inject window.cardano a moment after the page loads
  useEffect(() => {
    const t = setTimeout(() => setWallets(listWallets()), 600);
    return () => clearTimeout(t);
  }, []);

  async function connect(w: WalletInfo) {
    setBusy(w.key);
    setError(null);
    const current = attempt(); // a later choice (another wallet, the demo, closing) makes this one stale
    try {
      const c = await connectWallet(w.key);
      if (!current()) return;
      try {
        const h = await fetchHoldings(c.stake);
        if (!current()) return;
        onPlayer({ source: 'chain', name: h.handle ?? shortStakeKey(c.stake), stake: c.stake, wallet: c.name, foxes: h.foxes });
      } catch (e) {
        if (!current()) return;
        onPlayer({
          source: 'wallet', name: shortStakeKey(c.stake), stake: c.stake, wallet: c.name, foxes: c.walletFoxes,
          note: e instanceof Error ? e.message : 'The chain read failed.',
        });
      }
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'The wallet refused the connection.');
    } finally {
      if (current()) setBusy(null);
    }
  }

  return (
    <div className="lab-dialog-backdrop" onClick={onClose}>
      <div className="lab-dialog" role="dialog" aria-modal="true" aria-labelledby="wallet-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="wallet-title">Connect a Cardano wallet</h2>
        <p className="muted">Read-only: we read which Bad Foxes your stake key holds. Nothing is signed or sent.</p>
        <div className="lab-wallets">
          {wallets.map((w) => (
            <button key={w.key} className="lab-wallet" disabled={!!busy} onClick={() => connect(w)}>
              {w.icon ? <img src={w.icon} alt="" width={24} height={24} /> : <span className="lab-wallet-dot" />}
              <span>{busy === w.key ? `${w.name} · waiting for approval…` : w.name}</span>
            </button>
          ))}
          {!wallets.length && <p className="muted">No Cardano wallet extension found in this browser (Eternl, Lace, Vespr, Typhon…).</p>}
          <button className="lab-wallet demo" disabled={!!busy} onClick={() => onPlayer(DEMO)}>
            <span className="lab-wallet-dot" />
            <span>Use the demo wallet ({DEMO_FOXES.length} foxes)</span>
          </button>
        </div>
        {error && <p className="lab-error" role="alert">{error}</p>}
        <button className="lab-link" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function TraitCard({ library, id, onClose }: { library: Library; id: number; onClose: () => void }) {
  const t = library.composer.traitsOf(id);
  return (
    <aside className="lab-traits" aria-label={`Traits of Bad Fox #${id}`}>
      <header>
        <h3>Bad Fox #{String(id).padStart(4, '0')}</h3>
        <button className="lab-link" onClick={onClose} aria-label="Close">×</button>
      </header>
      <dl>
        {Object.entries(t.values).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{plain(v)}</dd></div>
        ))}
      </dl>
    </aside>
  );
}

export default function Lab() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [dialog, setDialog] = useState(false);
  const [library, setLibrary] = useState<Library | null>(null);
  const [libError, setLibError] = useState(false);
  const [lod, setLod] = useState(false);
  const [pageIndex, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const perPage = usePerPage();
  const [load, setLoad] = useState<{ loaded: number; failed: number[] }>({ loaded: 0, failed: [] });

  useEffect(() => {
    loadLibrary().then(setLibrary, () => setLibError(true));
  }, []);

  const foxes = useMemo(() => player?.foxes ?? [], [player]);
  const pages = Math.max(1, Math.ceil(foxes.length / perPage));
  const page = Math.min(pageIndex, pages - 1);
  const shown = useMemo(() => foxes.slice(page * perPage, page * perPage + perPage), [foxes, page, perPage]);
  const onLoaded = useCallback((s: { loaded: number; failed: number[] }) => setLoad(s), []);

  // every wallet attempt gets a number; choosing anything (or closing the dialog) moves it on
  const attemptRef = useRef(0);
  const attempt = useCallback(() => {
    const n = ++attemptRef.current;
    return () => attemptRef.current === n;
  }, []);
  const closeDialog = () => {
    attemptRef.current++;
    setDialog(false);
  };
  const choose = (p: Player | null) => {
    attemptRef.current++;
    setPlayer(p);
    setPage(0);
    setSelected(null);
    setDialog(false);
  };

  return (
    <main className="lab">
      {library && shown.length > 0 && (
        <Suspense fallback={null}>
          <FoxStage library={library} ids={shown} lod={lod} selected={selected} onSelect={setSelected} onLoaded={onLoaded} />
        </Suspense>
      )}

      <header className="lab-bar">
        <div className="lab-title">
          <span className="lab-badge">Lab</span>
          <span className="muted">Preview only · not on badfoxmc.com · <a className="lab-link" href="/lab/art">Art direction</a></span>
        </div>
        {player ? (
          <div className="lab-player">
            <div>
              <strong title={player.stake ?? undefined}>{player.name}</strong>
              <span className="muted"> · {foxes.length} fox{foxes.length === 1 ? '' : 'es'}{player.wallet ? ` · ${player.wallet}` : ''}</span>
            </div>
            <button className="lab-button ghost" onClick={() => choose(null)}>Disconnect</button>
          </div>
        ) : (
          <button className="lab-button" onClick={() => setDialog(true)}>Connect wallet</button>
        )}
      </header>

      {!player && (
        <section className="lab-empty">
          <h1>Your foxes, built from their traits</h1>
          <p className="muted">Connect a Cardano wallet (read-only) or use the demo wallet. Each fox is composed live from its on-chain traits with the club's trait library.</p>
          <button className="lab-button" onClick={() => setDialog(true)}>Connect wallet</button>
        </section>
      )}

      {player && foxes.length === 0 && (
        <section className="lab-empty">
          <h1>No Bad Foxes here yet</h1>
          <p className="muted">This stake key holds no Bad Fox. The demo wallet shows the line-up.</p>
          <button className="lab-button" onClick={() => choose(DEMO)}>Use the demo wallet</button>
        </section>
      )}

      {libError && <p className="lab-error lab-float" role="alert">The trait library didn&apos;t load. Reload to try again.</p>}

      {player && (
        <footer className="lab-foot">
          <div className="lab-source">
            <span>{SOURCE_LABEL[player.source]}</span>
            {player.note && <span className="lab-note">{player.note}</span>}
            {foxes.length > 0 && (
              <span className="muted">
                {load.loaded}/{shown.length} composed{load.failed.length ? ` · failed: #${load.failed.join(', #')}` : ''} · drag to turn, click a fox for its traits
              </span>
            )}
          </div>
          {foxes.length > 0 && <div className="lab-controls">
            {pages > 1 && (
              <>
                <button className="lab-button ghost" disabled={page === 0} onClick={() => { setPage(page - 1); setSelected(null); }}>←</button>
                <span className="muted">{page * perPage + 1}–{Math.min(foxes.length, (page + 1) * perPage)} of {foxes.length}</span>
                <button className="lab-button ghost" disabled={page >= pages - 1} onClick={() => { setPage(page + 1); setSelected(null); }}>→</button>
              </>
            )}
            <label className="lab-toggle">
              <input type="checkbox" checked={lod} onChange={(e) => setLod(e.target.checked)} />
              <span>LOD parts</span>
            </label>
          </div>}
        </footer>
      )}

      {library && selected !== null && <TraitCard library={library} id={selected} onClose={() => setSelected(null)} />}
      {dialog && <WalletDialog onClose={closeDialog} onPlayer={choose} attempt={attempt} />}
    </main>
  );
}
