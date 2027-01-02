// The ten screens of the Club Burner direction as markup. Each view is a pure function of the state and the input
// mode, so it renders to a string and a test can read it. Live numbers carry `data-hud="…"` hooks that `update.ts`
// patches every frame, so nothing re-renders (and no focus is lost) while you ride.
import { APPS, countySVG, mapGeometry, icon, ICON, patch, rocker, wings } from './art';
import { panWindow, viewBoxOf } from './mapview';
import { ACTIONS, esc, glyph, prompt } from './input';
import type { ActionId } from './input';
import type { Branch, Direction, HudState, InputMode, Note, Screen } from './state';
import { clubOf, crewLabel, crewState, fill, mmss, nodeName, pad4, rival, standings } from './state';

export interface Ctx { input: InputMode; /** a landscape phone: the Burner is the whole screen */ compact: boolean }
const ADA = '₳';
const KEY_FOR: Record<Direction, ActionId> = { left: 'left', right: 'right', straight: 'straight', back: 'turnback' };

// ---------- the ride frame: everything that stays on screen while you move ----------
function frame(s: HudState, c: Ctx, { peek = true }: { peek?: boolean } = {}): string {
  return `${enterRocker(s)}
    <div class="ab-mini" aria-label="Minimap">${wings()}<div class="bezel"><canvas width="440" height="440" aria-hidden="true"></canvas></div><div class="medal" role="status" aria-label="Turfs held"><b data-hud="held"></b><span>TURF</span></div></div>
    <ul class="b-crew" aria-label="Your crew">${s.crew.map((u, i) => `<li>${patch(u.n, i, `<b>${u.you ? 'YOU' : esc(pad4(u.n))}</b>${u.kind === 'prospect' ? '<em>PROSPECT</em>' : ''}`, `${crewLabel(u)}, ${crewState(u)}`)}</li>`).join('')}</ul>
    <div class="ab-strip" role="group" aria-label="Your bike">
      <div class="a-spd"><b data-hud="speed">0</b><span>km/h</span></div>
      <div class="a-hp" role="progressbar" aria-label="Health" aria-valuemin="0" aria-valuemax="100"><i data-hud="hp"></i></div>
      <div class="a-meta"><span class="wpn" data-hud="weapon"></span></div>
    </div>
    ${peek ? `<button class="a-peek no-touch" data-go="burner" aria-label="Open the Burner">${phone('home', s, c, '<div class="ph-lock"><b data-hud="clock">' + esc(s.clock) + '</b></div>', 'peek')}<span class="a-pk">${prompt('phone', c.input, 'Burner')}</span></button>` : ''}
    <div class="ab-hints no-touch">${prompt('map', c.input)}${prompt('jobs', c.input)}${prompt('crew', c.input)}</div>
    ${touchPads()}`;
}

/** the district rocker, only on the way in; the controller adds it for a few seconds after you enter a district */
function enterRocker(s: HudState): string {
  const owner = `${(s.phase === 'taken' ? clubOf(s, s.player.club).short : rival(s).name).toUpperCase()} TURF`;
  return `<div class="ab-enter" data-hud="enter" role="status" hidden><div>${rocker(s.district.name.toUpperCase(), { w: 440, cls: 'top' })}<span>${esc(owner)}</span></div></div>`;
}

function touchPads(): string {
  const b = (attr: string, label: string, d: string) => `<button class="tbtn" ${attr} aria-label="${label}">${icon(d)}</button>`;
  return `<div class="touch a-touch">
    <div class="a-steer">${b('data-touch="l"', 'Steer left', ICON.left)}${b('data-touch="r"', 'Steer right', ICON.right)}</div>
    <div class="a-throttle">${b('data-touch="gas"', 'Throttle', ICON.up)}${b('data-touch="brake"', 'Brake', ICON.down)}</div>
    <div class="a-acts"><button class="tbtn" data-toggle="boost" aria-pressed="false">Boost</button><button class="tbtn" data-tap="swing">Swing</button><button class="tbtn" data-tap="hop">Hop</button></div>
    <button class="tbtn a-tphone" data-go="burner" aria-label="Open the Burner">${icon(ICON.phone)}</button>
  </div>`;
}

// ---------- the Burner phone: peek in the corner, half for a buzz, full for an app ----------
export function phone(app: string, s: HudState, c: Ctx, inner: string, mode: 'full' | 'peek' | 'half' = 'full'): string {
  const dock = APPS.map((a) => `<button data-go="${a.id}" class="${a.id === app ? 'on' : ''}" ${a.id === app ? 'aria-current="page"' : ''}>${icon(a.d)}<span>${a.label}</span></button>`).join('');
  return `<div class="burner ${mode}" data-app="${app}"><div class="bz"><div class="scr">
    <div class="sb"><b data-hud="clock">${esc(s.clock)}</b><span>${icon(ICON.signal)}${icon(ICON.battery)}</span></div>
    ${inner}
    ${mode === 'peek' ? '' : `<nav class="dock" aria-label="Burner apps">${dock}</nav>`}
  </div></div>
  <div class="ph-keys no-touch">${glyph('tabL', c.input)}${glyph('tabR', c.input)}<span>Switch app</span><i></i>${glyph('back', c.input)}<span>put away</span></div></div>`;
}

// ---------- road screens ----------
function ride(s: HudState, c: Ctx): string {
  return `${frame(s, c)}<div class="a-pin" data-hud="pin-objective"><div><i></i><b>${esc(s.turf.name)}</b><span><span data-hud="dist"></span> m</span></div></div>`;
}

function turf(s: HudState, c: Ctx): string {
  return `${frame(s, c)}
    <div class="a-flag" data-hud="pin-flag" role="img" aria-label="Turf control"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" pathLength="100" data-hud="arc"/></svg>
      <div><span data-hud="flag-phase"></span><b data-hud="flag-pct"></b></div></div>
    <div class="a-prompts no-touch">${prompt('swing', c.input)}${prompt('hop', c.input)}${prompt('call', c.input)}</div>
    <div class="a-heads" data-hud="heads" aria-hidden="true"></div>`;
}

function arm(b: Branch, s: HudState, c: Ctx, cls: string): string {
  return `<button class="arm ${cls}" data-branch="${b.dir}"><span class="ar">${icon(ICON.arrow[b.dir])}</span><div><b>${esc(fill(b.to, s))}</b><small>${esc(fill(b.note, s))} · ${esc(b.eta)}</small></div>${glyph(KEY_FOR[b.dir], c.input)}</button>`;
}
function junction(s: HudState, c: Ctx): string {
  const by = (d: Direction): Branch | undefined => s.junction?.branches.find((b) => b.dir === d);
  const [l, st, r, back] = [by('left'), by('straight'), by('right'), by('back')];
  return `${frame(s, c)}<div class="a-sign" data-hud="pin-junction" role="group" aria-label="The road splits"><div class="post"></div>${st ? arm(st, s, c, 'up') : ''}${l ? arm(l, s, c, 'l') : ''}${r ? arm(r, s, c, 'r') : ''}</div>
    <div class="a-tell">${c.input === 'touch' ? 'Tap a road, or steer into it' : 'Steer into a road to take it'}${back ? ` · <button class="a-back" data-branch="back">${glyph('turnback', c.input)} back to ${esc(fill(back.to, s))}</button>` : ''}</div>`;
}

function note(n: Note, s: HudState): string {
  const clock = n.urgent && s.attack ? `<div class="clock" role="timer" aria-live="off"><span>Hold for</span><b data-hud="attack-left">${mmss(s.attack.left)}</b></div><button class="a-answer touch" data-go="burner">Answer</button>` : '';
  return `<div class="note${n.urgent ? ' urgent' : ''}"><header><i${n.color ? ` style="background:${esc(n.color)}"` : ''}></i><span>${esc(n.from)}</span><time>${esc(n.time)}</time></header>${n.title ? `<b>${esc(n.title)}</b>` : ''}<p${n.urgent ? ' role="alert"' : ''}>${esc(n.text)}</p>${clock}</div>`;
}

function alert(s: HudState, c: Ctx): string {
  if (!s.attack) return ride(s, c); // nothing is hitting a turf: there is nothing to buzz about
  return `${frame(s, c, { peek: false })}<div class="a-buzz" role="group" aria-label="Turf under attack">${phone('home', s, c, `<div class="ph-lock"><b data-hud="clock">${esc(s.clock)}</b><span>${esc(s.week.day)}, ${esc(s.week.label.toLowerCase())}</span>
      ${s.inbox.map((n) => note(n, s)).join('')}</div>`, 'half')}
      <div class="a-acts-k no-touch">${prompt('phone', c.input, 'Answer')}${prompt('call', c.input, 'Send the crew')}</div></div>`;
}

// ---------- Burner apps ----------
/** the desktop map starts as a window on the player (the mount re-fits it to the card and pans it) */
function panView(s: HudState): string { const G = mapGeometry(s); return viewBoxOf(panWindow(G.here, 0.9, G.box)); }

function mapApp(s: HudState, c: Ctx): string {
  const a = s.attack, node = a ? s.county.nodes[a.turf] ?? null : null, holder = a ? clubOf(s, s.owners[a.turf] ?? s.player.club) : null;
  const sheet = a && holder && node
    ? `<div class="row"><i class="sw" style="background:${esc(holder.color)}"></i><div><b>${esc(node.name)}</b><small>${s.owners[a.turf] === s.player.club || !s.owners[a.turf] ? 'Yours' : esc(holder.short)} · under attack · <span data-hud="attack-left">${mmss(a.left)}</span></small></div><button class="btn" data-cmd="route" data-turf="${esc(a.turf)}">Set route</button></div>`
    : `<div class="row"><i class="sw" style="background:${esc(clubOf(s, s.player.club).color)}"></i><div><b>${esc(s.district.name)}</b><small class="calm">No turf under attack</small></div></div>`;
  return `<div class="a-dim"></div>${phone('map', s, c, `<div class="app map"><header><b>Map</b><span>${esc(s.district.name)}</span></header>
    <div class="mapwrap">${countySVG(s, c.compact ? { id: 'hud-county' } : { id: 'hud-county', view: panView(s) })}</div>
    <div class="sheet"><i class="grab"></i>${sheet}<div class="legend" role="list" aria-label="Turf held by club">${standings(s).map((t) => `<span role="listitem"><i style="background:${esc(t.color)}"></i>${esc(t.short)} ${t.n}</span>`).join('')}</div></div></div>`)}`;
}

function jobsApp(s: HudState, c: Ctx): string {
  return `<div class="a-dim"></div>${phone('jobs', s, c, `<div class="app jobs"><header><b>Jobs</b><span>${s.objectives.length} open</span></header><ul>${s.objectives.map((o) => `<li class="${o.urgent ? 'urgent' : ''}${o.live ? ' live' : ''}"><i class="k k-${esc(o.kind.toLowerCase().replace(' ', ''))}">${esc(o.kind)}</i><b>${esc(fill(o.title, s))}</b><p>${esc(fill(o.sub, s))}</p><small>${esc(o.reward)}${o.at !== 'slice' && nodeName(s, o.at) && !o.reward.includes(nodeName(s, o.at)) ? ' · ' + esc(nodeName(s, o.at)) : ''}</small></li>`).join('')}</ul></div>`)}`;
}

function crewApp(s: HudState, c: Ctx): string {
  return `<div class="a-dim"></div>${phone('crew', s, c, `<div class="app crew"><header><div class="faces" aria-hidden="true">${s.crew.map((u) => `<img data-fox="${u.n}" alt="">`).join('')}</div><b>${esc(clubOf(s, s.player.club).name)} · road crew</b><span>${s.crew.length} riding</span></header>
    <ul class="roster">${s.crew.map((u, i) => `<li class="mem"><img data-fox="${u.n}" alt=""><div><b>${esc(crewLabel(u))}${u.kind === 'prospect' ? '<em>prospect</em>' : u.kind === 'own' && !u.you ? '<em>yours</em>' : ''}</b><small data-hud="crew-state-${i}">${esc(crewState(u))}</small></div><span class="hpr" role="progressbar" aria-label="Health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${u.hp}"><i data-hud="crew-hp-${i}" style="width:${u.hp}%"></i></span></li>`).join('')}</ul>
    <div class="chat" role="log" aria-label="Crew chat">${s.chat.map((x) => `<p class="${x.from === 'you' ? 'me' : ''}"><small>${esc(x.from)}</small>${esc(x.text)}</p>`).join('')}</div>
    <button class="cta" data-cmd="rally">${c.input === 'touch' ? '<span class="prompt"><span>Rally: everyone to me</span></span>' : prompt('rally', c.input, 'Rally: everyone to me')}</button></div>`)}`;
}

function marketApp(s: HudState, c: Ctx): string {
  const chips = s.market.chips;
  return `<div class="a-dim"></div>${phone('burner', s, c, `<div class="app market"><header><b>Backlot</b><span>Floor ${ADA}${s.floor}</span></header>
    <div class="chips" role="group" aria-label="Filter">${chips.map((t, i) => `<button data-chip="${i}" aria-pressed="${i === 0}" class="${i === 0 ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
    <ul class="grid">${s.listings.map((l) => `<li class="lst"><img data-fox="${l.n}" alt="Bad Fox ${l.n}"><b>${pad4(l.n)}</b><small>${esc(nodeName(s, l.where))}</small><span>${ADA}${l.price.toLocaleString('en')}</span></li>`).join('')}</ul>
    ${s.market.note ? `<p class="mock">${esc(s.market.note)}</p>` : ''}</div>`)}`;
}

function garageApp(s: HudState, c: Ctx): string {
  const g = s.garage, w = s.weapon;
  const bar = (k: 'reach' | 'speed' | 'damage') => `<dt>${k}</dt><dd role="progressbar" aria-label="${k}" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${w[k]}"><i style="width:${w[k] * 20}%"></i></dd>`;
  return `<div class="b-garage"><div class="nameplate"><small>BAD FOX</small><b>${pad4(g.fox.n)}</b><span>${esc(g.fox.skin)}</span></div></div>
    ${phone('garage', s, c, `<div class="app garage"><header><b>Garage</b><span>Your foxes · your bikes</span></header>
    <div class="me"><img data-fox="${g.fox.n}" alt=""><div><b>Bad Fox ${pad4(g.fox.n)}</b><small>${esc(g.fox.skin)} · ${esc(g.fox.back)}</small></div></div>
    <div class="foxes" role="group" aria-label="Your foxes">${g.foxes.map((n) => `<button data-cmd="fox" data-n="${n}" class="${n === g.fox.n ? 'on' : ''}" aria-pressed="${n === g.fox.n}" aria-label="Bad Fox ${n}"><img data-fox="${n}" alt=""></button>`).join('')}</div>
    <h4>Back weapon</h4><dl class="wstat">${bar('reach')}${bar('speed')}${bar('damage')}</dl>
    <h4>Bike</h4><div class="bikes" role="group" aria-label="Bike">${g.bikes.map((b, i) => `<button data-cmd="bike" data-i="${i}" class="${i === g.bike ? 'on' : ''}" aria-pressed="${i === g.bike}">${esc(b)}</button>`).join('')}</div>
    ${g.note ? `<p class="mock">${esc(g.note)}</p>` : ''}
    <button class="btn wide" data-cmd="ride-out">Ride out</button></div>`)}`;
}

function pauseScreen(s: HudState, c: Ctx): string {
  // what the bike does that a touch screen has no control for (look back, front wheel, trait swap) is listed for keyboard and gamepad only
  const show: ActionId[] = ['gas', 'brake', 'steer', 'boost', 'hop', 'swing', 'call',
    ...(c.input === 'touch' ? [] : (['lookback', 'wheelUp', 'wheelDown'] as ActionId[])), ...(c.input !== 'touch' && s.garage.traitSwap ? (['swap'] as ActionId[]) : []),
    'map', 'jobs', 'crew', 'garage', 'phone', 'recover', 'pause'];
  const items: [string, string][] = [['resume', 'RESUME'], ['recover', 'BACK ON THE ROAD'], ['controls', 'CONTROLS'], ['settings', 'SETTINGS'], ['leave', 'LEAVE TO CLUBHOUSE']];
  const title = c.input === 'pad' ? 'GAMEPAD' : c.input === 'touch' ? 'TOUCH' : 'KEYBOARD';
  return `<div class="b-dim deep"></div><div class="b-cut" role="dialog" aria-modal="true" aria-label="Paused">
    <div class="back">${rocker(clubOf(s, s.player.club).name.toUpperCase(), { w: 560, cls: 'top' })}<img src="/brand/bfmc-badge-1200.webp" alt="" class="crest"><div class="menu">${items.map(([k, t], i) => `<button data-cmd="${k}" class="${i === 0 ? 'on' : ''}">${t}</button>`).join('')}</div>${rocker(s.district.name.toUpperCase(), { w: 560, top: false, cls: 'bottom' })}</div>
    <aside class="binds"><h3>${title}</h3><dl>${show.map((k) => `<dt>${esc(ACTIONS[k].label)}</dt><dd>${glyph(k, c.input)}</dd>`).join('')}</dl></aside></div>`;
}

export const VIEWS: Record<Screen, (s: HudState, c: Ctx) => string> = {
  ride, junction, turf, alert, map: mapApp, jobs: jobsApp, crew: crewApp, burner: marketApp, garage: garageApp, pause: pauseScreen,
};
/** a screen's accessible name, for the live region and tests */
export const LABEL: Record<Screen, string> = {
  ride: 'Riding', junction: 'Junction', turf: 'Turf fight', alert: 'Turf under attack', map: 'Turf map', jobs: 'Objectives', crew: 'Crew', burner: 'Burner phone', garage: 'Garage', pause: 'Pause',
};
export const render = (screen: Screen, s: HudState, c: Ctx): string => `<div class="a-root ab-root" data-screen="${screen}" style="--rv:${esc(rival(s).color)}">${VIEWS[screen](s, c)}</div>`;
