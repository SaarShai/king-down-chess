import { expect, it, vi } from 'vitest';
import { requireNewPress } from './press';

it('opening a promotion cannot also dismiss it or select a piece', () => {
  const shade = new EventTarget(), choose = vi.fn();
  requireNewPress(shade);
  shade.addEventListener('click', choose);
  const click = (detail = 1) => shade.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail }));
  expect(click()).toBe(false);
  expect(choose).not.toHaveBeenCalled();
  shade.dispatchEvent(new Event('pointerdown'));
  shade.dispatchEvent(new Event('pointercancel'));
  expect(click()).toBe(false);
  shade.dispatchEvent(new Event('pointerdown'));
  shade.dispatchEvent(new Event('pointerup'));
  expect(click()).toBe(true);
  expect(click(0)).toBe(true);
  expect(choose).toHaveBeenCalledTimes(2);
});
