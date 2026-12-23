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
  let a = shownKing(setup, own), b = shownKing(setup, bot);
  if (a.king === b.king) {
    // Cards can force one or both seats into the same fallback. Keep the legal choice.
    if (bot.king !== b.king) b = PLAY_CONFIG.seatKing(1);
    else if (own && own.king !== a.king) a = PLAY_CONFIG.seatKing(1);
    else if (automatic) {
      const legal = kingChoices(setup).filter(c => c.king !== a.king);
      const houses = [...new Set(legal.map(c => c.king))];
      const house = houses[Math.floor(random() * houses.length)];
      const powers = legal.filter(c => c.king === house);
      b = preferred.opponentKing = powers[Math.floor(random() * powers.length)];
    }
  }
  const current = draft.game.rules.kings;
  if (same(current[player], a) && same(current[player ^ 1], b)) {
    if (options.opponentKing === preferred.opponentKing && (!plain || same(options.king, a))) return draft;
    return { ...draft, options: preferred };
  }
  return { ...changeDraft(draft, { options: { ...preferred, king: a, opponentKing: b } }), options: preferred };
}
