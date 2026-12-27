/**
 * Friends, without a page: what the player sees and what each press does (docs/specs/friends/README.md). A page draws
 * `view()` and calls the actions; `changed` tells it to draw again. Pixel uses `play/hall/friend-choice.ts`. The sheet is the fallback.
 *
 * The page never says that a player has not answered, and it gives one answer for a player who takes no invites and for
 * a player who blocks: the server does not tell them apart either.
 */
import { handleProblem } from '../../account/profile';
import type { FoundPlayer, Friend, FriendsPage } from '../../match/protocol';
import { friendText } from './screens/copy';
import { inviteProblem, longLimit } from './screens/problems';
import { faultOf, ObsoleteAction } from './server';

/** Both the build and the database must opt in. A missing or older server leaves the existing invite flow intact. */
let available = false;
export const friendsOn = (): boolean => import.meta.env.VITE_FRIENDS === '1' && available;
export async function checkFriends(read: () => Promise<{ friends?: boolean }>): Promise<void> {
  available = false;
  if (import.meta.env.VITE_FRIENDS === '1') available = await read().then(reply => reply.friends === true, () => false);
}

/** "Add friend" on the card of a match: for a player who can be asked, who asked first, or who is asked already. */
export const canAdd = ({ state }: Friend): boolean => state === 'open' || state === 'asks' || state === 'asked';

type FriendTarget = { user_id: string; request_id?: string };
/** An answer must never become an outgoing request, even with a stale or incomplete response. */
export const friendTarget = (player: Friend, answering = player.state === 'asks'): FriendTarget =>
  answering ? { user_id: player.user_id, request_id: player.request_id ?? '' } : { user_id: player.user_id };

export interface FriendsApi {
  friends(input: { mine: true; handle?: string }): Promise<FriendsPage>;
  /** Asks, or accepts a request. */
  askFriend(player: FriendTarget): Promise<{ state: 'friend' | 'asked' }>;
  relate(kind: 'decline', player: FriendTarget): Promise<void>;
  unrelate(kind: 'follow', player: { user_id: string }): Promise<void>;
}
/** A line about a player. `named`: the line says the name itself, so a page need not write it above the line. */
export interface Say { text: string; named: boolean }
/** The one place for the answer to a search: nothing, words, or a player with what the player can do about them. */
export type Answer =
  /** `good`: news, not a fault. */
  | { kind: 'none' } | { kind: 'line'; text: string; good?: true }
  /** `action`: one button, with `fault` when the last press did not work. `say`: words in place of a button. */
  | { kind: 'player'; player: Friend; action: 'add' | 'accept'; fault?: Say } | { kind: 'player'; player: FoundPlayer; say: Say };
export interface FriendsView {
  list: 'loading' | 'ready' | 'failed';
  /** The friends that start with the typed text; all of them with an empty field. */
  friends: readonly Friend[];
  /** True when the player has a friend at all: a filter that finds none is not "no friends yet". */
  any: boolean;
  /** Friends that left while the player edits, with the word for it. Each keeps its row until Done, so that no other row comes under the finger. */
  gone: ReadonlyMap<string, string>;
  /** The place of a request. `open()` decides it: a page without one never gets one while the player looks at it. */
  slot: boolean;
  /** The request in that place, until its answer. `fault` says why the last answer did not work. */
  request: { player: Friend; fault: Say | null } | null;
  /** The result of the last answer, in the place of that request. It never stands with another request. */
  news: string;
  /** More requests wait. Only `next()` shows one, so that a quick second press never answers it. */
  more: boolean;
  /** The text of the search field. */
  typed: string;
  answer: Answer;
  searching: boolean;
  editing: boolean;
  /** Why the last action with a friend of the list did not work. It stands in the row of that friend. */
  note: { user_id: string } & Say | null;
  /** The player that an action runs for. One action at a time. */
  busy: string | null;
}
export interface FriendsModel {
  view(): FriendsView;
  load(): Promise<void>;
  /** The page draws for the first time. A request that comes later waits for Home or the next visit. */
  open(): void;
  /** The text of the field filters the player's own friends. It never asks the server. */
  type(text: string): void;
  clear(): void;
  /** Asks the server for the whole name. A friend is found in the player's own list, with no call. */
  search(): Promise<void>;
  /** The button of the found player: a request, or Accept when they asked first. */
  add(): Promise<void>;
  /** While Asked stands, learn of acceptance from our own list without looking up the name again. */
  checkAsked(): Promise<void>;
  accept(player: Friend): Promise<void>;
  notNow(player: Friend): Promise<void>;
  /** Shows the next request in the place of the answered one. */
  next(): void;
  /** One press on a friend sends the invite to a match. True: it is sent. */
  invite(player: Friend): Promise<boolean>;
  /** Ends the friendship for both, without a word to the other side. */
  remove(player: Friend): Promise<void>;
  edit(on: boolean): void;
  /** This player is blocked now: they leave every place of the page. */
  blocked(player: Friend): void;
}
export interface FriendsOptions {
  api: FriendsApi;
  me(): string | null;
  /** Makes the match with the rules of the page and invites this player. */
  invite?(player: Friend): Promise<void>;
  /** The requests that Home knows already, so that they stand on the page from its first frame. */
  requests?: readonly Friend[];
  changed(): void;
  online?(): boolean;
}
/** A name as the player types it: "@Ben " is ben. */
export const typedName = (text: string) => text.trim().replace(/^@\s*/, '').toLowerCase();
const say = (build: (name: string) => string, name: string): Say => ({ text: build(name), named: build('?') !== build(name) });
/** Why an action with a player did not work. The lines are short: each stands in a row that keeps its height. `cannot`
 * is the line for a player who refuses and for one who is gone, so that the two are the same. */
export function friendProblem(error: unknown, name: string, cannot: (name: string) => string, online = true): string {
  const fault = faultOf(error, online);
  if (fault.kind === 'offline') return friendText.offline;
  if (fault.code === 'FORBIDDEN' || fault.code === 'NOT_FOUND') return cannot(name);
  return fault.kind === 'unknown' || fault.kind === 'down' ? friendText.silent : longLimit(fault) ?? inviteProblem(error, name, online);
}

export function friendsModel({ api, me, invite, requests: first = [], changed, online }: FriendsOptions): FriendsModel {
  let list: FriendsView['list'] = 'loading', friends: Friend[] = [], requests = [...first], gone = new Map<string, string>();
  let slot = false, shown: Friend | null = null, fault: Say | null = null, news = '';
  let typed = '', answer: Answer = { kind: 'none' }, searching = false, editing = false, note: FriendsView['note'] = null, busy: string | null = null, asked = 0, finished = 0;
  const without = (rows: Friend[], player: Friend) => rows.filter(row => row.user_id !== player.user_id);
  const isOnline = () => online?.() ?? (typeof navigator === 'undefined' || navigator.onLine);
  const problem = (error: unknown, player: Friend, cannot: (name: string) => string): Say => say(name => friendProblem(error, name, cannot, isOnline()), player.handle);
  const line = (text: string): Answer => ({ kind: 'line', text }), good = (text: string): Answer => ({ kind: 'line', text, good: true });
  const isAnswer = (player: Friend) => answer.kind === 'player' && answer.player.user_id === player.user_id;
  function befriend(player: Friend) {
    requests = without(requests, player); gone.delete(player.user_id);
    friends = [{ ...player, state: 'friend' }, ...without(friends, player)];
  }
  /** The request of this player has its answer: it leaves, and `text` stands in its place if it was the one in view. */
  function answered(player: Friend, text = '') {
    requests = without(requests, player);
    if (shown?.user_id === player.user_id) { shown = null; fault = null; news = text; }
  }
  /** What the page says about a player that the server found. */
  function found(player: FoundPlayer): Answer {
    const words = (build: (name: string) => string): Answer => ({ kind: 'player', player, say: say(build, player.handle) });
    if (player.state === 'closed' || player.user_id === null) return line(friendText.none);
    switch (player.state) {
      case 'friend': befriend(player); return good(friendText.already(player.handle));
      case 'asks': return { kind: 'player', player, action: 'accept' };
      case 'asked': return words(friendText.asked);
      case 'blocked': return line(friendText.none);
      default: return { kind: 'player', player, action: 'add' };
    }
  }
  /** One action at a time. A change of account ends it without a word: the sheet of that account closes. */
  async function act(player: Friend, run: () => Promise<void>, failed: (error: unknown) => void) {
    if (busy) return;
    busy = player.user_id; fault = null; note = null; news = ''; changed();
    try { await run(); finished++; } catch (error) { if (!(error instanceof ObsoleteAction)) failed(error); }
    finally { busy = null; changed(); }
  }
  const missing = (error: unknown) => faultOf(error).code === 'NOT_FOUND';
  /** Another press cannot help: the player refuses, or is gone. */
  const refused = (error: unknown) => missing(error) || faultOf(error).code === 'FORBIDDEN';
  /** An action that ends something is done when the other account is gone. */
  const end = (call: Promise<void>) => call.catch(error => { if (!missing(error)) throw error; });
  return {
    view: () => ({ list, any: friends.length > 0, friends: friends.filter(friend => friend.handle.startsWith(typedName(typed))), gone, slot, request: shown && { player: shown, fault },
      news, more: !shown && requests.length > 0, typed, answer, searching, editing, note, busy }),
    async load() {
      if (list === 'failed') { list = 'loading'; changed(); }
      try {
        // An answer that the player gave during the read is newer than the page of the server: read again.
        let page: FriendsPage, before: number;
        do { before = finished; page = await api.friends({ mine: true }); } while (before !== finished);
        friends = page.friends.filter((player): player is Friend => player.user_id !== null); requests = page.requests ?? []; list = 'ready';
      } catch (error) { if (error instanceof ObsoleteAction) return; list = 'failed'; }
      changed();
    },
    open() { [shown = null] = requests; slot = !!shown; },
    clear() { asked++; searching = false; typed = ''; answer = { kind: 'none' }; note = null; changed(); },
    type(text) {
      if (typedName(text) !== typedName(typed)) { asked++; searching = false; answer = { kind: 'none' }; }
      typed = text; changed();
    },
    async search() {
      const name = typedName(typed);
      if (!name || searching) return;
      if (name === me()?.toLowerCase()) answer = line(friendText.none);
      else if (friends.some(friend => friend.handle === name && !gone.has(friend.user_id))) answer = good(friendText.already(name));
      else if (handleProblem(name) !== null) answer = line(friendText.none);
      else {
        const mark = ++asked;
        searching = true; answer = { kind: 'none' }; changed();
        // Refresh permissions without sending the typed name. Filter only the accounts already available to this player.
        try {
          const page = await api.friends({ mine: true });
          const player = [...page.friends, ...(page.requests ?? []), ...(page.opponents ?? [])].find(p => p.handle === name);
          if (mark === asked) answer = player ? found(player) : line(friendText.none);
        }
        catch (error) { if (mark === asked && !(error instanceof ObsoleteAction)) answer = line(missing(error) ? friendText.none : friendProblem(error, name, friendText.cannot, isOnline())); }
        if (mark !== asked) return;
        searching = false;
      }
      changed();
    },
    async checkAsked() {
      const before = answer;
      if (before.kind !== 'player' || before.player.state !== 'asked' || busy || editing || searching) return;
      const page = await api.friends({ mine: true });
      const match = page.friends.find(player => player.user_id === before.player.user_id);
      if (match?.user_id && match.state === 'friend' && answer === before && !busy && !editing && !searching) {
        befriend(match); answer = good(friendText.now(match.handle)); typed = ''; changed();
      }
    },
    async add() {
      if (answer.kind !== 'player' || !('action' in answer)) return;
      const { player, action } = answer, mark = asked;
      await act(player, async () => {
        const { state } = await api.askFriend(friendTarget(player, action === 'accept'));
        if (state === 'friend') befriend(player);
        answered(player, state === 'friend' ? friendText.now(player.handle) : '');
        // The answer stays, and the field is free for the next name.
        if (isAnswer(player)) { answer = state === 'friend' ? good(friendText.now(player.handle)) : found({ ...player, state }); typed = ''; }
      }, error => {
        if (mark !== asked) return;
        const why = problem(error, player, friendText.cannot);
        answer = refused(error) ? line(friendText.none) : { kind: 'player', player, action, fault: why };
      });
    },
    accept: player => act(player, async () => {
      await api.askFriend(friendTarget(player, true));
      befriend(player);
      answered(player, friendText.now(player.handle));
      if (isAnswer(player)) answer = found({ ...player, state: 'friend' });
    }, error => {
      const why = problem(error, player, friendText.cannot);
      if (refused(error)) answered(player, why.text); else fault = why;
    }),
    notNow: player => act(player, async () => {
      await end(api.relate('decline', friendTarget(player, true)));
      answered(player);
      if (isAnswer(player)) answer = found({ ...player, state: 'open' });
    }, error => { fault = problem(error, player, friendText.cannot); }),
    next() { if (shown || busy) return; [shown = null] = requests; news = ''; fault = null; changed(); },
    remove: player => act(player, async () => {
      await end(api.unrelate('follow', { user_id: player.user_id }));
      gone.set(player.user_id, friendText.removed);
    }, error => { note = { user_id: player.user_id, ...problem(error, player, friendText.cannot) }; }),
    async invite(player) {
      let sent = false;
      await act(player, async () => { await invite!(player); sent = true; }, error => { note = { user_id: player.user_id, ...problem(error, player, friendText.cannot) }; });
      return sent;
    },
    edit(on) {
      friends = friends.filter(friend => !gone.has(friend.user_id)); gone = new Map();
      editing = on && friends.length > 0; note = null; changed();
    },
    blocked(player) {
      if (editing && friends.some(friend => friend.user_id === player.user_id)) gone.set(player.user_id, friendText.gone); else friends = without(friends, player);
      answered(player); finished++;
      if (isAnswer(player)) answer = found({ ...player, state: 'blocked' });
      changed();
    },
  };
}
