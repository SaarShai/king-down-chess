/**
 * The player's progress on this device: the finished games, the first use of Powers and Cards, the first game played
 * with Powers or Cards, and the answer to the old "Try Powers + Cards" offer. New Game folds Powers and Cards into "More"
 * until the player knows them; the result card offers one new thing at a time: king powers, then cards. No DOM.
 */
import { MATCHES_KEY } from '../../account/local';
import { FIRST_DEAL } from '../../first-deal';
import type { Rules } from '../../rules/rules';
import { isRetry, hasCards, hasPowers, type GameType, type Level } from './saved';

export const PROGRESS_KEY = 'kingdown.progress';
/** The result card offers king powers for this many finished games, and cards for this many. */
export const NUDGE_GAMES = 5, CARD_GAMES = 10;
/** A lost game gives the next puzzle first for this many finished games. Then a player who only loses meets king powers too. */
export const PUZZLE_GAMES = 3;
/** An offer that the player leaves alone comes on three cards, and then rests for ten finished games. */
export const OFFER_CARDS = 3, OFFER_REST = 10;
const comesBack = (games: number) => games >= 0 && games % (OFFER_CARDS + OFFER_REST) < OFFER_CARDS;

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
const SECOND_TRY = 'kingdown.second-try';
/** Older browsers stored the opening moves of a retry separately. New retries carry their flag in the save. */
export const noteSecondTry = (moves: readonly string[] | undefined, store = local()) => {
  try { store?.setItem(SECOND_TRY, moves?.join(' ') ?? ''); } catch { /* It counts then. */ }
};
export function secondTry(history: readonly { lan: string }[], store = local()): boolean {
  if (isRetry(history)) return true;
  let moves = ''; try { moves = store?.getItem(SECOND_TRY) ?? ''; } catch { /* It counts then. */ }
  return !!moves && `${history.map(({ lan }) => lan).join(' ')} `.startsWith(`${moves} `);
}
/** Record the game type of a match that starts. */
export const noteSetup = (setup: GameType, store = local()) => {
  if (!withPowersOrCards(setup)) return;
  save(p => ({ ...p, powers: p.powers || hasPowers(setup), cards: p.cards || hasCards(setup) }), store);
};

/**
 * "Try king powers" on the result card: in the first 5 finished games (`games` counts the game of this card), when that
 * game had no Powers and no Cards and no game had them before. Then it rests and comes back. The match that starts ends
 * it, not the press.
 */
export const showNudge = (p: Progress, setup: GameType): boolean =>
  !p.tried && !p.hasPlayedPowersOrCards && (p.games <= NUDGE_GAMES || comesBack(p.games - NUDGE_GAMES - OFFER_REST - 1)) && !withPowersOrCards(setup);
/** "Try cards", after a finished game with Powers alone, until a game with Cards starts. `met`: the first game with Powers can come late. */
export const showCards = (p: Progress, setup: GameType, met?: number): boolean =>
  !p.tried && !p.cards && (p.games <= CARD_GAMES || met !== undefined && comesBack(p.games - met)) && setup === 'powers';
/** The offer beside Review game. After the first losses, the next puzzle comes first until the first act of Learn is solved. */
export const resultOffer = (p: Progress, setup: GameType, lost: boolean, firstActOpen: () => boolean, met?: number): 'puzzle' | 'powers' | 'cards' | undefined =>
  showCards(p, setup, met) ? 'cards' : !showNudge(p, setup) ? undefined : lost && p.games <= PUZZLE_GAMES && firstActOpen() ? 'puzzle' : 'powers';

/** The next Bot level, on the card of the second win in a row. */
const OFFERS_KEY = 'kingdown.offers', LEVEL_WINS = 2, UP: Partial<Record<Level, Level>> = { casual: 'clever', clever: 'club' };
interface Offers {
  level?: Level;
  /** Wins in a row at this level, the cards that had the next level since its last rest, and the games that it still rests. */
  wins: number; cards: number; rest: number;
  /** The finished games at the first one with Powers. */
  met?: number;
  /** The offer on the last card. */
  last?: 'level' | ReturnType<typeof resultOffer>;
}
function readOffers(store = local()): Offers {
  let v: Partial<Record<keyof Offers, unknown>> = {};
  try { v = JSON.parse(store?.getItem(OFFERS_KEY) ?? 'null') ?? {}; } catch { /* No offers yet. */ }
  const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
  return { level: v.level as Level, wins: count(v.wins), cards: count(v.cards), rest: count(v.rest), met: count(v.met) || undefined, last: v.last as Offers['last'] };
}
/**
 * A Bot game at `level` ended: choose what its card offers. Call it once, after `countGame`. After two wins in a row the
 * next level and the offer of powers or cards take turns, so a new thing has the first card. `hidden`: this card shows no offer.
 */
export function countOffer(level: Level, won: boolean, setup: GameType, store = local(), hidden = false): void {
  const p = loadProgress(store, ''), was = readOffers(store), same = was.level === level;
  const now: Offers = { ...was, level, wins: won ? (same ? was.wins : 0) + 1 : 0, cards: same ? was.cards : 0, rest: same ? was.rest : 0 };
  if (hasPowers(setup)) now.met ??= p.games;
  now.last = resultOffer(p, setup, false, () => false, now.met);
  if (now.rest) now.rest--;
  else if (!hidden && UP[level] && now.wins >= LEVEL_WINS && (!now.last || now.last === was.last)) {
    now.last = 'level';
    if (++now.cards === OFFER_CARDS) { now.cards = 0; now.rest = OFFER_REST; }
  }
  try { store?.setItem(OFFERS_KEY, JSON.stringify(now)); } catch { /* No next level on the card. */ }
}
/** The next level that the card of the last Bot game offers, also after a reload. */
export const offeredLevel = (level: Level, store = local()): Level | undefined => {
  const offers = readOffers(store);
  return offers.last === 'level' && offers.level === level ? UP[level] : undefined;
};
export const metPowers = (store = local()) => readOffers(store).met;

const NEWS_KEY = 'kingdown.match-news';
export type News = 'powers' | 'cards' | 'touch';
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
  // The second battle told the powers (first/battle.ts): the whole army right after it does not call them new again. After a match without them, they are.
  const battle = open === '' && !p.hasPlayedPowersOrCards;
  const news = hasPowers(setup) && !p.hasPlayedPowersOrCards && !(battle && !p.games) ? 'powers' : hasCards(setup) && (open === 'cards' || !p.cards) ? 'cards' : hasPowers(setup) && open === 'powers' ? 'powers' : undefined;
  if (!news || p.tried || told.has(news) && !battle) return undefined;
  try { store?.setItem(NEWS_KEY, news); } catch { /* This visit remembers it. */ }
  return news;
}
/** The second battle told the powers, and no match had them yet. */
export function powersMet(store = local()): boolean {
  try { return store?.getItem(NEWS_KEY) === '' && !loadProgress(store, '').hasPlayedPowersOrCards; } catch { return false; }
}
export function newsTold(news: News, store = local()): void {
  told.add(news);
  try { if (news === 'touch') store?.setItem(TOUCH_KEY, '1'); else store?.setItem(NEWS_KEY, ''); } catch { /* This visit remembers it. */ }
}

const TOUCH_KEY = 'kingdown.touch-news';
/**
 * Death Touch lost its second square after the launch (rules/editions.ts, edition 2). The first new match with it says so, to a
 * player who has a finished match with the longer reach on this device. It stays news until their first turn, as above.
 */
export function touchNews(rules: Pick<Rules, 'kings' | 'deathTouchReach'>, store = local()): News | undefined {
  const touch = (kings: Rules['kings'] | undefined) => !!kings?.some(king => king?.power === 'DeathTouch');
  if (rules.deathTouchReach || !touch(rules.kings) || told.has('touch')) return undefined;
  try {
    if (store?.getItem(TOUCH_KEY)) return undefined;
    const past = (JSON.parse(store?.getItem(MATCHES_KEY) ?? 'null') as { matches?: { save?: { rules?: Rules } }[] } | null)?.matches ?? [];
    return past.some(({ save }) => save?.rules?.deathTouchReach && touch(save.rules.kings)) ? 'touch' : undefined;
  } catch { return undefined; }
}

const ARMY_KEY = 'kingdown.drawn-army';
let armyTold = false;
/** The first match deals the army that Home teaches, and the next ones draw. True once, for the first drawn army of a player. */
export function newArmyIsNews(draft: { back: string; fen?: string; options: { arrangement?: string; lineup?: unknown } }, store = local()): boolean {
  if (armyTold || draft.fen || draft.options.lineup || draft.back === FIRST_DEAL || draft.options.arrangement === 'manual') return false;
  armyTold = true;
  try { if (store?.getItem(ARMY_KEY)) return false; store?.setItem(ARMY_KEY, '1'); } catch { /* This visit remembers it. */ }
  return true;
}
