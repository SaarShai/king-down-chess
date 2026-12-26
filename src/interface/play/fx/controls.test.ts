import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { bindControls } from './controls';
import { notch } from './slides';

class Fake extends EventTarget {
  dataset: Record<string, string> = {};
  constructor(private kinds: string[], private off = false) { super(); }
  closest(list: string) { return this.kinds.some(kind => list.split(', ').includes(kind)) ? this : null; }
  matches(list: string) { return this.off && list.includes(':disabled') || this.kinds.some(kind => list.split(', ').includes(kind)); }
  hasAttribute() { return false; }
  getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 40 }; }
}
const page = new EventTarget(), play = vi.fn(), pulse = vi.fn();
const send = (type: string, target: Fake, more = {}) => {
  const event = Object.assign(new Event(type), { isPrimary: true, button: 0, pointerId: 7, clientX: 50, clientY: 20, detail: 1, ...more });
  Object.defineProperty(event, 'target', { value: target }); page.dispatchEvent(event);
};
const names = () => play.mock.calls.map(call => call[0]);

beforeAll(() => { vi.stubGlobal('document', page); vi.stubGlobal('Element', Fake); bindControls(play, pulse); });
beforeEach(() => { vi.useFakeTimers(); play.mockClear(); });

it('goes down at the touch, comes up when the finger slides off, and goes down again when it returns', () => {
  const key = new Fake(['.kd-button']);
  send('pointerdown', key); expect(key.dataset).toHaveProperty('press'); expect(names()).toEqual(['press']);
  send('pointermove', key, { clientX: 160 }); expect(key.dataset).not.toHaveProperty('press');
  send('pointermove', key, { clientX: 90 }); expect(key.dataset).toHaveProperty('press');
  send('pointerup', key); vi.advanceTimersByTime(100);
  expect(key.dataset).not.toHaveProperty('press'); expect(names()).toEqual(['press', 'press', 'tick']);
});
it('gives no release click when the press is cancelled, and never leaves a key down', () => {
  const key = new Fake(['.kd-button']);
  send('pointerdown', key); send('pointercancel', key); vi.advanceTimersByTime(100);
  expect(key.dataset).not.toHaveProperty('press'); expect(names()).toEqual(['press']);
});
it('leaves a disabled button and a card alone, and starts a scroll over a list in silence', () => {
  for (const other of [new Fake(['.kd-button'], true), new Fake(['.kd-button', '.play-card'])]) { send('pointerdown', other); expect(other.dataset).toEqual({}); }
  send('pointerdown', new Fake(['.list-row'])); expect(play).not.toHaveBeenCalled();
});
it('holds the bolt at each place and never moves it backwards', () => {
  for (const place of [0, 1, 2]) expect(notch(place)).toBe(place);
  expect(notch(.2)).toBeLessThan(.2); expect(notch(.8)).toBeGreaterThan(.8);
  for (let x = 0; x < 2; x += .05) expect(notch(x + .05)).toBeGreaterThanOrEqual(notch(x));
});
it('writes no border-image: none, which the CSS build turns into an empty value', () => {
  for (const file of ['match.css', 'menus.css']) expect(readFileSync(new URL(`../oak/${file}`, import.meta.url), 'utf8')).not.toMatch(/border-image:\s*none/);
});
