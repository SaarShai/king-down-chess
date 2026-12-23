import { describe, expect, it } from 'vitest';
import { Game } from '../game';
import { K, colorOf, typeOf } from '../rules/engine';
import { dateOfSet } from './daily-calendar';
import { DAILY_SETS } from './daily-sets';
import { puzzleGame } from './play';
import { seasonPuzzle } from './season-1';
import type { TacticPuzzle } from './types';

/** The first two weeks: 27 December 2026 to 9 January 2027. */
const FIRST = 28, LAST = 41;
/**
 * The idea of each puzzle of these days, in the words of a player. A puzzle that is not here fails the test:
 * read its solution and name the idea before it comes into these two weeks. The goals that show on the board
 * (hold the draw, win material) have one fixed name each, so a repeat of such a goal cannot hide behind a new word.
 */
const IDEA: Readonly<Record<string, string>> = {
  'the-back-pew': 'capture, do not shove', 'an-open-landing': 'give the King a square', 'three-answers': 'offer a piece',
  'a-single-sheet': 'trade places', 'the-sleeping-house': 'hold the draw', 'the-empty-berth': 'wait for his move',
  'the-house-special': 'capture two in one move', 'admission-paid': 'close his way out', 'either-occupant': 'open a line',
  'an-even-reckoning': 'win a piece safely', 'an-open-shutter': 'give the King a square', 'the-modest-heir': 'promote to a smaller piece',
  'the-spare-key': 'offer a piece', 'the-courtesy-seat': 'trade places', 'after-the-vote': 'shove',
  'the-second-course': 'capture two in one move', 'the-abrupt-farewell': 'open a line', 'the-last-waltz': 'leave him one move',
  'last-orders': 'hold the draw', 'a-clear-invitation': 'give the King a square', 'the-cabinet-maker': 'one guards, one mates',
  'the-spare-change': 'wait for his move', 'an-open-bid': 'offer a piece', 'an-extra-stair': 'shove',
  'the-last-broadcast': 'mate before his power', 'the-balance-due': 'pin with a card', 'the-second-verse': 'capture two in one move',
  'one-step-aside': 'step out of the line', 'the-late-arrival': 'close his way out', 'two-signatures': 'choose the card',
  'the-paper-seam': 'stay clear of his card', 'the-whole-company': 'protect with a card', 'the-last-visitor': 'trade places',
  'two-guest-rooms': 'bring a piece back', 'ordinary-clothes': 'promote to a smaller piece', 'the-unclaimed-ticket': 'leave him one move',
  'the-vacant-room': 'mate before his card', 'the-far-table': 'protect with a king power', 'the-heavy-lifting': 'give the King a square',
  'last-witness': 'hold the draw', 'the-supper-bill': 'capture with a card', 'split-decision': 'wait for his move',
};

const set = (n: number) => DAILY_SETS[n - 1].map(id => seasonPuzzle(id)!);
const days = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
const names = (n: number) => set(n).map(p => IDEA[p.id]);
const kings = (p: TacticPuzzle) => {
  const { board } = (puzzleGame(p) as Game).pos;
  return [0, 1].map(side => [...board.keys()].find(sq => typeOf(board[sq]) === K && colorOf(board[sq]) === side)!);
};
const near = (a: number, b: number) => Math.max(Math.abs(a % 8 - b % 8), Math.abs((a >> 3) - (b >> 3))) <= 1;

describe('the Daily of the first two weeks', () => {
  it('keeps the first day, and starts the first two days with a mate in one', () => {
    expect([dateOfSet(FIRST), dateOfSet(LAST)]).toEqual(['2026-12-27', '2027-01-09']);
    expect(DAILY_SETS[FIRST - 1]).toEqual(['the-back-pew', 'an-open-landing', 'three-answers']);
    for (const n of [28, 29]) expect(set(n)[0].goal).toBe('mate-in-1');
  });

  it('shows no card and no king power before 4 January', () => {
    for (let n = 27; n <= 35; n++) for (const p of set(n)) {
      expect((p.rules.kings ?? []).filter(Boolean), `set ${n}: ${p.id}`).toEqual([]);
      expect((p.rules.hands ?? []).flat(), `set ${n}: ${p.id}`).toEqual([]);
      expect(Object.keys(p.rules).filter(key => key !== 'kings' && key !== 'hands'), `set ${n}: ${p.id}`).toEqual([]);
    }
  });

  it.each(days)('set %i climbs with three pieces and three ideas', n => {
    expect(set(n).map(p => p.difficulty)).toEqual([1, 2, 3]);
    expect(new Set(set(n).map(p => p.category)).size).toBe(3);
    for (const [i, p] of set(n).entries()) expect(names(n)[i], `${p.id} has a named idea`).toBeTruthy();
    expect(new Set(names(n)).size).toBe(3);
  });

  it('gives the goals that the player reads one fixed idea', () => {
    for (const p of days.flatMap(set)) {
      if (p.goal === 'only-save') expect(IDEA[p.id], p.id).toBe('hold the draw');
      if (p.goal === 'chain-win') expect(IDEA[p.id], p.id).toBe('capture two in one move');
      if (p.goal === 'material-win') expect(IDEA[p.id], p.id).toBe('win a piece safely');
      expect(IDEA[p.id] === 'hold the draw', p.id).toBe(p.goal === 'only-save');
    }
  });

  it.each(days.slice(1))('set %i differs from the day before: another piece on each seal, no idea and no picture again', n => {
    for (const [i, p] of set(n).entries()) {
      const before = set(n - 1)[i];
      expect(p.category, `seal ${i + 1}`).not.toBe(before.category);
      // The same side to move with both kings where they stood reads as the same board.
      const same = p.fen.split(' ')[1] === before.fen.split(' ')[1] && kings(p).every((sq, side) => near(sq, kings(before)[side]));
      expect(same, `seal ${i + 1} looks like the day before`).toBe(false);
    }
    // An idea rests for two whole days.
    for (const back of [1, 2]) if (n - back >= FIRST) expect(names(n).filter(idea => names(n - back).includes(idea)), `${back} back`).toEqual([]);
  });
});
