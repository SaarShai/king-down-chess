import { afterEach, expect, it } from 'vitest';
import { probeLegalAfter, probeLine, searchLegal, searchSuccessors } from '../ai/search';
import { presetOf, specOf } from '../workshop/model';
import { beastCaptureGraph, legalMoves, makeMove, parseSq, withBeastChainCache } from './engine';
import { positionKey, repetitionIdentity } from './position-key';
import { parseRule, RULES_2017, RULES_2021, setRules } from './rules';
import { fromFen, toFen, toLan } from './setup';

const line = '7k/pppp4/S7/8/8/8/8/7K w - - 0 1';
const route = ['Sa6xa7', 'Sa6xa7xb7', 'Sa6xa7xb7xc7', 'Sa6xa7xb7xc7xd7'];
afterEach(() => setRules());

it('offers all safe stops up to three and refuses the fourth, including in capture search', () => {
  const pos = fromFen(line);
  const capped = legalMoves(pos, 'captures').map(m => toLan(pos, m));
  expect(capped.filter(m => m.startsWith(route[0]))).toEqual(route.slice(0, 3));
  expect(capped).not.toContain(route[3]);
  expect(searchLegal(pos)).toEqual(legalMoves(pos));
  expect(searchSuccessors(pos)).toEqual(legalMoves(pos));
  setRules(parseRule('beastChainMax=0'));
  const unlimited = legalMoves(pos, 'captures').map(m => toLan(pos, m));
  expect(unlimited.filter(m => m.startsWith(route[0]))).toEqual(route);
  expect(capped).toEqual(unlimited.filter(m => m.split('x').length <= 4));
  expect(RULES_2017.beastChainMax).toBe(0);
  expect(RULES_2021.beastChainMax).toBe(0);
  expect(() => parseRule('beastChainMax=-1')).toThrow();
});

it('does not offer an unsafe third stop or a prefix whose only safe exit is a fourth capture', () => {
  const pos = fromFen('7k/r7/1p6/2p5/1p6/S7/8/K7 w - - 0 1');
  expect(legalMoves(pos, 'captures')).toEqual([]);
  expect(searchSuccessors(pos).filter(m => m.captures.length)).toEqual([]);
  setRules({ beastChainMax: 0 });
  expect(legalMoves(pos, 'captures').map(m => toLan(pos, m))).toContain('Sa3xb4xc5xb6xa7');
  setRules();
  const safe = fromFen('7k/8/r7/1p6/1p6/S7/8/K7 w - - 0 1');
  expect(legalMoves(safe, 'captures').map(m => toLan(safe, m))).toEqual(['Sa3xb4xb5xa6']);
});

it('keys compact graphs by cap even when all victim squares remain reachable', () => {
  const pos = fromFen('7k/8/5p2/3pp3/2nS4/8/8/K7 w - - 0 1');
  withBeastChainCache(() => {
    for (const beastChainMax of [0, 3, 2, 1, 0]) {
      setRules({ beastChainMax });
      const graph = beastCaptureGraph(pos.board, parseSq('d4'));
      expect(Math.max(...graph.moves.map(m => m.captures.length))).toBe(beastChainMax || 4);
      expect(new Set(graph.moves.flatMap(m => m.captures))).toEqual(new Set(graph.victims));
      expect(searchLegal(pos)).toEqual(legalMoves(pos));
    }
  });
});

it('caps a Control loan and its Mirror copy; Mimic still borrows quiet moves only', () => {
  setRules({ hands: [['Control', 'MirrorB', 'Mimic'], []] });
  const pos = fromFen(line.replace('S7', 'NS6'));
  for (const suffix of ['!O', '!O!Z']) {
    const moves = legalMoves(pos).map(m => toLan(pos, m));
    const loan = route.map(lan => lan.replace('S', 'N') + suffix);
    expect(moves).toEqual(expect.arrayContaining(loan.slice(0, 3)));
    expect(moves).not.toContain(loan[3]);
  }
  expect(legalMoves(pos).filter(m => m.power === 'mimic' && m.captures.length)).toEqual([]);
  expect(searchSuccessors(pos).every(m => m.captures.length <= 3)).toBe(true);
  setRules({ hands: [['Mirror'], ['Control']] });
  const mirrored = legalMoves({ ...pos, last: [undefined, 'Control'] }).map(m => toLan(pos, m));
  expect(mirrored).toContain('Na6xa7xb7xc7!O!Y');
  expect(mirrored).not.toContain('Na6xa7xb7xc7xd7!O!Y');
  setRules({ hands: [['Control', 'MirrorB'], []], beastChainMax: 0 });
  expect(legalMoves(pos).map(m => toLan(pos, m))).toContain('Na6xa7xb7xc7xd7!O!Z');
});

it('caps the Workshop Beast without changing a custom chain', () => {
  const design = specOf(presetOf('beast'));
  const pos = fromFen(line.replace('S', 'T'));
  const longest = () => Math.max(...legalMoves(pos).map(m => m.captures.length));
  setRules({ design });
  expect(longest()).toBe(3);
  setRules({ design, beastChainMax: 0 });
  expect(longest()).toBe(4);
  setRules({ design: { ...design, rules: [{ when: { on: 'takes' }, does: { a: 'chain' } }] } });
  expect(longest()).toBe(4);
});

it.each(['Haste', 'Rage', 'RageB'] as const)('shares the limit across both %s actions and preserves it through FEN and search', card => {
  setRules({ hands: [[card], []], hasteCaptures: true });
  const pos = fromFen(line);
  for (const first of [1, 2, 3]) {
    const move = legalMoves(pos).find(m => m.power === card.toLowerCase() && m.captures.length === first)!;
    const mid = makeMove(pos, move), restored = fromFen(toFen(mid));
    expect(restored.beastRun).toEqual({ sq: move.to, count: first });
    const follow = legalMoves(mid);
    expect(Math.max(...follow.map(m => m.captures.length))).toBe(3 - first);
    expect(legalMoves(restored)).toEqual(follow);
    expect(searchLegal(mid)).toEqual(follow);
    expect(probeLegalAfter(pos, move)).toEqual(follow);
    const unspent = { ...mid, beastRun: undefined };
    expect(positionKey(unspent)).not.toBe(positionKey(mid));
    expect(repetitionIdentity(unspent)).not.toBe(repetitionIdentity(mid));
    const finish = follow.find(m => m.captures.length === 3 - first)!;
    const end = makeMove(mid, finish);
    expect(end.beastRun).toBeUndefined();
    const probe = probeLine(pos, [move, finish]);
    expect(probe.down[0]).toMatchObject({ key: positionKey(mid), id: repetitionIdentity(mid) });
    expect(probe.down[1]).toMatchObject({ key: positionKey(end), id: repetitionIdentity(end) });
    expect(probe.up[1]).toEqual(probe.down[0]);
    expect(probe.up[0]).toEqual(probe.root);
  }
});

it('tracks the individual Beast in the lab double opening turn', () => {
  setRules({ secondPlayerDoubleFirstTurn: true });
  const pos = fromFen('7k/8/8/8/8/s3s3/PPPPPPPP/7K b - - 0 1');
  const m = legalMoves(pos).find(m => toLan(pos, m) === 'Sa3xa2xb2xc2')!;
  const mid = makeMove(pos, m);
  expect(legalMoves(mid).filter(x => x.from === m.to && x.captures.length)).toEqual([]);
  expect(legalMoves(mid).some(x => x.from === parseSq('e3') && x.captures.length === 3)).toBe(true);
  expect(probeLegalAfter(pos, m)).toEqual(legalMoves(mid));
});
