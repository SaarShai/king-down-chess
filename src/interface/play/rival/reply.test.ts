import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { parseSq } from '../../../rules/engine';
import { checkLines, sentence } from '../texts';

it('names the same king in check and in the log, without repeating the title', () => {
  const game = new Game('RNBQKBNR', { kings: [null, null] });
  game.load(game.context.fromFen('3Rk3/pp3ppp/8/8/8/8/PP3PPP/4K3 b - - 0 14'));
  expect(checkLines(game.context, game.pos, 1, 'Spirit King').lines)
    .toEqual(['Check: Spirit King’s Rook on d8 attacks your King on e8.']);
  expect(checkLines(game.context, game.pos, 0, 'Shadow King').lines)
    .toEqual(['Check: your Rook on d8 attacks Shadow King on e8.']);
});

it('names the landing once in the Bot turn and preserves different landing squares', () => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('3rk1a1/1pg2p1p/p2s2p1/2P1o3/1l2O1P1/P1N3A1/1P1G1P1P/3RKB1S b - - 0 12'));
  const move = game.legal.find(m => m.from === parseSq('d6') && m.to === parseSq('c5'))!;
  expect(sentence(game.pos, move, true, false, true)).toBe('Beast captures the Pawn on c5.');
  expect(sentence(game.pos, move, true)).toBe("The opponent's Beast captures the Pawn on c5 and ends on c5.");
  expect(sentence(game.pos, { ...move, to: parseSq('c6') }, true, false, true)).toContain('c5 and ends on c6.');
  const pawn = game.legal.find(m => m.from === parseSq('a6') && m.to === parseSq('a5'))!;
  expect(sentence(game.pos, pawn, true, false, true)).toBe('Pawn moves from a6 to a5.');
});
