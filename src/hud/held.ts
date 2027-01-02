// What the fingers hold, as the ride has it (#30). Pure, no DOM, so it can be tested: a thumb is one pointer, a control is
// held while any pointer holds it, Boost is a latch, and a menu that opens takes every control away (the ride lets go of
// them when it is told). `send` is the HUD's `onControl`.
import type { HudControl } from './mount';

export type HeldControl = 'l' | 'r' | 'gas' | 'brake';

export function createHeld(send: (c: HudControl) => void) {
  const pointers = new Map<number, HeldControl>();
  let boost = false, menu: boolean | null = null;
  const isHeld = (c: HeldControl): boolean => [...pointers.values()].includes(c);
  const down = (c: HeldControl, d: boolean): void => send({ control: c, down: d });
  return {
    get boost(): boolean { return boost; },
    /** what the ride was last told: a menu is open, or not; null before the first word */
    get menu(): boolean | null { return menu; },
    /** the controls held right now */
    held(): HeldControl[] { return [...new Set(pointers.values())]; },
    isHeld,
    /** a pointer goes down on a control; the ride hears it once, however many fingers hold the same one */
    press(id: number, c: HeldControl): void {
      this.release(id);
      const was = isHeld(c);
      pointers.set(id, c);
      if (!was) down(c, true);
    },
    /** a pointer ends (up, cancelled, lost): the control it held, when no other pointer still holds it, else null */
    release(id: number): HeldControl | null {
      const c = pointers.get(id);
      if (c === undefined) return null;
      pointers.delete(id);
      if (isHeld(c)) return null;
      down(c, false);
      return c;
    },
    /** Boost is latched: a tap turns it on, the next turns it off */
    toggleBoost(): boolean {
      boost = !boost;
      send({ control: 'boost', down: boost });
      return boost;
    },
    /** a menu opens or closes; said once per change. Opening one clears what the HUD thinks is held (the ride does the same) */
    setMenu(open: boolean): void {
      if (menu === open) return;
      menu = open;
      if (open) { pointers.clear(); boost = false; }
      send({ menu: open });
    },
    /** let go of everything (a hidden tab, a window that lost focus, the HUD taken down): the gas first of all */
    releaseAll(): void {
      for (const c of this.held()) down(c, false);
      pointers.clear();
      if (boost) send({ control: 'boost', down: false });
      boost = false;
    },
    /** the ride started listening after the HUD had spoken: say it all again */
    resend(): void {
      if (menu === null) return;
      send({ menu });
      if (menu) return;
      if (boost) send({ control: 'boost', down: true });
      for (const c of this.held()) down(c, true);
    },
  };
}
