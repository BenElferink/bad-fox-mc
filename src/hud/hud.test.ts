import { describe, expect, it } from 'bun:test';
import { COUNTY, OBJECTIVES, sampleState, stagedState } from './fixture';
import { HIT_R, boxDist, labelOf, LABEL_FIT, LABEL_PAN, MIN_LABEL_PX, MIN_TAP_PX, PAN_MIN_H_PX, PAN_UNITS_H, discHitsBox, fitBox, labelBox, onScreen, panWindow, placeLabels, segHitsBox } from './mapview';
import { ACTIONS, SCREEN_ACTIONS, accessibleName, esc, glyph, prompt } from './input';
import type { ActionId } from './input';
import { readFileSync } from 'node:fs';
import { recoverEvents, applyIntent, isCompact, isRoad, keyIntent, padIntents, stepFocus } from './nav';
import { SCREENS, clamp, crewLabel, fill, mmss, pad4, roadScreen, standings } from './state';
import type { InputMode, Screen } from './state';
import { structureKey } from './struct';
import { render } from './views';

const INPUTS: InputMode[] = ['kb', 'pad', 'touch'];

describe('the typed state and its fixture', () => {
  it('has an owner and an influence for every turf, and every road joins two known nodes', () => {
    const s = sampleState();
    for (const t of COUNTY.turfs) { expect(s.owners[t]).toBeDefined(); expect(s.influence[t]).toBeGreaterThan(0); expect(COUNTY.nodes[t]).toBeDefined(); }
    for (const [a, b] of COUNTY.roads) { expect(COUNTY.nodes[a]).toBeDefined(); expect(COUNTY.nodes[b]).toBeDefined(); }
    for (const o of OBJECTIVES) if (o.at !== 'slice') expect(COUNTY.nodes[o.at]).toBeDefined();
  });
  it('counts turf per club, biggest first, with ours ahead on a tie', () => {
    const st = standings(sampleState());
    expect(st.reduce((n, c) => n + c.n, 0)).toBe(COUNTY.turfs.length);
    expect(st.map((c) => c.n)).toEqual([...st.map((c) => c.n)].sort((a, b) => b - a));
    expect(st.find((c) => c.me)!.n).toBe(3);
  });
  it('formats the little things', () => {
    expect(pad4(7)).toBe('#0007'); expect(mmss(72)).toBe('1:12'); expect(mmss(-4)).toBe('0:00'); expect(clamp(9, 0, 5)).toBe(5);
    expect(fill('Take {turf} from {club}', sampleState())).toBe('Take Gull Street from Dockside Kings');
    expect(crewLabel(sampleState().crew[0]!)).toBe('You');
  });
  it('picks the road screen from the game', () => {
    expect(roadScreen(sampleState())).toBe('ride');
    expect(roadScreen(stagedState('junction'))).toBe('junction');
    expect(roadScreen(stagedState('turf'))).toBe('turf');
    expect(roadScreen(stagedState('alert'))).toBe('alert');
    expect(roadScreen({ ...stagedState('turf'), buzz: true })).toBe('turf');
  });
  it('re-renders only when the structure changes, not the numbers', () => {
    const a = sampleState(), b = { ...a, speedKmh: 12, hp: 40, turf: { ...a.turf, distM: 3, control: 0.5 } };
    for (const sc of SCREENS) expect(structureKey(b, sc), sc).toBe(structureKey(a, sc));
    expect(structureKey({ ...a, garage: { ...a.garage, bike: 2 } }, 'garage')).not.toBe(structureKey(a, 'garage'));
    expect(structureKey({ ...a, crew: a.crew.slice(1) }, 'ride')).not.toBe(structureKey(a, 'ride'));
  });
  it('the redraw key holds what the showing screen draws, and nothing else', () => {
    const a = sampleState();
    const chat = (n: string) => ({ ...a, chat: [...a.chat.slice(0, -1), { from: 'x', text: n }] });
    // a chat at its full length still shows a new message in the Crew app, and does not redraw the road
    expect(structureKey(chat('one'), 'crew')).not.toBe(structureKey(chat('two'), 'crew'));
    expect(structureKey(chat('one'), 'ride')).toBe(structureKey(chat('two'), 'ride'));
    // a changed listing shows in the Backlot; a new listing does not redraw the road mid-ride
    const lst = { ...a, listings: a.listings.map((l, i) => (i ? l : { ...l, price: l.price + 1 })) };
    expect(structureKey(lst, 'burner')).not.toBe(structureKey(a, 'burner'));
    expect(structureKey({ ...a, listings: [...a.listings, a.listings[0]!] }, 'ride')).toBe(structureKey(a, 'ride'));
    // "you are here" moves on the map
    const here = COUNTY.turfs.find((t) => t !== a.here)!;
    expect(structureKey({ ...a, here }, 'map')).not.toBe(structureKey(a, 'map'));
    expect(structureKey({ ...a, here }, 'ride')).toBe(structureKey(a, 'ride'));
    // a turf that changes hands shows on the map, not on the road; a job's words show in Jobs
    const t0 = COUNTY.turfs[0]!, flip = { ...a, owners: { ...a.owners, [t0]: a.owners[t0] === 'ic' ? 'zz' : 'ic' } };
    expect(structureKey(flip, 'map')).not.toBe(structureKey(a, 'map')); expect(structureKey(flip, 'ride')).toBe(structureKey(a, 'ride'));
    const job = { ...a, objectives: a.objectives.map((o, i) => (i ? o : { ...o, sub: o.sub + '!' })) };
    expect(structureKey(job, 'jobs')).not.toBe(structureKey(a, 'jobs')); expect(structureKey(job, 'ride')).toBe(structureKey(a, 'ride'));
  });
  it('a state that names a club, node or listing place it does not carry draws without throwing', () => {
    const a = sampleState(), gone = 'nowhere';
    const s = sampleState({
      turf: { ...a.turf, rival: gone }, listings: a.listings.map((l) => ({ ...l, where: gone })), here: gone,
      objectives: a.objectives.map((o) => (o.at === 'slice' ? o : { ...o, at: gone })), attack: a.attack ? { ...a.attack, turf: gone, club: gone } : null,
      owners: { ...a.owners, [COUNTY.turfs[0]!]: gone }, county: { ...a.county, turfs: [...a.county.turfs, gone], roads: [...a.county.roads, [gone, COUNTY.turfs[0]!] as [string, string]] },
    });
    for (const sc of SCREENS) for (const compact of [false, true]) expect(() => render(sc, s, { input: 'kb', compact }), sc).not.toThrow();
  });
  it('a phone in landscape is up to 900 px wide or up to 500 px tall (932 x 430 and 956 x 440 are phones; a 1600 x 900 window is not)', () => {
    expect(isCompact(667, 375)).toBe(true); expect(isCompact(844, 390)).toBe(true);
    expect(isCompact(932, 430)).toBe(true); expect(isCompact(956, 440)).toBe(true);
    expect(isCompact(1600, 900)).toBe(false); expect(isCompact(1024, 768)).toBe(false); expect(isCompact(0, 0)).toBe(false);
    // the stylesheets say the same
    for (const f of ['burner.css', 'hud.css', 'tokens.css']) expect(readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'), f).toContain('@container hud ((max-width: 900px) or (max-height: 500px))');
  });
});

describe('input prompts', () => {
  it('every action has a binding on all three inputs', () => {
    for (const [id, a] of Object.entries(ACTIONS)) { expect(a.key.length, id).toBeGreaterThan(0); expect(a.pad.length, id).toBeGreaterThan(0); expect(a.touch, id).not.toBe(''); }
  });
  it('draws keycaps, generic gamepad glyphs or the touch name', () => {
    expect(glyph('map', 'kb')).toContain('<kbd>M</kbd>');
    expect(glyph('map', 'pad')).toContain('pad-sys');
    expect(glyph('map', 'touch')).toContain('Map');
    expect(glyph('phone', 'pad')).toContain('pad-dpad');
  });
  it('never names a console or a colour on a gamepad glyph', () => {
    for (const id of Object.keys(ACTIONS) as ActionId[]) expect(glyph(id, 'pad')).not.toMatch(/xbox|playstation|nintendo|cross|circle button|triangle|square/i);
  });
  it('gives every glyph a screen-reader name and escapes labels', () => {
    for (const i of INPUTS) expect(glyph('gas', i)).toContain('aria-label=');
    expect(accessibleName('phone', 'pad')).toBe('D-pad up');
    expect(prompt('map', 'kb', '<b>x</b>')).toContain('&lt;b&gt;');
    expect(esc(`"&'<`)).toBe('&quot;&amp;&#39;&lt;');
  });
});

describe('navigation', () => {
  it('opens and closes the Burner apps with their keys', () => {
    expect(keyIntent('m', 'ride')).toEqual({ t: 'open', screen: 'map' });
    expect(keyIntent('P', 'ride')).toEqual({ t: 'open', screen: 'burner' });
    expect(applyIntent('map', { t: 'open', screen: 'map' })).toBeNull();
    expect(applyIntent('ride', { t: 'open', screen: 'crew' })).toBe('crew');
  });
  it('Esc pauses from the road and steps back out of an app', () => {
    expect(applyIntent('ride', keyIntent('Escape', 'ride')!)).toBe('pause');
    expect(applyIntent('jobs', keyIntent('Escape', 'jobs')!)).toBeNull();
    expect(applyIntent('pause', { t: 'pause' })).toBeNull();
  });
  it('Q and E move between apps and wrap, but only on a Burner app', () => {
    expect(applyIntent('map', keyIntent('e', 'map')!)).toBe('jobs');
    expect(applyIntent('map', keyIntent('q', 'map')!)).toBe('pause');
    expect(keyIntent('e', 'ride')).toBeNull();
    expect(keyIntent('q', 'turf')).toBeNull();
  });
  it('A and D (and the side arrows) take the left and right road at a fork, 1 and 2 go straight or turn back, and only at a fork', () => {
    expect(keyIntent('a', 'junction')).toEqual({ t: 'branch', dir: 'left' });
    expect(keyIntent('ArrowRight', 'junction')).toEqual({ t: 'branch', dir: 'right' });
    expect(keyIntent('1', 'junction')).toEqual({ t: 'branch', dir: 'straight' });
    expect(keyIntent('2', 'junction')).toEqual({ t: 'branch', dir: 'back' });
    expect(keyIntent('a', 'ride')).toBeNull();
  });
  it('the bike\'s gas and brake keys (W, S, up, down) never choose a road at a fork', () => {
    for (const k of ['w', 'W', 's', 'S', 'ArrowUp', 'ArrowDown']) expect(keyIntent(k, 'junction')).toBeNull();
    // (and the pad's stick up and down, which are the bike's wheel controls)
    const none = new Array(16).fill(false);
    expect(padIntents(none, none, [0, -0.9], 'junction')).toEqual([]);
    expect(padIntents(none, none, [0, 0.9], 'junction')).toEqual([]);
    const press = (i: number) => none.map((_, j) => j === i);
    expect(padIntents(none, press(1), [0, 0], 'junction')).toEqual([{ t: 'branch', dir: 'straight' }]);
    expect(padIntents(none, press(0), [0, 0], 'junction')).toEqual([{ t: 'branch', dir: 'back' }]);
  });
  it('keys mean the same on any keyboard layout: the key code wins over the letter', () => {
    // a Hebrew layout types 'צ' on the M key
    expect(keyIntent('צ', 'ride', false, 'KeyM')).toEqual({ t: 'open', screen: 'map' });
    expect(keyIntent('ק', 'ride', false, 'KeyR')).toEqual({ t: 'rally' });
    expect(keyIntent('1', 'junction', false, 'Digit1')).toEqual({ t: 'branch', dir: 'straight' });
    expect(keyIntent('Escape', 'ride', false, 'Escape')).toEqual({ t: 'back' });
  });
  it('the bike\'s own keys never mean anything else on a road screen (a fork included, apart from steering A and D)', () => {
    for (const a of ['gas', 'brake', 'hop', 'boost', 'lookback', 'wheelUp', 'wheelDown', 'swap', 'swing'] as const) {
      for (const k of ACTIONS[a].key) for (const sc of ['ride', 'junction', 'turf', 'alert'] as const) expect(keyIntent(k, sc), `${a} ${k} on ${sc}`).toBeNull();
    }
  });
  it('a stick already over when the fork appears, or still over after a choice, chooses nothing; a fresh push does', () => {
    const none = new Array(16).fill(false);
    expect(padIntents(none, none, [-0.9, 0], 'junction', [-0.9, 0])).toEqual([]);
    expect(padIntents(none, none, [-0.9, 0], 'junction', [0, 0])).toEqual([{ t: 'branch', dir: 'left' }]);
    expect(padIntents(none, none, [0.9, 0], 'junction', [0.3, 0])).toEqual([{ t: 'branch', dir: 'right' }]);
    expect(padIntents(none, none, [0.9, 0], 'junction', [0.9, 0])).toEqual([]);
  });
  it('the wheel prompts follow the ride: stick back lifts the front, forward puts it down', () => {
    expect(ACTIONS.wheelUp.pad).toEqual(['LS↓']); expect(ACTIONS.wheelDown.pad).toEqual(['LS↑']);
  });
  it('ignores held keys, Esc included (a held Esc must not flicker the pause menu), and Backspace is Back on the road in the pause menu only', () => {
    expect(keyIntent('m', 'ride', true)).toBeNull();
    expect(keyIntent('Escape', 'ride', true)).toBeNull();
    expect(keyIntent('Escape', 'ride')).toEqual({ t: 'back' });
    expect(keyIntent('Backspace', 'pause')).toEqual({ t: 'recover' });
    expect(keyIntent('Backspace', 'pause', true)).toBeNull();
    expect(keyIntent('Backspace', 'ride')).toBeNull();
  });
  it('arrow keys step focus in menus, not on the road', () => {
    expect(keyIntent('ArrowDown', 'pause')).toEqual({ t: 'focus', delta: 1 });
    expect(keyIntent('ArrowDown', 'ride')).toBeNull();
    expect(stepFocus(-1, 1, 4)).toBe(0); expect(stepFocus(-1, -1, 4)).toBe(3); expect(stepFocus(3, 1, 4)).toBe(0); expect(stepFocus(0, -1, 4)).toBe(3); expect(stepFocus(0, 1, 0)).toBe(-1);
  });
  it('maps gamepad buttons: the D-pad opens things on the road and steps focus in a menu', () => {
    const none = new Array(16).fill(false), press = (i: number) => none.map((_, j) => j === i);
    expect(padIntents(none, press(12), [0, 0], 'ride')).toEqual([{ t: 'open', screen: 'burner' }]);
    expect(padIntents(none, press(12), [0, 0], 'crew')).toEqual([{ t: 'focus', delta: -1 }]);
    expect(padIntents(none, press(9), [0, 0], 'ride')).toEqual([{ t: 'pause' }]);
    expect(padIntents(none, press(1), [0, 0], 'map')).toEqual([{ t: 'back' }]);
    expect(padIntents(none, press(1), [0, 0], 'ride')).toEqual([]);
    expect(padIntents(none, press(5), [0, 0], 'jobs')).toEqual([{ t: 'tab', delta: 1 }]);
  });
  it('the stick picks a road at the fork and steps menu focus once per push', () => {
    const none = new Array(16).fill(false);
    expect(padIntents(none, none, [-0.9, 0], 'junction')).toEqual([{ t: 'branch', dir: 'left' }]);
    expect(padIntents(none, none, [0, 0.9], 'pause', [0, 0])).toEqual([{ t: 'focus', delta: 1 }]);
    expect(padIntents(none, none, [0, 0.9], 'pause', [0, 0.9])).toEqual([]);
  });
  it('knows road from overlay', () => { expect(SCREENS.filter(isRoad)).toEqual(['ride', 'junction', 'turf', 'alert']); });
});

describe('the ten screens', () => {
  for (const screen of SCREENS) {
    for (const input of INPUTS) {
      for (const compact of [false, true]) {
        it(`${screen} · ${input} · ${compact ? 'phone' : 'desktop'} renders whole`, () => {
          const html = render(screen, stagedState(screen), { input, compact });
          expect(html).toContain(`data-screen="${screen}"`);
          expect(html).not.toMatch(/undefined|NaN|\[object/);
          // balanced tags: every button opened is closed
          expect((html.match(/<button/g) ?? []).length).toBe((html.match(/<\/button>/g) ?? []).length);
          expect((html.match(/<svg/g) ?? []).length).toBe((html.match(/<\/svg>/g) ?? []).length);
        });
      }
    }
  }
  it('keeps every element of the approved ride HUD', () => {
    const html = render('ride', stagedState('ride'), { input: 'kb', compact: false });
    for (const hook of ['ab-mini', 'wings', 'bezel', 'medal', 'b-crew', 'ab-strip', 'data-hud="speed"', 'data-hud="hp"', 'data-hud="weapon"', 'ab-enter', 'a-peek', 'ab-hints', 'a-pin', 'a-touch', 'a-steer', 'a-throttle', 'a-acts', 'a-tphone']) expect(html, hook).toContain(hook);
  });
  it('shows one patch per crew member, ours first', () => {
    const s = sampleState(), html = render('ride', s, { input: 'kb', compact: false });
    expect((html.match(/class="pt"/g) ?? []).length).toBe(s.crew.length);
    expect(html.indexOf('YOU')).toBeLessThan(html.indexOf('#3330'));
  });
  it('the fork offers every road with its prompt, and the way back', () => {
    const html = render('junction', stagedState('junction'), { input: 'kb', compact: false });
    for (const d of ['left', 'straight', 'right', 'back']) expect(html).toContain(`data-branch="${d}"`);
    expect(html).toContain('Bluff Road'); expect(html).toContain('Gull Street'); expect(html).toContain('The Marina'); expect(html).toContain('The clubhouse');
    expect(render('junction', stagedState('junction'), { input: 'touch', compact: false })).toContain('Tap a road');
  });
  it('the turf fight carries the control ring and its actions', () => {
    const html = render('turf', stagedState('turf'), { input: 'pad', compact: false });
    expect(html).toContain('data-hud="arc"'); expect(html).toContain('Swing'); expect(html).toContain('Rally the crew');
  });
  it('the alert buzzes the Burner with the clock and both answers', () => {
    const html = render('alert', stagedState('alert'), { input: 'kb', compact: false });
    expect(html).toContain('role="alert"'); expect(html).toContain('Ironworks Crows are hitting Water Tower'); expect(html).toContain('1:12'); expect(html).toContain('Send the crew');
  });
  it('shows the words the state carries and none of its own', () => {
    const s = sampleState({
      buzz: true,
      inbox: [{ from: 'Zed', time: '9 min', text: 'Marker line one', urgent: true }, { from: 'Quill', time: '1 min', text: 'Marker line two' }],
      market: { chips: ['Alpha', 'Beta'], note: 'Marker market note' },
      garage: { ...sampleState().garage, note: 'Marker garage note', fox: { n: 1203, skin: 'Rust', back: 'Marker back' } },
    });
    const alert = render('alert', s, { input: 'kb', compact: false });
    for (const t of ['Marker line one', 'Marker line two', 'Zed', 'Quill']) expect(alert).toContain(t);
    for (const t of ['Hold it or it flips', 'Bluff Road', 'tower yard']) expect(alert).not.toContain(t);
    const market = render('burner', s, { input: 'kb', compact: false });
    expect(market).toContain('Alpha'); expect(market).toContain('Marker market note'); expect(market).not.toContain('Near you'); expect(market).not.toContain('Sample listings');
    const garage = render('garage', s, { input: 'kb', compact: false });
    expect(garage).toContain('Marker garage note'); expect(garage).toContain('Marker back'); expect(garage).not.toContain('Guest bikes'); expect(garage).not.toContain('Bare hands');
    const none = render('garage', sampleState({ garage: { ...sampleState().garage, note: null } }), { input: 'kb', compact: false });
    expect(none).not.toContain('class="mock"');
  });
  it('touch players reach boost, and the pause legend names every working control', () => {
    const touch = render('ride', sampleState(), { input: 'touch', compact: false });
    expect(touch).toContain('data-toggle="boost"');
    for (const input of ['kb', 'pad', 'touch'] as InputMode[]) {
      const pause = render('pause', sampleState(), { input, compact: false });
      for (const a of ['gas', 'brake', 'steer', 'boost', 'hop', 'swing', 'call', 'map', 'jobs', 'crew', 'garage', 'phone', 'pause'] as ActionId[]) expect(pause).toContain(`<dt>${esc(ACTIONS[a].label)}</dt>`);
    }
  });
  it('no screen binds one key or button to two meanings', () => {
    expect(Object.keys(SCREEN_ACTIONS).sort()).toEqual([...SCREENS].sort());
    for (const [screen, actions] of Object.entries(SCREEN_ACTIONS)) {
      for (const field of ['key', 'pad'] as const) {
        const seen = new Map<string, string>();
        for (const a of actions) {
          // Esc is one key for pause and back; they are the same step
          for (const k of ACTIONS[a][field]) {
            const prev = seen.get(k);
            if (prev && !(k === 'Esc' && (a === 'pause' || prev === 'pause'))) throw new Error(`${screen}: ${field} ${k} is ${prev} and ${a}`);
            seen.set(k, a);
          }
        }
      }
    }
  });
  it('Back on the road closes the menu before the tap, so the ride does not drop it', () => {
    expect(recoverEvents(true)).toEqual([{ menu: false }, { tap: 'recover' }]);
    expect(recoverEvents(false)).toEqual([{ tap: 'recover' }]);
  });
  it('rally works on the road too, on R and the right bumper, and the pad bumper still means next app in an app', () => {
    for (const sc of ['ride', 'junction', 'turf', 'alert'] as const) {
      expect(keyIntent('r', sc)).toEqual({ t: 'rally' });
      expect(padIntents([], [false, false, false, false, false, true], [0, 0], sc).some((i) => i.t === 'rally')).toBe(true);
    }
    expect(padIntents([], [false, false, false, false, false, true], [0, 0], 'map').some((i) => i.t === 'rally')).toBe(false);
  });
  it('the pause menu has Back on the road for every input, and the controls list matches what the bikes do', () => {
    for (const input of ['kb', 'pad', 'touch'] as const) {
      const h = render('pause', sampleState(), { input, compact: false });
      expect(h).toContain('data-cmd="recover"'); expect(h).toContain('Back on the road');
      expect(h.includes('Look back')).toBe(input !== 'touch');
    }
    const kb = render('pause', sampleState(), { input: 'kb', compact: false });
    for (const k of ['<kbd>B</kbd>', '<kbd>F</kbd>', '<kbd>V</kbd>', '<kbd>Backspace</kbd>']) expect(kb).toContain(k);
    expect(kb).not.toContain('Swap traits');
    const champ = sampleState(); champ.garage.traitSwap = true;
    expect(render('pause', champ, { input: 'kb', compact: false })).toContain('<kbd>T</kbd>');
    expect(render('pause', champ, { input: 'touch', compact: false })).not.toContain('Swap traits');
  });
  it('rallies with R in the Crew app, and the Burner legend says Switch app', () => {
    expect(keyIntent('r', 'crew')).toEqual({ t: 'rally' });
    expect(keyIntent('q', 'crew')).toEqual({ t: 'tab', delta: -1 });
    const html = render('crew', sampleState(), { input: 'kb', compact: false });
    expect(html).toContain('Switch app'); expect(html).toContain('<kbd>R</kbd>');
    expect(render('crew', sampleState(), { input: 'touch', compact: false })).not.toContain('g-touch" role="img" aria-label="Rally"');
  });
  it('the map swatch is the holder\'s colour, jobs show the place once, the sample clock is daytime', () => {
    const s = sampleState(), map = render('map', s, { input: 'kb', compact: false });
    expect(map).toContain(`background:${s.clubs[s.owners[s.attack!.turf]!]!.color}`); expect(map).toContain('Yours');
    const jobs = render('jobs', s, { input: 'kb', compact: false });
    expect(jobs).not.toContain('Bluff Road · Bluff Road'); expect(jobs).toContain('+15 influence on Bluff Road');
  });
  it('map labels sit inside the map, never under a node, never over a road, and nearer their own node than any other (two-word names may break onto two lines)', () => {
    const C = sampleState().county, keys = [...C.turfs, 'hq'], places = placeLabels(C, keys), box = fitBox(C, places), boxes = keys.map((k) => labelBox(places[k]!, labelOf(C, k)));
    let onRoad = 0;
    keys.forEach((_, i) => {
      const b = boxes[i]!;
      expect(b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1).toBe(true);
      if (C.roads.some(([a, z]) => segHitsBox(C.nodes[a]!, C.nodes[z]!, b))) onRoad++;
      for (const n of Object.values(C.nodes)) expect(discHitsBox(n, b)).toBe(false);
    });
    expect(onRoad).toBe(0);
    keys.forEach((k, i) => { const own = boxDist(C.nodes[k]!, boxes[i]!); for (const [j, m] of Object.entries(C.nodes)) if (j !== k) expect(boxDist(m, boxes[i]!), `${k} is nearer to ${j}`).toBeGreaterThan(own); });
    keys.forEach((k, i) => { const b = boxes[i]!, n = C.nodes[k]!; expect(Math.hypot(Math.max(b.x0 - n.x, 0, n.x - b.x1), Math.max(b.y0 - n.y, 0, n.y - b.y1))).toBeLessThanOrEqual(70); });
  });
  it('map text and node taps keep their on-screen size at the smallest map the HUD draws', () => {
    // desktop pan window: PAN_UNITS_H units show over at least PAN_MIN_H_PX css px
    // (the label sizes are the ones the stylesheet sets)
    const css = readFileSync(new URL('./burner.css', import.meta.url), 'utf8');
    expect(css).toMatch(new RegExp(`\\.hud \\.county \\.tl \\{[^}]*font: 700 ${LABEL_FIT}px`));
    expect(css).toMatch(new RegExp(`\\.hud:not\\(\\.compact\\) \\.county \\.tl \\{ font-size: ${LABEL_PAN}px`));
    expect(onScreen(LABEL_PAN, PAN_MIN_H_PX)).toBeGreaterThanOrEqual(MIN_LABEL_PX);
    expect(onScreen(HIT_R * 2, PAN_MIN_H_PX)).toBeGreaterThanOrEqual(MIN_TAP_PX);
    // phone: the whole map fitted into the card (measured 500 x 311 css px on an 844 x 390 screen; 495 x 300 here)
    const C = sampleState().county, box = fitBox(C, placeLabels(C, [...C.turfs, 'hq'])), k = Math.min(495 / (box.x1 - box.x0), 300 / (box.y1 - box.y0));
    expect(LABEL_FIT * k).toBeGreaterThanOrEqual(MIN_LABEL_PX);
    expect(HIT_R * 2 * k).toBeGreaterThanOrEqual(MIN_TAP_PX);
  });
  it('the pan window starts on the player and stays inside the map', () => {
    const C = sampleState().county, box = fitBox(C, placeLabels(C, [...C.turfs, 'hq'])), w = panWindow([-9999, 9999], 0.9, box);
    expect(w.h).toBe(PAN_UNITS_H);
    expect(w.y + w.h).toBeLessThanOrEqual(box.y1 + 0.001);
    expect(panWindow([300, 300], 0.9, box).cx).toBe(300);
  });
  it('the map lists every turf and the standings, and sets a route', () => {
    const s = sampleState(), html = render('map', s, { input: 'kb', compact: false });
    expect((html.match(/class="t[ "]/g) ?? []).length).toBeGreaterThanOrEqual(COUNTY.turfs.length);
    for (const c of Object.values(s.clubs)) expect(html).toContain(c.short);
    expect(html).toContain('Set route'); expect(html).toContain('under attack');
  });
  it('jobs lists every objective with its reward', () => {
    const html = render('jobs', sampleState(), { input: 'kb', compact: false });
    for (const o of OBJECTIVES) expect(html).toContain(esc(o.reward));
    expect(html).toContain('5 open');
  });
  it('crew shows the roster, the chat and the rally button', () => {
    const html = render('crew', sampleState(), { input: 'kb', compact: false });
    expect(html).toContain('Rally: everyone to me'); expect(html).toContain('Crows rolled up'); expect(html).toContain('prospect'); expect(html).toContain('Down');
  });
  it('the Backlot says plainly that nothing is for sale', () => {
    const html = render('burner', sampleState(), { input: 'kb', compact: false });
    expect(html).toContain('Nothing is for sale or signed'); expect(html).toContain('₳1,250'); expect(html).toContain('Floor ₳145');
  });
  it('the garage marks the chosen fox and bike and offers Ride out', () => {
    const html = render('garage', sampleState(), { input: 'kb', compact: false });
    expect(html).toContain('nameplate'); expect(html).toContain('#1203'); expect(html).toContain('aria-pressed="true"'); expect(html).toContain('Ride out'); expect(html).toContain('Guest bikes until the 3,000-bike mint');
  });
  it('pause lists the controls for the input in use', () => {
    expect(render('pause', sampleState(), { input: 'kb', compact: false })).toContain('KEYBOARD');
    expect(render('pause', sampleState(), { input: 'pad', compact: false })).toContain('GAMEPAD');
    const t = render('pause', sampleState(), { input: 'touch', compact: false });
    expect(t).toContain('TOUCH'); for (const b of ['RESUME', 'CONTROLS', 'SETTINGS', 'LEAVE TO CLUBHOUSE']) expect(t).toContain(b);
    expect(t).toContain('aria-modal="true"');
  });
  it('escapes anything the game feeds it', () => {
    const s = sampleState({ chat: [{ from: '<img src=x onerror=1>', text: '"><script>1</script>' }] }), html = render('crew', s, { input: 'kb', compact: false });
    expect(html).not.toContain('<script>'); expect(html).not.toContain('<img src=x');
  });
  it('escapes the market chips, and a name with an ampersand or a quote is escaped once, not twice', () => {
    const evil = '<img src=x onerror=1>';
    const base = sampleState(), s = sampleState({ market: { ...base.market, chips: [evil, 'B'] } });
    expect(render('burner', s, { input: 'kb', compact: false })).not.toContain('<img src=x');
    const b0 = sampleState(), t = sampleState({ district: { ...b0.district, name: `Tom & Jerry's` }, clubs: { ...b0.clubs, [b0.player.club]: { ...b0.clubs[b0.player.club]!, name: `A "B" & C` } } });
    for (const sc of ['ride', 'pause'] as const) {
      const html = render(sc, t, { input: 'kb', compact: false });
      expect(html).not.toContain('&amp;amp;'); expect(html).not.toContain('&amp;#39;'); expect(html).not.toContain('&amp;quot;');
    }
    expect(render('pause', t, { input: 'kb', compact: false })).toContain('TOM &amp; JERRY&#39;S');
  });
  it('fills {turf} and {club} everywhere, and a name with $ patterns in it comes out as written', () => {
    const b1 = sampleState(), s = sampleState({ turf: { ...b1.turf, name: "A$&B$'C" } });
    expect(fill('{turf} and {turf}', s)).toBe("A$&B$'C and A$&B$'C");
  });
  it('the alert is one announcement (the note), and its ticking clock is a timer, not part of it', () => {
    const html = render('alert', sampleState(), { input: 'kb', compact: false });
    expect(html.match(/role="alert"/g)?.length).toBe(1);
    expect(html).toMatch(/role="timer"[^>]*>[\s\S]*?data-hud="attack-left"/);
    expect(html).not.toMatch(/role="alert"[^>]*class="a-buzz"|class="a-buzz"[^>]*role="alert"/);
  });
  it('every Burner app has the six-app dock, with the current one marked', () => {
    for (const app of ['map', 'jobs', 'crew', 'burner', 'garage', 'pause'] as Screen[]) {
      const html = render(app, sampleState(), { input: 'kb', compact: false });
      if (app === 'pause') continue; // pause is the back patch, not the phone
      for (const id of ['map', 'jobs', 'crew', 'burner', 'garage', 'pause']) expect(html).toContain(`data-go="${id}"`);
      expect(html).toContain('aria-current="page"');
    }
  });
  it('every control is a real button or has a name for a screen reader', () => {
    for (const screen of SCREENS) {
      const html = render(screen, stagedState(screen), { input: 'touch', compact: false });
      for (const m of html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)) {
        const attrs = m[1]!, inner = m[2]!.replace(/<[^>]+>/g, '').trim();
        expect(inner.length > 0 || /aria-label=/.test(attrs), `${screen}: ${attrs}`).toBe(true);
      }
    }
  });
});
