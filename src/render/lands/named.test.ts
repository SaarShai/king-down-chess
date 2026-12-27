import { beforeAll, expect, it } from 'vitest';
import { ready, widthOf } from '../../interface/play/page/letters';
import { pieces } from '../../interface/play/texts';
import { rowsOf } from './daily';
import { isPiece, isStep, named, nameOnBoard, partsOf } from './named';
import { taskRows } from './task-phone';

beforeAll(ready);
it('the rule of every piece begins with its name, and no card or power is taken for a piece', () => {
  for (const { name, short } of Object.values(pieces)) { const said = named(name, short); expect(isPiece(name), name).toBe(true); expect(said.startsWith(`${name}: moves`), said).toBe(true); expect(partsOf(said)).toEqual([`${name}:`, said.slice(name.length + 2)]); }
  for (const row of ['Freeze: an enemy piece misses its next turn.', 'Moves 1 square: never captures.', 'Checkmate in 2', 'any piece but a King 1 square and follows.']) expect(partsOf(row), row).toBeUndefined();
});
it('a tapped piece of the other side says its rule as yours does, and a power keeps its capital', () => {
  expect(['Black Paladin on d6', 'White King on e1', 'Black Paladin', 'Paladin', 'Knight f3 to e5', 'Black Friday on d6'].map(nameOnBoard)).toEqual(['Paladin', 'King', undefined, undefined, undefined, undefined]);
  expect(named('Pawn', 'Darkness: also moves diagonally.')).toBe('Pawn: Darkness: also moves diagonally.'); expect(['Knight f3 to e5', 'Maester swaps with Paladin', 'Ogre pushes Pawn to c6', 'Rook captures Pawn, check', 'Black Paladin on d6', 'Your turn'].map(isStep)).toEqual([true, true, true, false, false, false]);
});
it('the name has room on the scroll of the Daily and of a lesson, and the goal of a phone keeps its place', () => {
  for (const { name, short } of Object.values(pieces)) {
    const told = named(name, short), rows = rowsOf({ goal: 'Checkmate in 1', line: '', told }), tall = taskRows({ goal: 'Checkmate in 1', line: '', told });
    expect(rows.length, name).toBeLessThanOrEqual(2); for (const { text, size } of rows) { expect(size, text).toBeGreaterThanOrEqual(16); expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(493); }
    expect(tall[0]).toMatchObject({ text: 'Checkmate in 1', y: 1008 }); expect(tall.length, name).toBeLessThanOrEqual(4); for (const { text, size } of tall) expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(412);
  }
});
