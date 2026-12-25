/**
 * The Bot switches of a match (KD-2026-12-24-BEGINNER-BOT). Each one is a change for a beginner that bot-match.ts plays.
 * A match keeps the switches that it began with, in its save (`Save.bot`), so a match that is open when the page changes
 * goes on with the Bot that it has. A switch therefore never changes its meaning: a new tuning is a new switch.
 */
import type { Game } from '../../game';

const KNOWN = ['battle', 'easy', 'hold'] as const;
export type BotSwitch = (typeof KNOWN)[number];
/** On in every new match, and on in every new short battle. Take a name out of its list to switch that change off. */
export const MATCH_NOW: readonly BotSwitch[] = Object.freeze(['easy']); // `hold` stays off: players notice the cards that he never plays (docs/gameplay/DECISIONS.md)
export const BATTLE_NOW: readonly BotSwitch[] = Object.freeze(['battle']);

const kept = new WeakMap<Game, readonly BotSwitch[]>();
/** The switches of this match. None: the Bot of the matches before them. */
export const botOf = (game: Game): readonly BotSwitch[] => kept.get(game) ?? [];
/** A new match takes the switches that are on now. */
export const beginBot = (game: Game, battle: boolean): void => { kept.set(game, battle ? BATTLE_NOW : MATCH_NOW); };
/** A saved match brings its own. A name that this page does not know is left out. */
export const keepBot = (game: Game, saved: unknown): void => { kept.set(game, KNOWN.filter(name => Array.isArray(saved) && saved.includes(name))); };
