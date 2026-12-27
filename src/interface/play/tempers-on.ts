/** A match keeps the play it started with. The same choice controls the Bot and the pixel portrait. */
import { withMemory } from '../../ai/power-play';
import { lastMoves, ownPower, withTemper } from '../../ai/tempers';
import type { SkillName } from '../../ai/skill';
import type { PowerName } from '../../rules/rules';
import type { Game } from '../../game';
import { gameBotOptions as plain } from './bot-match';
import { lookAway } from './crowns/strength';
import { botOf, MATCH_NOW } from './bot-switch';

const STYLES: Partial<Record<PowerName, string>> = {
  Darkness: 'Their pawns slip in front of your pieces.',
};

function style(game: Game, skill: SkillName, side: 0 | 1) {
  if (skill !== 'casual' && skill !== 'club') return;
  const seat = game.rules.kings[side];
  if (seat && ownPower(seat.king, seat.power) && !game.rules.hands.some(hand => hand.length)) return STYLES[seat.power];
}

/** Home describes a new match. A game in progress has its own switches. */
export const nextStyle = (game: Game, skill: SkillName, side: 0 | 1) =>
  MATCH_NOW.includes('styles') ? style(game, skill, side) : undefined;
export const playsOwnStyle = (game: Game, skill: SkillName, side = game.pos.turn) =>
  botOf(game).includes('styles') && !!style(game, skill, side);

export const gameBotOptions: typeof plain = (game, skill, timeMs, boss) => {
  const plan = plain(game, skill, timeMs, boss);
  if (boss || !plan.candidates) return plan;
  const styled = playsOwnStyle(game, skill) ? withMemory(withTemper(plan, ...lastMoves(game.history, game.pos.turn)), game) : plan;
  if (skill !== 'beginner') return styled;
  const on = botOf(game);
  return on.includes('ease3') ? lookAway(styled, game, 1) : on.includes('ease2') ? lookAway(styled, game, 2 / 3) : styled;
};
