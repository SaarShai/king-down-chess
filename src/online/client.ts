/**
 * The website's client of /api (no UI): typed calls and command retries with the same command_id. The shared
 * poll (src/plugin/poll.ts) keeps a game's view fresh. It imports types only, so the website bundle gets no zod
 * and no server code.
 */
import type { AccountNotices, MyProfile, NotifyKind, ReportCategory, Settings } from '../account/profile';
import type { Action, CreateOptions, DraftInput, DraftPreview, ErrorCode, Friend, FriendsPage, InboxEntry, InvitationPage, InvitationRow, Lobby, Preset, RatingPolicy, Reply, View, JoinPreview, HistoryEntry, PlayerRecord } from '../match/protocol';
import type { PlayerSettings } from '../plugin/settings';
import type { Icon } from '../account/profile';
import type { ClaimReply, GuestReply } from '../match/protocol';
import type { ArchivePage, ArchiveKey, ArchiveSource, ArchiveReplay, ArchiveStats, Receipt, SoloRecord } from '../match/archive-format';
import type { InviteLink, StatusReply } from '../api/http';
import { READS } from '../match/readers';
import { CachePolicyUnavailable, withPrivateCachePolicy } from './cache-policy';

export type { InviteLink };
/** The guest seat header (`SEAT_HEADER` in src/api/http.ts; a test checks that both are the same). */
export const SEAT_HEADER = 'X-Kingdown-Seat';
const GAME_PATH = '/api/games/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** The routes that take a seat key (`GUEST_ROUTES` in src/api/http.ts). Each other call needs an account. */
const SEAT_ROUTES = [/^POST \/api\/guest\/join$/, /^GET \/api\/guest$/, new RegExp(`^GET ${GAME_PATH}$`, 'i'), new RegExp(`^POST ${GAME_PATH}/(seen|commands|preview)$`, 'i')];
export const seatRoute = (method: string, path: string) => SEAT_ROUTES.some(route => route.test(`${method} ${path.split('?', 1)[0]}`));
/** One other player: a handle, a game you share with them, or a user ID. */
export type Target = { handle: string } | { game_id: string } | { user_id: string };
export type Report = Target & { target: 'player' | 'handle' | 'message'; category: ReportCategory; intimate_image?: boolean; note?: string; preset?: Preset };
export class OnlineError extends Error {
  constructor(readonly code: ErrorCode, readonly status: number, message: string, /** Refused before it ran: other requests of this player are open. */ readonly busy = false) { super(message); this.name = 'OnlineError'; }
}
export interface ClientOptions {
  /** The session's access token (Supabase `getSession()`); null when signed out. */
  token: () => Promise<string | null>;
  /** The guest seat key: it goes only on a seat route and only with no account token, so a request never has both. */
  seat?: () => string | null;
  /** The signal of the account session. Each call reads it once, at its start: the end of that session ends the call. */
  session?: () => AbortSignal | undefined;
  /** '' on kingdown.dev itself. */
  origin?: string;
  fetch?: typeof fetch;
  /** Tries for one command; each one after the first waits 0.5 s, 1 s, 2 s ... */
  tries?: number;
  wait?: (ms: number) => Promise<void>;
}
/** A network fault, a busy instance or a server fault: the same command can go again. A limit for each minute does not. */
const retryable = (error: unknown) => !(error instanceof OnlineError) || error.status >= 500 || error.busy;
const REQUEST_TIMEOUT_MS = 12_000;

function requestSignal(owners: AbortSignal[], timeoutMs = REQUEST_TIMEOUT_MS): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
  const cleanup = () => clearTimeout(timer);
  if (!owners.length) return { signal: controller.signal, cleanup };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    try {
      return { signal: AbortSignal.any([...owners, controller.signal]), cleanup };
    } catch {
      // Safari before 17.4 has no working AbortSignal.any; fall back to manual listener forwarding.
    }
  }
  const onAbort = () => controller.abort(owners.find(owner => owner.aborted)?.reason);
  if (owners.some(owner => owner.aborted)) onAbort();
  else for (const owner of owners) owner.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => { clearTimeout(timer); for (const owner of owners) owner.removeEventListener('abort', onAbort); },
  };
}

// Keep strict request bodies and the old /status reply intact.
const reader = `?reads=${READS}`;

function transport({ token, seat, session, origin = '', fetch: send = (input, init) => fetch(input, init), tries = 4, wait = ms => new Promise(done => setTimeout(done, ms)) }: ClientOptions) {
  async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, account = session?.()): Promise<T> {
    const owners = [signal, account].filter(owner => owner !== undefined);
    const live = () => { for (const owner of owners) owner.throwIfAborted(); };
    live();
    const bearer = await token();
    live();
    const key = !bearer && seat && seatRoute(method, path) ? seat() : null;
    if (!bearer && !key) throw new OnlineError('UNAUTHENTICATED', 401, 'Sign in to play online');
    const credential: Record<string, string> = bearer ? { Authorization: `Bearer ${bearer}` } : { [SEAT_HEADER]: key! };
    let cleanup = () => {};
    try {
      const response = await withPrivateCachePolicy(() => {
        live();
        const bound = requestSignal(owners);
        cleanup = bound.cleanup;
        return send(origin + path, { method, signal: bound.signal, cache: 'no-store', headers: { ...credential, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
      }, owners).catch(error => {
        live();
        if (error instanceof CachePolicyUnavailable) throw new OnlineError('UNAVAILABLE', 503, error.message);
        throw error;
      });
      live();
      if (response.status === 204) return undefined as T;
      const value = await response.json().catch(() => null);
      live();
      if (!response.ok) throw new OnlineError(value?.code ?? 'UNAVAILABLE', response.status, value?.message ?? `Request failed (${response.status})`, value?.busy === true);
      return value as T;
    } finally {
      cleanup();
    }
  }
  return { call, origin, send, session, tries, wait };
}

/** Separate from the shipped website operations. The archive needs its own rollout. */
export function archiveClient(options: ClientOptions) {
  const { call, session, tries } = transport(options);
  function pause(ms:number, signal?:AbortSignal, account?:AbortSignal) {
    return new Promise<void>((resolve,reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const signals = [signal,account].filter(s => s !== undefined);
      const clear = () => {
        if (timer !== undefined) clearTimeout(timer);
        for (const s of signals) s.removeEventListener('abort',abort);
      };
      function abort() { clear(); reject(signals.find(s => s.aborted)?.reason); }
      if (signals.some(s => s.aborted)) return abort();
      for (const s of signals) s.addEventListener('abort',abort,{once:true});
      function done() { clear(); resolve(); }
      if (options.wait) Promise.resolve().then(() => options.wait!(ms)).then(done,error => {clear();reject(error);});
      else timer = setTimeout(done,ms);
    });
  }
  // The server treats repeated saves and repeated hides as idempotent. Keep the
  // original session for every attempt. A sign-out, conflict or minute limit stops retries.
  async function write(expected: Receipt['status'], path: string, body: unknown, id: string, signal?: AbortSignal) {
    const account = session?.();
    for (let attempt = 1; ; attempt++) {
      signal?.throwIfAborted();
      account?.throwIfAborted();
      try {
        const reply = await call<Receipt>('POST', path, body, signal, account);
        if (typeof reply?.id !== 'string' || reply.id.toLowerCase() !== id.toLowerCase() || reply.status !== expected) {
          throw new OnlineError('UNAVAILABLE', 503, 'Missing match receipt.');
        }
        return { id, status:expected };
      } catch (error) {
        if (!retryable(error) || attempt >= tries || signal?.aborted || account?.aborted) throw error;
        await pause(500 * 2 ** (attempt - 1) * (1 + Math.random()),signal,account);
      }
    }
  }
  return {
    saveSolo: (owner: string, match: SoloRecord, signal?: AbortSignal) =>
      write('stored', '/api/me/archive', { owner, match }, match.id, signal),
    archive: (source: ArchiveSource, before?: string, signal?: AbortSignal) =>
      call<ArchivePage>('GET', '/api/me/archive?' + new URLSearchParams({ source, ...(before && { before }) }), undefined, signal),
    archiveTotals: (source: ArchiveSource, signal?: AbortSignal) =>
      call<ArchiveStats>('GET', '/api/me/archive/totals?source=' + source, undefined, signal),
    replay: ({ source, id }: ArchiveKey, signal?: AbortSignal) =>
      call<ArchiveReplay>('GET', '/api/me/archive/' + encodeURIComponent(id) + '?source=' + source, undefined, signal),
    hideReplay: (owner: string, { source, id }: ArchiveKey, signal?: AbortSignal) =>
      write('hidden', '/api/me/archive/' + encodeURIComponent(id) + '/hide?source=' + source, { owner }, id, signal),
  };
}

export function onlineClient(options: ClientOptions) {
  const { call, origin, send, session, tries, wait } = transport(options);
  return {
    /** The service state with `guest_join` and `guest_counts` (no credential). A failed read gives both false. */
    async status(signal?: AbortSignal, feature: 'guest' | 'friends' = 'guest'): Promise<StatusReply> {
      const bound = requestSignal(signal ? [signal] : []);
      try {
        const response = await send(origin + `/api/status?${feature}=1`, { method: 'GET', signal: bound.signal, cache: 'no-store', credentials: 'omit' });
        const value = response.ok ? await response.json().catch(() => null) : null;
        return value && typeof value === 'object' ? value as StatusReply : { account_access: 'closed', valid_for_ms: 0, guest_join: false, guest_counts: false } as StatusReply;
      } finally { bound.cleanup(); }
    },
    /** Seat the guest on an open link (seat key only). The same key and link again give the same view. */
    async guestJoin(token: string, signal?: AbortSignal): Promise<View> {
      for (let attempt = 1; ; attempt++) {
        try { return await call<View>('POST', '/api/guest/join' + reader, { token }, signal); }
        catch (error) {
          // A whole class can press at once. A random part keeps them from pressing together again.
          if (!(error instanceof OnlineError && error.busy) || attempt >= tries) throw error;
          await wait(500 * 2 ** (attempt - 1) * (1 + Math.random()));
        }
      }
    },
    recoverGuestJoin: (token: string) => call<View>('POST', '/api/guest/join' + reader, { token, recover_only: true }),
    /** The guest's seat and games (seat key only). */
    guestStatus: (signal?: AbortSignal) => call<GuestReply>('GET', '/api/guest', undefined, signal),
    /** Move the guest's seats to the signed-in account (account token only; the key goes in the body). */
    guestClaim: (seat_key: string, signal?: AbortSignal) => call<ClaimReply>('POST', '/api/guest/claim', { seat_key }, signal),
    /** A friend game comes with its invitation. */
    create: (options: CreateOptions, command_id: string = crypto.randomUUID(), signal?: AbortSignal) => call<{ view: View; invite?: InviteLink }>('POST', '/api/games' + reader, { ...options, ...(command_id && { command_id }) }, signal),
    preview: (key: { token: string } | { code: string } | { invite_id: string }, signal?: AbortSignal, resume = false) => call<JoinPreview>('POST', '/api/invites/preview' + (resume ? '?resume=1' : ''), key, signal),
    settings: (changes?: Partial<PlayerSettings>, signal?: AbortSignal) => call<{ archiveVersion?: 1; settings: PlayerSettings; me: { handle: string | null; icon: Icon | null; deletion?: { run_after: string } } }>(changes && Object.keys(changes).length ? 'PATCH' : 'GET', '/api/me/settings', changes && Object.keys(changes).length ? changes : undefined, signal),
    handle: (input: { handle?: string; icon?: Icon; check?: boolean }, signal?: AbortSignal) => call<{ me: { handle: string | null; icon: Icon | null }; available?: boolean }>('POST', '/api/me/handle', input, signal),
    record: (cursor: { before?: string; blocks_after?: string; notices_before?: string } = {}, signal?: AbortSignal) => call<{ handle: string | null; icon: Icon | null; record: PlayerRecord; blocks: { user_id: string; handle: string | null }[]; history: HistoryEntry[]; next_before: string | null; next_blocks_after: string | null } & AccountNotices>('GET', '/api/me/record' + (Object.keys(cursor).length ? '?' + new URLSearchParams(cursor) : ''), undefined, signal),
    lobby: (signal?: AbortSignal) => call<Lobby & { server_now: string }>('GET', '/api/lobby', undefined, signal),
    find: (input: Record<string, unknown>, signal?: AbortSignal) => call<View>('POST', '/api/games/find' + reader, input, signal),
    accept: (gameId: string, rating_policy?: RatingPolicy, signal?: AbortSignal) => call<View>('POST', `/api/games/${encodeURIComponent(gameId)}/accept` + reader, { ...(rating_policy && { rating_policy }) }, signal),
    cancel: (gameId: string, signal?: AbortSignal) => call<View>('POST', `/api/games/${encodeURIComponent(gameId)}/cancel`, {}, signal),
    block: (input: { game_id?: string; user_id?: string; blocked?: boolean }, signal?: AbortSignal) => call<{ blocked: boolean; view?: View }>('POST', '/api/blocks' + reader, input, signal),
    /** The full view (with the rules), or the commands after `since`. */
    hasAccountSeat: (gameId: string) => call<boolean>('GET', `/api/games/${encodeURIComponent(gameId)}?seat_only=1`),
    game: (gameId: string, since?: number, signal?: AbortSignal) => call<View>('GET', `/api/games/${encodeURIComponent(gameId)}${since === undefined ? reader : `?since=${since}`}`, undefined, signal),
    previewDraft: (gameId: string, input: DraftInput, signal?: AbortSignal) => call<DraftPreview>('POST', `/api/games/${encodeURIComponent(gameId)}/preview`, input, signal),
    /** Records activity only when the caller asks for it. */
    seen: (gameId: string, signal?: AbortSignal) => call<void>('POST', `/api/games/${encodeURIComponent(gameId)}/seen`, undefined, signal),
    /** One command; a lost reply sends it again with the same command_id, and the server applies it once. */
    async command(gameId: string, expected_revision: number, action: Action, command_id: string = crypto.randomUUID(), signal?: AbortSignal): Promise<Extract<Reply, { type: 'ack' }>> {
      const account = session?.();
      for (let attempt = 1; ; attempt++) {
        signal?.throwIfAborted();
        try { return await call('POST', `/api/games/${encodeURIComponent(gameId)}/commands` + (action.type === 'choose' || action.type === 'rematch' ? reader : ''), { command_id, expected_revision, action }, signal, account); }
        catch (error) { signal?.throwIfAborted(); account?.throwIfAborted(); if (attempt >= tries || !retryable(error)) throw error; await wait(250 * 2 ** attempt); }
      }
    },
    /** A new invitation; the old one ends. */
    invite: (gameId: string, signalOrInput?: AbortSignal | { recipient_id?: string; recipient_handle?: string; open_link?: true; rotate?: boolean }, signal?: AbortSignal) => {
      const isSignal = signalOrInput instanceof AbortSignal;
      return call<InviteLink>('POST', `/api/games/${encodeURIComponent(gameId)}/invite`, isSignal ? undefined : signalOrInput, isSignal ? signalOrInput : signal);
    },
    redeem: (key: { token: string } | { code: string } | { invite_id: string }, signal?: AbortSignal) => call<View>('POST', '/api/invites/redeem' + reader, key, signal),
    declineInvite: (inviteId: string, signal?: AbortSignal) => call<InvitationRow>('POST', `/api/invites/${encodeURIComponent(inviteId)}/decline`, {}, signal),
    /** With `mine`: your friends and the requests to you, or with a whole name one player and what they are to you. */
    friends: (input: { handle?: string; after?: string; limit?: number; mine?: true } = {}, signal?: AbortSignal) => {
      const query = new URLSearchParams();
      if (input.mine) query.set('mine', '1');
      if (input.handle !== undefined) query.set('handle', input.handle);
      if (input.after !== undefined) query.set('after', input.after);
      if (input.limit !== undefined) query.set('limit', String(input.limit));
      const suffix = query.toString();
      return call<FriendsPage>('GET', `/api/friends${suffix ? `?${suffix}` : ''}`, undefined, signal);
    },
    /** Your active games: your turn first, then the nearest deadline. */
    games: (signal?: AbortSignal) => call<InboxEntry[]>('GET', '/api/me/games', undefined, signal),
    invitations: (cursor: { before?: string; limit?: number } = {}, signal?: AbortSignal) => {
      const query = new URLSearchParams();
      if (cursor.before) query.set('before', cursor.before);
      if (cursor.limit !== undefined) query.set('limit', String(cursor.limit));
      const suffix = query.toString();
      return call<{ games: InboxEntry[]; /** Absent from a server older than the friends. */ friend_requests?: Friend[] } & InvitationPage>('GET', `/api/me/games?invitations=1${suffix ? `&${suffix}` : ''}`, undefined, signal);
    },
    profile: () => call<MyProfile>('GET', '/api/me/profile'),
    updateProfile: (changes: Partial<Settings>) => call<MyProfile>('PATCH', '/api/me/profile', changes),
    setHandle: async (handle: string) => (await call<{ me: Pick<MyProfile, 'handle' | 'icon'> }>('POST', '/api/me/handle', { handle })).me,
    progress: (marks: Record<string, number>, signal?: AbortSignal) => call<{ marks: Record<string, number> }>('POST', '/api/me/progress', { marks }, signal),
    requestDeletion: () => call<MyProfile>('POST', '/api/me/deletion'),
    cancelDeletion: () => call<MyProfile>('DELETE', '/api/me/deletion'),
    notifications: () => call<Record<NotifyKind, { email: boolean; push: boolean }>>('GET', '/api/me/notifications'),
    setNotifications: (changes: Partial<Record<NotifyKind, { email?: boolean; push?: boolean }>>) => call<Record<NotifyKind, { email: boolean; push: boolean }>>('PUT', '/api/me/notifications', changes),
    relations: () => call<{ kind: 'follow' | 'block'; user_id: string; handle: string | null; created_at: string }[]>('GET', '/api/relations'),
    /** Asks a player to be friends, or accepts their request; the reply says which. */
    askFriend: (target: Target & { request_id?: string }) => call<{ state: 'friend' | 'asked' }>('POST', '/api/relations', { kind: 'request_id' in target ? 'accept' : 'follow', ...target }),
    /** `decline` is "Not now" to a friend request. */
    relate: (kind: 'follow' | 'block' | 'decline', target: Target & { request_id?: string }) => call<void>('POST', '/api/relations', { kind, ...target }),
    unrelate: (kind: 'follow' | 'block', target: Target) => call<void>('DELETE', '/api/relations', { kind, ...target }),
    report: (report: Report, signal?: AbortSignal) => call<{ id: number; created_at: string }>('POST', '/api/reports', report, signal),
  };
}
export type OnlineClient = ReturnType<typeof onlineClient>;

