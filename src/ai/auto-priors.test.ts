/**
 * Day-0 priors: the value model, the tables, a changed piece, and the evaluation's wiring.
 * Everything runs at fixed seeds; the probe of all pieces takes about 0.1 s.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BLACK, C, K, O, T, WHITE, piece, type PieceType, type Position } from '../rules/engine';
import { DEFAULT_RULES, POWERS_BALANCED, RULES, setRules, type Rules } from '../rules/rules';
import { fromFen } from '../rules/setup';
import { PIECES, definePiece, rulesWithPiece } from '../rules/registry';
import { RuleContext, withRules } from '../rules/rule-context';
import {
  FIT_LETTERS, PRIOR_WEIGHTS, TABLE_CLAMP, autoPriorOf, autoPriorTable, autoPst, clearAutoPriorMemo, dayZeroValues, featuresOf, fitPriorWeights, probedPst, reachOf,
} from './auto-priors';
import { TEMPLAR_ON_CAPITAL, VALUES, autoTableOf, evalBoard, evalParams, evaluate, setEvalParams, setEvaluator } from './eval';
import { evalVector, moverCp, toVector } from '../sim/tune';
import { netHasOgre, netKind, netLoaded } from './nnue/net';
import { worthOf } from '../workshop/judge';
import { resetSearchState, search } from './search';

afterEach(() => { setRules(); setEvalParams(); });

const typeOf = (l: string): PieceType => PIECES.find(p => p.letter === l)!.type!;
const corr = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  const n = a.length, ma = Array.from(a).reduce((s, x) => s + x, 0) / n, mb = Array.from(b).reduce((s, x) => s + x, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
};
const ALL8 = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
const queenLike = definePiece({ id: 'test-queenlike', name: 'Long Rider', atoms: { squares: [], lines: [...ALL8], rules: [] } });
const wazir = definePiece({ id: 'test-wazir', name: 'Wazir', atoms: { squares: [{ x: 1, y: 0, mark: 'both' }, { x: -1, y: 0, mark: 'both' }, { x: 0, y: 1, mark: 'both' }, { x: 0, y: -1, mark: 'both' }], lines: [], rules: [] } });
/** A board with the kings on e1 and e8 and one more piece. */
const lone = (t: PieceType, s: number, c = WHITE): Position => {
  const board = new Uint8Array(64);
  board[4] = piece(K, WHITE); board[60] = piece(K, BLACK); board[s] = piece(t, c);
  return { board, turn: WHITE, halfmove: 0, ply: 0 };
};

describe('the Day-0 value model', () => {
  const fit = fitPriorWeights();

  it('keeps knight < bishop < rook < queen with the frozen weights and in every leave-one-out refit', () => {
    const v = dayZeroValues({}, ['N', 'B', 'R', 'Q']);
    expect(v.N < v.B && v.B < v.R && v.R < v.Q, JSON.stringify(v)).toBe(true);
    const rows = withRules({}, () => ['N', 'B', 'R', 'Q'].map(l => featuresOf(reachOf(typeOf(l)))));
    for (const [out, w] of Object.entries(fit.looWeights)) {
      const p = rows.map(f => w[0] + w[1] * (f.take + f.shot) + w[2] * f.quiet0);
      expect([out, p[0] < p[1] && p[1] < p[2] && p[2] < p[3]]).toEqual([out, true]);
      expect(w.slice(1).every(x => x >= 0)).toBe(true); // reach weights are never negative
    }
  });

  it('freezes the weights that the fit gives under the default rules', () => {
    fit.weights.forEach((w, i) => expect(Math.abs(w - PRIOR_WEIGHTS[i])).toBeLessThan(1e-5));
  });

  it('prints the Day-0 table and holds the leave-one-out bands', () => {
    const table = autoPriorTable({});
    const rows = table.map(p => {
      const fitted = (fit.target as Record<string, number>)[p.letter];
      return `| ${p.letter} | ${p.name} | ${fitted !== undefined ? `fitted ${fitted}` : `seeded ${p.letter === 'P' ? 100 : VALUES[typeOf(p.letter)]}`} | ${p.value} | ${fitted !== undefined ? Math.round(fit.loo[p.letter]) : '-'} | ${Math.min(...p.pst)} | ${Math.max(...p.pst)} |`;
    });
    console.log(['Day-0 priors under the default rules (centipawns)', '| letter | name | fitted or seeded | Day-0 | leave-one-out | table min | table max |', '|---|---|---|---|---|---|---|', ...rows].join('\n'));
    // Honest bounds: about 30 percent for each fitted piece but the guard, whose value is small (0.96
    // pawns), so its band is in pawns: it reads -0.05 when it is left out (the only immune piece).
    for (const l of FIT_LETTERS) {
      const err = fit.loo[l] - fit.target[l];
      if (l === 'G') expect(Math.abs(err)).toBeLessThan(110);
      else expect([l, Math.abs(err) / fit.target[l] < 0.3]).toEqual([l, true]);
    }
    const v = Object.fromEntries(table.map(p => [p.letter, p.value]));
    // The archer reads 0.1 pawns below the knight: its shots have no recapture, which reach does not see.
    for (const l of ['A', 'S']) {
      expect(v[l]).toBeGreaterThanOrEqual(v.N - 50);
      expect(v[l]).toBeLessThanOrEqual(v.R + 100);
    }
    expect(v.S).toBeGreaterThan(v.N);
    expect(v.O).toBeGreaterThanOrEqual(200); expect(v.O).toBeLessThanOrEqual(500);
    expect(v.G).toBeLessThan(250);
    expect(v.P).toBe(100);
    expect(autoPriorOf(queenLike).value).toBeGreaterThan(v.R);
    expect(autoPriorOf(wazir).value).toBeLessThan(v.N);
  });
});

describe('the Day-0 tables', () => {
  it('are integer, symmetric, centred, bounded and deterministic', () => {
    for (const p of PIECES) {
      if (p.type === K) continue;
      const t = withRules({}, () => autoPst(p.type!));
      expect(t).toBeInstanceOf(Int16Array);
      expect(t.length).toBe(64);
      for (let s = 0; s < 64; s++) {
        expect([p.letter, s, t[s]]).toEqual([p.letter, s, t[s ^ 7]]);
        expect(Math.abs(t[s])).toBeLessThanOrEqual(TABLE_CLAMP);
      }
      expect(Math.abs(t.reduce((a, b) => a + b, 0) / 64)).toBeLessThan(1);
      expect(withRules({}, () => autoPst(p.type!))).toBe(t);
    }
  });

  it('correlate positively with the fitted tables of the knight, bishop, rook and queen', () => {
    const pst = evalParams().pst;
    for (const l of ['N', 'B', 'R', 'Q']) expect([l, corr(withRules({}, () => autoPst(typeOf(l))), pst[l]) > 0.1]).toEqual([l, true]);
  });

  it('give a changed Ogre its own graph, table and value, and the default table back after', () => {
    const base = autoPst(O), baseValue = dayZeroValues({}, ['O']).O, baseQuiet = featuresOf(reachOf(O)).quiet0;
    withRules({ ogreStep2: true }, () => {
      expect(featuresOf(reachOf(O)).quiet0).toBeGreaterThan(baseQuiet);
      expect(autoPst(O)).not.toEqual(base);
    });
    expect(dayZeroValues({ ogreStep2: true }, ['O']).O).toBeGreaterThan(baseValue); // more moves
    expect(dayZeroValues({ ogreNoCapture: true }, ['O']).O).toBeLessThan(baseValue - 200); // takes nothing
    expect(autoPst(O)).toBe(base);
    expect(RULES).toEqual({ ...DEFAULT_RULES });
  });

  it('write out the default tables that a fresh probe gives', () => {
    for (const l of ['O', 'C', 'V']) expect([l, Array.from(autoPst(typeOf(l)))]).toEqual([l, Array.from(probedPst(typeOf(l)))]);
  });

  it('do not depend on the caller rules beyond the piece keys', () => {
    // Each probe is cold: the memo and the written-out table would hide a probe that reads the caller's rules.
    const cold = (over: Partial<Rules>) => withRules(over, () => {
      clearAutoPriorMemo();
      return { features: featuresOf(reachOf(O)), table: Array.from(probedPst(O)) };
    });
    const quiet = cold({ ogreStep2: true });
    const loud = cold({
      ...POWERS_BALANCED, ogreStep2: true, beastChains: false, archerShots: 'classic',
      kings: [{ king: 'Shadow', power: 'Darkness' }, { king: 'Spirit', power: 'HolyLight' }],
    });
    expect(loud).toEqual(quiet);
    // The control: a key of the piece itself does change the probe.
    expect(cold({})).not.toEqual(quiet);
    clearAutoPriorMemo();
  });
});

describe('the evaluation reads the Day-0 tables', () => {
  it('scores a fitted-piece board exactly as before', () => {
    // The scores of the evaluation before this change (same boards, same rules).
    const before: [string, number][] = [
      ['rsakgqlb/pppppppp/8/8/8/8/PPPPPPPP/RSAKGQLB w - - 0 1', 0],
      ['r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b - - 2 3', -3],
      ['4k3/2p2a2/1m6/3l4/2S1G3/8/2P2R2/4K3 w - - 0 1', -86],
    ];
    for (const [fen, score] of before) expect([fen, evaluate(fromFen(fen))]).toEqual([fen, score]);
  });

  it('adds the Ogre table to its value under the linear evaluator, and follows a changed Ogre', () => {
    setEvaluator('linear');
    const table = autoPst(O), s = table.findIndex((x, i) => x !== 0 && i !== 4 && i !== 60);
    const pos = lone(O, s);
    const zero = (() => { setEvalParams({ ...evalParams(), auto: { pst: { O: new Array(64).fill(0) } } }); const v = evaluate(pos); setEvalParams(); return v; })();
    const first = evaluate(pos);
    expect(first - zero).toBe(table[s]);
    const changed = withRules({ ogreStep2: true }, () => autoPst(O));
    const d = changed.findIndex((x, i) => x !== table[i] && i !== 4 && i !== 60);
    expect(d).toBeGreaterThanOrEqual(0);
    const pd = lone(O, d), a = evaluate(pd);
    const b = withRules({ ogreStep2: true }, () => evaluate(pd));
    expect(b - a).toBe(changed[d] - table[d]);
    expect(evaluate(pd)).toBe(a);
    expect(evaluate(pos)).toBe(first);
  });

  it('keeps the Templar on its zero table and capital term, and gives a design its table', () => {
    expect(autoTableOf(T).every(x => x === 0)).toBe(true);
    expect(evaluate(lone(T, 27)) - evaluate(lone(T, 17))).toBe(TEMPLAR_ON_CAPITAL);
    withRules(rulesWithPiece(queenLike), () => {
      expect(autoTableOf(T)).toBe(autoPst(T));
      expect(autoTableOf(T).some(x => x !== 0)).toBe(true);
    });
    expect(autoTableOf(T).every(x => x === 0)).toBe(true);
  });

  it('keeps the zero Ogre table in a net leaf, and scores a fallback board as the linear evaluator does', () => {
    if (!netLoaded || !netHasOgre() || netKind() !== 'residual') return;
    const b7 = 49, zeros = new Array<number>(64).fill(0);
    expect(autoPst(O)[b7]).not.toBe(0);
    const ogre = lone(O, b7), mixed = lone(O, b7);
    mixed.board[14] = piece(C, BLACK); // the net does not see a Catapult, so this board falls back
    const linear = [evaluate(ogre), evaluate(mixed)];
    setEvaluator('residual');
    // The linear evaluation does not change with the evaluator.
    expect(autoTableOf(O)).toBe(autoPst(O));
    expect([evaluate(ogre), evaluate(mixed)]).toEqual(linear);
    expect(evalBoard(mixed.board, mixed.turn)).toBe(linear[1]);
    // The net leaf reads the zero Ogre table: an installed zero table changes nothing there.
    const leaf = evalBoard(ogre.board, ogre.turn);
    setEvalParams({ ...evalParams(), auto: { pst: { O: zeros } } });
    expect(evalBoard(ogre.board, ogre.turn)).toBe(leaf);
    expect(evaluate(ogre)).toBe(linear[0] - autoPst(O)[b7]);
  });

  it('holds the tuner mirror equal to evaluate() after each change, with the mirror called first', () => {
    const boards = ['4k3/1O4c1/8/3T4/8/2v5/6o1/4K3 w - - 0 1', '4k3/8/2t2V2/8/1o6/8/5C2/4K3 b - - 0 1'].map(f => fromFen(f));
    const check = (): number[] => {
      const p = evalParams(), v = toVector(p);
      return boards.map(pos => {
        const mine = moverCp(evalVector(pos.board, pos.turn, v, undefined, 1, true), pos.turn, p.tempo);
        expect(mine).toBe(evaluate(pos));
        return mine;
      });
    };
    const plain = check();
    setRules({ ogreStep2: true });
    expect(check()).not.toEqual(plain);
    setRules(rulesWithPiece(wazir));
    expect(check()).not.toEqual(plain);
    setRules();
    setEvalParams({ ...evalParams(), auto: { pst: { O: Array.from({ length: 64 }, (_, s) => s) } } });
    expect(check()).not.toEqual(plain);
    setEvalParams();
    expect(check()).toEqual(plain);
  });

  it('lets an installed table win, and setEvalParams() clear it', () => {
    const mine = Array.from({ length: 64 }, (_, s) => ((s & 7) < 4 ? s & 7 : 7 - (s & 7)) * 3);
    setEvalParams({ ...evalParams(), auto: { pst: { O: mine } } });
    expect(evalParams().auto).toEqual({ pst: { O: mine } });
    expect(Array.from(autoTableOf(O))).toEqual(mine);
    setEvalParams();
    expect(evalParams().auto).toBeUndefined();
    expect(autoTableOf(O)).toBe(autoPst(O));
    expect(() => setEvalParams({ ...evalParams(), auto: { pst: { N: mine } } })).toThrow(/EvalParams.auto/);
  });
});

describe('the evaluation scope of a RuleContext', () => {
  it('applies values, then restores the evaluation and the rules', () => {
    const params = evalParams(), rules = { ...RULES };
    new RuleContext({ ogreStep2: true }, { values: { A: 380, O: 401 } }).run(() => {
      expect(VALUES[typeOf('A')]).toBe(380);
      expect(VALUES[O]).toBe(401);
      expect(RULES.ogreStep2).toBe(true);
    });
    expect(evalParams()).toEqual(params);
    expect(RULES).toEqual(rules);
  });

  it('gives a design its judged worth beside an evaluation parameter set', () => {
    const params = evalParams(), set = { ...evalParams(), values: { ...evalParams().values, A: 377 } };
    const ctx = new RuleContext(rulesWithPiece(queenLike), { evalParams: set });
    ctx.run(c => {
      expect(VALUES[typeOf('A')]).toBe(377);
      expect(VALUES[T]).toBe(Math.round(worthOf(c.rules.design!) * 100));
    });
    expect(evalParams()).toEqual(params);
  });

  it('plays a custom piece in slot T at depth 2 with its Day-0 table', () => {
    const pos = fromFen('4k3/pppp4/8/8/8/8/PPPP4/3TK3 w - - 0 1');
    const r = new RuleContext(rulesWithPiece(wazir)).run(() => { resetSearchState(); return search(pos, { maxDepth: 2 }); });
    expect(r.move).not.toBeNull();
    expect(RULES.design).toBeNull();
  });
});
