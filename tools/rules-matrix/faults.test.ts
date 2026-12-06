/**
 * The gate of the planted interaction-fault suite (SPEC 6, decision 9). The static checks read the
 * fault list. The suite run shares one clean run across all faults and runs on worker threads; each
 * mutant walk stops at its first FAIL. A fault that escapes the normal run fails its own test.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, countOf } from './bundle';
import { FAULTS, anchorLine, runFaultSuite, spansTwoMechanics, type SuiteResult } from './faults';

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

describe('planted interaction faults: the normal run', () => {
  let suite: SuiteResult;
  beforeAll(async () => {
    suite = await runFaultSuite({ emitDir: null, stopEarly: true });
  }, 240_000);

  it('passes the normal run on the clean engine (known findings stay KNOWN)', () => {
    expect(suite.clean.replay.mismatches).toEqual([]);
    expect(suite.clean.replay.fail.map(v => `${v.pair} ${v.invariant}`)).toEqual([]);
    for (const w of suite.clean.walks) {
      expect(w.failCounts, `${w.lab ? 'lab' : 'product'} walk`).toEqual({});
      expect(w.error).toBeUndefined();
    }
    expect(suite.clean.verdict).toBe('PASS');
  });

  it.each(FAULTS.map(f => [f.id]))('%s: loads, is caught, shrinks to one move that fails on the mutant and passes on the clean engine', id => {
    const r = suite.faults.find(x => x.id === id)!;
    expect(r, id).toBeDefined();
    expect(r.error).toBeUndefined();
    expect(r.loads).toBe(true);
    expect(r.caught, `${id} escapes the normal run`).toBe(true);
    expect(r.caseError).toBeUndefined();
    expect(r.case?.shrunk.kind).toBe('one-move');
    expect(r.case?.verdicts.mutant).toMatch(/^fails/);
    expect(r.case?.confirmed, `${r.case?.verdicts.clean}`).toBe(true);
  });
});
