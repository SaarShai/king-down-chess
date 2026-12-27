import { FINISH_DEPTH, FINISH_LEAD, materialLead } from '../../ai/bot-sight';
import type { SearchOptions } from '../../ai/search';
import type { SkillName } from '../../ai/skill';
import type { Game } from '../../game';
import { B, colorOf, G, K, L, moveNumber, N, P, typeOf, type Color, type Position } from '../../rules/engine';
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

/** Habits for ordinary matches. Friendly and the Gauntlet have their own plans. */
export function withHabits(game: Game, skill: SkillName, plan: SearchOptions, on: readonly BotSwitch[]): SearchOptions {
  if (skill !== 'casual' && skill !== 'club') return plan;
  if (on.includes('thaw') && moveNumber(game.pos) <= 3 && game.legal.some(m => m.power === 'freeze')) {
    plan = { ...plan, saveFreeze: true };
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
