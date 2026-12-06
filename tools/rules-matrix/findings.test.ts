/**
 * The known findings gate: each finding reproduces on the clean engine, its class agrees with the
 * registry, its stored case is what the shrinker gives today, its emitted regression file matches a
 * fresh emission, and every violation of a short lab walk maps to a finding.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { emitRegressionTest, replayShrunk } from './emit-test';
import { FINDINGS, PENDING_CHECKS, emitName, inScope, isKnown, shrunkTableText } from './findings';
import { invariantById, runInvariants } from './invariants';
import { shrinkToOneMove } from './shrink';
import { walkClassifier } from './cli';
import { classifiedVerdict, invariantTable } from './report';
import { findLegal, scenarioStart, type Api, type Violation } from './types';
import { walk } from './walk';

const REGRESSIONS = join(W, 'tools/rules-matrix/regressions');

/** The registry ids that fail on the shrunk case of a finding (all checks, full level). */
function registryFails(api: Api, f: (typeof FINDINGS)[number]): string[] {
  try {
    api.setRules(JSON.parse(JSON.stringify(f.shrunk.rules)));
    const before = scenarioStart(api, f.shrunk), legal = api.legalMoves(before), move = findLegal(legal, f.shrunk.move)!;
    const after = api.makeMove(before, move);
    return runInvariants(api, { index: 0, before, move, after, legalBefore: legal }, { patch: f.shrunk.rules, legalAfter: api.legalMoves(after) }, { level: 'full' }).map(x => x.id);
  } finally {
    api.setRules();
  }
}

describe('rules matrix known findings', () => {
  it('has unique ids, open status, a lab or product scope that the case meets, and a known invariant', () => {
    expect(new Set(FINDINGS.map(f => f.id)).size).toBe(FINDINGS.length);
    for (const f of FINDINGS) {
      expect(f.status).toBe('open');
      expect(f.shrunk, f.id).toBeDefined();
      expect(f.shrunk.plies).toBe(1);
      expect(inScope(f, f.shrunk.rules), f.id).toBe(true);
      expect(invariantById(f.invariant) ?? PENDING_CHECKS.find(x => x.id === f.invariant), f.id).toBeDefined();
    }
  });

  it('reproduces every finding on the clean engine, and the registry agrees with its class', async () => {
    const { api } = await loadEngine();
    for (const f of FINDINGS) {
      expect(replayShrunk(api, f.shrunk, PENDING_CHECKS), f.id).toBe(f.shrunk.message);
      const fails = registryFails(api, f);
      if (f.class === 'design question') expect(fails, `${f.id}: every registry invariant holds`).toEqual([]);
      else if (invariantById(f.invariant)) expect(fails, f.id).toContain(f.invariant);
      // The 9-card hand also fails the search key checks: the search throws on it.
      if (f.id === 'cards-a-3') expect(fails, f.id).toEqual(expect.arrayContaining([...f.alsoInvariants]));
    }
  }, 30_000);

  it('gives the stored 1-move case when it shrinks the scout constructor again', async () => {
    const { api } = await loadEngine();
    for (const f of FINDINGS) expect(shrinkToOneMove(api, { ...f.source, invariant: f.invariant }, { extraChecks: PENDING_CHECKS }), f.id).toEqual(f.shrunk);
    // The regeneration text is the table in findings.ts.
    expect(readFileSync(join(W, 'tools/rules-matrix/findings.ts'), 'utf8')).toContain(shrunkTableText(api));
  }, 60_000);

  it('holds one emitted regression file per finding, each equal to a fresh emission', () => {
    const files = readdirSync(REGRESSIONS).filter(x => x.endsWith('.test.ts')).sort();
    expect(files).toEqual(FINDINGS.map(f => `${emitName(f)}.test.ts`).sort());
    for (const f of FINDINGS) {
      const text = readFileSync(join(REGRESSIONS, `${emitName(f)}.test.ts`), 'utf8');
      expect(text, f.id).toBe(emitRegressionTest(f.shrunk, { name: emitName(f), engine: 'known-finding', finding: f }));
    }
  });

  it('maps every violation of a short lab walk to a known finding', async () => {
    const { api } = await loadEngine();
    const unmapped: string[] = [];
    const seen = new Set<string>();
    for (const seed of [20261206, 2]) {
      const r = walk(api, { seed, plies: 5000, lab: true, keepPerInvariant: 1_000_000 });
      expect(r.error).toBeUndefined();
      for (const v of r.violations) {
        const id = isKnown(v);
        if (id) seen.add(id); else unmapped.push(`seed ${seed} ${v.invariant}: ${v.message} (${v.oneMove.lan})`);
      }
    }
    expect(unmapped).toEqual([]);
    expect([...seen].sort()).toEqual(expect.arrayContaining(['B1', 'G1', 'G2-drop']));
  }, 60_000);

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
