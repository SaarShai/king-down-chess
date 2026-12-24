/**
 * The Bot of an ordinary match on this page: his level (ai/bot-policy.ts), then the switches of this match
 * (bot-switch.ts). A match with no switch, the Gauntlet, Focused and Fierce play as ai/bot-policy.ts says. No DOM and
 * no storage.
 */
import { gameBotOptions as levelOptions, type BossPolicy } from '../../ai/bot-policy';
import type { SearchOptions } from '../../ai/search';
import type { SkillName } from '../../ai/skill';
import type { Game } from '../../game';
import { botOf } from './bot-switch';

/** The Bot's options for his next action. */
export function gameBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy): SearchOptions {
  const plan = levelOptions(game, skill, timeMs, boss), on = botOf(game);
  if (boss || skill !== 'beginner' || !on.length) return plan;
  return plan;
}
