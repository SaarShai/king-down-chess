/**
 * Settled rule (docs/RULES.md, section 6 decision 25; the owner, 2026-10-09: "allow it", kept 2026-12-07):
 * the one-Beast rule covers the starting army only. Sacrifice or Salvation may return a captured Beast
 * while the side has one. Morph still makes no Beast while the side has one.
 * This was finding cards-a-5 (a design question). It is not a defect: the test fails when a change
 * removes the return of a second Beast or lets Morph make one.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { findLegal, type MoveJson, type Rules } from '../types';

const BEAST = 11;

describe('rules matrix regression settled-second-beast', () => {
  it('lets Sacrifice and Salvation return a second Beast, and keeps Morph from making one', async () => {
    const { api } = await loadEngine();
    const beasts = (board: ArrayLike<number>): number => Array.from(board).filter(x => x !== 0 && api.colorOf(x) === 0 && api.typeOf(x) === BEAST).length;
    const play = (rules: Partial<Rules>, fen: string, move: MoveJson) => {
      try {
        api.setRules(JSON.parse(JSON.stringify(rules)));
        const before = api.fromFen(fen), legal = api.legalMoves(before), found = findLegal(legal, move);
        return { legal, count: found ? beasts(api.makeMove(before, found).board) : null };
      } finally {
        api.setRules();
      }
    };
    expect(api.LETTERS[BEAST]).toBe('S');
    // Sacrifice: the pawn on a2 leaves and the captured Beast returns on its square.
    expect(play({ hands: [['Sacrifice'], []] }, '4k3/8/8/8/8/8/P7/3SK3 w - - 0 1 lS', { captures: [], from: 8, to: 8, power: 'sacrifice', promo: BEAST }).count, '!S:a2=S is legal').toBe(2);
    // Salvation: the captured Beast returns on a1.
    expect(play({ hands: [['Salvation'], []] }, '4k3/8/8/8/8/8/8/3SK3 w - - 0 1 lS', { captures: [], from: 0, to: 0, drop: BEAST, power: 'salvation' }).count, 'S@a1!R is legal').toBe(2);
    // Morph: the knight may become another piece, but not a Beast while one stands.
    const morph = play({ hands: [['Morph'], []] }, '4k3/8/8/8/8/8/8/N2SK3 w - - 0 1', { captures: [], from: 0, to: 0, power: 'morph', promo: BEAST }).legal.filter(m => m.power === 'morph');
    expect(morph.length, 'Morph has moves').toBeGreaterThan(0);
    expect(morph.filter(m => m.promo === BEAST), 'Morph makes no second Beast').toEqual([]);
  }, 30_000);
});
