/**
 * The repair-round gates of the walk: each ported check family fails on a planted mutant and holds on
 * the clean engine; cons.reserve catches the paladin-reserve fault in both copies (engine and search);
 * a mutant guard drop is not a known finding; every finding shape names at least one term.
 * findings-floors-clean.test.ts and findings-floors-nocard.test.ts hold the walk floors.
 */
import { CASTLE_FIXTURE } from './castle-fixture';
import { workerResult } from '../lib/test-process';
import type { WalkResult } from './walk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { FINDINGS, isKnown, shapeHolds, useCleanEngine } from './findings';
import { runInvariants } from './invariants';
import { walk, walkVerdict } from './walk';
import type { Api, Rules, SourceMutation } from './types';

const E = 'src/rules/engine.ts', S = 'src/ai/search.ts', G = 'src/game.ts', TR = 'src/rules/transcript.ts';

/** Small in-memory mutants, one per ported family (the old tool has none for them). */
const MUTANTS: Record<string, SourceMutation[]> = {
  'repetition-at-two': [{ file: G, from: "(this.seen.get(key) ?? 1) >= 3 ? 'drawRepetition'", to: "(this.seen.get(key) ?? 1) >= 2 ? 'drawRepetition'" }],
  'undo-keeps-seen': [{ file: G, from: 'if (n > 0) this.seen.set(key, n); else this.seen.delete(key);', to: '' }],
  'knight-no-quiet-left': [{ file: E, from: 'case N: return leaper(board, from, c, p, KNIGHT, mode, out);', to: 'case N: { const q: Move[] = []; leaper(board, from, c, p, KNIGHT, mode, q); for (const x of q) if (x.captures.length || x.to % 8 >= from % 8) out.push(x); return; }' }],
  'black-knight-no-retreat': [{ file: E, from: 'case N: return leaper(board, from, c, p, KNIGHT, mode, out);', to: 'case N: { const q: Move[] = []; leaper(board, from, c, p, KNIGHT, mode, q); for (const x of q) if (c === 0 || x.captures.length || (x.to >> 3) <= (from >> 3)) out.push(x); return; }' }],
  'code-drops-kings': [{ file: TR, from: 'for (const k of set.kings) w.u8(k ? 1 + POWERS.findIndex(p => p.king === k.king && p.power === k.power) : 0);', to: 'for (const k of set.kings) w.u8(0);' }],
  'paladin-reserve-both': [
    { file: E, from: 'if (m.selfRemove) out[colorOf(mover) * 16 + typeOf(mover)]++;', to: 'if (m.selfRemove && !m.power) out[colorOf(mover) * 16 + typeOf(mover)]++;' },
    { file: S, from: 'if (m.selfRemove) lostAdd(own + typeOf(mover), 1);', to: 'if (m.selfRemove && !m.power) lostAdd(own + typeOf(mover), 1);' },
  ],
  'rank12-rank1-twice': [{ file: E, from: 'const r0 = (c === WHITE ? i : 7 - i) * 8;', to: 'const r0 = (c === WHITE ? 0 : 7) * 8;' }],
};

/** The family check each mutant must fail on a 2,000-ply product walk (fullEvery 4). */
const FAMILY: [mutant: string, check: string][] = [
  ['repetition-at-two', 'term.threefold'],
  ['undo-keeps-seen', 'game.undo-redo'],
  ['knight-no-quiet-left', 'geometry.file-reflection'],
  ['black-knight-no-retreat', 'symmetry.colour-count'],
  ['code-drops-kings', 'game.transcript'],
];
const FAMILY_CHECKS = [...FAMILY.map(([, c]) => c), 'geometry.move-shape', 'cons.reserve'];

let clean: Api;
beforeAll(async () => {
  clean = (await loadEngine(W)).api;
  useCleanEngine((await loadEngine(W)).api);
});
afterAll(() => useCleanEngine(null));

describe('rules matrix walk families and floors', () => {
  it('fails each ported family on its mutant, and holds them on the clean engine', async () => {
    const r0 = walk(clean, { seed: 20261206, plies: 2000, fullEvery: 4 });
    expect(r0.error).toBeUndefined();
    for (const id of FAMILY_CHECKS) expect(r0.unknown[id] ?? 0, `clean ${id}`).toBe(0);
    for (const id of FAMILY_CHECKS) expect(r0.tally[id]?.checks ?? 0, `clean ${id} runs`).toBeGreaterThan(0);
    await Promise.all(FAMILY.map(async ([mutant, check]) => {
      const r = await workerResult<WalkResult>(new URL('./walk-fixture-worker.ts', import.meta.url), {
        mutations: MUTANTS[mutant], options: { seed: 20261206, plies: 2000, fullEvery: 4, stopOnUnknown: check },
      });
      expect(r.unknown[check] ?? 0, `${mutant} fails ${check}`).toBeGreaterThan(0);
      expect(walkVerdict(r, false).verdict, mutant).toBe('FAIL');
    }));
  }, 120_000);

  it('catches the paladin-reserve fault in both copies with cons.reserve on the paladin case', async () => {
    const fen = '6k1/8/8/8/8/3m4/8/2MNL1K1 w - - 0 1';
    const rules = { hands: [['Sacrifice', 'Control'], []], kings: [{ king: 'Mud', power: 'March' }, { king: 'Spirit', power: 'Mercy' }], marchUses: 0 } as unknown as Partial<Rules>;
    const fails = (api: Api): string[] => {
      try {
        api.setRules(JSON.parse(JSON.stringify(rules)));
        const before = api.fromFen(fen), legal = api.legalMoves(before);
        const move = legal.find(m => m.selfRemove && m.power);
        expect(move, 'a power move where the paladin removes itself').toBeDefined();
        const after = api.makeMove(before, move!);
        return runInvariants(api, { index: 0, before, move: move!, after, legalBefore: legal }, { patch: rules, legalAfter: api.legalMoves(after) }, { level: 'fast' }).map(v => `${v.id}: ${v.message}`);
      } finally {
        api.setRules();
      }
    };
    expect(fails(clean)).toEqual([]);
    const { api } = await loadEngine(W, { mutations: MUTANTS['paladin-reserve-both'] });
    expect(fails(api)).toContain('cons.reserve: reserve: side 0 L 0, want 1');
  }, 60_000);

  it('reports a mutant rank-1 guard drop as FAIL, not as a known finding', async () => {
    const { api } = await loadEngine(W, { mutations: MUTANTS['rank12-rank1-twice'] });
    // This walk reaches an open back rank with a Guard in reserve under rank12.
    const probe = (engine: Api) => walk(engine, { seed: 1, plies: 2000, lab: true, fullEvery: 0, stopOnUnknown: 'state.lan-unique', classify: (v, labKeys) => (labKeys.length ? isKnown(v) : null) });
    expect(probe(clean).unknown['state.lan-unique'] ?? 0).toBe(0);
    const r = probe(api);
    expect(r.violations.some(v => v.invariant === 'state.lan-unique' && /^LAN G@[a-h][18] twice /.test(v.message))).toBe(true);
    expect(r.unknown['state.lan-unique'] ?? 0).toBeGreaterThan(0);
    for (const v of r.violations.filter(x => x.invariant === 'state.lan-unique')) expect(isKnown(v), v.message).toBeNull();
    expect(walkVerdict(r, true).verdict).toBe('FAIL');
  }, 60_000);

  it('gives every finding a shape with at least one term, and refuses a case outside the shape', () => {
    for (const f of FINDINGS) {
      const s = f.shape ?? {};
      const terms = [s.tag, s.fields?.length ? s.fields : undefined, s.plyAtMost, s.twin, s.cause].filter(x => x !== undefined);
      expect(terms.length, f.id).toBeGreaterThan(0);
    }
    // Each message passes the finding's message match, so only the shape can refuse it.
    const other: Record<string, string> = {
      'G2-castle': 'LAN O-O twice (tags haste, rage)',
    };
    // No open finding uses the shape terms plyAtMost and cause now (B1, G1 and G1-held are repaired), so a literal shape holds them to their meaning.
    const one = (fen: string, ply?: number) => ({ fen, state: ply === undefined ? {} : { ply }, move: { captures: [], from: 48, to: 40 }, lan: 'a7-a6' });
    expect(shapeHolds({ shape: { plyAtMost: 2 } }, one('4k3/p7/8/8/8/8/8/4K3 b - - 0 1')), 'ply 1 from the FEN').toBe(true);
    expect(shapeHolds({ shape: { plyAtMost: 2 } }, one('4k3/p7/8/8/8/8/8/4K3 b - - 0 2')), 'ply 3 from the FEN').toBe(false);
    expect(shapeHolds({ shape: { plyAtMost: 2 } }, one('4k3/p7/8/8/8/8/8/4K3 b - - 0 1', 3)), 'a stored ply wins over the FEN').toBe(false);
    expect(shapeHolds({ shape: { cause: '^missing [1-9]' } }, one('4k3/p7/8/8/8/8/8/4K3 b - - 0 1'), 'missing 1 [], extra 0 []')).toBe(true);
    expect(shapeHolds({ shape: { cause: '^missing [1-9]' } }, one('4k3/p7/8/8/8/8/8/4K3 b - - 0 1'), 'missing 0 [], extra 1 []')).toBe(false);
    for (const id of Object.keys(other)) {
      const f = id === CASTLE_FIXTURE.id ? CASTLE_FIXTURE : FINDINGS.find(x => x.id === id)!;
      const v = { invariant: f.shrunk.invariant, message: other[id], scenario: { id, rules: f.shrunk.rules, fen: f.shrunk.fen, moves: [f.shrunk.move] }, oneMove: { fen: f.shrunk.fen, state: f.shrunk.state ?? {}, move: f.shrunk.move, lan: f.shrunk.lan } };
      expect(isKnown(v, null), `${id} with another cause`).toBeNull();
    }
  });
});
