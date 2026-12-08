/**
 * Repaired finding cards-a-3: setRules admitted a hand of 9 cards, and positionKey keeps 8 played bits a side.
 * The repair: setRules refuses a hand of more than HAND_MAX (8) cards (src/rules/rules.ts).
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import type { Rules } from '../types';

const hand = (n: number) => [...Array<string>(n - 1).fill('Freeze'), 'Haste'];

describe('rules matrix regression fixed-cards-a-3', () => {
  it('setRules refuses a hand of HAND_MAX + 1 cards and admits HAND_MAX cards', async () => {
    const { api } = await loadEngine();
    try {
      expect(() => api.setRules({ hands: [hand(9), []] } as Partial<Rules>)).toThrow(/at most 8/);
      api.setRules();
      expect(() => api.setRules({ hands: [[], hand(9)] } as Partial<Rules>)).toThrow(/at most 8/);
      api.setRules();
      expect(() => api.setRules({ hands: [hand(8), hand(8)] } as Partial<Rules>)).not.toThrow();
    } finally {
      api.setRules();
    }
  }, 30_000);
});
