/**
 * The Bot of an ordinary match on this page: his level (ai/bot-policy.ts), then the switches of this match
 * (bot-switch.ts). A match with no switch, the Gauntlet, Focused and Fierce play as ai/bot-policy.ts says. No DOM and
 * no storage. The numbers come from scripted beginners (docs/gameplay/DECISIONS.md, KD-2026-12-24-BEGINNER-BOT).
 */
import { gameBotOptions as levelOptions, type BossPolicy } from '../../ai/bot-policy';
import { FINISH_DEPTH, FINISH_LEAD, materialLead } from '../../ai/bot-sight';
import type { SearchOptions } from '../../ai/search';
import type { SkillName } from '../../ai/skill';
import { FIRST_DEAL } from '../../first-deal';
import type { Game } from '../../game';
import { TAG_POWER } from '../../rules/engine';
import type { CardName } from '../../rules/rules';
import { botOf } from './bot-switch';
import { roadPlan } from './crowns/strength';
import { battleAt } from './first/battle';

/** The Bot's options for his next action. */
export function gameBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy): SearchOptions {
  const on = botOf(game);
  if (boss || skill !== 'beginner' || !on.length) return levelOptions(game, skill, timeMs, boss);
  if (on.includes('battle')) return battleOptions(game);
  const away = on.includes('easy') ? easyAway(game) : 0;
  const plan = away ? roadPlan({ lo: 'beginner', hi: 'beginner', rate: 0, away }, game).options : levelOptions(game, skill, timeMs);
  return on.includes('hold') && game.rules.hands[game.pos.turn].length ? only(game, plan, m => !m.power || !HELD.includes(TAG_POWER[m.power])) : plan;
}

/**
 * Switch `easy`: a beginner wins about one match in three against Friendly. He looks away on this share of his turns: he
 * overlooks more, but he throws nothing away. Before it, scripted beginners won 18% with the first army and 30% with powers.
 * With dealt armies of pieces only they won 40%, so there he stays as he was.
 */
export const EASY_AWAY = Object.freeze({ first: .4, powers: .2 });

function easyAway({ backRank, rules }: Game): number {
  if (rules.hands.some(hand => hand.length)) return 0; // switch `hold` is enough there
  return rules.kings.some(Boolean) ? EASY_AWAY.powers : backRank === FIRST_DEAL ? EASY_AWAY.first : 0;
}

/**
 * Switch `hold`: the cards that Friendly keeps in his hand, unless every legal move is one of them. A beginner does not see
 * them coming: Strike, Mimic and Sky Lift gave most of his sudden mates, Hop (Vault) and Firewall cost beginners the most games.
 */
export const HELD: readonly CardName[] = Object.freeze(['Strike', 'Mimic', 'SkyLift', 'Vault', 'Firewall']);

/**
 * Switch `battle`: a short battle that a beginner can lose. He is Focused on `calm` of his turns and Friendly on the
 * others; the two battles after the first are easier starts for the player, so there he looks closer (`calmAt`). The
 * further he is behind, the closer he looks: at `behind` he is Focused on every turn, at `far` he makes no slip. From turn
 * `hunt.from` of his he drives the king from a smaller lead, and he does not walk back into a position that was there, so
 * that the battle ends.
 */
export const BATTLE_BOT = Object.freeze({ calm: .7, calmAt: Object.freeze({ 'open-gate': .8, 'at-the-door': 1 }) as Readonly<Record<string, number>>, behind: 1000, far: 1200, farDepth: 4, hunt: Object.freeze({ from: 16, lead: 200 }) });

function battleOptions(game: Game): SearchOptions {
  const calm = BATTLE_BOT.calmAt[battleAt(game)?.id ?? ''] ?? BATTLE_BOT.calm;
  const { pos, context } = game, lead = materialLead(pos, pos.turn), turn = (game.history.length >> 1) + 1;
  const plain = ({ candidates: _candidates, rootMoves: _rootMoves, ...plan }: SearchOptions) => plan;
  const options = lead <= -BATTLE_BOT.far ? { ...plain(levelOptions(game, 'casual')), maxDepth: BATTLE_BOT.farDepth }
    : roadPlan({ lo: 'beginner', hi: 'casual', rate: lead <= -BATTLE_BOT.behind ? 1 : calm }, game).options;
  const plan: SearchOptions = turn >= BATTLE_BOT.hunt.from && lead >= BATTLE_BOT.hunt.lead && lead < FINISH_LEAD ? { ...plain(options), maxDepth: FINISH_DEPTH, finish: true } : options;
  const been = new Set(game.history.map(h => context.repetitionIdentity(h.pos)));
  return only(game, plan, m => !been.has(context.repetitionIdentity(context.makeMove(pos, m))));
}

/** The same plan with only the moves that pass, when some do and some do not. */
function only(game: Game, plan: SearchOptions, passes: (move: Game['legal'][number]) => boolean): SearchOptions {
  const from = plan.rootMoves ?? game.legal, rootMoves = from.filter(passes);
  return rootMoves.length && rootMoves.length < from.length ? { ...plan, rootMoves } : plan;
}
