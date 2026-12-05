import { afterEach, expect, it, vi } from 'vitest';
import { setRules } from '../rules/rules';
import { TIMING_ROOTS } from '../sim/feel-timing-roots';
import { fromFen, startPosition, toLan } from '../rules/setup';
import { positionKey } from '../rules/position-key';
import { probeRootScore, resetSearchState, search, setEvaluator } from './search';

afterEach(() => { vi.restoreAllMocks(); setRules(); resetSearchState(); setEvaluator('linear'); });

it('keeps completed primary depth, score, move and nodes in 48 fixed and fake-clock roots on both evaluators', () => {
  expect(TIMING_ROOTS).toHaveLength(48);
  for (const evaluator of ['linear', 'residual'] as const) {
    setEvaluator(evaluator);
    for (const [i, root] of TIMING_ROOTS.entries()) {
      setRules(root.rules);
      const pos = 'army' in root ? startPosition(root.army) : fromFen(root.fen);
      const history = i % 6 === 0 ? [27, positionKey(pos)] : [];
      const candidates = { k: 6, skill: 'club', margin: 75, seed: i, archetype: 'border-patrol' } as const;
      const snapshot = structuredClone(pos);
      for (const timed of [false, true]) {
        const clock = timed ? vi.spyOn(performance, 'now') : undefined;
        try {
          const run = (k: number) => {
            resetSearchState();
            let now = 0;
            clock?.mockImplementation(() => now++);
            return search(pos, { history, maxDepth: 2, ...(timed ? { timeMs: 37, workClock: true } : { nodeBudget: 12000 }),
              candidates: { ...candidates, k } });
          };
          const pvs = run(1), result = run(6), before = pvs.shortlist!, after = result.shortlist!;
          const context = `${i}/${evaluator}/${timed}`;
          expect([after.principalMove, after.principalScore, after.depth, after.coreNodes, result.incomplete], context)
            .toEqual([before.principalMove, before.principalScore, before.depth, before.coreNodes, pvs.incomplete]);
          expect(after.rescoreNodes + after.safetyNodes, context).toBeLessThanOrEqual(8192);
          expect(after.rows.length, context).toBeLessThanOrEqual(after.attempted);
          expect(new Set(after.rows.map(r => toLan(pos, r.move))).size, context).toBe(after.rows.length);
          if (!timed) for (const row of after.rows) {
            expect(row.score, context).toBe(probeRootScore(pos, row.move, after.depth, { history }));
          }
          expect(pos).toEqual(snapshot);
        } finally { clock?.mockRestore(); }
      }
    }
  }
}, 60_000);
