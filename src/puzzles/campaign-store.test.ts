import { describe, expect, it } from 'vitest';
import { CAMPAIGN_IDS } from './campaign';
import {
  LEARN_KEY, firstState, isComplete, loadLearn, nextIndex, openState, recordHint, recordMiss, recordSolve, reset, saveLearn,
  toLearnState, type LearnState, type Store,
} from './campaign-store';

const NOW = new Date('2026-12-01T10:00:00Z');
const ID = (i: number): string => CAMPAIGN_IDS[i];

/** A store in memory that records each key that the code reads or writes. */
function spyStore(seed: Record<string, string> = {}): Store & { data: Map<string, string>; keys: string[] } {
  const data = new Map(Object.entries(seed)), keys: string[] = [];
  return {
    data, keys,
    getItem: (k: string) => { keys.push(k); return data.get(k) ?? null; },
    setItem: (k: string, v: string) => { keys.push(k); data.set(k, v); },
  };
}

const solveAll = (s: LearnState, n = CAMPAIGN_IDS.length): LearnState => CAMPAIGN_IDS.slice(0, n).reduce((st, id) => recordSolve(st, id, NOW), s);

describe('Learn store: the transitions', () => {
  it('starts with no puzzle solved and puzzle 1 in play', () => {
    expect(firstState()).toEqual({ version: 1, solved: [], current: 0, misses: {}, hintsUsed: {}, completedAt: null });
    expect(reset()).toEqual(firstState());
    expect(openState(null)).toEqual(firstState());
    expect(isComplete(firstState())).toBe(false);
  });

  it('moves to the next puzzle after a solve and keeps the solve order', () => {
    let s = recordSolve(firstState(), ID(0), NOW);
    expect(s.solved).toEqual([ID(0)]);
    expect(s.current).toBe(1);
    s = recordSolve(s, ID(1), NOW);
    expect(s.solved).toEqual([ID(0), ID(1)]);
    expect(nextIndex(s)).toBe(2);
    expect(s.completedAt).toBeNull();
  });

  it('counts misses and hints for each puzzle and ignores unknown ids', () => {
    let s = recordMiss(recordMiss(firstState(), ID(0)), ID(0));
    s = recordHint(s, ID(0));
    expect(s.misses).toEqual({ [ID(0)]: 2 });
    expect(s.hintsUsed).toEqual({ [ID(0)]: 1 });
    expect(recordMiss(s, 'nope')).toBe(s);
    expect(recordHint(s, 'nope')).toBe(s);
    expect(recordSolve(s, 'nope', NOW)).toBe(s);
  });

  it('a replay of a solved puzzle does not lose progress', () => {
    let s = recordMiss(solveAll(firstState(), 5), ID(1));
    s = openState(s, 1);
    expect(s.current).toBe(1);
    s = recordSolve(s, ID(1), NOW);
    expect(s.solved).toEqual(CAMPAIGN_IDS.slice(0, 5));
    expect(s.current).toBe(5);
    expect(s.misses).toEqual({ [ID(1)]: 1 });
  });

  it('opens a solved puzzle or the next one, never a locked one', () => {
    const s = solveAll(firstState(), 3);
    expect(openState(s, 0).current).toBe(0);
    expect(openState(s, 3).current).toBe(3);
    expect(openState(s, 4)).toBe(s);
    expect(openState(s, 20)).toBe(s);
    expect(openState(s, -1)).toBe(s);
    expect(openState(s, 1.5)).toBe(s);
  });

  it('completes once, and keeps the first completion time after a replay', () => {
    const s = solveAll(firstState());
    expect(isComplete(s)).toBe(true);
    expect(s.completedAt).toBe(NOW.toISOString());
    expect(s.current).toBe(CAMPAIGN_IDS.length - 1);
    const again = recordSolve(openState(s, 4), ID(4), new Date('2027-01-01T00:00:00Z'));
    expect(again.completedAt).toBe(NOW.toISOString());
    expect(again.solved).toEqual(s.solved);
    expect(again.current).toBe(5);
  });

  it('never changes the state that it gets', () => {
    const s = firstState(), copy = JSON.parse(JSON.stringify(s));
    recordSolve(s, ID(0), NOW); recordMiss(s, ID(0)); recordHint(s, ID(0)); openState(s, 0);
    expect(s).toEqual(copy);
  });
});

describe('Learn store: the validator', () => {
  it('reads a good state back as it is', () => {
    const s = recordHint(recordMiss(solveAll(firstState(), 4), ID(4)), ID(4));
    expect(toLearnState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it.each([
    ['null', null], ['a number', 7], ['a string', 'x'], ['an array', []], ['no version', { ...firstState(), version: undefined }],
    ['a future version', { ...firstState(), version: 2 }], ['solved not an array', { ...firstState(), solved: 'tc-a1' }],
    ['a solved id not a string', { ...firstState(), solved: [1] }], ['a negative current', { ...firstState(), current: -1 }],
    ['a broken current', { ...firstState(), current: 1.5 }], ['misses an array', { ...firstState(), misses: [] }],
    ['a negative miss', { ...firstState(), misses: { [CAMPAIGN_IDS[0]]: -1 } }], ['a hint count as text', { ...firstState(), hintsUsed: { [CAMPAIGN_IDS[0]]: '1' } }],
    ['a bad time', { ...firstState(), completedAt: 'soon' }],
  ])('refuses %s', (_, v) => {
    expect(toLearnState(v)).toBeNull();
  });

  it('drops unknown puzzle ids and repeated ids, and puts a locked current back on the next puzzle', () => {
    const v = { version: 1, solved: ['tc-zz-gone', ID(0), ID(0), '__proto__'], current: 9, misses: { 'tc-zz-gone': 3, [ID(0)]: 1, __proto__: 5 }, hintsUsed: { constructor: 2 }, completedAt: NOW.toISOString() };
    const s = toLearnState(JSON.parse(JSON.stringify(v)))!;
    expect(s).toEqual({ version: 1, solved: [ID(0)], current: 1, misses: { [ID(0)]: 1 }, hintsUsed: {}, completedAt: null });
    expect(Object.getPrototypeOf(s.misses)).toBe(Object.prototype);
    expect(toLearnState(JSON.parse(`{"version":1,"solved":[],"current":0,"misses":{"__proto__":{"x":1}},"hintsUsed":{},"completedAt":null}`))).toBeNull();
  });
});

describe('Learn store: load and save', () => {
  it('uses only the key kingdown.learn.v1: never the saved game or the Daily Puzzles', () => {
    const other = { 'kingdown.save': '{"game":1}', 'kingdown.dailyPuzzles.v1': '{"version":1}', 'kingdown.other': 'x' };
    const store = spyStore(other);
    expect(loadLearn(store)).toBeNull();
    const s = recordSolve(firstState(), ID(0), NOW);
    expect(saveLearn(s, store)).toBe(true);
    expect(loadLearn(store)).toEqual(s);
    expect(saveLearn(reset(), store)).toBe(true);
    expect(new Set(store.keys)).toEqual(new Set([LEARN_KEY]));
    for (const [k, v] of Object.entries(other)) expect(store.data.get(k)).toBe(v);
    expect([...store.data.keys()].sort()).toEqual([...Object.keys(other), LEARN_KEY].sort());
  });

  it('round-trips a state saved in the middle of the campaign (a reload)', () => {
    const store = spyStore();
    let s = recordHint(recordMiss(solveAll(firstState(), 7), ID(7)), ID(7));
    saveLearn(s, store);
    s = openState(loadLearn(store));
    expect(s.current).toBe(7);
    expect(s.solved).toEqual(CAMPAIGN_IDS.slice(0, 7));
    expect(s.misses).toEqual({ [ID(7)]: 1 });
    s = recordSolve(s, ID(7), NOW);
    saveLearn(s, store);
    expect(loadLearn(store)).toEqual(s);
  });

  it('loads corrupt JSON, a foreign value and a future version as no state', () => {
    for (const raw of ['{not json', '"hello"', '[]', JSON.stringify({ ...firstState(), version: 2, extra: true })]) {
      const store = spyStore({ [LEARN_KEY]: raw });
      expect(loadLearn(store), raw).toBeNull();
      expect(openState(loadLearn(store))).toEqual(firstState());
    }
  });

  it('survives a storage that throws or is missing', () => {
    const throwing: Store = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadLearn(throwing)).toBeNull();
    expect(saveLearn(firstState(), throwing)).toBe(false);
    expect(loadLearn(null)).toBeNull();
    expect(saveLearn(firstState(), null)).toBe(false);
  });

  it('returns false on a quota error and keeps the old saved value', () => {
    const store = spyStore();
    const s = recordSolve(firstState(), ID(0), NOW);
    saveLearn(s, store);
    const full: Store = { getItem: k => store.getItem(k), setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    expect(saveLearn(recordSolve(s, ID(1), NOW), full)).toBe(false);
    expect(loadLearn(store)).toEqual(s);
  });
});
