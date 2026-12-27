import { expect, it } from 'vitest';
import { doubleHits } from './double-hit';

function page() {
  const listeners: Record<string, (event: never) => void> = {};
  let time = 0;
  const stray = doubleHits({ addEventListener: (type: string, listener: never) => { listeners[type] = listener; } } as never, () => time);
  const place = (sheet: object | null) => ({ closest: () => sheet });
  /** One press at a time and a place: does its click reach the page? */
  const press = (at: number, sheet: object | null, x = 10, detail = 1) => {
    let through = true;
    time = at;
    listeners.pointerdown({ target: place(sheet), clientX: x, clientY: 10 } as never);
    listeners.click({ detail, preventDefault() {}, stopImmediatePropagation() { through = false; } } as never);
    return through;
  };
  return { press, stray, later: (at: number) => { time = at; } };
}
const menu = {}, king = {};

it('accepts a fresh tap on a piece immediately but still protects the board when the choice closes', () => {
  const { press } = page(), choice = { dataset: { helpSheet: 'promotion' } };
  expect([press(0, null), press(40, choice), press(80, null)]).toEqual([true, true, false]);
});

it('keeps the second hit of a double tap away from the sheet that the first one opened', () => {
  const { press, stray } = page();
  expect([press(0, null), press(160, menu)]).toEqual([true, false]);
  expect(stray()).toBe(true);
  expect(press(320, menu)).toBe(false); // a third hit of the same finger
  expect(press(900, menu)).toBe(true);
  expect(stray()).toBe(false);
});

it('keeps the second hit away from the page behind a sheet that the first one closed', () => {
  const { press } = page();
  expect([press(0, king), press(100, menu)]).toEqual([true, false]);
});

it('counts each hit in one place of the page, in one sheet, far away, and later', () => {
  const { press } = page();
  expect([press(0, null), press(90, null), press(180, null)]).toEqual([true, true, true]);
  expect([press(1000, menu), press(1100, menu)]).toEqual([true, true]);
  expect([press(2000, null), press(2100, menu, 60)]).toEqual([true, true]);
  expect([press(3000, null), press(3510, menu)]).toEqual([true, true]);
});

it('lets keys act, and Escape a moment after the second hit', () => {
  const { press, stray, later } = page();
  expect([press(0, null), press(100, menu, 10, 0)]).toEqual([true, true]);
  later(610);
  expect(stray()).toBe(false);
});
