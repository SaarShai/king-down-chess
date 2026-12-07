/**
 * The known findings gate: each finding reproduces on the clean engine, its class agrees with the
 * registry, its stored case is what the shrinker gives today, its emitted regression file matches a
 * fresh emission. findings-walk.test.ts maps the violations of short lab walks to findings.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { emitRegressionTest, replayShrunk } from './emit-test';
import { FINDINGS, PENDING_CHECKS, emitName, inScope, isKnown, shrunkTableText, useCleanEngine } from './findings';
import { invariantById, runInvariants } from './invariants';
import { shrinkToOneMove } from './shrink';
import { findLegal, scenarioStart, type Api } from './types';

const REGRESSIONS = join(W, 'tools/rules-matrix/regressions');

/** The registry checks that fail on the shrunk case of a finding (all checks, full level). */
function registryOutcomes(api: Api, f: (typeof FINDINGS)[number]): { id: string; message: string }[] {
  try {
    api.setRules(JSON.parse(JSON.stringify(f.shrunk.rules)));
    const before = scenarioStart(api, f.shrunk), legal = api.legalMoves(before), move = findLegal(legal, f.shrunk.move)!;
    const after = api.makeMove(before, move);
    return runInvariants(api, { index: 0, before, move, after, legalBefore: legal }, { patch: f.shrunk.rules, legalAfter: api.legalMoves(after) }, { level: 'full' });
  } finally {
    api.setRules();
  }
}
const registryFails = (api: Api, f: (typeof FINDINGS)[number]): string[] => registryOutcomes(api, f).map(x => x.id);

/** The failing registry checks on a finding's case that match no other known finding. */
function unexplainedFails(api: Api, f: (typeof FINDINGS)[number]): string[] {
  return registryOutcomes(api, f).filter(x => {
    const v = { invariant: x.id, message: x.message, scenario: { id: f.id, rules: f.shrunk.rules, fen: f.shrunk.fen, ...(f.shrunk.state ? { state: f.shrunk.state } : {}), moves: [f.shrunk.move] }, plyIndex: 0, oneMove: { fen: f.shrunk.fen, state: f.shrunk.state ?? {}, move: f.shrunk.move, lan: f.shrunk.lan } };
    const other = isKnown(v);
    return other === null || other === f.id;
  }).map(x => x.id);
}

// isKnown confirms each case on this separate clean bundle.
beforeAll(async () => useCleanEngine((await loadEngine()).api));
afterAll(() => useCleanEngine(null));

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
      // A design question holds every registry invariant, apart from a check that another known finding explains
      // (transcript-leap-hand: the transcript cannot write the Leap hand of cards-a-4-leap).
      if (f.class === 'design question') expect(unexplainedFails(api, f), `${f.id}: every registry invariant holds`).toEqual([]);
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

  it('holds one known-finding regression file per finding, each equal to a fresh emission', () => {
    // Only the known-finding files: a copied emitted failure test may sit beside them during a check.
    const files = readdirSync(REGRESSIONS).filter(x => x.startsWith('known-') && x.endsWith('.test.ts')).sort();
    expect(files).toEqual(FINDINGS.map(f => `${emitName(f)}.test.ts`).sort());
    for (const f of FINDINGS) {
      const text = readFileSync(join(REGRESSIONS, `${emitName(f)}.test.ts`), 'utf8');
      expect(text, f.id).toBe(emitRegressionTest(f.shrunk, { name: emitName(f), engine: 'known-finding', finding: f }));
    }
  });

  it('maps each finding case to its own id, and to nothing when its move shape breaks', async () => {
    const { api } = await loadEngine();
    for (const f of FINDINGS) {
      const message = replayShrunk(api, f.shrunk, PENDING_CHECKS)!;
      const v = { invariant: f.shrunk.invariant, message, scenario: { id: f.id, rules: f.shrunk.rules, fen: f.shrunk.fen, ...(f.shrunk.state ? { state: f.shrunk.state } : {}), moves: [f.shrunk.move] }, oneMove: { fen: f.shrunk.fen, state: f.shrunk.state ?? {}, move: f.shrunk.move, lan: f.shrunk.lan } };
      expect(isKnown(v), f.id).toBe(f.id);
      // The same check id and rule key with another move shape is FAIL.
      const s = f.shape ?? {};
      if (s.tag !== undefined) expect(isKnown({ ...v, oneMove: { ...v.oneMove, move: { ...v.oneMove.move, power: 'Other' } } }), `${f.id} with another tag`).toBeNull();
      if (s.fields?.length) {
        const move = { ...v.oneMove.move } as Record<string, unknown>;
        for (const k of s.fields) delete move[k];
        expect(isKnown({ ...v, oneMove: { ...v.oneMove, move: move as typeof v.oneMove.move } }), `${f.id} without ${s.fields.join(', ')}`).toBeNull();
      }
      if (s.plyAtMost !== undefined) expect(isKnown({ ...v, oneMove: { ...v.oneMove, state: { ...v.oneMove.state, ply: s.plyAtMost + 1 } } }), `${f.id} at a later ply`).toBeNull();
    }
  }, 30_000);
});
