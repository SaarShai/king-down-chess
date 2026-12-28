/** Parts of the first update that wait for the owner's yes. Each one alone turns its part on, for the server and the page. */
export interface MatchParts {
  /** A guest and the account that invited them play again, without a new link. */
  guestRematch: boolean;
  /** An invitation brings the king of its sender, and a rematch the king of the player who offered it. So the other player starts the match alone. */
  kingWithInvite: boolean;
}
export const MATCH_PARTS: Readonly<MatchParts> = { guestRematch: false, kingWithInvite: false };
