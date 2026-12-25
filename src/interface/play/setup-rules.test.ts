import { expect, it } from 'vitest';
import { createDraft, DEFAULT_OPTIONS } from './new-game';
import type { GameType } from './saved';
import { canPlay, pickKing, seatKing, setFeatures, type Seats } from './setup-rules';

// The deals draw again until they fit, so the random numbers must change.
const random = () => { let n = 7; return () => (n = n * 16807 % 2147483647) / 2147483647; };
const seats = (setup: GameType): Seats => ({ draft: createDraft({ setup, level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS } }, random()), friend: false, plain: false, botRandom: false, poweredBy: null });

it('turns Powers and Cards on and off alone', () => {
  for (const [from, name, on, to] of [['pieces', 'cards', true, 'cards'], ['pieces', 'powers', true, 'powers'], ['cards', 'powers', true, 'both'], ['both', 'cards', false, 'powers'], ['both', 'powers', false, 'cards']] as const)
    expect(setFeatures(seats(from), [name], on).seats.draft.setup).toBe(to);
});
it('says what is new on the table: the king that Powers brings, and the cards', () => {
  expect(setFeatures(seats('pieces'), ['powers'], true)).toMatchObject({ stamp: 'Spirit', deal: false });
  expect(setFeatures(seats('pieces'), ['cards'], true)).toMatchObject({ stamp: null, deal: true });
  expect(setFeatures(seats('both'), ['cards'], false)).toMatchObject({ stamp: null, deal: false });
});
it('deals the same four cards to both sides, and none with Cards off', () => {
  const on = setFeatures(seats('pieces'), ['cards'], true).seats, hands = on.draft.game.rules.hands;
  expect(hands[0]).toHaveLength(4); expect(hands[1]).toEqual(hands[0]);
  expect(setFeatures(on, ['cards'], false).seats.draft.game.rules.hands).toEqual([[], []]);
});
it('a king that you choose turns Powers on, and the king before turns them off again', () => {
  const start = seats('pieces'), before = seatKing(start.draft, true), flame = pickKing(start, true, 'Flame')!;
  expect(flame.draft.setup).toBe('powers'); expect(seatKing(flame.draft, true)).toBe('Flame'); expect(flame.poweredBy).toMatchObject({ own: true, king: before });
  const back = pickKing(flame, true, before)!;
  expect(back.draft.setup).toBe('pieces'); expect(back.poweredBy).toBeNull(); expect(back.draft.options.king).toEqual(start.draft.options.king);
});
it('refuses a king that cannot play with cards, and changes nothing', () => {
  const start = seats('cards');
  expect(canPlay(start.draft, 'Flame')).toBe(false); expect(pickKing(start, true, 'Flame')).toBeNull();
  expect(canPlay(start.draft, 'Mud')).toBe(true); expect(pickKing(start, true, 'Mud')!.draft.setup).toBe('both');
});
