/**
 * How strong a king of the road plays. The three levels of the game stay as they are. Between two neighbours a king plays
 * the stronger plan on some of his turns and the weaker one on the others: he looks closely now and then, and overlooks
 * things in between, as a person does. Below Friendly he looks away on some turns. No new search.
 */
import { gameBotOptions } from '../../../ai/bot-policy';
import type { SearchOptions } from '../../../ai/search';
import { seenMoves } from '../../../ai/bot-sight';
import { GENTLE_PROFILE } from '../../../ai/feel';
import type { SkillName } from '../../../ai/skill';
import type { Game } from '../../../game';
import { fnv1a, mulberry32 } from '../../../gauntlet/rng';

export interface Strength { lo: SkillName; hi: SkillName; rate: number; /** Below Friendly: the share of his turns on which he looks away. */ away?: number }
const easy = (away: number): Strength => ({ lo: 'beginner', hi: 'beginner', rate: 0, away });
const low = (rate: number): Strength => ({ lo: 'beginner', hi: 'casual', rate });
const high = (rate: number): Strength => ({ lo: 'casual', hi: 'club', rate });

/**
 * Weakest first. Three are easier than Friendly, for a player who loses to it. The last is Fierce. The rates come from measured
 * matches (tools/crowns/fit.py): each strength wins about two of three against the one below.
 */
export const STRENGTHS: readonly Strength[] = Object.freeze([easy(1), easy(.67), easy(.33), low(0), low(.08), low(.18), low(.28), low(.39), low(.51), low(.63), low(.75), low(.87),
  high(0), high(.075), high(.175), high(.295), high(.42), high(.555), high(.7), high(.845), high(1)]);
export const FRIENDLY = STRENGTHS.findIndex(s => s.lo === 'beginner' && !s.rate && !s.away), FOCUSED = STRENGTHS.findIndex(s => s.lo === 'casual' && s.rate === 0), FIERCE = STRENGTHS.length - 1;

/** One roll for a whole turn, the same after a reload and on every device. */
function turnRoll(game: Game, name = 'crowns') {
  const { history, pos } = game;
  let start = history.length;
  while (start > 0 && history[start - 1].pos.turn === pos.turn) start--;
  const from = history[start]?.pos ?? pos;
  return mulberry32(fnv1a(`${name}|${start}|${game.context.positionKey(from)}`))();
}
/** The plan of this turn. */
export const turnSkill = ({ lo, hi, rate }: Strength, game: Game): SkillName => turnRoll(game) < rate ? hi : lo;

/** The one plan of a road king. The page plays it and tools/crowns/sim.ts measures it. */
export function roadPlan(strength: Strength, game: Game) {
  const skill = turnSkill(strength, game), options = gameBotOptions(game, skill);
  return { skill, options: strength.away ? lookAway(options, game, strength.away) : options };
}
/** On this share of his turns he looks away: Friendly's own mistakes, also when he could take back, and only the captures
 *  that three looks all see. A plan that already allows a larger mistake keeps it. A king who is far ahead still ends the match. */
export function lookAway(options: SearchOptions, game: Game, share: number): SearchOptions {
  const { candidates } = options;
  if (!candidates || turnRoll(game, 'away') >= share) return options;
  let moves = options.rootMoves ?? game.legal;
  for (const look of [1, 2, 3]) { const seen = seenMoves(game, candidates.seed + look); if (seen) moves = moves.filter(m => seen.includes(m)); }
  return { ...options, ...(moves.length && { rootMoves: [...moves] }), candidates: Object.freeze({ ...candidates, margin: Math.max(candidates.margin ?? 0, GENTLE_PROFILE.slipMax), gentle: true as const }) };
}
