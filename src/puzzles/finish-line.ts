/**
 * The line after a solve. The written explanation tells the written finish, but a puzzle can have a second right
 * answer. Then the line tells the action that the player ended with. No DOM, no storage.
 */
import type { Game } from '../game';
import { cardName } from '../powers-ui';
import { A, TAG_POWER, sqName, typeOf } from '../rules/engine';
import { solutionTurns } from './play';
import type { TacticPuzzle } from './types';

/**
 * The line for a solved `game`: `explanation` when it ends on the position of the written line (also by another
 * order of moves), else one sentence of its last action. A different start can end with the written last move.
 */
export function finishLine(p: TacticPuzzle, game: Game): string {
  if (p.sleeps) return p.explanation;
  if (game.context.repetitionIdentity(game.pos) === solutionTurns(p).at(-1)?.identity) return p.explanation;
  // The Bot made the last turn, and another one than the written line has.
  if (p.goal === 'stuck' && game.status !== 'checkmate') return 'You have no move left: a draw.';
  return `${lastAction(game)}${game.status === 'checkmate' ? ': checkmate.' : '.'}`;
}

/** "Your Knight captures on c2", "With Hop, your Queen moves to h7". A Haste turn that ends with a pass names its piece. */
function lastAction({ context, history }: Game): string {
  const { pos, move: m } = history.at(-1)!;
  const title = (name: string) => name.replace(/\w+$/, word => word[0].toUpperCase() + word.slice(1));
  const on = (square: number) => title(context.nameOf(typeOf(pos.board[square])));
  const card = m.power && cardName(TAG_POWER[m.power]), to = sqName(m.to), still = m.from === m.to, hit = m.captures.at(-1);
  if (m.power === 'salvation' || m.power === 'sacrifice') return `${card} returns your ${title(context.nameOf(m.drop ?? m.promo!))} to ${to}`;
  if (m.power === 'skylift') return `${card} swaps your ${on(m.from)} and ${on(m.to)}`;
  // A mark, a push or a change on its own square moves no piece of the player; Curse moves an enemy piece.
  if (card && (m.power === 'curse' || still && hit === undefined)) return `You use ${card}`;
  const did = m.shove ? `pushes the ${on(m.shove.from)} to ${sqName(m.shove.to)}`
    : m.swap ? `swaps places with your ${on(m.to)}`
    : m.promo ? `becomes ${title(context.aName(m.promo))} on ${to}`
    : hit === undefined ? `moves to ${to}`
    : still && !card && typeOf(pos.board[m.from]) === A ? `shoots the ${on(hit)} on ${sqName(hit)}`
    : `captures on ${sqName(hit)}`;
  return `${card ? `With ${card}, your` : 'Your'} ${on(m.from)} ${did}`;
}
