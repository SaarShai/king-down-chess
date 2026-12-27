import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fixtureService } from '../../../../tools/plugin-protocol-fixture';
import { fakeServer, memoryStorage } from '../fake-server';
import { peopleController, type PeopleState } from '../controller';
import { peopleServer } from '../server';
import { onlineClient, SEAT_HEADER } from '../../../online/client';
import { draftKey, onlineOptions, type HostOptions } from './index';
import { guestSeats, SEAT_STORE } from '../guest-seat';
import { guestRecovery } from '../guest';
import { GUEST_GAMES } from '../guest-games';
import { personGame } from './games';
import { receiptKey, receiptOf } from '../receipt';

type Call = { method: string; path: string; url: string; auth: string | null; seat: string | null };
let service: ReturnType<typeof fixtureService>;
beforeEach(() => {
  service = fixtureService();
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  // The controller listens for online and offline on the window; no document, so no poll in this test.
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
});
afterEach(async () => { vi.unstubAllGlobals(); await service.close(); });

/**
 * The guest routes in front of the fixture: a seat key plays as the fixture player "bob" (the server's guest actor in
 * this test), and a claim moves nothing in the fixture, because "bob" is also the account that claims.
 */
async function setup(extra: Partial<HostOptions> = {}) {
  await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
  const created = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') }), link = await service.invite('alice', created.game_id);
  const server = fakeServer(service), calls: Call[] = [], refused = new Set<string>();
  const joined = new Map<string, string>();
  let attempts = 0;
  const control: { loseJoin?: boolean; loseClaim?: boolean; hardStop?: boolean; claim?: { status: number; code: string; message?: string }; guestOn: boolean; countsOn?: boolean; fault?: boolean } = { guestOn: true };
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input), 'http://fake'), headers = new Headers(init.headers), seat = headers.get(SEAT_HEADER), auth = headers.get('Authorization');
    calls.push({ method: init.method ?? 'GET', path: url.pathname, url: String(input), auth, seat });
    if (auth && seat) return Response.json({ code: 'BAD_REQUEST', message: 'Two credentials' }, { status: 400 });
    if (url.searchParams.get('seat_only') === '1') return Response.json(auth === 'Bearer bob');
    if (url.pathname === '/api/status') return Response.json({ account_access: 'open', valid_for_ms: 1, guest_join: control.guestOn, guest_counts: control.countsOn ?? false });
    if (seat) {
      if (control.hardStop) return Response.json({ code: 'GUEST_OFF' }, { status: 403 });
      // A short server fault (the switch read failed): a retryable 503, as the API answers it.
      if (control.fault) return Response.json({ code: 'UNAVAILABLE', message: 'Guest seats do not answer now. Retry.' }, { status: 503 });
      if (refused.has(seat)) return Response.json({ code: 'SEAT_CLAIMED', message: 'This game moved to an account. Sign in to play it.' }, { status: 409 });
      const forward = new Headers(init.headers); forward.delete(SEAT_HEADER); forward.set('Authorization', 'Bearer bob');
      if (url.pathname === '/api/guest') return Response.json({ games: joined.has(seat) ? [created.game_id] : [] });
      if (url.pathname === '/api/guest/join') {
        const input = JSON.parse(String(init.body));
        if (!input.recover_only) attempts++;
        if (joined.get(seat) === input.token) return server.fetch('/api/games/' + created.game_id, { headers: forward });
        if (input.recover_only || !control.guestOn) return Response.json({ code: 'GUEST_OFF' }, { status: 403 });
        const reply = await server.fetch('/api/invites/redeem', { ...init, headers: forward });
        if (reply.ok) joined.set(seat, input.token);
        if (control.loseJoin) throw new Error('Join reply lost');
        return reply;
      }
      return server.fetch(input, { ...init, headers: forward });
    }
    if (url.pathname === '/api/guest/claim') {
      if (control.claim) return Response.json({ code: control.claim.code, message: control.claim.message ?? control.claim.code }, { status: control.claim.status });
      refused.add(JSON.parse(String(init.body)).seat_key);
      if (control.loseClaim) throw new Error('Claim reply lost');
      return Response.json({ games: [created.game_id] });
    }
    return server.fetch(input, init);
  };
  let account: string | null = null;
  const listeners: ((session: unknown) => void)[] = [];
  const auth = async () => ({
    onSession: (listener: (session: unknown) => void) => { listeners.push(listener); return () => {}; },
    readSession: async () => account ? { userId: account, accessToken: account } : null,
    providers: async () => ['google', 'email'],
  }) as never;
  const storage = memoryStorage(), tab = memoryStorage(), opened: [string, string | undefined][] = [];
  const options: HostOptions = { auth, storage, tab, fetch, app: false, rules: () => 'pieces', setRules() {}, changed() {}, open: (id, line) => opened.push([id, line]), home() {}, toast() {}, ...extra };
  const { onlineHost } = await import('./index');
  const signIn = async (host: ReturnType<typeof onlineHost>, userId = 'bob') => {
    account = userId;
    for (const listener of listeners) listener({ user: { id: userId }, access_token: userId });
    await host.signIn();
  };
  const alice = peopleController({ userId: 'alice', storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => 'alice', fetch: server.fetch, wait: async () => {} })) });
  return { created, link, server, calls, get joinAttempts() { return attempts; }, refused, control, storage, tab, opened, options, onlineHost, alice, signIn };
}

it('Play now: the key is stored before the join; the guest plays with only the seat header; Home shows the match and stays signed out', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  const signedOutHome = { invites: host.incomingInvites, updates: host.inviteUpdates, signedIn: host.signedIn, user: host.user, me: host.host.me(), userId: host.userId };
  expect(await host.host.guest!.enabled()).toBe(true);
  await host.host.guest!.join({ token: t.link.token });
  const record = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  expect(record.key).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(record.games).toEqual([t.created.game_id]);
  expect(t.opened).toEqual([[t.created.game_id, undefined]]);
  const join = t.calls.find(call => call.path === '/api/guest/join')!;
  expect(join).toMatchObject({ method: 'POST', seat: record.key, auth: null });

  const states: PeopleState[] = [];
  await host.open(t.created.game_id, state => states.push(state));
  expect(host.guestGame).toBe(t.created.game_id);
  await t.alice.open(t.created.game_id);
  await t.alice.stage(t.alice.state().draft!.at(12, 28)[0]); expect(await t.alice.send()).toBe(true);
  await host.controller!.refresh();
  expect(host.controller!.state().phase).toBe('your-move');
  await host.controller!.stage(host.controller!.state().draft!.at(52, 36)[0]);
  expect(await host.controller!.send()).toBe(true);
  // The receipt key is the guest's local ID; it is gone after the answer.
  expect(t.storage.getItem(receiptKey(record.id))).toBeNull();
  await t.alice.refresh(); expect(t.alice.state().phase).toBe('your-move');

  const seatCalls = t.calls.filter(call => call.seat);
  expect(seatCalls.some(call => call.path.endsWith('/commands'))).toBe(true);
  expect(t.calls.every(call => !(call.seat && call.auth))).toBe(true);
  expect(t.calls.every(call => !call.url.includes(record.key))).toBe(true);
  // Home reads these: a guest game gives no session and no invites, only its own row.
  expect({ invites: host.incomingInvites, updates: host.inviteUpdates, signedIn: host.signedIn, user: host.user, me: host.host.me(), userId: host.userId }).toEqual(signedOutHome);
  expect(host.views.map(view => view.game_id)).toEqual([t.created.game_id]);
  host.stopGame();
});

/** The browser closes and opens again at the plain address: a new page with the same storage. */
async function comeBack(t: Awaited<ReturnType<typeof setup>>) {
  const changed = vi.fn(), host = t.onlineHost({ ...t.options, changed });
  await host.init();
  return { host, changed, rows: () => host.views.map(personGame) };
}
async function playedAsGuest() {
  const t = await setup(), host = t.onlineHost(t.options), id = t.created.game_id;
  await host.host.guest!.join({ token: t.link.token });
  await host.open(id, () => {}); await t.alice.open(id);
  await t.alice.stage(t.alice.state().draft!.at(12, 28)[0]); expect(await t.alice.send()).toBe(true);
  await host.controller!.refresh();
  return { t, host, id };
}
const row = { name: 'alice', state: 'playing' };

it('a guest who closed the browser finds the match on Home, at the own turn and at the friend\'s turn', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  const mine = await comeBack(t);
  // The last known row stands before the server answers, with its small board.
  expect(mine.rows()).toMatchObject([{ ...row, id, mine: true, status: 'Your turn' }]);
  expect(mine.rows()[0].preview).not.toBeNull(); expect(mine.changed).toHaveBeenCalled();
  expect(mine.host.signedIn).toBe(false);
  // The row opens the match with the seat of this browser.
  await mine.host.open(id, () => {});
  expect(mine.host.guestGame).toBe(id);
  await mine.host.controller!.stage(mine.host.controller!.state().draft!.at(52, 36)[0]);
  expect(await mine.host.controller!.send()).toBe(true);
  mine.host.stopGame();
  const theirs = await comeBack(t);
  expect(theirs.rows()).toMatchObject([{ ...row, id, mine: false, status: 'Their turn' }]);
  // The friend moves while Home is open: the next look shows the turn, and an unchanged look draws nothing.
  await theirs.host.refresh(); theirs.changed.mockClear();
  await theirs.host.pollHome(); expect(theirs.changed).not.toHaveBeenCalled();
  await t.alice.refresh(); await t.alice.stage(t.alice.state().draft!.at(11, 27)[0]); expect(await t.alice.send()).toBe(true);
  await theirs.host.pollHome();
  expect(theirs.changed).toHaveBeenCalledTimes(1); expect(theirs.rows()).toMatchObject([{ id, mine: true, status: 'Your turn' }]);
});

it('a seat from before this row existed finds its match through the server', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame(); t.storage.removeItem(GUEST_GAMES);
  const back = await comeBack(t);
  await back.host.refresh();
  expect(back.rows()).toMatchObject([{ ...row, id, mine: true }]); expect(back.changed).toHaveBeenCalled();
});

it.each(['offline', 'fault', 'hardStop'] as const)('a read that fails (%s) keeps the last known row of a guest', async kind => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  if (kind === 'offline') t.server.offline = true; else t.control[kind] = true;
  const back = await comeBack(t);
  await back.host.refresh(); await back.host.pollHome();
  expect(back.rows()).toMatchObject([{ ...row, id, mine: true }]);
  expect(back.host.guestSeat).toBe(true);
});

it('a match that ended while the guest was away shows its result for a day', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame(); expect(await t.alice.resign()).toBe(true);
  const back = await comeBack(t);
  await back.host.refresh();
  expect(back.rows()).toMatchObject([{ id, state: 'finished', mine: false, status: 'You win' }]);
  vi.useFakeTimers({ now: Date.now() + 86_400_001, toFake: ['Date'] });
  try {
    expect(back.rows()).toEqual([]);
    // The server still lists it; it does not come back.
    await back.host.refresh(); expect(back.rows()).toEqual([]);
  } finally { vi.useRealTimers(); }
});

it('a seat that an account took over leaves Home, here and in a browser that comes back later', async () => {
  const { t, host, id } = await playedAsGuest();
  const key = JSON.parse(t.storage.getItem(SEAT_STORE)!).key;
  host.stopGame();
  // Taken over from another device: this browser hears it at its next look.
  t.refused.add(key);
  const back = await comeBack(t);
  await back.host.refresh();
  expect(back.rows()).toEqual([]); expect(back.host.guestSeat).toBe(false); expect(back.host.seatLost(id)).toBe(true);
  expect(t.storage.getItem(GUEST_GAMES)).toBeNull(); expect(back.changed).toHaveBeenCalled();
});

it('a sign-in on Home keeps the guest\'s match there: it opens with the seat of this browser, and its state follows', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  await service.handle('carol', { handle: 'carol' });
  const { host: home, rows, changed } = await comeBack(t);
  await t.signIn(home, 'carol'); await home.refresh();
  expect(home.signedIn).toBe(true);
  expect(rows()).toMatchObject([{ ...row, id, mine: true, status: 'Your turn' }]);
  // The match is still the guest's: nothing moved to the account.
  expect(t.calls.some(call => call.path === '/api/guest/claim')).toBe(false);
  await home.open(id, () => {});
  expect(home.guestGame).toBe(id);
  await home.controller!.stage(home.controller!.state().draft!.at(52, 36)[0]);
  expect(await home.controller!.send()).toBe(true);
  home.stopGame();
  expect(rows()).toMatchObject([{ id, mine: false, status: 'Their turn' }]);
  await t.alice.refresh(); await t.alice.stage(t.alice.state().draft!.at(11, 27)[0]); expect(await t.alice.send()).toBe(true);
  changed.mockClear(); await home.pollHome();
  await vi.waitFor(() => expect(rows()).toMatchObject([{ id, mine: true, status: 'Your turn' }]));
  expect(changed).toHaveBeenCalled();
  expect(t.calls.every(call => !(call.seat && call.auth))).toBe(true);
});

it('names the games to keep after a sign-in, and one claim moves them', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  await service.handle('carol', { handle: 'carol' });
  const { host: home } = await comeBack(t);
  expect(home.unkept).toEqual([]); // Nobody is signed in: there is no account to keep them in.
  await t.signIn(home, 'carol'); await home.refresh();
  expect(home.unkept).toEqual(['alice']);
  expect(await home.claimSeat()).toMatchObject({ ok: true, games: [id] }); await home.refresh();
  expect(home.unkept).toEqual([]);
  expect(t.calls.filter(call => call.path === '/api/guest/claim')).toHaveLength(1);
});

it('a match that the account holds too stands on Home once', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  const { host: home, rows } = await comeBack(t);
  await t.signIn(home, 'bob'); await home.refresh();
  expect(rows().map(game => game.id)).toEqual([id]);
});

it('a signed-in player who opens the old link again comes back to the guest\'s match', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  await service.handle('carol', { handle: 'carol' });
  await t.signIn(host, 'carol');
  expect(await host.host.guest!.resume!({ token: t.link.token })).toBe(id);
  expect(await host.host.guest!.resume!({ token: 'z'.repeat(43) })).toBeUndefined();
});

it('Home keeps the pending claim while its reply is lost: the next try still moves the saved command', async () => {
  const { t, host, id } = await playedAsGuest();
  host.stopGame();
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!), receipt = JSON.stringify(receiptOf(id, 2, { type: 'resign' }, 'original-command'));
  t.storage.setItem(receiptKey(seat.id), receipt);
  await t.signIn(host);
  t.control.loseClaim = true;
  expect(await host.claimSeat()).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  await host.refresh(); await host.pollHome();
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toMatchObject({ key: seat.key, claim: { account: 'bob', receipt } });
  t.control.loseClaim = false;
  expect(await host.claimSeat()).toMatchObject({ ok: true, games: [id] });
  expect(t.storage.getItem(receiptKey('bob'))).toBe(receipt);
});

it('a claim in this browser takes the guest\'s row away: the account has the match', async () => {
  const { t, host } = await playedAsGuest();
  await t.signIn(host);
  expect((await host.claimSeat()).ok).toBe(true);
  expect(t.storage.getItem(GUEST_GAMES)).toBeNull();
  host.stopGame();
});

it('a reload with the stored key opens the same game as the guest; a lost connection retries as for an account', async () => {
  const t = await setup(), first = t.onlineHost(t.options);
  await first.host.guest!.join({ token: t.link.token }); first.stopGame();
  const key = JSON.parse(t.storage.getItem(SEAT_STORE)!).key;
  const again = t.onlineHost(t.options);
  await again.open(t.created.game_id, () => {});
  expect(again.guestGame).toBe(t.created.game_id);
  t.server.offline = true;
  for (let i = 0; i < 3; i++) await again.controller!.refresh();
  expect(again.controller!.state().connection).toBe('down');
  t.server.offline = false;
  await again.controller!.refresh();
  expect(again.controller!.state().view?.game_id).toBe(t.created.game_id);
  expect(again.controller!.state().connection).toBe('online');
  expect(t.calls.filter(call => call.path === `/api/games/${t.created.game_id}`).every(call => call.seat === key)).toBe(true);
  again.stopGame();
});

it('a short server fault (503) keeps the guest game and its key: no sign-in or lost-seat state, and the page retries', async () => {
  const t = await setup(), host = t.onlineHost(t.options), id = t.created.game_id;
  // The landing join: the key is stored before the call and stays after a fault; the same key joins on the retry.
  t.control.fault = true;
  await expect(host.host.guest!.join({ token: t.link.token })).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
  const key = JSON.parse(t.storage.getItem(SEAT_STORE)!).key;
  t.control.fault = false;
  await host.host.guest!.join({ token: t.link.token });
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toMatchObject({ key, games: [id] });
  await host.open(id, () => {});
  await t.alice.open(id);
  await t.alice.stage(t.alice.state().draft!.at(12, 28)[0]); expect(await t.alice.send()).toBe(true);
  await host.controller!.refresh();
  // Stage while the worker can still answer. A failed preview must never create a local move.
  expect(await host.controller!.stage(host.controller!.state().draft!.at(52, 36)[0])).toBe(true);
  // The poll and the send meet the fault: the page is down, not signed out, and the seat holds its game.
  t.control.fault = true;
  // Poll faults stay quiet until the third in a row, as for an account.
  for (let i = 0; i < 3; i++) await host.controller!.refresh();
  expect(host.controller!.state().connection).toBe('down');
  expect(host.controller!.state().draft!.actions).toEqual(['e7-e5']);
  expect(await host.controller!.send()).toBe(false);
  expect(host.controller!.state().connection).toBe('down');
  expect([host.guestSeat, host.guestGame, host.guestHolds(id), host.seatLost(id)]).toEqual([true, id, true, false]);
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toMatchObject({ key, games: [id] });
  // The fault ends: the next poll goes on with the same key, and Send again takes the kept turn to the server.
  t.control.fault = false;
  await host.controller!.refresh();
  expect(host.controller!.state().connection).toBe('online');
  expect(await host.controller!.send()).toBe(true);
  await t.alice.refresh(); expect(t.alice.state().phase).toBe('your-move');
  host.stopGame();
});

it('a key that the server refuses goes: the game page shows the sign-in state and the seat is lost', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  await host.open(t.created.game_id, () => {});
  t.refused.add(JSON.parse(t.storage.getItem(SEAT_STORE)!).key);
  await host.controller!.refresh();
  expect(host.controller!.state().connection).toBe('auth');
  expect(host.seatLost(t.created.game_id)).toBe(true); expect(host.guestSeat).toBe(false);
  // Only the refused seat's games are lost: another game page keeps main's sign-in state.
  expect(host.seatLost('another-game')).toBe(false);
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toEqual({ lost: true, id: expect.stringMatching(/^guest-/), games: [t.created.game_id] });
  host.stopGame();
  // A reload keeps the lost mark: the page shows the sign-in state of a lost seat.
  const reload = t.onlineHost(t.options), states: PeopleState[] = [];
  expect(reload.seatLost(t.created.game_id)).toBe(true); expect(reload.seatLost('another-game')).toBe(false);
  await reload.open(t.created.game_id, state => states.push(state));
  expect(states.at(-1)).toMatchObject({ connection: 'auth' }); expect(reload.guestGame).toBeUndefined();
  // A new Play now makes a new key and clears the mark.
  const before = t.storage.getItem(SEAT_STORE);
  await reload.host.guest!.join({ token: t.link.token }).catch(() => {});
  expect(t.storage.getItem(SEAT_STORE)).not.toBe(before);
});

it('a second tab on the guest game: after the claim in the first tab, the seat no longer holds the game', async () => {
  const t = await setup(), first = t.onlineHost(t.options), id = t.created.game_id;
  await first.host.guest!.join({ token: t.link.token });
  const second = t.onlineHost(t.options);
  await second.open(id, () => {});
  expect([second.guestGame, second.guestHolds(id)]).toEqual([id, true]);
  await t.signIn(first);
  expect((await first.claimSeat()).ok).toBe(true);
  await t.signIn(second);
  await second.controller!.refresh();
  expect(second.controller!.state().connection).toBe('auth');
  // The page then opens the game again as the account (guestRecovery 'reopen'), not Sign in again.
  expect([second.signedIn, second.guestGame, second.guestHolds(id), second.seatLost(id)]).toEqual([true, id, false, false]);
  second.stopGame();
});

it('keeps both pending command records when a claim must wait for a guest move', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  await t.signIn(host);
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  t.storage.setItem(receiptKey(seat.id), 'guest command');
  t.storage.setItem(receiptKey('bob'), 'account command');
  expect(await host.claimSeat()).toMatchObject({ ok: false, code: 'PENDING_COMMAND' });
  expect(t.calls.some(call => call.path === '/api/guest/claim')).toBe(false);
  expect(t.storage.getItem(receiptKey(seat.id))).toBe('guest command');
  expect(t.storage.getItem(receiptKey('bob'))).toBe('account command');
  expect(host.guestHolds(t.created.game_id)).toBe(true);
});

it('moves a pending command to the account with the exact game and command IDs', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  const saved = JSON.stringify(receiptOf(t.created.game_id, 2, { type: 'resign' }, 'pending-command'));
  t.storage.setItem(receiptKey(seat.id), saved);
  await t.signIn(host);
  expect(await host.claimSeat()).toMatchObject({ ok: true, games: [t.created.game_id] });
  expect(t.storage.getItem(receiptKey('bob'))).toBe(saved);
  expect(t.storage.getItem(receiptKey(seat.id))).toBeNull();
});

it('a sign-in does not stop the guest game; the claim moves the seat, its records and the page to the account', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  await host.open(t.created.game_id, () => {});
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  t.storage.setItem(draftKey(seat.id, t.created.game_id), '{"revision":1,"actions":[]}');
  await t.signIn(host);
  expect(host.signedIn).toBe(true); expect(host.guestGame).toBe(t.created.game_id);
  const outcome = await host.claimSeat();
  expect(outcome).toEqual({ ok: true, games: [t.created.game_id], game: t.created.game_id });
  expect(t.storage.getItem(SEAT_STORE)).toBeNull(); expect(host.guestGame).toBeUndefined();
  expect(t.storage.getItem(draftKey('bob', t.created.game_id))).toBe('{"revision":1,"actions":[]}');
  expect(t.storage.getItem(draftKey(seat.id, t.created.game_id))).toBeNull();
  const claim = t.calls.find(call => call.path === '/api/guest/claim')!;
  expect(claim).toMatchObject({ auth: 'Bearer bob', seat: null });
  // The game opens again as the account's game.
  const before = t.calls.length;
  await host.open(t.created.game_id, () => {});
  expect(host.guestGame).toBeUndefined(); expect(host.controller!.state().view?.game_id).toBe(t.created.game_id);
  expect(t.calls.slice(before).every(call => call.auth === 'Bearer bob' && !call.seat)).toBe(true);
  host.stopGame();
});

it.each([['OWN_GAME', 409, true], ['HANDLE_NEEDED', 409, true], ['FRIEND_GAME_LIMIT', 409, true], ['FORBIDDEN', 403, true], ['SEAT_CLAIMED', 409, false]] as const)('a refused claim (%s) keeps the guest game, and drops only a claimed key', async (code, status, kept) => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  await host.open(t.created.game_id, () => {});
  await t.signIn(host);
  t.control.claim = { status, code };
  expect(await host.claimSeat()).toMatchObject({ ok: false, code });
  expect(host.guestSeat).toBe(kept);
  expect(host.guestGame).toBe(kept ? t.created.game_id : undefined);
  // The fixture account also owns this game. It gets its account seat on reload.
  if (kept) { await host.open(t.created.game_id, () => {}); expect(host.guestGame).toBeUndefined(); }
  host.stopGame();
});

it('a seat that lives only in memory offers only the sign-ins that stay on the page: a provider redirect would lose it', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  await host.host.guest!.join({ token: t.link.token });
  expect(await host.guestSignIn().ways()).toEqual(['google', 'email']);
  const full = { ...memoryStorage(), setItem() { throw new Error('QuotaExceededError'); } };
  const kept = t.onlineHost({ ...t.options, storage: full });
  await kept.host.guest!.join({ token: t.link.token }).catch(() => {});
  expect(kept.guestSeat).toBe(true);
  expect(await kept.guestSignIn().ways()).toEqual(['email']);
  expect(kept.guestSignIn().possibleWays?.()).toEqual(['email']); // the sheet keeps a place for this way only
  kept.stopGame(); host.stopGame();
});

it('a provider sign-in of a guest flow marks the tab and returns to the game while it plays, else to Play a person', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', Object.assign(new URL('https://kingdown.test/next.html'), { assign }));
  const t = await setup(), started: string[] = [];
  const auth = async () => ({
    onSession: () => () => {}, readSession: async () => null,
    startAccountSignIn: async (way: string) => { started.push(way); return { url: 'https://auth.test/start', flowId: 'flow-12345678' }; },
  }) as never;
  const host = t.onlineHost({ ...t.options, auth });
  expect(await host.claimSeat()).toMatchObject({ ok: false, code: 'NO_SEAT' });
  await host.host.guest!.join({ token: t.link.token });
  await host.open(t.created.game_id, () => {});
  const target = () => JSON.parse(t.tab.getItem('kingdown.account-signin')!).target;
  await expect(host.startGuestSignIn('google')).resolves.toBe('redirecting');
  expect(JSON.parse(t.tab.getItem('kingdown.account-signin')!)).toMatchObject({ flow: 'flow-12345678', claimSeatId: JSON.parse(t.storage.getItem(SEAT_STORE)!).id }); expect(started).toEqual(['google']); expect(assign).toHaveBeenCalledWith('https://auth.test/start');
  expect(target()).toBe(`/g/${t.created.game_id}`);
  // A finished game (the result card): the return opens "Play a person", whose sheet sends the link.
  await t.alice.open(t.created.game_id); expect(await t.alice.resign()).toBe(true);
  await host.controller!.refresh(); expect(host.controller!.state().view?.status).toBe('finished');
  await host.startGuestSignIn('google');
  expect(target()).toBe('/play/friend');
  host.stopGame();
});

it('a failed Keep sign-in followed by a Settings provider return sends zero claims', async () => {
  const page = Object.assign(new URL('https://kingdown.test/next.html'), { assign: vi.fn() });
  vi.stubGlobal('location', page);
  const t = await setup(), account = { userId: 'bob', accessToken: 'bob' };
  const start = vi.fn().mockRejectedValueOnce(new Error('Provider unavailable'))
    .mockResolvedValue({ flowId: 'settings-flow', url: 'https://auth.test/start' });
  const auth = async () => ({ onSession() {}, readSession: async () => account, startAccountSignIn: start, finishAccountSignIn: async () => account }) as never;
  const host = t.onlineHost({ ...t.options, auth });
  await host.host.guest!.join({ token: t.link.token });
  await host.open(t.created.game_id, () => {});
  await expect(host.startGuestSignIn('google')).rejects.toThrow('Provider unavailable');
  expect(t.tab.getItem('kingdown.account-signin')).toBeNull();
  await expect(host.startAccountSignIn('google')).resolves.toBe('redirecting');
  page.search = '?code=one-use-code&sb_flow_id=settings-flow';
  host.stopGame();
  const returned = t.onlineHost({ ...t.options, auth });
  expect(await returned.init()).toMatchObject({ status: 'signed-in', route: { screen: 'you' } });
  expect(t.calls.filter(call => call.path === '/api/guest/claim')).toHaveLength(0);
  expect(returned.guestSeat).toBe(true);
});

it.each(['drain', 'hard stop'])('reopens after a lost join reply and claims with the saved key during %s', async mode => {
  const t = await setup(), first = t.onlineHost(t.options), invite = { token: t.link.token };
  t.control.loseJoin = true;
  await expect(first.host.guest!.join(invite)).rejects.toThrow('Join reply lost');
  const saved = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  expect(saved.games).toEqual([]);
  t.control.guestOn = false;
  t.control.hardStop = mode === 'hard stop';
  const again = t.onlineHost(t.options);
  if (!t.control.hardStop) expect(await again.host.guest!.enabled(invite)).toBe(true);
  await again.open(t.created.game_id, () => {});
  if (t.control.hardStop) {
    expect(again.guestGame).toBeUndefined();
    expect(JSON.parse(t.storage.getItem(SEAT_STORE)!).games).toEqual([]);
  } else {
    expect(again.guestGame).toBe(t.created.game_id);
    expect(again.controller!.state().view?.game_id).toBe(t.created.game_id);
  }
  await t.signIn(again);
  expect(await again.claimSeat()).toMatchObject({ ok: true, games: [t.created.game_id] });
});

it('offers Keep on a locally verified guest board during a hard stop', async () => {
  const t = await setup(), host = t.onlineHost(t.options), id = t.created.game_id;
  await host.host.guest!.join({ token: t.link.token });
  t.control.hardStop = true;
  await host.open(id, () => {});
  expect(host.controller!.state().connection).toBe('auth');
  expect(host.guestGame).toBe(id);
  expect(host.guestHolds(id)).toBe(true);
  await t.signIn(host);
  expect(await host.claimSeat()).toEqual({ ok: true, games: [id], game: id });
});

it('recovers an active Daily board after twenty newer games evict its local ID', async () => {
  const t = await setup(), first = t.onlineHost(t.options), id = t.created.game_id;
  await first.host.guest!.join({ token: t.link.token });
  const seats = guestSeats({ storage: t.storage });
  for (let i = 0; i < 20; i++) await seats.addGame(crypto.randomUUID());
  expect(seats.read()?.games).not.toContain(id);
  t.control.guestOn = false;
  const again = t.onlineHost(t.options);
  await again.open(id, () => {});
  expect(t.calls.some(call => call.path === '/api/guest' && call.seat === seats.read()?.key)).toBe(true);
  expect(again.controller!.state().view?.game_id).toBe(id);
  expect(again.controller!.state().view?.speed).toBe('daily');
  expect(again.guestHolds(id)).toBe(true);
  again.stopGame();
});

it.each(['lost reply', 'account storage full'])('a second tab keeps the original receipt after claim and %s', async fault => {
  const t = await setup();
  let failWrite = fault === 'account storage full';
  const options = { ...t.options, storage: { ...t.storage, setItem(key: string, value: string) {
    if (failWrite && key === receiptKey('bob')) throw new Error('Storage full');
    t.storage.setItem(key, value);
  } } };
  const first = t.onlineHost(options), second = t.onlineHost({ ...options, tab: memoryStorage() });
  const id = t.created.game_id;
  await first.host.guest!.join({ token: t.link.token });
  await second.open(id, () => {});
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  const receipt = JSON.stringify(receiptOf(id, 2, { type: 'resign' }, 'original-command'));
  t.storage.setItem(receiptKey(seat.id), receipt);
  await t.signIn(first);
  t.control.loseClaim = fault === 'lost reply';
  expect(await first.claimSeat()).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  expect(t.refused.has(seat.key)).toBe(true);
  await second.controller!.refresh();
  expect(second.controller!.state().connection).toBe('auth');
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toMatchObject({ key: seat.key, claim: { account: 'bob', receipt } });
  const other = t.onlineHost({ ...options, auth: async () => ({
    onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }),
  }) as never });
  await other.signIn();
  expect(await other.claimSeat()).toMatchObject({ ok: false, code: 'CLAIM_ACCOUNT' });
  expect(t.calls.filter(call => call.path === '/api/guest/claim')).toHaveLength(1);
  t.control.loseClaim = false;
  failWrite = false;
  const retry = t.onlineHost(t.options);
  await t.signIn(retry);
  expect(await retry.claimSeat()).toMatchObject({ ok: true, games: [id] });
  expect(t.storage.getItem(receiptKey('bob'))).toBe(receipt);
  expect(t.storage.getItem(receiptKey(seat.id))).toBeNull();
  expect(t.storage.getItem(SEAT_STORE)).toBeNull();
  second.stopGame();
});

it('a stale tab with a failed game ID write preserves a later claim and its original receipt', async () => {
  const t = await setup(), id = t.created.game_id, invite = { token: t.link.token };
  let failed = false;
  const first = t.onlineHost({ ...t.options, storage: { ...t.storage, setItem(key, value) {
    if (!failed && key === SEAT_STORE && JSON.parse(value).games.includes(id)) {
      failed = true;
      throw new Error('Storage full');
    }
    t.storage.setItem(key, value);
  } } });
  await first.host.guest!.join(invite);
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  expect(failed).toBe(true);
  expect(seat.games).toEqual([]);
  await first.open(id, () => {});

  const second = t.onlineHost({ ...t.options, tab: memoryStorage() });
  await second.host.guest!.join(invite);
  const receipt = JSON.stringify(receiptOf(id, 2, { type: 'resign' }, 'original-command'));
  t.storage.setItem(receiptKey(seat.id), receipt);
  await t.signIn(second);
  t.control.loseClaim = true;
  expect(await second.claimSeat()).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  const pending = t.storage.getItem(SEAT_STORE)!;
  expect(JSON.parse(pending)).toEqual({ ...seat, games: [id], claim: { account: 'bob', receipt } });
  await first.controller!.refresh();
  expect(first.controller!.state().connection).toBe('auth');
  expect(t.storage.getItem(SEAT_STORE)).toBe(pending);

  t.control.loseClaim = false;
  const third = t.onlineHost({ ...t.options, tab: memoryStorage() });
  await t.signIn(third);
  expect(await third.claimSeat()).toMatchObject({ ok: true, games: [id] });
  expect(t.storage.getItem(receiptKey('bob'))).toBe(receipt);
  first.stopGame();
});

it.each([false, true])('an OWN_GAME retry releases the opponent binding and the eligible account keeps the receipt (claim copy only: %s)', async claimCopyOnly => {
  const t = await setup(), host = t.onlineHost(t.options), id = t.created.game_id;
  await host.host.guest!.join({ token: t.link.token });
  const seat = JSON.parse(t.storage.getItem(SEAT_STORE)!);
  const receipt = JSON.stringify(receiptOf(id, 2, { type: 'resign' }, 'original-command'));
  t.storage.setItem(receiptKey(seat.id), receipt);
  await t.signIn(host, 'alice');
  t.control.claim = { status: 503, code: 'UNAVAILABLE' };
  expect(await host.claimSeat()).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!)).toMatchObject({ claim: { account: 'alice', receipt } });

  if (claimCopyOnly) t.storage.removeItem(receiptKey(seat.id));
  t.control.claim = { status: 409, code: 'OWN_GAME' };
  expect(await host.claimSeat()).toMatchObject({ ok: false, code: 'OWN_GAME' });
  expect(t.storage.getItem(receiptKey(seat.id))).toBe(receipt);
  expect(JSON.parse(t.storage.getItem(SEAT_STORE)!).key).toBe(seat.key);
  await t.signIn(host, 'bob');
  t.control.claim = undefined;
  expect(await host.claimSeat()).toMatchObject({ ok: true, games: [id] });
  expect(t.calls.filter(call => call.path === '/api/guest/claim').map(call => call.auth))
    .toEqual(['Bearer alice', 'Bearer alice', 'Bearer bob']);
  expect(t.storage.getItem(receiptKey('bob'))).toBe(receipt);
});

it('a provider return opens the account board during a hard stop and sends zero claims for the guest board', async () => {
  const t = await setup(), board = await service.create('bob', { kind: 'friend', options: onlineOptions('pieces') });
  const id = board.game_id, page = Object.assign(new URL('https://kingdown.test/next.html#online=' + id), { assign: vi.fn() });
  vi.stubGlobal('location', page);
  const account = { userId: 'bob', accessToken: 'bob' };
  let signedIn = false;
  const auth = async () => ({
    onSession() {}, readSession: async () => signedIn ? account : null,
    startAccountSignIn: async () => ({ flowId: 'board-flow', url: 'https://auth.test/start' }),
    finishAccountSignIn: async () => { signedIn = true; return account; },
  }) as never;
  const host = t.onlineHost({ ...t.options, auth });
  await host.host.guest!.join({ token: t.link.token });
  const saved = t.storage.getItem(SEAT_STORE)!;
  expect(JSON.parse(saved).games).toEqual([t.created.game_id]);
  t.control.hardStop = true;
  const states: PeopleState[] = [];
  await host.open(id, state => states.push(state));
  expect(t.calls.some(call => call.path === '/api/guest' && call.seat === JSON.parse(saved).key)).toBe(true);
  expect(states.at(-1)?.connection).toBe('auth');
  const recovery = guestRecovery({ auth: true, signedIn: host.signedIn, guestGame: host.guestGame === id, holds: host.guestHolds(id), lost: host.seatLost(id) });
  expect(recovery).toBe('main');
  await host.host.start('google');
  page.search = '?code=one-use-code&sb_flow_id=board-flow';
  page.hash = '';
  const returned = t.onlineHost({ ...t.options, auth });
  const result = await returned.init();
  expect(result).toMatchObject({ status: 'signed-in', route: { screen: 'game', gameId: id } });
  if (result.status !== 'signed-in' || result.route.screen !== 'game') throw new Error('Missing board route');
  await returned.open(result.route.gameId, () => {});
  expect(returned.controller!.state().view?.game_id).toBe(id);
  expect(returned.guestGame).toBeUndefined();
  expect(t.calls.filter(call => call.path === '/api/guest/claim')).toHaveLength(0);
  expect(t.storage.getItem(SEAT_STORE)).toBe(saved);
  returned.stopGame();
});

it('in the iOS app there is no guest path: no switch read, no Play now, a stored key opens nothing', async () => {
  const t = await setup({ app: true }), host = t.onlineHost(t.options);
  expect(host.host.guest).toBeUndefined();
  t.storage.setItem(SEAT_STORE, JSON.stringify({ key: 'k'.repeat(43), id: 'guest-0b0f7c1e-3a4b-4c5d-8e9f-0123456789ab', games: [t.created.game_id] }));
  const states: PeopleState[] = [];
  await host.open(t.created.game_id, state => states.push(state));
  expect(states.at(-1)).toMatchObject({ connection: 'auth' });
  expect(host.guestSeat).toBe(false); expect(host.guestGame).toBeUndefined();
  expect(t.calls.filter(call => call.seat)).toEqual([]);
  expect(t.calls.filter(call => call.path === '/api/status')).toEqual([]);
});

it('the switch read off gives no offer, and asks again later', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  t.control.guestOn = false;
  expect(await host.host.guest!.enabled()).toBe(false);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5001);
  t.control.guestOn = true;
  expect(await host.host.guest!.enabled()).toBe(true);
});

it('the person card reads the join switch once on a page; off and the iOS app keep main\'s New game', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  t.control.guestOn = false;
  expect(host.guestJoin).toBe(false);
  expect(await host.readGuestJoin()).toBe(false);
  t.control.guestOn = true;
  // One read for the card on this page: the answer stays.
  expect(await host.readGuestJoin()).toBe(false);
  expect(t.calls.filter(call => call.path === '/api/status').length).toBe(1);
  const on = t.onlineHost(t.options);
  expect(await on.readGuestJoin()).toBe(true); expect(on.guestJoin).toBe(true);
  const app = (await setup({ app: true })).onlineHost({ ...t.options, app: true });
  expect(await app.readGuestJoin()).toBe(false); expect(app.guestJoin).toBe(false);
});

it('opens a signed-out invitation without loading the account client or sending a preview', async () => {
  const t = await setup(), auth = vi.fn(t.options.auth!), host = t.onlineHost({ ...t.options, auth });
  await host.init();
  await expect(host.host.preview({ token: t.link.token })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(auth).not.toHaveBeenCalled();
  expect(t.calls.some(call => call.path === '/api/invites/preview')).toBe(false);
});

it('the landing beacon follows the counts switch: both switches off send nothing, as on main', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  t.control.guestOn = false;
  expect([await host.host.guest!.enabled(), await host.host.guest!.counts!()]).toEqual([false, false]);
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5001);
  t.control.countsOn = true;
  expect(await host.host.guest!.counts!()).toBe(true);
  now.mockReturnValue(Date.now() + 5001);
  // One read serves the offer and the beacon while the join switch is on.
  t.control.guestOn = true;
  const before = t.calls.filter(call => call.path === '/api/status').length;
  expect([await host.host.guest!.enabled(), await host.host.guest!.counts!()]).toEqual([true, true]);
  expect(t.calls.filter(call => call.path === '/api/status').length).toBe(before + 1);
});

it('reopening a guest link reads just that seat and never makes a second join', async () => {
  const t = await setup(), first = t.onlineHost(t.options), invite = { token: t.link.token };
  expect(await first.host.guest!.resume!(invite)).toBeUndefined();
  await first.host.guest!.join(invite);
  const next = t.onlineHost(t.options);
  expect(await next.host.guest!.resume!(invite)).toBe(t.created.game_id);
  expect(await next.host.guest!.resume!({ token: 'z'.repeat(43) })).toBeUndefined();
  t.control.guestOn = false;
  expect(await next.host.guest!.resume!(invite)).toBe(t.created.game_id);
  t.control.hardStop = true;
  expect(await next.host.guest!.resume!(invite)).toBeUndefined();
  expect(t.joinAttempts).toBe(1);
});
