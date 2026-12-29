/**
 * An account call belongs to the session that starts it (owner-playtest ticket 06). A switch or a sign-out in any wait
 * of the call sends nothing with another account's token, and a late reply changes nothing on the page.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { onlineHost, onlineOptions } from './index';
import { fakeServer, memoryStorage } from '../fake-server';
import { ObsoleteAction } from '../server';
import { accountLock } from '../../../account/data';
import { fixtureService } from '../../../../tools/plugin-protocol-fixture';

afterEach(() => { vi.doUnmock('../../../clipboard'); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const latch = () => { let release!: () => void; const promise = new Promise<void>(done => { release = done; }); return { promise, release }; };
/** Let the page finish each step that needs no more answers. */
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(done => setTimeout(done, 0)); };
const jwt = (session: string, at: number) => 'fixture.' + btoa(JSON.stringify({ session_id: session, iat: at })) + '.signature';

const presses = ['invite', 'inviteBack', 'createLink', 'link after create', 'join', 'acceptInvite', 'replaceLink', 'replaceLink, second request', 'declineInvite', 'saveName'] as const;
const reads = ['refresh', 'refresh a game', 'known', 'find', 'find a name', 'recent', 'preview', 'checkName', 'waitingGames'] as const;
type Call = typeof presses[number] | typeof reads[number];
/** `event`: the page hears of Bob. `no event`: a later sign-in read finds him. */
type Next = 'bob, event' | 'bob, no event' | 'new session, event' | 'new session, no event' | 'sign-out';
const nexts: Next[] = ['bob, event', 'bob, no event', 'new session, event', 'new session, no event', 'sign-out'];

function page(clipboard = vi.fn(async (_text: string) => {})) {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('navigator', { onLine: true, clipboard: { writeText: clipboard } });
  vi.stubGlobal('window', undefined);
  return clipboard;
}
/** The page of Alice with one wait that the test holds: her token read, the cache check or the server's reply. */
async function setup(makeHost = onlineHost, named = true) {
  const clipboard = page(), saved = memoryStorage(), toast = vi.fn(), open = vi.fn(), changed = vi.fn(), home = vi.fn();
  const blocked = latch(), release = latch(), signingOut = latch(), finishSignOut = latch();
  let actor: string | null = 'alice', token = 'alice', event = (_session: unknown) => {};
  let hold: 'token' | 'reply' | undefined, skip = 0, holdSignOut = false, signOutFails = false, noLink = false, lost = false;
  const requests: { path: string; search: string; method: string; as: string | null; signal: AbortSignal }[] = [];
  const view = { game_id: 'game-a', seat: 0, status: 'waiting', options: onlineOptions('powers') };
  const invite = { invite_id: 'invite-a', game_id: 'game-b', direction: 'incoming', state: 'open' } as never;
  const wait = async (stage: typeof hold) => { if (hold === stage && !skip--) { hold = undefined; blocked.release(); await release.promise; } };
  const host = makeHost({
    storage: saved, toast, open, home, changed, rules: () => 'powers', setRules() {},
    auth: async () => ({
      onSession(callback: typeof event) { event = callback; },
      // The answer names the session at the end of the read, as the account library does.
      readSession: async () => { await wait('token'); return actor && { userId: actor, accessToken: token }; },
      signOutSession: async () => {
        if (holdSignOut) { signingOut.release(); await finishSignOut.promise; }
        if (signOutFails) throw new Error('offline');
        actor = null; event(null); return true;
      },
    }) as never,
    fetch: async (input, init) => {
      const { pathname: path, search } = new URL(String(input), 'https://kingdown.test'), as = new Headers(init?.headers).get('Authorization'), name = actor;
      requests.push({ path, search, method: init!.method!, as, signal: init!.signal! });
      await wait('reply');
      if (lost) { lost = false; throw new TypeError('Failed to fetch'); }
      if (path.includes('/settings')) return Response.json({ me: { handle: named ? name : null, icon: null }, settings: {} });
      if (path.includes('/handle')) return Response.json({ me: { handle: 'alice-new', icon: null }, available: true });
      if (path.includes('/record')) return Response.json({ history: [] });
      if (path.includes('/friends')) return Response.json({ friends: [{ handle: `friend-of-${as!.slice(7)}`, icon: null }], next_after: null });
      if (path === '/api/me/games') {
        const games = [{ game_id: `game-of-${as!.slice(7)}` }];
        return Response.json(new URLSearchParams(search).has('invitations') ? { games, invitations: [] } : games);
      }
      if (path === '/api/games') return Response.json({ view, ...(!noLink && { invite: { token: 'link-a' } }) });
      if (path.startsWith('/api/games/') && init!.method === 'GET') return Response.json({ ...view, game_id: path.split('/').at(-1) });
      if (path.endsWith('/redeem')) return Response.json(view);
      if (path.endsWith('/decline')) return Response.json({ ...view, invite_id: 'invite-a', state: 'declined' });
      return Response.json({ token: 'link-a' });
    },
  });
  await host.signIn(); requests.length = 0;
  const calls: Record<Call, () => Promise<unknown>> = {
    invite: () => host.host.invite('carol', 'powers'), inviteBack: () => host.host.inviteBack('carol', null),
    createLink: () => host.host.createLink('powers'), 'link after create': () => { noLink = true; return host.host.createLink('powers'); },
    join: () => host.host.join({ token: 'link-a' }), acceptInvite: () => host.acceptInvite(invite),
    replaceLink: () => host.replaceLink(view as never), 'replaceLink, second request': () => host.replaceLink(view as never), waitingGames: () => host.waitingGames('x'), declineInvite: () => host.declineInvite(invite),
    saveName: () => host.host.saveName({ handle: 'alice-new', icon: 'rook' }), checkName: () => host.host.checkName('alice-new'),
    refresh: () => host.refresh(), 'refresh a game': () => host.refresh(), known: () => host.host.known(), recent: () => host.host.recent(),
    find: () => host.host.find('friend'), 'find a name': async () => { await host.host.known(); requests.length = 0; return host.host.find('friend'); },
    preview: () => host.host.preview({ token: 'link-a' }),
  };
  async function replace(next: Next) {
    if (next === 'sign-out') return host.signOut();
    [actor, token] = next.startsWith('bob') ? ['bob', 'bob'] : ['alice', 'alice-new'];
    if (!next.endsWith('no event')) event({ user: { id: actor }, access_token: token });
    await host.signIn();
  }
  /** Hold one wait. `after`: let this many waits of the stage pass first. */
  function arm(stage: 'token' | 'cache' | 'reply', after = 0) {
    skip = after;
    if (stage !== 'cache') { hold = stage; return; }
    vi.stubGlobal('window', {});
    vi.stubGlobal('caches', { keys: async () => { if (!skip--) { blocked.release(); await release.promise; } return []; }, delete: async () => true });
  }
  const pageActs = () => ({ toast: toast.mock.calls, open: open.mock.calls, clipboard: clipboard.mock.calls, changed: changed.mock.calls.length, home: home.mock.calls.length,
    kings: [...saved.records.keys()].filter(key => key.startsWith('kingdown.people-king.')), views: host.views, invites: host.incomingInvites, name: host.host.me()?.handle });
  return { host, saved, toast, open, changed, home, clipboard, requests, calls, replace, arm, blocked, release, pageActs, invite, view,
    signingOut, finishSignOut, holdSignOut: () => { holdSignOut = true; }, failSignOut: () => { signOutFails = true; }, loseReply: () => { lost = true; },
    /** Another tab changes the session, and this page does not know it yet. */
    unnoticed(user: string, key: string) { actor = user; token = key; }, event: (value: unknown) => event(value) };
}
/** Only a player with no name saves one. */
const hasName = (call: Call) => call !== 'saveName';
/** The wait of the call that the test holds. A call with two requests holds its last one. */
const before = (call: Call) => call === 'link after create' || call === 'replaceLink, second request' ? 1 : call === 'refresh a game' ? 2 : call === 'find a name' ? 1 : 0;
/** Start the call, hold its wait and let the page change. `acts` is the page after the change, before the late answer. */
async function late(call: Call, stage: 'token' | 'cache' | 'reply', change: (h: Awaited<ReturnType<typeof setup>>) => Promise<unknown>) {
  const h = await setup(onlineHost, hasName(call)); h.arm(stage, before(call));
  const result = h.calls[call]().then(value => ({ value }), error => ({ error }));
  await h.blocked.promise; const sent = [...h.requests];
  await change(h);
  h.requests.length = 0; const acts = structuredClone(h.pageActs());
  h.release.release(); const outcome = await result; await settle();
  return { h, sent, acts, outcome };
}
const cancelled = (call: Call, outcome: object) => call.startsWith('refresh') ? expect(outcome).toEqual({ value: undefined })
  : expect(outcome).toEqual({ error: expect.any(ObsoleteAction) });
type Late = Awaited<ReturnType<typeof late>>;
/** The requests that leave after each change, for one readable table: `POST /api/games Bearer bob`. */
const sentAfter = ({ h }: Late) => h.requests.map(request => `${request.method} ${request.path} ${request.as}`);
const nothing = Object.fromEntries(nexts.map(next => [next, []]));

it.each((['token', 'cache'] as const).flatMap(stage => [...presses, ...reads].map(call => ({ call, stage }))))('$call sends nothing when the account changes in its $stage wait', async ({ call, stage }) => {
  const runs: Record<string, Late> = {};
  for (const next of nexts) runs[next] = await late(call, stage, h => h.replace(next));
  expect(Object.fromEntries(Object.entries(runs).map(([next, run]) => [next, sentAfter(run)]))).toEqual(nothing);
  for (const { h, acts, outcome } of Object.values(runs)) { cancelled(call, outcome); expect(h.pageActs()).toEqual(acts); }
});
it.each([...presses, ...reads])('%s sends nothing while sign-out waits for its answer', async call => {
  for (const stage of ['token', 'cache'] as const) {
    let out!: Promise<void>;
    const run = await late(call, stage, async h => { h.holdSignOut(); out = h.host.signOut(); await h.signingOut.promise; }), { h } = run;
    expect(sentAfter(run)).toEqual([]); cancelled(call, run.outcome); expect(h.toast).not.toHaveBeenCalled();
    h.finishSignOut.release(); await out; expect(h.host.signedIn).toBe(false);
  }
});
// The request left before the change; its answer comes after it.
it.each([...presses, ...reads])('a late reply of %s changes nothing', async call => {
  for (const next of nexts) {
    const run = await late(call, 'reply', h => h.replace(next)), { h, sent, acts, outcome } = run;
    expect(h.pageActs()).toEqual(acts); expect(sentAfter(run)).toEqual([]); cancelled(call, outcome);
    expect(sent.at(-1)).toMatchObject({ as: 'Bearer alice', signal: { aborted: true } });
    // Nor does it stay for the next player: the search lists come from the account that asks.
    if (next.startsWith('bob')) expect(await h.host.host.find('friend')).toEqual([expect.objectContaining({ handle: 'friend-of-bob' })]);
  }
});
it.each([...presses, ...reads])('a late fault of %s is no fault of the next page', async call => {
  for (const next of ['bob, event', 'sign-out'] as const) {
    const run = await late(call, 'reply', async h => { await h.replace(next); h.loseReply(); });
    cancelled(call, run.outcome); expect(run.h.pageActs()).toEqual(run.acts); expect(sentAfter(run)).toEqual([]);
  }
});
it.each(['invite', 'inviteBack', 'createLink', 'join', 'acceptInvite'] as const)('%s keeps no king when the account goes in the wait for the king record', async call => {
  for (const next of ['bob, event', 'bob, no event', 'sign-out'] as const) {
    const h = await setup(), held = latch(), lock = accountLock('kingdown.account-command.alice', undefined, () => held.promise);
    const result = h.calls[call]().catch(error => error);
    await settle(); expect(h.requests).toHaveLength(1);
    await h.replace(next); h.requests.length = 0; const acts = structuredClone(h.pageActs());
    held.release(); await lock; expect(await result).toBeInstanceOf(ObsoleteAction); await settle();
    expect(h.pageActs()).toEqual(acts); expect(h.pageActs().kings).toEqual([]); expect(h.requests).toEqual([]);
  }
});
it('a held list read of the last player does not stop the list of the next one', async () => {
  const h = await setup(); h.arm('token'); const old = h.host.refresh(); await h.blocked.promise; await settle(); h.requests.length = 0;
  await h.replace('bob, event'); void h.host.refresh(); await settle();
  expect(h.host.views.map(view => view.game_id)).toEqual(['game-of-bob']);
  h.release.release(); await old; expect(h.host.views.map(view => view.game_id)).toEqual(['game-of-bob']);
  expect(h.requests.filter(request => request.as !== 'Bearer bob')).toEqual([]); expect(h.toast).not.toHaveBeenCalled();
});
it('the late end of an old list read keeps the running read of the next player shared', async () => {
  const h = await setup(); h.arm('token'); const old = h.host.refresh(); await h.blocked.promise;
  // Its other request has its answer, so only the held one can end the old read.
  await settle(); expect(h.requests.map(request => request.path)).toEqual(['/api/me/record']);
  await h.replace('bob, event'); await settle(); h.requests.length = 0;
  const next = latch(); vi.stubGlobal('window', {}); vi.stubGlobal('caches', { keys: async () => { await next.promise; return []; }, delete: async () => true });
  const first = h.host.refresh(); await settle(); h.release.release(); await old; await settle();
  const second = h.host.refresh(); next.release(); await Promise.all([first, second]);
  expect(h.requests.filter(request => request.path.includes('/api/me/games'))).toHaveLength(1);
  expect(h.host.views.map(view => view.game_id)).toEqual(['game-of-bob']);
});
it('a token of a session that the page does not know yet is not sent', async () => {
  for (const [user, key] of [['bob', 'bob'], ['alice', 'alice-new'], ['bob', 'alice']]) {
    const h = await setup(); h.arm('token'); const result = h.calls.invite().catch(error => error);
    await h.blocked.promise; h.unnoticed(user, key); h.release.release();
    expect(await result).toMatchObject({ code: 'UNAUTHENTICATED' }); expect(h.requests).toEqual([]);
  }
});

// The report, block and deletion clients keep their own token check. The cache check comes after it.
it.each(['report', 'block', 'delete'] as const)('%s sends nothing when the account goes in the cache check', async action => {
  const sent: Record<string, string[]> = {}, results: unknown[] = [];
  for (const next of nexts) {
    const h = await setup(), safety = h.host.safety, deletion = h.host.deletion; h.arm('cache');
    const result = (action === 'report' ? safety.report({ handle: 'carol', target: 'player', category: 'other' })
      : action === 'block' ? safety.block({ user_id: 'carol', blocked: true }) : deletion.remove()).catch((error: unknown) => error);
    await h.blocked.promise; await h.replace(next); h.requests.length = 0; h.release.release(); results.push(await result);
    sent[next] = h.requests.map(request => `${request.method} ${request.path} ${request.as}`);
  }
  expect(sent).toEqual(nothing);
  // The sheets keep one answer for a changed account.
  for (const result of results) expect(result).toMatchObject({ code: 'UNAUTHENTICATED' });
});

// The real rules of a game, with made-up accounts. The fixture refuses a named invitation for any other account, as the
// server does, so there the proof is that no request goes out for Bob. An open link would seat him.
it.each(['open link', 'named invitation'] as const)('Alice presses Join and the browser changes to Bob: her seat stays free (%s)', async kind => {
  for (const stage of ['token', 'cache'] as const) {
    page(); const service = fixtureService(), blocked = latch(), release = latch(), open = vi.fn(), saved = memoryStorage();
    let actor = 'alice', hold = false, event = (_session: unknown) => {};
    try {
      for (const name of ['carol', 'alice', 'bob']) await service.handle(name, { handle: name });
      const game = await service.create('carol', { kind: 'friend', colour: 'black', options: onlineOptions('powers'), ...(kind === 'named invitation' && { recipient_handle: 'alice' }) });
      const link = kind === 'open link' ? (await service.invite('carol', game.game_id)).token : '', server = fakeServer(service);
      const host = onlineHost({ storage: saved, fetch: server.fetch, open, rules: () => 'powers', setRules() {}, changed() {}, home() {}, toast() {},
        auth: async () => ({ onSession(callback: typeof event) { event = callback; }, readSession: async () => {
          if (hold && stage === 'token') { hold = false; blocked.release(); await release.promise; }
          return { userId: actor, accessToken: actor };
        } }) as never });
      await host.signIn(); await host.refresh();
      const join = () => kind === 'open link' ? host.host.join({ token: link }) : host.acceptInvite(host.incomingInvites[0]);
      if (kind === 'named invitation') expect(host.incomingInvites).toHaveLength(1);
      hold = true;
      if (stage === 'cache') { vi.stubGlobal('window', {}); vi.stubGlobal('caches', { keys: async () => { if (hold) { hold = false; blocked.release(); await release.promise; } return []; }, delete: async () => true }); }
      const pressed = join().catch(error => error); await blocked.promise;
      actor = 'bob'; event({ user: { id: 'bob' }, access_token: 'bob' }); await host.signIn();
      release.release(); await pressed;
      expect((await service.view('carol', game.game_id)).opponent?.handle ?? null).not.toBe('bob');
      expect(server.calls.filter(call => call.path.split('?')[0].endsWith('/redeem'))).toEqual([]);
      expect((await service.view('carol', game.game_id)).status).toBe('waiting');
      expect(await pressed).toBeInstanceOf(ObsoleteAction); expect(open).not.toHaveBeenCalled();
      // Alice comes back and takes the same seat.
      actor = 'alice'; event({ user: { id: 'alice' }, access_token: 'alice' }); await host.signIn(); await host.refresh();
      await join(); expect(open).toHaveBeenCalledExactlyOnceWith(game.game_id, undefined);
      expect(await service.view('alice', game.game_id)).toMatchObject({ seat: 0 });
      expect((await service.view('carol', game.game_id)).status).not.toBe('waiting');
    } finally { release.release(); await service.close(); }
  }
});

// Controls: these pass before and after the repair.
it.each([...presses, ...reads])('control: %s still works for the same session', async call => {
  const h = await setup(onlineHost, hasName(call)); await h.calls[call](); await settle();
  const own = h.requests.filter(request => call === 'declineInvite' || call === 'acceptInvite' ? request.method === 'POST' : true);
  expect(own).toHaveLength(call === 'refresh' || call === 'refresh a game' ? 3 : call === 'link after create' || call.startsWith('replaceLink') ? 2 : 1);
  expect(h.requests.every(request => request.as === 'Bearer alice' && !request.signal.aborted)).toBe(true);
  if (call === 'find' || call === 'find a name') expect(own[0].path + own[0].search).toBe('/api/friends?limit=50');
  if (call === 'declineInvite') expect(h.toast).toHaveBeenCalledExactlyOnceWith('Invite declined.');
  if (call === 'join' || call === 'acceptInvite') expect(h.open).toHaveBeenCalledExactlyOnceWith('game-a', undefined);
  if (presses.indexOf(call as never) < 6 && presses.includes(call as never)) expect(h.pageActs().kings).toEqual(['kingdown.people-king.alice.game-a.0']);
  if (call === 'saveName') expect(h.pageActs().name).toBe('alice-new');
});
it.each(['token', 'cache', 'reply'] as const)('control: a token refresh of the same session in the %s wait keeps each call', async stage => {
  for (const call of [...presses, ...reads]) {
    const h = await setup(onlineHost, hasName(call)); h.unnoticed('alice', jwt('alice-session', 1)); await h.host.signIn(); h.requests.length = 0;
    h.arm(stage, before(call)); const result = h.calls[call](); await h.blocked.promise;
    h.unnoticed('alice', jwt('alice-session', 2)); h.event({ user: { id: 'alice' }, access_token: jwt('alice-session', 2) });
    h.release.release(); await result; await settle();
    expect(h.requests.every(request => !request.signal.aborted)).toBe(true); expect(h.requests.length).toBeGreaterThan(0);
    expect(h.home).not.toHaveBeenCalled(); expect(h.host.signedIn).toBe(true);
  }
});
it('an old Sign out press cannot log out a new player while the new account loads', async () => {
  const h = await setup();
  h.unnoticed('bob', 'bob');
  h.event({ user: { id: 'bob' }, access_token: 'bob' });
  expect(h.host.signedIn).toBe(false);
  await h.host.signOut();
  await h.host.signIn();
  expect(h.host.userId).toBe('bob');
});

it('control: a sign-out that fails keeps Alice signed in, and her calls work', async () => {
  const h = await setup(); h.failSignOut(); await expect(h.host.signOut()).rejects.toThrow('offline');
  expect(h.host.signedIn).toBe(true); await h.calls.invite(); await h.host.refresh();
  expect(h.requests.map(request => request.as)).toEqual(Array(4).fill('Bearer alice')); expect(h.toast).not.toHaveBeenCalled();
});
it('control: the start of the page goes on when the account goes during its settings read', async () => {
  const h = await setup(); h.arm('reply'); const starting = h.host.signIn(); await h.blocked.promise;
  h.event(null); h.release.release(); await starting; expect(h.host.signedIn).toBe(false); expect(h.toast).not.toHaveBeenCalled();
});
it('control: a read that starts signed out goes on through a sign-in', async () => {
  const h = await setup(); await h.host.signOut(); h.requests.length = 0;
  h.arm('token'); const preview = h.host.api.preview({ token: 'link-a' }); await h.blocked.promise;
  h.unnoticed('alice', 'alice'); h.event({ user: { id: 'alice' }, access_token: 'alice' }); await h.host.signIn();
  h.release.release(); await expect(preview).resolves.toBeDefined();
});
