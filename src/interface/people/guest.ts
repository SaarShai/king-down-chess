/**
 * The rules of the guest screens (docs/specs/guest-friend-links, "Screens (web)"). No DOM: the landing, the game page
 * and the result cards call these, and the unit tests check them.
 */
import type { ErrorCode, View } from '../../match/protocol';
import type { Rematch } from './controller';
import type { Game } from '../../game';
import { limitCount } from './screens/problems';
import { guestText } from './screens/copy';
import { humanOpponent } from '../../plugin/screens/board-model';

/** The landing waits this long for the switch read after it knows the invite. Then it draws the page of main. */
export const SWITCH_GRACE_MS = 100;
/** The value when it comes in time; `late` after `ms` or on a fault. */
export function inTime<T>(value: Promise<T>, ms: number, late: T, wait: (run: () => void, ms: number) => void = (run, n) => { setTimeout(run, n); }): Promise<T> {
  return new Promise(done => { wait(() => done(late), ms); value.then(done, () => done(late)); });
}
/** The landing offers "Play now" only on the website, with no account, when the server says that guests can join. */
export const guestOffer = ({ app, signedIn, enabled }: { app: boolean; signedIn: boolean; enabled: boolean }) => !app && !signedIn && enabled;

/** The device keeps the closed keep lines for this many games. */
export const KEEP_CLOSED_KEPT = 20;
export const KEEP_CLOSED_STORE = 'kingdown.guest-keep-closed';
/** The keep line shows in a playing guest game after the guest's first move, until the guest closes it for this game. */
export function keepLineShown(view: Pick<View, 'game_id' | 'status' | 'seat'> | undefined, game: Pick<Game, 'history'> | undefined, closed: readonly string[]): boolean {
  return !!view && !!game && view.status === 'playing' && !closed.includes(view.game_id) && game.history.some(entry => entry.pos.turn === view.seat);
}
export function closedKeepLines(storage: Pick<Storage, 'getItem'>): string[] {
  try { const value = JSON.parse(storage.getItem(KEEP_CLOSED_STORE) ?? '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []; }
  catch { return []; }
}
/** Remember a close on this device. A refused write keeps the close for this page only (the caller keeps its own list). */
export function closeKeepLine(storage: Pick<Storage, 'getItem' | 'setItem'>, gameId: string): void {
  const list = [gameId, ...closedKeepLines(storage).filter(id => id !== gameId)].slice(0, KEEP_CLOSED_KEPT);
  try { storage.setItem(KEEP_CLOSED_STORE, JSON.stringify(list)); } catch { /* The page list keeps it for this visit. */ }
}

/** The answer of a claim. `game` is the open game when the claim moved it (then the page opens it as an account game). */
export type ClaimOutcome = { ok: true; games: string[]; game?: string } | { ok: false; code: ErrorCode | 'NO_SEAT' | 'PENDING_COMMAND' | 'CLAIM_ACCOUNT'; message: string };
/** The line after a claim. HANDLE_NEEDED has no line: the page opens the name sheet and claims again. */
export function claimLine(outcome: ClaimOutcome): string {
  if (outcome.ok) return outcome.games.length ? guestText.saved : 'There was no match to move to your account.';
  switch (outcome.code) {
    case 'CLAIM_ACCOUNT': return 'Sign in with the account you used before.';
    case 'PENDING_COMMAND': return 'A turn is still being sent. Check it first, then keep this match.';
    case 'OWN_GAME': return guestText.ownGame;
    case 'SEAT_CLAIMED': return guestText.claimed;
    case 'SEAT_INVALID': return guestText.expired;
    case 'FORBIDDEN': return guestText.blocked;
    case 'FRIEND_GAME_LIMIT': {
      const handle = /^You have \d+ games with (.+?)\. /.exec(outcome.message)?.[1] ?? 'this player';
      return guestText.pairLimit(limitCount({ kind: 'refused', message: outcome.message }), handle);
    }
    default: return guestText.failed;
  }
}

/**
 * The sign-in state of a game page that the server refused (`auth`). `lost`: the refused seat held this game. `holds`: this
 * browser's live seat holds it. A signed-in page on a guest game whose seat moved (another tab claimed it) opens the game
 * again as the account; any other page keeps main's state.
 */
export type GuestRecovery = 'seat-lost' | 'guest-auth' | 'reopen' | 'main';
export function guestRecovery({ auth, signedIn, guestGame, lost, holds }: { auth: boolean; signedIn: boolean; guestGame: boolean; lost: boolean; holds: boolean }): GuestRecovery {
  if (!auth) return 'main';
  if (!signedIn) return lost ? 'seat-lost' : guestGame ? 'guest-auth' : 'main';
  return !guestGame ? 'main' : holds ? 'guest-auth' : 'reopen';
}
/** Player options: an account can report each person, and block one with an account. A guest viewer has no account to report with (Support takes an email). */
export const safetyShown = (view: View, guestViewer: boolean) => humanOpponent(view) && !guestViewer;
/** The other player has an account, so this player can ask to be friends. */
export const accountOpponent = (view: View) => humanOpponent(view) && !view.opponent?.guest && !!view.opponent?.handle;
/** What the options name: the game, and that its other player is a guest, whom nobody can block. */
export const safetyTarget = (view: View) => ({ game_id: view.game_id, ...(view.opponent?.guest && { guest: true as const }) });
/** "Challenge a friend" shows on the website, in a person game, when guests can join (or the viewer is a guest). Else main's "New game". */
export function challengeOffered({ app, kind, guest, join }: { app: boolean; kind: View['kind'] | undefined; guest: boolean; join: boolean }): boolean {
  return !app && !!kind && kind !== 'solo' && (guest || join);
}
/** The plates of the person-game result card, in order. `challenge` sits in the slot of main's `new-game`. Menu holds Report and Block. */
export type PersonPlate = 'accept' | 'decline' | 'open' | 'rematch' | 'challenge' | 'new-game' | 'friend' | 'home';
/** `friend`: the other player has an account and is not a friend yet (docs/specs/friends). */
export function personCardPlates(rematch: Rematch, { challenge, friend = false }: { challenge: boolean; friend?: boolean }): PersonPlate[] {
  const first: PersonPlate[] = rematch === 'theirs' ? ['accept', 'decline'] : rematch === 'accepted' ? ['open'] : rematch !== 'mine' && rematch !== 'closed' && rematch !== 'refused' ? ['rematch'] : [];
  return [...first, challenge ? 'challenge' : 'new-game', ...friend ? ['friend' as const] : [], 'home'];
}
