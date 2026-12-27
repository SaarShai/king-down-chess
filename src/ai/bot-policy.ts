import { fnv1a } from '../gauntlet/rng';
import type { BossArchetypeId, GauntletMode } from '../gauntlet/types';
import type { Color, Move, Position, Rules } from '../rules/engine';
import { KINGS, PLAIN_KINGS, type KingName, type PowerName } from '../rules/rules';
import type { Game } from '../game';
import { alarmed, FINISH_DEPTH, FINISH_LEAD, giftTargets, materialLead, seenMoves } from './bot-sight';
import { FEEL_PROFILES, GENTLE_PROFILE } from './feel';
import type { SearchOptions } from './search';
import type { SkillName } from './skill';

export { STYLE_BUDGET_CP, STYLE_CP } from './feel';

export const Cue = {
  exchange: 1 << 0, threat: 1 << 1, develop: 1 << 2, centre: 1 << 3,
  advance: 1 << 4, pawnMarch: 1 << 5, wall: 1 << 6, shelter: 1 << 7,
  check: 1 << 8, ring: 1 << 9, pin: 1 << 10, shot: 1 << 11,
  shove: 1 << 12, raid: 1 << 13, royalAttack: 1 << 14,
  kingStep: 1 << 15, restrict: 1 << 16, flank: 1 << 17,
} as const;

export type CueName = keyof typeof Cue;
export type Style = Readonly<Partial<Record<CueName, number>>>;

/**
 * The playstyle of each King: which near-equal actions its Bot Brain prefers. The Level (Friendly,
 * Focused, Fierce) never reads this table; it sets strength only. Engine names: Earth is `Mud`, Sky is
 * `Stratus`.
 */
export const KING_STYLES: Readonly<Record<KingName, Style>> = Object.freeze({
  // The Guardian: keeps pieces near the king, trades cleanly, rarely overextends.
  Spirit: Object.freeze({ shelter: 2, wall: 1, exchange: 1, raid: -1 }),
  // The Assassin: circles the enemy king, pins, uses its own king as a weapon late.
  Shadow: Object.freeze({ ring: 2, royalAttack: 2, pin: 1, kingStep: 1 }),
  // The Raider: aggressive piece threats, checks and fast attack; avoids passive shelter.
  Flame: Object.freeze({ threat: 2, check: 2, shelter: -1, wall: -1 }),
  // The Controller: centre, pins, slow squeeze.
  Frost: Object.freeze({ centre: 2, pin: 1, restrict: 1, raid: -1 }),
  // The Juggernaut (Earth): pawn storms, steady space gain, solid chain.
  Mud: Object.freeze({ pawnMarch: 2, shelter: 1, wall: 1, raid: -1 }),
  // The Skirmisher (Sky): develops fast, raids deep, flanks.
  Stratus: Object.freeze({ raid: 2, develop: 1, ring: 1, flank: 1, wall: -1 }),
});

/** The cue that names each King's style first (the signature a player should see). */
export const KING_SIGNATURE: Readonly<Record<KingName, CueName>> = Object.freeze({
  Spirit: 'shelter', Shadow: 'ring', Flame: 'threat', Frost: 'centre', Mud: 'pawnMarch', Stratus: 'raid',
});

/**
 * The signature prior of each King, in centipawns: a Fierce Bot Brain plays a move with its King's
 * signature cue when the search proves that it loses less than this (`CandidateRequest.prior`). The
 * proof runs in the search's own root loop, inside the clock: one more scout and one mate proof for
 * a move inside the budget, and no stage after the search. It acts only at a Level with no depth
 * cap; a capped Level has its style from the candidate stage.
 *
 * The values come from a fit of 3,600 live games at 800 ms (three budgets for each King) and
 * 4,000 held-out confirm and refit games (seed bases 0xce5000 and 0xdf6000, 0 strict hung mates).
 * Spirit (7, 1.72x lift, 50.4%) and Stratus/Sky (13, 1.62x lift, 47.6%) cleared both bars;
 * Shadow (8, 1.49x, 50.9%) and Mud/Earth (7, 1.39x, 48.6%) take their held-out refit values;
 * Flame (4) and Frost (12) keep their confirm values per the registered choice rule.
 */
export const KING_PRIOR_CP: Readonly<Record<KingName, number>> = Object.freeze({
  Spirit: 7, Shadow: 8, Flame: 4, Frost: 12, Mud: 7, Stratus: 13,
});

/**
 * Power-timing hold multipliers of each King persona: Flame spends early (0.6x), Frost saves for a
 * sharper moment (Freeze 1.4x, IceWall 1.3x), Stratus (Sky) nudges Flight earlier (0.8x). Always-on
 * powers and default-1.0 powers have no override.
 */
export const KING_HOLD_MULTIPLIERS: Readonly<Record<KingName, Readonly<Partial<Record<PowerName, number>>>>> = Object.freeze({
  Spirit: Object.freeze({}),
  Shadow: Object.freeze({}),
  Flame: Object.freeze({ Strike: 0.6, Haste: 0.6 }),
  Frost: Object.freeze({ Freeze: 1.4, IceWall: 1.3 }),
  Mud: Object.freeze({ Leap: 1.0 }),
  Stratus: Object.freeze({ Flight: 0.8 }),
});

/**
 * Piece-theme overlays of the Gauntlet bosses. A King boss takes its base style from its King
 * (`KING_STYLES`); its overlay is empty. The other bosses add the cue of their signature piece.
 */
export const BOSS_STYLES = Object.freeze({
  'border-patrol': Object.freeze({ develop: 2, exchange: 1, centre: 1 }),
  'iron-vanguard': Object.freeze({ wall: 2, shelter: 1 }),
  'archer-volley': Object.freeze({ shot: 2, threat: 2, pin: 1 }),
  'ogre-phalanx': Object.freeze({ shove: 2, exchange: 1, threat: 1 }),
  'frost-warden': Object.freeze({}),
  'flame-champion': Object.freeze({}),
  'sky-raider': Object.freeze({}),
  'spirit-bastion': Object.freeze({}),
  'mud-juggernaut': Object.freeze({}),
  'shadow-sovereign': Object.freeze({}),
}) satisfies Readonly<Record<BossArchetypeId, Style>>;

export const isKingName = (king: unknown): king is KingName =>
  typeof king === 'string' && Object.hasOwn(KINGS, king);

/**
 * Style points of one action, from its cue mask: the King's style, then the boss overlay, clamped to
 * -2...+2. No King and no overlay: 0 (the no-style Bot Brain).
 */
export function stylePoints(features: number, king: KingName | null | undefined, overlay?: BossArchetypeId): number {
  let points = 0;
  for (const style of [king ? KING_STYLES[king] : undefined, overlay ? BOSS_STYLES[overlay] : undefined] as (Style | undefined)[]) {
    if (!style) continue;
    for (const cue of Object.keys(style) as CueName[]) if (features & Cue[cue]) points += style[cue]!;
  }
  return Math.max(-2, Math.min(2, points));
}

/**
 * The Bot Brain's King persona on `turn`: its own King when kings are on, else the King it shows with
 * no power (`PLAIN_KINGS`: Spirit for White, Shadow for Black).
 */
export function botPersona(rules: Pick<Rules, 'kings'>, turn: Color): KingName {
  return rules.kings?.[turn]?.king ?? PLAIN_KINGS[turn];
}

export const ORDINARY_BOT_SALT = 'ordinary';
export type BotSalt = string | readonly (string | number)[];
export interface BossPolicy { archetype: BossArchetypeId; salt: BotSalt; king?: KingName }
export const battleSalt = (mode: GauntletMode, seed: string, index: number): BotSalt => [mode, seed, index];

export const isBotSkill = (skill: unknown): skill is SkillName =>
  typeof skill === 'string' && Object.hasOwn(FEEL_PROFILES, skill);
export const botSkill = (skill: string): SkillName => isBotSkill(skill) ? skill : 'casual';

export function botSeed(skill: SkillName, pos: Position, rules: Pick<Rules, 'kings' | 'hands'>,
  history: readonly number[], key: number, salt: BotSalt = ORDINARY_BOT_SALT, archetype?: BossArchetypeId,
  king?: KingName | null): number {
  return fnv1a(JSON.stringify(['feel/v2', salt, skill, king ?? null, archetype ?? null, rules.kings, rules.hands, history, key, pos.ply, pos.turn]));
}

/**
 * The search plan of one Bot Brain action. The Level (`savedSkill`) sets time, depth and the choice
 * margin; the King (`king`) and boss overlay (`archetype`) set only the style of near-equal choices.
 */
export function botSearchOptions(savedSkill: string, seed: number,
  limits: { timeMs?: number; maxDepth?: number; ply?: number } = {}, archetype?: BossArchetypeId,
  king?: KingName | null): SearchOptions & { timeMs: number } {
  const skill = botSkill(savedSkill);
  const profile = FEEL_PROFILES[skill];
  const margin = skill === 'strong' && (limits.ply ?? Infinity) >= profile.openingPlies
    ? 0 : Math.max(profile.maxLoss, profile.slip > 0 ? profile.slipMax : 0);
  const depth = Math.min(limits.maxDepth ?? Infinity, profile.depthCap ?? Infinity);
  // The signature prior: Fierce with no depth cap (live play), an ordinary Bot Brain with a King.
  const prior = king && !archetype && skill === 'club' && depth === Infinity ? KING_PRIOR_CP[king] : 0;
  const candidates = { k: 6, margin, skill, seed, ...(archetype ? { archetype } : {}), ...(king ? { king } : {}), ...(prior ? { prior } : {}) };
  const timeMs = Math.min(limits.timeMs ?? Infinity, profile.timeCapMs);
  return {
    timeMs,
    maxDepth: depth === Infinity ? undefined : depth,
    candidates: Object.freeze(candidates),
    // Fierce searches the card takes of a hand at its full clock only: the equal-clock gate measured them at 800 ms
    // with the `residual` evaluator. The match worker plays `linear` and turns them off.
    ...(skill === 'club' && timeMs >= profile.timeCapMs ? { cardTakes: true } : {}),
  };
}

/**
 * The search options of a match (`match/search-worker.ts`, and the study tool's `match` surface). A
 * match plays the `linear` evaluator. The gates measured the card takes and the King prior
 * (`KING_PRIOR_CP`) with the browser evaluators, so a match turns both off.
 */
export function matchSearchOptions<T extends SearchOptions>(plan: T): T & { cardTakes: false } {
  if (!plan.candidates) return { ...plan, cardTakes: false };
  const { prior: _prior, ...candidates } = plan.candidates;
  return { ...plan, cardTakes: false, candidates: Object.freeze(candidates) };
}

/**
 * The Bot Brain's options for its next action on `game`. `persona` overrides the King persona
 * (default: `botPersona`, the side's own King).
 */
export function originalBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy, persona?: KingName): SearchOptions {
  const history = game.history.map(h => game.context.positionKey(h.pos));
  const king = persona ?? (boss ? (boss.king ?? game.rules.kings?.[game.pos.turn]?.king ?? null) : botPersona(game.rules, game.pos.turn));
  const seed = botSeed(skill, game.pos, game.rules, history, game.context.positionKey(game.pos), boss?.salt, boss?.archetype, king);
  return { ...botSearchOptions(skill, seed, { timeMs, ply: game.pos.ply }, boss?.archetype, king), history, historyIds: game.history.map(h => game.context.repetitionIdentity(h.pos)) };
}

export function gameBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy, persona?: KingName): SearchOptions {
  const plan = originalBotOptions(game, skill, timeMs, boss, persona);
  // An ordinary match against Friendly or Focused. Fierce, Sovereign Boss and the Gauntlet keep their plan.
  if (boss || (skill !== 'beginner' && skill !== 'casual')) return plan;
  if (materialLead(game.pos, game.pos.turn) >= FINISH_LEAD) {
    const { candidates: _candidates, ...clean } = plan;
    return { ...clean, maxDepth: FINISH_DEPTH, finish: true };
  }
  // `steady`: the same human choice on a slow phone and on a fast laptop.
  const targets = skill === 'beginner' ? giftTargets(game) : undefined;
  const candidates = { ...plan.candidates!, steady: true as const, ...(targets && { giftTargets: targets }) };
  if (skill === 'casual' || alarmed(game)) return { ...plan, candidates: Object.freeze(candidates) };
  const rootMoves = seenMoves(game, candidates.seed, targets);
  return { ...plan, candidates: Object.freeze({ ...candidates, margin: GENTLE_PROFILE.slipMax, gentle: true as const }), ...(rootMoves && { rootMoves }) };
}

export function legalBotMove(game: Game, move: Move | null): Move | undefined {
  if (!move) return;
  const lan = game.context.toLan(game.pos, move);
  const matches = game.legal.filter(m => game.context.toLan(game.pos, m) === lan);
  return matches.length === 1 ? matches[0] : undefined;
}
