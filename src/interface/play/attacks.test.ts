import { expect, it } from 'vitest';
import { GameRules } from '../../game-rules';
import { parseSq, sqName } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { Game } from '../../game';
import { type Position } from '../../rules/engine';
import { attackSquares, captureReach, emptyShots, reachLine, reachMarks } from './attacks';
import { rulesOf } from './saved';
import { DraftTurn } from './turn';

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

it('shows the empty Archer shots without marking pieces or legal steps as shots', () => {
  const rules = new GameRules();
  const pos = rules.fromFen('3MO3/k7/1g6/8/A7/8/8/1K6 w - - 0 1');
  expect(emptyShots(rules, pos, parseSq('a4')).map(sqName)).toEqual(['a2', 'c4', 'a6', 'c6']);
  expect(emptyShots(rules, pos, parseSq('e8'))).toEqual([]);
  pos.board[parseSq('a6')] = pos.board[parseSq('b6')];
  expect(emptyShots(rules, pos, parseSq('a4')).map(sqName)).not.toContain('a6');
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

it('marks the squares beside a Mercy or Holy Light King that he may not enter', () => {
  const king = (power: 'Mercy' | 'HolyLight') => new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Spirit', power }, null] });
  for (const rules of [new GameRules(), king('Mercy'), king('HolyLight')]) {
    const queen = attacks('4k3/8/8/8/3q4/8/8/5K2', 'd4', rules);
    expect(queen).toEqual(expect.arrayContaining(['f2', 'g1']));
    expect(queen).not.toContain('e2');
    // A Bishop on e2 that the Rook protects: the King may not capture it.
    expect(attacks('4r1k1/8/8/8/8/8/4b3/5K2', 'e8', rules)).toContain('e2');
  }
  // A Paladin never checks, so the King may step there and the square has no mark.
  expect(attacks('4k3/8/8/8/3l4/8/8/5K2', 'd4', king('Mercy'))).not.toContain('f2');
});

const at = (fen: string, rules = new GameRules()) => rules.fromFen(fen + ' w - - 0 9');
/** The pieces with the danger mark, and the most captures of one turn. */
function reach(pos: Position, from: string, rules = new GameRules()) {
  const before = structuredClone(pos), { victims, most } = captureReach(rules, pos, parseSq(from));
  expect(pos).toEqual(before);
  return [[...victims].map(sqName).sort().join(' '), most];
}
/** Beast on d3. It captures the Knight on d4, then the Bishop on d5 behind it, then the Pawn on e6. */
const CHAIN = '6k1/8/4P3/3B4/3N4/3s4/8/6K1';

it('marks the Bishop behind a piece that the enemy Beast can capture first', () => {
  const rules = new GameRules(), pos = at(CHAIN), marks = reachMarks(rules, pos, parseSq('d3'));
  const kind = (cue: string) => [...marks].filter(([, value]) => value === cue).map(([sq]) => sqName(sq)).sort();
  expect(kind('capture')).toEqual(['d4', 'd5', 'e6']);
  expect(kind('attack')).toEqual(['c2', 'c3', 'c4', 'd2', 'e2', 'e3', 'e4']);
  expect(reachLine(rules, pos, parseSq('d3'))).toBe('Their Beast can capture 3 of your pieces in 1 turn.');
});

it('counts the longest chain, not the marked pieces', () => {
  const rules = new GameRules(), line = (fen: string) => reachLine(rules, at(fen), parseSq('d3'));
  // Two neighbours that do not touch: one capture, so no count.
  expect(reach(at('6k1/8/8/8/2N5/3s4/4P3/6K1'), 'd3')).toEqual(['c4 e2', 1]);
  expect(line('6k1/8/8/8/2N5/3s4/4P3/6K1')).toBe('');
  // Two of three marked pieces.
  expect(reach(at('6k1/8/8/1P6/2N5/3s4/4P3/6K1'), 'd3')).toEqual(['b5 c4 e2', 2]);
  expect(line('6k1/8/8/1P6/2N5/3s4/4P3/6K1')).toBe('Their Beast can capture up to 2 of your pieces in 1 turn.');
  // Four marked pieces and the limit of three.
  expect(reach(at('6k1/8/4P3/3B4/2RN4/3s4/8/6K1'), 'd3')).toEqual(['c4 d4 d5 e6', 3]);
  expect(line('6k1/8/4P3/3B4/2RN4/3s4/8/6K1')).toBe('Their Beast can capture up to 3 of your pieces in 1 turn.');
  // The fourth piece in one line stays out of reach.
  expect(reach(at('6k1/5R2/4P3/3B4/3N4/3s4/8/6K1'), 'd3')).toEqual(['d4 d5 e6', 3]);
  const one = new GameRules({ beastChains: false });
  expect(reach(at(CHAIN, one), 'd3', one)).toEqual(['d4', 1]);
});

it('respects a pin, a Guard, Holy Light, Mercy, Freeze and Ice Wall', () => {
  // The Rook on d1 pins the Beast to its King on d8: it may capture along the file only.
  expect(reach(at('3k4/8/8/8/2N1N3/3s4/8/3R2K1'), 'd3')).toEqual(['', 0]);
  expect(reach(at('6k1/8/3B4/3G4/3N4/3s4/8/6K1'), 'd3')).toEqual(['d4', 1]);
  const light = new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'HolyLight' }, null] });
  expect(reach(at('6k1/8/8/4K3/2NN4/3s4/8/8', light), 'd3', light)).toEqual(['c4 d4', 2]);
  expect(reach(at('6k1/8/8/3K4/2NN4/3s4/8/8', light), 'd3', light)).toEqual(['c4', 1]);
  const mercy = new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Spirit', power: 'Mercy' }, null] });
  expect(reach(at('6k1/8/8/3K4/2NN4/3s4/8/8', mercy), 'd3', mercy)).toEqual(['', 0]);
  const cold = new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] }), pos = at(CHAIN, cold);
  expect(reach({ ...pos, marks: [{ sq: parseSq('d3') }, undefined] }, 'd3', cold)).toEqual(['', 0]);
  const wall = new GameRules({ ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'IceWall' }, null] });
  expect(reach({ ...at(CHAIN, wall), marks: [{ sq: parseSq('d5') }, undefined] }, 'd3', wall)).toEqual(['d4', 1]);
});

it('never counts a King, also when the player stands in check', () => {
  const rules = new GameRules(), pos = at('6k1/8/8/4B3/2KN4/3s4/8/8');
  expect(rules.inCheck(pos)).toBe(true);
  expect(reach(pos, 'd3')).toEqual(['d4 e5', 2]);
  expect(reachMarks(rules, pos, parseSq('c4')).size).toBeGreaterThan(0);
  expect(reachMarks(rules, pos, parseSq('d3')).get(parseSq('c4'))).toBe('attack');
});

it('shows the shots, pushes and steps of the other pieces as the rules give them', () => {
  const rules = new GameRules(), of = (type: string) => {
    const pos = at(`6k1/8/8/1N1P4/2PP4/3${type}4/8/6K1`);
    return [...reach(pos, 'd3'), reachLine(rules, pos, parseSq('d3'))];
  };
  expect(of('a')).toEqual(['d5', 1, '']);
  expect(reach(at('6k1/8/3a4/8/1P1P1N2/8/8/6K1'), 'd6')).toEqual(['b4 d4 f4', 1]);
  for (const type of ['m', 'o']) expect(of(type)).toEqual(['c4 d4', 1, '']);
  expect(of('q')).toEqual(['c4 d4', 1, '']);
  expect(of('g')).toEqual(['', 0, '']);
  // A safe piece has no mark at all: the Guard beside the Beast.
  expect(reachMarks(rules, at('6k1/8/8/8/3G4/3s4/8/6K1'), parseSq('d3')).has(parseSq('d4'))).toBe(false);
});

it('answers for the board after the staged steps and leaves the draft alone', () => {
  const game = new Game('RNBQKBNR', rulesOf('powers', [{ king: 'Flame', power: 'Haste' }, { king: 'Shadow', power: 'Darkness' }], [[], []]));
  game.load(game.context.fromFen('6k1/8/4P3/3B4/3N4/3s4/8/R5K1 w - - 0 9'));
  const turn = new DraftTurn(game), all = ['d4 d5 e6', 3];
  expect(reach(turn.position, 'd3', game.context)).toEqual(all);
  const quiet = turn.legal.find(m => !m.power && m.from === parseSq('a1') && m.to === parseSq('a2'))!;
  turn.stage(quiet);
  expect(turn.position.turn).toBe(1);
  expect(reach(turn.position, 'd3', game.context)).toEqual(all);
  turn.undo();
  const knight = turn.legal.find(m => !m.power && m.from === parseSq('d4') && m.to === parseSq('f5'))!;
  turn.stage(knight);
  expect(reach(turn.position, 'd3', game.context)).toEqual(['', 0]);
  turn.undo();
  // The middle of a turn: the Haste step, and a Beast count of the player's own, do not bind the enemy.
  expect(reach({ ...game.pos, haste: parseSq('a1'), beastRun: { sq: parseSq('d3'), count: 2 } }, 'd3', game.context)).toEqual(all);
  expect(reach({ ...game.pos, free: true }, 'd3', game.context)).toEqual(all);
  expect([game.history.length, turn.length]).toEqual([0, 0]);
});

it('leaves out a card or a counted power', () => {
  const rules = rulesOf('both', [null, null], [[], ['Control']]), context = new GameRules(rules);
  // With Control the Rook on d2 can copy the Beast. That is a card: the Rook alone reaches nothing here.
  const pos = at('6k1/8/8/8/4P3/3sN3/3r4/6K1', context);
  expect(context.legalMoves({ ...pos, turn: 1 }).some(m => m.from === parseSq('d2') && m.power === 'control' && m.captures.length)).toBe(true);
  expect(reach(pos, 'd2', context)).toEqual(['', 0]);
});

it('answers one tap in under 10 ms', () => {
  const rules = new GameRules(rulesOf('both', [{ king: 'Spirit', power: 'Mercy' }, { king: 'Shadow', power: 'Darkness' }], [['Control', 'Mirror'], ['Control', 'Mirror', 'Burn', 'Strike']]));
  const fen = 'r1bqk2r/ppp2ppp/2o2n2/3pa3/2NPP1M1/2PsBN2/PP3PPP/R2QK2R', times: number[] = [];
  for (let i = 0; i < 40; i++) {
    const pos = at(fen, rules), start = performance.now();
    reachMarks(rules, pos, parseSq('d3')); times.push(performance.now() - start);
  }
  expect(times.sort((a, b) => a - b)[20], times.map(t => t.toFixed(1)).join(' ')).toBeLessThan(10);
});
