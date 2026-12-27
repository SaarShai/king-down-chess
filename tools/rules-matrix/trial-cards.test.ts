import { afterEach, expect, it } from 'vitest';
import { legalMoves, makeMove } from '../../src/rules/engine';
import { CARDS_LIST } from '../../src/rules/registry';
import { setRules } from '../../src/rules/rules';
import { fromFen, toFen } from '../../src/rules/setup';
import { matrixCards } from './factors';

afterEach(() => setRules());

it('accounts for every card outside the frozen reports and keeps its own legal witnesses', () => {
  const frozen = matrixCards({ CARDS_LIST });
  const trials = CARDS_LIST.filter(card => !frozen.includes(card));
  expect(trials.map(card => card.id)).toEqual(['GiftRing', 'CrashLanding']);
  for (const card of trials) {
    expect(card).toMatchObject({ released: false, lab: true, fairBand: false });
    setRules({ hands: [[card.id], [card.id]], markFree: true });
    for (const side of [0, 1] as const) {
      const p = fromFen(side ? 'kn6/8/8/8/8/4A1A1/3Q4/6K1 b - - 13 8' : '6k1/3q4/4a1a1/8/8/8/8/KN6 w - - 13 8');
      const move = legalMoves(p).find(m => m.power === card.id.toLowerCase());
      expect(move, card.id).toBeDefined();
      const next = makeMove(p, move!);
      expect(next.used?.[side]).toBe(1);
      expect(toFen(fromFen(toFen(next)))).toBe(toFen(next));
    }
  }
});
