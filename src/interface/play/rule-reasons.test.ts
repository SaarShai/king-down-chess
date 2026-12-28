import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { rulesOf } from './saved';
import { controlReason, enemyRule, mercyMate, mercyShield } from './rule-reasons';
import { DraftTurn } from './turn';

function position(fen: string, power: 'DeathTouch' | 'Darkness' = 'DeathTouch') {
  const game = new Game('RNBQKBNR', rulesOf('both', [
    { king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power },
  ], [['Control'], ['Control']]));
  game.load(game.context.fromFen(fen));
  return game;
}

it('explains check without giving away when to stop the Beast in Trap the King', () => {
  const game = new Game();
  game.load(game.context.fromFen('2s5/KPk5/1N6/2N5/1P6/8/8/8 b - - 0 1'));
  const turn = new DraftTurn(game), beast = parseSq('c8'), king = parseSq('a7');
  const rule = () => enemyRule(game.context, turn.position, king, 'Move one safe square.');
  expect(rule()).toBe('Move one safe square.');
  turn.bite(beast, parseSq('b7'));
  expect(turn.at(beast, king)).toHaveLength(0);
  expect(rule()).toBe('You never capture the King. Trap him.');
  expect(turn.targets(beast)).toContain(parseSq('b6'));
  turn.undo();
  expect(rule()).toBe('Move one safe square.');
});

it('says how many pieces an enemy Beast can capture in one turn, in place of its rule', () => {
  const rule = (fen: string) => { const game = new Game(); game.load(game.context.fromFen(fen + ' w - - 0 9')); return enemyRule(game.context, game.pos, parseSq('d3'), 'Its rule.'); };
  expect(rule('6k1/8/4P3/3B4/3N4/3s4/8/6K1')).toBe('Their Beast can capture 3 of your pieces in 1 turn.');
  expect(rule('6k1/8/8/8/3N4/3s4/8/6K1')).toBe('Its rule.');
});

it('explains Control with the friendly piece that matches the actual capture', () => {
  const game = position('1nrq3k/6pp/8/5Q2/8/7P/5PP1/6K1 b - - 0 9');
  const move = game.legal.find(m => m.power === 'control' && m.from === parseSq('c8') && m.to === parseSq('f5'))!;
  expect(controlReason(game.context, game.pos, move)).toBe('The Rook moved like the Queen on d8.');
  expect(controlReason(game.context, game.pos, game.legal.find(m => !m.power)!)).toBe('');
});

it('says which type Mimic copied, without a square: several pieces can fit', () => {
  const game = new Game('RNBQKBNR', rulesOf('both', [null, null], [['Mimic'], ['Mimic']]));
  game.load(game.context.fromFen('6k1/8/8/8/8/8/8/2N2B1K w - - 0 9'));
  const move = game.legal.find(m => m.power === 'mimic' && m.from === parseSq('c1') && m.to === parseSq('g5'))!;
  expect(move).toBeDefined();
  expect(controlReason(game.context, game.pos, move)).toBe('The Knight moved like a Bishop.');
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

it('never offers a king capture of a Guard that the enemy King shelters', () => {
  const line = 'Moves 1 square. Never captures. Only a King can capture it.';
  const rule = (power: 'Mercy' | 'HolyLight', fen: string, at: string) => {
    const game = new Game('RNBQKBNR', { ...rulesOf('both', [{ king: 'Shadow', power: 'DeathTouch' }, { king: 'Spirit', power }], [['Control'], ['Control']]), deathTouchReach: true });
    game.load(game.context.fromFen(fen));
    expect(game.legal.some(m => m.captures.includes(parseSq(at)))).toBe(at === 'h5');
    return enemyRule(game.context, game.pos, parseSq(at), line);
  };
  // In a match from before the first update Death Touch reaches a Guard two squares ahead, or next to it, but not while the enemy King stands beside that Guard.
  expect(rule('Mercy', '8/8/5k2/4g3/8/4K3/8/8 w - - 0 9', 'e5')).toBe('Mercy protects it from capture, even by a King. Move 1 square, never capture.');
  expect(rule('HolyLight', '8/8/4k3/4g3/8/4K3/8/8 w - - 0 9', 'e5')).toBe('Holy Light protects it from capture, even by a King. Move 1 square, never capture.');
  expect(rule('Mercy', '8/8/1k6/7g/8/7K/8/8 w - - 0 9', 'h5')).toBe(line);
});

it('keeps the pawn exception when Darkness changes the capture direction', () => {
  const game = position('6k1/8/8/8/8/3pp3/4N3/4K3 b - - 0 9', 'Darkness');
  const to = parseSq('e2');
  expect(game.legal.filter(m => m.captures.includes(to)).map(m => m.from)).toEqual([parseSq('e3')]);
  expect(mercyShield(game.context, game.pos, to)).toBe('Mercy lets only pawns capture it.');
});

it('says that Firewall protects a piece, and does not send a king to capture the Guard behind it', () => {
  const game = new Game('RNBQKBNR', rulesOf('both', [null, null], [['Control'], ['Firewall']]));
  game.load(game.context.fromFen('6k1/3p4/4g3/8/8/8/8/6K1 b - - 0 9'));
  game.play(game.legal.find(m => m.power === 'firewall')!);
  const rule = (at: string) => enemyRule(game.context, { ...game.pos, turn: 0 }, parseSq(at), 'Its rule.');
  expect(rule('d7')).toBe('Firewall protects it from capture. Its rule.');
  expect(rule('e6')).toBe('Firewall protects it from capture, even by a King. Move 1 square, never capture.');
  expect(rule('g8')).toBe('Its rule.');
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
