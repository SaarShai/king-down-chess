import type { Game } from '../game';
import { mulberry32 } from '../gauntlet/rng';
import { colorOf, P, Q, R, typeOf, type Color, type Move, type Position } from '../rules/engine';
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
export const SIGHT = Object.freeze({ plain: 0.35, hard: 0.2, ahead: 0.3 });

/**
 * The legal moves that Friendly sees, or undefined for all of them. He always sees a recapture on the square where
 * the player just captured, the capture of a piece that attacks his Queen or a Rook or of a Pawn about to
 * promote, each move out of check, and mate. Cards and powers are never hidden.
 */
export function seenMoves(game: Game, seed: number): Move[] | undefined {
  if (game.inCheck) return;
  const { pos, context } = game, last = game.history.at(-1)?.move, rng = mulberry32((seed ^ 0x6a09e667) >>> 0);
  const ease = materialLead(pos, pos.turn) >= 100 ? SIGHT.ahead : 1;
  const roll = Array.from({ length: 64 }, rng);
  const threats = new Set(context.legalMoves({ ...pos, turn: (pos.turn ^ 1) as Color })
    .filter(r => r.captures.some(sq => { const kind = typeOf(pos.board[sq]); return kind === Q || kind === R; })).map(r => r.from));
  // A pawn one step from its last rank is as loud as an attack on the Queen.
  const loud = (sq: number) => threats.has(sq) || (typeOf(pos.board[sq]) === P && sq >> 3 === (pos.turn ? 6 : 1));
  const seen = game.legal.filter(m => {
    if (!m.captures.length || m.power || m.captures.some(loud) || (last?.captures.length && m.captures.includes(last.to))) return true;
    const chance = (moveMotif(pos, m) ? SIGHT.hard : SIGHT.plain) * ease;
    return m.captures.some(sq => roll[sq] < chance) || context.status(context.makeMove(pos, m)) === 'checkmate';
  });
  return seen.length && seen.length < game.legal.length ? seen : undefined;
}
