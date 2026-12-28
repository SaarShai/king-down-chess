import { FINISH_DEPTH, FINISH_LEAD, materialLead } from '../../ai/bot-sight';
import type { SearchOptions } from '../../ai/search';
import type { SkillName } from '../../ai/skill';
import type { Game } from '../../game';
import { B, colorOf, G, K, L, moveNumber, N, P, Q, typeOf, type Color, type Position } from '../../rules/engine';
import type { BotSwitch } from './bot-switch';

/**
 * The rival has only his king left, or his king and Guards, and `side` can force him: with a Rook, a Beast or another such
 * piece, or with two of Knight and Bishop. A lone Rook or Beast is worth less than `FINISH_LEAD`, so without this Focused
 * walks about until the fifty moves are over. One Knight, one Bishop or Paladins cannot mate alone. There his pawn must
 * promote, and a hunt would waste the moves.
 */
function lastKing(pos: Pick<Position, 'board'>, side: Color): boolean {
  let force = 0;
  for (const pc of pos.board) if (pc) {
    const type = typeOf(pc);
    if (type === K || type === G) continue;
    if (colorOf(pc) !== side) return false;
    force += type === N || type === B ? 1 : type === P || type === L ? 0 : 2;
  }
  return force > 1;
}

/**
 * Fierce keeps Flight for a better moment. At its usual price (`HOLD_DEFAULT.Flight`) he spent it on turn 4 on average, mostly for
 * little. Both sides get this price. The Sky King's own style then takes a fifth off, as it did before.
 */
export const FLIGHT_PRICE = 160;

/**
 * The Earth King likes quiet pawn steps, about nine in his first 20 turns. With Leap and a Queen in his lineup he plays better
 * without that taste, so he leaves it out until turn `until`. He still pushes a pawn when it is the best move.
 */
export const EARTH_CALM = Object.freeze({ until: 20, skills: ['casual'] as readonly SkillName[] });
function calmEarth(game: Game, skill: SkillName): boolean {
  const start = game.history[0]?.pos ?? game.pos, side = game.pos.turn;
  return EARTH_CALM.skills.includes(skill) && moveNumber(game.pos) <= EARTH_CALM.until && game.rules.kings[side]?.power === 'Leap' && start.board.some(pc => pc && typeOf(pc) === Q && colorOf(pc) === side);
}

/** Habits for ordinary matches. Friendly and the Gauntlet have their own plans. */
export function withHabits(game: Game, skill: SkillName, plan: SearchOptions, on: readonly BotSwitch[]): SearchOptions {
  if (skill !== 'casual' && skill !== 'club') return plan;
  if (on.includes('thaw') && moveNumber(game.pos) <= 3 && game.legal.some(m => m.power === 'freeze')) {
    plan = { ...plan, saveFreeze: true };
  }
  if (skill === 'club' && on.includes('flight') && game.rules.kings.some(king => king?.power === 'Flight')) {
    plan = { ...plan, flightHold: FLIGHT_PRICE };
  }
  if (on.includes('earth') && plan.candidates?.king && calmEarth(game, skill)) {
    plan = { ...plan, candidates: Object.freeze({ ...plan.candidates, calm: true as const }) };
  }
  const hunt = skill === 'casual' ? !plan.finish && on.includes('lastking') && lastKing(game.pos, game.pos.turn)
    : on.includes('finish') && materialLead(game.pos, game.pos.turn) >= FINISH_LEAD;
  if (hunt) {
    // Fierce hunts like Focused on his own full depth and clock. Focused takes the limits of the hunt that he has from a clear lead.
    const { candidates: _candidates, ...search } = plan;
    return { ...search, finish: true, ...(skill === 'casual' && { maxDepth: FINISH_DEPTH }) };
  }
  return plan;
}
