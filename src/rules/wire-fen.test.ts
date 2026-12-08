import { expect, it } from 'vitest';
import { Game } from '../game';
import { fromFen, toFen, toFenWithImplicitPly, toLegacyReplayFen, wireFen } from './setup';

it('drops only the action count from the wire FEN', () => {
  const base = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w - - 1 1';
  expect(wireFen(base)).toBe(base);
  expect(wireFen(`${base} p1`)).toBe(base);
  expect(wireFen(`${base} p1/u1.0/hf3`)).toBe(`${base} u1.0/hf3`);
  expect(wireFen(`${base} u1.0/p12`)).toBe(`${base} u1.0`);
  expect(wireFen(`${base} p2/s`)).toBe(`${base} s`);
  expect(wireFen(`${base} u1.0`)).toBe(`${base} u1.0`);
  expect(wireFen('')).toBe('');
});

it('writes the action count after a held action, and the wire form reads back to the same rules state', () => {
  const game = new Game('RNBQKBNR', { hands: [['Haste'], []] });
  expect(game.playLan(['Ng1-f3!H'])).toBe(1);
  const fen = toFen(game.pos);
  expect(fen.split(' ')[6]).toMatch(/^p1\//);
  expect(fromFen(fen)).toEqual(game.pos);
  const wire = wireFen(fen);
  expect(wire.split(' ')[6] ?? '').not.toMatch(/(^|\/)p\d/);
  expect(wire).toBe(toFenWithImplicitPly(game.pos));
  expect(toLegacyReplayFen(game.pos)).toBe(wire);
  const read = fromFen(wire);
  expect({ ...read, ply: game.pos.ply }).toEqual(game.pos);
  expect(game.context.legalMoves(read).map(m => game.context.toLan(read, m))).toEqual(game.legal.map(m => game.context.toLan(game.pos, m)));
});
