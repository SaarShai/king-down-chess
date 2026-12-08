/**
 * The shrinker gate: long failing lines on planted-fault bundles become 1-move cases that fail on the
 * fault and pass on the clean engine; board minimisation never grows a case; a line that needs its
 * history keeps a proven minimum; the emitted test text replays.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { cleanEngineNote, emitRegressionTest, replayShrunk } from './emit-test';
import { FINDINGS, emitName } from './findings';
import { runInvariants } from './invariants';
import { shrinkToOneMove, type ShrunkCase } from './shrink';
import { NOT_APPLICABLE, findLegal, moveToJson, scenarioStart, type Api, type Invariant, type MoveJson, type Scenario } from './types';
import { walk } from './walk';

/** The search's shove write with a wrong key bit (scout/tooling.md section 4, verified on W). */
const SHOVE = 'if (m.shove) { put(m.shove.to, board[m.shove.from], keyed); put(m.shove.from, 0, keyed); }';
const ZOBRIST_FAULT = { file: 'src/ai/search.ts', from: SHOVE, to: `${SHOVE.slice(0, -1)} if (keyed) hLo ^= 1; }` };
/** The formal fuzzer's haste-refund mutant (runs/tools/formal-invariant-fuzzer/load.mjs): a pass after a Haste refunds the card. */
const CHARGE = '  if (used && (used[0] || used[1])) next.used = used;';
const HASTE_REFUND = {
  file: 'src/rules/engine.ts', from: CHARGE,
  to: `  if (pos.haste !== undefined && m.pass && used) { const u = [...used]; u[c] = u[c] & (u[c] - 1); used = u as [number,number]; }\n${CHARGE}`,
};

/** The double first turn before its repair: the turn holds at ply 1, also after a held White first turn (finding B1). */
const PLY_ONE = { file: 'src/rules/engine.ts', from: 'const hold = pending || holdsTurn(m);', to: 'const hold = (RULES.secondPlayerDoubleFirstTurn && pos.ply === 1) || holdsTurn(m);' };

/** Play a line by LAN (each LAN must be unique where it is used) and return the move objects. */
function lineByLan(api: Api, s: Pick<Scenario, 'rules' | 'fen'>, lans: readonly string[]): MoveJson[] {
  api.setRules(JSON.parse(JSON.stringify(s.rules)));
  let pos = scenarioStart(api, s);
  const out: MoveJson[] = [];
  for (const lan of lans) {
    const m = api.legalMoves(pos).filter(x => api.toLan(pos, x) === lan);
    if (m.length !== 1) throw new Error(`${lan}: ${m.length} moves`);
    out.push(moveToJson(m[0]));
    pos = api.makeMove(pos, m[0]);
  }
  api.setRules();
  return out;
}

function expectOneMove(r: ReturnType<typeof shrinkToOneMove>): ShrunkCase {
  expect(r.kind).toBe('one-move');
  return r as ShrunkCase;
}

describe('rules matrix shrinker', () => {
  it('shrinks a long walk line on the zobrist fault to one move that fails there and passes on the clean engine', async () => {
    const clean = (await loadEngine()).api, mutant = (await loadEngine(W, { mutations: [ZOBRIST_FAULT] })).api;
    const r = walk(mutant, { seed: 20261206, plies: 600 });
    const v = r.violations.find(x => x.invariant === 'key.probe-played' && x.plyIndex >= 4);
    expect(v, 'a key.probe-played violation after ply 4').toBeDefined();
    const s = expectOneMove(shrinkToOneMove(mutant, { scenario: v!.scenario, plyIndex: v!.plyIndex, invariant: v!.invariant }, { clean }));
    expect(s.plies).toBe(1);
    expect(s.size.after).toBeLessThanOrEqual(s.size.before);
    expect(s.size.after).toBeLessThan(s.size.before);
    expect(replayShrunk(mutant, s)).toEqual(expect.any(String));
    expect(replayShrunk(clean, s)).toBeNull();
    // Deterministic: the same input gives the same case.
    expect(shrinkToOneMove(mutant, { scenario: v!.scenario, plyIndex: v!.plyIndex, invariant: v!.invariant }, { clean })).toEqual(s);
  }, 60_000);

  it('shrinks the haste-refund fault of the formal fuzzer to one move that fails there and passes on the clean engine', async () => {
    const clean = (await loadEngine()).api, mutant = (await loadEngine(W, { mutations: [HASTE_REFUND] })).api;
    const base = { rules: { hands: [['Haste'], []] }, fen: '4k1n1/p7/8/8/8/8/7P/4K1N1 w - - 0 1' } as Pick<Scenario, 'rules' | 'fen'>;
    const moves = lineByLan(clean, base, ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8', 'Ng1-f3!H', '--']);
    const scenario: Scenario = { id: 'haste-refund', ...base, moves };
    // The general registry finds the fault on the last ply, on the mutant only.
    const failed = (api: Api): string[] => {
      api.setRules(JSON.parse(JSON.stringify(base.rules)));
      let pos = scenarioStart(api, scenario);
      for (const m of moves.slice(0, -1)) pos = api.makeMove(pos, findLegal(api.legalMoves(pos), m)!);
      const legal = api.legalMoves(pos), m = findLegal(legal, moves[moves.length - 1])!, after = api.makeMove(pos, m);
      const ids = runInvariants(api, { index: 0, before: pos, move: m, after, legalBefore: legal }, { patch: base.rules, legalAfter: api.legalMoves(after) }, { level: 'full' }).map(x => x.id);
      api.setRules();
      return ids;
    };
    expect(failed(clean)).toEqual([]);
    const ids = failed(mutant);
    expect(ids.length).toBeGreaterThan(0);
    const s = expectOneMove(shrinkToOneMove(mutant, { scenario, plyIndex: moves.length - 1, invariant: ids[0] }, { clean }));
    expect(s.move.pass).toBe(true);
    expect(s.size.after).toBeLessThan(s.size.before);
    expect(replayShrunk(mutant, s)).toEqual(expect.any(String));
    expect(replayShrunk(clean, s)).toBeNull();
  }, 60_000);

  it('never grows a case: each removal lowers the size, and the counts add up', async () => {
    // The clean lab walk has no violation since the double first turn repair, so the cases come from the old ply 1 rule as a mutant.
    const { api } = await loadEngine(W, { mutations: [PLY_ONE] });
    const r = walk(api, { seed: 2, plies: 5000, lab: true });
    expect(r.violations.length).toBeGreaterThan(0);
    for (const v of r.violations.slice(0, 6)) {
      const s = shrinkToOneMove(api, { scenario: v.scenario, plyIndex: v.plyIndex, invariant: v.invariant });
      if (s.kind !== 'one-move') continue;
      const removed = s.removed.pieces + s.removed.cards + s.removed.ruleKeys + s.removed.statusFields;
      expect(s.size.after).toBeLessThanOrEqual(s.size.before - removed);
      expect(replayShrunk(api, s)).toEqual(expect.any(String));
    }
  }, 60_000);

  it('keeps a line when the failure needs history, with a proven minimum and its reason', async () => {
    const { api } = await loadEngine();
    // A test-only law that reads the run context: no Nb1-c3 after two Black turns.
    const late: Invariant = {
      id: 'test.late-knight', class: 'state', layer: 'L4', cost: 'fast', text: 'test only',
      check: (_api, p, ctx) => (ctx.blackTurnsDone === undefined ? NOT_APPLICABLE : ctx.blackTurnsDone >= 2 && p.move.from === 1 && p.move.to === 18 ? 'late knight' : null),
    };
    const start = { rules: {}, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1' };
    const moves = lineByLan(api, start, ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8', 'Ng1-h3', 'Ng8-h6', 'Nh3-g1', 'Nh6-g8', 'Nb1-c3']);
    const r = shrinkToOneMove(api, { scenario: { id: 'late', ...start, moves }, plyIndex: 8, invariant: late.id }, { extraChecks: [late] });
    expect(r.kind).toBe('line');
    if (r.kind !== 'line') return;
    expect(r.plies).toBe(5);
    expect(r.originalLength).toBe(9);
    expect(r.exhaustive).toBe(true);
    // Every subsequence of lengths 0 to 4 was tried and none fails.
    expect(r.checkedByLength.filter(x => x.length < 5).map(x => x.allRejected)).toEqual([true, true, true, true, true]);
    expect(r.reason).toMatch(/run context/);
  }, 30_000);

  it('emits a clean-must-pass test that fails when its check does not apply, takes witness moves, and the stored known-finding file matches a fresh emission', async () => {
    const { api } = await loadEngine();
    const g2 = FINDINGS.find(f => f.id === 'G2-castle')!;
    const text = emitRegressionTest(g2.shrunk, { name: 'g2-castle-repaired', engine: 'clean-must-pass' });
    expect(text).toContain("import { NOT_APPLICABLE, findLegal, scenarioStart } from '../types';");
    expect(text).toContain(`"lan": ${JSON.stringify(g2.shrunk.lan)}`);
    expect(text).toContain('toBeNull()');
    // A check that does not apply fails the clean-must-pass test: no vacuous pass.
    expect(text).toContain('expect(result, `${CASE.invariant} applies`).not.toBe(NOT_APPLICABLE);');
    expect(text).not.toContain('result === NOT_APPLICABLE ? null');
    expect(text).not.toContain('const APPLIES');
    // Witness moves: the legal list after the move must hold each one exactly `count` times.
    const witnessed = emitRegressionTest(g2.shrunk, { name: 'g2-castle-repaired', engine: 'clean-must-pass', applies: [{ lan: 'G@a1', power: null, count: 1 }] });
    expect(witnessed).toContain('const APPLIES: readonly { lan: string; power: string | null; count: number }[] = [');
    expect(witnessed).toContain('for (const w of APPLIES) expect(legalAfter.filter(');
    expect(witnessed).toContain('G@a1 (no tag) 1 time.');
    expect(() => emitRegressionTest(g2.shrunk, { name: emitName(g2), engine: 'known-finding', finding: g2, applies: [{ lan: 'G@a1', power: null, count: 1 }] }))
      .toThrow('only a clean-must-pass test takes witness moves');
    // The origin line names what the clean engine gave; a case it cannot play fails there as well.
    expect(cleanEngineNote({ kind: 'unplayable', reason: 'the move is not legal' })).toBe('The clean engine of the repository could not play the case when it was emitted (the move is not legal), so the test fails there as well: replace the case with one that engine plays.');
    expect(cleanEngineNote({ kind: 'holds' })).toMatch(/gave holds when it was emitted: the test passes there/);
    // The case of the text still fails on the clean engine: a clean-must-pass test of it flips today.
    expect(replayShrunk(api, g2.shrunk)).toEqual(expect.any(String));
    const file = join(W, 'tools/rules-matrix/regressions', `${emitName(g2)}.test.ts`);
    expect(readFileSync(file, 'utf8')).toBe(emitRegressionTest(g2.shrunk, { name: emitName(g2), engine: 'known-finding', finding: g2 }));
  }, 30_000);
});
