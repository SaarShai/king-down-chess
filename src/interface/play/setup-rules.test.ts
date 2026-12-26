import { expect, it } from 'vitest';
import { createDraft, DEFAULT_OPTIONS, quickDraft, readOptions, type GameOptions } from './new-game';
import type { GameType } from './saved';
import { canPlay, cardless, homeSeats, pickKing, seatKing, setFeatures, standIn, type Seats } from './setup-rules';

// The deals draw again until they fit, so the random numbers must change.
const random = () => { let n = 7; return () => (n = n * 16807 % 2147483647) / 2147483647; };
const draft = (setup: GameType, options: Partial<GameOptions> = {}) => createDraft({ setup, level: 'casual', sideChoice: 'light', options: { ...DEFAULT_OPTIONS, ...options } }, random());
const seats = (setup: GameType, options: Partial<GameOptions> = {}): Seats => ({ draft: draft(setup, options), friend: false, plain: false, botRandom: false });
const flame = { king: 'Flame', power: 'Strike' } as const, frost = { king: 'Frost', power: 'Freeze' } as const, mercy = { king: 'Spirit', power: 'Mercy' } as const;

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
it('a king or a power that you choose never turns a switch', () => {
  for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) for (const own of [true, false]) {
    const next = pickKing(seats(setup), own, 'Mud')!;
    expect(next.draft.setup).toBe(setup); expect(next.draft.options[own ? 'king' : 'opponentKing']!.king).toBe('Mud');
  }
  expect(seatKing(pickKing(seats('powers'), true, 'Flame')!.draft, true)).toBe('Flame');
});
it('with Cards on another king stands in, and Cards off brings the first one back, on both seats and in both orders', () => {
  for (const order of [['powers', 'cards'], ['cards', 'powers']] as const) {
    let now = seats('pieces', { king: frost, opponentKing: flame });
    for (const name of order) now = setFeatures(now, [name], true).seats;
    expect(now.draft.setup).toBe('both');
    for (const [own, first] of [[true, frost], [false, flame]] as const) {
      const swap = standIn(now.draft, own)!;
      expect(swap.from).toEqual(first); expect(canPlay(now.draft, swap.to.king)).toBe(true); expect(seatKing(now.draft, own)).toBe(swap.to.king);
    }
    // Two kings that cannot join still give two different kings.
    expect(seatKing(now.draft, true)).not.toBe(seatKing(now.draft, false));
    now = setFeatures(now, ['cards'], false).seats;
    expect([seatKing(now.draft, true), seatKing(now.draft, false)]).toEqual(['Frost', 'Flame']);
    expect([standIn(now.draft, true), standIn(now.draft, false)]).toEqual([undefined, undefined]);
  }
});
it('names a stand-in when only the power changes, and nobody when the chosen king can join', () => {
  const leap = setFeatures(seats('powers', { king: { king: 'Mud', power: 'Leap' }, opponentKing: mercy }), ['cards'], true).seats.draft;
  expect(standIn(leap, true)).toEqual({ from: { king: 'Mud', power: 'Leap' }, to: { king: 'Mud', power: 'March' } });
  expect(standIn(leap, false)).toBeUndefined();
});
it('Play starts exactly the match that Home shows, also from a stored choice', () => {
  for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) for (const options of [{}, { king: frost }, { king: frost, opponentKing: flame }]) {
    const shown = homeSeats(draft(setup, readOptions({ ...DEFAULT_OPTIONS, ...options })), 'opponentKing' in options).draft, played = quickDraft(shown);
    expect(played.back).toBe(shown.back); expect(played.player).toBe(0);
    expect(played.rules.kings).toEqual(shown.rules.kings); expect(played.rules.hands).toEqual(shown.rules.hands);
    if (setup === 'powers' || setup === 'both') expect(shown.rules.kings![0]!.king).not.toBe(shown.rules.kings![1]!.king);
  }
});
it('refuses a king that cannot play with cards, and changes nothing', () => {
  const start = seats('cards');
  expect(canPlay(start.draft, 'Flame')).toBe(false); expect(pickKing(start, true, 'Flame')).toBeNull();
  // The page of a king names them before the tap: each one of them, and nobody when Cards is off.
  expect(cardless(start.draft)).toEqual(['Frost', 'Flame', 'Stratus']); expect(cardless(setFeatures(start, ['cards'], false).seats.draft)).toEqual([]);
  // He can play, but the choice of a king never turns Powers on.
  expect(canPlay(start.draft, 'Mud')).toBe(true); expect(pickKing(start, true, 'Mud')!.draft.setup).toBe('cards');
});
