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
import { fnv1a, mulberry32 } from '../../gauntlet/rng';
import { botOf } from './bot-switch';
import { roadPlan } from './crowns/strength';
import { battleAt } from './first/battle';

/** The Bot's options for his next action. */
export function gameBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy): SearchOptions {
  const on = botOf(game);
  if (boss || skill !== 'beginner' || !on.length) return levelOptions(game, skill, timeMs, boss);
  if (on.includes('battle') && !game.backRank) return battleOptions(game); // a dealt army is never a battle, whatever a damaged save says
  const plan = on.includes('easy') ? easyOptions(game, timeMs) : levelOptions(game, skill, timeMs);
  return on.includes('hold') && holds(game) ? only(game, plan, m => !m.power) : plan;
}

/**
 * Switch `easy`: a beginner wins about one match in three against Friendly. On this share of his turns a slip of his may
 * cost up to `slip` centipawns: about once in a match he overlooks a Rook, a Beast or a smaller piece. He still never puts a piece
 * where a plain capture takes it, and he sees every take-back and every attack on his Queen (then the plan is not `gentle`).
 * With the first army he is Focused until turn `calm`: Friendly answers e2-e4 with a free Pawn, and that looks like a gift.
 * Dealt armies of pieces only were easy enough, so there he stays as he was.
 */
export const EASY = Object.freeze({ first: .6, powers: .15, slip: 560, calm: 2 });

function easyOptions(game: Game, timeMs?: number): SearchOptions {
  const { backRank, context, pos, rules } = game, plan = levelOptions(game, 'beginner', timeMs), { candidates } = plan;
  const powers = rules.kings.some(Boolean), first = !powers && backRank === FIRST_DEAL && !rules.hands.some(hand => hand.length);
  if (first && game.history.length < 2 * EASY.calm) return levelOptions(game, 'casual', timeMs);
  // Cards have their own switch, `hold`.
  const share = first ? EASY.first : powers && !rules.hands.some(hand => hand.length) ? EASY.powers : 0;
  // One roll for each position, the same after a reload.
  if (!candidates?.gentle || mulberry32(fnv1a(`easy|${context.positionKey(pos)}`))() >= share) return plan;
  return { ...plan, candidates: Object.freeze({ ...candidates, careless: EASY.slip, margin: EASY.slip }) };
}

/**
 * Switch `hold`: Friendly plays this many cards in a match and keeps the others in his hand, unless every legal move is a
 * card. Beginners lose by the number of his cards, not by a few strong ones: with two cards, or without the five strongest,
 * they lost a match with cards only about as often as before.
 */
export const CARDS_PLAYED = 1;

function holds(game: Game): boolean {
  const { history, pos, rules } = game, side = pos.turn;
  if (!rules.hands[side].length || history.at(-1)?.pos.turn === side) return false; // he always ends a card that he began
  let played = 0;
  for (let bits = pos.used?.[side] ?? 0; bits; bits &= bits - 1) played++;
  return played >= CARDS_PLAYED;
}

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
