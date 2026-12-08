import { afterEach, expect, it } from 'vitest';
import { Game } from '../game';
import { BLACK, WHITE, legalMoves, makeMove } from '../rules/engine';
import { positionKey } from '../rules/position-key';
import { boardWords, repetitionIdentity } from '../rules/repetition';
import { setRules, type Rules } from '../rules/rules';
import { fromFen, toFen, toLan } from '../rules/setup';
import { replayRecord } from '../sim/replay';
import { edgeCertificate } from './repetition-cache';
import { resetSearchState, search } from './search';

const BACK_RANK = 'RNBQKBNR';
const FREEZE_FEN = '4k1n1/8/8/8/8/8/8/4K1N1 w - - 0 1';
const KNIGHT_LOOP = ['Ng1-f3', 'Ng8-f6', 'Nf3-g1', 'Nf6-g8'];

function loadGame(fen: string, rules: Partial<Rules> = {}): Game {
  const game = new Game(BACK_RANK, rules);
  game.load(game.context.fromFen(fen));
  return game;
}

afterEach(() => {
  setRules();
  resetSearchState();
});

it('restores the action count and held knight after saving Haste', () => {
  const game = loadGame('4k3/7p/8/8/8/8/8/N3K3 w - - 0 1', { hands: [['Haste'], []] });
  expect(game.playLan(['Na1-b3!H'])).toBe(1);
  expect(game.pos.ply).toBe(1);
  expect(game.pos.turn).toBe(WHITE);
  expect(game.context.fromFen(toFen(game.pos))).toEqual(game.pos);
});

it('replays a plain Templar move from recorded LAN', () => {
  setRules({});
  const { end, plies } = replayRecord({
    gameId: 0,
    startFen: '4k3/8/8/8/8/1T6/8/4K3 w - - 0 1',
    moves: [{ lan: 'Tb3-c3' }],
  });
  expect(plies).toBe(1);
  expect(toFen(end)).toBe('4k3/8/8/8/8/2T5/8/4K3 b - - 1 1');
});

it('forbids an Ogre from pushing a Guard onto a restricted capital', () => {
  const fen = '4k3/8/8/8/8/3G4/3O4/4K3 w - - 0 1';
  const shove = ['Od2>d3-d4'];
  expect(loadGame(fen, { guardNoCapital: true }).playLan(shove)).toBe(0);
  expect(loadGame(fen, { guardNoCapital: false }).playLan(shove)).toBe(1);
});

it('gives Black the double opening turn after White plays free Freeze and passes', () => {
  const game = loadGame('4k3/7p/8/8/8/8/8/4K3 w - - 0 1', {
    hands: [['Freeze'], []], markFree: true, secondPlayerDoubleFirstTurn: true,
  });
  expect(game.playLan(['!F:h7'])).toBe(1);
  expect(game.pos.free).toBe(true);
  expect(game.playLan(['--'])).toBe(1);
  expect(game.pos.turn).toBe(BLACK);
  expect(game.playLan(['Ke8-d8'])).toBe(1);
  expect(game.pos.turn).toBe(BLACK);
  expect(game.context.fromFen(toFen(game.pos))).toEqual(game.pos);
  expect(game.playLan(['Kd8-e8'])).toBe(1);
  expect(game.pos.turn).toBe(WHITE);
});

it('keeps the third board visit live when Freeze first unlocks', () => {
  const game = loadGame(FREEZE_FEN, { hands: [['Freeze'], []], fromMove: { Freeze: 5 } });
  const initialBoard = game.pos.board;
  const canFreeze = () => game.legal.some(move => move.power === 'freeze');
  expect(canFreeze()).toBe(false);
  expect(game.playLan(KNIGHT_LOOP)).toBe(4);
  expect(game.pos.board).toEqual(initialBoard);
  expect(canFreeze()).toBe(false);
  expect(game.playLan(KNIGHT_LOOP)).toBe(4);
  expect(game.pos.board).toEqual(initialBoard);
  expect(game.pos.move).toBe(5);
  expect(canFreeze()).toBe(true);
  expect(game.status).toBe('playing');
  expect(game.playLan([...KNIGHT_LOOP, ...KNIGHT_LOOP])).toBe(8);
  expect(game.status).toBe('drawRepetition');
});

it('separates the 70-move and 55-move boards that share a legacy key', () => {
  setRules({});
  const first = fromFen('7k/1g6/1m3p2/2A2g2/1g2A3/A3L3/3m2L1/K1L3N1 w - - 0 1');
  const second = fromFen('7k/N3A3/A2g4/L3N3/3p4/3g2A1/4N2p/K3A2g w - - 0 1');
  expect([legalMoves(first).length, legalMoves(second).length]).toEqual([70, 55]);
  expect(positionKey(first)).toBe(2125093695538979);
  expect(positionKey(second)).toBe(positionKey(first));
  const firstId = repetitionIdentity(first);
  const secondId = repetitionIdentity(second);
  expect(firstId).not.toBe(secondId);
  expect(firstId.split('/')[1].split(',').slice(0, 4)).not.toEqual(secondId.split('/')[1].split(',').slice(0, 4));
});

it('distinguishes three and four returnable knights with four Salvation cards', () => {
  const rules = setRules({ hands: [['Salvation', 'Salvation', 'Salvation', 'Salvation'], []] });
  const fen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1 l';
  const three = loadGame(fen + 'NNN', rules);
  const four = loadGame(fen + 'NNNN', rules);
  expect(repetitionIdentity(three.pos)).not.toBe(repetitionIdentity(four.pos));
  expect(repetitionIdentity(fromFen(fen + 'NNNP'))).toBe(repetitionIdentity(three.pos));
  const moves = ['N@a1!R', 'Ke8-d8', 'N@b1!R', 'Kd8-e8', 'N@c1!R', 'Ke8-d8', 'N@d1!R'];
  expect(three.playLan(moves)).toBe(6);
  expect(four.playLan(moves)).toBe(7);
});

it('searches past an earlier board visit when Freeze access differs', () => {
  const rules = setRules({ hands: [['Freeze'], []], fromMove: { Freeze: 3 } });
  const game = loadGame(FREEZE_FEN, rules);
  const earlier = game.pos;
  expect(game.legal.some(move => move.power === 'freeze')).toBe(false);
  expect(game.playLan(KNIGHT_LOOP.slice(0, -1))).toBe(3);
  const parent = game.pos;
  const forced = game.legal.find(move => toLan(parent, move) === KNIGHT_LOOP[3])!;
  expect(game.playLan(KNIGHT_LOOP.slice(-1))).toBe(1);
  const child = game.pos;
  expect(child.board).toEqual(earlier.board);
  expect(child.turn).toBe(earlier.turn);
  expect(child.move).toBe(3);
  expect(game.legal.some(move => move.power === 'freeze')).toBe(true);
  const opts = { maxDepth: 1, rootMoves: [forced] };
  expect(search(parent, opts).score).toBe(-40);
  expect(search(parent, { ...opts, history: [positionKey(earlier)], historyIds: [repetitionIdentity(earlier)] }).score).toBe(-40);
  expect(search(parent, { ...opts, history: [positionKey(child)], historyIds: [repetitionIdentity(child)] }).score === 0).toBe(true);
});

it('checks a matching fingerprint against the actual board delta and side', () => {
  setRules({});
  const salts = boardWords.slice();
  try {
    boardWords.fill(0);
    const parent = fromFen('4k3/8/8/8/8/8/1R6/4K3 w - - 0 5');
    const move = legalMoves(parent).find(m => toLan(parent, m) === 'Rb2-b3')!;
    const child = makeMove(parent, move);
    const other = fromFen('4k3/8/8/8/8/2R5/8/4K3 b - - 0 5');
    expect(repetitionIdentity(other)).not.toBe(repetitionIdentity(child));
    expect(repetitionIdentity(child)).not.toBe(repetitionIdentity({ ...child, turn: parent.turn }));
    const opts = { maxDepth: 1, rootMoves: [move] };
    const value = search(parent, opts).score;
    expect(value).not.toBe(0);
    const history = [positionKey(child)];
    expect(search(parent, { ...opts, history, historyIds: [repetitionIdentity(other)] }).score).toBe(value);
    expect(search(parent, { ...opts, history, historyIds: [repetitionIdentity(child)] }).score === 0).toBe(true);
  } finally {
    boardWords.set(salts);
  }
});

it('keeps the same decision when all transposition slots collide', () => {
  setRules({ classicChess: true });
  const pos = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const opts = { maxDepth: 4 };
  const expected = search(pos, opts);
  const salts = boardWords.slice();
  try {
    boardWords.fill(0);
    resetSearchState();
    const collided = search(pos, opts);
    expect(collided).toMatchObject({ move: expected.move, score: expected.score, depth: 4, incomplete: false });
  } finally {
    boardWords.set(salts);
  }
});

it('verifies the same long board delta through different write orders', () => {
  const board = new Uint8Array(64);
  board[3] = 8;
  board[61] = 6;
  const first = Int32Array.of(3, 32, 15, 61, 32, 9);
  const second = Int32Array.of(32, 61, 3, 9, 15);
  const beforeFirst = Uint8Array.of(0, 1, 0, 0, 0, 0);
  const beforeSecond = Uint8Array.of(1, 0, 0, 0, 0);
  const certificate = edgeCertificate(board, first, beforeFirst, 0, first.length);
  expect(certificate).toBeLessThan(0);
  expect(edgeCertificate(board, second, beforeSecond, 0, second.length, certificate)).toBe(certificate);
  board[61] = 5;
  expect(edgeCertificate(board, second, beforeSecond, 0, second.length, certificate)).toBe(0);
});

it('separates the three opening states of Black’s double first turn', () => {
  setRules({ secondPlayerDoubleFirstTurn: true, hands: [[], ['Haste']] });
  const start = fromFen('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b - - 1 1');
  const lan = (pos: typeof start, text: string) => legalMoves(pos).find(m => toLan(pos, m) === text)!;
  const held = makeMove(start, lan(start, 'Ng8-f6!H'));
  const spent = makeMove(start, lan(start, 'Ng8-f6'));
  expect([held.turn, spent.turn]).toEqual([BLACK, BLACK]);
  expect([start.doubled, held.doubled, spent.doubled]).toEqual([undefined, true, true]);
  const ids = [start, held, spent].map(pos => repetitionIdentity(pos));
  expect(new Set(ids).size).toBe(3);
  // The phase field: 1 before Black's first move, 2 once Black has begun its two opening moves.
  const phase = (id: string) => (Number(id.split('/')[1].split(',')[4]) >> 21) & 3;
  expect(ids.map(phase)).toEqual([1, 2, 2]);
  for (const pos of [start, held, spent]) expect(repetitionIdentity(fromFen(toFen(pos)))).toBe(repetitionIdentity(pos));
  expect(toFen(spent)).toMatch(/ b - - 2 1 p2\/s$/);
  setRules({ secondPlayerDoubleFirstTurn: false, hands: [[], ['Haste']] });
  expect(phase(repetitionIdentity(start))).toBe(0);
});
