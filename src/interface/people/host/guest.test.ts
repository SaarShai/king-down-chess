import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fixtureService } from '../../../../tools/plugin-protocol-fixture';
import { fakeServer, memoryStorage } from '../fake-server';
import { peopleController, type PeopleState } from '../controller';
import { peopleServer } from '../server';
import { onlineClient, SEAT_HEADER } from '../../../online/client';
import { draftKey, GUEST_CLAIM_MARK, onlineOptions, type HostOptions } from './index';
import { SEAT_STORE } from '../guest-seat';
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
  const control: { claim?: { status: number; code: string; message?: string }; guestOn: boolean; countsOn?: boolean; fault?: boolean } = { guestOn: true };
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input), 'http://fake'), headers = new Headers(init.headers), seat = headers.get(SEAT_HEADER), auth = headers.get('Authorization');
    calls.push({ method: init.method ?? 'GET', path: url.pathname, url: String(input), auth, seat });
    if (auth && seat) return Response.json({ code: 'BAD_REQUEST', message: 'Two credentials' }, { status: 400 });
    if (url.searchParams.get('seat_only') === '1') return Response.json(auth === 'Bearer bob');
    if (url.pathname === '/api/status') return Response.json({ account_access: 'open', valid_for_ms: 1, guest_join: control.guestOn, guest_counts: control.countsOn ?? false });
    if (seat) {
      // A short server fault (the switch read failed): a retryable 503, as the API answers it.
      if (control.fault) return Response.json({ code: 'UNAVAILABLE', message: 'Guest seats do not answer now. Retry.' }, { status: 503 });
      if (refused.has(seat)) return Response.json({ code: 'SEAT_CLAIMED', message: 'This game moved to an account. Sign in to play it.' }, { status: 409 });
      const forward = new Headers(init.headers); forward.delete(SEAT_HEADER); forward.set('Authorization', 'Bearer bob');
      if (url.pathname === '/api/guest/join') return server.fetch('/api/invites/redeem', { ...init, headers: forward });
      return server.fetch(input, { ...init, headers: forward });
    }
    if (url.pathname === '/api/guest/claim') {
      if (control.claim) return Response.json({ code: control.claim.code, message: control.claim.message ?? control.claim.code }, { status: control.claim.status });
      refused.add(JSON.parse(String(init.body)).seat_key);
      return Response.json({ games: [created.game_id] });
    }
    return server.fetch(input, init);
  };
  let account: string | null = null;
  const listeners: ((session: unknown) => void)[] = [];
  const auth = async () => ({
    onSession: (listener: (session: unknown) => void) => { listeners.push(listener); return () => {}; },
    readSession: async () => account ? { userId: 'bob', accessToken: 'bob' } : null,
    providers: async () => ['google', 'email'],
  }) as never;
  const storage = memoryStorage(), tab = memoryStorage(), opened: [string, string | undefined][] = [];
  const options: HostOptions = { auth, storage, tab, fetch, app: false, rules: () => 'pieces', setRules() {}, changed() {}, open: (id, line) => opened.push([id, line]), home() {}, toast() {}, ...extra };
  const { onlineHost } = await import('./index');
  const signIn = async (host: ReturnType<typeof onlineHost>) => {
    account = 'bob';
    for (const listener of listeners) listener({ user: { id: 'bob' }, access_token: 'bob' });
    await host.signIn();
  };
  const alice = peopleController({ userId: 'alice', storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => 'alice', fetch: server.fetch, wait: async () => {} })) });
  return { created, link, server, calls, refused, control, storage, tab, opened, options, onlineHost, alice, signIn };
}

it('Play now: the key is stored before the join; the guest plays with only the seat header; Home data stays as signed out', async () => {
  const t = await setup(), host = t.onlineHost(t.options);
  const signedOutHome = { views: host.views, invites: host.incomingInvites, updates: host.inviteUpdates, signedIn: host.signedIn, user: host.user, me: host.host.me(), userId: host.userId };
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
  t.alice.stage(t.alice.state().draft!.at(12, 28)[0]); expect(await t.alice.send()).toBe(true);
  await host.controller!.refresh();
  expect(host.controller!.state().phase).toBe('your-move');
  host.controller!.stage(host.controller!.state().draft!.at(52, 36)[0]);
  expect(await host.controller!.send()).toBe(true);
  // The receipt key is the guest's local ID; it is gone after the answer.
  expect(t.storage.getItem(receiptKey(record.id))).toBeNull();
  await t.alice.refresh(); expect(t.alice.state().phase).toBe('your-move');

  const seatCalls = t.calls.filter(call => call.seat);
  expect(seatCalls.some(call => call.path.endsWith('/commands'))).toBe(true);
  expect(t.calls.every(call => !(call.seat && call.auth))).toBe(true);
  expect(t.calls.every(call => !call.url.includes(record.key))).toBe(true);
  // Home reads these: a guest game changes none of them (no session, no views), so Home renders the same markup.
  expect({ views: host.views, invites: host.incomingInvites, updates: host.inviteUpdates, signedIn: host.signedIn, user: host.user, me: host.host.me(), userId: host.userId }).toEqual(signedOutHome);
  expect(host.views).toEqual([]);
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
  t.alice.stage(t.alice.state().draft!.at(12, 28)[0]); expect(await t.alice.send()).toBe(true);
  await host.controller!.refresh();
  // The poll and the send meet the fault: the page is down, not signed out, and the seat holds its game.
  t.control.fault = true;
  // Poll faults stay quiet until the third in a row, as for an account.
  for (let i = 0; i < 3; i++) await host.controller!.refresh();
  expect(host.controller!.state().connection).toBe('down');
  host.controller!.stage(host.controller!.state().draft!.at(52, 36)[0]);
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
  const target = () => JSON.parse((sessionStorage as Storage).getItem('kingdown.account-signin')!).target;
  await host.startGuestSignIn('google');
  expect(t.tab.getItem(GUEST_CLAIM_MARK)).toBe(JSON.parse(t.storage.getItem(SEAT_STORE)!).id); expect(started).toEqual(['google']); expect(assign).toHaveBeenCalledWith('https://auth.test/start');
  expect(target()).toBe(`/g/${t.created.game_id}`);
  // A finished game (the result card): the return opens "Play a person", whose sheet sends the link.
  await t.alice.open(t.created.game_id); expect(await t.alice.resign()).toBe(true);
  await host.controller!.refresh(); expect(host.controller!.state().view?.status).toBe('finished');
  await host.startGuestSignIn('google');
  expect(target()).toBe('/play/friend');
  host.stopGame();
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
