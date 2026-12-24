import { expect, it, vi } from 'vitest';
vi.mock('./motion', () => ({ calm: () => true, ms: () => 0, token: () => '' }));
import { Game } from '../../game';
import { CLASSIC_CHESS } from '../../rules/setup';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { captionOf, pictureOf } from '../crown/share';
import { recordedMate } from '../crown/replay';
import { historyGroups } from './history';
import { stopMove } from './match-replay';
import { savedPreview } from './mini-board';
import { moveNow, moveOf, movesPlayed } from './move-count';
import { resultReason } from './result-reason';
import { resultLine, summaryOfGame } from './result-share';
import { gameFacts, snapshot } from './saved';
import { DraftTurn } from './turn';
import { sentence } from './texts';

const PLAIN = { ...POWERS_BALANCED, kings: [null, null], hands: [[], []] } satisfies Partial<Rules>;
function match(fen: string | null, lans: string, rules: object = PLAIN) {
  const game = new Game(CLASSIC_CHESS, rules);
  if (fen) game.load(game.context.fromFen(fen));
  for (const lan of lans.split(' ')) if (!game.playLan([lan])) throw new Error(`${lan} is not legal`);
  return game;
}
const titles = (game: Game) => historyGroups(game.history, [], sentence, move => String(move), '').map(group => group.title).reverse();
/** Every place that shows the number, for the winner. */
const shown = (game: Game) => {
  const summary = summaryOfGame(game, 0)!;
  return { reason: resultReason(game, 0)?.text, line: resultLine(summary), picture: captionOf(pictureOf(summary, 0, [null, null])),
    review: stopMove(game, game.history.length).short, film: recordedMate(game, true)?.turns, log: titles(game).at(-1) };
};

it('White mates with his fourth own move: every place says move 4', () => {
  const game = match(null, 'e2-e4 e7-e5 Qd1-h5 Nb8-c6 Bf1-c4 Ng8-f6 Qh5xf7');
  expect(game.status).toBe('checkmate');
  expect(shown(game)).toEqual({ reason: 'Your Queen gave checkmate on move 4.', line: 'I won by checkmate in 4 moves.',
    picture: 'I brought down the Shadow King in 4 moves. Can you end him in one? Chess with monsters.', review: 'Move 4 / 4', film: 4, log: '4' });
});

it('both actions of Haste, and Black’s answer, stay inside one move', () => {
  const game = new Game(CLASSIC_CHESS, { ...PLAIN, kings: [{ king: 'Flame', power: 'Haste' }, null] });
  const first = game.legal.find(move => move.power === 'haste')!;
  game.play(first);
  expect(game.pos.turn).toBe(0);
  game.play(game.legal.find(move => !move.pass)!);
  game.play(game.legal[0]);
  expect(game.history.map((_, step) => moveOf(game.history, step))).toEqual([1, 1, 1]);
  expect([0, 1, 2, 3].map(step => stopMove(game, step).short)).toEqual(['Start', 'Move 1 / 1', 'Move 1 / 1', 'Move 1 / 1']);
  expect(titles(game)).toEqual(['1', '1']);
  expect([movesPlayed(game.history), moveNow(game)]).toEqual([1, 2]);
});

it('a match from a position counts from its start, whatever number the position has', () => {
  const game = match('7k/1R6/8/8/7p/6p1/1P4PP/R5K1 w - - 0 20', 'Ra1-a8');
  expect(shown(game)).toMatchObject({ reason: 'Your Rook gave checkmate on move 1.', line: 'I won by checkmate in 1 move.', review: 'Move 1 / 1', film: 1, log: '1' });
});

it('when Black starts, his turn alone is move 1, in the log as in the result', () => {
  const game = match('r5k1/5p1p/6p1/7N/8/8/5PPP/6K1 b - - 0 1', 'g6-g5 Nh5-f4 h7-h6');
  expect(titles(game)).toEqual(['1', '2', '2']);
  expect(summaryOfGame(game, 0, { resigned: 0 })).toMatchObject({ turns: 2 });
  expect(savedPreview(new DraftTurn(game), 0).move).toBe(3);
});

it('Home names the move to play, and the stored summary keeps its old form', () => {
  const game = match(null, 'e2-e4 e7-e5 Qd1-h5');
  expect(savedPreview(new DraftTurn(game), 1).move).toBe(2);
  expect(snapshot(new DraftTurn(game), null, 1, 1000).summary).toEqual({ moves: 3, captures: 0, playedMs: 1000 });
  expect(gameFacts(game, 1000).moves).toBe(3);
});

it('the result card counts only the player’s own captures', () => {
  // White captures once (e4xd5); Black captures twice (Qd8xd5, Qd5xa2).
  const game = match(null, 'e2-e4 d7-d5 e4xd5 Qd8xd5 Nb1-c3 Qd5xa2');
  expect(gameFacts(game, 1000, 0).captures).toBe(1);
  expect(gameFacts(game, 1000, 1).captures).toBe(2);
});
