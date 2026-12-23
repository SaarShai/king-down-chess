import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileBook } from '../../../../tools/field-guide/compile';
import { kingFirst } from './page';

const entries = compileBook().entries, of = (id: string) => entries.find(e => e.id === id)!;
const labels = (id: string) => kingFirst(of(id)).facts.map(fact => fact.label);

it('leads with the King’s own rule for a power that also changes the King, and says it once', () => {
  expect(kingFirst(of('power/Darkness')).headline).toBe('Your King can also move 2 squares in a line, over an empty square. It must land on a safe square.');
  expect(labels('power/Darkness')).toEqual(['Pawns', 'Captures']);
  expect(kingFirst(of('power/HolyLight')).headline).toBe('Enemy pawns cannot capture your King, so a pawn never gives check.');
  expect(labels('power/HolyLight')).toEqual(['Shelter', 'Captures']);
});
it('keeps every other entry, and the book itself, as they are', () => {
  for (const e of entries) if (!['power/Darkness', 'power/HolyLight'].includes(e.id)) expect(kingFirst(e), e.id).toBe(e);
  expect(of('power/Darkness').headline).toMatch(/^Your pawns also step/);
});
it('only a King on the board asks for it: a tap on a power, a card or another piece does not', () => {
  const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
  expect(main).toContain('if (subject) read(subject, !requested && !!king && !shown && !armedResource());');
  expect(main).toContain("read(king ? { kind: 'power', id: king.power } : { kind: 'piece', type: typeOf(code) }, !!king);");
  expect(main).toContain('read: () => { side = item.side; read(item.subject); },');
});
