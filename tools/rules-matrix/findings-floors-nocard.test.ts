/**
 * The walk floors on a mutant that deals no card (game-config.ts): the walk has no violation, and its
 * verdict is INCOMPLETE because the card floors are missed. findings-floors-clean.test.ts holds the clean walk.
 */
import { describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { DEFAULT_PLIES, walk, walkVerdict } from './walk';


const NO_CARD_DEALT = [{ file: 'src/rules/game-config.ts', from: 'dealOrder(cardPool, context, rng).slice(0, CANON.handSize)', to: 'dealOrder(cardPool, context, rng).slice(0, 0)' }];

describe('rules matrix walk floors: no card dealt', () => {
  it('is INCOMPLETE when no card is dealt', async () => {
    const { api } = await loadEngine(W, { mutations: NO_CARD_DEALT });
    const r = walk(api, { seed: 20261206, plies: DEFAULT_PLIES, fullEvery: 0 });
    const v = walkVerdict(r, false);
    expect(Object.values(r.unknown).reduce((a, b) => a + b, 0)).toBe(0);
    expect(v.verdict).toBe('INCOMPLETE');
    expect(v.floors.missing.map(m => m.counter)).toEqual(expect.arrayContaining(['card.Control', 'card.Sacrifice', 'card.Salvation', 'card.Strike']));
  }, 120_000);
});
