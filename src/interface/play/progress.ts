/**
 * The player's progress on this device: the finished games, the first use of Powers and Cards, the first game played
 * with Powers or Cards, and the answer to the old "Try Powers + Cards" offer. New Game folds Powers and Cards into "More"
 * until the player knows them; the result card offers one new thing at a time: king powers, then cards. No DOM.
 */
import { FIRST_DEAL } from '../../first-deal';
import { hasCards, hasPowers, type GameType } from './saved';

export const PROGRESS_KEY = 'kingdown.progress';
/** The result card offers king powers for this many finished games, and cards for this many. */
export const NUDGE_GAMES = 5, CARD_GAMES = 10;
/** A lost game gives the next puzzle first for this many finished games. Then a player who only loses meets king powers too. */
export const PUZZLE_GAMES = 3;

export interface Progress {
  /** Finished games: solo and online. A short battle does not count. */
  games: number;
  /** A game with Powers started or finished one time or more. A look at the switch in New Game does not count. */
  powers: boolean;
  cards: boolean;
  /** The player pressed "Try Powers + Cards" in an older version. No offer comes back. Nothing writes this mark now. */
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
/** Count a finished game, also one with a friend. A game with Powers or Cards ends the offers of what it had. */
export const countGame = (setup: GameType, store = local()) =>
  save(p => ({ ...p, games: p.games + 1, powers: p.powers || hasPowers(setup), cards: p.cards || hasCards(setup), hasPlayedPowersOrCards: p.hasPlayedPowersOrCards || withPowersOrCards(setup) }), store);
/** Record the start of a game. A game with Powers or Cards ends the offer. */
export const notePlayed = (setup: GameType, store = local()) => {
  if (withPowersOrCards(setup)) save(p => ({ ...p, hasPlayedPowersOrCards: true }), store);
};
/** Record the game type of a match that starts. */
export const noteSetup = (setup: GameType, store = local()) => {
  if (!withPowersOrCards(setup)) return;
  save(p => ({ ...p, powers: p.powers || hasPowers(setup), cards: p.cards || hasCards(setup) }), store);
};

/**
 * The New Game features inside "More". 0 games: Powers and Cards. After 1 game, or after a match with Powers: Powers
 * comes out. After 2 games, or after a match with Cards: Cards comes out too, and "More" goes. A feature that is on
 * now is always out.
 */
export function folded(p: Progress, setup: GameType): ('powers' | 'cards')[] {
  const out = { powers: p.games >= 1 || p.powers || hasPowers(setup), cards: p.games >= 2 || p.cards || hasCards(setup) };
  return (['powers', 'cards'] as const).filter(name => !out[name]);
}
/**
 * "Try king powers" on the result card: in the first 5 finished games (`games` counts the game of this card), when that
 * game had no Powers and no Cards and no game had them before. The match that starts ends it, not the press.
 */
export const showNudge = (p: Progress, setup: GameType): boolean =>
  !p.tried && !p.hasPlayedPowersOrCards && p.games <= NUDGE_GAMES && !withPowersOrCards(setup);
/** "Try cards", after a finished game with Powers alone, until a game with Cards starts. */
export const showCards = (p: Progress, setup: GameType): boolean =>
  !p.tried && !p.cards && p.games <= CARD_GAMES && setup === 'powers';
/** The offer beside Review game. After the first losses, the next puzzle comes first until the first act of Learn is solved. */
export const resultOffer = (p: Progress, setup: GameType, lost: boolean, firstActOpen: () => boolean): 'puzzle' | 'powers' | 'cards' | undefined =>
  showCards(p, setup) ? 'cards' : !showNudge(p, setup) ? undefined : lost && p.games <= PUZZLE_GAMES && firstActOpen() ? 'puzzle' : 'powers';

const NEWS_KEY = 'kingdown.match-news';
export type News = 'powers' | 'cards';
const told = new Set<News>();
/**
 * What the first line of this match calls new: king powers in the first match that has them, cards in the first match
 * with cards. Ask before `noteSetup` and `notePlayed`. It stays new until the player has made a turn (`newsTold`): a
 * match that is left before that, or a reload, does not use it up.
 */
export function matchNews(setup: GameType, store = local()): News | undefined {
  const p = loadProgress(store, '');
  let open: string | null | undefined;
  try { open = store?.getItem(NEWS_KEY); } catch { /* This visit remembers it. */ }
  // Cards are the news after a powers match that ended before the player's first turn.
  const news = hasPowers(setup) && !p.hasPlayedPowersOrCards ? 'powers' : hasCards(setup) && (open === 'cards' || !p.cards) ? 'cards' : hasPowers(setup) && open === 'powers' ? 'powers' : undefined;
  if (!news || p.tried || told.has(news)) return undefined;
  try { store?.setItem(NEWS_KEY, news); } catch { /* This visit remembers it. */ }
  return news;
}
export function newsTold(news: News, store = local()): void {
  told.add(news);
  try { store?.setItem(NEWS_KEY, ''); } catch { /* This visit remembers it. */ }
}

const ARMY_KEY = 'kingdown.drawn-army';
let armyTold = false;
/** The first match deals the army that Home teaches, and the next ones draw. True once, for the first drawn army of a player. */
export function newArmyIsNews(draft: { back: string; fen?: string; options: { arrangement?: string } }, store = local()): boolean {
  if (armyTold || draft.fen || draft.back === FIRST_DEAL || draft.options.arrangement === 'manual') return false;
  armyTold = true;
  try { if (store?.getItem(ARMY_KEY)) return false; store?.setItem(ARMY_KEY, '1'); } catch { /* This visit remembers it. */ }
  return true;
}
