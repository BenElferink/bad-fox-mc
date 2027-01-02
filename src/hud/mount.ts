// The one mount function (#30). `mountHud(parent, { state, … })` draws the Club Burner HUD over the game canvas and
// returns a handle: call `setState` with the game's HudState every frame, and listen to `onCommand` / `onControl`.
// The HUD owns its own screens (Burner apps, pause) and the prompt glyphs; the game owns the bike.
import './hud.css';
import { applyIntent, isCompact, isRoad, keyIntent, modeFor, padIntents, recoverEvents, stepFocus, type Intent } from './nav';
import { mountCanvases, update, type Built } from './update';
import { render, LABEL } from './views';
import type { Direction, HudState, InputMode, Screen } from './state';
import { roadScreen } from './state';
import { structureKey } from './struct';
import { createHeld } from './held';
import { mapGeometry } from './art';
import { PAN_UNITS_H, panWindow, viewBoxOf } from './mapview';

export type HudCommand =
  | { type: 'branch'; dir: Direction }
  | { type: 'route'; turf: string }
  | { type: 'rally' }
  | { type: 'fox'; n: number }
  | { type: 'bike'; index: number }
  | { type: 'ride-out' }
  | { type: 'resume' }
  | { type: 'controls' }
  | { type: 'settings' }
  | { type: 'leave' };

/** touch controls feed the bike: held (l, r, gas, brake), latched (boost: a tap turns it on, the next turns it off, so one thumb can keep the throttle down) or tapped (swing, hop) */
export type HudControl = { control: 'l' | 'r' | 'gas' | 'brake' | 'boost'; down: boolean } | { tap: 'swing' | 'hop' | 'recover' } | { menu: boolean };

export interface HudOptions {
  state: HudState;
  /** a fixed screen, or 'auto' to follow the game (riding, fork, fight, attack) */
  screen?: Screen | 'auto';
  input?: InputMode;
  /** a fox portrait for a token number: an image URL, rendered by the engine from the trait files */
  portrait?: (n: number) => Promise<string> | string;
  onCommand?: (c: HudCommand) => void;
  onControl?: (c: HudControl) => void;
  /** the screen changed because the player opened or closed something */
  onScreen?: (s: Screen) => void;
  /** read a real gamepad for menus and prompts (default true) */
  gamepad?: boolean;
  /** how long the district rocker shows on the way in, ms (default 3600) */
  enterMs?: number;
  /** true once the player can see the game (the rocker's clock starts then; default: at once) */
  visible?: () => boolean;
}

export interface HudHandle {
  readonly el: HTMLElement;
  readonly screen: Screen;
  setState(s: HudState): void;
  setScreen(s: Screen | 'auto'): void;
  setInput(i: InputMode): void;
  /** the ride started listening after the HUD had spoken: send the menu state, a held boost and held controls again */
  resend(): void;
  destroy(): void;
}

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function mountHud(parent: HTMLElement, opts: HudOptions): HudHandle {
  const root = document.createElement('div');
  root.className = 'hud';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Game HUD');
  const live = document.createElement('div');
  live.className = 'hud-live'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  const stage = document.createElement('div');
  stage.className = 'hud-stage';
  root.append(stage, live);
  parent.append(root);

  let state = opts.state, input: InputMode = opts.input ?? 'kb', forced: Screen | 'auto' = opts.screen ?? 'auto';
  let overlay: Screen | null = null, compact = false, built: Built | null = null, key = '', shown: Screen | null = null;
  let enterAt = 0, enterDistrict = '', raf = 0, destroyed = false, chosen: Direction | null = null, forkSeen = '', pendingMode: InputMode | null = null;
  const size = { w: 0, h: 0, still: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches };
  const held = createHeld((c) => opts.onControl?.(c));
  const enterMs = opts.enterMs ?? 3600;

  const current = (): Screen => overlay ?? (forced !== 'auto' ? forced : roadScreen(state));
  const emit = (c: HudCommand): void => opts.onCommand?.(c);

  function fillPortraits(): void {
    if (!opts.portrait) return;
    stage.querySelectorAll<HTMLImageElement>('img[data-fox]:not([src])').forEach((img) => {
      Promise.resolve(opts.portrait!(Number(img.dataset.fox))).then((u) => { if (u && !destroyed) img.src = u; }).catch(() => {});
    });
  }

  function syncBoost(): void {
    const b = stage.querySelector<HTMLElement>('[data-toggle="boost"]');
    if (!b) return;
    b.classList.toggle('on', held.boost);
    b.setAttribute('aria-pressed', String(held.boost));
  }

  /** the ride keeps listening under a menu, so it is told when one is open (and on mount, and on dispose) */
  const syncMenu = (screen: Screen): void => held.setMenu(!isRoad(screen));
  /** lets go of every held control (a tab that is hidden, a HUD that is taken down), the gas first of all */
  function releaseAll(): void {
    held.releaseAll();
    stage.querySelectorAll('[data-touch].on').forEach((b) => b.classList.remove('on'));
    syncBoost();
  }

  function draw(): void {
    const screen = current();
    syncMenu(screen);
    const keep = focusKey();
    // one choice per fork: a new fork (or none) starts over, a redraw does not
    const fk = state.junction ? state.junction.branches.map((x) => x.dir + x.to).join(',') : '';
    if (fk !== forkSeen) { forkSeen = fk; chosen = null; }
    stage.innerHTML = render(screen, state, { input, compact });
    root.className = `hud s-${screen} in-${input}${compact ? ' compact' : ''}${isRoad(screen) ? '' : ' overlay'}${chosen && screen === 'junction' ? ' chosen' : ''}`;
    root.dataset.screen = screen;
    built = mountCanvases(stage);
    key = structureKey(state, screen);
    fillPortraits();
    syncBoost();
    for (const c of held.held()) stage.querySelector(`[data-touch="${c}"]`)?.classList.add('on');
    if (chosen && screen === 'junction') stage.querySelector(`[data-branch="${chosen}"]`)?.classList.add('picked');
    if (screen !== 'map') mapAt = null;
    wireMap(screen);
    if (shown === screen && keep) restoreFocus(keep);
    if (shown !== screen) {
      live.textContent = LABEL[screen];
      // overlays take focus (and keep it inside); the road never steals it from the game
      if (!isRoad(screen)) queueMicrotask(() => (stage.querySelector<HTMLElement>('[data-autofocus], .dock button.on, .menu button.on, .app button, .b-cut button') ?? stage.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true }));
      else if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
      shown = screen;
      opts.onScreen?.(screen);
    }
    syncEnter(true);
    update(stage, state, built, performance.now(), size);
  }

  // ---------- the desktop map: a window on the county, centred on the player, dragged or panned ----------
  let mapAt: [number, number] | null = null, mapWrap: HTMLElement | null = null;
  function fitMap(): void {
    const svg = mapWrap?.querySelector('svg');
    if (!mapWrap || !svg) return;
    const G = mapGeometry(state), r = mapWrap.getBoundingClientRect();
    mapAt ??= G.here;
    const w = panWindow(mapAt, r.width / Math.max(1, r.height), G.box);
    mapAt = [w.cx, w.cy];
    svg.setAttribute('viewBox', viewBoxOf(w));
    // a label whose pin is outside the window is not drawn (it would only run into the edge)
    svg.querySelectorAll<SVGTextElement>('.tl').forEach((t) => {
      const m = /translate\(([-\d.]+)[ ,]([-\d.]+)\)/.exec(t.parentElement?.getAttribute('transform') ?? '');
      const x = m ? Number(m[1]) : w.cx, y = m ? Number(m[2]) : w.cy;
      t.style.visibility = x < w.x + 6 || x > w.x + w.w - 6 || y < w.y + 6 || y > w.y + w.h - 6 ? 'hidden' : '';
    });
  }
  function panMap(dx: number, dy: number): void {
    if (!mapWrap || !mapAt) return;
    mapAt = [mapAt[0] + dx, mapAt[1] + dy];
    fitMap();
  }
  function wireMap(screen: Screen): void {
    mapWrap = screen === 'map' && !compact ? stage.querySelector<HTMLElement>('.mapwrap') : null;
    if (!mapWrap) return;
    const el = mapWrap;
    el.tabIndex = 0;
    el.setAttribute('aria-label', 'County map. Drag or use the arrow keys to look around');
    fitMap();
    let from: { x: number; y: number; id: number } | null = null, moved = false;
    const unit = (): number => PAN_UNITS_H / Math.max(1, el.getBoundingClientRect().height);
    el.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY, id: e.pointerId }; moved = false; });
    el.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; el.setPointerCapture(e.pointerId); el.classList.add('drag'); }
      from = { x: e.clientX, y: e.clientY, id: e.pointerId };
      panMap(-dx * unit(), -dy * unit());
    });
    const end = (): void => { from = null; el.classList.remove('drag'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    // a drag that ends on a node must not route there
    el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const d: Record<string, [number, number]> = { ArrowLeft: [-48, 0], ArrowRight: [48, 0], ArrowUp: [0, -48], ArrowDown: [0, 48] };
      const v = d[e.key];
      if (!v) return;
      e.preventDefault(); e.stopPropagation();
      panMap(v[0], v[1]);
    });
  }

  /** a re-draw (a bike was picked, a fox changed) must not drop the player's place on the screen */
  function focusKey(): string | null {
    const a = document.activeElement;
    if (!(a instanceof HTMLElement || a instanceof SVGElement) || !stage.contains(a)) return null;
    const q = (v: string): string => v.replace(/["\\]/g, '\\$&');
    for (const k of ['go', 'cmd', 'chip', 'branch']) {
      const v = a.dataset[k];
      if (v !== undefined) return `[data-${k}="${q(v)}"]${a.dataset.i !== undefined ? `[data-i="${q(a.dataset.i)}"]` : ''}${a.dataset.n !== undefined ? `[data-n="${q(a.dataset.n)}"]` : ''}${a.dataset.turf !== undefined ? `[data-turf="${q(a.dataset.turf)}"]` : ''}`;
    }
    return null;
  }
  function restoreFocus(sel: string): void { stage.querySelector<HTMLElement | SVGElement>(sel)?.focus({ preventScroll: true }); }

  /** `fresh`: the rocker was just drawn, so its animation starts now and is put back by the time already gone (once,
   *  never per frame: the delay adds to the time the animation has really run) */
  function syncEnter(fresh = false): void {
    const el = stage.querySelector<HTMLElement>('[data-hud="enter"]');
    if (!el) return;
    // (enterAt 0: the player cannot see the game yet, so the clock has not started)
    const t = performance.now() - enterAt, on = enterAt > 0 && t < enterMs && current() !== 'pause';
    if (el.hidden === on) el.hidden = !on;
    if (on && fresh) (el.firstElementChild as HTMLElement | null)?.style.setProperty('animation-delay', `-${Math.round(t)}ms`);
  }

  function go(next: Screen | null): void {
    overlay = next !== null && !isRoad(next) ? next : null;
    if (next !== null && isRoad(next)) forced = next;
    draw();
  }

  function apply(i: Intent): void {
    if (i.t === 'branch') { choose(i.dir); return; }
    if (i.t === 'focus') { moveFocus(i.delta); return; }
    if (i.t === 'rally') { emit({ type: 'rally' }); return; }
    if (i.t === 'recover') { recover(); return; }
    const next = applyIntent(current(), i);
    if (next === undefined) return;
    go(next);
  }

  /** "Back on the road": the button, Enter on it, the pad's bottom button and Backspace all come here */
  function recover(): void {
    go(null);
    // go(null) has already sent { menu: false } when the road is showing; if it could not (a staged screen), send it here, then the tap
    for (const ev of recoverEvents(held.menu === true)) { if ('menu' in ev) held.setMenu(false); else opts.onControl?.(ev); }
  }

  function choose(dir: Direction): void {
    if (current() !== 'junction' || chosen) return;
    chosen = dir;
    stage.querySelector(`[data-branch="${dir}"]`)?.classList.add('picked');
    root.classList.add('chosen');
    emit({ type: 'branch', dir });
  }

  /** what a menu's focus steps through: its buttons and the map's turfs, the ones that are showing */
  const focusables = (): HTMLElement[] => [...stage.querySelectorAll<HTMLElement>('.burner:not(.peek) button, .b-cut button, .burner:not(.peek) [role="button"][tabindex]')].filter((b) => !b.hidden && (b.getClientRects().length > 0 || b.closest('svg') !== null));
  function moveFocus(delta: 1 | -1): void {
    const items = focusables();
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[stepFocus(i, delta, items.length)]?.focus();
  }

  function setInput(i: InputMode): void {
    pendingMode = null;
    if (i === input) return;
    input = i; draw();
  }
  /** the prompts change to the device just used, but only once its press is over: a redraw between a press and its click would lose the click */
  const modeAfter = (i: InputMode): void => { pendingMode = i !== input ? i : null; };
  const settleMode = (): void => { if (!destroyed && pendingMode) setInput(pendingMode); };
  /** (a key's click comes on its release, after the window's listeners: wait a moment) */
  const laterMode = (): void => { if (pendingMode) setTimeout(settleMode, 60); };

  // ---------- events ----------
  const onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLElement && e.target.closest('input,select,textarea')) return;
    if (e.key === 'Tab' && !isRoad(current())) { trapTab(e); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    modeAfter(modeFor('key'));
    // Enter and Space press a map turf (an SVG element, which does not turn them into a click by itself)
    const svgBtn = e.target instanceof Element && e.target.closest('svg [role="button"]');
    if (svgBtn && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (!e.repeat) svgBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
    const intent = keyIntent(e.key, current(), e.repeat, e.code);
    if (!intent) return;
    // Enter and Space on a focused control belong to that control
    e.preventDefault();
    apply(intent);
  };
  function trapTab(e: KeyboardEvent): void {
    const items = focusables();
    if (!items.length) return;
    const first = items[0]!, last = items[items.length - 1]!, a = document.activeElement;
    if (e.shiftKey && (a === first || !items.includes(a as HTMLElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !items.includes(a as HTMLElement))) { e.preventDefault(); first.focus(); }
  }

  /** a click on whatever has focus: HTML elements have `click()`, SVG ones do not */
  const press = (el: Element | null): void => { if (el instanceof HTMLElement) el.click(); else el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); };

  const onClick = (e: MouseEvent): void => {
    const t = e.target as HTMLElement;
    const go_ = t.closest<HTMLElement>('[data-go]');
    if (go_) { go(go_.dataset.go as Screen); return; }
    const br = t.closest<HTMLElement>('[data-branch]');
    if (br) { choose(br.dataset.branch as Direction); return; }
    const chip = t.closest<HTMLElement>('[data-chip]');
    if (chip) { chip.parentElement?.querySelectorAll('button').forEach((b) => { const on = b === chip; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); return; }
    const cmd = t.closest<HTMLElement>('[data-cmd]');
    if (!cmd) return;
    const d = cmd.dataset;
    switch (d.cmd) {
      case 'route': emit({ type: 'route', turf: d.turf ?? '' }); break;
      case 'rally': emit({ type: 'rally' }); break;
      case 'fox': emit({ type: 'fox', n: Number(d.n) }); break;
      case 'bike': emit({ type: 'bike', index: Number(d.i) }); break;
      case 'ride-out': emit({ type: 'ride-out' }); go(null); break;
      case 'resume': emit({ type: 'resume' }); go(null); break;
      // Enter on the focused button and the gamepad's bottom button both arrive here as a click, so one path covers all three
      case 'recover': recover(); break;
      case 'controls': emit({ type: 'controls' }); break;
      case 'settings': emit({ type: 'settings' }); break;
      case 'leave': emit({ type: 'leave' }); break;
    }
  };

  /** a finger (or pen, or mouse button) goes down on a touch control or comes up: tracked per pointer (`held.ts`), so a redraw under
   *  the finger, a second thumb on the same control or a cancelled touch can never leave one held */
  const holdDown = (e: PointerEvent): void => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-touch]');
    if (!t) return;
    e.preventDefault();
    try { t.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    held.press(e.pointerId, t.dataset.touch as 'l' | 'r' | 'gas' | 'brake');
    t.classList.add('on');
  };
  const holdUp = (e: PointerEvent): void => {
    const c = held.release(e.pointerId);
    if (c) stage.querySelector(`[data-touch="${c}"]`)?.classList.remove('on');
    // the press is over (and its click, a moment later): now the prompts may change
    laterMode();
  };
  /** buttons a second finger may press while a thumb holds the gas: browsers send no click for it, so they act on the press, like the taps */
  let swallowClickUntil = 0;
  const onDown = (e: PointerEvent): void => {
    holdDown(e);
    if (e.pointerType === 'touch') modeAfter(modeFor('pointer-touch'));
    const tgt = e.target as HTMLElement;
    const tap = tgt.closest<HTMLElement>('[data-tap]');
    if (tap) { e.preventDefault(); opts.onControl?.({ tap: tap.dataset.tap as 'swing' | 'hop' }); }
    if (tgt.closest('[data-toggle="boost"]')) {
      e.preventDefault();
      held.toggleBoost();
      syncBoost();
    }
    const open = tgt.closest<HTMLElement>('.a-tphone, .a-answer');
    if (open?.dataset.go) { e.preventDefault(); swallowClickUntil = performance.now() + 400; go(open.dataset.go as Screen); }
  };

  // (only the click of the press that already acted is swallowed)
  stage.addEventListener('click', (e) => { if (performance.now() < swallowClickUntil) { swallowClickUntil = 0; e.preventDefault(); return; } onClick(e); });
  stage.addEventListener('pointerdown', onDown);
  // (on the window, so the end of a touch counts wherever it ends, and a HUD redrawn under the finger still hears it)
  for (const n of ['pointerup', 'pointercancel'] as const) addEventListener(n, holdUp, true);
  addEventListener('keydown', onKey);
  addEventListener('keyup', laterMode);
  const onHide = (): void => releaseAll();
  const onVisible = (): void => { if (document.hidden) releaseAll(); };
  addEventListener('blur', onHide);
  document.addEventListener('visibilitychange', onVisible);

  // phone landscape = a compact stage, decided by the HUD's own size (not the window: it may sit in a frame); the size is kept for `update`
  const ro = new ResizeObserver(() => {
    size.w = root.clientWidth; size.h = root.clientHeight;
    const c = isCompact(size.w, size.h);
    if (c !== compact) { compact = c; draw(); }
  });
  ro.observe(root);

  // a real gamepad: menus, prompts and the Burner (the bike's own controls are the game's)
  let padPrev: boolean[] = [], padAxes: [number, number] = [0, 0];
  /** the right stick pans the map at this many map units per second at full tilt, whatever the frame rate */
  const PAN_SPEED = 540;
  let padAt = 0;
  function pollPad(): void {
    const nowMs = performance.now(), dt = padAt ? Math.min(0.1, (nowMs - padAt) / 1000) : 0;
    padAt = nowMs;
    // (the same pad the ride reads: a full standard one, else the first there is)
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g);
    const p = pads.find((g) => g.connected && g.buttons.length > 11) ?? pads[0];
    if (!p) return;
    if (current() === 'map' && mapWrap) { const sx = p.axes[2] ?? 0, sy = p.axes[3] ?? 0; if (Math.abs(sx) > 0.2 || Math.abs(sy) > 0.2) panMap(sx * PAN_SPEED * dt, sy * PAN_SPEED * dt); }
    const now = p.buttons.map((b) => b.pressed), axes: [number, number] = [p.axes[0] ?? 0, p.axes[1] ?? 0];
    // (a fresh press only: a button held down is not news)
    const fresh = now.some((b, i) => b && !padPrev[i]);
    const intents = padIntents(padPrev, now, axes, current(), padAxes);
    const south = !!now[0] && !padPrev[0];
    padPrev = now; padAxes = axes;
    for (const i of intents) apply(i);
    // the bottom button presses whatever has focus in a menu
    if (south && !isRoad(current())) press(document.activeElement);
    if (fresh) { modeAfter(modeFor('pad')); settleMode(); }
  }

  const frame = (t: number): void => {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    if (opts.gamepad !== false) pollPad();
    if (enterAt === 0 && (opts.visible?.() ?? true)) { enterAt = performance.now(); syncEnter(true); }
    syncEnter();
    update(stage, state, built, t, size);
  };

  enterDistrict = state.district.key;
  size.w = root.clientWidth; size.h = root.clientHeight;
  compact = isCompact(size.w, size.h);
  draw();
  raf = requestAnimationFrame(frame);

  return {
    el: root,
    get screen() { return current(); },
    setState(s) {
      state = s;
      if (s.district.key !== enterDistrict) { enterDistrict = s.district.key; enterAt = 0; }
      // a junction or an attack that ends while it is showing, or a changed structure, redraws; numbers just patch
      if (current() !== shown || structureKey(s, current()) !== key) draw();
    },
    setScreen(s) { overlay = null; forced = s; draw(); },
    setInput,
    resend: () => held.resend(),
    destroy() {
      destroyed = true; releaseAll(); held.setMenu(false); cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('keydown', onKey);
      for (const n of ['pointerup', 'pointercancel'] as const) removeEventListener(n, holdUp, true);
      removeEventListener('blur', onHide); document.removeEventListener('visibilitychange', onVisible); removeEventListener('keyup', laterMode);
      root.remove();
    },
  };
}
