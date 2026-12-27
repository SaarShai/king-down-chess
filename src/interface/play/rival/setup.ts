import { changeDraft, kingChoices, shownKing, type NewGameDraft } from '../new-game';
import { hasPowers, PLAY_CONFIG } from '../saved';
import type { KingChoice } from '../../../rules/rules';

const same = (a: KingChoice | null | undefined, b: KingChoice) => a?.king === b.king && a.power === b.power;

/** A plain seat can follow its colour until the player chooses a king. */
export function plainSeat(draft: NewGameDraft) {
  return !hasPowers(draft.setup) && (!draft.options.king || same(draft.options.king, PLAY_CONFIG.seatKing(0)));
}

/** New Game owns this preview. Leave explicit choices in options so switching cards off restores them. */
export function keepSeats(draft: NewGameDraft, friend: boolean, plain: boolean, automatic: boolean, random = Math.random) {
  const { setup, player, options } = draft;
  if (!hasPowers(setup)) return draft;
  const own = plain ? PLAY_CONFIG.seatKing(friend ? 1 : 0) : options.king;
  const preferred = { ...options, king: own };
  if (friend) return plain ? changeDraft(draft, { options: preferred }) : draft;
  const bot = options.opponentKing ?? PLAY_CONFIG.seatKing(1);
  preferred.opponentKing = bot;
  let mine = shownKing(setup, own), theirs = shownKing(setup, bot);
  if (mine.king === theirs.king) {
    // Cards can force one or both seats into the same fallback. Keep the legal choice.
    if (bot.king !== theirs.king) theirs = PLAY_CONFIG.seatKing(1);
    else if (own && own.king !== mine.king) mine = PLAY_CONFIG.seatKing(1);
    else if (automatic) {
      const legal = kingChoices(setup).filter(c => c.king !== mine.king);
      const houses = [...new Set(legal.map(c => c.king))];
      const house = houses[Math.floor(random() * houses.length)];
      const powers = legal.filter(c => c.king === house);
      theirs = preferred.opponentKing = powers[Math.floor(random() * powers.length)];
    }
  }
  const current = draft.game.rules.kings;
  if (same(current[player], mine) && same(current[player ^ 1], theirs)) {
    if (options.opponentKing === preferred.opponentKing && (!plain || same(options.king, mine))) return draft;
    return { ...draft, options: preferred };
  }
  return { ...changeDraft(draft, { options: { ...preferred, king: mine, opponentKing: theirs } }), options: preferred };
}
