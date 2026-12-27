import { expect, it } from 'vitest';
import { Game } from '../game';
import { matchPromotions } from './readings';
import { KINGS, parseKing, parseRule, POWERS_BALANCED, type PowerName, type Rules } from './rules';
import { LETTERS } from './engine';

function start(fen: string, power: PowerName, trial: Partial<Rules> = {}, black = false) {
  const king = Object.keys(KINGS).find(k => KINGS[k as keyof typeof KINGS].some(p => p === power));
  const seat = parseKing(king + ':' + power);
  const backRank = 'ALOGKMSR';
  const g = new Game(backRank, {
    ...POWERS_BALANCED, ...matchPromotions({ backRank }), kings: black ? [null, seat] : [seat, null], ...trial,
  });
  g.load(g.context.fromFen(fen));
  return g;
}

const moves = (g: Game) => g.legal.map(m => g.context.toLan(g.pos, m)).sort();

it('limits a king Freeze to the selected half from either seat and leaves a card alone', () => {
  const fen = '4k3/8/8/3n4/3n4/8/8/4K3 w - - 0 1';
  const marks = (g: Game) => moves(g).filter(x => x.startsWith('!F:'));
  expect(marks(start(fen, 'Freeze'))).toEqual(['!F:d4', '!F:d5']);
  const home = parseRule('freezeHalf=home');
  expect(marks(start(fen, 'Freeze', home))).toEqual(['!F:d4']);
  expect(marks(start(fen, 'Freeze', parseRule('freezeHalf=away')))).toEqual(['!F:d5']);
  expect(marks(start(fen.replaceAll('n', 'N').replace(' w ', ' b '), 'Freeze', home, true))).toEqual(['!F:d5']);
  expect(marks(start(fen, 'Freeze', { ...home, kings: [null, null], hands: [['Freeze'], []] }))).toEqual(['!F:d4', '!F:d5']);
});

it('keeps a capture after a normal mark but removes it after a quiet Freeze', () => {
  for (const freezeQuiet of [true, false]) {
    const g = start('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'Freeze', { freezeQuiet });
    expect(g.playLan(['!F:d5'])).toBe(1);
    expect(moves(g).includes('Qd1xd5')).toBe(!freezeQuiet);
    expect(moves(g)).toContain('Qd1-d4');
    expect(g.pos.used).toEqual([1, 0]);
  }
});

it('restricts Sacrifice by pawn location or reserve type, with only one use', () => {
  const fen = '4k3/8/8/P7/P7/8/8/4K3 w - - 0 1 lNQ';
  const returns = (g: Game) => moves(g).filter(x => x.startsWith('!S:'));
  expect(returns(start(fen, 'Sacrifice'))).toEqual(['!S:a4=N', '!S:a4=Q', '!S:a5=N', '!S:a5=Q']);
  const home = parseRule('sacrificeHome');
  const g = start(fen, 'Sacrifice', home);
  expect(returns(g)).toEqual(['!S:a4=N', '!S:a4=Q']);
  expect(g.playLan(['!S:a4=N', 'Ke8-f8'])).toBe(2);
  expect(returns(g)).toEqual([]);
  const black = '4k3/8/8/p7/p7/8/8/4K3 b - - 0 1 lnq';
  expect(returns(start(black, 'Sacrifice', home, true))).toEqual(['!S:a5=N', '!S:a5=Q']);
  expect(returns(start(fen, 'Sacrifice', parseRule('sacrificeNoQueen')))).toEqual(['!S:a4=N', '!S:a5=N']);
  expect(returns(start(fen, 'Sacrifice', { sacrificeBehind: true }))).toEqual([]);
  expect(returns(start(fen, 'Sacrifice', { ...home, sacrificeNoQueen: true, kings: [null, null], hands: [['Sacrifice'], []] }))).toHaveLength(4);
});

it('lets March advance three clear squares with the original lineup choices', () => {
  const triple = parseRule('marchStep=three');
  const fen = '7k/8/8/P7/8/8/8/K7 w - - 0 1';
  const promo = (g: Game) => g.legal.filter(m => m.promo).map(m => LETTERS[m.promo!]).join('');
  expect(promo(start(fen, 'March'))).toBe('');
  expect(promo(start(fen, 'March', triple))).toBe('ALOGMSR');
  expect(promo(start('7k/8/8/8/p7/8/8/7K b - - 0 1', 'March', triple, true))).toBe('ALOGMSR');
  expect(promo(start('7k/n7/8/P7/8/8/8/K7 w - - 0 1', 'March', triple))).toBe('');
  expect(promo(start(fen, 'March', { ...triple, marchUses: 3 }))).toBe('');
});

it('separates a March jump from a diagonal step and never duplicates a move', () => {
  const fen = '7k/8/8/n7/P7/8/8/K7 w - - 0 1';
  const jump = parseRule('marchStep=jump');
  expect(moves(start(fen, 'March'))).not.toContain('a4-a6');
  expect(moves(start(fen, 'March', jump))).toContain('a4-a6');
  expect(moves(start('7k/8/n7/n7/P7/8/8/K7 w - - 0 1', 'March', jump))).not.toContain('a4-a6');
  const clear = moves(start('7k/8/8/8/P7/8/8/K7 w - - 0 1', 'March', jump));
  expect(clear.filter(x => x === 'a4-a6')).toHaveLength(1);
  const diagonal = moves(start(fen, 'March', parseRule('marchStep=diagonal')));
  expect(diagonal).toContain('a4-b5');
  expect(diagonal).not.toContain('a4-a6');
});

it('lets Mercy capture an adjacent knight and blocks pawn captures on four sides only', () => {
  const trial = { mercyCaptures: true, mercyAuraPawns: true, mercyAuraOrtho: true };
  const fen = '7k/8/8/8/3Kn3/8/8/8 w - - 0 1';
  expect(moves(start(fen, 'Mercy'))).not.toContain('Kd4xe4');
  expect(moves(start(fen, 'Mercy', trial))).toContain('Kd4xe4');
  const board = '7k/8/2pp4/3NN3/3K4/8/8/8 b - - 0 1';
  expect(moves(start(board, 'Mercy', trial))).not.toContain('c6xd5');
  expect(moves(start(board, 'Mercy', trial))).toContain('d6xe5');
  expect(moves(start(board, 'Mercy', { ...trial, mercyAuraOrtho: false }))).not.toContain('d6xe5');
  expect(moves(start(board, 'Mercy', { ...trial, mercyAura: false }))).toContain('c6xd5');
});

it('omits inactive trials from saves and rejects a bad choice', () => {
  const normal = start('4k3/8/8/3n4/8/8/8/4K3 w - - 0 1', 'Freeze');
  for (const key of ['freezeHalf', 'sacrificeHome', 'sacrificeNoQueen', 'marchStep']) {
    expect(JSON.parse(JSON.stringify(normal.rules))).not.toHaveProperty(key);
  }
  expect(() => parseRule('freezeHalf=middle')).toThrow();
  expect(() => parseRule('marchStep=four')).toThrow();
});
