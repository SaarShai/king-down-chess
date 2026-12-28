import guide from 'virtual:field-guide';
import { expect, test } from 'vitest';
import { diagramOf } from './diagram';

const on = (first: string, last: string, square: string) => square[0] >= first[0] && square[0] <= last[0] && square[1] >= first[1] && square[1] <= last[1];
test('every entry of the Guide has a small board from its own data: all that happens is on it, and the last step is the end of the example', () => {
  for (const entry of guide.entries) for (const [wide, tall] of [[4, 4], [5, 3], [5, 4]]) {
    const board = diagramOf(entry, wide, tall), { first, last } = board, happens = [...board.take, ...board.ice, ...board.dots, ...board.numbers, ...board.arrows.flatMap(arrow => [arrow.from, arrow.to]), ...board.from ? [board.from] : []];
    expect(happens.filter(square => !on(first, last, square)), entry.id).toEqual([]);
    expect([...board.people.keys()].some(square => on(first, last, square)), entry.id).toBe(true);
    expect(last.charCodeAt(0) - first.charCodeAt(0) + 1, entry.id).toBeLessThanOrEqual(5); expect(Number(last[1]) - Number(first[1]) + 1, entry.id).toBeLessThanOrEqual(5);
    expect(board.steps.length + board.ice.length + Number(!!board.from), entry.id).toBeGreaterThan(0);
  }
});
test('a capture is red, a push is not, and a chain has its numbers', () => {
  const of = (id: string) => diagramOf(guide.entries.find(entry => entry.id === id)!);
  expect(of('piece/N').take).toEqual(['e5']); expect(of('piece/O')).toMatchObject({ take: [], from: 'd4' }); expect(of('piece/O').arrows.map(({ from, to }) => from + to)).toEqual(['d4e4', 'e4f4']);
  expect(of('piece/S').numbers).toEqual(['e2', 'd3', 'c4']); expect(of('power/DeathTouch')).toMatchObject({ take: ['d4'], steps: [{ shot: true }] }); expect(of('piece/M').arrows).toHaveLength(2);
});

test('the Archer can shoot sideways or diagonally forward, only once', () => {
  const board = diagramOf(guide.entries.find(entry => entry.id === 'piece/A')!);
  expect(board.people.get('e2')).toBe('-queen');
  expect(board.take).toContain('e2');
  expect(board.arrows).toContainEqual(expect.objectContaining({ from: 'c2', to: 'e2' }));
  expect(board.steps).toHaveLength(1);
  expect(board.steps[0].after.get('e2')).toBe('-queen');
  expect(board.steps[0].after.has('e4')).toBe(false);
});

test('the Archer can shoot sideways or diagonally forward, only once', () => {
  const board = diagramOf(guide.entries.find(entry => entry.id === 'piece/A')!);
  expect(board.people.get('e2')).toBe('-queen');
  expect(board.take).toContain('e2');
  expect(board.arrows).toContainEqual(expect.objectContaining({ from: 'c2', to: 'e2' }));
  expect(board.steps).toHaveLength(1);
  expect(board.steps[0].after.get('e2')).toBe('-queen');
  expect(board.steps[0].after.has('e4')).toBe(false);
});
