/**
 * The way of a new player: two exercises, one short battle, then full matches (KD-2026-12-27-FIRST-MATCH).
 * No DOM and no storage: main.ts reads both and asks here.
 */
import { SHIPPED_VALUES } from '../../../ai/piece-values';
import type { Game } from '../../../game';
import { colorOf, typeOf, type Position } from '../../../rules/engine';
import type { Save } from '../../../screen/save';
import { gameType, playerOf, type Stored } from '../saved';
import { BATTLE_LEVEL, BATTLE_SIDE, KINGS_LIGHT, battleAt, battleOf, type Battle } from './battle';
import type { Level } from '../saved';

/** Exercises 1 and 2 open from Play. The third stays in Learn, with its number and its saved win. */
const OPENING = 2;
/** In a battle the enemy king keeps his crown until this turn of his: a checkmate is the better first ending. */
export const BATTLE_CROWN_FROM = 14;

/** What Play opens: an exercise by its index, a battle, or the match that Home shows. */
export function playOpens(newcomer: boolean, exercise: number | undefined): number | 'battle' | 'match' {
  if (!newcomer) return 'match';
  return exercise !== undefined && exercise < OPENING ? exercise : 'battle';
}
/** After this exercise the opening is over. */
export const endsOpening = (index: number) => index >= OPENING - 1;

/** The start of a saved game is its name, so a finished or a running battle is known without a replay. */
export const isBattle = (save: Pick<Save, 'back' | 'fen'> | null | undefined): boolean =>
  !!save && !save.back && !!battleOf(save.fen);

/** A battle has a level of its own, and the player's level stays in the save. */
export const levelIn = (game: Parameters<typeof battleAt>[0], own: Level): Level => battleAt(game) ? BATTLE_LEVEL : own;

/**
 * The two kings that a new player has met, for his first whole army: from a legacy save with powers, also when another battle came
 * after it (`told`), and while that army waits for his first turn. Any other save gives none: it can hold the kings of an
 * older match, of the other side, or kings that this page cannot name.
 */
export function metKings({ kind, save }: Pick<Stored, 'kind' | 'save'>, told: boolean): Battle['kings'] {
  if (!save || kind === 'kept') return undefined;
  if (isBattle(save)) return battleOf(save.fen)!.kings ?? (told ? KINGS_LIGHT.kings : undefined);
  const [mine, his] = kind === 'empty' && playerOf(save) === BATTLE_SIDE && save.rules && gameType(save.rules) === 'powers' ? save.rules.kings : [];
  return mine && his ? [mine, his] : undefined;
}
function lead(pos: Position): number {
  let sum = 0;
  for (const code of pos.board) if (code) sum += (colorOf(code) === BATTLE_SIDE ? 1 : -1) * (SHIPPED_VALUES[typeOf(code)] ?? 0);
  return sum;
}
/** Offer a new attempt after the player loses the material lead on successive turns. */
export function battleLost(game: Pick<Game, 'backRank' | 'history' | 'pos'>): boolean {
  if (game.pos.turn !== BATTLE_SIDE || !battleAt(game)) return false;
  const turns = [...game.history.map(step => step.pos), game.pos].filter(pos => pos.turn === BATTLE_SIDE).slice(-2);
  return turns.length === 2 && turns.every(pos => lead(pos) <= 0);
}

/** The answer of `crownOffer` for this match. */
export const crownTurn = (battle: Battle | undefined, turn: number | null): number | null =>
  battle && turn !== null && turn < BATTLE_CROWN_FROM ? null : turn;
