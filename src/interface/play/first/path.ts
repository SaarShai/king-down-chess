/**
 * The way of a new player: two exercises, the short battle, then full matches (KD-2026-12-23-FIRST-BATTLE).
 * No DOM and no storage: main.ts reads both and asks here.
 */
import type { Save } from '../../../screen/save';
import { BATTLES, BATTLE_LEVEL, battleAt, type Battle } from './battle';
import type { Level } from '../saved';

/** Exercises 1 and 2 open from Play. The third stays in Learn, with its number and its saved win. */
const OPENING = 2;
/** In a battle the enemy king keeps his crown until this turn of his: a checkmate is the better first ending. */
export const BATTLE_CROWN_FROM = 14;

/** What Play opens: an exercise by its index, the battle, or the match that Home shows. */
export function playOpens(newcomer: boolean, exercise: number | undefined): number | 'battle' | 'match' {
  if (!newcomer) return 'match';
  return exercise !== undefined && exercise < OPENING ? exercise : 'battle';
}
/** After this exercise the opening is over. */
export const endsOpening = (index: number) => index >= OPENING - 1;

/** The start of a saved game is its name, so a finished or a running battle is known without a replay. */
export const isBattle = (save: Pick<Save, 'back' | 'fen'> | null | undefined): boolean =>
  !!save && !save.back && BATTLES.some(battle => battle.fen === save.fen);

/** A battle has a level of its own, and the player's level stays in the save. */
export const levelIn = (game: Parameters<typeof battleAt>[0], own: Level): Level => battleAt(game) ? BATTLE_LEVEL : own;

/** The same battle until it is won, then the next one. */
export const battleAgain = (battle: Battle, won: boolean): Battle =>
  won ? BATTLES[(BATTLES.indexOf(battle) + 1) % BATTLES.length] : battle;

/** The answer of `crownOffer` for this match. */
export const crownTurn = (battle: Battle | undefined, turn: number | null): number | null =>
  battle && turn !== null && turn < BATTLE_CROWN_FROM ? null : turn;
