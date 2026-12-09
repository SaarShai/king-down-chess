/**
 * The repaired double first turn on walks: two short lab walks give no violation, and the same walk on
 * an explicit mutant (the old ply 1 rule) gives term.hold violations that match no finding (FAIL).
 * findings-scope.test.ts checks the finding scopes and the walk classifier.
 */
import { describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { isKnown } from './findings';
import { walk, type WalkResult } from './walk';
import { workerResult } from '../lib/test-process';

/** The rule before the B1 repair: the turn holds at ply 1, also after a held White first turn. */
const PLY_ONE = [{ file: 'src/rules/engine.ts', from: 'const freeAction = holdsTurn(m), hold = pending || freeAction;', to: 'const freeAction = holdsTurn(m), hold = (RULES.secondPlayerDoubleFirstTurn && pos.ply === 1) || freeAction;' }];

describe('rules matrix: the double first turn on lab walks', () => {
  it('finds no violation on two short lab walks; the walk runs the checks that B1, G1 and G1-held broke', async () => {
    await Promise.all([20261206, 2].map(async seed => {
      const r = await workerResult<WalkResult>(new URL('./walk-fixture-worker.ts', import.meta.url), {
        options: { seed, plies: 5000, lab: true, keepPerInvariant: 1_000_000 },
      });
      expect(r.error).toBeUndefined();
      expect(r.violations.map(v => `seed ${seed} ${v.invariant}: ${v.message} (${v.oneMove.lan}) known ${isKnown(v)}`)).toEqual([]);
      expect(r.counters['lab.secondPlayerDoubleFirstTurn'] ?? 0, `seed ${seed}: games under the rule`).toBeGreaterThan(0);
      for (const id of ['term.hold', 'key.fen-legal']) expect(r.tally[id]?.checks ?? 0, `seed ${seed}: ${id} runs`).toBeGreaterThan(0);
    }));
  }, 60_000);

  it('sees the old ply 1 rule: the same walk on that mutant gives term.hold violations, and no finding claims them', async () => {
    const { api } = await loadEngine(W, { mutations: PLY_ONE });
    const r = walk(api, { seed: 20261206, plies: 5000, lab: true, stopOnUnknown: 'term.hold' });
    expect(r.error).toBeUndefined();
    const hold = r.violations.filter(v => v.invariant === 'term.hold');
    expect(hold.length, 'term.hold violations on the mutant').toBeGreaterThan(0);
    expect(hold.map(v => isKnown(v)).filter(id => id !== null)).toEqual([]);
  }, 60_000);
});
