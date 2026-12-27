import { expect, it } from 'vitest';
import { boardPress } from './board-press';

function board() {
  const box = new EventTarget(), clock = { at: 100 };
  const again = boardPress(box as HTMLElement, () => clock.at);
  let stamp = 0;
  /** `late`: the page handles the click so much later than the browser made it. */
  const click = (detail: number, late = 0) => again({ detail, timeStamp: stamp + clock.at - late });
  return { clock, click, release: () => { const up = new Event('pointerup'); stamp = up.timeStamp - clock.at; box.dispatchEvent(up); } };
}

it('counts one tap once, also when a busy iPhone sends the click 320 ms after the release', () => {
  const { clock, release, click } = board();
  for (const late of [5, 121, 320, 1500]) {
    release(); clock.at += late;
    expect(click(1), `${late} ms`).toBe(true);
    clock.at += 5000;
  }
});

it('counts one tap once when the page stood still for seven seconds between the release and the click', () => {
  const { clock, release, click } = board();
  release(); clock.at += 7600;
  expect(click(1, 7590)).toBe(true);
  expect(click(1), 'a new press of assistive technology').toBe(false);
});

it('keeps a click of assistive technology or the keyboard', () => {
  const { clock, release, click } = board();
  expect(click(1)).toBe(false); // No release came before it.
  release(); clock.at += 20;
  expect(click(0)).toBe(false);
  clock.at += 5000;
  expect(click(1)).toBe(false);
});
