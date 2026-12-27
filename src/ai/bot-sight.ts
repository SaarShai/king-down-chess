import { isLineup } from '../rules/rules';
import type { Game } from '../game';
import { mulberry32 } from '../gauntlet/rng';
import { colorOf, followSq, P, Q, R, typeOf, type Color, type Move, type Position } from '../rules/engine';
import { moveMotif } from './perception';
import { SHIPPED_VALUES } from './piece-values';

/**
 * What the Bot of an ordinary match on the website makes of the board before it searches
 * (KD-2026-12-23-MATCH-END): is the match won, and which captures does Friendly see.
 */

/** Material of `side` less that of the other side, in centipawns, by the shipped piece values. */
export function materialLead(pos: Pick<Position, 'board'>, side: Color): number {
  let lead = 0;
  for (const pc of pos.board) if (pc) {
    const worth = SHIPPED_VALUES[typeOf(pc)] ?? 0;
    lead += colorOf(pc) === side ? worth : -worth;
  }
  return lead;
}

/** From this lead on, Friendly and Focused hunt the king (`SearchOptions.finish`) and make no more mistakes. */
export const FINISH_LEAD = 500;
/** The hunt looks this deep, inside the clock of the level. A forced mate in three moves shows at five. */
export const FINISH_DEPTH = 6;

/**
 * The chance that Friendly sees a capture of his own, for each enemy piece and turn: a plain one, and one of a hard
 * kind (`moveMotif`: an Archer shot, a bite of two or more). A missed chance costs a newcomer nothing, so it is a
 * kinder mistake than a piece thrown away, and it looks like one that a person makes. A Pawn or more ahead he
 * relaxes: `ahead` multiplies both chances.
 */
export const SIGHT = Object.freeze({ plain: 0.25, hard: 0.15, ahead: 0.1 });

/**
 * A moment that nobody misses: the player just captured and the Bot can take back, or the Bot's Queen is attacked.
 * Then he makes no gentle mistake (`GENTLE_PROFILE`, `seenMoves`).
 */
export function alarmed(game: Game): boolean {
  const { pos, context } = game, last = game.history.at(-1)?.move;
  if (last?.captures.length && game.legal.some(m => m.captures.includes(last.to))) return true;
  return context.legalMoves({ ...pos, turn: (pos.turn ^ 1) as Color }).some(r => r.captures.some(sq => typeOf(pos.board[sq]) === Q));
}

// Remember the gift through the opponent’s reply and the giver’s next turn.
// A shove moves a target, and a capture removes it even if a new piece stands there.
export function giftTargets({ history, pos }: Game): number[] | undefined {
  let turn = pos.turn, changes = 0;
  const targets: number[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const step = history[i];
    if (step.pos.turn !== turn && ++changes > 2) break;
    turn = step.pos.turn;
    if (turn !== pos.turn || step.move.power !== 'giftring') continue;
    const mark = (history[i + 1]?.pos ?? pos).marks?.[turn];
    if (!mark) continue;
    for (let sq of [mark.sq, ...mark.ring ?? []]) {
      for (let j = i + 1; j < history.length && sq >= 0; j++) sq = followSq(history[j].move, sq);
      if (sq >= 0) targets.push(sq);
    }
  }
  return targets.length ? targets : undefined;
}

/**
 * The legal moves that Friendly sees, or undefined for all of them. He always sees each move out of check, mate, and
 * the capture of a loud piece: one that attacks a Rook or can capture with check, or a Pawn within two steps of
 * its last rank. Cards, powers and lineup promotions are never hidden.
 */
export function seenMoves(game: Game, seed: number, gift = giftTargets(game)): Move[] | undefined {
  if (game.inCheck) return;
  const { pos, context } = game, rng = mulberry32((seed ^ 0x6a09e667) >>> 0);
  const ease = materialLead(pos, pos.turn) >= 100 ? SIGHT.ahead : 1;
  const roll = Array.from({ length: 64 }, rng);
  const theirs = { ...pos, turn: (pos.turn ^ 1) as Color };
  const threats = new Set(context.legalMoves(theirs).filter(r => r.captures.length &&
    (r.captures.some(sq => typeOf(pos.board[sq]) === R) || context.inCheck(context.makeMove(theirs, r)))).map(r => r.from));
  const loud = (sq: number) => gift?.includes(sq) || threats.has(sq) || (typeOf(pos.board[sq]) === P && (pos.turn ? sq >> 3 >= 5 : sq >> 3 <= 2));
  const seen = game.legal.filter(m => {
    if (!m.captures.length || m.power || (m.promo && isLineup(game.rules.promotionSet)) || m.captures.some(loud)) return true;
    const chance = (moveMotif(pos, m) ? SIGHT.hard : SIGHT.plain) * ease;
    return m.captures.some(sq => roll[sq] < chance) || context.status(context.makeMove(pos, m)) === 'checkmate';
  });
  return seen.length && seen.length < game.legal.length ? seen : undefined;
}
