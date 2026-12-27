import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileBook } from '../../../tools/field-guide/compile';
import { GameRules } from '../../game-rules';
import { KINGS } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/engine';
import { learningEntry, newPieces } from './learning';
import { sideWords } from './side-words';

const entries = compileBook().entries.filter(e => e.section !== 'card');

it('names the side in every Guide line about a rival’s piece or power', () => {
  const lines = entries.flatMap(e => [e.headline, e.watchOut, ...e.facts.map(f => f.text)]);
  const context = new GameRules(POWERS_BALANCED);
  lines.push(...Object.values(KINGS).flat().flatMap(id => { const e = learningEntry({ kind: 'power', id }, context); return [e.full, e.short]; }),
    ...[...newPieces].map(type => learningEntry({ kind: 'piece', type: type as never }, context).full));
  for (const line of lines) {
    const told = sideWords(line, 'Black');
    expect(told, line).not.toMatch(/\byou(r|rs)?\b|§/i);
    expect(told, line).not.toMatch(/Black Black|the the|a a|ranks 1 to 4/i);
    if (!/\byou(r)?\b/i.test(line)) expect(told).toBe(line);
  }
});
it.each([
  ['Your pawns cannot capture diagonally. They capture only straight ahead.', 'Black pawns capture only straight ahead.'],
  ['Your King captures an enemy piece next to it without moving.', 'The Black King captures an enemy piece next to it without moving.'],
  ['One of your pawns becomes a piece you lost earlier, on the same square.', 'One Black pawn becomes a piece Black lost earlier, on the same square.'],
  ['Any of your pawns can step 2 squares straight ahead, from any rank.', 'Any Black pawn can step 2 squares straight ahead, from any rank.'],
  ['With any of your pieces next to it, your King too.', 'With any Black piece next to it, the Black King too.'],
  ['You choose where the chain stops. It cannot capture a Guard.', 'Black chooses where the chain stops. It cannot capture a Guard.'],
  ['The same piece moves again, or you stop.', 'The same piece moves again, or Black stops.'],
])('%s', (own, theirs) => expect(sideWords(own, 'Black')).toBe(theirs));
it('the Guide of a match asks for the side of a rival’s piece or power', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8'), page = readFileSync(new URL('./field-guide/page.ts', import.meta.url), 'utf8');
  expect(main).toContain('rival(id: string)');
  expect(page).toContain('sideWords(words, rival)');
});
