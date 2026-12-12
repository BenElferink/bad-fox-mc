// Direction A+B: Club Burner. A's clean ride and its Burner phone as the shell for everything off the road, worn in
// B's club colours: the crew ride as stitched patches, a chrome minimap with the badge's wings stays in the corner,
// road signs are enamel plates, and pause is the back patch. Nothing sits in the middle of the screen while you
// ride: the district rocker only shows for a moment when you enter one.
import A, { phone, touchPads, SCREENS as AS } from './dir-a.js';
import B, { rocker, wings, patch, SCREENS as BS } from './dir-b.js';

// when you entered the current district (the rocker plays for a few seconds after)
let entered = null, enterAt = 0;
const ENTER_MS = 3600;
function enterRocker(m, c) {
  // the clock starts when the HUD is first visible in a district, not while the game is still staging it
  if (document.getElementById('stage')?.classList.contains('staging')) return '';
  if (entered !== c.ui.world) { entered = c.ui.world; enterAt = performance.now(); }
  const t = performance.now() - enterAt; if (t > ENTER_MS) return '';
  const { esc } = c.core, owner = m.phase === 'taken' ? 'BAD FOX TURF' : `${m.rival.name.toUpperCase()} TURF`;
  return `<div class="ab-enter"><div style="animation-delay:-${Math.round(t)}ms">${rocker(esc(m.district.name.toUpperCase()), { w: 440, cls: 'top' })}<span>${esc(owner)}</span></div></div>`;
}

function frame(m, c, { peek = true } = {}) {
  const { esc, prompt } = c.core;
  return `${enterRocker(m, c)}
    <div class="b-mini ab-mini">${wings()}<div class="bezel"><canvas width="440" height="440"></canvas></div><div class="medal" data-b="count"></div></div>
    <div class="b-crew">${m.crew.map((u, i) => patch(u.n, i, `<b>${u.you ? 'YOU' : esc(u.label)}</b>${u.kind === 'prospect' ? '<em>PROSPECT</em>' : ''}`)).join('')}</div>
    <div class="a-strip ab-strip"><div class="a-spd"><b data-k="speed">0</b><span>km/h</span></div><div class="a-hp"><i data-w="hp"></i></div><div class="a-meta"><span class="wpn" data-k="weapon"></span></div></div>
    ${peek ? `<div class="a-peek no-touch" data-go="burner">${phone('home', m, c, '<div class="ph-lock"><b>21:47</b></div>', { mode: 'peek' })}<span class="a-pk">${prompt('phone', c.input, 'Burner')}</span></div>` : ''}
    <div class="ab-hints no-touch">${prompt('map', c.input)}${prompt('jobs', c.input)}${prompt('crew', c.input)}</div>
    ${touchPads(m, c)}`;
}
// A's road screens, drawn with the A+B frame in place of A's own strip
const onRoad = (s, opts) => (m, c) => AS[s](m, c, () => frame(m, c, opts));

const SCREENS = {
  ride: onRoad('ride'),
  turf: onRoad('turf'),
  junction: onRoad('junction'),
  alert: onRoad('alert', { peek: false }),
  // the paper map shows all of your district and the turf under attack, uncropped
  map: (m, c) => AS.map(m, { ...c, mapView: '-10 -10 620 720', mapFit: 'meet' }),
  jobs: AS.jobs, crew: AS.crew, burner: AS.burner,
  garage: (m, c) => { const { esc, pad4 } = c.core, g = c.game, t = g.F.traitsOf(g.state.fox);
    return `<div class="b-garage"><div class="nameplate"><small>BAD FOX</small><b>${pad4(g.state.fox)}</b><span>${esc(g.F.plain(t.Skin))}</span></div></div>${AS.garage(m, c)}`; },
  pause: BS.pause,
};

export default {
  name: 'Club Burner',
  blurb: 'A\'s clean ride and Burner phone, in B\'s club colours. Your crew ride as stitched patches, a chrome minimap stays in the corner, the district rocker shows only as you enter, and pause is your back patch.',
  screen(s, m, c) { return `<div class="a-root ab-root" style="--rv:${m.rival.color}">${SCREENS[s](m, c)}</div>`; },
  mount(s, root) { const cv = root.querySelector('.ab-mini canvas'); return cv ? { abMini: cv.getContext('2d') } : null; },
  tick(s, m, root, c, built) {
    A.tick(s, m, root, c); B.tick(s, m, root, c, null);
    // a real minimap: dark ground, roads at width, the next fork's branches, turf in club colours, pins, a big arrow
    if (built?.abMini) c.core.drawMini(built.abMini, 440, 440, {
      water: '#1f4a55', built: '#5c4838', road: '#efe2c8', roadW: 26, scale: 0.95, dy: 80,
      turfW: 96, turfAlpha: '99', ringW: 10, dot: 10, dotStroke: '#141011', crew: '#F2672A',
      branches: c.game.spot?.st && c.game.spot.st.s < c.core.JUNCTION_S + 12, branchRoad: '#c9b896',
      objective: '#efe2c8', pinStroke: '#141011', alert: '#d8432f',
      me: '#F2672A', meStroke: '#fff', meSize: 2.4,
    });
  },
};
