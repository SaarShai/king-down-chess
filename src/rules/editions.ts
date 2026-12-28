import type { Game } from '../game';
import { readingOf, type PowerReading } from './readings';
import type { CardName, PowerName } from './engine';

/**
 * THE EDITIONS OF KING DOWN: each time that the moves, the outcomes or the deal of a new match change, the game gets the
 * next number here. A match, a save and a replay keep the number of their deal. `revisions`: the powers and cards whose
 * effect is not the first one, by their permanent ID; a new name or a new picture changes no number. A change of the Bot
 * is not an edition (bot-switch.ts). Numbers and revisions only go up, and an edition that went out never changes.
 */
export interface Edition { readonly reading: PowerReading; readonly revisions: Readonly<Partial<Record<`power/${PowerName}` | `card/${CardName}`, number>>> }
export const EDITIONS = {
  1: { reading: 'wall', revisions: {} }, // the launch, 27 December 2026
  2: { reading: 'near', revisions: { 'power/DeathTouch': 2 } }, // the first update: Death Touch reaches 1 square (KD-2026-12-27-NEAR)
} as const satisfies Record<number, Edition>;
export type EditionNumber = keyof typeof EDITIONS;
export const TODAYS_EDITION: EditionNumber = 2;

const dealt = new WeakMap<Game, number | undefined>();
/** A new match takes the edition of today. */
export const beginEdition = (game: Game): void => { dealt.set(game, TODAYS_EDITION); };
/** A saved match brings its own, also one from a later page. A save from before the numbers has none and gets none. */
export const keepEdition = (game: Game, saved: unknown): void => { dealt.set(game, typeof saved === 'number' && Number.isSafeInteger(saved) && saved > 0 ? saved : undefined); };
/** The number that was written down at the deal. */
export const editionOf = (game: Game): number | undefined => dealt.get(game);
/** The edition of a match without a number, from its power rules. Undefined: before the launch, or no powers to tell it by. */
export function likelyEdition(rules: Game['rules']): EditionNumber | undefined {
  const reading = readingOf(rules);
  return (Object.keys(EDITIONS).map(Number) as EditionNumber[]).find(n => EDITIONS[n].reading === reading);
}
