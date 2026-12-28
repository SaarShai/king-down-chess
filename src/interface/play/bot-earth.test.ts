import { expect, it } from 'vitest';
import { gameBotOptions as levelOptions, legalBotMove } from '../../ai/bot-policy';
import { useBrowserNet } from '../../ai/browser-net';
import { captureEvalState, setEvalParams } from '../../ai/eval';
import { searchOwned } from '../../ai/search';
import { Game } from '../../game';
import { colorOf, P, Q, typeOf } from '../../rules/engine';
import { POWERS_BALANCED, type Rules } from '../../rules/rules';
import { gameBotOptions } from './bot-match';
import { beginBot, botOf, keepBot } from './bot-switch';
import { gameBotOptions as pageOptions } from './tempers-on';

const LEAP: Rules['kings'] = [{ king: 'Mud', power: 'Leap' }, { king: 'Frost', power: 'IceWall' }];
const start = (kings: Rules['kings'] = LEAP, back = 'QRNAKBBS') => {
  const game = new Game(back, { ...POWERS_BALANCED, kings });
  beginBot(game, false);
  return game;
};
const calm = (game: Game, skill: 'beginner' | 'casual' | 'club' = 'casual') => gameBotOptions(game, skill).candidates?.calm;
const before = ['easy', 'lineup', 'finish', 'thaw', 'spirit', 'styles', 'lastking'];

it('Focused plays Leap without the taste for pawn steps, on both seats, until turn 20', () => {
  expect(botOf(start())).toContain('earth');
  expect(calm(start())).toBe(true);
  const black = start([LEAP[1], LEAP[0]]);
  expect(calm(black)).toBeUndefined(); // White has another king
  black.play(black.legal[0]);
  expect(calm(black)).toBe(true);
  const at = (turn: number) => { const game = start(); game.load({ ...game.pos, move: turn, ply: 2 * (turn - 1) }); beginBot(game, false); return calm(game); };
  expect([1, 20, 21].map(at)).toEqual([true, true, undefined]);
  // The lineup decides, not the board: he keeps this after he loses his Queen.
  const lost = start(), queen = lost.pos.board.findIndex(code => !!code && typeOf(code) === Q && !colorOf(code)), board = lost.pos.board.slice();
  lost.play(lost.legal[0]); lost.play(lost.legal[0]);
  board[queen] = 0; lost.pos = { ...lost.pos, board };
  expect(calm(lost)).toBe(true);
});

it('changes nothing for March, a lineup without a Queen, the other levels, the bosses and earlier saves', () => {
  expect(calm(start([{ king: 'Mud', power: 'March' }, LEAP[1]]))).toBeUndefined();
  expect(calm(start(LEAP, 'NBAAKMRB'))).toBeUndefined();
  const game = start(), boss = { archetype: 'border-patrol', salt: 'test' } as const;
  for (const skill of ['beginner', 'club'] as const) expect(calm(game, skill)).toBeUndefined();
  expect(gameBotOptions(game, 'casual', undefined, boss)).toEqual(levelOptions(game, 'casual', undefined, boss));
  const now = gameBotOptions(game, 'casual'), { calm: _calm, ...candidates } = now.candidates!;
  keepBot(game, before);
  expect(gameBotOptions(game, 'casual')).toEqual({ ...now, candidates });
});

it('makes fewer quiet pawn steps in the opening', () => {
  const kept = captureEvalState();
  useBrowserNet();
  /** The Earth King's pawn steps among his moves in five openings of eight turns, both sides Focused at their fixed depth. */
  const steps = (on?: string[]) => {
    let pawns = 0;
    for (const back of ['QRNAKBBS', 'RNBQKBNR', 'RQBNKABR', 'BRQKNASB', 'NRBQKRAB']) {
      const game = start(LEAP, back), owners = [{}, {}];
      if (on) keepBot(game, on);
      while (game.status === 'playing' && game.history.length < 16) {
        const { timeMs: _clock, ...plan } = pageOptions(game, 'casual'), move = legalBotMove(game, searchOwned(owners[game.pos.turn], game.rules, game.pos, plan).move)!;
        if (!game.pos.turn && typeOf(game.pos.board[move.from]) === P && !move.captures.length) pawns++;
        game.play(move);
      }
    }
    return pawns;
  };
  try { expect(steps()).toBeLessThan(steps(before)); } finally { setEvalParams(kept); }
}, 60_000);
