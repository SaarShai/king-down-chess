import type { Friend, InboxEntry, InvitationRow, Seat, View } from '../../../match/protocol';
import { figureOf, type Icon } from '../../../account/profile';
import { levelName, levelOf } from '../../play/saved';
import { DraftTurn } from '../../play/turn';
import { savedPreview, type SavedPreview } from '../../play/mini-board';
import { replicaOf, positionOf } from '../replica';
import { rulesWords, timeWords } from '../words';
import type { PeopleState } from '../controller';

export interface PersonGame {
  id: string; name: string; icon: Icon | null; mine: boolean; deadline: string | null;
  state: 'playing' | 'finished' | 'waiting' | 'setup'; status: string; preview: SavedPreview | null;
  /** The opponent's open offer. */
  offer?: 'draw' | 'rematch';
  /** Server fields stay available for the home and later views. */
  view: View;
}
export interface HomeInvite {
  id: string; name: string; icon: Icon | null; line: string; rules?: string;
  /** `friend`: a player asks to be friends; `id` is their account and `line` is empty. */
  kind: 'incoming' | 'declined' | 'expired' | 'friend';
}
export function closedGameLine(view: Pick<View, 'invitation' | 'seat' | 'opponent' | 'last_commands'>) {
  const invite = view.invitation;
  if (invite?.direction === 'outgoing') {
    if (invite.state === 'declined') return 'Invite declined';
    if (invite.state === 'expired') return 'Invite expired';
    if (invite.state === 'cancelled') return 'Invite cancelled';
  }
  const last = view.last_commands?.at(-1);
  if (view.opponent && last?.action.type === 'abort' && last.seat != null && view.seat != null) {
    return last.seat === view.seat ? 'You ended the match. Nobody won.' : 'Your opponent ended the match. Nobody won.';
  }
  return 'The match ends with no winner.';
}
/** Whether a game waits for this player. A list row has the same fields as a full view. */
function turnState(view: Pick<View, 'status' | 'kind' | 'deadline_at' | 'turn' | 'seat' | 'action'>) {
  // A missed move stays 'playing' until the server's next command or sweep; it is not your move.
  const late = view.status === 'playing' && view.kind !== 'solo' && !!view.deadline_at && Date.parse(view.deadline_at) <= Date.now();
  // The other player's move time ran out: this player can claim the win, or end the game while abort is open (`boardActions`).
  const claim = late && view.turn !== view.seat;
  return { late, claim, mine: view.status === 'playing' && (view.action === 'ready' && !late || claim) };
}
/** The other games that wait for this player, in the order of the cards on Home. */
export function waitingGames(rows: InboxEntry[], except: string): { id: string; name: string }[] {
  const games = rows.filter(row => row.game_id !== except)
    .map(row => ({ id: row.game_id, name: row.opponent?.deleted ? 'Deleted player' : row.opponent?.computer ? levelName(levelOf(row.level)) : row.opponent?.handle ?? 'A player',
      mine: turnState(row).mine, ready: row.action === 'ready', deadline: row.deadline_at, state: row.status }))
    .filter(row => row.mine || row.state === 'setup' && row.ready)
    .sort(gameOrder);
  return cardOrder(games, false).flatMap(game => game ? [{ id: game.id, name: game.name }] : []);
}
/** The seat that a joined game waits for. Its page confirms the seat when it opens, and Black's page waits for White's (controller `ready`). */
export const setupWaits = ({ ready }: Pick<View, 'ready'>): Seat | undefined => !ready ? undefined : !ready[0] ? 0 : !ready[1] ? 1 : undefined;
export function personGame(view: View): PersonGame {
  const game = replicaOf(view) ?? positionOf(view), opponent = view.opponent;
  const invited = view.status === 'waiting' && view.invitation?.direction === 'outgoing' ? view.invitation.player : null;
  const name = opponent?.deleted ? 'Deleted player' : opponent?.handle ?? invited?.handle ?? (view.status === 'waiting' ? 'Invite link' : 'A player');
  const icon = opponent && !opponent.computer && !opponent.deleted ? opponent.icon : invited?.icon ?? null;
  const { late, claim, mine } = turnState(view);
  const state = view.status === 'aborted' ? 'finished' : view.status;
  const theirs = (seat: View['draw_offer'] | undefined) => seat != null && seat !== view.seat;
  // The same terms as the game page (controller `rematch`).
  const offer = view.status === 'playing' && !late && theirs(view.draw_offer) ? 'draw'
    : view.status === 'finished' && theirs(view.rematch_offer) && !view.rematch_game_id && view.rematch_allowed !== false && !opponent?.deleted ? 'rematch' : undefined;
  const status = view.status === 'aborted' ? closedGameLine(view) : state === 'waiting'
    ? invited ? 'Invite sent' : 'Waiting for your friend'
    : state === 'setup' ? setupWaits(view) === view.seat ? 'Open to start' : 'Getting the match ready'
    : offer === 'rematch' ? `${view.result?.winner == null ? 'Draw' : view.result.winner === view.seat ? 'You win' : 'You lose'}. Wants a rematch`
    : state === 'finished' ? view.result?.winner == null ? 'Draw' : view.result.winner === view.seat ? 'You win' : 'You lose'
    : claim ? view.abort_open ? 'End the match' : 'Claim your win'
    : (mine ? 'Your turn' : late && view.action === 'ready' ? 'Time is up' : 'Their turn') + (offer === 'draw' ? '. Draw offered' : '');
  return { ...(offer && { offer }), id: view.game_id, name, icon, mine, deadline: view.deadline_at, state, status, preview: game ? savedPreview(new DraftTurn(game), view.seat) : null, view };
}
export function homeInvite(invitation: InvitationRow, now = Date.now()): HomeInvite {
  const name = invitation.player?.handle ?? 'A player', icon = invitation.player?.icon ?? null;
  if (invitation.direction === 'incoming') {
    const left = timeWords(Date.parse(invitation.expires_at) - now, true);
    return { id: invitation.invite_id, name, icon, rules: rulesWords(invitation.options), line: ['Invite', rulesWords(invitation.options), `Expires in ${left}`].filter(Boolean).join(' · '), kind: 'incoming' };
  }
  return { id: invitation.invite_id, name, icon, line: invitation.state === 'declined' ? 'Invite declined' : 'Invite expired', kind: invitation.state === 'declined' ? 'declined' : 'expired' };
}
/** Home shows one request in a visit. The first one that comes keeps its place, and nobody else takes it after the answer: a second
 * press must not answer another player. `kept` is the player of this visit. */
export const requestOfVisit = (requests: readonly Friend[], kept: string | undefined): Friend | undefined => kept === undefined ? requests[0] : requests.find(({ user_id }) => user_id === kept);
export const homeRequest = ({ user_id, handle, icon }: Friend): HomeInvite => ({ id: user_id, name: handle, icon: figureOf(icon, handle), line: '', kind: 'friend' });
type Ordered = Pick<PersonGame, 'mine' | 'deadline' | 'state'> & { invite?: boolean };
// A joined game may need this player to finish setup. Keep it above past invitation updates.
export function gameOrder(a: Ordered, b: Ordered): number {
  const rank = (game: Ordered) => game.mine || game.state === 'setup' ? 0 : game.invite ? 1 : game.state === 'playing' ? 2 : game.state === 'finished' ? 3 : 4;
  return rank(a) - rank(b) || (a.deadline ? Date.parse(a.deadline) : Infinity) - (b.deadline ? Date.parse(b.deadline) : Infinity) || 0;
}
/** The game cards of Home, from games in `gameOrder`: a turn that can run out, a win to claim, Bot (undefined), then the rest. */
export function cardOrder<T extends Pick<PersonGame, 'mine' | 'deadline'>>(games: readonly T[], bot: boolean, now = Date.now()): (T | undefined)[] {
  const group = (game: T) => !game.mine || !game.deadline ? 'rest' : Date.parse(game.deadline) > now ? 'turn' : 'claim';
  const of = (name: string) => games.filter(game => group(game) === name);
  return [...of('turn'), ...of('claim'), ...(bot ? [undefined] : []), ...of('rest')];
}
export function deadlineLine(deadline: string | null, now = Date.now()) {
  // No time left once the move time ran out (the status says "Time is up").
  return deadline && Date.parse(deadline) > now ? timeWords(Date.parse(deadline) - now, true) : '';
}

/** System copy on a person game keeps the same rules, with the correct opponent words. */
export const personWords = (line: string) =>
  line.replace(/\bThe Bot\b/g, 'The opponent').replace(/\bthe Bot\b/g, 'the opponent')
    .replace(/(^|[^\w-])Bot\b(?!-)/g, '$1Opponent').replace(/(^|[^\w-])bot\b(?!-)/g, '$1opponent').replaceAll('End turn', 'Send turn').replace(/\bEnd your turn\b/g, 'Send your turn').replace(/\bend your turn\b/g, 'send your turn');

const TIME_UP = 'Your time is up.';
/** A tap on a locked board after the own move time ran out gives the turn line. */
export const timeUpLine = (state?: Pick<PeopleState, 'phase'> & Partial<Pick<PeopleState, 'clock'>>) =>
  state?.phase === 'their-move' && state.clock?.mine ? TIME_UP : undefined;
/** A send does not give the opponent a turn until the server confirms it. */
export function personTurn(state: Pick<PeopleState, 'phase' | 'connection'> & Partial<Pick<PeopleState, 'clock' | 'claim' | 'request' | 'draw' | 'notice'>>): string | undefined {
  const action = state.request;
  if (action && action !== 'turn' && (state.phase === 'checking' || state.phase === 'sending')) {
    const result = action === 'claim' || action === 'resign' || action === 'abort';
    if (state.connection === 'auth') return result ? 'Sign in to check the result.' : 'Sign in to check your request.';
    if (state.connection === 'offline') return result ? 'You are offline. The result is not confirmed.' : 'You are offline. Your request is not confirmed.';
    if (state.phase === 'checking') return result ? 'Checking the result…' : 'Checking your request…';
    if (action === 'claim') return state.claim === 'win' ? 'Claiming the win…' : 'Ending the match…';
    if (action === 'resign') return 'Resigning…';
    if (action === 'abort') return 'Ending the match…';
    if (action === 'draw') return state.draw === 'theirs' ? 'Sending your answer…' : 'Sending your offer…';
    if (action === 'rematch') return 'Sending your rematch decision…';
    return 'Sending your choice…';
  }
  if (state.connection === 'auth') return state.phase === 'staged' || state.phase === 'sending' || state.phase === 'checking' ? 'Sign in to send your turn.' : 'Sign in to go on.';
  // Nothing of yours waits in the other player's turn, and a turn that is on its way may have arrived.
  if (state.connection === 'offline') return state.phase === 'sending' || state.phase === 'checking' ? 'You are offline. Your turn may not have arrived yet.'
    : state.phase === 'staged' ? 'You are offline. This turn is not sent yet.' : 'You are offline.';
  // Your clock ran out (controller `late`): the controls lock until the server ends the game.
  if (state.phase === 'their-move' && state.clock?.mine) return TIME_UP;
  if (state.phase === 'waiting') return 'Waiting for your friend';
  if (state.phase === 'setup') return 'Getting the match ready';
  if (state.phase === 'sending') return 'Sending your turn…';
  if (state.phase === 'checking') return 'Checking your turn…';
  if (state.phase === 'their-move' && state.claim) return state.claim === 'win' ? 'Their time is up. Claim your win.' : 'Time is up. Too few moves, so nobody wins.';
  if (state.draw === 'mine') {
    if (state.phase === 'your-move') return 'Draw offer sent. You can still move.';
    if (state.phase === 'their-move') return 'Draw offer sent. Waiting for a reply.';
  }
  if (state.phase === 'their-move') return state.notice?.kind === 'stale' ? 'The match has changed. Their turn.' : 'Your opponent’s turn.';
}
