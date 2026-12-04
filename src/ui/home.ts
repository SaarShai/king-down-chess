import { LEVEL_NAMES } from '../level-ui';
import { describeMove, nextMoveNumber } from '../move-text';
import { GameRules } from '../game-rules';
import type { SkillName } from '../ai/skill';
import type { Game, Side } from '../game';
import type { Color } from '../rules/engine';

import { mulberry32 } from '../sim/rng';

export interface HomeInput {
  game: Pick<Game, 'pos' | 'history' | 'status' | 'context'>;
  sides: readonly [Side, Side];
  level: SkillName;
  linkSide: Color | null;
  staged: boolean;
  /** The game result line, including a resignation; empty while play continues. */
  result: string;
}

/** The Home words read the live game. Opening Home does not play or undo a move. */
export function homeState({ game, sides, level, linkSide, staged, result }: HomeInput) {
  const last = game.history.at(-1);
  const mine = linkSide != null ? game.pos.turn === linkSide : sides[game.pos.turn] === 'human';
  const finished = !staged && (game.status !== 'playing' || result !== '');
  const you = linkSide ?? (sides[0] === 'human' ? 0 : 1);
  // A rematch of a two-person game is against the computer, and the person plays Black (`rematchPlayers`).
  const rematch = `Same army. You play ${you === 0 ? 'Black' : 'White'}.`;
  const oneDevice = linkSide == null && sides.every(s => s === 'human');
  const side = (staged ? last?.pos.turn ?? game.pos.turn : game.pos.turn) === 0 ? 'White' : 'Black';
  let detail: string;
  if (finished) detail = rematch;
  else if (staged) detail = oneDevice ? `${side}'s turn is ready.` : 'Your turn is ready.';
  else if (!game.history.length) detail = `A new game. You play ${you === 0 ? 'White' : 'Black'}.`;
  else detail = oneDevice ? `${side} to move.` : mine ? 'Your move.' : 'Their move.';
  return {
    opponent: linkSide != null ? 'vs your friend' : sides.every(s => s === 'human') ? 'White vs Black' : `vs Bot Brain · ${LEVEL_NAMES[level]}`,
    progress: finished ? 'Finished' : `Move ${nextMoveNumber(game.history.map(h => h.pos.turn), game.pos.turn)}`,
    action: finished ? 'Rematch' : 'Continue',
    detail,
    review: finished,
    lastMove: last ? describeMove(game.context, last.pos, last.move, true) : '',
    result: finished ? result : '',
  };
}

/** The empty start-up save belongs to the first visit. A URL position always opens the game. */
export function shouldShowHome(params: URLSearchParams, gate: { hasSave: boolean; titleSeen: boolean; firstVisit: boolean }): boolean {
  return gate.hasSave && !gate.titleSeen && !gate.firstVisit && params.get('title') !== '0'
    && !['army', 'fen'].some(key => params.has(key)); // an old `?design=` link is a plain visit: the Workshop is parked
}

/** Today uses the local date and the same draw as New game. */
export function todayDeal(day: Date, context: GameRules = new GameRules()) {
  const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const words = day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  return { date, label: `Play today's army · ${words}`, army: context.randomBackRank(mulberry32(+date.replace(/-/g, ''))) };
}
