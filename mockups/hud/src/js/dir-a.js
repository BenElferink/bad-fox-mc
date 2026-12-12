// Direction A: Burner first. The world is the HUD: almost nothing on screen while you ride, markers live in the
// world, and everything else (map, jobs, crew, market, garage, settings) is an app on your Burner phone.
import { LISTINGS, FLOOR, CHAT, OBJECTIVES, JUNCTION, NODES, ACTIONS } from './data.js';

const APPS = [['map', 'Map', 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14'], ['jobs', 'Jobs', 'M4 7h16v12H4zM9 7V4h6v3'], ['crew', 'Crew', 'M4 5h16v11H9l-5 4z'], ['burner', 'Backlot', 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0'], ['garage', 'Garage', 'M3 10l9-6 9 6v10H3zM7 20v-6h10v6'], ['pause', 'Settings', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3']];
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ADA = '₳';

function phone(app, m, c, inner, { mode = 'full' } = {}) {
  const { glyph } = c.core;
  return `<div class="burner ${mode}" data-app="${app}"><div class="bz"><div class="scr">
    <div class="sb"><b>21:47</b><span>${icon('M2 18h3v3H2zM7 14h3v7H7zM12 10h3v11h-3zM17 6h3v15h-3z')}${icon('M2 8h18v9H2zM20 11h2v3h-2z')}</span></div>
    ${inner}
    <nav class="dock" aria-label="Burner apps">${APPS.map(([k, t, d]) => `<button data-go="${k}" class="${k === app ? 'on' : ''}">${icon(d)}<span>${t}</span></button>`).join('')}</nav>
  </div></div>
  <div class="ph-keys no-touch">${glyph('tabL', c.input)}<span>apps</span>${glyph('tabR', c.input)}<i></i>${glyph('back', c.input)}<span>put away</span></div></div>`;
}

function strip(m, c) {
  const { prompt } = c.core;
  return `<div class="a-strip">
    <div class="a-spd"><b data-k="speed">0</b><span>km/h</span></div>
    <div class="a-hp"><i data-w="hp"></i></div>
    <div class="a-meta"><span data-k="weapon"></span><span class="a-crewdots">${m.crew.map((u, i) => `<i data-cd="${i}"></i>`).join('')}</span></div>
  </div>
  <div class="a-where"><b data-k="district.name"></b><span class="a-own"><i style="background:var(--rv)"></i><span data-a="own"></span></span></div>
  <div class="a-peek no-touch" data-go="burner">${phone('home', m, c, '<div class="ph-lock"><b>21:47</b></div>', { mode: 'peek' })}<span class="a-pk">${prompt('phone', c.input, 'Burner')}</span></div>
  <div class="a-hints no-touch">${prompt('map', c.input)}${prompt('jobs', c.input)}${prompt('crew', c.input)}</div>
  ${touchPads(m, c)}`;
}
function touchPads(_m, _c) {
  return `<div class="touch a-touch">
    <div class="a-steer"><button data-touch="l" aria-label="Steer left">${icon('M15 5l-7 7 7 7')}</button><button data-touch="r" aria-label="Steer right">${icon('M9 5l7 7-7 7')}</button></div>
    <div class="a-throttle"><button data-touch="gas" aria-label="Throttle">${icon('M12 5v14M6 11l6-6 6 6')}</button><button data-touch="brake" aria-label="Brake">${icon('M12 19V5M6 13l6 6 6-6')}</button></div>
    <div class="a-acts"><button data-tap="atk">Swing</button><button data-tap="hop">Hop</button></div>
    <button class="a-tphone" data-go="burner" aria-label="Open the Burner">${icon('M7 2h10v20H7zM10 18h4')}</button>
  </div>`;
}

const SCREENS = {
  ride: (m, c, st = strip) => `${st(m, c)}<div class="a-pin" data-pin="cap"><div><i></i><b>${c.core.esc(m.turfName)}</b><span><span data-k="distCap"></span> m</span></div></div>`,
  turf: (m, c, st = strip) => `${st(m, c)}
    <div class="a-flag" data-pin="flag"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" pathLength="100" data-arc="ctl"/></svg>
      <div><span data-a="phase"></span><b data-a="pct"></b></div></div>
    <div class="a-prompts no-touch">${c.core.prompt('swing', c.input)}${c.core.prompt('hop', c.input)}${c.core.prompt('call', c.input)}</div>
    <div class="a-heads"></div>`,
  junction: (m, c, st = strip) => {
    const { esc, glyph, fill } = c.core, b = JUNCTION.branches;
    const arm = (x, cls) => `<div class="arm ${cls}" data-branch="${x.dir}"><span class="ar">${icon({ left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6', straight: 'M12 20V4M6 10l6-6 6 6', back: 'M12 4v16M6 14l6 6 6-6' }[x.dir])}</span><div><b>${esc(fill(x.to, m))}</b><small>${esc(fill(x.note, m))} · ${x.eta}</small></div>${glyph({ left: 'left', right: 'right', straight: 'straight', back: 'turnback' }[x.dir], c.input)}</div>`;
    return `${st(m, c)}<div class="a-sign" data-pin="junction"><div class="post"></div>${arm(b[1], 'up')}${arm(b[0], 'l')}${arm(b[2], 'r')}</div>
      <div class="a-tell">${c.input === 'touch' ? 'Tap a road, or steer into it' : 'Steer into a road to take it'} · ${glyph('turnback', c.input)} back to ${esc(b[3].to)}</div>`;
  },
  alert: (m, c, st = strip) => {
    const { esc, prompt } = c.core, a = m.attack;
    return `${st(m, c).replace('a-peek', 'a-peek gone')}<div class="a-buzz">${phone('home', m, c, `<div class="ph-lock"><b>21:47</b><span>Thursday, week 50</span>
      <div class="note urgent"><header><i style="background:${a.color}"></i><span>Crew chat</span><time>now</time></header><b>${esc(a.clubName)} are hitting ${esc(a.turfName)}</b><p>${a.crew} bikes at the tower yard. Hold it or it flips.</p><div class="clock"><span>Hold for</span><b data-a="left"></b></div></div>
      <div class="note"><header><i></i><span>$redline</span><time>4 min</time></header><p>Bluff Road. You and me. Now.</p></div></div>`, { mode: 'half' })}
      <div class="a-acts-k no-touch">${prompt('phone', c.input, 'Answer')}${prompt('call', c.input, 'Send the crew')}</div></div>`;
  },
  map: (m, c) => {
    const { esc, countySVG } = c.core, a = m.attack;
    return `<div class="a-dim"></div>${phone('map', m, c, `<div class="app map"><header><b>Map</b><span>${esc(m.district.name)}</span></header>
      <div class="mapwrap">${countySVG(m, { id: 'a-county', view: c.phone ? null : c.mapView || '-10 60 640 640', fit: c.mapFit })}</div>
      <div class="sheet"><i class="grab"></i><div class="row"><i class="sw" style="background:${a.color}"></i><div><b>${esc(a.turfName)}</b><small>Yours · under attack · <span data-a="left"></span></small></div><button class="btn">Set route</button></div>
      <div class="legend">${m.standings.map(s => `<span><i style="background:${s.color}"></i>${esc(s.short)} ${s.n}</span>`).join('')}</div></div></div>`)}`;
  },
  jobs: (m, c) => {
    const { esc, fill } = c.core;
    return `<div class="a-dim"></div>${phone('jobs', m, c, `<div class="app jobs"><header><b>Jobs</b><span>${OBJECTIVES.length} open</span></header><ul>${OBJECTIVES.map(o => `<li class="${o.urgent ? 'urgent' : ''}${o.live ? ' live' : ''}"><i class="k k-${o.kind.toLowerCase().replace(' ', '')}">${esc(o.kind)}</i><b>${esc(fill(o.title, m))}</b><p>${esc(fill(o.sub, m))}</p><small>${esc(o.reward)}${o.at !== 'slice' ? ' · ' + esc(NODES[o.at].name) : ''}</small></li>`).join('')}</ul></div>`)}`;
  },
  crew: (m, c) => {
    const { esc, prompt } = c.core;
    return `<div class="a-dim"></div>${phone('crew', m, c, `<div class="app crew"><header><div class="faces">${m.crew.map(u => `<img data-fox="${u.n}" alt="">`).join('')}</div><b>Bad Fox MC · road crew</b><span>${m.crew.length} riding</span></header>
      <div class="roster">${m.crew.map((u, i) => `<div class="mem"><img data-fox="${u.n}" alt=""><div><b>${u.you ? 'You' : esc(u.label)}${u.kind === 'prospect' ? '<em>prospect</em>' : u.kind === 'own' ? '<em>yours</em>' : ''}</b><small data-cs="${i}">${esc(u.state)}</small></div><span class="hpr"><i data-ch="${i}"></i></span></div>`).join('')}</div>
      <div class="chat">${CHAT.map(x => `<p class="${x.from === 'you' ? 'me' : ''}"><small>${esc(x.from)}</small>${esc(x.text)}</p>`).join('')}</div>
      <div class="cta">${prompt('call', c.input, 'Rally: everyone to me')}</div></div>`)}`;
  },
  burner: (m, c) => {
    const { esc, pad4 } = c.core;
    return `<div class="a-dim"></div>${phone('burner', m, c, `<div class="app market"><header><b>Backlot</b><span>Floor ${ADA}${FLOOR}</span></header>
      <div class="chips"><button class="on">Near you</button><button>Foxes</button><button>Wheels</button><button>Your listings</button></div>
      <div class="grid">${LISTINGS.map(l => `<div class="lst"><img data-fox="${l.n}" alt="Bad Fox ${l.n}"><b>${pad4(l.n)}</b><small>${esc(NODES[l.where].name)}</small><span>${ADA}${l.price.toLocaleString('en')}</span></div>`).join('')}</div>
      <p class="mock">Sample listings. Nothing is for sale or signed here.</p></div>`)}`;
  },
  garage: (m, c) => {
    const { esc, pad4 } = c.core, g = c.game, t = g.F.traitsOf(g.state.fox), b = m.bars;
    return `${phone('garage', m, c, `<div class="app garage"><header><b>Garage</b><span>Your foxes · your bikes</span></header>
      <div class="me"><img data-fox="${g.state.fox}" alt=""><div><b>Bad Fox ${pad4(g.state.fox)}</b><small>${esc(g.F.plain(t.Skin))} · ${esc(t.Back ? g.F.plain(t.Back) : 'Bare hands')}</small></div></div>
      <div class="foxes">${g.WALLET.foxes.map(n => `<img data-fox="${n}" class="${n === g.state.fox ? 'on' : ''}" alt="Bad Fox ${n}">`).join('')}</div>
      <h4>Back weapon</h4><dl class="wstat">${['reach', 'speed', 'damage'].map(k => `<dt>${k}</dt><dd><i style="width:${b[k] * 20}%"></i></dd>`).join('')}</dl>
      <h4>Bike</h4><div class="bikes">${g.BIKES.map((x, i) => `<button class="${i === g.state.bike ? 'on' : ''}">${esc(x.model)}</button>`).join('')}</div>
      <p class="mock">Guest bikes until the 3,000-bike mint.</p>
      <button class="btn wide">Ride out</button></div>`)}`;
  },
  pause: (m, c) => {
    const { esc, glyph } = c.core, show = ['gas', 'steer', 'boost', 'hop', 'swing', 'call', 'phone', 'map', 'pause'];
    return `<div class="a-dim deep"><div class="a-paused">Paused</div></div>${phone('pause', m, c, `<div class="app settings"><header><b>Settings</b><span>Session paused</span></header>
      <div class="menu"><button class="on">Resume</button><button>Controls</button><button>Audio and display</button><button>Leave to the clubhouse</button></div>
      <h4>Controls · ${c.input === 'pad' ? 'Gamepad' : c.input === 'touch' ? 'Touch' : 'Keyboard'}</h4>
      <dl class="binds">${show.map(k => `<dt>${esc(ACTIONS[k].label)}</dt><dd>${glyph(k, c.input)}</dd>`).join('')}</dl></div>`)}`;
  },
};

export { phone, icon, touchPads, SCREENS };
export default {
  name: 'Burner first',
  blurb: 'Almost no HUD. The road, the signs and the flags tell you where you are; everything else is an app on your Burner phone, which buzzes when your turf is hit.',
  screen(s, m, c) { return `<div class="a-root" style="--rv:${m.rival.color}">${SCREENS[s](m, c)}</div>`; },
  tick(s, m, root, c) {
    const { project, roadPoint, mmss } = c.core, sp = c.game.spot, own = root.querySelector('[data-a="own"]');
    if (own) own.textContent = m.phase === 'taken' ? 'Bad Fox turf' : m.phase === 'ride' ? `${m.rival.name} turf ahead` : `${m.rival.name} turf`;
    root.querySelectorAll('[data-cd]').forEach(e => { const u = m.crew[+e.dataset.cd]; e.style.setProperty('--h', u ? u.hp + '%' : '0'); e.classList.toggle('down', !!u?.down); });
    root.querySelectorAll('[data-a="left"]').forEach(e => { e.textContent = mmss(m.attack.left); });
    root.querySelectorAll('[data-ch]').forEach(e => { const u = m.crew[+e.dataset.ch]; if (u) e.style.width = u.hp + '%'; });
    root.querySelectorAll('[data-cs]').forEach(e => { const u = m.crew[+e.dataset.cs]; if (u) e.textContent = u.state; });
    const pin = (el, p, edge = true) => {
      if (!el || !p) return; const r = c.game.stage.getBoundingClientRect(), mg = 40;
      let x = p.x, y = p.y, off = !p.on; if (off && !edge) { el.hidden = true; return; } el.hidden = false;
      if (off) { x = Math.min(r.width - mg, Math.max(mg, x)); y = Math.min(r.height - 120, Math.max(mg, y)); }
      el.classList.toggle('off', off); el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    };
    if (sp?.CAP) {
      const cap = sp.CAP, gy = roadPoint(150)?.y ?? 0;
      pin(root.querySelector('[data-pin="cap"]'), project(cap.x, gy + 4.5, cap.z));
      const fl = root.querySelector('[data-pin="flag"]');
      if (fl) {
        pin(fl, project(cap.x, gy + 6.5, cap.z));
        fl.querySelector('[data-arc]').style.strokeDasharray = `${(m.ctl * 100).toFixed(1)} 100`;
        fl.querySelector('[data-a="phase"]').textContent = m.phase === 'taken' ? 'Taken' : m.phase === 'fight' ? `${m.inRing.crew} v ${m.inRing.rival}` : 'Their corner';
        fl.querySelector('[data-a="pct"]').textContent = Math.round(m.ctl * 100) + '%';
        fl.classList.toggle('won', m.phase === 'taken');
      }
      const heads = root.querySelector('.a-heads');
      if (heads) {
        if (heads.children.length !== sp.units.length) heads.innerHTML = sp.units.map(u => `<i class="${u.team}${u.player ? ' me' : ''}"><u></u></i>`).join('');
        sp.units.forEach((u, i) => { const e = heads.children[i]; const show = !u.gone && !u.mounted && !u.player && (u.hp < u.max || u.team === 'rival'); if (!show) { e.hidden = true; return; } const p = project(u.x, (roadPoint(150)?.y ?? 0) + 2.1, u.z); e.hidden = !p.on; e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`; e.firstChild.style.width = (u.hp / u.max * 100) + '%'; e.classList.toggle('ko', !!u.ko); });
      }
    }
    const sign = root.querySelector('[data-pin="junction"]');
    if (sign) { const j = roadPoint(JUNCTION.s, 6.5); const p = j && project(j.x, j.y + 2.4, j.z); if (p) { sign.hidden = !p.on; const d = Math.hypot(c.game.camera.position.x - j.x, c.game.camera.position.z - j.z); sign.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) scale(${Math.min(1.15, Math.max(0.55, 26 / d)).toFixed(3)})`; } }
  },
};
