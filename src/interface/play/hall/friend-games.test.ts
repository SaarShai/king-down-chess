import { expect, it } from 'vitest';
import * as dots from '../page/dots';
import { open, widthOf } from '../page/letters';
import { answerOnce, boardPlace, gameHandle } from './friend-games';
import { navigation, terraceSize } from './friend-terrace';

it('keeps both ends of a long handle on the list and on the small game cards', () => {
  open(dots);
  for (const width of [110, 124, 213]) {
    expect(gameHandle('rook-42', width)).toBe('rook-42');
    for (const end of ['a', 'b']) {
      const shown = gameHandle('w'.repeat(19) + end, width);
      expect(shown.startsWith('ww')).toBe(true);
      expect(shown.endsWith('w' + end)).toBe(true);
      expect(widthOf(shown, 20)).toBeLessThanOrEqual(width);
    }
  }
});

it('keeps a second tap from answering the next invite during the reply or just after a repaint', async () => {
  const answers: string[] = [], page = { index: 0, until: 0 };
  let release!: () => void;
  const first = answerOnce(page, async () => { answers.push('first'); await new Promise<void>(resume => { release = resume; }); });
  await answerOnce(page, () => { answers.push('duplicate'); });
  release(); await first;
  await answerOnce(page, () => { answers.push('second'); });
  expect(answers).toEqual(['first']);
  page.until = 0;
  await answerOnce(page, () => { answers.push('second'); });
  expect(answers).toEqual(['first', 'second']);
});

it('keeps Close and the two page arrows separate and at least 44 CSS pixels wide and tall', () => {
  for (const [width, height] of [[568, 320], [320, 568], [600, 600], [718, 937], [1440, 900]]) {
    const size = terraceSize(width, height);
    let right = size.w;
    for (const slot of [0, 1, 2] as const) {
      const [x, y, w, h] = navigation(size, slot);
      expect(Math.min(w, h) * size.zoom).toBeGreaterThanOrEqual(44);
      expect(x + w).toBeLessThanOrEqual(right);
      expect(y).toBeGreaterThanOrEqual(0);
      right = x;
    }
  }
});

it('places the first board on each of the six painted grids', () => {
  for (const [w, h, x, y, xx, yy] of [
    [718, 937, 132, 512, 98, 385],
    [390, 844, 106, 592, 102, 457],
    [1440, 900, 450, 502, 108, 522],
  ]) {
    const size = terraceSize(w, h);
    expect(boardPlace(size, 3, 0)).toMatchObject({ cx: x, top: y });
    expect(boardPlace(size, 8, 0)).toMatchObject({ cx: xx, top: yy });
  }
});
it('keeps every match and the sword in reach from one to eight boards, including on short phones', () => {
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [412, 915], [718, 937], [1440, 900]]) {
    const size = terraceSize(w, h);
    expect((size.blade + 102) * size.zoom).toBeLessThanOrEqual(h);
    for (let count = 1; count <= 8; count++) {
      const places = Array.from({ length: count }, (_, index) => boardPlace(size, count, index));
      for (const { cx, top, n } of places) {
        expect(cx - n / 2 - 14).toBeGreaterThanOrEqual(0);
        expect(cx + n / 2 + 14).toBeLessThanOrEqual(size.w);
        expect(top).toBeGreaterThan(108);
        expect(top + n + 14).toBeLessThan(size.blade);
        expect(places.filter(other => Math.abs(other.cx - cx) < n + 26 && Math.abs(other.top - top) < n + 26)).toHaveLength(1);
      }
    }
  }
});
