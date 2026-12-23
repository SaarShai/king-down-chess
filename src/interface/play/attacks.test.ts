import { expect, it } from 'vitest';
import { GameRules } from '../../game-rules';
import { parseSq, sqName } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { attackSquares } from './attacks';

function attacks(fen: string, from: string, rules = new GameRules()) {
  const { board } = rules.fromFen(fen + ' w - - 0 1');
  const before = board.slice();
  const squares = [...attackSquares(rules, board, parseSq(from))].map(sqName);
  expect(board).toEqual(before);
  return squares;
}

it('shows the six Archer shots across a blocker, never the eight steps', () => {
  expect(attacks('4k3/6pp/8/3a4/3p4/1N6/4P2P/R3K3', 'd5')).toEqual(['b3', 'd3', 'f3', 'b5', 'f5', 'd7']);
  expect(attacks('4k3/8/8/8/3A4/8/8/4K3', 'd4')).toEqual(['d2', 'b4', 'f4', 'b6', 'd6', 'f6']);
});

it('marks defenses up to the first blocker and respects the special pieces', () => {
  const rank = (type: string) => attacks('4k3/8/8/1p1' + type + '1P2/8/8/8/4K3', 'd5').filter(name => name.endsWith('5'));
  expect(rank('r')).toEqual(['b5', 'c5', 'e5', 'f5']);
  expect(rank('l')).toEqual(['a5', 'b5', 'c5', 'e5', 'f5']);
  expect(rank('g')).toEqual([]);
  for (const piece of ['m', 's', 'o']) expect(rank(piece)).toEqual(['c5', 'e5']);
  expect(attacks('4k3/8/8/3s4/4PP2/5P2/8/4K3', 'd5')).not.toContain('f3');
  expect(attacks('4k3/8/8/3l1K2/8/8/8/8', 'd5')).not.toContain('f5');
  expect(attacks('4k3/8/8/3r1G2/8/8/8/4K3', 'd5')).not.toContain('f5');
});

it('uses the current pawn rule and direction without suggesting a legal step', () => {
  const dark = new GameRules({ ...POWERS_BALANCED, kings: [null, { king: 'Shadow', power: 'Darkness' }] });
  const fen = '4k3/8/8/3p4/8/8/8/4K3';
  expect(attacks(fen, 'd5')).toEqual(['c4', 'e4']);
  expect(attacks(fen, 'd5', dark)).toEqual(['d4']);
});
