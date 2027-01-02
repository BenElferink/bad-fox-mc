import { describe, expect, it } from 'bun:test';
import { createHeld } from './held';
import type { HudControl } from './mount';

const make = () => {
  const sent: HudControl[] = [];
  return { sent, h: createHeld((c) => sent.push(c)) };
};
const gas = (down: boolean): HudControl => ({ control: 'gas', down });

describe('what the fingers hold', () => {
  it('a press sends the control once, and the end of that pointer lets it go', () => {
    const { h, sent } = make();
    h.press(1, 'gas');
    expect(sent).toEqual([gas(true)]);
    expect(h.release(1)).toBe('gas');
    expect(sent).toEqual([gas(true), gas(false)]);
    expect(h.held()).toEqual([]);
  });
  it('two thumbs on one control: it is let go only when both are up', () => {
    const { h, sent } = make();
    h.press(1, 'gas'); h.press(2, 'gas');
    expect(sent).toEqual([gas(true)]);
    expect(h.release(1)).toBeNull();
    expect(h.isHeld('gas')).toBe(true);
    expect(h.release(2)).toBe('gas');
    expect(sent).toEqual([gas(true), gas(false)]);
  });
  it('two thumbs on two controls are independent', () => {
    const { h, sent } = make();
    h.press(1, 'l'); h.press(2, 'gas');
    h.release(1);
    expect(h.held()).toEqual(['gas']);
    expect(sent).toEqual([{ control: 'l', down: true }, gas(true), { control: 'l', down: false }]);
  });
  it('a cancelled touch lets go like an up, and a pointer that was never held says nothing', () => {
    const { h, sent } = make();
    h.press(7, 'brake');
    expect(h.release(7)).toBe('brake');
    expect(h.release(7)).toBeNull();
    expect(h.release(99)).toBeNull();
    expect(sent).toEqual([{ control: 'brake', down: true }, { control: 'brake', down: false }]);
  });
  it('a pointer id that is reused moves to the new control and lets the old one go', () => {
    const { h, sent } = make();
    h.press(1, 'l'); h.press(1, 'r');
    expect(sent).toEqual([{ control: 'l', down: true }, { control: 'l', down: false }, { control: 'r', down: true }]);
    expect(h.held()).toEqual(['r']);
  });
  it('Boost is a latch: a tap on, the next off', () => {
    const { h, sent } = make();
    expect(h.toggleBoost()).toBe(true); expect(h.toggleBoost()).toBe(false);
    expect(sent).toEqual([{ control: 'boost', down: true }, { control: 'boost', down: false }]);
  });
  it('a menu opened with the gas held and Boost on: the HUD forgets both (the ride lets go of them when told) and says the menu once', () => {
    const { h, sent } = make();
    h.setMenu(false); h.press(1, 'gas'); h.toggleBoost();
    sent.length = 0;
    h.setMenu(true); h.setMenu(true);
    expect(sent).toEqual([{ menu: true }]);
    expect(h.held()).toEqual([]); expect(h.boost).toBe(false);
    // the finger that is still down, ending later, sends nothing (the ride already let go)
    expect(h.release(1)).toBeNull();
    sent.length = 0;
    h.setMenu(false);
    expect(sent).toEqual([{ menu: false }]);
    // and the closed menu brings back nothing that is no longer held: Boost shows off, not on
    expect(h.boost).toBe(false);
  });
  it('a hidden tab or a destroyed HUD lets go of everything, the gas first', () => {
    const { h, sent } = make();
    h.setMenu(false); h.press(1, 'gas'); h.press(2, 'l'); h.toggleBoost();
    sent.length = 0;
    h.releaseAll();
    expect(sent).toEqual([gas(false), { control: 'l', down: false }, { control: 'boost', down: false }]);
    expect(h.held()).toEqual([]); expect(h.boost).toBe(false);
    // a finger that comes up afterwards says nothing more
    sent.length = 0; h.release(1); h.release(2);
    expect(sent).toEqual([]);
  });
  it('the ride starts listening late: the menu, a latched boost and what is held are sent again', () => {
    const { h, sent } = make();
    h.resend();
    expect(sent).toEqual([]); // nothing was ever said
    h.setMenu(false); h.press(1, 'gas'); h.toggleBoost();
    sent.length = 0;
    h.resend();
    expect(sent).toEqual([{ menu: false }, { control: 'boost', down: true }, gas(true)]);
    sent.length = 0;
    h.setMenu(true);
    sent.length = 0;
    h.resend();
    expect(sent).toEqual([{ menu: true }]); // under a menu only the menu is said
  });
});
