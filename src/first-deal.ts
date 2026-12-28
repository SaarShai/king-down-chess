/** Seed 83 of the draw in force. The first game keeps this army if the pool changes. */
export const FIRST_DEAL = 'QRNAKBBS';

/** Who comes for the piece of a film finds it in the first full match. The Archer, the Beast and the Knight stand in FIRST_DEAL already. */
const FILM_DEALS = new Map([['guard', 'QRNGKABS'], ['paladin', 'QRLAKBBS'], ['ogre', 'QROAKBBS'], ['maester', 'QRMAKBBS']]), FILM_KEY = 'kingdown.film-piece';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
/** A link opened the scene of this piece (/guard). The last link counts. */
export function noteFilm(piece: string, store = local()): void { try { store?.setItem(FILM_KEY, piece); } catch { /* The first match has its usual lineup. */ } }
export function firstDeal(store = local()): string { try { return FILM_DEALS.get(store?.getItem(FILM_KEY) ?? '') ?? FIRST_DEAL; } catch { return FIRST_DEAL; } }

// The four other first lineups have the same Bot in a pieces-only game.
const firstLineups = new Set([FIRST_DEAL, ...FILM_DEALS.values()]);
export const isFirstDeal = (back: string): boolean => firstLineups.has(back);

/** Start-up stores an empty game before Start; only a move or the deal key ends the first visit. */
export const isFirstVisit = (dealt: boolean, moves: number): boolean => !dealt && moves === 0;
