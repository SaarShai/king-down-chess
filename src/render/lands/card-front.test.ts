import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { CardFront, handPicture, spots } from './card-front';

const WIDE = 154, REST = [[262, 788], [387, 783], [512, 783], [637, 788]];
test('at rest every card has its own place, and nothing folds', () => expect(spots(4, -1, 449.5, 125)).toEqual(REST));
test('the touched card comes up, the others make room, and none leaves the window or goes behind the King', () => {
  expect(spots(4, 1, 449.5, 125)).toEqual([[255, 788], [385, 776], [521, 783], [643, 788]]);
  for (let n = 1; n <= 4; n++) for (let front = 0; front < n; front++) {
    const at = spots(n, front, 449.5, 125), [x, y] = at[front]; expect(y).toBe(776); expect(x - WIDE / 2).toBeGreaterThanOrEqual(196); expect(x + WIDE / 2).toBeLessThanOrEqual(713);
    at.forEach(([other], i) => { if (i !== front) { expect(Math.sign(other - x)).toBe(Math.sign(i - front)); expect(other - 63).toBeGreaterThanOrEqual(190); expect(other + 63).toBeLessThanOrEqual(718); } });
  }
});
test('no card changes its colour while your move waits or the rival moves; a used card is grey at once', () => {
  const front = Object.create(CardFront.prototype) as CardFront, card = (live: boolean, spent = false) => ({ name: '', up: false, away: false, live, spent });
  Object.assign(front, { lit: [] }); const waits = [card(false), card(false)]; front.keep(waits, false); expect(waits.map(({ live }) => live)).toEqual([true, true]);
  front.keep([card(true), card(false), card(true)], true); const theirs = [card(false), card(false), card(false, true)]; front.keep(theirs, false); expect(theirs.map(({ live }) => live)).toEqual([true, false, false]);
});
test('the pictures of the small cards are there', () => { for (const card of ['leap', 'skylift', 'icewall', 'march', 'freeze']) expect(existsSync(fileURLToPath(new URL(`../../../public/ui/lands/hand/${handPicture(card)}.webp`, import.meta.url))), card).toBe(true); expect(handPicture('strike')).toBeUndefined(); });
