/**
 * The player's progress on this device: the finished games, the first use of Powers and Cards, the first game played
 * with Powers or Cards, and the answer to the "Try Powers + Cards" offer. New Game folds Powers and Cards into "More"
 * until the player knows them; the result card offers both for the first 5 games. No DOM.
 */
import { FIRST_DEAL } from '../../first-deal';
import { hasCards, hasPowers, type GameType } from './saved';

export const PROGRESS_KEY = 'kingdown.progress';
/** The result card offers Powers + Cards for this many finished games. */
export const NUDGE_GAMES = 5;

export interface Progress {
  /** Finished games: solo and online. */
  games: number;
  /** The player turned Powers on one time or more. */
  powers: boolean;
  cards: boolean;
  /** The player pressed "Try Powers + Cards". The offer does not come back. */
  tried: boolean;
  /** A game with Powers or Cards started or finished one time or more. The offer does not come back. */
  hasPlayedPowersOrCards: boolean;
}
export const NO_PROGRESS: Readonly<Progress> = Object.freeze({ games: 0, powers: false, cards: false, tried: false, hasPlayedPowersOrCards: false });

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };

export function readProgress(value: unknown): Progress {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof Progress, unknown>>;
  const games = typeof v.games === 'number' && Number.isFinite(v.games) ? Math.max(0, Math.floor(v.games)) : 0;
  return { games, powers: v.powers === true, cards: v.cards === true, tried: v.tried === true, hasPlayedPowersOrCards: v.hasPlayedPowersOrCards === true };
}
/**
 * The stored progress. QA: ?games=N reads N finished games, no first use and no game with Powers or Cards; ?tried=1
 * reads a pressed offer.
 * The URL value changes only what this page shows; it writes nothing.
 */
export function loadProgress(store = local(), search = globalThis.location?.search ?? ''): Progress {
  let saved = NO_PROGRESS as Progress;
  try { saved = readProgress(JSON.parse(store?.getItem(PROGRESS_KEY) ?? 'null')); } catch { /* No progress. */ }
  const params = new URLSearchParams(search), games = params.get('games'), tried = params.get('tried');
  if (games !== null && /^\d+$/.test(games)) saved = { ...saved, games: Number(games), powers: false, cards: false, hasPlayedPowersOrCards: false };
  if (tried !== null) saved = { ...saved, tried: tried === '1' };
  return saved;
}
function save(change: (p: Progress) => Progress, store = local()): Progress {
  let now = NO_PROGRESS as Progress;
  try { now = readProgress(JSON.parse(store?.getItem(PROGRESS_KEY) ?? 'null')); } catch { /* Start again. */ }
  now = change(now);
  try { store?.setItem(PROGRESS_KEY, JSON.stringify(now)); } catch { /* The progress stays on this page only. */ }
  return now;
}
const withPowersOrCards = (setup: GameType) => hasPowers(setup) || hasCards(setup);
/** Count a finished game. A game with Powers or Cards also ends the offer. */
export const countGame = (setup: GameType, store = local()) =>
  save(p => ({ ...p, games: p.games + 1, hasPlayedPowersOrCards: p.hasPlayedPowersOrCards || withPowersOrCards(setup) }), store);
/** Record the start of a game. A game with Powers or Cards ends the offer. */
export const notePlayed = (setup: GameType, store = local()) => {
  if (withPowersOrCards(setup)) save(p => ({ ...p, hasPlayedPowersOrCards: true }), store);
};
/** Record a game type that the player turns on. */
export const noteSetup = (setup: GameType, store = local()) => {
  if (!withPowersOrCards(setup)) return;
  save(p => ({ ...p, powers: p.powers || hasPowers(setup), cards: p.cards || hasCards(setup) }), store);
};
export const markTried = (store = local()) => save(p => ({ ...p, tried: true }), store);

/**
 * The New Game features inside "More". 0 games: Powers and Cards. After 1 game, or after Powers is on one time: Powers
 * comes out. After 2 games, or after Cards is on one time: Cards comes out too, and "More" goes. A feature that is on
 * now is always out.
 */
export function folded(p: Progress, setup: GameType): ('powers' | 'cards')[] {
  const out = { powers: p.games >= 1 || p.powers || hasPowers(setup), cards: p.games >= 2 || p.cards || hasCards(setup) };
  return (['powers', 'cards'] as const).filter(name => !out[name]);
}
/**
 * "Try Powers + Cards" on the result card: in the first 5 finished games (`games` counts the game of this card), when
 * that game had no Powers and no Cards and no game had them before, until the player presses it one time.
 */
export const showNudge = (p: Progress, setup: GameType): boolean =>
  !p.tried && !p.hasPlayedPowersOrCards && p.games <= NUDGE_GAMES && !withPowersOrCards(setup);
/** The offer beside Review game. After a loss, the next puzzle comes first until the first act of Learn is solved. */
export const resultOffer = (p: Progress, setup: GameType, lost: boolean, firstActOpen: () => boolean): 'puzzle' | 'powers' | undefined =>
  !showNudge(p, setup) ? undefined : lost && firstActOpen() ? 'puzzle' : 'powers';

const ARMY_KEY = 'kingdown.drawn-army';
let armyTold = false;
/** The first match deals the army that Home teaches, and the next ones draw. True once, for the first drawn army of a player. */
export function newArmyIsNews(draft: { back: string; fen?: string; options: { arrangement?: string } }, store = local()): boolean {
  if (armyTold || draft.fen || draft.back === FIRST_DEAL || draft.options.arrangement === 'manual') return false;
  armyTold = true;
  try { if (store?.getItem(ARMY_KEY)) return false; store?.setItem(ARMY_KEY, '1'); } catch { /* This visit remembers it. */ }
  return true;
}
