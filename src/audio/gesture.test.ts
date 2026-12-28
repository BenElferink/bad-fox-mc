/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { armFirstGesture, mutedBefore } from './gesture';

function fakeDoc() {
  const h = new Map<string, Set<(e: any) => void>>();
  return {
    addEventListener: (t: string, f: (e: any) => void) => { (h.get(t) ?? h.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: (e: any) => void) => { h.get(t)?.delete(f); },
    fire: (type: string, e: object = {}) => [...(h.get(type) ?? [])].forEach(f => f({ type, ...e })),
    count: () => [...h.values()].reduce((n, s) => n + s.size, 0),
  };
}

describe('first gesture', () => {
  it('starts once on the first pointerdown, then disarms both listeners', () => {
    const d = fakeDoc(), start = mock();
    armFirstGesture(d, start);
    d.fire('pointerdown'); d.fire('pointerdown'); d.fire('keydown', { key: 'a' });
    expect(start).toHaveBeenCalledTimes(1);
    expect(d.count()).toBe(0);
  });
  it('starts on a key press but not on a modifier alone', () => {
    const d = fakeDoc(), start = mock();
    armFirstGesture(d, start);
    d.fire('keydown', { key: 'Shift' }); d.fire('keydown', { key: 'Meta' });
    expect(start).not.toHaveBeenCalled();
    d.fire('keydown', { key: 'Enter' });
    expect(start).toHaveBeenCalledTimes(1);
  });
  it('ignores gestures on the toggle, so its own click is the only one that counts', () => {
    const d = fakeDoc(), start = mock(), toggle = {};
    armFirstGesture(d, start, t => t === toggle);
    d.fire('pointerdown', { target: toggle }); d.fire('keydown', { key: ' ', target: toggle });
    expect(start).not.toHaveBeenCalled();
    d.fire('pointerdown', { target: {} });
    expect(start).toHaveBeenCalledTimes(1);
  });
  it('can be disarmed', () => {
    const d = fakeDoc(), start = mock();
    armFirstGesture(d, start)();
    d.fire('pointerdown');
    expect(start).not.toHaveBeenCalled();
  });
});

describe('remembered off', () => {
  const g = globalThis as { localStorage?: unknown };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const stub = (value: unknown) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
  afterEach(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete g.localStorage; });
  const store = (v: string | null) => stub({ getItem: () => v });
  it('wins: bfmc.muted=1 means no auto-start', () => { store('1'); expect(mutedBefore()).toBe(true); });
  it('is off by default or when set to 0', () => { store(null); expect(mutedBefore()).toBe(false); store('0'); expect(mutedBefore()).toBe(false); });
  it('does not throw when storage is blocked', () => {
    stub({ getItem: () => { throw new Error('blocked'); } });
    expect(mutedBefore()).toBe(false);
  });
});
