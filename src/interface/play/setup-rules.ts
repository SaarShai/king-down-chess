/**
 * The rules of the choices before a match: the kings of both seats, Powers and Cards. No page and no storage: each function
 * takes the seats and gives the next ones. Home (home-setup.ts) and New game (setup-table.ts) use the same rules.
 */
import { PLAIN_KINGS, type KingChoice } from '../../rules/rules';
import { KINGS, type KingName, type PowerName } from '../../rules/engine';
import { DEAL_CARDS } from '../../match/setup';
import { changeDraft, FAIR_BAND_CARDS, kingChoices, mvpOptions, shownKing, type NewGameDraft } from './new-game';
import { hasCards, hasPowers, PLAY_CONFIG, typeOfFlags } from './saved';
import { keepSeats, plainSeat } from './rival/setup';

export interface Seats {
  draft: NewGameDraft;
  /** The other seat is a friend, not the Bot. */
  friend: boolean;
  /** You have not chosen a king yet: your seat follows the colour. */
  plain: boolean;
  /** Nobody has chosen the king of the Bot. */
  botRandom: boolean;
}
export type Feature = 'powers' | 'cards';

/** Your side of the draft, or the other one. */
const sideOf = (draft: NewGameDraft, own: boolean) => own ? draft.player : draft.player ^ 1;
/** The king that stands on a seat now, also with Powers off. */
export const seatKing = (draft: NewGameDraft, own: boolean): KingName => draft.game.rules.kings[sideOf(draft, own)]?.king ?? PLAIN_KINGS[own ? 0 : 1];
/** False: this king has no power that can join cards, and Cards is on. */
export const canPlay = (draft: NewGameDraft, king: KingName): boolean => !hasCards(draft.setup) || kingChoices('both').some(choice => choice.king === king);
/** The kings that turn Cards off when you choose them. */
export const cardless = (draft: NewGameDraft): KingName[] => (Object.keys(KINGS) as KingName[]).filter(king => !canPlay(draft, king));
/** A change of the draft that keeps both seats legal. */
export const changeSeats = (seats: Seats, change: Parameters<typeof changeDraft>[1]): Seats =>
  ({ ...seats, draft: keepSeats(changeDraft(seats.draft, change), seats.friend, seats.plain, seats.botRandom) });

/** The seats that Home shows for a draft: you are White, and the rival has a name also before anybody chose him. So Play
 *  has nothing left to deal, and the match is the one on the page. `waiting`: the king who sits there now (crowns/road.ts). */
export function homeSeats(draft: NewGameDraft, rivalChosen: boolean, waiting?: KingChoice): Seats {
  const options = { ...mvpOptions(draft.options), opponentKing: waiting ?? draft.options.opponentKing ?? PLAY_CONFIG.seatKing(1) };
  const seen = changeDraft(draft, { options, sideChoice: 'light' }), plain = plainSeat(seen), botRandom = !rivalChosen && !waiting;
  return { draft: keepSeats(seen, false, plain, botRandom), friend: false, plain, botRandom };
}

/** Another king, or another power, for one seat. It never turns a switch. Null: he cannot play with cards, and Cards is on. */
export function pickKing(seats: Seats, own: boolean, king: KingName, power?: PowerName): Seats | null {
  const { draft } = seats, legal = kingChoices(hasCards(draft.setup) ? 'both' : 'powers').filter(choice => choice.king === king);
  if (!legal.length) return null;
  return changeSeats({ ...seats, ...own ? { plain: false } : { botRandom: false } },
    { options: { ...draft.options, [own ? 'king' : 'opponentKing']: legal.find(choice => choice.power === power) ?? legal[0] } });
}

/** With Powers and Cards on, somebody else can stand on a seat than the king (or with another power than the one) that was
 *  chosen for it. The choice stays in the options, so he is back when a switch goes off. */
export function standIn(draft: NewGameDraft, own: boolean): { from: KingChoice; to: KingChoice } | undefined {
  const from = draft.setup === 'both' ? draft.options[own ? 'king' : 'opponentKing'] : null, to = draft.game.rules.kings[sideOf(draft, own)];
  return from && to && (from.king !== to.king || from.power !== to.power) ? { from, to } : undefined;
}

/** Turn Powers or Cards on or off; the other switch stays. `stamp`: your king is new on his seat. `deal`: the four cards are new.
 *  `pool`: every card can be dealt (?custom=1), else the fair ones. */
export function setFeatures(seats: Seats, names: readonly Feature[], on: boolean, pool = false): { seats: Seats; stamp: KingName | null; deal: boolean } {
  const { draft } = seats, powers = names.includes('powers'), cards = names.includes('cards'), before = shownKing(draft.setup, draft.options.king);
  const next = changeSeats(seats, {
    options: cards && on ? { ...draft.options, cardPool: pool ? DEAL_CARDS : FAIR_BAND_CARDS } : draft.options,
    setup: typeOfFlags(powers ? on : hasPowers(draft.setup), cards ? on : hasCards(draft.setup)),
  });
  if (!on) return { seats: next, stamp: null, deal: false };
  const after = next.draft.game.rules.kings[next.draft.player] ?? shownKing(next.draft.setup, next.draft.options.king);
  const changed = powers || hasPowers(next.draft.setup) && (before.king !== after.king || before.power !== after.power);
  return { seats: next, stamp: changed ? after.king : null, deal: cards };
}
