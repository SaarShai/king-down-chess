import type { SkillName } from '../ai/skill';
import { Game, type Side } from '../game';
import type { Pace } from '../render/PaintedView';
import type { Color, Rules } from '../rules/engine';
import { recordedRules } from '../rules/recorded';
import { canWriteLocal, localAccess } from '../account/local';

/**
 * account/sync.ts splits these fields into settings and the saved game. Recovery stays local. Write
 * a new setting only when it is not at its default. Then an old save keeps its JSON. If not, the first
 * save after an update counts as a settings change, and it wins over newer settings in the account.
 */
export interface Save {
  daily?: string | null; back: string; fen: string; moves: string[]; white: Side; black: Side; skill?: SkillName; coords: boolean; resigned: Color | null; rules?: Rules; sound?: boolean; queen?: boolean; pace?: Pace; link?: Color | null; threats?: boolean; labels?: true;
  /** The last plies of `moves` that are staged, not handed over (web-redesign spec §4.8); written only when more than 0. */
  staged?: number;
  /** The game's time travels with its data. Missing means unknown, older than the cloud. */
  gameAt?: number;
  /** Local recovery source time. Store it with the accepted game; never send it to the account. */
  recovery?: number;
  /** Facts for the Daylight result. Old and online saves can omit them. */
  summary?: { moves: number; captures: number; playedMs: number };
  /** Speed Play: the player's clock of a solo game (play/solo-clock.ts). Local only; it is not part of the game identity or of the account copy. */
  clock?: { initialMs: number; incrementMs: number; leftMs: number; started: boolean };
  /** The Bot turn on which its king last held out his crown (play/yield.ts); `open`: the player has not answered. Local only, as the clock. */
  crown?: { at: number; open?: true };
  /** The Bot switches that this match began with (play/bot-switch.ts). Missing: a match from before them. It goes to the account with its game. */
  bot?: readonly string[];
  /** The edition of the game that dealt this match (rules/editions.ts). Missing: a match from before the numbers. It goes to the account with its game. */
  edition?: number;
  /** An unscored try from a turn of a finished match. */
  retry?: true;
  /** The open captures of a Beast on the last step: his square, then each square he captured. Local only, as the clock. */
  chain?: readonly number[];
  /** The mark of a match that the account keeps (account/recording-stamp.ts). Local only, as the clock. */
  archive?: import('../account/recording-stamp').Stamp;
}
/**
 * The fields of `Save` that are settings; the rest is the saved game. account/sync.ts keeps its own copy
 * (an import from here would add a shared chunk to the build); save.test.ts holds the two lists equal.
 */
export const SETTINGS = ['skill', 'coords', 'sound', 'queen', 'pace', 'threats', 'labels'] as const satisfies readonly (keyof Save)[];

/** The autosave's localStorage key (account/sync.ts reads it there too). */
export const SAVE_KEY = 'kingdown.save';

/** Unreadable data includes the raw text for a later replacement check. */
export interface SaveRead { save: Save | null; unreadable: boolean; raw?: string; partial?: true; failed?: true }

/** Compare only game fields; settings and JSON key order can change without changing the game. */
export function gameJSON(s: Save | null): string {
  const game: Partial<Save> | null = s ? { ...s } : null;
  if (game) { for (const k of SETTINGS) delete game[k]; delete game.recovery; delete game.gameAt; delete game.summary; delete game.clock; delete game.crown; delete game.bot; delete game.edition; delete game.chain; delete game.archive; }
  return JSON.stringify(game, (_k, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
}

/** Missing data is different from data that this page must preserve until the player replaces it. */
export function readSave(): SaveRead {
  let raw: string | null;
  try {
    localAccess(localStorage);
    raw = localStorage.getItem(SAVE_KEY);
    if (!canWriteLocal(localStorage)) return { save: null, unreadable: true };
  }
  catch { return { save: null, unreadable: false, failed: true }; } // Storage can be unavailable while local practice still works.
  if (raw === null) return { save: null, unreadable: false };
  try {
    const s = JSON.parse(raw);
    return { save: s, unreadable: false, ...(replayCount(raw, s) < s.moves.length && { partial: true as const, raw }) };
  } catch { return { save: null, unreadable: true, raw }; }
}

/** The replay of the last stored text that `readSave` read. `start` is its back rank, FEN and rules. No caller gets this game, so no caller can change it. */
let replayed: { raw: string; start: string; game: Game } | undefined;
/**
 * The number of stored moves that replay. The same text gives the same number with no second replay. A text
 * with the same start and other last moves (a step, an Undo, a reply) continues from the moves in common, so
 * a write costs the moves that changed, not the whole game. The result is that of `savedGame`, faults included.
 */
function replayCount(raw: string, value: unknown): number {
  if (replayed?.raw === raw) return replayed.game.history.length;
  const s = checkedSave(value), start = JSON.stringify([s.back, s.fen, s.rules]), prior = replayed;
  replayed = undefined; // a fault below leaves no half-played game behind
  let game: Game;
  if (prior?.start === start) {
    game = prior.game;
    let same = 0;
    while (same < game.history.length && game.history[same].lan === s.moves[same]) same++;
    while (game.history.length > same) game.undo();
    game.playLan(s.moves.slice(same), 'recorded');
  } else game = savedGame(s);
  replayed = { raw, start, game };
  return game.history.length;
}

/**
 * The settings fields of stored data whose game cannot replay (readSave's `unreadable`), or null when the data
 * is not a JSON object. The page still honours them (Animations Off, sound); it writes nothing.
 */
export function storedSettings(): Partial<Pick<Save, (typeof SETTINGS)[number]>> | null {
  try {
    if (!canWriteLocal(localStorage)) return null;
    const s: unknown = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    return s && typeof s === 'object' && !Array.isArray(s) ? Object.fromEntries(SETTINGS.filter(k => k in s).map(k => [k, (s as Save)[k]])) : null;
  } catch { return null; }
}

/** The fields that a replay reads have the types of a save; if not, the data is unreadable. */
function checkedSave(value: unknown): Save {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unreadable saved game');
  const s = value as Save;
  if (!Array.isArray(s.moves) || s.moves.some(move => typeof move !== 'string') || typeof s.back !== 'string' || typeof s.fen !== 'string') throw new Error('Unreadable saved game');
  if (s.rules !== undefined && (!s.rules || typeof s.rules !== 'object' || Array.isArray(s.rules))) throw new Error('Unreadable saved rules');
  return s;
}

// Move one has no prefix. Keep the retry flag on this history, even when another tab starts a game.
const retries = new WeakSet<readonly { lan: string }[]>();
export const markRetry = (history: readonly { lan: string }[]) => { retries.add(history); };
export const isRetry = (history: readonly { lan: string }[]) => retries.has(history);

/** Build the legal part in a separate game. Its history length is the replay count. */
export function savedGame(value: unknown): Game {
  const s = checkedSave(value);
  const game = new Game(s.back || undefined, recordedRules(s.rules));
  if (!s.back) game.load(game.context.fromFen(s.fen));
  game.playLan(s.moves, 'recorded');
  if (s.retry === true) markRetry(game.history);
  return game;
}

/** Writes the autosave; false means the caller must keep its unsaved-data notice. */
export function writeSave(s: Save): boolean {
  try {
    if (!canWriteLocal(localStorage)) return false;
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
    return true;
  } catch { return false; }
}
