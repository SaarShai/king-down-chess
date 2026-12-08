/**
 * Repaired finding B2: a Haste, Rage, RageB or Rally copy of a waiting-guard drop placed a guard and kept one waiting.
 * The repair: genPowerMovesRaw does not copy a guard drop into these power moves (src/rules/engine.ts).
 * Each case asserts that the tagged drop is not legal, and that the plain drop is legal and keeps the guard count.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from '../bundle';
import { invariantById } from '../invariants';
import { findLegal, type MoveJson, type Rules } from '../types';

const PLAIN: MoveJson = { captures: [], from: 3, to: 3, drop: 9 };
const CASES: { id: string; rules: Partial<Rules>; fen: string; tagged: MoveJson }[] = [
  { id: 'B2-haste', rules: { guardReserve: 'rank1', kings: [{ king: 'Flame', power: 'Haste' }, null] }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.1', tagged: { ...PLAIN, power: 'haste' } },
  { id: 'B2-rage', rules: { guardReserve: 'rank1', hands: [['Rage'], []] }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', tagged: { ...PLAIN, power: 'rage' } },
  { id: 'B2-rageb', rules: { guardReserve: 'rank1', hands: [['RageB'], []] }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', tagged: { ...PLAIN, power: 'rageb' } },
  { id: 'B2-rally', rules: { guardReserve: 'rank1', hands: [['Rally'], []] }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', tagged: { ...PLAIN, power: 'rally' } },
  { id: 'B2-mirrorb', rules: { guardReserve: 'rank1', hands: [['MirrorB', 'Haste'], []] }, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', tagged: { ...PLAIN, power: 'haste', via: 'mirrorb' } },
];

describe('rules matrix regression fixed-B2', () => {
  it.each(CASES.map(c => [c.id, c]))('%s: a power move never copies a guard drop; the plain drop keeps the guard count', async (_id, c) => {
    const { api } = await loadEngine();
    const check = invariantById('cons.guards');
    expect(check).toBeDefined();
    try {
      api.setRules(JSON.parse(JSON.stringify(c.rules)));
      const before = api.fromFen(c.fen);
      const legal = api.legalMoves(before);
      expect(findLegal(legal, c.tagged), `tagged drop ${JSON.stringify(c.tagged)} is not legal`).toBeUndefined();
      expect(legal.filter(m => m.drop && m.power).length, 'tagged guard drops').toBe(0);
      const plain = findLegal(legal, PLAIN);
      expect(plain, 'plain drop G@d1 is legal').toBeDefined();
      const after = api.makeMove(before, plain!);
      const ply = { index: 0, before, move: plain!, after, legalBefore: legal };
      expect(check!.check(api, ply, { patch: c.rules, legalAfter: api.legalMoves(after) }), 'cons.guards holds').toBeNull();
    } finally {
      api.setRules();
    }
  }, 30_000);
});
