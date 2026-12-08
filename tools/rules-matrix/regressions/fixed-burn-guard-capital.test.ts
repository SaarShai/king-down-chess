/**
 * Repaired finding burn-guard-capital: a Burn by a guard landed on a capital square under guardNoCapital.
 * The repair: the Burn generator calls guardMayLand on the landing square (src/rules/engine.ts).
 * The case asserts that the guard's Burn is not legal with guardNoCapital on, and is legal with it off.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { findLegal, type MoveJson, type Rules } from '../types';

const FEN = '4k3/8/8/8/3n4/8/1G6/4K3 w - - 0 1';
const BURN: MoveJson = { captures: [27], from: 9, to: 27, power: 'burn' };
const RULES: Partial<Rules> = { hands: [['Burn'], []], guardCaptures: 'any', guardNoCapital: true };

describe('rules matrix regression fixed-burn-guard-capital', () => {
  it('a guard never Burns onto a capital square under guardNoCapital', async () => {
    const { api } = await loadEngine();
    const legalWith = (rules: Partial<Rules>) => {
      try {
        api.setRules(JSON.parse(JSON.stringify(rules)));
        return api.legalMoves(api.fromFen(FEN));
      } finally {
        api.setRules();
      }
    };
    expect(findLegal(legalWith(RULES), BURN), 'Gb2xd4!N is not legal with guardNoCapital').toBeUndefined();
    expect(findLegal(legalWith({ ...RULES, guardNoCapital: false }), BURN), 'Gb2xd4!N is legal without guardNoCapital').toBeDefined();
  }, 30_000);
});
