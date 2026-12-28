import { expect, it, vi } from 'vitest';
vi.mock('./motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { Game } from '../../game';
import { colorOf, parseSq, typeOf, type Color } from '../../rules/engine';
import { DEFAULT_RULES, POWERS_BALANCED, type Rules } from '../../rules/rules';
import { stopMove } from './match-replay';
import { resultReason } from './result-reason';

const PLAIN: Partial<Rules> = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };
function match(fen: string, lans: string, rules: Partial<Rules> = PLAIN) {
  const game = new Game('RNBQKBNR', rules);
  game.load(game.context.fromFen(fen));
  const list = lans.split(' ').filter(Boolean);
  for (const lan of list) if (!game.playLan([lan])) throw new Error(`${lan} is not legal; ${game.legal.map(m => game.context.toLan(game.pos, m)).join(' ')}`);
  return game;
}
const text = (game: Game, player: Color, ending = {}) => resultReason(game, player, ending)?.text ?? null;
const lost = { resigned: 0 as Color }, crown = { resigned: 1 as Color };

it('names a shot from both seats, with the move that Review game shows for the step', () => {
  const game = match('r5k1/5ppp/3a4/8/8/8/5PPP/R2Q2K1 w - - 0 1', 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 g3-g4 Kg8-g7');
  expect(resultReason(game, 0, lost)).toMatchObject({ text: 'The Archer shot your Queen on move 3.', move: 3, kind: 'shot' });
  expect(text(game, 1, lost)).toBe('Your Archer shot the Queen on move 3.');
  const { pos, move } = game.history[6 - 1];
  expect([typeOf(pos.board[move.from]), move.captures.map(square => colorOf(pos.board[square]))]).toEqual([7, [0]]);
  expect(stopMove(game, 6).short).toBe('Move 3 / 4');
});

it('starts "Play from here" at the player’s own turn, before the blow, and only where the match was level', () => {
  const moves = 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 g3-g4 Kg8-g7';
  const from = resultReason(match('r2q2k1/5ppp/3a4/8/8/8/5PPP/RA1Q2K1 w - - 0 1', moves), 0, lost)!.from!;
  expect(from).toBe(2);
  // Already a Queen behind: a restart there is no fair chance. A winner needs none.
  expect(resultReason(match('r2q1qk1/5ppp/3a4/8/8/8/5PPP/R2Q2K1 w - - 0 1', moves), 0, lost)!.from).toBeNull();
  expect(resultReason(match('r2q2k1/5ppp/3a4/8/8/8/5PPP/RA1Q2K1 w - - 0 1', moves), 1, lost)!.from).toBeNull();
});

it('does not name a trade, and does not name a piece that was won back two turns later', () => {
  const trade = match('3q2k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1', 'h2-h3 Qd8xd1 Re1xd1 h7-h6');
  expect(text(trade, 0, lost)).toBeNull();
  const back = 'r5k1/5ppp/8/8/3p4/4Q3/5PPP/3R2K1 b - - 0 1';
  expect(text(match(back, 'd4xe3'), 0, lost)).toBe('A pawn captured your Queen on move 1.');
  expect(text(match('3q2k1/5ppp/8/8/3p4/4Q3/5PPP/3R2K1 b - - 0 1', 'd4xe3 Rd1xd8'), 0, lost)).toBeNull();
  expect(text(match('3q2k1/5ppp/8/8/3p4/4Q3/6PP/3R2K1 b - - 0 1', 'd4xe3 g2-g3 h7-h6 Rd1xd8'), 0, lost)).toBeNull();
});

it('counts the pieces of one Beast turn and says whose they were', () => {
  const fen = '6k1/5ppp/8/2s5/3Q4/3R4/3N1PPP/6K1 b - - 0 1', game = match(fen, 'Sc5xd4xd3xd2');
  expect(resultReason(game, 0, lost)).toMatchObject({ text: 'The Beast captured your Queen and 2 more on move 1.', kind: 'chain' });
  expect(text(game, 1, lost)).toBe('Your Beast captured the Queen and 2 more on move 1.');
  expect(text(match(fen, 'Sc5xd4xd3'), 1, lost)).toBe('Your Beast captured the Queen and Rook on move 1.');
});

it('tells two alike pieces apart: "a Rook" of two, "the enemy Queen captured yours"', () => {
  expect(text(match('3r1rk1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', 'Qd1xd8'), 0, crown)).toBe('Your Queen captured a Rook on move 1.');
  const queens = match('3q2k1/5ppp/8/8/8/8/5PPP/3Q2K1 b - - 0 1', 'Qd8xd1');
  expect(text(queens, 1, lost)).toBe('Your Queen captured the enemy Queen on move 1.');
  expect(text(match('3q2k1/5ppp/8/8/3Q4/8/5PPP/5K2 b - - 0 1', 'Qd8xd4'), 0, lost)).toBe('The enemy Queen captured yours on move 1.');
});

it('names a King by the seat, and a promotion', () => {
  expect(text(match('8/8/8/8/3k4/3Q4/8/5K2 b - - 0 1', 'Kd4xd3'), 0, lost)).toBe('The Shadow King captured your Queen on move 1.');
  const game = match('6k1/3P1ppp/8/8/8/8/5PPP/6K1 w - - 0 1', 'h2-h3 h7-h6 d7-d8=Q');
  expect(text(game, 0, crown)).toBe('Your pawn became a Queen on move 2.');
  expect(text(game, 1, crown)).toBe('An enemy pawn became a Queen on move 2.');
});

const powers = (white: string, black: string, hands: Rules['hands'] = [[], []]): Partial<Rules> => ({ ...POWERS_BALANCED, hands,
  kings: [{ king: 'Spirit', power: white }, { king: 'Shadow', power: black }] as Rules['kings'] });
function act(game: Game, power: string, to: string) {
  const move = game.legal.find(m => m.power === power && m.to === parseSq(to));
  if (!move) throw new Error(`no ${power} on ${to}`);
  game.play(move);
}

it('names the king’s power that made the capture', () => {
  const touch = match('8/8/8/3k4/8/3Q4/8/5K2 b - - 0 1', 'Kd5*d3', { ...powers('Mercy', 'DeathTouch'), deathTouchReach: true }); // a match from before the first update
  expect(resultReason(touch, 0, lost)).toMatchObject({ text: 'Death Touch captured your Queen on move 1.', kind: 'power' });
  expect(text(touch, 1, lost)).toBe('Your Death Touch captured the Queen on move 1.');
  expect(text(match('8/8/8/3k4/3Q4/8/8/5K2 b - - 0 1', 'Kd5*d4', powers('Mercy', 'DeathTouch')), 1, lost)).toBe('Your Death Touch captured the Queen on move 1.');
});

it('credits Death Touch with a mate only when the King has that power', () => {
  // A king can step next to a Mercy King and give check without a power.
  const step = match('k7/2K5/8/8/8/8/7P/8 w - - 0 1', 'Kc7-b7', powers('Darkness', 'Mercy'));
  expect(step.status).toBe('checkmate');
  expect(text(step, 0)).toBe('Your King gave checkmate on move 1.');
  expect(text(step, 1)).toBe('The King gave checkmate on move 1.');
  const touch = match('3rkr2/8/8/4K3/8/8/8/8 w - - 0 1', 'Ke5-e6', { ...powers('DeathTouch', 'March'), deathTouchReach: true });
  expect(touch.status).toBe('checkmate');
  expect(text(touch, 1)).toBe('You were ahead when Death Touch gave checkmate.');
});

it('says that a piece was frozen only when this side’s Freeze held it the turn before', () => {
  const game = match('3r2k1/5ppp/8/8/8/8/3Q1PPP/6K1 b - - 0 1', '', powers('Mercy', 'Freeze'));
  act(game, 'freeze', 'd2');
  if (game.pos.turn === 1) game.playLan(['h7-h6']); // a free mark, then the move
  game.playLan(['h2-h3', 'Rd8xd2']);
  expect(text(game, 0, lost)).toBe('The Rook captured your frozen Queen on move 2.');
  expect(text(game, 1, lost)).toBe('Your Rook captured the frozen Queen on move 2.');
  expect(text(match('3r2k1/5ppp/8/8/8/8/3Q1PPP/6K1 b - - 0 1', 'Rd8xd2', powers('Mercy', 'Freeze')), 0, lost)).toBe('The Rook captured your Queen on move 1.');
});

it('names the card that made the capture', () => {
  const game = match('6k1/5ppp/1r6/8/3Q4/8/5PPP/6K1 b - - 0 1', '', powers('Mercy', 'DeathTouch', [[], ['Control', 'Burn']]));
  act(game, 'burn', 'd4');
  expect(resultReason(game, 0, lost)).toMatchObject({ text: 'The Rook captured your Queen with Burn on move 1.', kind: 'power' });
});

it('tells the checkmate when nothing bigger happened, and how close it was', () => {
  const mate = match('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'Ra1-a8');
  expect(resultReason(mate, 0)).toMatchObject({ text: 'Your Rook gave checkmate on move 1.', kind: 'mate', from: null });
  expect(text(mate, 1)).toBe('The Rook gave checkmate on move 1.');
  const behind = match('6k1/qq3ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'Rd1-d8');
  expect(text(behind, 1)).toBe('You were ahead when the Rook gave checkmate.');
  expect(text(behind, 0)).toBe('You were behind until your Rook gave checkmate.');
});

it('says what stopped the win in a draw only when that is certain', () => {
  const stale = match('7k/8/5K2/8/8/8/8/6Q1 w - - 0 1', 'Qg1-g6');
  expect(stale.status).toBe('stalemate');
  expect(resultReason(stale, 0)).toMatchObject({ text: 'The Shadow King had no move left after move 1.', kind: 'draw', from: 0 });
  expect(text(stale, 1)).toBe('You had no move left, and that saved you.');
  const pawn = match('8/8/8/8/8/2k5/3P4/7K b - - 0 1', 'Kc3xd2');
  expect(pawn.status).toBe('drawMaterial');
  expect(text(pawn, 0)).toBe('The Shadow King captured your last pawn on move 1.');
  expect(text(pawn, 1)).toBeNull();
  const circles = 'Kg1-h1 Kg8-h8 Kh1-g1 Kh8-g8 Kg1-h1 Kg8-h8 Kh1-g1 Kh8-g8';
  const again = match('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', circles);
  expect(again.status).toBe('drawRepetition');
  expect(text(again, 0)).toBe('You were ahead, but the same position came 3 times.');
  expect(text(again, 1)).toBeNull();
});

it('gives no line for the clock or for giving up without a clear reason, and one when the player was ahead on time', () => {
  const level = match('3q2k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', 'h2-h3 h7-h6');
  expect(resultReason(level, 0, lost)).toBeNull();
  expect(resultReason(level, 0, { resigned: 0, timedOut: true })).toBeNull();
  expect(resultReason(level, 0)).toBeNull();
  const ahead = match('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', 'h2-h3 h7-h6');
  expect(resultReason(ahead, 0, { resigned: 0, timedOut: true })).toMatchObject({ text: 'You were ahead when your time ran out.', kind: 'time', from: 2 });
  expect(resultReason(match('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', ''), 0, lost)).toBeNull();
});

it('reads a long match without changing it', () => {
  const lans = 'Kg1-h1 Kg8-h8 Kh1-g1 Kh8-g8'.split(' '), game = new Game('RNBQKBNR', { ...PLAIN, threefold: false, fiftyMove: false });
  game.load(game.context.fromFen('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1'));
  for (let i = 0; i < 300; i++) game.playLan([lans[i % 4]]);
  const before = JSON.stringify(game.history.map(h => h.lan)), pos = game.pos;
  expect(resultReason(game, 1, { resigned: 1 })).toBeNull();
  expect([JSON.stringify(game.history.map(h => h.lan)) === before, game.pos === pos, game.history.length]).toEqual([true, true, 300]);
});

it('names the Queen lost to Burn even after a recapture and a later Beast loss', () => {
  const game = match('6k1/5ppp/1r6/b7/1S1Q4/8/5PPP/R2R2K1 b - - 0 1', '', powers('Mercy', 'Darkness', [[], ['Burn']]));
  act(game, 'burn', 'd4');
  expect(game.playLan(['Rd1xd4', 'Ba5xb4'])).toBe(2);
  expect(text(game, 0, lost)).toBe('The Rook captured your Queen with Burn on move 1.');
});

it('keeps the Queen capture as the reason after checkmate', () => {
  const game = match('6k1/5ppp/1r6/8/3Q4/8/P4PPP/6K1 b - - 0 1', '', { ...PLAIN, hands: [[], ['Burn']] });
  act(game, 'burn', 'd4');
  expect(game.playLan(['a2-a3', 'Rd4-d1'])).toBe(2);
  expect(game.status).toBe('checkmate');
  expect(text(game, 0)).toBe('Checkmate. The Rook captured your Queen with Burn on move 1.');
});

it.each([
  ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w', 'c2-c4 d7-d5 a2-a3 d5xc4 f2-f3 e7-e5 g2-g4 Qd8-h4', 'The Queen gave checkmate on move 4.'],
  ['3qr1k1/5ppp/8/8/3R4/8/5PPP/3R2K1 b', 'Qd8xd4 Rd1xd4 h7-h6 Rd4-a4 Re8-e1', 'The Rook gave checkmate on move 3.'],
])('keeps checkmate after a pawn loss or a favourable trade (%s)', (fen, moves, line) => {
  const game = match(fen + ' - - 0 1', moves);
  expect(game.status).toBe('checkmate');
  expect(text(game, 0)).toBe(line);
});

it('keeps a promotion after a pawn loss', () => {
  const game = match('6k1/5ppp/8/3p4/4P3/8/p4PPP/6K1 b - - 0 1', 'd5xe4 h2-h3 a2-a1=Q');
  expect(text(game, 0, lost)).toBe('An enemy pawn became a Queen on move 2.');
});

it.each([
  ['6k1/5ppp/8/2b5/3N4/8/5PPP/3R2K1 b', 'Bc5xd4 Rd1xd4'],
  ['3r2k1/3r1ppp/8/8/3Q4/8/5PPP/3R2K1 b', 'Rd7xd4 Rd1xd4 h7-h6 Rd4xd8'],
  ['8/7p/8/8/3k4/3G4/8/5K2 b', 'Kd4xd3'],
])('skips minor exchanges, combined replies and Guards (%s)', (fen, moves) => {
  expect(text(match(fen + ' - - 0 1', moves), 0, lost)).toBeNull();
});

it('offers a turn before the named card loss even after a smaller loss', () => {
  const game = match('6k1/5ppp/1r6/b7/1S1Q4/8/5PPP/R2R2K1 w - - 0 1', 'h2-h3 h7-h6 g2-g3', powers('Mercy', 'Darkness', [[], ['Burn']]));
  act(game, 'burn', 'd4');
  expect(game.playLan(['Rd1xd4', 'Ba5xb4'])).toBe(2);
  expect(resultReason(game, 0, lost)).toMatchObject({ text: 'The Rook captured your Queen with Burn on move 2.', from: 0 });
});

it('leaves out a Queen that the player won back long after the exchange', () => {
  const start = '3r2k1/5ppp/8/8/3Q4/8/q4PPP/R5K1 b - - 0 1', lost7 = 'Rd8xd4 h2-h3 h7-h6 g2-g3 g7-g6 h3-h4 h6-h5';
  expect(text(match(start, lost7), 0, lost)).toBe('The Rook captured your Queen on move 1.');
  expect(text(match(start, lost7 + ' Ra1xa2'), 0, lost)).toBeNull();
});

it('cancels the piece that a reply captured back before it pairs by value', () => {
  // The Knight captures the Bishop and a Pawn and is captured back: a trade. The Knight on c3 stays lost.
  const game = match('6k1/5ppp/8/b7/1n3P2/2NB2P1/7P/6K1 b - - 0 1', 'Nb4xd3 h2-h3 Nd3xf4 g3xf4 Ba5xc3 h3-h4');
  expect(text(game, 0, lost)).toBe('The Bishop captured your Knight on move 3.');
});

it('does not name a Queen on time when the player won it back before the end', () => {
  // The Rook captures the Queen; five turns later the player captures the enemy Queen, then loses both Rooks.
  const game = match('3r3k/p4ppp/1q6/8/R2Q4/8/6PP/4R2K b - - 0 1', 'Rd8xd4 h2-h3 h7-h6 g2-g3 Qb6-e6 Re1xe6 f7xe6 Kh1-g1 Rd4xa4');
  expect(text(game, 0, { resigned: 0, timedOut: true })).toBeNull();
});
