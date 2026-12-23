import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { rulesOf } from './saved';
import { controlReason, mercyMate, mercyShield } from './rule-reasons';

function position(fen: string, power: 'DeathTouch' | 'Darkness' = 'DeathTouch') {
  const game = new Game('RNBQKBNR', rulesOf('both', [
    { king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power },
  ], [['Control'], ['Control']]));
  game.load(game.context.fromFen(fen));
  return game;
}

it('explains Control with the friendly piece that matches the actual capture', () => {
  const game = position('1nrq3k/6pp/8/5Q2/8/7P/5PP1/6K1 b - - 0 9');
  const move = game.legal.find(m => m.power === 'control' && m.from === parseSq('c8') && m.to === parseSq('f5'))!;
  expect(controlReason(game.context, game.pos, move)).toBe('The Rook moved like the Queen on d8.');
  expect(controlReason(game.context, game.pos, game.legal.find(m => !m.power)!)).toBe('');
});

it('describes the pawn exception only where Mercy actually shelters the piece', () => {
  const game = position('6k1/8/8/8/8/3ps3/4N3/4K3 b - - 0 9');
  const to = parseSq('e2');
  const sources = game.legal.filter(m => m.captures.includes(to) && !m.power).map(m => m.from);
  expect(sources).toContain(parseSq('d3'));
  expect(sources).not.toContain(parseSq('e3'));
  expect(mercyShield(game.context, game.pos, to)).toBe('Mercy lets only pawns capture it.');
  expect(mercyShield(game.context, game.pos, parseSq('e3'))).toBe('');
  expect(mercyShield(game.context, game.pos, parseSq('e1'))).toBe('');
});

it('keeps the pawn exception when Darkness changes the capture direction', () => {
  const game = position('6k1/8/8/8/8/3pp3/4N3/4K3 b - - 0 9', 'Darkness');
  const to = parseSq('e2');
  expect(game.legal.filter(m => m.captures.includes(to)).map(m => m.from)).toEqual([parseSq('e3')]);
  expect(mercyShield(game.context, game.pos, to)).toBe('Mercy lets only pawns capture it.');
});

it('names Mercy only when the mated King could otherwise capture the attacker', () => {
  const game = position('4r2k/2r5/8/8/8/7P/1q6/K7 w - - 0 10');
  expect(game.status).toBe('checkmate');
  expect(mercyMate(game)).toBe('A Mercy King cannot capture a Queen.');
  expect(game.legal).toHaveLength(0);
  const guarded = position('1r5k/2r5/8/8/8/7P/1q6/K7 w - - 0 10');
  expect(guarded.status).toBe('checkmate');
  expect(mercyMate(guarded)).toBe('');
  expect(mercyMate(position('1q2r2k/2r5/8/8/8/8/7P/K7 w - - 0 9'))).toBe('');
});
