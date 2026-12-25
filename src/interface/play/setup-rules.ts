/**
 * The rules of the choices before a match: the kings of both seats, Powers and Cards. No page and no storage: each function
 * takes the seats and gives the next ones. Home (home-setup.ts) and New game (setup-table.ts) use the same rules.
 */
import { PLAIN_KINGS, type KingChoice } from '../../rules/rules';
import type { KingName, PowerName } from '../../rules/engine';
import { DEAL_CARDS } from '../../match/setup';
import { changeDraft, FAIR_BAND_CARDS, kingChoices, shownKing, type NewGameDraft } from './new-game';
import { hasCards, hasPowers, typeOfFlags } from './saved';
import { keepSeats } from './rival/setup';

export interface Seats {
  draft: NewGameDraft;
  /** The other seat is a friend, not the Bot. */
  friend: boolean;
  /** You have not chosen a king yet: your seat follows the colour. */
  plain: boolean;
  /** Nobody has chosen the king of the Bot. */
  botRandom: boolean;
  /** A chosen king turned Powers on: this king stood there before, and choosing him again turns Powers off. */
  poweredBy: { own: boolean; king: KingName; choice: KingChoice | null | undefined } | null;
}
export type Feature = 'powers' | 'cards';

/** Your side of the draft, or the other one. */
const sideOf = (draft: NewGameDraft, own: boolean) => own ? draft.player : draft.player ^ 1;
/** The king that stands on a seat now, also with Powers off. */
export const seatKing = (draft: NewGameDraft, own: boolean): KingName => draft.game.rules.kings[sideOf(draft, own)]?.king ?? PLAIN_KINGS[own ? 0 : 1];
/** False: this king has no power that can join cards, and Cards is on. */
export const canPlay = (draft: NewGameDraft, king: KingName): boolean => !hasCards(draft.setup) || kingChoices('both').some(choice => choice.king === king);
/** A change of the draft that keeps both seats legal. */
export const changeSeats = (seats: Seats, change: Parameters<typeof changeDraft>[1]): Seats =>
  ({ ...seats, draft: keepSeats(changeDraft(seats.draft, change), seats.friend, seats.plain, seats.botRandom) });

/** One rule for both seats. No switch changes alone: with Cards on, a king that cannot play with cards is refused (null). */
export function pickKing(seats: Seats, own: boolean, king: KingName, power?: PowerName): Seats | null {
  const { draft, poweredBy } = seats, key = own ? 'king' : 'opponentKing', cards = hasCards(draft.setup);
  if (!canPlay(draft, king)) return null;
  const chosen: Seats = { ...seats, ...own ? { plain: false } : { botRandom: false } };
  if (poweredBy?.own === own && king === poweredBy.king && !power)
    return changeSeats({ ...chosen, poweredBy: null }, { setup: typeOfFlags(false, cards), options: { ...draft.options, [key]: poweredBy.choice } });
  const legal = kingChoices(cards ? 'both' : 'powers').filter(choice => choice.king === king);
  if (!legal.length) return null;
  return changeSeats({ ...chosen, poweredBy: hasPowers(draft.setup) ? poweredBy : { own, king: seatKing(draft, own), choice: draft.options[key] } },
    { setup: typeOfFlags(true, cards), options: { ...draft.options, [key]: legal.find(choice => choice.power === power) ?? legal[0] } });
}

/** Turn Powers, Cards or both on or off. `stamp`: your king is new on his seat. `deal`: the four cards are new.
 *  `pool`: every card can be dealt (?custom=1), else the fair ones. */
export function setFeatures(seats: Seats, names: readonly Feature[], on: boolean, pool = false): { seats: Seats; stamp: KingName | null; deal: boolean } {
  const { draft } = seats, powers = names.includes('powers'), cards = names.includes('cards'), before = shownKing(draft.setup, draft.options.king);
  const next = changeSeats(powers ? { ...seats, poweredBy: null } : seats, {
    options: cards && on ? { ...draft.options, cardPool: pool ? DEAL_CARDS : FAIR_BAND_CARDS } : draft.options,
    setup: typeOfFlags(powers ? on : hasPowers(draft.setup), cards ? on : hasCards(draft.setup)),
  });
  if (!on) return { seats: next, stamp: null, deal: false };
  const after = next.draft.game.rules.kings[next.draft.player] ?? shownKing(next.draft.setup, next.draft.options.king);
  const changed = powers || hasPowers(next.draft.setup) && (before.king !== after.king || before.power !== after.power);
  return { seats: next, stamp: changed ? after.king : null, deal: cards };
}
