/**
 * The scopes of the known findings and the walk classifier. No lab walk shows an open finding now (B1, G1
 * and G1-held are repaired), so the scope and classifier checks run on the stored case of each open finding.
 */
import { describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import { walkClassifier } from './cli';
import { FINDINGS, isKnown } from './findings';
import { classifiedVerdict, invariantTable } from './report';
import type { Finding, Rules, Violation } from './types';
import { walk } from './walk';

/** The violation of a finding's stored 1-move case. */
const caseOf = (f: Finding, rules: Partial<Rules> = f.shrunk.rules): Violation =>
  ({ invariant: f.shrunk.invariant, message: f.shrunk.message, scenario: { id: f.id, rules, fen: f.shrunk.fen, ...(f.shrunk.state ? { state: f.shrunk.state } : {}), moves: [f.shrunk.move] }, oneMove: { fen: f.shrunk.fen, state: f.shrunk.state ?? {}, move: f.shrunk.move, lan: f.shrunk.lan } }) as Violation;

/** The rules with each scope term of the finding off: the rule key dropped, the scoped card out of each hand. */
function offScope(f: Finding): Partial<Rules> {
  const r: Partial<Rules> = structuredClone(f.shrunk.rules);
  for (const t of f.scope.anyOf) {
    if ('key' in t) delete r[t.key];
    else if ('card' in t) { if (r.hands) r.hands = [r.hands[0].filter(c => c !== t.card), r.hands[1].filter(c => c !== t.card)]; }
    else throw new Error(`${f.id}: no off form for ${JSON.stringify(t)}`);
  }
  return r;
}

describe('rules matrix known findings: scopes and the walk classifier', () => {
  it('maps each open finding case to its id, and to nothing with its scope off', () => {
    expect(FINDINGS.length).toBeGreaterThan(0);
    for (const f of FINDINGS) {
      expect(isKnown(caseOf(f), null), `${f.id} in scope`).toBe(f.id);
      expect(isKnown(caseOf(f, offScope(f)), null), `${f.id} with its scope off`).toBeNull();
    }
  });

  it('gives a clean lab walk PASS, and classifies a finding case KNOWN in a lab game only', async () => {
    const { api } = await loadEngine();
    const r = walk(api, { seed: 20261206, plies: 5000, lab: true, keepPerInvariant: 1, classify: walkClassifier(true) });
    expect(r.error).toBeUndefined();
    expect(r.unknown).toEqual({});
    expect(r.violations).toEqual([]);
    expect(r.known).toEqual({});
    expect(classifiedVerdict(r.unknown, true)).toBe('PASS');
    // G2-castle is a lab finding (classicChess): KNOWN in a lab walk game with that lab key, else FAIL.
    const v = caseOf(FINDINGS.find(f => f.id === 'G2-castle')!);
    expect(walkClassifier(true)(v, ['classicChess'])).toBe('G2-castle');
    expect(walkClassifier(false)(v, ['classicChess'])).toBeNull();
    expect(walkClassifier(true)(v, [])).toBeNull();
    expect(classifiedVerdict({ 'term.hold': 1 }, true)).toBe('FAIL');
    expect(invariantTable({ 'term.hold': { checks: 3, violations: 2, notApplicable: 0 } }, { 'term.hold': 1 }).find(x => x.id === 'term.hold')!.status).toBe('fail');
  }, 30_000);
});
