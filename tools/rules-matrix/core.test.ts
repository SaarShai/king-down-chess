/**
 * The fast gate of the rules matrix core: the bundle, the factors, the layer anchors, the invariant
 * registry, a clean product walk and two planted faults (scout/tooling.md section 4): a search key fault
 * and the rule battery's eval-nan fault.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { HOOKS, HOOKS_COMPLETE, cards, pairUniverse, powers } from './factors';
import { INVARIANTS } from './invariants';
import { verifyAnchors } from './layers';
import { walk } from './walk';

/** The search's shove write, with a wrong key bit when the key is kept (verified once in the worktree). */
const SHOVE = 'if (m.shove) { put(m.shove.to, board[m.shove.from], keyed); put(m.shove.from, 0, keyed); }';
const ZOBRIST_FAULT = { file: 'src/ai/search.ts', from: SHOVE, to: `${SHOVE.slice(0, -1)} if (keyed) hLo ^= 1; }` };
/** The rule battery's eval-nan fault: the linear evaluation is NaN while a white Ogre (byte 12) is on the board. */
const EVAL_RETURN = 'if (GUARD_ON) score += guardTerms(board);\n  return Math.round(turn === WHITE ? score : -score) + TEMPO;';
const EVAL_NAN_FAULT = { file: 'src/ai/eval.ts', from: EVAL_RETURN, to: EVAL_RETURN.replace('+ TEMPO;', '+ TEMPO + (board.includes(12) ? NaN : 0);') };

describe('rules matrix core', () => {
  it('loads isolated bundles: two bundles share no RULES', async () => {
    const a = await loadEngine(), b = await loadEngine();
    expect(a.identity.sourceDigest).toBe(b.identity.sourceDigest);
    expect(a.api.RULES).not.toBe(b.api.RULES);
    a.api.setRules({ markFree: true });
    expect(a.api.RULES.markFree).toBe(true);
    expect(b.api.RULES.markFree).toBe(false);
    a.api.setRules();
  }, 20_000);

  it('refuses a mutation that does not match exactly once', async () => {
    await expect(loadEngine(W, { mutations: [{ file: 'src/rules/engine.ts', from: 'no such text in the engine', to: '' }] })).rejects.toThrow(/match once/);
  }, 20_000);

  it('counts 18 hooks, 12 powers, 36 cards and 1,296 pairs', async () => {
    const { api } = await loadEngine();
    expect(HOOKS_COMPLETE).toBe(true);
    expect(HOOKS).toHaveLength(18);
    expect(new Set(HOOKS).size).toBe(18);
    const tags = new Set(api.PIECES.flatMap(p => p.hooks));
    for (const t of tags) expect(HOOKS).toContain(t);
    expect(powers(api)).toHaveLength(12);
    expect(cards(api)).toHaveLength(36);
    const pairs = pairUniverse(api);
    expect(pairs).toHaveLength(1296);
    expect(new Set(pairs.map(p => p.id)).size).toBe(1296);
    expect(pairs.filter(p => p.kind === 'HxC')).toHaveLength(648);
    expect(pairs.filter(p => p.kind === 'HxP')).toHaveLength(216);
    expect(pairs.filter(p => p.kind === 'CxP')).toHaveLength(432);
    expect(pairs.map(p => p.id)).toContain('hook:shot|card:Strike');
  }, 20_000);

  it('finds every layer anchor exactly once in the worktree', () => {
    expect(verifyAnchors(file => readFileSync(join(W, file), 'utf8')).map(x => `${x.step.id}: ${x.count}`)).toEqual([]);
  });

  it('has no duplicate invariant id', () => {
    expect(new Set(INVARIANTS.map(x => x.id)).size).toBe(INVARIANTS.length);
  });

  it('passes a 2,000-ply product walk with no violation', async () => {
    const { api } = await loadEngine();
    const r = walk(api, { seed: 20261206, plies: 2000 });
    expect(r.error).toBeUndefined();
    expect(r.plies).toBe(2000);
    expect(r.violations.map(v => `${v.invariant}: ${v.message}`)).toEqual([]);
    expect(r.fullPlies).toBeGreaterThan(0);
  }, 20_000);

  it('fails a 600-ply walk on a bundle with a planted key fault, with a key violation', async () => {
    const { api, identity } = await loadEngine(W, { mutations: [ZOBRIST_FAULT] });
    expect(identity.mutated).toEqual(['src/ai/search.ts']);
    const r = walk(api, { seed: 20261206, plies: 600 });
    const failed = Object.entries(r.tally).filter(([, t]) => t.violations > 0).map(([id]) => id);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every(id => INVARIANTS.find(x => x.id === id)?.class === 'key')).toBe(true);
  }, 20_000);

  it('fails a 1,000-ply walk on a bundle with the planted eval-nan fault, with a search violation only', async () => {
    const { api, identity } = await loadEngine(W, { mutations: [EVAL_NAN_FAULT] });
    expect(identity.mutated).toEqual(['src/ai/eval.ts']);
    const r = walk(api, { seed: 20261206, plies: 1000 });
    expect(r.error).toBeUndefined();
    const failed = Object.entries(r.tally).filter(([, t]) => t.violations > 0).map(([id]) => id);
    expect(failed).toContain('search.eval-finite');
    expect(failed.every(id => INVARIANTS.find(x => x.id === id)?.class === 'search')).toBe(true);
  }, 20_000);
});
