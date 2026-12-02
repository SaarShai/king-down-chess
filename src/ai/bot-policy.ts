import { fnv1a } from '../gauntlet/rng';
import type { BossArchetypeId, GauntletMode } from '../gauntlet/types';
import type { Move, Position, Rules } from '../rules/engine';
import type { Game } from '../game';
import { FEEL_PROFILES } from './feel';
import type { SearchOptions } from './search';
import type { SkillName } from './skill';

export const Cue = {
  exchange: 1 << 0, threat: 1 << 1, develop: 1 << 2, centre: 1 << 3,
  advance: 1 << 4, pawnMarch: 1 << 5, wall: 1 << 6, shelter: 1 << 7,
  check: 1 << 8, ring: 1 << 9, pin: 1 << 10, shot: 1 << 11,
  shove: 1 << 12, raid: 1 << 13, royalAttack: 1 << 14,
} as const;

type Style = Partial<Record<keyof typeof Cue, number>>;
const styles: Record<SkillName, Style> = {
  beginner: { exchange: 2, threat: 2, wall: -2 },
  casual: { develop: 2, centre: 2, threat: 1 },
  club: { check: 2, royalAttack: 2, pin: 1 },
  strong: {},
};
export const BOSS_STYLES = {
  'border-patrol': { develop: 2, exchange: 1, centre: 1 },
  'iron-vanguard': { wall: 2, shelter: 1 },
  'archer-volley': { shot: 2, threat: 2, pin: 1 },
  'ogre-phalanx': { shove: 2, exchange: 1, threat: 1 },
  'frost-warden': { pin: 2, centre: 2, threat: 1 },
  'flame-champion': { check: 2, threat: 2, advance: 1 },
  'sky-raider': { raid: 2, develop: 2, ring: 1 },
  'spirit-bastion': { shelter: 2, wall: 1, exchange: 1 },
  'mud-juggernaut': { pawnMarch: 2, shelter: 1 },
  'shadow-sovereign': { royalAttack: 2, ring: 2, pin: 1 },
} satisfies Record<BossArchetypeId, Style>;

export const STYLE_BANDS: Record<SkillName, number> = { beginner: 40, casual: 24, club: 12, strong: 8 };

export function stylePoints(features: number, skill: SkillName, archetype?: BossArchetypeId): number {
  const style: Style = archetype ? BOSS_STYLES[archetype] : styles[skill];
  let points = 0;
  for (const cue of Object.keys(style) as (keyof Style)[]) if (features & Cue[cue]) points += style[cue]!;
  return Math.max(-2, Math.min(2, points));
}

export const ORDINARY_BOT_SALT = 'ordinary';
export type BotSalt = string | readonly (string | number)[];
export interface BossPolicy { archetype: BossArchetypeId; salt: BotSalt }
export const battleSalt = (mode: GauntletMode, seed: string, index: number): BotSalt => [mode, seed, index];

export const isBotSkill = (skill: unknown): skill is SkillName =>
  typeof skill === 'string' && Object.hasOwn(FEEL_PROFILES, skill);
export const botSkill = (skill: string): SkillName => isBotSkill(skill) ? skill : 'casual';

export function botSeed(skill: SkillName, pos: Position, rules: Pick<Rules, 'kings' | 'hands'>,
  history: readonly number[], key: number, salt: BotSalt = ORDINARY_BOT_SALT, archetype?: BossArchetypeId): number {
  return fnv1a(JSON.stringify(['feel/v1', salt, skill, archetype ?? null, rules.kings, rules.hands, history, key, pos.ply, pos.turn]));
}

export function botSearchOptions(savedSkill: string, seed: number,
  limits: { timeMs?: number; maxDepth?: number; ply?: number } = {}, archetype?: BossArchetypeId): SearchOptions & { timeMs: number } {
  const skill = botSkill(savedSkill);
  const profile = FEEL_PROFILES[skill];
  const margin = skill === 'strong' && (limits.ply ?? Infinity) >= profile.openingPlies
    ? 0 : Math.max(profile.maxLoss, profile.slip > 0 ? profile.slipMax : 0);
  const depth = Math.min(limits.maxDepth ?? Infinity, profile.depthCap ?? Infinity);
  return {
    timeMs: Math.min(limits.timeMs ?? Infinity, profile.timeCapMs),
    maxDepth: depth === Infinity ? undefined : depth,
    candidates: Object.freeze({ k: 6, margin, skill, seed, archetype }),
  };
}

export function gameBotOptions(game: Game, skill: SkillName, timeMs?: number, boss?: BossPolicy): SearchOptions {
  const history = game.history.map(h => game.context.positionKey(h.pos));
  const seed = botSeed(skill, game.pos, game.rules, history, game.context.positionKey(game.pos), boss?.salt, boss?.archetype);
  return { ...botSearchOptions(skill, seed, { timeMs, ply: game.pos.ply }, boss?.archetype), history };
}

export function legalBotMove(game: Game, move: Move | null): Move | undefined {
  if (!move) return;
  const lan = game.context.toLan(game.pos, move);
  const matches = game.legal.filter(m => game.context.toLan(game.pos, m) === lan);
  return matches.length === 1 ? matches[0] : undefined;
}
