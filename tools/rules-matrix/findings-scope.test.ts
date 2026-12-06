/**
 * The scopes of the known findings on a lab walk: nothing maps outside a finding scope, and the walk
 * classifier gives KNOWN by finding id apart from FAIL.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { walkClassifier } from './cli';
import { isKnown } from './findings';
import { classifiedVerdict, invariantTable } from './report';
import type { Violation } from './types';
import { walk } from './walk';

describe('rules matrix known findings: scopes and the walk classifier', () => {
  it('maps nothing outside a finding scope: a product patch has no known finding', async () => {
    const { api } = await loadEngine();
    const r = walk(api, { seed: 20261206, plies: 5000, lab: true, keepPerInvariant: 1_000_000 });
    for (const v of r.violations) {
      const product = { ...v.scenario.rules };
      delete product.secondPlayerDoubleFirstTurn;
      delete product.guardReserve;
      delete product.classicChess;
      expect(isKnown({ ...v, scenario: { ...v.scenario, rules: product } }), `${v.invariant} under the product patch`).toBeNull();
    }
  }, 30_000);

  it('classifies every violation of a lab walk: KNOWN by finding id apart from FAIL; a product game has no known finding', async () => {
    const { api } = await loadEngine();
    const r = walk(api, { seed: 20261206, plies: 5000, lab: true, keepPerInvariant: 1, classify: walkClassifier(true) });
    expect(r.error).toBeUndefined();
    expect(r.unknown).toEqual({});
    expect(r.violations).toEqual([]);
    const total = Object.values(r.tally).reduce((n, t) => n + t.violations, 0);
    expect(Object.values(r.known).reduce((a, b) => a + b, 0)).toBe(total);
    expect(Object.keys(r.known)).toEqual(expect.arrayContaining(['B1', 'G1', 'G2-drop']));
    expect(r.knownSamples.map(v => v.finding).sort()).toEqual(Object.keys(r.known).sort());
    expect(classifiedVerdict(r.unknown, true)).toBe('PASS');
    expect(invariantTable(r.tally, r.knownByInvariant).filter(x => x.violations).every(x => x.status === 'known')).toBe(true);
    // The same violation in a product walk, or in a lab walk game with no lab key, is FAIL.
    const v: Violation = r.knownSamples[0];
    expect(walkClassifier(true)(v, ['secondPlayerDoubleFirstTurn'])).toBe(r.knownSamples[0].finding);
    expect(walkClassifier(false)(v, ['secondPlayerDoubleFirstTurn'])).toBeNull();
    expect(walkClassifier(true)(v, [])).toBeNull();
    expect(classifiedVerdict({ 'term.hold': 1 }, true)).toBe('FAIL');
    expect(invariantTable({ 'term.hold': { checks: 3, violations: 2, notApplicable: 0 } }, { 'term.hold': 1 }).find(x => x.id === 'term.hold')!.status).toBe('fail');
  }, 30_000);
});
