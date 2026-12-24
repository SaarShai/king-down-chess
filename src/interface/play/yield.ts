import type { SearchResult } from '../../ai/search';
import type { Game } from '../../game';
import { colorOf, P, Q, R, typeOf, type Color, type Position } from '../../rules/engine';
import { materialLead } from '../../ai/bot-sight';
import { SHIPPED_VALUES } from '../../ai/piece-values';
import { botOf } from './bot-switch';

/**
 * The Bot king offers his crown (KD-2026-12-23-MATCH-END): a clearly beaten Bot asks to end the match.
 * The player accepts and wins, or plays on. This module only decides when he asks. The page shows the offer in
 * place of the Bot's move, and plays that move when the player goes on.
 *
 * The rule reads the committed positions of the game, so it gives the same answer after a reload. The one thing
 * the page must keep is the Bot turn of the last offer (`CrownAsk.askedAt`).
 */
export type MatchKind = 'bot' | 'person' | 'puzzle' | 'exercise' | 'gauntlet';

/** He is this far behind on the board, in centipawns. */
export const YIELD_BEHIND = 600;
/** And his own search sees no way back to less than this. At 600 Focused still saved 8.7% of the matches he offered. */
export const YIELD_SCORE = 800;
/** For this many of his turns in a row. */
export const YIELD_TURNS = 4;
/** Not before this turn of his. */
export const YIELD_FROM = 10;
/** After "Play on" he waits this many of his turns. */
export const YIELD_AGAIN = 10;
/** While the player has a mate on the board he waits, but not for ever: from this many turns behind he asks anyway.
 *  After one "Play on" he does not ask again before a mate: that player wants to give it. */
export const YIELD_PATIENCE = 8;
/** A short battle with the switch `battle` (bot-switch.ts): from this turn of his a smaller lead is enough, so that it ends. */
export const BATTLE_LATE = Object.freeze({ from: 26, behind: 200, score: 200 });

export interface CrownAsk {
  kind: MatchKind;
  /** The side of the Bot. It must be his turn. */
  bot: Color;
  /** The Bot's own search of this position (`Engine.think`). */
  thought: Pick<SearchResult, 'score' | 'shortlist'>;
  /** The turn number that the last offer of this match returned, if he has asked. */
  askedAt?: number;
}

const MATE = 99_000;
const worth = (pc: number): number => SHIPPED_VALUES[typeOf(pc)] ?? 0;

/** The position at the start of each turn of `side`, oldest first, the running one last. A held turn counts once. */
function turnStarts(game: Game, side: Color): Position[] {
  const all = [...game.history.map(h => h.pos), game.pos];
  return all.filter((pos, i) => pos.turn === side && (i === 0 || all[i - 1].turn !== side));
}

/** Has the player a Queen, a Rook or a Pawn to finish with? Minor pieces alone often end in a draw. */
const canFinish = (pos: Position, player: Color): boolean =>
  pos.board.some(pc => pc && colorOf(pc) === player && (typeOf(pc) === Q || typeOf(pc) === R || typeOf(pc) === P));

/** Can the Bot mate, or win a piece, with one move? A capture that costs him as much as it wins is no win. */
function hasHope(game: Game): boolean {
  const { pos, context } = game;
  return game.legal.some(m => {
    const wins = m.captures.reduce((sum, sq) => sum + worth(pos.board[sq]), 0);
    const after = context.makeMove(pos, m);
    const status = context.status(after);
    if (status !== 'playing') return true; // a mate, or a draw he can force now
    if (wins <= 100) return false;
    if (after.turn === pos.turn) return true; // the turn goes on: do not judge half a turn
    const lost = context.legalMoves(after).reduce((most, r) => Math.max(most, r.captures.includes(m.to) ? r.captures.reduce((sum, sq) => sum + worth(after.board[sq]), 0) : 0), 0);
    return wins - lost > 100;
  });
}

/**
 * The number of the Bot turn on which he offers his crown now, or null. Keep the number and pass it as `askedAt`
 * the next time.
 */
export function crownOffer(game: Game, ask: CrownAsk): number | null {
  const { bot, thought, askedAt } = ask;
  if (ask.kind !== 'bot' || game.status !== 'playing' || game.pos.turn !== bot) return null;
  if (game.history.at(-1)?.pos.turn === bot) return null; // in the middle of his own turn
  const starts = turnStarts(game, bot), turn = starts.length;
  if (turn < YIELD_FROM || (askedAt !== undefined && turn < askedAt + YIELD_AGAIN)) return null;
  const late = turn >= BATTLE_LATE.from && !game.backRank && botOf(game).includes('battle');
  const limit = late ? BATTLE_LATE : { behind: YIELD_BEHIND, score: YIELD_SCORE };
  let behind = 0;
  while (behind < turn && materialLead(starts[turn - 1 - behind], bot) <= -limit.behind) behind++;
  if (behind < YIELD_TURNS) return null;
  const score = thought.shortlist?.principalScore ?? thought.score;
  if (score > -limit.score || !canFinish(starts[turn - 1], (bot ^ 1) as Color)) return null;
  // The player is about to mate him: that ending is better than an offer.
  if (score <= -MATE && (askedAt !== undefined || behind < YIELD_PATIENCE)) return null;
  return hasHope(game) ? null : turn;
}
