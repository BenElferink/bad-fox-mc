// The per-frame patch: writes the live numbers, bars, pins and the minimap into the markup `views.ts` drew. It only
// touches what changed (text and styles), never the structure, so focus and scroll stay where they are.
import { drawMinimap } from './minimap';
import type { HudState, Pin } from './state';
import { clamp, clubOf, crewLabel, crewState, mmss, rival, standings } from './state';

const setText = (el: Element | null, v: string): void => { if (el && el.textContent !== v) el.textContent = v; };
const setAttr = (el: Element | null, k: string, v: string): void => { if (el && el.getAttribute(k) !== v) el.setAttribute(k, v); };
const q = (root: ParentNode, key: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-hud="${key}"]`);
const all = (root: ParentNode, sel: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(sel)];

/** place a pin from projected stage pixels; off-screen pins stick to the nearest edge so you still see which way to go */
function placePin(el: HTMLElement | null, pin: Pin | undefined, w: number, h: number, edge: boolean, scale = 1): void {
  if (!el) return;
  if (!pin) { el.hidden = true; return; }
  let { x, y } = pin;
  const off = !pin.on;
  if (off && !edge) { el.hidden = true; return; }
  el.hidden = false;
  if (off) { x = clamp(x, 40, w - 40); y = clamp(y, 40, h - 120); }
  el.classList.toggle('off', off);
  el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${scale === 1 ? '' : ` scale(${scale.toFixed(3)})`}`;
}

export interface Built { mini: CanvasRenderingContext2D | null }
export const mountCanvases = (root: ParentNode): Built => ({ mini: root.querySelector<HTMLCanvasElement>('.ab-mini canvas')?.getContext('2d') ?? null });

/** `size`: the stage's size as the mount's ResizeObserver keeps it (no layout read here), and whether motion is off */
export function update(root: HTMLElement, s: HudState, built: Built | null, now: number, size: { w: number; h: number; still?: boolean }): void {
  const { w, h } = size, mine = clubOf(s, s.player.club), rv = rival(s);
  setText(q(root, 'speed'), String(Math.round(s.mounted ? s.speedKmh : 0)));
  const hp = q(root, 'hp');
  if (hp) { hp.style.width = `${clamp(s.hp, 0, 100)}%`; setAttr(hp.parentElement, 'aria-valuenow', String(Math.round(s.hp))); }
  setText(q(root, 'weapon'), s.weapon.label);
  for (const el of all(root, '[data-hud="clock"]')) setText(el, s.clock);
  setText(q(root, 'held'), String(standings(s).find((t) => t.key === s.player.club)?.n ?? 0));
  setText(q(root, 'dist'), String(Math.round(s.turf.distM)));
  for (const el of all(root, '[data-hud="attack-left"]')) setText(el, mmss(s.attack?.left ?? 0));

  // crew patches: the stitched health ring, and a grey-out when someone is down
  s.crew.forEach((u, i) => {
    const ring = root.querySelector<SVGElement>(`[data-ph="${i}"]`);
    if (ring) {
      ring.style.strokeDasharray = `${clamp(u.hp, 0, 100)} 100`;
      const pt = ring.closest('.pt');
      pt?.classList.toggle('down', u.down);
      setAttr(pt ?? null, 'aria-label', `${crewLabel(u)}, ${crewState(u)}, ${Math.round(clamp(u.hp, 0, 100))} percent health`);
    }
    setAttr(q(root, `crew-hp-${i}`)?.parentElement ?? null, 'aria-valuenow', String(Math.round(clamp(u.hp, 0, 100))));
    setText(q(root, `crew-state-${i}`), crewState(u));
    const bar = q(root, `crew-hp-${i}`); if (bar) bar.style.width = `${clamp(u.hp, 0, 100)}%`;
  });

  // pins in the world
  const m = s.markers;
  placePin(q(root, 'pin-objective'), m.objective, w, h, true);
  const flag = q(root, 'pin-flag');
  placePin(flag, m.flag, w, h, true);
  if (flag) {
    const arc = flag.querySelector<SVGElement>('[data-hud="arc"]');
    if (arc) arc.style.strokeDasharray = `${(clamp(s.turf.control, 0, 1) * 100).toFixed(1)} 100`;
    setText(q(flag, 'flag-phase'), s.phase === 'taken' ? 'Taken' : `${s.turf.inRing.crew} v ${s.turf.inRing.rival}`);
    setText(q(flag, 'flag-pct'), `${Math.round(s.turf.control * 100)}%`);
    flag.classList.toggle('won', s.phase === 'taken');
    setAttr(flag, 'aria-label', `Turf control ${Math.round(s.turf.control * 100)} percent, ${s.turf.inRing.crew} of yours against ${s.turf.inRing.rival}`);
  }
  const sign = q(root, 'pin-junction');
  if (sign) placePin(sign, m.junction, w, h, false, m.junction?.scale ?? 1);
  const heads = q(root, 'heads');
  if (heads) {
    if (heads.children.length !== m.heads.length) heads.innerHTML = m.heads.map((u) => `<i class="${u.team}"><u></u></i>`).join('');
    m.heads.forEach((u, i) => {
      const e = heads.children[i] as HTMLElement | undefined; if (!e) return;
      e.hidden = !u.on; e.style.transform = `translate(${u.x.toFixed(1)}px,${u.y.toFixed(1)}px)`;
      (e.firstElementChild as HTMLElement).style.width = `${clamp(u.hp, 0, 100)}%`; e.classList.toggle('ko', u.ko);
    });
  }

  // the chrome minimap
  if (built?.mini) drawMinimap(built.mini, s.minimap, { rival: rv.color, mine: mine.color, taken: s.phase === 'taken', forkNear: s.junction !== null, objective: s.phase !== 'taken' }, 440, 440, size.still ? 0 : now);
}
