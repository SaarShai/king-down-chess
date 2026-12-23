import { describe, expect, it } from 'vitest';
import { K, colorOf, typeOf } from '../rules/engine';
import { dateOfSet } from './daily-calendar';
import { DAILY_SETS } from './daily-sets';
import { puzzleGame } from './play';
import { seasonPuzzle } from './season-1';
import type { TacticPuzzle } from './types';

/** Include the day before launch so the first comparison crosses the launch boundary. */
const FIRST = 27, LAST = 41;

// Name the tactics in the solution, including the second move and alternate defences.
// A puzzle needs a reading before it can enter the calendar.
const IDEAS: Readonly<Record<string, readonly string[]>> = {
  'last-witness': ['hold the draw', 'Paladin disappears'],
  'the-alternate-ending': ['wait for his move', 'mate on the square he blocks'],
  'the-unclaimed-ticket': ['leave him one move', 'close his way out', 'guard through a piece'],
  'the-back-pew': ['capture, do not shove'],
  'an-open-landing': ['give the King a square', 'switch the checking square'],
  'three-answers': ['offer a piece', 'change the mate'],
  'a-single-sheet': ['trade places', 'double check'],
  'the-sleeping-house': ['hold the draw', 'Paladin disappears'],
  'wide-of-the-mark': ['wait for his move', 'shove'],
  'the-house-special': ['capture two in one move', 'choose the capture order'],
  'a-clear-invitation': ['give the King a square', 'open a line'],
  'room-for-another': ['guard through a piece', 'clear a square'],
  'an-even-reckoning': ['win a piece safely'],
  'gently-does-it': ['wait for his move', 'use a vacated square'],
  'the-empty-hook': ['offer a piece', 'switch the checking square'],
  'last-orders': ['hold the draw', 'Paladin disappears'],
  'the-courtesy-seat': ['trade places', 'give the King a square'],
  'after-the-vote': ['shove', 'close his way out', 'guard the mating piece'],
  'the-second-course': ['capture two in one move'],
  'the-abrupt-farewell': ['open a line', 'Paladin disappears'],
  'a-smaller-portion': ['offer a piece', 'clear a square'],
  'the-spare-change': ['wait for his move', 'use a vacated square', 'switch the mating piece'],
  'an-open-shutter': ['give the King a square'],
  'the-modest-heir': ['promote to a smaller piece', 'close his way out', 'guard the mating piece'],
  'the-spare-key': ['offer a piece', 'trade places'],
  'a-long-exhale': ['hold the draw', 'Paladin disappears'],
  'one-extra-beat': ['remove a defender', 'mate in three'],
  'the-vacant-room': ['mate before his card', 'prevent a countercheck'],
  'the-balance-due': ['pin with a card', 'block a check', 'promote with March'],
  'in-its-place': ['shove', 'leave him one move'],
  'two-guest-rooms': ['bring a piece back', 'stay clear of his card'],
  'the-late-arrival': ['close his way out'],
  'the-last-courtesy': ['give the King a square', 'guard through a piece'],
  'one-step-aside': ['step out of the line', 'open a line'],
  'the-whole-company': ['protect with a card', 'use his own blocker'],
  'the-empty-berth': ['wait for his move', 'mate on the square he blocks'],
  'the-last-broadcast': ['mate before his power', 'prevent a countercheck'],
  'the-supper-bill': ['capture with a card', 'capture two in one move', 'protect with a king power'],
  'two-signatures': ['choose the card', 'trade places', 'change the mate'],
  'the-cover-charge': ['offer a piece'],
  'the-whole-file': ['bring a piece back', 'force a block'],
  'the-heavy-lifting': ['give the King a square', 'shove', 'close his way out'],
  'the-last-claim': ['hold the draw', 'Paladin disappears'],
  'ordinary-clothes': ['promote to a smaller piece'],
  'the-last-waltz': ['wait for his move', 'leave him one move'],

  // Also check the displaced puzzles if they return to these dates.
  'admission-paid': ['close his way out', 'offer a piece'],
  'either-occupant': ['give the King a square', 'open a line', 'guard through a piece', 'mate on the square he blocks'],
  'the-cabinet-maker': ['one guards, one mates', 'guard the mating piece', 'wait for his move'],
  'an-open-bid': ['offer a piece', 'draw a defender onto a square'],
  'an-extra-stair': ['shove', 'give the King a square', 'switch the checking square'],
  'the-second-verse': ['capture two in one move', 'choose the capture order', 'prevent a countercheck'],
  'the-paper-seam': ['stay clear of his card'],
  'the-last-visitor': ['trade places', 'wait for his move', 'switch the mating piece'],
  'the-far-table': ['protect with a king power'],
  'split-decision': ['wait for his move', 'switch the checking square'],
};

const set = (n: number) => DAILY_SETS[n - 1].map(id => seasonPuzzle(id)!);
const days = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
const names = (n: number) => set(n).flatMap(p => IDEAS[p.id]);
const kings = (p: TacticPuzzle) => {
  const { board } = puzzleGame(p).pos;
  return [0, 1].map(side => [...board.keys()].find(sq => typeOf(board[sq]) === K && colorOf(board[sq]) === side)!);
};
const near = (a: number, b: number) => Math.max(Math.abs(a % 8 - b % 8), Math.abs((a >> 3) - (b >> 3))) <= 1;

describe('the Daily of the first two weeks', () => {
  it('keeps the first day, and starts the first two days with a mate in one', () => {
    expect([dateOfSet(FIRST), dateOfSet(28), dateOfSet(LAST)]).toEqual(['2026-12-26', '2026-12-27', '2027-01-09']);
    expect(DAILY_SETS[28 - 1]).toEqual(['the-back-pew', 'an-open-landing', 'three-answers']);
    for (const n of [28, 29]) expect(set(n)[0].goal).toBe('mate-in-1');
  });

  it('shows no card and no king power before 4 January', () => {
    for (let n = 27; n <= 35; n++) for (const p of set(n)) {
      expect((p.rules.kings ?? []).filter(Boolean), `set ${n}: ${p.id}`).toEqual([]);
      expect((p.rules.hands ?? []).flat(), `set ${n}: ${p.id}`).toEqual([]);
      expect(Object.keys(p.rules).filter(key => key !== 'kings' && key !== 'hands'), `set ${n}: ${p.id}`).toEqual([]);
    }
  });

  it.each(days)('set %i climbs with three pieces and distinct ideas', n => {
    expect(set(n).map(p => p.difficulty)).toEqual([1, 2, 3]);
    expect(new Set(set(n).map(p => p.category)).size).toBe(3);
    for (const p of set(n)) expect(IDEAS[p.id]?.length, `${p.id} has a named idea`).toBeGreaterThan(0);
    expect(new Set(names(n)).size).toBe(names(n).length);
  });

  it('gives the goals that the player reads one fixed idea', () => {
    for (const p of days.flatMap(set)) {
      if (p.goal === 'only-save') expect(IDEAS[p.id], p.id).toContain('hold the draw');
      if (p.goal === 'chain-win') expect(IDEAS[p.id], p.id).toContain('capture two in one move');
      if (p.goal === 'material-win') expect(IDEAS[p.id], p.id).toContain('win a piece safely');
      expect(IDEAS[p.id].includes('hold the draw'), p.id).toBe(p.goal === 'only-save');
    }
  });

  it.each(days)('set %i avoids similar boards across all three seals and the preceding day', n => {
    for (const [i, p] of set(n).entries()) {
      const others = set(n).slice(0, i);
      if (n > FIRST) others.push(...set(n - 1));
      for (const before of others) {
        const other = kings(before);
        const same = p.fen.split(' ')[1] === before.fen.split(' ')[1] && kings(p).every((sq, side) => near(sq, other[side]));
        expect(same, `${p.id} looks like ${before.id}`).toBe(false);
      }
    }
  });

  it.each(days)('set %i avoids similar boards across all three seals and the preceding day', n => {
    for (const [i, p] of set(n).entries()) {
      const others = set(n).slice(0, i);
      if (n > FIRST) others.push(...set(n - 1));
      for (const before of others) {
        const other = kings(before);
        const same = p.fen.split(' ')[1] === before.fen.split(' ')[1] && kings(p).every((sq, side) => near(sq, other[side]));
        expect(same, `${p.id} looks like ${before.id}`).toBe(false);
      }
    }
  });

  it.each(days.slice(1))('set %i changes the three pieces and the piece on each seal', n => {
    const pieces = (day: number) => set(day).map(p => p.category);
    expect(pieces(n).sort()).not.toEqual(pieces(n - 1).sort());
    for (const [i, p] of set(n).entries()) expect(p.category, `seal ${i + 1}`).not.toBe(set(n - 1)[i].category);
  });

  it('allows only the recorded repeats within two days, on these dates and boards', () => {
    const repeats = [];
    for (const n of days) for (const back of [2, 1]) {
      if (n - back < FIRST) continue;
      for (const p of set(n - back)) for (const q of set(n)) {
        const shared = IDEAS[p.id].filter(idea => IDEAS[q.id].includes(idea));
        if (shared.length) repeats.push([n - back, n, p.id, q.id, ...shared]);
      }
    }

    // No perfect order found with the card-free opening, fixed launch day and certified climbs.
    // Keep one clear day wherever possible. Compare exact pairs so a new repeat cannot use an old exemption.
    expect(repeats).toEqual([
      // A check to escape as White, then a choice of two captures as Black. This keeps the two a8 draws apart.
      [27, 29, 'last-witness', 'the-sleeping-house', 'hold the draw', 'Paladin disappears'],
      // Wait for an Ogre with a Maester, then for a rook with an Ogre that can shove.
      [27, 29, 'the-alternate-ending', 'wide-of-the-mark', 'wait for his move'],
      // Keep launch fixed. The Maester opens a rook file instead of preparing another Archer check.
      [28, 30, 'an-open-landing', 'a-clear-invitation', 'give the King a square'],
      // The first Ogre can push a blocker. The second needs the square vacated by an Archer.
      [29, 31, 'wide-of-the-mark', 'gently-does-it', 'wait for his move'],
      // One Maester clears a file, the other trades with a knight. The trade separates the two Archer flights.
      [30, 32, 'a-clear-invitation', 'the-courtesy-seat', 'give the King a square'],
      // Offer a knight to divert an Ogre, then an Archer to clear the Beast’s landing.
      [31, 33, 'the-empty-hook', 'a-smaller-portion', 'offer a piece'],
      // The sole adjacent repeat changes the result. The Paladin saves a draw, then clears a file for mate.
      [32, 33, 'last-orders', 'the-abrupt-farewell', 'Paladin disappears'],
      // A trade gives h5. The next flight comes from an Archer move that sets up an Ogre.
      [32, 34, 'the-courtesy-seat', 'an-open-shutter', 'give the King a square'],
      // Make the bishop guard by shoving it, then by declining the Queen promotion.
      [32, 34, 'after-the-vote', 'the-modest-heir', 'close his way out', 'guard the mating piece'],
      // Keep the two draws three days apart. Here the Paladin disappears for mate before it saves a draw.
      [33, 35, 'the-abrupt-farewell', 'a-long-exhale', 'Paladin disappears'],
      // One Archer clears its square, the other brings a Maester onto its square by a trade or recapture.
      [33, 35, 'a-smaller-portion', 'the-spare-key', 'offer a piece'],
    ]);
  });
});
