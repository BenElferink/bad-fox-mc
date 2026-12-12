// Direction B: Club colours. The HUD speaks the club's own language from the Chrome badge: chrome, enamel, embroidered
// patches and rockers. District and turf ride on top and bottom rockers; the crew are patches on a vest strip; the speed
// sits on a chrome tach; the map is the clubhouse war table; pause is your back patch.
import { LISTINGS, FLOOR, OBJECTIVES, JUNCTION, NODES, ACTIONS, CHAT } from './data.js';

const ADA = '₳';
let uid = 0;
/** text on an arc: a rocker. top = arched up (top rocker), else curved down (bottom rocker) */
function rocker(text, { w = 400, top = true, cls = '', t = 0.15 } = {}) {
  const id = 'rk' + (++uid), R = w * 0.8, th = w * t, Ri = R - th, half = w / 2 - 4, sn = half / R, cs = Math.sqrt(1 - sn * sn);
  const cy = R + 3, H = Math.ceil(cy - Ri * cs + 4), fs = th * 0.62, cap = fs * 0.7;
  const y = v => (top ? v : H - v), P = (r, side) => `${(w / 2 + side * r * sn).toFixed(1)} ${y(cy - r * cs).toFixed(1)}`;
  const sw = top ? 1 : 0, sw2 = top ? 0 : 1;
  const band = `M ${P(R, -1)} A ${R} ${R} 0 0 ${sw} ${P(R, 1)} L ${P(Ri, 1)} A ${Ri} ${Ri} 0 0 ${sw2} ${P(Ri, -1)} Z`;
  const Rt = top ? Ri + (th - cap) / 2 : R - (th - cap) / 2, s2 = Math.min(0.999, (half + 40) / Rt), c2 = Math.sqrt(1 - s2 * s2);
  const tp = `M ${(w / 2 - Rt * s2).toFixed(1)} ${y(cy - Rt * c2).toFixed(1)} A ${Rt} ${Rt} 0 0 ${sw} ${(w / 2 + Rt * s2).toFixed(1)} ${y(cy - Rt * c2).toFixed(1)}`;
  return `<svg class="rocker ${cls}" viewBox="-6 -6 ${w + 12} ${H + 12}" role="img" aria-label="${text}"><path class="rk-band" d="${band}"/><path class="rk-stitch" d="${band}"/><path id="${id}" d="${tp}" fill="none"/><text class="rk-t" font-size="${fs.toFixed(1)}"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${text}</textPath></text></svg>`;
}
// the badge's chrome wings: six blades a side
function wings(w = 220, h = 150) {
  const cx = w / 2, cy = h * 0.42, blade = (side, i) => { const a = (24 - i * 11) * Math.PI / 180, L = 92 - i * 9, t = 9 - i * 0.6, x0 = cx + side * 54, y0 = cy - 30 + i * 15;
    const dx = Math.cos(a) * side, dy = -Math.sin(a), nx = -dy, ny = dx * side * side; const tip = [x0 + dx * L, y0 + dy * L];
    return `<path d="M${x0} ${y0} L${(x0 + nx * t * side).toFixed(1)} ${(y0 + ny * t).toFixed(1)} L${(tip[0] + nx * t * 0.5 * side).toFixed(1)} ${(tip[1] + ny * t * 0.5).toFixed(1)} L${(tip[0] + dx * 10).toFixed(1)} ${(tip[1] + dy * 10).toFixed(1)} Z"/>`; };
  return `<svg class="wings" viewBox="0 0 ${w} ${h}" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(i => blade(-1, i) + blade(1, i)).join('')}</svg>`;
}
const patch = (n, i, extra = '') => `<div class="pt" data-pt="${i}"><svg viewBox="0 0 100 100" class="pt-ring"><circle cx="50" cy="50" r="46" class="st"/><circle cx="50" cy="50" r="46" class="hpc" pathLength="100" data-ph="${i}"/></svg><img data-fox="${n}" alt="">${extra}</div>`;

function tach(_m) {
  const ticks = Array.from({ length: 13 }, (_, i) => { const a = (-210 + i * 20) * Math.PI / 180, r1 = 78, r2 = i % 2 ? 70 : 64; return `<line x1="${100 + Math.cos(a) * r1}" y1="${100 + Math.sin(a) * r1}" x2="${100 + Math.cos(a) * r2}" y2="${100 + Math.sin(a) * r2}"/>`; }).join('');
  return `<div class="b-tach"><svg viewBox="0 0 200 200"><defs><linearGradient id="b-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#8d8d8f"/><stop offset=".5" stop-color="#f4f4f4"/><stop offset=".75" stop-color="#6f6f72"/><stop offset="1" stop-color="#d9d9db"/></linearGradient></defs>
    <circle cx="100" cy="100" r="92" fill="url(#b-chrome)"/><circle cx="100" cy="100" r="84" class="face"/>
    <path class="arc-bg" d="M 31.1 139.8 A 80 80 0 1 1 168.9 139.8" pathLength="100"/><path class="arc" data-tach d="M 31.1 139.8 A 80 80 0 1 1 168.9 139.8" pathLength="100"/>
    <g class="ticks">${ticks}</g></svg>
    <div class="rd"><b data-k="speed">0</b><span>km/h</span></div>
    <div class="wp"><span>Back weapon</span><b data-k="weapon"></b><i class="bars">${['reach', 'speed', 'damage'].map(k => `<u title="${k}">${'<s></s>'.repeat(5)}</u>`).join('')}</i></div></div>`;
}

function frame(m, c, { tach: showTach = true, mini = true } = {}) {
  const { esc, prompt } = c.core;
  return `<div class="b-top">${rocker(esc(m.district.name.toUpperCase()), { cls: 'top' })}<div class="b-turf"><span data-b="turfline"></span><div class="stitch"><i data-w="ctl"></i></div></div></div>
    ${mini ? `<div class="b-mini">${wings()}<div class="bezel"><canvas width="300" height="300"></canvas></div><div class="medal" data-b="count"></div></div>` : ''}
    <div class="b-crew">${m.crew.map((u, i) => patch(u.n, i, `<b>${u.you ? 'YOU' : esc(u.label)}</b>${u.kind === 'prospect' ? '<em>PROSPECT</em>' : ''}`)).join('')}</div>
    ${showTach ? tach(m) : ''}
    <div class="b-keys no-touch">${prompt('map', c.input, 'War table')}${prompt('phone', c.input, 'Burner')}${prompt('crew', c.input, 'Vest')}</div>
    ${touchPads(c)}`;
}
function touchPads(_c) {
  const btn = (attr, label, cls = '') => `<button ${attr} class="chrome ${cls}"><span>${label}</span></button>`;
  return `<div class="touch b-touch"><div class="b-st">${btn('data-touch="l"', '◀')}${btn('data-touch="r"', '▶')}</div>
    <div class="b-th">${btn('data-touch="gas"', 'GAS', 'big')}${btn('data-touch="brake"', 'BRAKE')}</div>
    <div class="b-ac">${btn('data-tap="atk"', 'SWING')}${btn('data-tap="hop"', 'HOP')}${btn('data-go="burner"', 'PHONE', 'sm')}${btn('data-go="map"', 'MAP', 'sm')}</div></div>`;
}

// an enamel road-sign plate
const plate = (b, m, c) => { const { esc, glyph, fill } = c.core; const ar = { left: '←', right: '→', straight: '↑', back: '↓' }[b.dir], key = { left: 'left', right: 'right', straight: 'straight', back: 'turnback' }[b.dir];
  return `<div class="b-plate p-${b.dir}" data-branch="${b.dir}"><i>${ar}</i><div><b>${esc(fill(b.to, m).toUpperCase())}</b><small>${esc(fill(b.note, m))}</small></div><span class="eta">${b.eta}</span>${glyph(key, c.input)}</div>`; };

function phoneB(title, inner, c) {
  return `<div class="b-phone"><div class="case"><div class="scr"><header><b>${title}</b><span>BURNER</span></header>${inner}</div><div class="keys">${c.core.glyph('tabL', c.input)}<span>Prev</span><i></i><span>Next</span>${c.core.glyph('tabR', c.input)}</div></div></div>`;
}

const SCREENS = {
  ride: (m, c) => frame(m, c),
  turf: (m, c) => `${frame(m, c)}<div class="b-war"><div class="b-vs"><span class="us">BAD FOX MC</span><b data-b="vs"></b><span class="them">${c.core.esc(m.rival.name.toUpperCase())}</span></div><div class="b-tug"><i data-w="ctl"></i><u></u></div></div>
    <div class="b-act no-touch">${c.core.prompt('swing', c.input)}${c.core.prompt('hop', c.input)}${c.core.prompt('call', c.input)}</div>`,
  junction: (m, c) => { const b = JUNCTION.branches; return `${frame(m, c, { tach: true })}<div class="b-fork"><div class="b-post"></div>${plate(b[1], m, c)}<div class="b-row">${plate(b[0], m, c)}${plate(b[2], m, c)}</div>${plate(b[3], m, c)}</div>`; },
  alert: (m, c) => { const { esc, prompt } = c.core, a = m.attack; return `${frame(m, c)}<div class="b-call"><div class="b-stamp"><svg viewBox="0 0 300 300"><circle cx="150" cy="150" r="140"/><circle cx="150" cy="150" r="124"/></svg>
      <div><span>CALL TO ARMS</span><b>${esc(a.turfName.toUpperCase())}</b><small>${esc(a.clubName)} · ${a.crew} bikes</small><strong data-a="left"></strong><em>to hold it</em></div></div>
      <div class="b-callk">${prompt('map', c.input, 'Ride there')}${prompt('call', c.input, 'Send the crew')}</div></div>`; },
  map: (m, c) => { const { esc, countySVG } = c.core; return `<div class="b-table"><div class="paper">${countySVG(m, { id: 'b-county' })}<div class="pins"></div></div>
      <aside class="b-ledger"><h3>THE WAR TABLE</h3><p class="wk">Week 50 · ends in 2 days</p>
        <ol>${m.standings.map(s => `<li class="${s.me ? 'me' : ''}"><i style="background:${s.color}"></i><span>${esc(s.name)}</span><b>${s.n}</b></li>`).join('')}</ol>
        <div class="card hot"><span>UNDER ATTACK</span><b>${esc(m.attack.turfName)}</b><small>${esc(m.attack.clubName)} · hold for <em data-a="left"></em></small></div>
        <div class="card"><span>YOUR TURF</span><b>${Object.values(m.owners).filter(o => o === 'bf').length} of 15</b><small>Held turf fades. Ride by to keep it.</small></div>
        <div class="b-keys2 no-touch">${c.core.prompt('confirm', c.input, 'Set route')}${c.core.prompt('back', c.input)}</div></aside></div>`; },
  jobs: (m, c) => { const { esc, fill } = c.core; return `<div class="b-board"><h2>${rocker('JOB BOARD', { w: 520, cls: 'top' })}</h2><div class="cork">${OBJECTIVES.map((o, i) => `<article class="note n${i}${o.urgent ? ' hot' : ''}"><i class="tack"></i><span>${esc(o.kind.toUpperCase())}</span><b>${esc(fill(o.title, m))}</b><p>${esc(fill(o.sub, m))}</p><small>${esc(o.reward)}</small></article>`).join('')}<figure class="clip"><i class="tack"></i>${c.core.countySVG(m, { objectives: true, id: 'b-clip', view: '120 40 760 560' })}<figcaption>Torn from the county map</figcaption></figure></div>
      <div class="b-keys2 no-touch">${c.core.prompt('confirm', c.input, 'Take the job')}${c.core.prompt('back', c.input)}</div></div>`; },
  crew: (m, c) => { const { esc } = c.core; return `<div class="b-vest"><div class="leather">${rocker('BAD FOX MC', { w: 620, cls: 'top' })}<div class="vest-row">${m.crew.map((u, i) => `<div class="vp">${patch(u.n, i)}<b>${u.you ? 'YOU' : esc(u.label)}</b><small data-cs="${i}">${esc(u.state)}</small>${u.kind === 'prospect' ? '<em>PROSPECT</em>' : u.kind === 'own' ? '<em class="own">YOURS</em>' : ''}<span class="wpn">${esc(u.weapon || '')}</span></div>`).join('')}</div>
      ${rocker('ROAD CREW', { w: 620, top: false, cls: 'bottom' })}</div>
      <aside class="b-chat"><h3>CREW CHAT</h3>${CHAT.map(x => `<p class="${x.from === 'you' ? 'me' : ''}"><small>${esc(x.from)}</small>${esc(x.text)}</p>`).join('')}<div class="b-keys2 no-touch">${c.core.prompt('call', c.input, 'Rally to me')}${c.core.prompt('back', c.input)}</div></aside></div>`; },
  burner: (m, c) => { const { esc, pad4 } = c.core; return `<div class="b-dim"></div>${phoneB('BACKLOT', `<div class="tabs"><b class="on">FOXES</b><b>WHEELS</b><b>MINE</b></div><p class="fl">Floor ${ADA}${FLOOR} · near you first</p>
      <div class="lst">${LISTINGS.map(l => `<div class="it"><img data-fox="${l.n}" alt=""><div><b>${pad4(l.n)}</b><small>${esc(NODES[l.where].name)}${l.seller ? ' · $' + esc(l.seller) : ''}</small></div><span>${ADA}${l.price.toLocaleString('en')}</span></div>`).join('')}</div><p class="mk">Sample listings. Nothing is for sale or signed.</p>`, c)}`; },
  garage: (m, c) => { const { esc, pad4 } = c.core, g = c.game, t = g.F.traitsOf(g.state.fox), b = m.bars, dots = n => [1, 2, 3, 4, 5].map(i => `<s class="${i <= n ? 'on' : ''}"></s>`).join('');
    return `<div class="b-garage"><div class="nameplate"><small>BAD FOX</small><b>${pad4(g.state.fox)}</b><span>${esc(g.F.plain(t.Skin))}</span></div>
      <div class="b-sheet"><h3>BACK WEAPON</h3><b class="wn">${esc(t.Back ? g.F.plain(t.Back) : 'Bare hands')}</b><dl><dt>REACH</dt><dd>${dots(b.reach)}</dd><dt>SPEED</dt><dd>${dots(b.speed)}</dd><dt>DAMAGE</dt><dd>${dots(b.damage)}</dd></dl>
        <h3>RIDE</h3><div class="bk">${g.BIKES.map((x, i) => `<button class="${i === g.state.bike ? 'on' : ''}">${esc(x.model.toUpperCase())}</button>`).join('')}</div><p class="mk">Guest bikes until the 3,000-bike mint.</p>
        <h3>YOUR FOXES</h3><div class="fx">${g.WALLET.foxes.map(n => patch(n, 'g' + n)).join('')}</div>
        <div class="b-keys2 no-touch">${c.core.prompt('confirm', c.input, 'Ride out')}${c.core.prompt('back', c.input)}</div></div></div>`; },
  pause: (m, c) => { const { esc, glyph } = c.core, show = ['gas', 'steer', 'hop', 'swing', 'call', 'map', 'phone', 'pause']; return `<div class="b-dim deep"></div><div class="b-cut">
      <div class="back">${rocker('BAD FOX MC', { w: 560, cls: 'top' })}<img src="${c.game.resolve('assets/brand/badge.webp')}" alt="" class="crest"><div class="menu"><button class="on">RESUME</button><button>CONTROLS</button><button>SETTINGS</button><button>LEAVE TO CLUBHOUSE</button></div>${rocker(esc(m.district.name.toUpperCase()), { w: 560, top: false, cls: 'bottom' })}</div>
      <aside class="binds"><h3>${c.input === 'pad' ? 'GAMEPAD' : c.input === 'touch' ? 'TOUCH' : 'KEYBOARD'}</h3><dl>${show.map(k => `<dt>${esc(ACTIONS[k].label)}</dt><dd>${glyph(k, c.input)}</dd>`).join('')}</dl></aside></div>`; },
};

export { rocker, wings, patch, SCREENS };
export default {
  name: 'Club colours',
  blurb: 'The club\'s own language from the Chrome badge: chrome, enamel and stitched patches. Rockers name the district and the turf, your crew ride as patches on a vest strip, the map is the clubhouse war table.',
  screen(s, m, c) { return `<div class="b-root" style="--rv:${m.rival.color}">${SCREENS[s](m, c)}</div>`; },
  mount(s, root) {
    const cv = root.querySelector('.b-mini canvas');
    return cv ? { mini: cv.getContext('2d') } : null;
  },
  tick(s, m, root, c, built) {
    const { mmss, drawMini } = c.core;
    const tl = root.querySelector('[data-b="turfline"]');
    if (tl) tl.textContent = m.phase === 'taken' ? `${m.turfName.toUpperCase()} · BAD FOX TURF` : m.phase === 'ride' ? `${m.rival.name.toUpperCase()} TURF AHEAD · ${m.distCap} M` : `${m.turfName.toUpperCase()} · ${m.rival.name.toUpperCase()}`;
    const ct = root.querySelector('[data-b="count"]'); if (ct) ct.innerHTML = `<b>${m.standings.find(x => x.me).n}</b><span>TURF</span>`;
    const vs = root.querySelector('[data-b="vs"]'); if (vs) vs.textContent = m.phase === 'taken' ? 'TAKEN' : `${m.inRing.crew} : ${m.inRing.rival}`;
    root.querySelectorAll('[data-ph]').forEach(e => { const u = m.crew[+e.dataset.ph]; if (u) e.style.strokeDasharray = `${u.hp} 100`; e.closest('.pt')?.classList.toggle('down', !!u?.down); });
    root.querySelectorAll('[data-cs]').forEach(e => { const u = m.crew[+e.dataset.cs]; if (u) e.textContent = u.state; });
    root.querySelectorAll('[data-a="left"]').forEach(e => { e.textContent = mmss(m.attack.left); });
    const arc = root.querySelector('[data-tach]'); if (arc) arc.style.strokeDasharray = `${Math.min(100, m.speed / 1.3).toFixed(1)} 100`;
    root.querySelectorAll('.b-tach .bars u').forEach((u, i) => { const v = [m.bars.reach, m.bars.speed, m.bars.damage][i]; u.querySelectorAll('s').forEach((x, j) => x.classList.toggle('on', j < v)); });
    if (built?.mini) drawMini(built.mini, 300, 300, { water: 'rgba(56,92,104,.95)', built: 'rgba(60,40,24,.55)', road: '#2a1d12', roadW: 11, turfAlpha: '66', me: '#F2672A', meStroke: '#fff', crew: '#F2672A', scale: 0.55, branches: s === 'junction' });
  },
};
