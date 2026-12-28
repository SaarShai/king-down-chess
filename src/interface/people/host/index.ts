/** The new page's host on the existing account client and website client. */
import type { Client } from '../../../account/client';
import { userOf, type User } from '../../../account/account';
import { AUTH_KEY, CALLBACK_FIELDS, SIGN_IN_FLOW_KEY, sessionKey, type AccountSession } from '../../../account/session';
import type { Icon } from '../../../account/profile';
import type { CreateOptions, Friend, InvitationRow, View } from '../../../match/protocol';
import { DEFAULT_OPTIONS } from '../../../match/setup';
import { PROGRESS_FOLLOWS } from '../../../account/progress-switch';
import { MATCH_PARTS, type MatchParts } from '../../../match/parts';
import { DEFAULT_OPTIONS as PANEL_OPTIONS, shownKing, singleKinds, type GameOptions } from '../../play/new-game';
import { archiveClient, onlineClient, OnlineError } from '../../../online/client';
import { beginAccountSignIn, cancelAccountSignIn, consumeSignInReturn, YOU_SIGN_IN, type SignInHost as ReturnHost } from '../../../online/sign-in';
import { appleSignInEnabled } from '../../../account/apple';
import { webWays } from '../../../account/web-ways';
import { availableProviders, type Provider } from '../../../account/providers';
import { publicAccountConfig } from '../../../account/public-config';
import { apiOrigin, inApp } from '../../../platform';
import { clearDeletedAccount, deletedAccountKey } from '../../../account/local';
import type { SessionRecorder } from '../../../account/recording';
import { PROFILE } from '../../../account/recording-stamp';
import { peopleController, type PeopleController, type PeopleState } from '../controller';
import { checkFriends, friendsOn, friendTarget } from '../friends';
import { faultOf, ObsoleteAction, peopleServer, type InviteKey, type PeopleServer } from '../server';
import { bindSeatKing, preferredKing, seatKingKey } from '../seat-king';
import { personGame, waitingGames } from './games';
import { receiptKey, parseReceipt } from '../receipt';
import { guestGames } from '../guest-games';
import { guestSeats, visitStorage, type GuestSeat } from '../guest-seat';
import type { ClaimOutcome } from '../guest';
import { WAYS, friendText, guestText, leavingText, type Way } from '../screens/copy';
import { accountData, AccountDataClosed, type AccountData } from '../../../account/data';
import { toFen } from '../../../rules/setup';
import { draftPlan, sameDraftTurn, type DraftPlan } from '../replica';
import type { PersonHost, Rules } from '../screens/person';
import type { FigureHost } from '../screens/figure';
import type { LandingHost } from '../screens/landing';
import type { ReadyName } from '../screens/names';

export function inviteURL(token: string, origin = location.origin, app = inApp): string {
  if (app) return 'https://kingdown.dev/j#' + token;
  if (friendsOn()) return new URL('/j', origin).href + '#' + token;
  const url = new URL('/next.html', origin); url.hash = 'join=' + token;
  return url.href;
}

export const onlineOptions = (rules: Rules, options: GameOptions = PANEL_OPTIONS) => ({ ...DEFAULT_OPTIONS, pool: [...options.pool], ...(singleKinds(options).length ? { single: singleKinds(options) } : {}), cardPool: [...options.cardPool], arrangement: options.arrangement === 'manual', kingPowers: rules === 'powers' || rules === 'both', cards: rules === 'cards' || rules === 'both' });
export const draftKey = (user: string, game: string) => `kingdown.people-draft.${user}.${game}`;
export function keepDraft(storage: Pick<Storage, 'setItem'>, user: string, state: PeopleState, gate: AccountData) {
  const key = state.view && draftKey(user, state.view.game_id);
  const value = state.view && state.draft && JSON.stringify({ revision: state.view.revision, ...draftPlan(state.draft) });
  return gate.write(() => { if (key && value) storage.setItem(key, value); });
}
export function storedPlan(storage: Pick<Storage, 'getItem'>, user: string, view: View): DraftPlan | undefined {
  try {
    const saved = JSON.parse(storage.getItem(draftKey(user, view.game_id)) ?? 'null');
    if (sameDraftTurn(view, saved?.revision) && Array.isArray(saved.actions) && saved.actions.length <= 4
      && saved.actions.every((a: unknown) => typeof a === 'string' && a.length <= 120 && a !== '--')) return saved;
  } catch { /* The server position stays when the local draft cannot open. */ }
}
export interface HostOptions {
  /** A test turns on a part that still waits (match/parts.ts). */
  parts?: Readonly<MatchParts>;
  rules(): Rules;
  setRules(rules: Rules): void;
  changed(): void;
  open(id: string, notice?: string): void;
  home(): void;
  toast(line: string): void;
  /** Tests use the existing account interface and the local protocol server. */
  auth?: () => Promise<Client>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Pick<Storage, 'length' | 'key'>>;
  fetch?: typeof fetch;
  /** Start a Bot game (the guest landing's dead link). */
  playBot?(): void;
  /** Open Bot Brain setup from sign-in recovery. */
  playBotBrain?(): void;
  /** The iOS app: no guest seat there. Tests set it. */
  app?: boolean;
  /** The tab's provider flow record. */
  tab?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** The code that lets puzzles, streak and lessons follow the account. PROGRESS_FOLLOWS decides; tests give it. */
  progress?: () => Promise<typeof import('../../../account/progress')>;
}
/** Blocked storage stops the account code before it reads a provider's return: take the return fields out of the address first. */
function clearReturnWhenBlocked(options: HostOptions) {
  try { (options.storage ?? localStorage).getItem(AUTH_KEY); (options.tab ?? sessionStorage).getItem(SIGN_IN_FLOW_KEY); return; } catch { /* Blocked: no return can finish. */ }
  try {
    const url = new URL(location.href), fragment = new URLSearchParams(url.hash.slice(1));
    if (!CALLBACK_FIELDS.some(key => url.searchParams.has(key) || fragment.has(key))) return;
    for (const key of CALLBACK_FIELDS) url.searchParams.delete(key);
    if (CALLBACK_FIELDS.some(key => fragment.has(key))) url.hash = '';
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch { /* The address stays. */ }
}
export function onlineHost(options: HostOptions) {
  const parts = options.parts ?? MATCH_PARTS;
  clearReturnWhenBlocked(options);
  const storage = options.storage ?? localStorage;
  const app = options.app ?? inApp, tab = options.tab ?? sessionStorage;
  // The guest seat (docs/specs/guest-friend-links). It never sets `session` or `profile`. With no account, Home shows its matches (`guestHome`).
  const seats = guestSeats({ storage }), guestStorage = visitStorage(storage), guestRows = guestGames(guestStorage);
  let guestPlay: { id: string; key: string; gate: AccountData } | undefined, guestEpoch = 0;
  let pendingClaim: ClaimOutcome | undefined, guestOpen: Promise<{ join: boolean; counts: boolean }> | undefined;
  let authPromise: Promise<Client> | undefined, session: AccountSession | null = null, user: User | null = null, writer: AccountData | undefined;
  let profile: { handle: string | null; icon: Icon | null; deletion?: { run_after: string } | null } | null = null, toldLeaving = '', figures = 0, figureSaved: Promise<unknown> = Promise.resolve(), views: View[] = [], loading: Promise<void> | undefined;
  let incomingInvites: InvitationRow[] = [], inviteUpdates: InvitationRow[] = [], friendRequests: Friend[] = [];
  /** `friendAnswers` counts the answers to requests: a list that was read before the last one is old. */
  let answeringInvite: number | undefined, inviteAnswers = 0;
  let answering = false, friendAnswers = 0, invitesOn: { user: string; on: boolean } | undefined;
  const rivals = new Map<string, Friend | undefined>();
  let controller: ReturnType<typeof peopleController> | undefined, stop = () => {}, unsubscribe = () => {}, epoch = 0;
  // A read cannot recover a raw invite. Keep only this visit's open links and match the server's invitation ID.
  const links = new Map<string, { id: string; address: string }>();
  let retryStart: { input: string; command: string } | undefined;
  // An email code works once. The code that the service took stays here until the account has loaded, for the session that it made.
  let accepted: { email: string; code: string; session: string } | undefined;
  function linkFor(view: View) {
    if (view.status !== 'waiting' || view.invitation?.player) return;
    const saved = links.get(view.game_id);
    return saved && view.invite_id && saved.id === view.invite_id ? saved.address : undefined;
  }
  const safetyListeners = new Set<(nextUser?: string) => void>();
  const closeSafety = (nextUser?: string) => {
    retryStart = undefined;
    links.clear();
    for (const close of [...safetyListeners]) close(nextUser);
  };
  const inviteSeenKey = (userId: string, inviteId: string) => `kingdown.invite-seen.${userId}.${inviteId}`;
  const auth = () => authPromise ??= (options.auth ? options.auth() : import('../../../account/client').then(m => m.connect(AUTH_KEY, { manualCallback: true, apple: true }))).then(client => {
    client.onSession(current => {
      user = userOf(current?.user);
      if (current?.user.id !== session?.userId || session && current && typeof current.access_token === 'string' && sessionKey({ userId: current.user.id, accessToken: current.access_token }) !== sessionKey(session)) {
        const changing = !!session;
        // A guest game goes on through a sign-in: the claim settles its commands first, then moves the seat.
        epoch++; closeSafety(current?.user.id); if (!guestPlay) stopGame(); session = null; profile = null; views = []; incomingInvites = []; inviteUpdates = []; friendRequests = [];
        if (changing) options.home(); options.changed();
      }
      options.changed();
    });
    return client;
  }, error => { authPromise = undefined; throw error; });
  // Each account session has one signal for all its calls. Every end of a session calls closeSafety, and so ends them.
  let calls = new AbortController();
  safetyListeners.add(() => { rivals.clear(); calls.abort(new ObsoleteAction()); calls = new AbortController(); loading = undefined; });
  /** Sends the finished matches of this account while the server keeps them (account/recording.ts). */
  let recorder: (SessionRecorder & { client: ReturnType<typeof archiveClient> }) | undefined, recordingLife: AbortController | undefined;
  const stopRecording = () => { recordingLife?.abort(); recordingLife = recorder = undefined; };
  safetyListeners.add(stopRecording);
  async function record(current: AccountSession, data: AccountData, mark: number) {
    if (recordingLife || mark !== epoch || !storage.key || typeof storage.length !== 'number') return;
    const life = recordingLife = new AbortController();
    const client = archiveClient({ origin: apiOrigin, fetch: options.fetch, session: () => life.signal, token: async () => {
      const live = await (await auth()).readSession();
      return live && live.userId === current.userId && sessionKey(live) === sessionKey(current) && !life.signal.aborted ? live.accessToken : null;
    } });
    try {
      const { recordingSession } = await import('../../../account/recording');
      const made = await recordingSession({ owner: current.userId, data, store: storage as Storage, signal: life.signal, client, events: globalThis });
      if (life.signal.aborted) return;
      recorder = { ...made, client };
      void made.recover();
    } catch { if (recordingLife === life) stopRecording(); }
  }
  // What the player has done alone follows the account (account/progress.ts). Home and a sign-in ask the server at most
  // each five minutes; in between, and when the page goes away, only something new goes out. It never says a word.
  const follows = options.progress ?? (PROGRESS_FOLLOWS ? () => import('../../../account/progress') : undefined);
  let progress: Promise<ReturnType<typeof import('../../../account/progress').progressSync>> | undefined, askedAt = -Infinity;
  safetyListeners.add(() => { void progress?.then(link => link.stop()); progress = undefined; askedAt = -Infinity; });
  function followProgress(): void {
    const userId = session?.userId, gate = writer;
    if (!follows || !userId || !gate) return;
    progress ??= follows().then(({ progressSync }) => progressSync({ store: storage as Storage, userId, gate, join: async marks => (await api.progress(marks)).marks, shown: options.changed }));
    const mine = progress, ask = Date.now() - askedAt > 300_000;
    if (ask) askedAt = Date.now();
    void mine.then(link => ask ? link.sync() : link.send()).then(done => { if (!done && ask && progress === mine) askedAt = -Infinity; })
      .catch(() => { if (progress === mine) progress = undefined; });
  }
  if (follows) globalThis.document?.addEventListener('visibilitychange', followProgress);
  /** A signed-out read has no account to lose: it goes on through a sign-in. */
  const accountCalls = () => session ? calls.signal : undefined;
  const api = onlineClient({ origin: apiOrigin, fetch: options.fetch, session: accountCalls, token: async () => {
    const current = await (await auth()).readSession();
    return current && session && current.userId === session.userId && sessionKey(current) === sessionKey(session) ? current.accessToken : null;
  } });
  /** The sheets of one account (report, block, claim, deletion) know a change of account by this answer. */
  const asUnauthenticated = (error: unknown): never => { throw error instanceof ObsoleteAction ? new OnlineError('UNAUTHENTICATED', 401, error.message) : error; };
  function accountSafety() {
    const expectedUser = session?.userId, mark = epoch, signal = accountCalls();
    const current = async () => {
      const value = await (await auth()).readSession();
      return expectedUser && value?.userId === expectedUser && session?.userId === expectedUser && mark === epoch ? value : null;
    };
    const scoped = onlineClient({ origin: apiOrigin, fetch: options.fetch, session: () => signal, token: async () => (await current())?.accessToken ?? null });
    async function checked<T>(reply: Promise<T>): Promise<T> {
      const value = await reply.catch(asUnauthenticated);
      if (!await current()) throw new OnlineError('UNAUTHENTICATED', 401, 'The account changes.');
      return value;
    }
    return {
      claim: (key: string) => checked(scoped.guestClaim(key)),
      report: (...args: Parameters<typeof scoped.report>) => checked(scoped.report(...args)),
      block: (...args: Parameters<typeof scoped.block>) => checked(scoped.block(...args)),
      relate: (...args: Parameters<typeof scoped.relate>) => checked(scoped.relate(...args)),
      record: (...args: Parameters<typeof scoped.record>) => checked(scoped.record(...args)),
      onAccountChange(close: () => void) {
        safetyListeners.add(close);
        if (!expectedUser || expectedUser !== session?.userId || mark !== epoch) close();
        return () => { safetyListeners.delete(close); };
      },
    };
  }
  const returnHost: ReturnHost = { entryPath: '/next.html', location, history, storage: tab, now: Date.now, client: auth };
  async function startSignIn(way: Provider, target: string, claimSeatId?: string) {
    if (way === 'apple' && inApp) {
      cancelAccountSignIn(returnHost);
      await (await auth()).signInWithApple();
      await signIn();
      void refresh();
      return;
    }
    await beginAccountSignIn(way, target, returnHost, claimSeatId);
    return 'redirecting' as const;
  }
  function stopGame() { controller?.stop(); stop(); unsubscribe(); stop = unsubscribe = () => {}; controller = undefined; guestPlay = undefined; guestEpoch++; }
  /** A client with this seat key only: it never sends an account token. */
  const guestClient = (key: string) => onlineClient({ origin: apiOrigin, fetch: options.fetch, token: async () => null, seat: () => key });
  /** A refused key (claimed elsewhere, expired) is dropped; the game page then shows the sign-in state. */
  function guestServer(base: PeopleServer, key: string): PeopleServer {
    const watch = <A extends unknown[], T>(run: (...args: A) => Promise<T>) => async (...args: A): Promise<T> => {
      try { return await run(...args); } catch (error) {
        if (!(error instanceof OnlineError)) throw error;
        const refused = error.code === 'SEAT_CLAIMED' || error.code === 'SEAT_INVALID';
        if (refused) await seats.drop(key);
        if (refused || error.code === 'GUEST_OFF') throw new OnlineError('UNAUTHENTICATED', 401, error.message);
        throw error;
      }
    };
    return { game: watch(base.game), command: watch(base.command), draft: watch(base.draft), preview: watch(base.preview), join: watch(base.join), seen: watch(base.seen) };
  }
  /** "Play now" on the landing: make or read the key (stored before the call), join, then open the board. */
  async function guestJoin(key: InviteKey) {
    if (app) throw new OnlineError('UNAUTHENTICATED', 401, 'Sign in to play.');
    const recoverOnly = !!guestOpen && !joinOn;
    for (let attempt = 0; ; attempt++) {
      const stored = seats.read();
      if (recoverOnly && !stored) throw new OnlineError('GUEST_OFF', 403, 'New guest seats are closed.');
      const { seat, saved } = stored ? { seat: stored, saved: !seats.unsaved } : await seats.ensure();
      let view: View;
      const client = guestClient(seat.key);
      try { view = await (recoverOnly ? client.recoverGuestJoin(key.token) : client.guestJoin(key.token)); }
      catch (error) {
        // A key that the server refuses (claimed by an account, expired) goes; one new key tries again.
        if (attempt === 0 && error instanceof OnlineError && (error.code === 'SEAT_CLAIMED' || error.code === 'SEAT_INVALID')
          && await seats.drop(seat.key, true)) continue;
        throw error;
      }
      await seats.addGame(view.game_id, seat.key);
      guestRows.keep(seat.id, [view]);
      let kingFailed = false;
      await bindSeatKing(guestStorage, seat.id, view, preferredKing(storage), () => { kingFailed = true; }, accountData(seat.id, guestStorage)).catch(() => { kingFailed = true; });
      options.open(view.game_id, !saved ? guestText.unsaved : kingFailed ? 'Your king stays for this visit. It cannot save on this device.' : undefined);
      return;
    }
  }
  let joinOn = false, cardRead: Promise<boolean> | undefined, guestStatusUntil = 0;
  function guestSwitches() {
    if (!guestOpen || Date.now() >= guestStatusUntil) {
      guestStatusUntil = Date.now() + 5000;
      guestOpen = (app ? Promise.resolve({ join: false, counts: false }) : api.status().then(
        reply => ({ join: reply.guest_join === true, counts: reply.guest_counts === true }), () => ({ join: false, counts: false })))
        .then(on => { joinOn = on.join; return on; });
    }
    return guestOpen;
  }
  const guestEnabled = () => guestSwitches().then(on => on.join);
  /** Only the server can match a link to an existing guest seat. This read never creates a seat. */
  async function resumeGuest(invite: InviteKey) {
    const seat = !app && seats.read(), mark = epoch;
    if (!seat) return;
    try {
      const view = await guestClient(seat.key).recoverGuestJoin(invite.token);
      if (mark === epoch && seat.id === seats.read()?.id && (view.status === 'playing' || view.status === 'setup')) return view.game_id;
    } catch { /* A different or closed link stays on the normal invitation page. */ }
  }
  async function landingGuestEnabled(invite?: InviteKey) {
    if (await guestEnabled()) return true;
    const seat = seats.read();
    if (!invite || !seat) return false;
    // During a drain only a link already accepted with this key offers the board.
    return guestClient(seat.key).recoverGuestJoin(invite.token).then(() => true, () => false);
  }
  /** The view with the rules and the moves of the board that is open, so that Home can draw it. */
  const played = (state: PeopleState): View | undefined => state.view && (state.game ? { ...state.view, rules: state.game.rules, history: { initial_fen: toFen(state.game.history[0]?.pos ?? state.game.pos), actions: state.game.history.map(entry => state.game!.context.toLan(entry.pos, entry.move)) } } : state.view);
  async function openGuest(id: string, seat: GuestSeat, change: (state: PeopleState) => void) {
    const mark = guestEpoch, gate = accountData(seat.id, guestStorage);
    const live = async () => { current.signal.throwIfAborted(); if (mark !== guestEpoch) { current.stop(); throw new ObsoleteAction(); } };
    const current = peopleController({ server: guestServer(peopleServer(guestClient(seat.key)), seat.key), storage: guestStorage, userId: seat.id, locks: navigator.locks, current: live, savedDraft: view => storedPlan(guestStorage, seat.id, view) });
    controller = current; guestPlay = { id: seat.id, key: seat.key, gate };
    let kept = '';
    unsubscribe = current.subscribe(state => {
      if (controller !== current) return;
      // Home finds the match again without its link, also after the browser was closed.
      const now = state.view && `${state.view.revision} ${state.view.status} ${!!state.game}`;
      if (now && now !== kept) { kept = now; guestRows.keep(seat.id, [played(state)!]); }
      change(current.state());
    });
    stop = current.start(); await current.open(id);
  }
  /** Wait until the guest controller has no command in flight: a saved command settles first. At most about 10 s. */
  async function idle(running: PeopleController) {
    if (running.state().check) await running.check().catch(() => false);
    for (let i = 0; i < 40 && running.state().phase === 'sending'; i++) await new Promise(done => setTimeout(done, 250));
  }
  /** The caller holds both account-data locks while these records move. */
  function moveRecords(seat: GuestSeat, account: string, games: string[]) {
    const pairs: [string, string][] = [];
    for (const game of games) {
      pairs.push([draftKey(seat.id, game), draftKey(account, game)]);
      for (const side of [0, 1] as const) pairs.push([seatKingKey(seat.id, { game_id: game, seat: side }), seatKingKey(account, { game_id: game, seat: side })]);
    }
    for (const [from, to] of pairs) {
      const value = guestStorage.getItem(from);
      if (value === null) continue;
      if (storage.getItem(to) === null) storage.setItem(to, value);
      guestStorage.removeItem(from);
    }
    guestStorage.removeItem(deletedAccountKey(seat.id));
  }
  /** Move this browser's guest seat to the signed-in account (docs/specs/guest-friend-links, "Keep line"). */
  async function claimSeat(): Promise<ClaimOutcome> {
    const seat = app ? null : seats.read(), account = session;
    if (!seat || !account) return { ok: false, code: 'NO_SEAT', message: '' };
    if (seat.claim && seat.claim.account !== account.userId) return { ok: false, code: 'CLAIM_ACCOUNT', message: '' };
    const running = guestPlay?.key === seat.key ? controller : undefined, gameId = running?.gameId;
    const recipient = accountSafety();
    try {
      if (running) await idle(running);
      const guestKey = receiptKey(seat.id), accountKey = receiptKey(account.userId);
      const accountGate = accountData(account.userId, storage);
      const games = await accountData(seat.id, guestStorage).write(() => accountGate.write(async () => {
        const kept = seats.read();
        if (kept?.key !== seat.key) return;
        if (kept.claim && kept.claim.account !== account.userId) return;
        const local = guestStorage.getItem(guestKey), existing = storage.getItem(accountKey);
        const receipt = kept.claim?.receipt ?? local, command = parseReceipt(receipt);
        if (command === 'unreadable' || receipt && (local && local !== receipt || existing && existing !== receipt)) return;
        if (!await seats.beginClaim(seat.key, account.userId, receipt)) return;
        let reply;
        try { reply = await recipient.claim(seat.key); }
        catch (error) {
          if (error instanceof OnlineError) {
            const retired = error.code === 'SEAT_CLAIMED' || error.code === 'SEAT_INVALID';
            // A committed claim returns its saved reply before the opponent check.
            const opponent = error.code === 'OWN_GAME';
            if (opponent && receipt && !local) storage.setItem(guestKey, receipt);
            if (retired || opponent || !kept.claim && ['HANDLE_NEEDED', 'FRIEND_GAME_LIMIT', 'FORBIDDEN'].includes(error.code)) {
              await seats.cancelClaim(seat.key, account.userId);
            }
            if (retired) {
              if (running && controller === running) stopGame();
              await seats.drop(seat.key);
            }
          }
          throw error;
        }
        moveRecords(seat, account.userId, reply.games);
        if (receipt && command) {
          if (!reply.games.includes(command.args.game_id)) return;
          storage.setItem(accountKey, receipt);
          guestStorage.removeItem(guestKey);
        }
        await seats.clear(seat.key, seat.id); guestRows.clear();
        return reply.games;
      }));
      if (!games) return { ok: false, code: 'PENDING_COMMAND', message: '' };
      if (running && controller === running) stopGame();
      return { ok: true, games, ...(gameId && games.includes(gameId) ? { game: gameId } : {}) };
    } catch (error) {
      return { ok: false, code: error instanceof OnlineError ? error.code : 'UNAVAILABLE', message: error instanceof Error ? error.message : '' };
    }
  }
  /** Where a provider sign-in of a guest flow returns: the open game while it plays, else "Play a person". */
  const guestTarget = () => {
    const view = controller?.state().view;
    return controller?.gameId && view?.status !== 'finished' && view?.status !== 'aborted' ? '/g/' + controller.gameId : '/play/friend';
  };
  async function signIn() {
    const current = await (await auth()).readSession();
    if (session?.userId !== current?.userId || session && current && sessionKey(session) !== sessionKey(current)) { epoch++; closeSafety(current?.userId); if (!guestPlay) stopGame(); views = []; incomingInvites = []; inviteUpdates = []; friendRequests = []; }
    const mark = epoch;
    session = current; writer = undefined;
    if (current) {
      const gate = accountData(current.userId, storage);
      try {
        await gate.confirm(async () => {
          const live = await (await auth()).readSession();
          return live && live.userId === current.userId && sessionKey(live) === sessionKey(current) && mark === epoch ? live : null;
        });
        const ready = accountData(current.userId, storage);
        // This device kept matches before: a slow or missing connection now must not lose the next one.
        if (storage.getItem(PROFILE + current.userId)) await record(current, ready, mark);
        const before = figures, settings = await api.settings();
        if (settings.archiveVersion === 1) await record(current, ready, mark); else stopRecording();
        await ready.write(async () => {
          const live = await (await auth()).readSession();
          if (!live || live.userId !== current.userId || sessionKey(live) !== sessionKey(current) || mark !== epoch) throw new AccountDataClosed();
          // A figure that was saved while this answer was on its way is newer than the answer.
          profile = before === figures || !profile ? settings.me : { ...settings.me, icon: profile.icon }; writer = ready;
        });
      } catch (error) { if (!(error instanceof AccountDataClosed || error instanceof ObsoleteAction)) throw error; }
    } else profile = null;
    // The deletion was asked for on another device: a sign-in cancels it, but a device that stayed signed in must hear of it.
    const leaving = profile?.deletion?.run_after;
    if (leaving && leaving !== toldLeaving) { toldLeaving = leaving; options.toast(leavingText.told(leaving)); }
    options.changed();
    return current;
  }
  function remember(view: View) {
    if (view.status !== 'waiting') links.delete(view.game_id);
    if (view.status !== 'waiting') incomingInvites = incomingInvites.filter(i => i.game_id !== view.game_id);
    const i = views.findIndex(v => v.game_id === view.game_id);
    if (i < 0) views.push(view); else views[i] = { ...views[i], ...view, rules: view.rules ?? views[i].rules, history: view.history ?? views[i].history };
    options.changed();
  }
  function seatReply(opening = false) {
    const account = session, mark = epoch, gate = writer;
    if (!account) throw new OnlineError('UNAUTHENTICATED', 401, 'Sign in to play.');
    const current = () => { if (mark !== epoch || session?.userId !== account.userId) throw new ObsoleteAction(); };
    const accept = async (view: View, king: ReturnType<typeof preferredKing>) => {
      let failed = false;
      if (!gate) throw new ObsoleteAction();
      try { await bindSeatKing(storage, account.userId, view, king, () => { failed = true; }, gate, current); }
      catch (error) { if (error instanceof AccountDataClosed) throw new ObsoleteAction(); throw error; }
      current();
      const notice = failed ? 'Your king stays for this visit. It cannot save on this device.' : undefined;
      if (notice && !opening) options.toast(notice);
      remember(view);
      return notice;
    };
    const failed = (error: unknown): never => { current(); throw error; };
    const live = async () => {
      current();
      if (!gate) throw new ObsoleteAction();
      try { await gate.write(() => {}); } catch (error) { if (error instanceof AccountDataClosed) throw new ObsoleteAction(); throw error; }
      current();
    };
    return Object.assign(accept, { current: live, failed });
  }
  // A missing Create reply may still mean the invitation exists. Keep the command for
  // the same request only, including a manual retry after the connection returns.
  async function startInvite(invite: CreateOptions, king: ReturnType<typeof preferredKing>, accept: ReturnType<typeof seatReply>) {
    // The king that `accept` keeps for this seat goes with the invite, so the friend can start the match alone.
    const input = parts.kingWithInvite && invite.options?.kingPowers ? { ...invite, king: shownKing(invite.options.cards ? 'both' : 'powers', king) } : invite;
    const key = JSON.stringify(input), receipt = receiptKey(session!.userId);
    let reused = retryStart?.input === key;
    let request = reused ? retryStart! : { input: key, command: crypto.randomUUID() };
    retryStart = request;
    const clear = () => { if (retryStart === request) retryStart = undefined; };
    for (let attempt = 0; ; attempt++) {
      try {
        const reply = await api.create(input, request.command);
        // A kept command answers with its first game. When that game takes no new invitation, start one more, once.
        const { status, game_id: id } = reply.view, saved = reused && parseReceipt(storage.getItem(receipt));
        // Its link is out, or its cancel is saved and only waits for the connection.
        const taken = links.has(id) || !!saved && saved !== 'unreadable' && saved.name === 'kingdown_abort' && saved.args.game_id === id;
        if (reused && (taken || (input.open_link ? status !== 'waiting' : status === 'aborted' || status === 'finished'))) {
          await accept.current();
          reused = false; attempt = -1;
          retryStart = request = { input: key, command: crypto.randomUUID() };
          continue;
        }
        return { ...reply, clear };
      } catch (error) {
        if (error instanceof OnlineError && error.status < 500) { clear(); return accept.failed(error); }
        if (attempt || error instanceof ObsoleteAction) return accept.failed(error);
        await accept.current();
      }
    }
  }
  // A visible Home can check the inbox without fetching every board and result on each tick.
  let fullList: { epoch: number; at: number; games: string } | undefined;
  let refreshing = false;
  const refresh = () => { followProgress(); return readHome('refresh'); };
  const pollHome = () => readHome('poll');
  /** The matches of this browser's guest seat, each in its last known state. A sign-in does not take them from Home: they
   *  stay beside the account's matches until the player keeps them, because somebody else can sign in on the same device. */
  const guestHome = () => { const seat = app ? null : seats.read(); return seat ? guestRows.views(seat.id) : []; };
  /** One row for each match. A match that the account holds too shows as the account's. */
  const apart = () => guestHome().filter(row => !views.some(view => view.game_id === row.game_id));
  const homeViews = () => { const guest = apart(); return guest.length ? [...views, ...guest] : views; };
  let readingGuest: Promise<void> | undefined;
  const readGuestHome = (poll: boolean) => readingGuest ??= (async () => {
    const seat = app ? null : seats.read();
    if (!seat) return;
    // While a claim moves the seat, its own answer decides what happens to the rows.
    const client = guestClient(seat.key), live = () => { const kept = seats.read(); return kept?.key === seat.key && !kept.claim; };
    try {
      // A tick reads the known matches and their rematch; another new one comes only from a join, and that keeps its own row.
      // The list has the running matches first (the server allows three), then the results.
      const listed = poll ? [] : (await client.guestStatus()).games.slice(0, 3), known = guestRows.views(seat.id).flatMap(view => view.rematch_game_id ? [view.game_id, view.rematch_game_id] : [view.game_id]);
      const ids = [...new Set([...known, ...listed])], answers = await Promise.allSettled(ids.map(id => client.game(id)));
      if (!ids.length || !live()) return;
      const faults = answers.map(answer => answer.status === 'rejected' && answer.reason instanceof OnlineError ? answer.reason : undefined);
      const refused = faults.find(fault => fault?.code === 'SEAT_CLAIMED' || fault?.code === 'SEAT_INVALID');
      if (refused) throw refused;
      // A match that the server does not have for this seat goes. Any other fault keeps the last known row.
      const gone = guestRows.remove(seat.id, ids.filter((_, i) => faults[i]?.status === 404 || faults[i]?.status === 403 && faults[i]?.code !== 'GUEST_OFF'));
      const came = guestRows.keep(seat.id, answers.flatMap(answer => answer.status === 'fulfilled' ? [answer.value] : []));
      if (gone || came) options.changed();
    } catch (error) {
      if (!(error instanceof OnlineError) || error.code !== 'SEAT_CLAIMED' && error.code !== 'SEAT_INVALID' || !live()) return;
      // An account holds these matches now, or the seat is too old: no row that cannot open.
      const shown = guestRows.views(seat.id).length > 0;
      await seats.drop(seat.key); guestRows.clear();
      if (shown) options.changed();
    }
  })().finally(() => { readingGuest = undefined; });
  async function readHome(reason: 'poll' | 'refresh' | 'answer'): Promise<void> {
    const poll = reason === 'poll', guest = readGuestHome(poll);
    if (!session) return guest;
    const mark = epoch;
    if (loading) {
      // Share ordinary refreshes. Replies need a new snapshot, and a later refresh must see arrivals after a reply.
      if (poll || reason === 'refresh' && refreshing) return loading;
      await loading;
      if (mark === epoch) return loading ?? readHome(reason);
      return;
    }
    const recent = poll && fullList?.epoch === epoch && Date.now() - fullList.at < 15_000;
    refreshing = reason === 'refresh';
    const told = friendAnswers, seen = inviteAnswers;
    const reading = (async () => {
      try {
        const [listed, history] = await Promise.all([api.invitations({ limit: 50 }), recent ? undefined : api.record()]);
        if (mark !== epoch) return;
        const inbox = Array.isArray(listed) ? listed : listed.games ?? [];
        const games = JSON.stringify(inbox.map(row => [row.game_id, row.revision, row.status, row.action, row.updated_at]));
        // The cursor counts all states and both directions. Even a completely filtered page can have a successor.
        const rows = new Map<string, InvitationRow>();
        let batch = Array.isArray(listed) ? undefined : listed;
        const cursors = new Set<string>();
        while (batch) {
          for (const row of batch.invitations ?? []) if (!rows.has(row.invite_id)) rows.set(row.invite_id, row);
          const before = batch.next_before;
          if (!before || cursors.has(before)) break;
          cursors.add(before);
          batch = await api.invitations({ before, limit: 50 });
          if (mark !== epoch) return;
        }
        if (seen !== inviteAnswers) return;
        const invitationRows = [...rows.values()];
        const nextIncoming = invitationRows.filter(row => row.direction === 'incoming' && row.state === 'open');
        const nextUpdates = invitationRows.filter(row => row.direction === 'outgoing' && (row.state === 'declined' || row.state === 'expired') && (() => {
          try { return storage.getItem(inviteSeenKey(session!.userId, row.invite_id)) !== row.state; } catch { return true; }
        })());
        // A read that began before an answer still holds that request: the list here is newer.
        const nextRequests = () => friendAnswers !== told ? friendRequests : !friendsOn() || Array.isArray(listed) ? [] : listed.friend_requests ?? [];
        if (!history && games === fullList?.games) {
          const changed = JSON.stringify([incomingInvites, inviteUpdates, friendRequests]) !== JSON.stringify([nextIncoming, nextUpdates, nextRequests()]);
          incomingInvites = nextIncoming;
          inviteUpdates = nextUpdates;
          friendRequests = nextRequests();
          if (changed) options.changed();
          return;
        }
        const record = history ?? await api.record();
        if (mark !== epoch) return;
        // A result stays for 24 hours after the end, seen or not (both players often see the end on the game page); after that, only an unseen result.
        const finished = record.history.filter(row => {
          if (Date.now() - Date.parse(row.finished_at) < 86_400_000) return true;
          try { return storage.getItem(`kingdown.people-seen.${session!.userId}.${row.game_id}`) !== row.finished_at; } catch { return true; }
        }).slice(0, 10);
        const gameIds = [...new Set([...inbox.map(row => row.game_id), ...finished.map(row => row.game_id)])];
        const answers: PromiseSettledResult<View>[] = [];
        let nextIndex = 0;
        await Promise.all(Array.from({ length: Math.min(4, gameIds.length) }, async () => {
          while (nextIndex < gameIds.length) {
            const i = nextIndex++;
            if (mark !== epoch) return;
            try { answers[i] = { status: 'fulfilled', value: await api.game(gameIds[i]) }; }
            catch (reason) { answers[i] = { status: 'rejected', reason }; }
          }
        }));
        if (mark !== epoch || seen !== inviteAnswers) return;
        const before = JSON.stringify([views, incomingInvites, inviteUpdates, friendRequests]);
        const next = answers.flatMap(answer => answer.status === 'fulfilled' ? [answer.value] : []);
        // A failed row read keeps the last known position. It cannot remove a saved game.
        for (const answer of answers) if (answer.status === 'rejected') for (const kept of views) if (!next.some(v => v.game_id === kept.game_id)) next.push(kept);
        views = next;
        incomingInvites = nextIncoming;
        fullList = answers.every(answer => answer.status === 'fulfilled') ? { epoch, at: Date.now(), games } : undefined;
        inviteUpdates = nextUpdates;
        friendRequests = nextRequests();
        if (before !== JSON.stringify([views, incomingInvites, inviteUpdates, friendRequests])) options.changed();
      } catch {
        if (mark === epoch && !recent) options.toast('Could not load your online matches. Check your connection and try again.');
      }
    })().finally(() => { if (loading === reading) loading = undefined; });
    return loading = reading;
  }
  /** The player answered a request, or friends changed: read Home again, after a read that began before it. */
  async function answered(player?: { user_id: string }): Promise<void> {
    friendAnswers++; if (player) friendRequests = friendRequests.filter(row => row.user_id !== player.user_id);
    return readHome('answer');
  }
  const host: PersonHost & LandingHost & FigureHost = {
    get named() { return friendsOn(); },
    get rules() { return options.rules(); }, setRules: options.setRules,
    me: () => session ? profile ?? { handle: null, icon: null } : null,
    ways: async () => {
      if (inApp || options.auth) return (await auth()).providers();
      const { url, publishableKey } = publicAccountConfig(import.meta.env);
      const enabled = await availableProviders(url, publishableKey, { apple: appleSignInEnabled(import.meta.env), github: true });
      return webWays(WAYS.filter(way => enabled.includes(way)));
    },
    // Reserve the maximum number of rows before the service responds. Native keeps its own providers.
    ...(!options.auth && { possibleWays: () => {
      const apple = appleSignInEnabled(import.meta.env);
      const possible = WAYS.filter(way => way !== 'apple' || apple);
      return inApp ? possible.filter(way => way === 'apple' || way === 'email') : webWays(possible);
    } }),
    start: way => {
      if (location.hash.startsWith('#join=')) return startSignIn(way, '/j#' + location.hash.slice(6));
      const game = controller?.gameId ?? (location.hash.startsWith('#online=') && location.hash.slice(8));
      return startSignIn(way, game ? '/g/' + game : '/play/friend');
    },
    sendCode: async email => { cancelAccountSignIn(returnHost); return (await auth()).sendEmailCode(email); },
    verifyCode: async (email, code) => {
      const client = await auth(), live = accepted && await client.readSession();
      if (!accepted || accepted.email !== email || accepted.code !== code || !live || sessionKey(live) !== accepted.session) {
        accepted = undefined;
        accepted = { email, code, session: sessionKey(await client.verifyEmailCode(email, code)) };
      }
      try { await signIn(); accepted = undefined; }
      catch (error) {
        // With a session but no profile, the page would ask for a new name in place of the player's own one.
        epoch++; closeSafety(); session = null; profile = null; views = []; incomingInvites = []; inviteUpdates = []; friendRequests = [];
        options.changed();
        throw error;
      }
      void refresh();
    },
    checkName: async handle => (await api.handle({ handle, check: true })).available === true,
    saveName: async (name: ReadyName) => {
      // The name sheet can open before the account has loaded. A player who has a name keeps it: a save would replace it.
      const me = profile && !profile.handle ? profile : (await api.settings()).me;
      // The reply holds the name and the figure only, and a figure that the player chose before the name stays.
      profile = me.handle ? me : { ...me, ...(await api.handle({ handle: name.handle, ...(!me.icon && { icon: name.icon }) })).me };
    },
    // One save after the other, so the last tap wins here and on the server.
    saveFigure: (icon: Icon) => {
      const mark = epoch, same = () => { if (mark !== epoch) throw new ObsoleteAction(); }; // else another account is signed in now
      const save = figureSaved.then(async () => {
        same(); const { me } = await api.handle({ icon }); same();
        profile = { ...profile, ...me }; figures++; options.changed();
      });
      figureSaved = save.catch(() => {});
      return save;
    },
    onAccountChange: (close: () => void) => { safetyListeners.add(close); return () => { safetyListeners.delete(close); }; },
    playComputer: options.playBotBrain ?? options.playBot ?? options.home, storage: sessionStorage,
    recent: async () => {
      const seen = new Set<string>(), list = [];
      for (const row of (await api.record()).history) {
        // A guest's name is not an account handle: an invite to it would fail, so a guest gets no Play again row.
        if (row.opponent.computer || row.opponent.deleted || row.opponent.guest || !row.opponent.handle || seen.has(row.opponent.handle)) continue;
        seen.add(row.opponent.handle);
        list.push({ handle: row.opponent.handle, icon: row.opponent.icon as Icon | null, result: row.result, at: row.finished_at });
        if (list.length >= 3) break;
      }
      return list;
    },
    known: async () => {
      if (!session) return [];
      const page = await api.friends({ limit: 20 });
      return page.friends.map(friend => ({ handle: friend.handle, icon: friend.icon }));
    },
    find: async text => {
      const clean = text.trim().toLowerCase();
      if (clean.length < 2 || !session) return [];
      // Recheck the session and eligibility even after a previous list read. The typed name stays local.
      const page = await api.friends({ limit: 50 });
      return page.friends.filter(player => player.handle.startsWith(clean)).map(({ handle, icon }) => ({ handle, icon }));
    },
    // The creator plays Black so the invited friend moves first on all three paths.
    invite: async (player, rules, choices, onCreated) => {
      const accept = seatReply(), king = choices ? choices.king : preferredKing(storage);
      const created = await startInvite({ kind: 'friend', ...typeof player === 'string' ? { recipient_handle: player } : { recipient_id: player.user_id }, colour: 'black', options: onlineOptions(rules, choices) }, king, accept);
      await accept(created.view, king);
      created.clear();
      onCreated?.(created.view.game_id);
    },
    inviteBack: async (handle, rules) => {
      const accept = seatReply(), king = preferredKing(storage);
      const created = await startInvite({ kind: 'friend', recipient_handle: handle, colour: 'black', options: rules ?? onlineOptions(options.rules()) }, king, accept);
      await accept(created.view, king);
      created.clear();
    },
    createLink: async (rules, choices, onCreated) => {
      const accept = seatReply(), king = choices ? choices.king : preferredKing(storage);
      const created = await startInvite({ kind: 'friend', open_link: true, colour: 'black', options: onlineOptions(rules, choices) }, king, accept);
      await accept(created.view, king);
      const link = created.invite ?? await api.invite(created.view.game_id).catch(accept.failed);
      await accept.current();
      created.clear();
      const address = inviteURL(link.token);
      links.set(created.view.game_id, { id: link.invite_id, address });
      onCreated?.(created.view.game_id);
      return address;
    },
    preview: async key => {
      // The landing opens after init. With no account, a preview cannot be sent, so leave the sign-in client unloaded.
      if (!session) throw new OnlineError('UNAUTHENTICATED', 401, 'Sign in to play online');
      const mark = epoch;
      const result = await api.preview(key, undefined, true);
      if (epoch !== mark) throw new ObsoleteAction();
      return result;
    },
    resumeGame: id => options.open(id),
    get friends() { return friendsOn() ? { api, requests: () => friendRequests, changed: () => { void answered(); },
      // Made at each press: a page that opened with a sign-in must report and block as the account that came of it.
      get safety() { return accountSafety(); } } : undefined; },
    get safety() { return { ...accountSafety(), changed: () => { void refresh(); } }; },
    join: async key => { const accept = seatReply(true), king = preferredKing(storage); const view = await api.redeem(key).catch(accept.failed); const notice = await accept(view, king); options.open(view.game_id, notice); },
    guest: app ? undefined : { enabled: landingGuestEnabled, resume: resumeGuest, counts: () => guestSwitches().then(on => on.counts), join: guestJoin, playBot: options.playBot },
    toPlay: options.home, toast: options.toast,
    share: navigator.share ? data => navigator.share(data) : undefined,
    coarse: matchMedia('(pointer: coarse)').matches,
  };
  function reset() { epoch++; closeSafety(); stopGame(); session = null; writer = undefined; profile = null; user = null; views = []; incomingInvites = []; inviteUpdates = []; friendRequests = []; options.home(); options.changed(); }
  async function answerInvite(invite: InvitationRow, yes: boolean) {
    if (answeringInvite === epoch) return;
    const mark = answeringInvite = epoch;
    try {
      const accept = seatReply(true);
      if (yes) {
        const king = preferredKing(storage);
        const view = await api.redeem({ invite_id: invite.invite_id }).catch(accept.failed);
        const notice = await accept(view, king);
        options.open(view.game_id, notice);
      } else {
        const reply = await api.declineInvite(invite.invite_id).catch(accept.failed);
        await accept.current();
        if (reply.state === 'open') throw new Error('The invite is still open.');
        options.toast(reply.state === 'declined' ? 'Invite declined.' : reply.state === 'accepted' ? 'Invite already accepted.'
          : reply.state === 'expired' ? 'Invite expired.' : 'Invite cancelled.');
      }
      inviteAnswers++;
      incomingInvites = incomingInvites.filter(i => i.invite_id !== invite.invite_id);
      if (!yes) options.changed();
      void readHome('answer');
    } finally { if (mark === epoch) answeringInvite = undefined; }
  }
  const resultHost = {
    linkFor,
    async replaceLink(view: View) {
      const accept = seatReply();
      if (view.status !== 'waiting' || view.invitation?.player || linkFor(view)) throw new ObsoleteAction();
      const latest = await api.game(view.game_id).catch(accept.failed);
      await accept.current();
      if (latest.status !== 'waiting' || latest.invitation?.player || latest.invite_id !== view.invite_id) {
        await controller?.refresh();
        throw new ObsoleteAction();
      }
      const link = await api.invite(view.game_id).catch(accept.failed);
      await accept.current();
      links.set(view.game_id, { id: link.invite_id, address: inviteURL(link.token) });
      await controller?.refresh();
    },
    api, host, get recording() { return recorder; }, get safety() { return accountSafety(); }, get user() { return user; }, get userId() { return session?.userId; }, get views() { return homeViews(); }, get incomingInvites() { return incomingInvites; }, get inviteUpdates() { return inviteUpdates; }, get friendRequests() { return friendRequests; }, get controller() { return controller; }, get signedIn() { return !!session; },
    /** This build has an account service, so Home can offer sign-in. */
    get canSignIn() { try { return !!options.auth || !!publicAccountConfig(import.meta.env); } catch { return false; } },
    acceptInvite: (invite: InvitationRow) => answerInvite(invite, true),
    declineInvite: (invite: InvitationRow) => answerInvite(invite, false),
    /** The answer to a request on Home. A yes says so once; Not now has no words. A second press waits for the first answer. When
     * the other player refuses now or is gone, the request leaves Home too. */
    async answerFriend(player: Friend, yes: boolean) {
      if (answering) return;
      answering = true;
      try {
        const target = friendTarget(player, true);
        if (yes) await api.askFriend(target); else await api.relate('decline', target);
        void answered(player);
        if (yes) options.toast(friendText.now(player.handle));
      } catch (error) {
        const { code } = faultOf(error);
        if (code === 'NOT_FOUND' || code === 'FORBIDDEN') void answered(player);
        if (yes || code !== 'NOT_FOUND') throw error;
      } finally { answering = false; }
      options.changed();
    },
    /** The player is blocked now: their request leaves Home at once. */
    blockedPlayer(player: { user_id: string }) { void answered(player); options.changed(); },
    /** The other player of a finished match, with what this player can ask: one read for each match of this visit, and another
     * after a read that did not reach the server. */
    rival: (gameId: string): Friend | undefined => rivals.get(`${session?.userId} ${gameId}`),
    async readRival(gameId: string, handle: string): Promise<Friend | undefined> {
      const mark = epoch, key = `${session?.userId} ${gameId}`;
      if (!session || rivals.has(key)) return rivals.get(key);
      rivals.set(key, undefined);
      try {
        const [found] = (await api.friends({ mine: true, handle })).friends, player = found?.user_id == null ? undefined : found;
        if (mark === epoch) rivals.set(key, player);
        return mark === epoch ? player : undefined;
      } catch (error) {
        if (!['NOT_FOUND', 'RATE_LIMITED'].includes(faultOf(error).code ?? '')) rivals.delete(key);
        throw error;
      }
    },
    /** "Add friend" on the card of a finished match: a request, or the yes to theirs. */
    async befriendRival(gameId: string): Promise<'friend' | 'asked'> {
      const key = `${session?.userId} ${gameId}`, player = rivals.get(key)!, { state } = await api.askFriend(friendTarget(player));
      rivals.set(key, { ...player, state });
      void answered(player); return state;
    },
    /** "Invites and friend requests" in Settings; undefined until the server has answered. */
    get takesInvites() { return invitesOn?.user === session?.userId ? invitesOn?.on : undefined; },
    async readTakesInvites() { const user = session!.userId; invitesOn = { user, on: (await api.profile()).accepting_games }; },
    async setTakesInvites(on: boolean) { const user = session!.userId; invitesOn = { user, on: (await api.updateProfile({ accepting_games: on })).accepting_games }; },
    async dismissInvite(invite: InvitationRow) {
      if (session && writer) try { const key = inviteSeenKey(session.userId, invite.invite_id); await writer.write(() => storage.setItem(key, invite.state)); } catch { /* This update can show again. */ }
      inviteUpdates = inviteUpdates.filter(i => i.invite_id !== invite.invite_id);
      options.changed();
    },
    async init() {
      const [returned] = await Promise.all([consumeSignInReturn(returnHost), checkFriends(() => api.status(undefined, 'friends'))]);
      // No stored session: the local home does not load the account library.
      let stored = false; try { stored = !!storage.getItem(AUTH_KEY); } catch { /* Local play works with blocked storage. */ }
      if (returned.status !== 'retry' && (stored || returned.status === 'signed-in')) await signIn();
      // With no account, the matches of the guest seat stand on Home at once, and the server's state follows.
      if (guestHome().length) options.changed();
      void refresh();
      // A provider sign-in that a guest flow started: claim the seat before any account game opens.
      const seat = !app && seats.read();
      if (session && seat && (returned.status === 'signed-in' && returned.session.userId === session.userId && returned.claimSeatId === seat.id
        || returned.status === 'none' && seat.claim?.account === session.userId)) pendingClaim = await claimSeat();
      return returned;
    },
    signIn, refresh, pollHome, stopGame, claimSeat,
    /** The account games that wait for this player now, without the open one. It reads the list only, not each board. */
    async waitingGames(except: string) {
      if (!session) return [];
      const mark = epoch, listed = await api.invitations({ limit: 1 });
      return mark === epoch ? waitingGames(Array.isArray(listed) ? listed : listed.games ?? [], except) : [];
    },
    /** The claim answer of a provider return, one time. */
    takeClaim() { const value = pendingClaim; pendingClaim = undefined; return value; },
    /** The last known join switch (false before any read; always false in the iOS app). */
    get guestJoin() { return !app && joinOn; },
    /** One switch read on this page for the person-game card; true when it is on. */
    readGuestJoin() { return cardRead ??= guestEnabled(); },
    /** The open guest game, or undefined. */
    get guestGame() { return guestPlay ? controller?.gameId : undefined; },
    /** This browser holds a guest seat key (website only). */
    get guestSeat() { return !app && !!seats.read(); },
    /** Who this browser's guest plays with, while somebody is signed in who does not have these games yet. */
    get unkept() { return session ? apart().map(view => personGame(view).name) : []; },
    /** The server refused this browser's key (claimed by an account or expired), and that seat held this game. */
    seatLost(gameId: string) { return !app && seats.lost(gameId); },
    /** This browser's live guest seat holds this game. */
    guestHolds(gameId: string) {
      const seat = app ? null : seats.read();
      return !!seat && (seat.games.includes(gameId) || guestPlay?.key === seat.key && controller?.gameId === gameId);
    },
    /** A provider sign-in of a guest flow: the return claims the seat. */
    startGuestSignIn: (way: Provider) => {
      const seat = seats.read();
      return startSignIn(way, guestTarget(), seat && seat.key === guestPlay?.key ? seat.id : undefined);
    },
    /** The sign-in host of a guest flow. A seat that lives only in memory offers only the email code: a provider
     *  redirect would reload the page and lose the key. */
    guestSignIn() {
      const unsaved = seats.unsaved;
      return { ...host, start: resultHost.startGuestSignIn, ways: unsaved ? async () => (await host.ways()).filter(way => way === 'email') : host.ways,
        ...(unsaved && { possibleWays: (): Way[] => ['email'] }) };
    },
    startAccountSignIn: (way: Provider) => startSignIn(way, YOU_SIGN_IN),
    async open(id: string, change: (state: PeopleState) => void) {
      stopGame();
      // A game of this browser's guest seat (also with an account, after a claim that did not finish). Each join adds its game.
      const seat = app ? null : seats.read();
      if (seat) {
        const mark = guestEpoch, account = session;
        let owns = false;
        if (account) {
          // The same browser can hold both sides. Give the account its own seat first.
          try { owns = await api.hasAccountSeat(id); } catch { owns = true; }
        }
        let holds = seat.games.includes(id);
        if (!owns && !holds && mark === guestEpoch && session === account) {
          try {
            holds = (await guestClient(seat.key).guestStatus()).games.includes(id);
            if (holds) await seats.addGame(id, seat.key);
          } catch (error) {
            if (error instanceof OnlineError && (error.code === 'SEAT_INVALID' || error.code === 'SEAT_CLAIMED')) await seats.drop(seat.key);
            // A failed lookup gives no proof that the saved seat holds this board.
          }
        }
        if (mark !== guestEpoch || session !== account) return;
        if (!owns && holds && seats.read()?.key === seat.key) return openGuest(id, seat, change);
      }
      if (!session) { change({ phase: 'loading', connection: 'auth' } as PeopleState); return; }
      const opening = session, mark = epoch, account = opening.userId, gate = writer;
      const live = async () => {
        current.signal.throwIfAborted();
        const value = await (await auth()).readSession();
        current.signal.throwIfAborted();
        if (!value || value.userId !== account || sessionKey(value) !== sessionKey(opening) || !session || session.userId !== account || sessionKey(session) !== sessionKey(opening) || mark !== epoch) { current.stop(); throw new ObsoleteAction(); }
        return value;
      };
      const scoped = onlineClient({ origin: apiOrigin, fetch: options.fetch, token: async () => (await live()).accessToken });
      const current = peopleController({ server: peopleServer(scoped), storage, userId: account, locks: navigator.locks, current: live, savedDraft: view => storedPlan(storage, account, view) }); controller = current;
      let seen = -1;
      unsubscribe = current.subscribe(state => {
        if (controller !== current) return;
        if (state.view) {
          remember(played(state)!);
          if (state.view.status === 'finished' && state.view.revision !== seen) { seen = state.view.revision; void scoped.record({}, current.signal).then(record => {
            if (controller !== current) return;
            const row = record.history.find(row => row.game_id === id);
            if (row && gate) void gate.write(() => storage.setItem(`kingdown.people-seen.${account}.${id}`, row.finished_at)).catch(() => {});
          }).catch(() => {}); }
        }
        change(current.state());
      });
      stop = current.start(); await current.open(id);
    },
    async saveDraft() {
      if (guestPlay && controller) {
        try { await keepDraft(guestStorage, guestPlay.id, controller.state(), guestPlay.gate); return true; }
        catch { options.toast('This device cannot save your unsent turn. Send it before you close the page.'); return false; }
      }
      if (!session || !controller) return true;
      try { if (!writer) throw new AccountDataClosed(); await keepDraft(storage, session.userId, controller.state(), writer); return true; }
      catch { options.toast('This device cannot save your unsent turn. Send it before you close the page.'); return false; }
    },
    /** The date after which the server deletes this account, while a request waits. */
    get leaving() { return session ? profile?.deletion?.run_after : undefined; },
    async keepAccount() {
      const mark = epoch, me = await api.cancelDeletion();
      if (mark !== epoch) return;
      if (me.deletion) throw new Error('The deletion still waits');
      profile = me; toldLeaving = ''; options.toast(leavingText.kept); options.changed();
    },
    get deletion() {
      const opening = session, mark = epoch, gate = writer, signal = accountCalls();
      let expectedSignOut = false;
      const listeners = new Set<() => void>();
      const keys = ['kingdown.email-code', 'kingdown.account-page.' + opening?.userId, 'kingdown.account-signin'];
      let records: (string | null)[] | undefined;
      try { records = keys.map(key => sessionStorage.getItem(key)); } catch { /* Report incomplete cleanup with the receipt. */ }
      const current = async () => {
        const live = await (await auth()).readSession();
        if (opening && live?.userId === opening.userId && sessionKey(live) === sessionKey(opening) && session === opening && mark === epoch) return live;
        for (const close of listeners) close();
        throw new OnlineError('UNAUTHENTICATED', 401, 'The account changes.');
      };
      return {
        onAccountChange(close: () => void) {
          const changed = (nextUser?: string) => { if (!expectedSignOut || nextUser) close(); };
          listeners.add(close); safetyListeners.add(changed);
          if (!opening || session !== opening || mark !== epoch) close();
          return () => { listeners.delete(close); safetyListeners.delete(changed); };
        },
        async remove() {
          const scoped = onlineClient({ origin: apiOrigin, fetch: options.fetch, session: () => signal, token: async () => (await current()).accessToken });
          const result = await scoped.requestDeletion().catch(asUnauthenticated);
          if (!result.deletion || !Number.isFinite(Date.parse(result.deletion.run_after))) throw new Error('No deletion receipt');
          let localCleared = true;
          try {
            if (!gate) throw new AccountDataClosed();
            await gate.close(() => {
              if (typeof storage.length !== 'number' || !storage.key) throw new Error('Storage cannot list keys');
              return clearDeletedAccount(storage as Storage, opening!.userId);
            }, current);
            if (!records) throw new Error('Storage cannot read sign-in records');
            keys.forEach((key, i) => { if (records[i] !== null && sessionStorage.getItem(key) === records[i]) sessionStorage.removeItem(key); });
          } catch (error) { if (error instanceof OnlineError) throw error; if (error instanceof AccountDataClosed) throw new OnlineError('UNAUTHENTICATED', 401, 'The account changes.'); localCleared = false; }
          // Auth events can reach this tab after the full reply and local cleanup.
          await current();
          expectedSignOut = true;
          const client = await auth();
          const out = await client.signOutSession(opening!).catch(async error => {
            // The request is in. When this device has dropped the session and only the reply to the sign-out is lost, the receipt counts.
            const live = await client.readSession().catch(() => opening);
            if (live && sessionKey(live) === sessionKey(opening!)) throw error;
            return true;
          });
          if (!out) throw new OnlineError('UNAUTHENTICATED', 401, 'The account changes.');
          if (session === opening && mark === epoch) reset();
          options.toast('Deletion requested. To keep your account, sign in before then.');
          return { runAfter: result.deletion.run_after, localCleared };
        },
      };
    },
    async signOut() {
      // The account goes now, not after the auth reply. If that reply fails, new calls of the same session still work.
      // An old account page can still be open after a change in another tab.
      const expected = session;
      if (!expected) return;
      stopGame(); epoch++; closeSafety();
      const client = await auth();
      if (!session || sessionKey(session) !== sessionKey(expected)) return;
      // Bind to the shown session: another tab, or this page, can sign in while the reply waits.
      await client.signOutSession(expected);
      const live = await client.readSession().catch(() => null);
      if (session && sessionKey(session) !== sessionKey(expected) || live && sessionKey(live) !== sessionKey(expected)) return;
      reset();
    },
  };
  return resultHost;
}
export type OnlineHost = ReturnType<typeof onlineHost>;
