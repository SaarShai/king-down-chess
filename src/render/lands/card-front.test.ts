import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { seats } from '../../interface/play/rival/hand';
import { handPicture, paintOrder, spots } from './card-front';

const WIDE = 154, REST = [[262, 788], [387, 783], [512, 783], [637, 788]];
test('at rest every card has its own place, and nothing folds', () => expect(spots(4, -1, 449.5, 125)).toEqual(REST));
test('the touched card comes up, the others make room, and none leaves the window or goes behind the King', () => {
  expect(spots(4, 1, 449.5, 125)).toEqual([[255, 788], [385, 776], [521, 783], [643, 788]]);
  for (let n = 1; n <= 4; n++) for (let front = 0; front < n; front++) {
    const at = spots(n, front, 449.5, 125), [x, y] = at[front]; expect(y).toBe(776); expect(x - WIDE / 2).toBeGreaterThanOrEqual(196); expect(x + WIDE / 2).toBeLessThanOrEqual(713);
    at.forEach(([other], i) => { if (i !== front) { expect(Math.sign(other - x)).toBe(Math.sign(i - front)); expect(other - 63).toBeGreaterThanOrEqual(190); expect(other + 63).toBeLessThanOrEqual(718); } });
  }
});
test('a spent or carried card has no face or raised edge, and returns in deal order', () => {
  const hand = [false, true, false, false].map(spent => ({ spent, away: false }));
  expect(paintOrder(hand, 1)).toEqual([0, 2, 3]);
  expect(paintOrder(hand, 2)).toEqual([0, 3, 2]);
  hand[1].spent = false;
  expect(paintOrder(hand, -1)).toEqual([0, 1, 2, 3]);
  hand[1].away = true;
  expect(paintOrder(hand, 1)).toEqual([0, 2, 3]);
});
test('centres the remaining faces above the blade at their original size, clear of one another', () => {
  for (let mask = 1; mask < 16; mask++) {
    const hand = seats(4, mask, 'own').map(seat => ({ spent: seat == null, seat: seat ?? 0 }));
    const at = spots(4, -1, 449.5, 125, hand), xs = paintOrder(hand, -1).map(i => at[i][0]);
    if (xs.length) expect((xs[0] + xs[xs.length - 1]) / 2).toBe(450);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeGreaterThanOrEqual(126));
  }
});
test('the pictures of the small cards are there', () => { for (const card of ['leap', 'skylift', 'icewall', 'march', 'freeze']) expect(existsSync(fileURLToPath(new URL(`../../../public/ui/lands/hand/${handPicture(card)}.webp`, import.meta.url))), card).toBe(true); expect(handPicture('strike')).toBeUndefined(); });
