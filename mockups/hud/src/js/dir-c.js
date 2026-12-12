// Direction C: Broadcast. The county as a live sports broadcast: a score ticker of turf held, lower thirds for where
// you are, a breaking-news chyron when your turf is hit, telestrator lines at junctions, and a rotating road-graph
// minimap that previews what is down each road. Thin type, a strict grid, one accent.
import { LISTINGS, FLOOR, OBJECTIVES, JUNCTION, NODES, ACTIONS, CLUBS, WEEK, DISTRICTS, turfIds } from './data.js';

const ADA = '₳';
const KIND = { 'Turf War': 'war', Defend: 'def', Race: 'race', Job: 'job', Encounter: 'enc' };

function ticker(m, c) {
  const { esc } = c.core;
  return `<div class="c-tick"><span class="live"><i></i>LIVE</span><span class="wk">${WEEK.label.toUpperCase()} · ${WEEK.day.toUpperCase()}</span>
    ${m.standings.map(s => `<span class="cl${s.me ? ' me' : ''}" style="--c:${s.color}"><b>${esc(s.short.toUpperCase())}</b><em>${s.n}</em></span>`).join('')}
    <span class="ends">ENDS ${WEEK.ends.toUpperCase()}</span></div>`;
}
function lower(m, c) {
  const { esc } = c.core;
  return `<div class="c-lower"><div class="c-l1"><b data-c="place"></b><span>${esc(m.district.name)}</span></div><div class="c-l2" style="--c:var(--rv)"><i></i><span data-c="owner"></span><em data-c="infl"></em></div></div>`;
}
function crewCards(m, c) {
  const { esc } = c.core;
  return `<div class="c-crew">${m.crew.map((u, i) => `<div class="cc${u.you ? ' you' : ''}"><img data-fox="${u.n}" alt=""><div><b>${u.you ? 'YOU' : esc(u.label)}</b><small data-cs="${i}">${esc(u.state)}</small><span class="bar"><i data-ch="${i}"></i></span></div>${u.kind === 'prospect' ? '<em>P</em>' : ''}</div>`).join('')}</div>`;
}
function speedo() {
  return `<div class="c-spd"><b data-k="speed">0</b><div><span>KM/H</span><i class="seg">${'<u></u>'.repeat(12)}</i><small data-k="weapon"></small></div></div>`;
}
function mini(_c) {
  return `<div class="c-mini"><canvas width="360" height="360"></canvas><span class="n">N</span><div class="c-mini-l" data-c="next"></div></div>`;
}
function rundown(m, c, n = 3) {
  const { esc, fill } = c.core;
  return `<ol class="c-run">${OBJECTIVES.slice(0, n).map((o, i) => `<li class="k-${KIND[o.kind]}${i === 0 ? ' now' : ''}"><span>${esc(o.kind.toUpperCase())}</span><b>${esc(fill(o.title, m))}</b>${o.urgent ? '<em data-a="left"></em>' : i === 0 ? '<em data-c="dist"></em>' : ''}</li>`).join('')}</ol>`;
}
function hudBase(m, c, extra = '') {
  const { prompt } = c.core;
  return `${ticker(m, c)}${lower(m, c)}${rundown(m, c)}${crewCards(m, c)}${speedo()}${mini(c)}
    <div class="c-keys no-touch">${prompt('map', c.input)}${prompt('jobs', c.input)}${prompt('crew', c.input)}${prompt('phone', c.input)}</div>${extra}${touchPads()}`;
}
function touchPads() {
  return `<div class="touch c-touch"><div class="c-pad l"><button data-touch="l">LEFT</button><button data-touch="r">RIGHT</button></div>
    <div class="c-pad r"><button data-tap="atk">SWING</button><button data-tap="hop">HOP</button><button data-touch="brake">BRAKE</button><button data-touch="gas" class="gas">GAS</button></div>
    <div class="c-pad t"><button data-go="map">MAP</button><button data-go="burner">PHONE</button><button data-go="pause">II</button></div></div>`;
}
const panel = (title, sub, body, cls = '') => `<section class="c-panel ${cls}"><header><b>${title}</b><span>${sub}</span></header>${body}</section>`;
const shell = (m, c, tabs, active, body) => {
  const { prompt } = c.core;
  return `<div class="c-full"><div class="c-bar"><span class="live"><i></i>LIVE</span><nav>${tabs.map(([k, t]) => `<button data-go="${k}" class="${k === active ? 'on' : ''}">${t}</button>`).join('')}</nav>
    <span class="keys no-touch">${prompt('tabL', c.input, 'Prev')}${prompt('tabR', c.input, 'Next')}${prompt('back', c.input, 'Back to the ride')}</span></div>${body}</div>`;
};
const TABS = [['map', 'MAP'], ['jobs', 'OBJECTIVES'], ['crew', 'CREW'], ['burner', 'BURNER'], ['garage', 'GARAGE'], ['pause', 'MENU']];

const SCREENS = {
  ride: (m, c) => hudBase(m, c),
  turf: (m, c) => hudBase(m, c, `<div class="c-bug"><div class="t us"><b>BAD FOX</b><em data-c="us"></em></div><div class="mid"><span data-c="phase"></span><div class="ctl"><i data-w="ctl"></i></div><small data-c="pct"></small></div><div class="t them" style="--c:var(--rv)"><em data-c="them"></em><b>${c.core.esc(m.rival.short.toUpperCase())}</b></div></div>
    <ul class="c-feed"></ul><div class="c-act no-touch">${c.core.prompt('swing', c.input)}${c.core.prompt('hop', c.input)}${c.core.prompt('call', c.input)}</div>`),
  junction: (m, c) => {
    const { esc, fill, glyph } = c.core;
    return hudBase(m, c, `<svg class="c-tele"><defs><marker id="c-ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>${JUNCTION.branches.slice(0, 3).map(b => `<path data-tl="${b.dir}" marker-end="url(#c-ah)"/>`).join('')}</svg>
      ${JUNCTION.branches.slice(0, 3).map(b => `<div class="c-tl" data-tlab="${b.dir}" data-branch="${b.dir}"><span>${{ left: 'LEFT', straight: 'STRAIGHT', right: 'RIGHT' }[b.dir]} · ${b.eta.toUpperCase()}</span><b>${esc(fill(b.to, m))}</b><small>${esc(fill(b.note, m))}</small>${glyph({ left: 'left', right: 'right', straight: 'straight' }[b.dir], c.input)}</div>`).join('')}
      <div class="c-jn"><span>JUNCTION</span><b data-c="jdist"></b></div>`);
  },
  alert: (m, c) => {
    const { esc, countySVG, prompt } = c.core, a = m.attack, n = NODES[a.turf];
    return hudBase(m, c, `<div class="c-pip"><header><span class="live"><i></i>LIVE</span><b>${esc(a.turfName.toUpperCase())}</b></header>${countySVG(m, { id: 'c-pip', labels: false, objectives: false, here: false, view: `${n.x - 130} ${n.y - 80} 260 160` })}</div>
      <div class="c-chyron"><span class="brk">BREAKING</span><div class="msg"><b>${esc(a.clubName.toUpperCase())} ARE HITTING ${esc(a.turfName.toUpperCase())}</b><span>${a.crew} bikes at ${esc(n.what)} · your turf · ${esc(DISTRICTS[n.district].name)}</span></div><div class="clk"><small>HOLD</small><b data-a="left"></b></div></div>
      <div class="c-alk no-touch">${prompt('map', c.input, 'Route there')}${prompt('call', c.input, 'Send the crew')}</div>`);
  },
  map: (m, c) => {
    const { esc, countySVG } = c.core;
    const share = k => { const ids = turfIds.filter(t => NODES[t].district === k); return Object.keys(CLUBS).map(cl => ({ cl, n: ids.filter(t => m.owners[t] === cl).length, of: ids.length })).filter(x => x.n); };
    return shell(m, c, TABS, 'map', `<div class="c-map"><div class="heat">${countySVG(m, { id: 'c-county', fit: 'meet' })}</div>
      <aside>${Object.entries(DISTRICTS).map(([k, d]) => panel(esc(d.name.toUpperCase()), esc(d.kind), `<div class="share">${share(k).map(x => `<i style="flex:${x.n};background:${CLUBS[x.cl].color}" title="${esc(CLUBS[x.cl].name)}"></i>`).join('')}</div><div class="sl">${share(k).map(x => `<span><i style="background:${CLUBS[x.cl].color}"></i>${esc(CLUBS[x.cl].short)} ${x.n}</span>`).join('')}</div>`, k === m.districtKey ? 'here' : '')).join('')}
      ${panel('UNDER ATTACK', '', `<div class="hot"><b>${esc(m.attack.turfName)}</b><span>${esc(m.attack.clubName)}</span><em data-a="left"></em></div>`, 'alert')}</aside>
      <div class="scrub"><span>MON</span><span>TUE</span><span>WED</span><span class="now">THU</span><span>FRI</span><span>SAT</span><span>SUN</span><i style="left:12%" title="Bluff Road taken"></i><i style="left:30%" class="lost" title="Kiln Street lost"></i><i style="left:49%" title="Water Tower taken"></i><b style="left:52%"></b></div></div>`);
  },
  jobs: (m, c) => {
    const { esc, fill } = c.core;
    return shell(m, c, TABS, 'jobs', `<div class="c-jobs"><table><thead><tr><th>TYPE</th><th>OBJECTIVE</th><th>WHERE</th><th>REWARD</th><th>STATUS</th></tr></thead><tbody>${OBJECTIVES.map((o, i) => `<tr class="k-${KIND[o.kind]}${i === 0 ? ' sel' : ''}"><td><span>${esc(o.kind.toUpperCase())}</span></td><td><b>${esc(fill(o.title, m))}</b><small>${esc(fill(o.sub, m))}</small></td><td>${o.at === 'slice' ? esc(m.turfName) : esc(NODES[o.at].name)}</td><td>${esc(o.reward)}</td><td>${o.urgent ? '<em data-a="left"></em>' : o.live ? '<em class="on">ACTIVE</em>' : 'OPEN'}</td></tr>`).join('')}</tbody></table>
      ${(() => { const o = OBJECTIVES[0], k = o.at === 'slice' ? m.turfKey : o.at, n = NODES[k]; return `<section class="c-sel"><div class="pip">${c.core.countySVG(m, { id: 'c-sel', objectives: false, view: `${n.x - 190} ${n.y - 110} 380 220` })}</div><div><span>SELECTED · ${esc(o.kind.toUpperCase())}</span><b>${esc(fill(o.title, m))}</b><p>${esc(fill(o.sub, m))}</p><dl><dt>DISTANCE</dt><dd data-k="distCap"></dd><dt>CREW</dt><dd>${m.crew.length} riding with you</dd><dt>HELD BY</dt><dd>${esc(CLUBS[m.owners[k]].name)}</dd><dt>REWARD</dt><dd>${esc(o.reward)}</dd></dl></div></section>`; })()}
      <div class="c-keys2 no-touch">${c.core.prompt('confirm', c.input, 'Set as objective')}</div></div>`);
  },
  crew: (m, c) => {
    const { esc } = c.core, stats = [[3, 1, 2], [2, 0, 1], [1, 1, 0], [0, 0, 1]];
    return shell(m, c, TABS, 'crew', `<div class="c-cards">${m.crew.map((u, i) => `<article class="${u.you ? 'you' : ''}"><img data-fox="${u.n}" alt=""><div class="nm"><b>${u.you ? 'YOU' : esc(u.label)}</b><span>${u.kind === 'prospect' ? 'PROSPECT · random fox' : u.kind === 'own' ? 'YOUR FOX' : '$sidecar'}</span></div>
      <dl><dt>STATUS</dt><dd data-cs="${i}">${esc(u.state)}</dd><dt>WEAPON</dt><dd>${esc(u.weapon || 'Bare hands')}</dd><dt>KNOCKDOWNS</dt><dd>${stats[i % 4][0]}</dd><dt>TURF TAKEN</dt><dd>${stats[i % 4][1]}</dd></dl><span class="bar"><i data-ch="${i}"></i></span></article>`).join('')}</div>
      <p class="c-note">Solo: your crew rides your own foxes; seats you can't fill go to prospects. Friends who join take those seats.</p>`);
  },
  burner: (m, c) => {
    const { esc, pad4 } = c.core, f = LISTINGS[0], t = c.game.F.traitsOf(f.n);
    const spark = [210, 240, 230, 380, 520, 610, 590, 880, 940, 1250].map((v, i, a) => `${i * 100 / (a.length - 1)},${40 - v / 1250 * 36}`).join(' ');
    return shell(m, c, TABS, 'burner', `<div class="c-burner"><div class="detail"><img data-fox="${f.n}" alt=""><div><span>ON THE BACKLOT · ${esc(NODES[f.where].name.toUpperCase())}</span><b>BAD FOX ${pad4(f.n)}</b>
      <dl>${c.game.F.CATS.filter(k => t[k]).map(k => `<dt>${k.toUpperCase()}</dt><dd>${esc(c.game.F.plain(t[k]))}</dd>`).join('')}</dl>
      <div class="px"><b>${ADA}${f.price.toLocaleString('en')}</b><svg viewBox="0 0 100 42" preserveAspectRatio="none"><polyline points="${spark}"/></svg><small>Floor ${ADA}${FLOOR} · sample prices</small></div></div></div>
      <div class="c-phone"><div class="scr"><header><b>BACKLOT</b><span>NEAR YOU</span></header>${LISTINGS.map((l, i) => `<div class="row${i === 0 ? ' sel' : ''}"><img data-fox="${l.n}" alt=""><div><b>${pad4(l.n)}</b><small>${esc(NODES[l.where].name)}</small></div><span>${ADA}${l.price.toLocaleString('en')}</span></div>`).join('')}<p>Sample listings. Nothing is for sale or signed.</p></div></div></div>`);
  },
  garage: (m, c) => {
    const { esc, pad4 } = c.core, g = c.game, t = g.F.traitsOf(g.state.fox), b = m.bars, seg = n => `<i class="seg">${[1, 2, 3, 4, 5].map(k => `<u class="${k <= n ? 'on' : ''}"></u>`).join('')}</i>`;
    return `<div class="c-garage"><div class="intro"><span>YOUR RIDER</span><b>${pad4(g.state.fox)}</b><small>${esc(g.F.plain(t.Skin))} · ${esc(t.Headwear ? g.F.plain(t.Headwear) : 'No headwear')}</small></div>
      <aside>${panel('BACK WEAPON', esc(t.Back ? g.F.plain(t.Back) : 'Bare hands'), `<dl class="st"><dt>REACH</dt><dd>${seg(b.reach)}</dd><dt>SPEED</dt><dd>${seg(b.speed)}</dd><dt>DAMAGE</dt><dd>${seg(b.damage)}</dd></dl>`)}
      ${panel('BIKE', 'Guest bikes until the mint', `<div class="bk">${g.BIKES.map((x, i) => `<button class="${i === g.state.bike ? 'on' : ''}">${esc(x.model.toUpperCase())}</button>`).join('')}</div>`)}
      ${panel('YOUR FOXES', `${g.WALLET.foxes.length} in this wallet`, `<div class="fx">${g.WALLET.foxes.map(n => `<img data-fox="${n}" class="${n === g.state.fox ? 'on' : ''}" alt="">`).join('')}</div>`)}
      <div class="c-keys2 no-touch">${c.core.prompt('confirm', c.input, 'Ride out')}${c.core.prompt('back', c.input)}</div></aside></div>`;
  },
  pause: (m, c) => {
    const { esc, glyph } = c.core, show = ['gas', 'steer', 'boost', 'hop', 'swing', 'call', 'map', 'phone'];
    return shell(m, c, TABS, 'pause', `<div class="c-pause"><div class="ht"><span>PAUSED · SESSION SO FAR</span><div class="big"><div><b>14.2</b><small>KM RIDDEN</small></div><div><b>${m.phase === 'taken' ? 1 : 0}</b><small>TURF TAKEN</small></div><div><b>7</b><small>KNOCKDOWNS</small></div><div><b>+${m.phase === 'taken' ? 160 : 40}</b><small>POINTS</small></div></div>
      <div class="menu"><button class="on">RESUME</button><button>SETTINGS</button><button>LEAVE TO THE CLUBHOUSE</button></div>
      <table class="c-std"><caption>THIS WEEK · TURF HELD</caption>${m.standings.map((t, i) => `<tr class="${t.me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${t.color}"></i>${esc(t.name)}</td><td><span style="width:${t.n * 6}%;background:${t.color}"></span></td><td>${t.n}</td></tr>`).join('')}</table></div>
      ${panel(c.input === 'pad' ? 'GAMEPAD' : c.input === 'touch' ? 'TOUCH' : 'KEYBOARD', 'Controls', `<dl class="binds">${show.map(k => `<dt>${esc(ACTIONS[k].label)}</dt><dd>${glyph(k, c.input)}</dd>`).join('')}</dl>`)}</div>`);
  },
};

const feed = [];
export default {
  name: 'Broadcast',
  blurb: 'The county as a live broadcast: a score ticker of turf held, lower thirds for where you are, a breaking chyron when your turf is hit, telestrator lines at junctions and a road-graph minimap. Thin type, one accent.',
  screen(s, m, c) { return `<div class="c-root" style="--rv:${m.rival.color}">${SCREENS[s](m, c)}</div>`; },
  mount(s, root) {
    feed.length = 0; const cv = root.querySelector('.c-mini canvas');
    return { mini: cv?.getContext('2d'), ko: new Map() };
  },
  tick(s, m, root, c, built) {
    const { mmss, drawMini, project, roadPoint, esc } = c.core, sp = c.game.spot;
    const set = (k, v) => root.querySelectorAll(`[data-c="${k}"]`).forEach(e => { if (e.textContent !== String(v)) e.textContent = v; });
    set('place', m.phase === 'ride' ? `ROAD TO ${m.turfName.toUpperCase()}` : m.turfName.toUpperCase());
    set('owner', m.phase === 'taken' ? 'BAD FOX MC' : m.rival.name.toUpperCase());
    set('infl', `${m.influence[m.turfKey]}%`);
    root.querySelector('.c-l2')?.style.setProperty('--c', m.phase === 'taken' ? '#F2672A' : m.rival.color);
    set('dist', `${m.distCap} M`); set('jdist', `${Math.max(0, m.junctionIn)} M`);
    set('us', m.inRing.crew); set('them', m.inRing.rival); set('pct', `${Math.round(m.ctl * 100)}% CONTROL`);
    set('phase', m.phase === 'taken' ? 'TAKEN' : m.phase === 'fight' ? `TURF WAR · ${m.turfName.toUpperCase()}` : 'APPROACH');
    set('next', m.phase === 'taken' ? 'NEXT: WATER TOWER' : `${m.turfName.toUpperCase()} · ${m.distCap} M`);
    root.querySelectorAll('[data-a="left"]').forEach(e => { e.textContent = mmss(m.attack.left); });
    root.querySelectorAll('[data-ch]').forEach(e => { const u = m.crew[+e.dataset.ch]; if (u) { e.style.width = u.hp + '%'; e.classList.toggle('low', u.hp < 35); } });
    root.querySelectorAll('[data-cs]').forEach(e => { const u = m.crew[+e.dataset.cs]; if (u) e.textContent = u.state.toUpperCase(); });
    root.querySelectorAll('.c-spd .seg u').forEach((u, i) => u.classList.toggle('on', i < Math.round(m.speed / 120 * 12)));
    if (built?.mini) drawMini(built.mini, 360, 360, { water: 'rgba(70,120,140,.55)', built: 'rgba(255,255,255,.12)', road: 'rgba(255,255,255,.85)', roadW: 7, turfW: 40, turfAlpha: '44', route: '#F2672A', routeDash: [10, 7], scale: 0.48, me: '#fff', meStroke: '#F2672A', crew: '#F2672A', dot: 5, branches: true, dy: 40 });
    // event feed: knockdowns and turf changes, like a broadcast kill feed
    if (built && sp?.units && root.querySelector('.c-feed')) {
      for (const u of sp.units) { const was = built.ko.get(u) || 0; if (u.ko && !was) feed.unshift({ t: performance.now(), txt: u.team === 'rival' ? `${m.rival.short.toUpperCase()} RIDER DOWN` : `${u.player ? 'YOU' : c.core.pad4(u.info.n)} DOWN`, cls: u.team }); built.ko.set(u, u.ko); }
      if (m.phase === 'taken' && !built.taken) { built.taken = 1; feed.unshift({ t: performance.now(), txt: `${m.turfName.toUpperCase()} TAKEN`, cls: 'crew big' }); }
      const ul = root.querySelector('.c-feed'), html = feed.slice(0, 5).filter(f => performance.now() - f.t < 9000).map(f => `<li class="${f.cls}">${esc(f.txt)}</li>`).join('');
      if (ul.innerHTML !== html) ul.innerHTML = html;
    }
    // telestrator: arrows from the fork to each road's label
    const tele = root.querySelector('.c-tele');
    if (tele) {
      const r = c.game.stage.getBoundingClientRect(); tele.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
      const j = roadPoint(JUNCTION.s, 0), p = j && project(j.x, j.y, j.z);
      if (p) {
        const tgt = { left: [p.x - r.width * 0.26, p.y - r.height * 0.12], straight: [p.x, p.y - r.height * 0.3], right: [p.x + r.width * 0.26, p.y - r.height * 0.12] };
        for (const [d, [tx, ty0]] of Object.entries(tgt)) {
          const ty = Math.max(ty0, r.height * 0.38);
          const path = tele.querySelector(`[data-tl="${d}"]`), lab = root.querySelector(`[data-tlab="${d}"]`);
          const sx = p.x + (d === 'left' ? -18 : d === 'right' ? 18 : 0), cx = d === 'straight' ? p.x : (sx + tx) / 2, cy = d === 'straight' ? (p.y + ty) / 2 : p.y - 6;
          path.setAttribute('d', `M${sx},${p.y - 4} Q${cx},${cy} ${tx},${ty + 30}`);
          lab.style.transform = `translate(${tx}px,${ty}px) translate(-50%,-100%)`;
        }
      }
    }
  },
};
