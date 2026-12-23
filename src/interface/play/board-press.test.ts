import { expect, it } from 'vitest';
import { boardPress } from './board-press';

function board() {
  const box = new EventTarget(), clock = { at: 100 };
  const again = boardPress(box as HTMLElement, () => clock.at);
  return { clock, release: () => box.dispatchEvent(new Event('pointerup')), again };
}

it('counts one tap once, also when a busy iPhone sends the click 320 ms after the release', () => {
  const { clock, release, again } = board();
  for (const late of [5, 121, 320, 1500]) {
    release(); clock.at += late;
    expect(again({ detail: 1 }), `${late} ms`).toBe(true);
    clock.at += 5000;
  }
});

it('keeps a click of assistive technology or the keyboard', () => {
  const { clock, release, again } = board();
  expect(again({ detail: 1 })).toBe(false); // No release came before it.
  release(); clock.at += 20;
  expect(again({ detail: 0 })).toBe(false);
  clock.at += 5000;
  expect(again({ detail: 1 })).toBe(false);
});
