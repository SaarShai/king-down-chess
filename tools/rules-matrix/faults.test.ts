/**
 * The gate of the planted interaction-fault suite (SPEC 6 decision 9, SPEC 12 note 6).
 *
 * Default mode (a few seconds): the static checks read the fault list, and each stored 1-move case of
 * `fault-cases.json` fails on its mutant and passes on the clean engine. Each mutant bundle loads once.
 * The isKnown test replays each fault violation that shares a check id with a known finding: it is FAIL,
 * not KNOWN. The escape test states the measured catch rate and names each escape.
 *
 * Full mode (`KINGDOWN_RULES_MATRIX_FULL=1`): the whole suite runs again and the catch rate must equal
 * the measured rate. `node_modules/.bin/tsx tools/rules-matrix/cli.ts faults` writes `fault-cases.json`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { W, countOf, loadEngine } from './bundle';
import {
  FAULTS, KNOWN_CHECKS, anchorLine, confirmDigests, readStoredCases, runFaultSuite, spansTwoMechanics,
  type StoredFaultCase, type StoredFaultCases, type SuiteResult,
} from './faults';
import { replayOutcome } from './emit-test';
import { PENDING_CHECKS, useCleanEngine } from './findings';
import { classify } from './pairwise';
import type { Api, Violation } from './types';

const FULL = process.env.KINGDOWN_RULES_MATRIX_FULL === '1';

/** The command that rebuilds fault-cases.json (and fault-suite.json) after an engine change. */
const REGENERATE = 'stale fault-cases.json: run node_modules/.bin/tsx tools/rules-matrix/cli.ts faults';

/** The catch rate the last full run measured (`cli.ts faults`): caught of all, and each escape by id. */
const MEASURED = { caught: 16, faults: 16, escaped: [] as string[] };

describe('planted interaction faults: the list', () => {
  it('holds at least 12 faults with distinct ids', () => {
    expect(FAULTS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(FAULTS.map(f => f.id)).size).toBe(FAULTS.length);
  });

  it('gives each fault at least two mechanics from two factor families or two layer sets', () => {
    expect(FAULTS.filter(f => !spansTwoMechanics(f)).map(f => f.id)).toEqual([]);
  });

  it('gives each fault an anchor that matches exactly once, and no two faults share an anchor', () => {
    for (const f of FAULTS) {
      expect(countOf(readFileSync(join(W, f.mutation.file), 'utf8'), f.mutation.from), f.id).toBe(1);
      expect(anchorLine(f.mutation), f.id).toBeGreaterThan(0);
      expect(f.mutation.to, f.id).not.toBe(f.mutation.from);
    }
    const anchors = FAULTS.map(f => `${f.mutation.file}\0${f.mutation.from}`);
    expect(new Set(anchors).size).toBe(anchors.length);
  });
});

describe('planted interaction faults: the stored cases', () => {
  let stored: StoredFaultCases;
  let clean: Api;
  let cleanDigest: string;
  const mutants = new Map<string, Api>();
  beforeAll(async () => {
    stored = readStoredCases();
    const c = await loadEngine();
    clean = c.api;
    cleanDigest = c.identity.sourceDigest;
    // isKnown confirms a case on a separate clean bundle, never on the engine under test.
    useCleanEngine((await loadEngine()).api);
    // Each mutant bundle is built once.
    for (const f of FAULTS) mutants.set(f.id, (await loadEngine(W, { mutations: [f.mutation] })).api);
  }, 60_000);
  afterAll(() => useCleanEngine(null));

  it('was built from the live engine source, and stores the source digest only', () => {
    expect(Object.keys(stored.engine)).toEqual(['sourceDigest']);
    expect(stored.engine.sourceDigest, REGENERATE).toBe(cleanDigest);
  });

  /** An invariant case fails on the engine; a digest case gives other digests than the clean ones. */
  const fails = (api: Api, c: StoredFaultCase): string | null => {
    if (c.oracle === 'invariant') {
      const o = replayOutcome(api, { invariant: c.check!, rules: c.rules, fen: c.fen, state: c.state, move: c.move }, PENDING_CHECKS);
      return o.kind === 'fails' ? o.message : null;
    }
    const v = confirmDigests(api, clean, c, c.clean!);
    return v.mutant.startsWith('fails') ? v.mutant : null;
  };

  it('holds one confirmed case for each fault the measured run caught', () => {
    expect(stored.rate, REGENERATE).toEqual(MEASURED);
    const caught = FAULTS.map(f => f.id).filter(id => !MEASURED.escaped.includes(id));
    expect(stored.cases.map(c => c.fault).sort()).toEqual([...caught].sort());
  });

  it.each(FAULTS.map(f => [f.id]))('%s: the stored case fails on the mutant and passes on the clean engine', id => {
    const c = stored.cases.find(x => x.fault === id);
    if (!c) { expect(MEASURED.escaped, `${id} has no stored case`).toContain(id); return; }
    expect(fails(mutants.get(id)!, c), `${id} on its mutant (${c.lan}); ${REGENERATE}`).not.toBeNull();
    if (c.oracle === 'invariant') {
      const o = replayOutcome(clean, { invariant: c.check!, rules: c.rules, fen: c.fen, state: c.state, move: c.move }, PENDING_CHECKS);
      // Strict: the move is legal on the clean engine and the check holds there (or does not apply).
      expect(o.kind === 'holds' || o.kind === 'not-applicable', `${id} on the clean engine: ${o.kind}${o.kind === 'unplayable' ? ` (${o.reason})` : ''}; ${REGENERATE}`).toBe(true);
    } else {
      expect(confirmDigests(clean, clean, c, c.clean!).mutant, `${id} on the clean engine; ${REGENERATE}`).toBe('holds');
    }
  });

  it('reports a fault violation that shares a check id with a known finding as FAIL, not KNOWN', () => {
    // The violations of the full run with a known check id, and the invariant cases with one.
    const shared = [
      ...stored.shared.map(v => ({ fault: v.fault, invariant: v.invariant, rules: v.rules, oneMove: v.oneMove, message: v.message })),
      ...stored.cases.filter(c => c.oracle === 'invariant' && KNOWN_CHECKS.has(c.check!)).map(c => ({
        fault: c.fault, invariant: c.check!, rules: c.rules, oneMove: { fen: c.fen, state: c.state ?? {}, move: c.move, lan: c.lan }, message: '',
      })),
    ];
    // No planted fault of this store shares a check id with an open finding (the repaired cards-a-3 finding
    // held the key.* checks). The live carrier of this law is the mutant rank-1 guard drop of
    // findings-families.test.ts. A store that gains such a row must change this count.
    expect(shared.length, 'fault violations with a known check id').toBe(0);
    expect(stored.shared.map(v => v.invariant).filter(id => !KNOWN_CHECKS.has(id)), 'each shared row has a known check id').toEqual([]);
    for (const s of shared) {
      const o = replayOutcome(mutants.get(s.fault)!, { invariant: s.invariant, rules: s.rules, fen: s.oneMove.fen, state: s.oneMove.state, move: s.oneMove.move }, PENDING_CHECKS);
      expect(o.kind, `${s.fault} ${s.invariant} still fails on its mutant`).toBe('fails');
      const v: Violation = {
        invariant: s.invariant, layer: 'L4', message: o.kind === 'fails' ? o.message : s.message,
        scenario: { id: s.fault, rules: s.rules, fen: s.oneMove.fen, state: s.oneMove.state, moves: [s.oneMove.move] }, plyIndex: 0, oneMove: s.oneMove,
      };
      // Even in a lab game (a lab key is set), the violation matches no known finding.
      expect(classify(v, Object.keys(s.rules).length ? Object.keys(s.rules) : ['lab']), `${s.fault} ${s.invariant}: ${v.message}`).toBeNull();
    }
  });

  it(`catches ${MEASURED.caught} of ${MEASURED.faults} planted faults; the escapes are named`, () => {
    expect(FAULTS.length).toBe(MEASURED.faults);
    expect(stored.rate.escaped).toEqual(MEASURED.escaped);
  });
});

describe.runIf(FULL)('planted interaction faults: the full normal run', () => {
  let suite: SuiteResult;
  beforeAll(async () => {
    suite = await runFaultSuite({ emitDir: null, stopEarly: true });
  }, 600_000);

  it('passes the normal run on the clean engine (known findings stay KNOWN)', () => {
    // Every stored pair witness replays clean: a stale store fails here, not as a lower catch rate.
    expect(suite.witnesses.dropped, JSON.stringify(suite.witnesses.droppedReasons)).toBe(0);
    expect(suite.clean.replay.mismatches).toEqual([]);
    expect(suite.clean.replay.fail.map(v => `${v.pair} ${v.invariant}`)).toEqual([]);
    for (const w of suite.clean.walks) {
      expect(w.failCounts, `${w.lab ? 'lab' : 'product'} walk`).toEqual({});
      expect(w.error).toBeUndefined();
    }
    expect(suite.clean.verdict).toBe('PASS');
  });

  it('catches the measured rate, and each catch shrinks to one move that fails on the mutant and passes on the clean engine', () => {
    expect({ caught: suite.totals.caught, faults: suite.totals.faults, escaped: suite.faults.filter(f => !f.caught).map(f => f.id) }).toEqual(MEASURED);
    for (const r of suite.faults.filter(x => x.caught)) {
      expect(r.error, r.id).toBeUndefined();
      expect(r.caseError, r.id).toBeUndefined();
      expect(r.case?.shrunk.kind, r.id).toBe('one-move');
      expect(r.case?.verdicts.mutant, r.id).toMatch(/^fails/);
      expect(r.case?.confirmed, `${r.id}: ${r.case?.verdicts.clean}`).toBe(true);
    }
  });
});
