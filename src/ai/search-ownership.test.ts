import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_RULES, RULES, RULES_2017, Rules, setRules } from '../rules/rules';
import { fromFen, startPosition, toLan } from '../rules/setup';
import { R, legalMoves, makeMove } from '../rules/engine';
import { positionKey } from '../rules/position-key';
import * as evaluation from './eval';
import { setDesignValue, setEvaluator, setPieceValues, VALUES } from './eval';
import { PRESETS, specOf } from '../workshop/model';
import { leafPowers, resetSearchState, search, searchOwned, setPowerHold } from './search';

afterEach(() => { setRules(); setDesignValue(null); resetSearchState(); });

it('isolates game lifetimes while retaining the current game’s warm search tables', () => {
  setEvaluator('residual');
  const pos = startPosition('RALSKMOG'), opts = { maxDepth: 3 };
  const configs = [DEFAULT_RULES, { ...DEFAULT_RULES, ...RULES_2017 }];
  const fresh = configs.map(rules => {
    setRules(rules); setDesignValue(rules.design); resetSearchState();
    return search(pos, opts);
  });
  expect(fresh.map(result => toLan(pos, result.move!))).toEqual(['c2-c3', 'Mf1<>g1']);

  const owners = [{}, {}];
  for (const index of [0, 1, 0, 1]) {
    const rules = configs[index];
    const before = structuredClone(RULES), values = { ...VALUES };
    expect(searchOwned(owners[index], rules, pos, opts)).toEqual(fresh[index]);
    expect(RULES).toEqual(before);
    expect(VALUES).toEqual(values);
  }
  const warm = searchOwned(owners[1], configs[1], pos, opts);
  expect(warm.move).toEqual(fresh[1].move);
  expect(warm.score).toBe(fresh[1].score);
  expect(warm.nodes).toBeLessThan(fresh[1].nodes);

  // A fresh game with identical rules must not inherit another game's search decisions.
  expect(searchOwned({}, configs[1], pos, opts)).toEqual(fresh[1]);
});

it('rejects entropy callbacks before entering owned rules or reading search options', () => {
  const before = structuredClone(RULES), values = { ...VALUES };
  const rules = { ...DEFAULT_RULES, classicChess: true }, pos = startPosition('RNBQKBNR');
  const rng = vi.fn(() => 0.5), read = vi.fn(() => 1);
  expect(() => searchOwned({}, rules, pos, { get maxDepth() { return read(); }, rng } as never)).toThrow('entropy callback');
  expect(rng).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(RULES).toEqual(before);
  expect(VALUES).toEqual(values);
});

it('owns design values and restores ambient rules and values after success and failure', () => {
  setEvaluator('linear');
  const design = specOf(PRESETS.find(p => p.key === 'rook')!);
  const rules = { ...DEFAULT_RULES, design }, pos = fromFen('7k/8/8/8/8/8/3T4/K7 w - - 0 1');
  setRules(rules); setDesignValue(design); resetSearchState();
  const fresh = search(pos, { maxDepth: 1 });
  setRules(); setDesignValue(null);
  const before = structuredClone(RULES), values = { ...VALUES };
  expect(searchOwned({}, rules, pos, { maxDepth: 1 })).toEqual(fresh);
  expect(RULES).toEqual(before);
  expect(VALUES).toEqual(values);
  expect(() => searchOwned({}, rules, pos, { get maxDepth(): number {
    expect(RULES).toEqual(rules);
    expect(VALUES).not.toEqual(values);
    throw new Error('search options');
  } })).toThrow('search options');
  expect(RULES).toEqual(before);
  expect(VALUES).toEqual(values);
});

it('restores caller values, evaluator, holds and warm tables after a child evaluation throws', () => {
  const rules = { ...DEFAULT_RULES, hands: [['Salvation'], []] } as Rules;
  const lost = new Array<number>(32).fill(0);
  lost[R] = 1;
  const pos = { ...fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 1'), lost };
  const opts = { maxDepth: 2, history: [123, 456] };
  const warm = () => {
    resetSearchState();
    search(pos, opts);
  };
  setRules(rules);
  setEvaluator('residual');
  setPieceValues({ R: 575 });
  setPowerHold({ salvationShare: 0.8 });
  const caller = evaluation.captureEvalState();
  const before = structuredClone(pos), values = { ...VALUES }, term = leafPowers(pos).term;
  try {
    warm();
    const expected = search(pos, opts);
    warm();
    searchOwned({}, rules, pos, opts);
    expect(evaluation.captureEvalState()).toEqual(caller);
    expect(leafPowers(pos).term).toBe(term);
    expect(search(pos, opts)).toEqual(expected);
    warm();
    const fault = vi.spyOn(evaluation, 'evalBoardAcc').mockImplementationOnce(() => {
      evaluation.setEvalParams({ ...caller, tempo: 45, guard: { e1: 25 }, evaluator: 'linear' });
      setPieceValues({ R: 999 });
      setPowerHold({ salvationShare: 0.1 });
      setEvaluator('linear');
      throw new Error('child evaluation');
    });
    try {
      expect(() => searchOwned({}, rules, pos, opts)).toThrow('child evaluation');
    } finally {
      fault.mockRestore();
    }
    expect(pos).toEqual(before);
    expect(RULES).toEqual(rules);
    expect(VALUES).toEqual(values);
    expect(evaluation.captureEvalState()).toEqual(caller);
    expect(leafPowers(pos).term).toBe(term);
    expect(search(pos, opts)).toEqual(expected);
  } finally {
    setPowerHold();
    setEvaluator('linear');
  }
});

it('retains an active caller board and repetition path across an owned search', () => {
  const pos = fromFen('4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1');
  const other = fromFen('7k/8/8/8/8/8/3R4/K7 b - - 0 1');
  const history = [positionKey(makeMove(pos, legalMoves(pos)[0]))];
  const opts = { maxDepth: 2, history };
  setEvaluator('residual');
  resetSearchState();
  const expected = search(pos, opts);
  resetSearchState();
  const real = evaluation.evalBoardAcc;
  const nested = vi.spyOn(evaluation, 'evalBoardAcc').mockImplementationOnce((...args) => {
    const before = args[0].slice();
    searchOwned({}, { ...DEFAULT_RULES, classicChess: true }, other, { maxDepth: 1, history: [123] });
    expect(args[0]).toEqual(before);
    return real(...args);
  });
  try {
    expect(search(pos, opts)).toEqual(expected);
    expect(nested).toHaveBeenCalled();
  } finally { nested.mockRestore(); setEvaluator('linear'); }
});

it('keeps the previous table after a failed direct search', () => {
  const pos = fromFen('4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1');
  const opts = { maxDepth: 3 };
  const warm = () => {
    resetSearchState();
    search(pos, opts);
  };
  warm();
  const expected = search(pos, opts);
  warm();
  const real = evaluation.evalBoardAcc;
  let leaves = 0;
  const fault = vi.spyOn(evaluation, 'evalBoardAcc').mockImplementation((...args) => {
    if (++leaves === 80) throw new Error('later child evaluation');
    return real(...args);
  });
  try {
    expect(() => search(pos, { maxDepth: 4, multiPv: 2 })).toThrow('later child evaluation');
  } finally { fault.mockRestore(); }
  expect(search(pos, opts)).toEqual(expected);
});

it('uses separate table entries when the root history or evaluator changes', () => {
  const pos = fromFen('4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1');
  const history = [positionKey(makeMove(pos, legalMoves(pos)[0]))];
  const opts = { maxDepth: 3, history };
  setEvaluator('linear');
  resetSearchState();
  const expected = search(pos, opts);
  resetSearchState();
  search(pos, { maxDepth: 3 });
  expect(search(pos, opts)).toEqual(expected);

  setEvaluator('residual');
  try {
    const actual = search(pos, opts);
    resetSearchState();
    expect(actual).toEqual(search(pos, opts));
  } finally { setEvaluator('linear'); }
});
