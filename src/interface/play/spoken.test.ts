import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { DraftTurn } from './turn';
import { taskLine, whereLine } from './spoken';

const draftOf = (fen: string, rules?: object) => {
  const game = new Game('RNBQKBNR', rules as never); game.load(game.context.fromFen(fen)); return new DraftTurn(game);
};

it('says in words what the marks show: captures first, then the free squares', () => {
  const draft = draftOf('7k/8/8/3p4/4P3/8/8/K7 w - - 0 1');
  expect(whereLine(draft, parseSq('e4'))).toBe('It can capture on d5. It can go to e5.');
});

it('names a few squares and counts the rest, so that a Queen is not half a minute long', () => {
  expect(whereLine(draftOf('7k/8/8/8/3Q4/8/8/K7 w - - 0 1'), parseSq('d4'))).toMatch(/^It can go to ([a-h][1-8], ){7}[a-h][1-8] and \d+ more\.$/);
});

it('says nothing for a piece without a legal action', () => {
  expect(whereLine(draftOf('7k/8/8/8/8/P7/P7/K7 w - - 0 1'), parseSq('a2'))).toBe('');
});

it('names the next bites of a Beast while its chain is open', () => {
  const draft = draftOf('7k/8/8/2p5/3p4/4S3/8/K7 w - - 0 1');
  draft.bite(parseSq('e3'), parseSq('d4'));
  expect(whereLine(draft, parseSq('e3'))).toBe('It can capture on c5.');
});

it('names the pieces that an armed power accepts before a piece is chosen', () => {
  const draft = draftOf('7k/7p/n7/8/8/8/7P/K7 w - - 0 1', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] });
  expect(whereLine(draft, null)).toBe('');
  draft.arm('freeze');
  expect(whereLine(draft, null)).toMatch(/^Choose .*a6.*\.$/);
});

it('a puzzle says its side and its task with the first words, and nothing cuts the reply off', () => {
  expect(taskLine(1, 'Checkmate in 1.')).toBe('You play Black. Checkmate in 1.');
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toContain("context, gauntletPrompt && taskLine(player, gauntletPrompt)].filter(Boolean)");
});
