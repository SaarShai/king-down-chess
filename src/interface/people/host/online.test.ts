import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountData } from '../../../account/data';
import { Game } from '../../../game';
import { M, N, R, parseSq, typeOf } from '../../../rules/engine';
import { DraftTurn } from '../../play/turn';
import { memoryStorage } from '../fake-server';
import { draftKey, inviteURL, keepDraft, onlineOptions, storedPlan } from './index';
import { localDraft } from '../replica';
import { cardOrder, deadlineLine, gameOrder, homeInvite, personGame, requestOfVisit, personTurn, personWords, timeUpLine, waitingGames } from './games';
import { computerPortrait } from './portrait';
import type { PeopleState } from '../controller';
import { fixtureService } from '../../../../tools/plugin-protocol-fixture';
import { MATCH_PARTS } from '../../../match/parts';
import type { InboxEntry, View } from '../../../match/protocol';
import { passingNote, personText } from '../screens/copy';
import { peopleController } from '../controller';
import { ObsoleteAction, peopleServer } from '../server';
import { OnlineError, onlineClient } from '../../../online/client';
import { seatKing, seatKingKey } from '../seat-king';
import { DEFAULT_OPTIONS as PANEL_OPTIONS } from '../../play/new-game';
import { fakeServer } from '../fake-server';
import { fakeFriends } from '../fake-friends';

const state = (revision = 1) => {
  const game = new Game('RNBQKBNR', { kings: [null, null], hands: [[], []] }), draft = new DraftTurn(game);
  return { game, draft, view: { game_id: 'game-a', revision } } as PeopleState & { game: Game; draft: DraftTurn };
};
function restoreDraft(storage: Pick<Storage, 'getItem'>, user: string, current: ReturnType<typeof state>) {
  current.draft = localDraft(current.game, storedPlan(storage, user, current.view!));
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it('uses the public invite path in the app and keeps the website path', () => {
  expect(inviteURL('fixture-token', 'capacitor://localhost', true)).toBe('https://kingdown.dev/j#fixture-token');
  expect(inviteURL('fixture-token', 'https://site.test', false)).toBe('https://site.test/next.html#join=fixture-token');
});
it('binds deletion to the confirmed account, cleans only its drafts, then signs out after the server receipt', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  const tab = memoryStorage(); tab.setItem('kingdown.account-page.alice', 'private'); tab.setItem('kingdown.account-page.bob', 'keep');
  vi.stubGlobal('sessionStorage', tab); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const memory = memoryStorage(), keys = () => [...memory.records.keys()];
  const storage = { ...memory, key: (i: number) => keys()[i] ?? null, get length() { return keys().length; } };
  storage.setItem('kingdown.people-draft.alice.game', 'private'); storage.setItem('kingdown.people-draft.bob.game', 'keep');
  storage.setItem('kingdown.people-king.alice.game.0', 'null'); storage.setItem('kingdown.people-king.bob.game.0', 'null');
  const token = (session: string, at: number) => 'fixture.' + btoa(JSON.stringify({ session_id: session, iat: at })) + '.signature';
  const order: string[] = []; let current = 'alice', accessToken = token('opening-session', 1);
  const auth = async () => ({ onSession: () => () => {}, readSession: async () => ({ userId: current, accessToken }), signOutSession: async () => { order.push('signout'); return true; } }) as never;
  const send = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/deletion')) { accessToken = token('opening-session', 2); order.push('request'); return Response.json({ deletion: { run_after: '2026-12-01T00:00:00Z' } }); }
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth, storage, fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn();
  const deletion = host.deletion;
  current = 'bob'; await expect(deletion.remove()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(order).toEqual([]); expect(storage.getItem('kingdown.people-draft.alice.game')).toBe('private');
  current = 'alice'; expect(await host.deletion.remove()).toEqual({ runAfter: '2026-12-01T00:00:00Z', localCleared: true });
  expect(order).toEqual(['request', 'signout']); expect(host.signedIn).toBe(false);
  expect(storage.getItem('kingdown.people-draft.alice.game')).toBeNull(); expect(storage.getItem('kingdown.people-draft.bob.game')).toBe('keep');
  expect(storage.getItem('kingdown.people-king.alice.game.0')).toBeNull(); expect(storage.getItem('kingdown.people-king.bob.game.0')).toBe('null');
  expect(tab.getItem('kingdown.account-page.alice')).toBeNull(); expect(tab.getItem('kingdown.account-page.bob')).toBe('keep');
  accessToken = token('new-session', 3); await host.signIn();
  const { receiptStore, receiptOf } = await import('../receipt');
  await receiptStore('alice', storage).hold(receiptOf('new-game', 1, { type: 'resign' }, 'new-command'));
  expect(storage.getItem('kingdown.account-command.alice')).toContain('new-command');
});
/** A page of a player who is signed in. `reply` answers the calls about the account. */
async function leavingPage(reply: (method: string, path: string, body: unknown) => Response | Promise<Response>, extra: Record<string, unknown> = {}) {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const memory = memoryStorage(), storage = { ...memory, key: (i: number) => [...memory.records.keys()][i] ?? null, get length() { return memory.records.size; } };
  const toast = vi.fn(), changed = vi.fn(), session = { userId: 'alice', accessToken: 'fixture.' + btoa(JSON.stringify({ session_id: 'laptop', iat: 1 })) + '.signature' };
  const auth = async () => ({ onSession: () => () => {}, readSession: async () => session, ...extra }) as never;
  const host = (await import('./index')).onlineHost({ auth, storage, fetch: async (input, init) => reply(init?.method ?? 'GET', new URL(String(input), 'https://kingdown.test').pathname, init?.body ? JSON.parse(String(init.body)) : undefined), rules: () => 'pieces', setRules() {}, changed, open() {}, home() {}, toast });
  return { host, toast, changed };
}
const alice = (deletion: { run_after: string } | null) => ({ handle: 'alice', icon: null, deletion });
it('a device that stayed signed in hears of a deletion asked for elsewhere, once, and one press keeps the account', async () => {
  let waits = true, refuse = true; const cancels: string[] = [];
  const { host, toast, changed } = await leavingPage((method, path) => {
    if (method === 'DELETE' && path === '/api/me/deletion') { cancels.push(path); if (refuse) return Response.json({ code: 'UNAVAILABLE', message: 'Try again' }, { status: 503 }); waits = false; return Response.json(alice(null)); }
    return Response.json({ me: alice(waits ? { run_after: '2026-12-01T00:00:00Z' } : null) });
  });
  await host.signIn();
  expect(host.leaving).toBe('2026-12-01T00:00:00Z');
  expect(toast).toHaveBeenCalledOnce(); expect(toast.mock.calls[0][0]).toMatch(/due for deletion after .*2026\. To keep it, open Settings\./);
  await host.signIn(); expect(toast).toHaveBeenCalledOnce();
  await expect(host.keepAccount()).rejects.toBeTruthy(); expect(host.leaving).toBe('2026-12-01T00:00:00Z'); // No reply, no promise.
  refuse = false; changed.mockClear(); await host.keepAccount();
  expect(host.leaving).toBeUndefined(); expect(toast).toHaveBeenLastCalledWith('Your account stays.'); expect(changed).toHaveBeenCalled(); expect(cancels.length).toBeGreaterThan(1);
});
it('a new figure keeps the date of the deletion on the page, and of two quick choices the last one wins here and on the server', async () => {
  const run_after = '2026-12-01T00:00:00Z', sent: string[] = [], answers: (() => void)[] = []; let icon: string | null = null;
  const { host, changed } = await leavingPage((method, path, body) => {
    if (path !== '/api/me/handle') return Response.json({ me: { ...alice({ run_after }), icon } });
    icon = (body as { icon: string }).icon; sent.push(icon); const reply = Response.json({ me: { handle: 'alice', icon } });
    return new Promise<Response>(resolve => answers.push(() => resolve(reply)));
  });
  await host.signIn(); changed.mockClear();
  const queen = host.host.saveFigure('queen'), ogre = host.host.saveFigure('ogre');
  await vi.waitFor(() => expect(answers).toHaveLength(1)); expect(sent).toEqual(['queen']); // the second waits for the first
  answers[0](); await queen; await vi.waitFor(() => expect(answers).toHaveLength(2)); answers[1](); await ogre;
  expect(sent).toEqual(['queen', 'ogre']); expect(host.host.me()).toMatchObject({ handle: 'alice', icon: 'ogre' });
  expect(host.leaving).toBe(run_after); expect(changed).toHaveBeenCalledTimes(2);
});
it('a failed figure stops no later one, and a figure chosen before the name stays when the name is saved', async () => {
  let me: { handle: string | null; icon: string | null } = { handle: null, icon: null }, down = true; const sent: unknown[] = [];
  const { host } = await leavingPage((method, path, body) => {
    if (path !== '/api/me/handle') return Response.json({ me: { ...me, deletion: null } });
    if (down) { down = false; return Response.json({ code: 'UNAVAILABLE', message: 'Try again' }, { status: 503 }); }
    sent.push(body); me = { ...me, ...(body as object) }; return Response.json({ me });
  });
  await host.signIn();
  await expect(host.host.saveFigure('rook')).rejects.toBeTruthy(); expect(host.host.me()).toMatchObject({ icon: null });
  await host.host.saveFigure('queen'); await host.host.saveName({ handle: 'brave-ogre-42', icon: 'ogre' });
  expect(sent).toEqual([{ icon: 'queen' }, { handle: 'brave-ogre-42' }]); expect(host.host.me()).toMatchObject({ handle: 'brave-ogre-42', icon: 'queen' });
});
it('says nothing of a deletion to a player who did not ask for one', async () => {
  const { host, toast } = await leavingPage(() => Response.json({ me: alice(null) }));
  await host.signIn(); expect(host.leaving).toBeUndefined(); expect(toast).not.toHaveBeenCalled();
});
it.each([true, false])('the receipt of a deletion counts when only the reply to the sign-out is lost, session gone: %s', async gone => {
  let out = false; const session = { userId: 'alice', accessToken: 'fixture.' + btoa(JSON.stringify({ session_id: 'phone', iat: 1 })) + '.signature' };
  const { host } = await leavingPage((method) => method === 'POST' ? Response.json(alice({ run_after: '2026-12-01T00:00:00Z' })) : Response.json({ me: alice(null) }),
    { readSession: async () => out ? null : session, signOutSession: async () => { out = gone; throw new TypeError('offline'); } });
  await host.signIn();
  if (gone) { expect(await host.deletion.remove()).toMatchObject({ runAfter: '2026-12-01T00:00:00Z' }); expect(host.signedIn).toBe(false); }
  else await expect(host.deletion.remove()).rejects.toThrow('offline'); // The device still holds the session: "You are signed out" would be false.
});
it('the four online choices carry the panel options', () => {
  expect(['pieces', 'powers', 'cards', 'both'].map(value => onlineOptions(value as 'pieces'))).toMatchObject([
    { fairy: true, arrangement: false, kingPowers: false, cards: false },
    { fairy: true, arrangement: false, kingPowers: true, cards: false },
    { fairy: true, arrangement: false, kingPowers: false, cards: true },
    { fairy: true, arrangement: false, kingPowers: true, cards: true },
  ]);
});
it('decision 124 item 3: a panel game with Knight x1 and no Knight 2nd asks the server for one knight', async () => {
  const pool = ['Q', 'R', 'B', 'N', 'A', 'G', 'M'], options = onlineOptions('pieces', { ...PANEL_OPTIONS, pool, seconds: ['R', 'B', 'A', 'M'] });
  expect(options.single).toEqual(['N']);
  expect(onlineOptions('pieces')).not.toHaveProperty('single');
  expect(onlineOptions('pieces', { ...PANEL_OPTIONS, pool, seconds: undefined })).not.toHaveProperty('single');
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    // Seven letters: the deal uses all of them, so each side gets exactly one knight and one rook.
    const seven = onlineOptions('pieces', { ...PANEL_OPTIONS, pool: ['Q', 'O', 'L', 'G', 'S', 'N', 'R'], seconds: [] });
    expect(seven.single).toEqual(['R', 'N']);
    const view = await service.create('alice', { kind: 'friend', options: seven }), link = await service.invite('alice', view.game_id), server = fakeServer(service);
    const player = (name: string) => peopleController({ userId: name, storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => name, fetch: server.fetch, wait: async () => {} })) });
    const alice = player('alice'), bob = player('bob'); await bob.join({ token: link.token }); await alice.open(view.game_id);
    const board = Array.from(alice.state().game!.pos.board), count = (type: number) => board.filter(p => p && typeOf(p) === type).length;
    expect(count(N)).toBe(2); expect(count(R)).toBe(2); expect(count(M)).toBe(0);
    expect((await service.create('alice', { kind: 'friend', options })).game_id).toBeTruthy();
    await expect(service.create('alice', { kind: 'friend', options: { ...options, single: ['Q'] } })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  } finally { await service.close(); }
});
it('describes the actual pending request without reporting an unconfirmed result', () => {
  const claim = { request: 'claim', claim: 'win', phase: 'sending', connection: 'online' } as const;
  expect(personTurn(claim)).toBe('Claiming the win…');
  expect(personTurn({ ...claim, claim: 'end' })).toBe('Ending the match…');
  expect(personTurn({ ...claim, phase: 'checking' })).toBe('Checking the result…');
  expect(personTurn({ ...claim, phase: 'checking', connection: 'offline' })).toBe('You are offline. The result is not confirmed.');
  expect(personTurn({ ...claim, phase: 'checking', connection: 'auth' })).toBe('Sign in to check the result.');
  expect(personTurn({ ...claim, request: 'draw', claim: null })).toBe('Sending your offer…');
  expect(personTurn({ ...claim, request: 'draw', claim: null, draw: 'theirs' })).toBe('Sending your answer…');
});

it('a reload restores only this account and revision of the unsent turn', async () => {
  const storage = memoryStorage(), before = state();
  before.draft.stage(before.draft.at(12, 28)[0]); await keepDraft(storage, 'alice', before, accountData('alice', storage));
  const resumed = state(); restoreDraft(storage, 'alice', resumed);
  expect(resumed.draft.steps.map(step => step.move.to)).toEqual([28]);
  const other = state(); restoreDraft(storage, 'bob', other); expect(other.draft.length).toBe(0);
  const newer = state(2); restoreDraft(storage, 'alice', newer); expect(newer.draft.length).toBe(0);
  expect(storage.getItem(draftKey('alice', 'game-a'))).toContain('e2-e4');
});
it('keeps a move across draw messages, but never skips unseen commands or another turn', async () => {
  const storage = memoryStorage(), before = state(4);
  before.draft.stage(before.draft.at(12, 28)[0]);
  await keepDraft(storage, 'alice', before, accountData('alice', storage));
  const resume = (commands: [number, string][]) => {
    const current = state(6);
    current.view!.last_commands = commands.map(([seq, type]) => ({ seq, action: { type } })) as View['last_commands'];
    restoreDraft(storage, 'alice', current);
    return current.draft.length;
  };
  expect(resume([[5,'draw'],[6,'draw']])).toBe(1);
  expect(resume([[5,'turn'],[6,'draw']])).toBe(0);
  expect(resume([[6,'draw']])).toBe(0);
});
it('resumes a Beast mid-capture, including a forced second capture and single-step Undo', async () => {
  const storage = memoryStorage();
  const start = () => {
    const s = state();
    s.game.load(s.game.context.fromFen('7k/8/8/r7/1p6/S7/8/K7 w - - 0 1'));
    return s;
  };
  const from = parseSq('a3'), first = parseSq('b4'), last = parseSq('a5');
  const open = start();
  open.draft.bite(from, first);
  await keepDraft(storage, 'alice', open, accountData('alice', storage));
  const one = start(); restoreDraft(storage, 'alice', one);
  expect(one.draft.captures).toEqual([first]);
  expect(one.draft.canFinish).toBe(false);
  expect(one.draft.targets(from)).toContain(last);
  one.draft.bite(from, last);
  await keepDraft(storage, 'alice', one, accountData('alice', storage));
  const two = start(); restoreDraft(storage, 'alice', two);
  expect(two.draft.canFinish).toBe(true);
  expect(two.draft.captures).toEqual([first, last]);
  two.draft.undo();
  expect(two.draft.captures).toEqual([first]);
  expect(two.draft.canFinish).toBe(false);
  const tampered = start();
  storage.setItem(draftKey('alice','game-a'), JSON.stringify({ revision: 1, actions: [], chain: { from, captures: [first, 80] } }));
  restoreDraft(storage, 'alice', tampered);
  expect(tampered.draft.length).toBe(0);
});
it.each(['bad json', '{"revision":1,"actions":[7]}', '{"revision":1,"actions":["bad"]}'])('an unreadable local turn leaves the server board: %s', raw => {
  const storage = memoryStorage(), current = state(); storage.setItem(draftKey('alice','game-a'), raw);
  restoreDraft(storage, 'alice', current); expect(current.draft.length).toBe(0);
});
it('a draft storage failure reaches the host, so it can tell the player', async () => {
  const storage = { ...memoryStorage(), setItem() { throw Error('full'); } };
  await expect(keepDraft(storage, 'alice', state(), accountData('alice', storage))).rejects.toThrow('full');
});
it('game order puts your move first, then deadlines, results and waiting links', () => {
  const row = (id: string, mine: boolean, state: 'playing' | 'finished' | 'waiting', deadline: string | null = null) => ({ id, mine, state, deadline });
  const rows = [row('link',false,'waiting'),row('result',false,'finished'),row('later',false,'playing','2026-11-18'),row('mine',true,'playing'),row('soon',false,'playing','2026-11-15')];
  expect(rows.sort(gameOrder).map(row => row.id)).toEqual(['mine','soon','later','result','link']);
  // An invite row (incoming, or a declined or expired update) ranks with your moves. It has no deadline, so it comes after
  // your moves with a deadline and before all other rows. Home shows only three rows.
  const invite = (id: string) => ({ ...row(id,false,'finished'), invite: true });
  const setup = { ...row('joining',false,'playing'), state: 'setup' as const };
  expect([invite('i1'),invite('i2'),invite('i3'),setup,row('move',true,'playing','2026-11-15')].sort(gameOrder).map(r => r.id))
    .toEqual(['move','joining','i1','i2','i3']);
  expect([row('a',true,'playing','2026-11-15'),row('b',true,'playing','2026-11-16'),row('c',true,'playing','2026-11-17'),invite('declined')].sort(gameOrder).map(row => row.id)).toEqual(['a','b','c','declined']);
  // Three invite rows do not push a "Your turn" game out of the first three rows.
  expect([invite('i1'),invite('i2'),invite('i3'),row('mine',true,'playing','2026-11-15')].sort(gameOrder)[0].id).toBe('mine');
  expect([row('theirs',false,'playing','2026-11-15'),invite('declined')].sort(gameOrder).map(row => row.id)).toEqual(['declined','theirs']);
});
it('a sent invite or link is a short status on Home, not a note that stays (the sent texts only)', () => {
  expect([personText.linkCopied, personText.linkReady, personText.inviteSent('swift-guard-86'), personText.noNextGame].map(passingNote)).toEqual([true, true, true, true]);
  expect(['Online play cannot load. Check your connection and try again.', 'Invite sent to bo.', 'Could not load your online matches. Check your connection and try again.'].map(passingNote)).toEqual([false, false, false]);
});
it('the next game is another game that waits for you, in the order of Home', () => {
  const past = new Date(Date.now() - 60_000).toISOString(), at = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
  const row = (game_id: string, more: object = {}) => ({ game_id, seat: 0, turn: 0, action: 'ready', status: 'playing', kind: 'friend', deadline_at: at(2),
    opponent: { handle: 'name-' + game_id, computer: false, deleted: false }, ...more }) as InboxEntry;
  const rows = [row('open'), row('later'), row('theirs', { turn: 1, action: 'waiting' }), row('late', { deadline_at: past }), row('link', { status: 'waiting', action: 'waiting' }),
    row('ready-setup', { status: 'setup', deadline_at: null }), row('done-setup', { status: 'setup', action: 'waiting', deadline_at: null }), row('soon', { deadline_at: at(1) }),
    row('claim', { turn: 1, action: 'waiting', deadline_at: past })];
  // The open game, their turn, your own time that is up, and an open invite are not a next game. A win to claim is.
  expect(waitingGames(rows, 'open').map(game => game.id)).toEqual(['soon', 'later', 'claim', 'ready-setup']);
  expect(waitingGames([row('later'), row('soon', { deadline_at: at(1) })], '')).toEqual([{ id: 'soon', name: 'name-soon' }, { id: 'later', name: 'name-later' }]);
  expect(waitingGames([row('gone', { opponent: { handle: null, deleted: true } }), row('none', { opponent: null })], '').map(game => game.name)).toEqual(['Deleted player', 'A player']);
  expect(waitingGames([row('solo', { level: 'beginner', opponent: { computer: true } })], '')).toEqual([{ id: 'solo', name: 'Friendly Bot' }]);
  expect(waitingGames([row('open')], 'open')).toEqual([]);
});
it('refreshes Next match on each read without fetching invitations or a board', async () => {
  const { onlineHost } = await import('./index'), reads: string[] = [];
  const ready = (game_id: string, handle: string) => ({ game_id, seat: 0, turn: 0, action: 'ready', status: 'playing', kind: 'friend', deadline_at: null, opponent: { handle } });
  let games = [ready('two', 'bo')];
  const send = vi.fn(async (input: RequestInfo | URL) => {
    const { pathname, search, searchParams } = new URL(String(input), 'https://kingdown.test');
    reads.push(pathname + search);
    if (pathname === '/api/me/games') return Response.json(searchParams.has('invitations') ? { games, invitations: [] } : games);
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() }); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('sessionStorage', memoryStorage());
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  expect(await host.waitingGames('one')).toEqual([]); // signed out, or a guest: no list
  await host.signIn(); reads.length = 0;
  expect(await host.waitingGames('one')).toEqual([{ id: 'two', name: 'bo' }]);
  games = [ready('three', 'cy')]; // The offered game ended before the tap.
  expect(await host.waitingGames('one')).toEqual([{ id: 'three', name: 'cy' }]);
  expect(reads).toEqual(['/api/me/games', '/api/me/games']);
});
it('a game whose move time ran out on your turn is not "Your turn" on Home', () => {
  const past = new Date(Date.now() - 60_000).toISOString(), future = new Date(Date.now() + 864e5).toISOString();
  const base = { game_id: 'g', revision: 3, seat: 0, status: 'playing', action: 'ready', turn: 0, kind: 'friend', speed: 'daily', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', last_commands: [], server_now: new Date().toISOString(), opponent: { handle: 'bo', icon: null, avatar: null, computer: false, deleted: false }, draw_offer: null, abort_open: false, legal: [] } as never as View;
  expect(personGame({ ...base, deadline_at: past })).toMatchObject({ mine: false, status: 'Time is up' });
  expect(personGame({ ...base, deadline_at: future })).toMatchObject({ mine: true, status: 'Your turn' });
  // A row whose move time ran out shows no time left (ticket 16, point 2).
  expect(deadlineLine(past)).toBe('');
  expect(deadlineLine(future, Date.parse(future) - 5 * 3_600_000 - 60_000)).toBe('5 hours');
});
it('Home shows only the open offers of the opponent, from the server record', () => {
  const past = new Date(Date.now() - 60_000).toISOString(), future = new Date(Date.now() + 864e5).toISOString();
  const base = { game_id: 'g', revision: 3, seat: 0, status: 'playing', action: 'ready', turn: 0, kind: 'friend', speed: 'daily', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', last_commands: [], server_now: new Date().toISOString(), opponent: { handle: 'bo', icon: null, avatar: null, computer: false, deleted: false }, draw_offer: null, abort_open: false, legal: [], deadline_at: future } as never as View;
  expect(personGame({ ...base, draw_offer: 1 })).toMatchObject({ offer: 'draw', status: 'Your turn. Draw offered' });
  expect(personGame({ ...base, turn: 1, action: 'waiting', draw_offer: 1 })).toMatchObject({ offer: 'draw', status: 'Their turn. Draw offered' });
  // Your own offer, and an offer in a game whose time is up, change nothing.
  for (const view of [{ ...base, draw_offer: 0 }, { ...base, draw_offer: 1, deadline_at: past }] as View[]) expect(personGame(view)).not.toHaveProperty('offer');
  expect(personGame({ ...base, draw_offer: 1, deadline_at: past }).status).toBe('Time is up');
  const over = { ...base, status: 'finished', action: 'finished', deadline_at: null, result: { winner: 1, reason: 'checkmate' }, rematch_offer: 1, rematch_game_id: null, rematch_allowed: true } as never as View;
  expect(personGame(over)).toMatchObject({ offer: 'rematch', status: 'You lose. Wants a rematch' });
  expect(personGame({ ...over, result: { winner: 0, reason: 'checkmate' } } as View).status).toBe('You win. Wants a rematch');
  expect(personGame({ ...over, result: { winner: null, reason: 'draw' } } as never as View).status).toBe('Draw. Wants a rematch');
  for (const closed of [{ rematch_offer: 0 }, { rematch_offer: null }, { rematch_game_id: 'next' }, { rematch_allowed: false }, { opponent: { ...over.opponent, deleted: true } }]) {
    expect(personGame({ ...over, ...closed } as View)).not.toHaveProperty('offer');
    expect(personGame({ ...over, ...closed } as View).status).toBe('You lose');
  }
});
it('Home cards: a turn that can run out, a win to claim, Bot, then the rest; an invitation stays above a rematch offer', () => {
  const now = Date.parse('2026-11-16T00:00:00Z');
  const row = (id: string, mine: boolean, deadline: string | null, more = {}) => ({ id, mine, state: 'playing' as const, deadline, ...more });
  const games = [row('theirs', false, '2026-11-17'), row('claim', true, '2026-11-15'), row('open', true, null), row('later', true, '2026-11-19'), row('soon', true, '2026-11-17')].sort(gameOrder);
  expect(cardOrder(games, true, now).map(game => game?.id ?? 'bot')).toEqual(['soon', 'later', 'claim', 'bot', 'open', 'theirs']);
  expect(cardOrder(games, false, now).map(game => game?.id)).toEqual(['soon', 'later', 'claim', 'open', 'theirs']);
  expect(cardOrder([], true, now)).toEqual([undefined]);
  const done = (id: string, more = {}) => ({ id, mine: false, state: 'finished' as const, deadline: null, ...more });
  expect([done('rematch', { offer: 'rematch' as const }), done('invite', { invite: true })].sort(gameOrder).map(game => game.id)).toEqual(['invite', 'rematch']);
});
it('a tap after the own move time ran out gives the turn line (ticket 16, point 4)', () => {
  expect(timeUpLine({ phase: 'their-move', clock: { mine: true, left: 0 } })).toBe('Your time is up.');
  expect(timeUpLine({ phase: 'their-move', clock: { mine: true, left: 0 } })).toBe(personTurn({ phase: 'their-move', connection: 'online', clock: { mine: true, left: 0 } }));
  expect(timeUpLine({ phase: 'their-move', clock: { mine: false, left: 0 } })).toBeUndefined();
  expect(timeUpLine({ phase: 'sending', clock: { mine: true, left: 10 } })).toBeUndefined();
  expect(timeUpLine(undefined)).toBeUndefined();
});
it('the other player sees that the time is up and that a claim is possible; the row needs that player (ticket 16, point 3)', () => {
  const past = new Date(Date.now() - 60_000).toISOString(), future = new Date(Date.now() + 864e5).toISOString();
  const base = { game_id: 'g', revision: 3, seat: 1, status: 'playing', action: 'waiting', turn: 0, kind: 'friend', speed: 'daily', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', last_commands: [], server_now: new Date().toISOString(), opponent: { handle: 'bo', icon: null, avatar: null, computer: false, deleted: false }, draw_offer: null, abort_open: false, legal: [] } as never as View;
  expect(personGame({ ...base, deadline_at: past })).toMatchObject({ mine: true, status: 'Claim your win' });
  expect(personGame({ ...base, deadline_at: past, abort_open: true })).toMatchObject({ mine: true, status: 'End the match' });
  expect(personGame({ ...base, deadline_at: future })).toMatchObject({ mine: false, name: 'bo', status: 'Their turn' });
  // The row shows the name; its status does not repeat it (a long handle broke at its hyphen).
  const long = { ...base, deadline_at: future, opponent: { handle: 'midnight-rook-42', icon: null, avatar: null, computer: false, deleted: false } } as View;
  expect(personGame(long).status).not.toContain('midnight-rook-42');
  expect(personGame({ ...base, kind: 'solo', deadline_at: past } as View)).toMatchObject({ mine: false });
});
it('a finished row says "You win" or "You lose", as the result page does', () => {
  const base = { game_id: 'g', revision: 9, seat: 0, status: 'finished', action: 'done', turn: 1, kind: 'friend', speed: 'daily', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', last_commands: [], server_now: new Date().toISOString(), opponent: { handle: 'swift-guard-86', icon: null, avatar: null, computer: false, deleted: false }, draw_offer: null, abort_open: false, legal: [], deadline_at: null } as never as View;
  expect(personGame({ ...base, result: { winner: 1, reason: 'resignation' } } as View)).toMatchObject({ name: 'swift-guard-86', state: 'finished', mine: false, status: 'You lose' });
  expect(personGame({ ...base, result: { winner: 0, reason: 'resignation' } } as View)).toMatchObject({ state: 'finished', mine: false, status: 'You win' });
  expect(personGame({ ...base, result: { winner: null, reason: 'agreement' } } as View)).toMatchObject({ state: 'finished', mine: false, status: 'Draw' });
});
it('the Home lines give the nearest whole day from 2 days (ticket 17, point 3)', () => {
  const HOUR = 3_600_000, DAY = 24 * HOUR, now = Date.parse('2026-11-26T12:00:00Z'), at = (ms: number) => new Date(now + ms).toISOString();
  expect(deadlineLine(at(3 * DAY - 60_000), now)).toBe('3 days');
  expect(deadlineLine(at(2 * DAY + 11 * HOUR), now)).toBe('2 days');
  const invite = { invite_id: 'i', game_id: 'g', direction: 'incoming', state: 'open', options: null, player: { handle: 'bo', avatar: null }, expires_at: at(6 * DAY + 20 * HOUR) } as never;
  expect(homeInvite(invite, now).line).toBe('Invite · Pieces only · Expires in 7 days');
});
it('discards a Home read that began before Decline and fetches the next invitation', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  let held = false, id = 'first', release!: () => void, ready!: () => void;
  const older = new Promise<void>(resolve => { release = resolve; });
  const reading = new Promise<void>(resolve => { ready = resolve; });
  const send = async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://kingdown.test');
    if (url.pathname === '/api/me/record') return Response.json({ history: [] });
    if (url.pathname.endsWith('/decline')) { id = 'second'; return Response.json({ state: 'declined' }); }
    if (url.pathname !== '/api/me/games') return Response.json({ me: { handle: 'alice', icon: null } });
    const invite_id = id;
    if (held) { held = false; ready(); await older; }
    return Response.json({ games: [], invitations: [{ invite_id, direction: 'incoming', state: 'open' }] });
  };
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); await host.refresh();
  held = true;
  const early = host.refresh(); await reading;
  await host.declineInvite(host.incomingInvites[0]);
  expect(host.incomingInvites).toEqual([]);
  release(); await early;
  await vi.waitFor(() => expect(host.incomingInvites.map(row => row.invite_id)).toEqual(['second']));
});

it('Home follows the cursor beyond 50 filtered rows and keeps the last list through an offline return', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const reads: (string | null)[] = [], cursor = '2026-12-26T12:00:00.123456Z|' + 'a'.repeat(64);
  let offline = false, oldest = '51';
  const send = async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://kingdown.test');
    if (url.pathname === '/api/me/record') return Response.json({ history: [] });
    if (url.pathname !== '/api/me/games') return Response.json({ me: { handle: 'alice', icon: null } });
    const before = url.searchParams.get('before');
    reads.push(before);
    if (!before) return Response.json({ games: [], next_before: cursor,
      invitations: Array.from({ length: 50 }, (_, i) => ({ invite_id: String(i), direction: 'outgoing', state: 'accepted' })) });
    if (offline) return Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
    return Response.json({ games: [], next_before: null, invitations: [
      { invite_id: oldest, direction: 'incoming', state: 'open' }, { invite_id: 'older', direction: 'outgoing', state: 'declined' },
    ] });
  };
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); await host.refresh();
  expect(reads.slice(-2)).toEqual([null, cursor]);
  expect(host.incomingInvites.map(i => i.invite_id)).toEqual(['51']);
  expect(host.inviteUpdates.map(i => i.invite_id)).toEqual(['older']);
  await host.dismissInvite(host.inviteUpdates[0]);
  offline = true; oldest = '52'; await host.pollHome();
  expect(host.incomingInvites.map(i => i.invite_id)).toEqual(['51']);
  offline = false; await host.pollHome();
  expect(host.incomingInvites.map(i => i.invite_id)).toEqual(['52']);
  expect(host.inviteUpdates).toEqual([]);
});

it('Home finds an invitation with one list read and loads a changed game immediately', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const storage = memoryStorage(), reads: string[] = [];
  let revision = 3, invited = false;
  const send = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    reads.push(path);
    if (path === '/api/me/games') return Response.json({
      games: [{ game_id: 'one', revision, status: 'playing', turn: 1 }],
      invitations: invited ? [{ game_id: 'two', invite_id: 'abc', direction: 'incoming', state: 'open' }] : [],
    });
    if (path === '/api/me/record') return Response.json({ history: [] });
    if (path === '/api/games/one') return Response.json({ game_id: 'one', revision, status: 'playing', turn: 1 });
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage, fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); await host.refresh();
  reads.length = 0;
  invited = true;
  await host.pollHome();
  expect(host.incomingInvites.map(row => row.game_id)).toEqual(['two']);
  expect(reads).toEqual(['/api/me/games']);
  reads.length = 0;
  revision++;
  await host.pollHome();
  expect(host.views[0].revision).toBe(4);
  expect(reads.filter(path => path === '/api/games/one')).toHaveLength(1);
  expect(reads.filter(path => path === '/api/me/games')).toHaveLength(1);
  reads.length = 0;
  await host.pollHome();
  expect(reads).toEqual(['/api/me/games']);
  reads.length = 0;
  await host.refresh();
  expect(reads).toContain('/api/me/record');
  expect(reads).toContain('/api/games/one');
});
it('Home keeps a result row for 24 hours after the end, seen or not; after that only an unseen result stays (ticket 17, point 1)', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const HOUR = 3_600_000, ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
  const rows = { fresh: ago(1), edge: ago(23.9), old: ago(25), unseen: ago(30) };
  const storage = memoryStorage();
  for (const id of ['fresh', 'edge', 'old'] as const) storage.setItem(`kingdown.people-seen.alice.${id}`, rows[id]);
  const send = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    if (path === '/api/me/games') return Response.json({ games: [], invitations: [] });
    if (path === '/api/me/record') return Response.json({ history: Object.entries(rows).map(([game_id, finished_at]) => ({ game_id, finished_at, result: 'won', opponent: { handle: 'bo', computer: false, deleted: false } })) });
    if (path.startsWith('/api/games/')) return Response.json({ game_id: path.slice(11), status: 'finished', seat: 0, result: { winner: 0, reason: 'resignation' } });
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage, fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); await host.refresh();
  expect(host.views.map(view => view.game_id).sort()).toEqual(['edge', 'fresh', 'unseen']);
  // The seen key does not change.
  expect(storage.getItem('kingdown.people-seen.alice.fresh')).toBe(rows.fresh);
});
it('Play again lists no guest opponent: a guest name is not an account handle, so an invite to it would fail', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const row = (game_id: string, handle: string, extra = {}) => ({ game_id, finished_at: new Date().toISOString(), result: 'won', opponent: { handle, icon: null, computer: false, deleted: false, level: null, ...extra } });
  const send = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    if (path === '/api/me/games') return Response.json({ games: [], invitations: [] });
    if (path === '/api/me/record') return Response.json({ history: [row('g1', 'bold-ogre-k7m2', { guest: true }), row('g2', 'bob'), row('g3', 'calm-fox-a1b2', { guest: true }), row('g4', 'carol')] });
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn();
  expect((await host.host.recent()).map(entry => entry.handle)).toEqual(['bob', 'carol']);
});
it('each computer level has its approved portrait', () => {
  expect(['casual','clever','club'].map(level => computerPortrait(level as 'casual'))).toEqual([1,2,3].map(n => `/interface/computer-king-${n}-96.webp`));
});
it.each(['pieces','powers','cards','both'] as const)('both players ready and play the %s game through the existing service', async rules => {
  const service = fixtureService();
  try {
    await service.handle('alice',{handle:'alice'}); await service.handle('bob',{handle:'bob'});
    const view = await service.create('alice',{kind:'friend',options:onlineOptions(rules)}), link = await service.invite('alice',view.game_id), server = fakeServer(service);
    const player = (name: string) => peopleController({ userId:name, storage:memoryStorage(), server:peopleServer(onlineClient({token:async()=>name,fetch:server.fetch,wait:async()=>{}})) });
    const alice = player('alice'), bob=player('bob'); await bob.join({token:link.token}); await alice.open(view.game_id);
    // A king setup step comes only with king powers: a cards game with no powers starts at once.
    if (rules === 'powers' || rules === 'both') { expect(alice.state().phase).toBe('setup'); expect(await bob.ready()).toBe(false); expect(await alice.ready()).toBe(true); await bob.refresh(); expect(await bob.ready()).toBe(true); await alice.refresh(); }
    expect(alice.state().phase).toBe('your-move'); expect(bob.state().game).toBeTruthy();
    const draft=alice.state().draft!; await alice.stage(draft.at(12,28)[0]); expect(await alice.send()).toBe(true); await bob.refresh();
    expect(bob.state().phase).toBe('your-move');
    const row=personGame(await service.view('bob',view.game_id));
    expect(row).toMatchObject({name:'alice',mine:true,state:'playing',icon:null}); expect(row.preview!.last!.move.to).toBe(28); expect(row.preview!.player).toBe(1);
  } finally { await service.close(); }
});

it.each(['black', 'white'] as const)('Home tells the player who holds up a powers game to open it: a %s host who left', async colour => {
  const service = fixtureService();
  try {
    for (const name of ['alice', 'bob']) await service.handle(name, { handle: name });
    const made = await service.create('alice', { kind: 'friend', colour, options: onlineOptions('powers') }), link = await service.invite('alice', made.game_id), server = fakeServer(service);
    const bob = peopleController({ userId: 'bob', storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => 'bob', fetch: server.fetch, wait: async () => {} })) });
    const status = async (name: string) => personGame(await service.view(name, made.game_id)).status;
    await bob.join({ token: link.token }); await bob.ready();
    expect([await status('alice'), await status('bob')]).toEqual(['Open to start', 'Getting the match ready']);
    if (colour === 'black') return;
    // White is ready now, and Black has gone.
    const alice = peopleController({ userId: 'alice', storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => 'alice', fetch: server.fetch, wait: async () => {} })) });
    await alice.open(made.game_id); expect(await alice.ready()).toBe(true);
    expect([await status('alice'), await status('bob')]).toEqual(['Getting the match ready', 'Open to start']);
  } finally { await service.close(); }
});

it('person rules name the opponent and Send, while the shared bot copy stays intact', () => { const line="Bot: Mercy protects 4 pieces. Select End turn. Bot's turn ends. Your robot waits."; expect(personWords(line)).toBe("Opponent: Mercy protects 4 pieces. Select Send turn. Opponent's turn ends. Your robot waits."); expect(line).toContain('Bot:'); expect(personWords("The Bot's turn ends.")).toBe("The opponent's turn ends."); expect(personWords('No move left. End your turn.')).toBe('No move left. Send your turn.'); });

it('a canceled game without a board has no result, rather than a draw', async () => {
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' });
    const game = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') });
    await service.command('alice', game.game_id, { command_id: crypto.randomUUID(), expected_revision: game.revision, action: { type: 'abort' } });
    const view = await service.view('alice', game.game_id);
    expect(view.fen).toBe('');
    expect(personGame(view)).toMatchObject({ state: 'finished', status: 'The match ends with no winner.', preview: null });
  } finally { await service.close(); }
});

it.each(['win', 'end'] as const)('an available %s claim replaces the waiting message', claim => {
  const position = { phase: 'their-move', connection: 'online', claim } as const;
  expect(personTurn(position)).toBe(claim === 'win' ? 'Their time is up. Claim your win.' : 'Time is up. Too few moves, so nobody wins.');
  expect(personTurn({ ...position, phase: 'checking' })).toBe('Checking your turn…');
  expect(personTurn({ ...position, connection: 'offline' })).toBe('You are offline.');
});

it.each([
  ['checking', 'auth', 'Sign in to send your turn.'],
  ['staged', 'auth', 'Sign in to send your turn.'],
  ['their-move', 'auth', 'Sign in to go on.'],
  ['your-move', 'auth', 'Sign in to go on.'],
  ['loading', 'auth', 'Sign in to go on.'],
  ['over', 'auth', 'Sign in to go on.'],
  ['sending', 'online', 'Sending your turn…'],
  ['checking', 'online', 'Checking your turn…'],
  ['their-move', 'online', 'Your opponent’s turn.'],
  ['staged', 'offline', 'You are offline. This turn is not sent yet.'],
  ['their-move', 'offline', 'You are offline.'],
  ['your-move', 'offline', 'You are offline.'],
  ['sending', 'offline', 'You are offline. Your turn may not have arrived yet.'],
  ['checking', 'offline', 'You are offline. Your turn may not have arrived yet.'],
  ['your-move', 'online', undefined],
] as const)('turn words use the phase %s and connection %s', (phase, connection, expected) => {
  expect(personTurn({ phase, connection })).toBe(expected);
});

it('a refused provider return never opens an older cached account', async () => {
  const storage=memoryStorage(); storage.setItem('kingdown.auth','fixture cached account');
  vi.stubGlobal('location',new URL('https://kingdown.test/next.html?code=fixture&sb_flow_id=flow_12345678'));
  vi.stubGlobal('history',{state:{},replaceState:vi.fn()}); vi.stubGlobal('sessionStorage',memoryStorage());
  vi.stubGlobal('navigator',{onLine:true}); vi.stubGlobal('matchMedia',()=>({matches:false}));
  const auth=vi.fn(async()=>({ onSession:()=>()=>{}, readSession:async()=>({userId:'old-account',accessToken:'fixture-token'}) }) as never);
  const send=vi.fn(async(input: RequestInfo | URL)=>Response.json(String(input).endsWith('/games')?[]:String(input).endsWith('/record')?{history:[]}:{me:{handle:'older-player',icon:null}}));
  const { onlineHost }=await import('./index');
  const host=onlineHost({auth,storage,fetch:send,rules:()=> 'pieces',setRules(){},changed(){},open(){},home(){},toast(){}});
  expect(await host.init()).toEqual({status:'retry'}); expect(host.signedIn).toBe(false); expect(auth).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
});

describe('the account does not load after a correct email code', () => {
  const page = async (fault: () => Response | Promise<Response>, lists = async () => ({ games: [] as unknown[], invitations: [] as unknown[] }), toast = () => {}) => {
    vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
    vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const signedIn = { current: null as { userId: string; accessToken: string } | null }, changed = vi.fn();
    // The service takes a code one time only.
    const verifyEmailCode = vi.fn().mockRejectedValue(Object.assign(new Error('Token has expired or is invalid'), { status: 403 }))
      .mockImplementationOnce(async () => signedIn.current = { userId: 'alice', accessToken: 'alice-session' });
    let faults = 1;
    const names: unknown[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith('/api/me/handle')) names.push(init?.body);
      if (path.endsWith('/api/me/settings') && faults-- > 0) return fault();
      return Response.json(path.includes('/games') ? await lists() : path.includes('/record') ? { history: [] } : { me: { handle: 'alice', icon: null } });
    };
    const { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession: () => () => {}, readSession: async () => signedIn.current, verifyEmailCode }) as never, storage: memoryStorage(), fetch: send,
      rules: () => 'pieces', setRules() {}, changed, open() {}, home() {}, toast });
    return { host, verifyEmailCode, changed, signedIn, names };
  };
  const down = () => Response.json({ code: 'UNAVAILABLE', message: '' }, { status: 503 });

  it.each([['answers 503', down], ['is lost', () => { throw new TypeError('Failed to fetch'); }]])('the reply %s: the page stays signed out, and the next Continue signs in with the same code', async (_name, fault) => {
    const { host, verifyEmailCode, changed } = await page(fault);
    await expect(host.host.verifyCode('alice@example.test', '123456')).rejects.toThrow();
    // Signed out in full: a session with no name would open the name sheet and replace the name of this player.
    expect(host.signedIn).toBe(false); expect(host.host.me()).toBeNull(); expect(changed).toHaveBeenCalled();
    await host.host.verifyCode('alice@example.test', '123456');
    expect(verifyEmailCode).toHaveBeenCalledTimes(1);
    expect(host.signedIn).toBe(true); expect(host.host.me()).toEqual({ handle: 'alice', icon: null });
  });

  it.each([['another code', 'alice@example.test', '654321', 'alice-session'], ['another address', 'bob@example.test', '123456', 'alice-session'],
    ['another account in this browser', 'alice@example.test', '123456', 'bob-session']])('%s goes to the sign-in service again', async (_name, email, code, accessToken) => {
    const { host, verifyEmailCode, signedIn } = await page(down);
    await expect(host.host.verifyCode('alice@example.test', '123456')).rejects.toThrow();
    signedIn.current = { userId: accessToken.split('-')[0], accessToken };
    await expect(host.host.verifyCode(email, code)).rejects.toMatchObject({ status: 403 });
    expect(verifyEmailCode).toHaveBeenCalledTimes(2); expect(host.signedIn).toBe(false);
  });

  it('the lost session takes its open sheets and its running reads with it', async () => {
    let answer!: () => void; const held = new Promise<void>(done => { answer = done; }), toast = vi.fn(), close = vi.fn();
    let reading: Promise<void> | undefined;
    const { host } = await page(() => { host.safety.onAccountChange(close); reading = host.refresh(); return down(); },
      async () => { await held; return { games: [], invitations: [{ invite_id: 'i', game_id: 'g', direction: 'incoming', state: 'open' }] }; }, toast);
    await expect(host.host.verifyCode('alice@example.test', '123456')).rejects.toThrow();
    expect(close).toHaveBeenCalled();
    answer(); await reading;
    // The page is signed out: a late list must not show an invite, and must not say that the games cannot load.
    expect(host.incomingInvites).toEqual([]); expect(toast).not.toHaveBeenCalled();
  });

  it('a name sheet that opens before the account has loaded keeps the name of the player', async () => {
    let answer!: () => void; const held = new Promise<void>(done => { answer = done; }), asked = vi.fn(), name = { handle: 'brave-knight-31', icon: 'knight' } as const;
    const { host, names } = await page(async () => { asked(); await held; return Response.json({ me: { handle: 'alice', icon: null } }); });
    const signingIn = host.host.verifyCode('alice@example.test', '123456');
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    expect(host.host.me()).toEqual({ handle: null, icon: null }); // Join opens the name sheet for this state.
    await host.host.saveName(name);
    expect(host.host.me()).toEqual({ handle: 'alice', icon: null });
    // The same sheet, with the press after the account has loaded.
    answer(); await signingIn; await host.host.saveName(name);
    expect(names).toEqual([]); expect(host.host.me()).toEqual({ handle: 'alice', icon: null });
  });
});

it('gives Home the figure of each player and never a photo, also from a server that still sends one, and connects named invites when Friends is on', async () => {
  vi.stubEnv('VITE_FRIENDS', '1');
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' });
    await service.handle('bob', { handle: 'bob' });
    await service.handle('carol', { handle: 'carol' });
    await service.handle('bob', { icon: 'ogre' });
    // An older server sends the address of a sign-in photo with every player.
    const book = fakeFriends(['alice', 'bob', 'carol'], actor => service.profile(actor) as never);
    const server = fakeServer(service, book), photo = 'https://img.example/photo.png';
    const older: typeof fetch = async (...request) => {
      const answer = await server.fetch(...request);
      return new Response((await answer.text()).replaceAll('"avatar":null', `"avatar":"${photo}"`), { status: answer.status, headers: answer.headers });
    };

    // Seed one finished game between alice and bob so bob is a recent/known opponent.
    const past = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') });
    const pastLink = await service.invite('alice', past.game_id);
    await service.join('bob', pastLink.token);
    await service.command('alice', past.game_id, { command_id: 'resign-past', expected_revision: 1, action: { type: 'resign' } });

    const { onlineHost } = await import('./index');
    const makeHost = (actor: string, storage = memoryStorage()) => {
      const opened: string[] = [], toasts: string[] = [];
      let changes = 0;
      storage.setItem('kingdown.auth', actor);
      const auth = async () => ({
        onSession: () => () => {},
        readSession: async () => ({ userId: actor, accessToken: actor }),
        providers: async () => [],
      }) as never;
      const instance = onlineHost({
        auth, storage, fetch: older,
        rules: () => 'pieces', setRules() {},
        changed: () => { changes++; }, open: id => opened.push(id), home() {}, toast: line => toasts.push(line),
      });
      return { host: instance, opened, toasts, storage, get changes() { return changes; } };
    };

    const alice = makeHost('alice'), bob = makeHost('bob'), carol = makeHost('carol');
    await alice.host.init(); await alice.host.refresh();
    await bob.host.init(); await bob.host.refresh();
    await carol.host.init(); await carol.host.refresh();

    // Both the build and this fixture server opt in to named invites.
    expect(alice.host.host.named).not.toBe(false);
    expect(await alice.host.host.known()).toEqual([{ handle: 'bob', icon: 'ogre' }]);
    expect(await alice.host.host.recent()).toMatchObject([{ handle: 'bob', icon: 'ogre', result: 'lost' }]);
    expect(await alice.host.host.find('bo')).toEqual([{ handle: 'bob', icon: 'ogre' }]);
    expect(await alice.host.host.find('carol')).toEqual([]); // No shared game or friendship with Carol.

    // Sender sends named invite -> local view becomes "Invite sent" with the figure of the recipient.
    await alice.host.host.invite('bob', 'pieces');
    const sentRow = personGame(alice.host.views.find(v => v.status === 'waiting')!);
    expect(sentRow).toMatchObject({ name: 'bob', icon: 'ogre', state: 'waiting', status: 'Invite sent' });

    // Receiver refreshes -> sees incoming invite -> declines -> sender sees declined update -> dismisses.
    await bob.host.refresh();
    expect(bob.host.incomingInvites).toHaveLength(1);
    const invited = homeInvite(bob.host.incomingInvites[0]);
    expect(invited).toMatchObject({ kind: 'incoming', name: 'alice', icon: null });
    const pending = bob.host.incomingInvites[0];
    await Promise.all([bob.host.declineInvite(pending), bob.host.acceptInvite(pending), bob.host.declineInvite(pending)]);
    expect(bob.opened).toEqual([]);
    expect(bob.toasts.filter(line => line === 'Invite declined.')).toHaveLength(1);
    expect(bob.host.incomingInvites).toEqual([]);
    expect(bob.toasts).toContain('Invite declined.');

    await alice.host.refresh();
    expect(alice.host.inviteUpdates).toHaveLength(1);
    const declined = homeInvite(alice.host.inviteUpdates[0]);
    expect(declined).toMatchObject({ kind: 'declined', name: 'bob', line: 'Invite declined' });
    await alice.host.dismissInvite(alice.host.inviteUpdates[0]);
    expect(alice.host.inviteUpdates).toEqual([]);
    await alice.host.refresh();
    expect(alice.host.inviteUpdates).toEqual([]);

    // Sender sends second named invite -> receiver accepts -> game opens.
    await alice.host.host.invite('bob', 'powers');
    await bob.host.refresh();
    const stale = bob.host.incomingInvites[0], acceptedId = stale.game_id;
    await bob.host.acceptInvite(bob.host.incomingInvites[0]);
    expect(bob.opened).toEqual([acceptedId]);
    await bob.host.declineInvite(stale);
    expect(bob.toasts.at(-1)).toBe('Invite already accepted.');
    expect(bob.host.incomingInvites).toEqual([]);
    const bobView = bob.host.views.find(v => v.game_id === acceptedId)!;
    expect(personGame(bobView)).toMatchObject({ name: 'alice', icon: null, state: 'setup' });

    await carol.host.host.invite('bob', 'pieces');
    await bob.host.refresh();
    expect(homeInvite(bob.host.incomingInvites[0])).toMatchObject({ kind: 'incoming', name: 'carol', icon: null });
    await bob.host.acceptInvite(bob.host.incomingInvites[0]);
    const carolView = bob.host.views.find(v => v.opponent?.handle === 'carol')!;
    expect(personGame(carolView)).toMatchObject({ name: 'carol', icon: null });
    expect(personGame({ ...carolView, opponent: { ...carolView.opponent!, deleted: true } })).toMatchObject({ name: 'Deleted player', icon: null });
    // The older server did send photos; no list that a page draws from keeps one.
    expect(JSON.stringify(alice.host.views)).toContain(photo);
    const drawn = [...alice.host.views.map(personGame), ...bob.host.views.map(personGame)].map(({ view: _view, ...row }) => row);
    expect(JSON.stringify([invited, declined])).not.toContain(photo);
    expect(JSON.stringify([drawn, await alice.host.host.known(), await alice.host.host.recent(), await alice.host.host.find('bo')])).not.toContain(photo);
  } finally { await service.close(); }
});
it.each(['pieces', 'powers', 'cards', 'both'] as const)('both invite paths carry the selected options to the recipient: %s', async rules => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const server = fakeServer(service), { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
      storage: memoryStorage(), fetch: server.fetch, rules: () => rules, setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
    await host.signIn();
    const choices = { pool: ['R', 'B', 'N', 'G'], arrangement: 'manual' as const, cardPool: ['Freeze', 'Haste', 'Flight', 'MirrorB'] as const, king: { king: 'Spirit', power: 'Mercy' } as const };
    await host.host.invite('bob', rules, choices);
    const named = host.views.at(-1)!;
    const link = await host.host.createLink(rules, choices), token = new URL(link).hash.slice('#join='.length);
    const preview = await service.preview('bob', token);
    const waiting = host.views.at(-1)!;
    // Only Copy on this open game can reuse the address. A different or replaced invitation has none.
    expect(host.linkFor(named)).toBeUndefined();
    expect(host.linkFor(waiting) === link).toBe(true);
    expect(host.linkFor({ ...waiting, invite_id: 'changed' })).toBeUndefined();
    expect(host.linkFor({ ...waiting, status: 'playing' })).toBeUndefined();
    expect(server.calls.filter(call => call.method === 'POST' && call.path.endsWith('/invite'))).toHaveLength(0);
    const expected = onlineOptions(rules, choices);
    expect(named.options).toEqual(expected); expect(preview.options).toEqual(expected);
    const joined = await service.join('bob', token); expect(joined.options).toEqual(expected);
    const creates = server.calls.filter(call => call.method === 'POST' && call.path === '/api/games?reads=1');
    expect(creates).toHaveLength(2); expect(creates.map(call => (call.body as { options: unknown }).options)).toEqual([expected, expected]);
  } finally { await service.close(); }
});


it('binds both invite paths and the joining seat before the next-game preference changes', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const server = fakeServer(service), storage = memoryStorage(), bobStore = memoryStorage();
    const { onlineHost } = await import('./index');
    const hostFor = (userId: string, storage: ReturnType<typeof memoryStorage>) => onlineHost({
      auth: async () => ({ onSession: () => () => {}, readSession: async () => ({ userId, accessToken: userId }) }) as never,
      storage, fetch: server.fetch, rules: () => 'both', setRules() {}, changed() {}, open() {}, home() {}, toast() {},
    });
    const alice = hostFor('alice', storage), bob = hostFor('bob', bobStore); await alice.signIn(); await bob.signIn();
    const mud = { king: 'Mud', power: 'Leap' } as const, shadow = { king: 'Shadow', power: 'Darkness' } as const;
    const link = await alice.host.createLink('both', { ...PANEL_OPTIONS, arrangement: 'manual', king: mud });
    const first = alice.views[0];
    await alice.host.invite('bob', 'both', { ...PANEL_OPTIONS, arrangement: 'manual', king: shadow });
    const second = alice.views.find(v => v.game_id !== first.game_id)!;
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Flame', power: 'Haste' } }));
    expect(await seatKing(storage, 'alice', first)).toEqual({ king: 'Mud', power: 'March' });
    expect(await seatKing(storage, 'alice', second)).toEqual(shadow);
    bobStore.setItem('kingdown.game-options', JSON.stringify({ king: mud }));
    await bob.host.join({ token: new URL(link).hash.slice(6) });
    const joined = bob.views.find(v => v.game_id === first.game_id)!;
    bobStore.setItem('kingdown.game-options', JSON.stringify({ king: shadow }));
    await bob.host.join({ token: new URL(link).hash.slice(6) });
    expect(await seatKing(bobStore, 'bob', joined)).toEqual({ king: 'Mud', power: 'March' });
    const controller = (userId: string, storage: ReturnType<typeof memoryStorage>) => peopleController({ userId, storage, server: peopleServer(onlineClient({ token: async () => userId, fetch: server.fetch })) });
    const a = controller('alice', storage), b = controller('bob', bobStore); await a.open(first.game_id); await b.open(first.game_id);
    const black = first.seat === 1 ? a : b, white = first.seat === 0 ? a : b;
    await black.ready(); await white.refresh(); await white.ready(); await black.refresh();
    expect(a.state().game!.rules.kings).toEqual([{ king: 'Mud', power: 'March' }, { king: 'Mud', power: 'March' }]);
    expect(JSON.parse(storage.getItem('kingdown.game-options')!).king).toEqual({ king: 'Flame', power: 'Haste' });
  } finally { await service.close(); }
});


const deferred = <T>() => { let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
it.each(['invite', 'inviteBack', 'createLink', 'createLinkFallback', 'join', 'acceptInvite'] as const)('a delayed %s binds the requesting account and stops stale page updates', async action => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  for (const replacement of [null, 'bob']) {
    let actor: string | null = 'alice', onSession!: (value: any) => void;
    const storage = memoryStorage(), started = deferred<void>(), reply = deferred<Response>(), opened = vi.fn(), changed = vi.fn();
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Mud', power: 'Leap' } }));
    const view = { game_id: 'delayed', status: 'setup', seat: 1, options: onlineOptions('both') } as never;
    const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'https://kingdown.test').pathname;
      if (path === '/api/games' && action === 'createLinkFallback') return Response.json({ view });
      if (path === '/api/games' || path === '/api/invites/redeem' || path.endsWith('/invite')) { started.resolve(); return reply.promise; }
      if (path === '/api/me/games') return Response.json({ games: [], invitations: [] });
      if (path === '/api/me/record') return Response.json({ history: [] });
      return Response.json({ me: { handle: actor, icon: null } });
    });
    const { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession: (fn: typeof onSession) => { onSession = fn; return () => {}; }, readSession: async () => actor && ({ userId: actor, accessToken: actor }) }) as never,
      storage, fetch: send, rules: () => 'both', setRules() {}, changed, open: opened, home() {}, toast() {} });
    await host.signIn();
    const pending = action === 'invite' ? host.host.invite('carol', 'both') : action === 'inviteBack' ? host.host.inviteBack!('carol', null) : action === 'createLink' || action === 'createLinkFallback' ? host.host.createLink('both')
      : action === 'join' ? host.host.join({ token: 'fixture' }) : host.acceptInvite({ invite_id: 'invite' } as never);
    const outcome = pending.then(() => null, error => error);
    await started.promise; actor = replacement; onSession(actor ? { user: { id: actor } } : null);
    if (actor) await host.signIn();
    changed.mockClear(); opened.mockClear();
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Shadow', power: 'Darkness' } }));
    reply.resolve(Response.json(action === 'createLinkFallback' ? { token: 'fixture' } : action === 'join' || action === 'acceptInvite' ? view : { view, invite: { token: 'fixture' } }));
    const error = await outcome;
    expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(OnlineError);
    expect(error.message).toBe('The account changes.');
    // The fallback has its game, and so its king, before the account changes. No other late reply keeps one.
    expect(JSON.parse(storage.getItem(seatKingKey('alice', view)) ?? 'null')).toEqual(action === 'createLinkFallback' ? { king: 'Mud', power: 'March' } : null);
    expect(storage.getItem(seatKingKey('bob', view))).toBeNull();
    expect(host.views).toEqual([]); expect(opened).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled();
  }
});
it.each(['invite', 'inviteBack', 'createLink', 'join', 'acceptInvite'] as const)('a failed king write keeps a successful %s and confirms the same king', async action => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const service = fixtureService();
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const server = fakeServer(service), storage = memoryStorage(), opened = vi.fn(), toasts = vi.fn();
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Mud', power: 'Leap' } }));
    const write = storage.setItem; storage.setItem = (key, value) => { if (key.startsWith('kingdown.people-king.')) throw Error('full'); write(key, value); };
    const { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
      storage, fetch: server.fetch, rules: () => 'both', setRules() {}, changed() {}, open: opened, home() {}, toast: toasts });
    await host.signIn();
    const choices = { ...PANEL_OPTIONS, arrangement: 'manual' as const, king: { king: 'Mud', power: 'Leap' } as const };
    let createdLink = '';
    if (action === 'invite') await host.host.invite('bob', 'both', choices);
    else if (action === 'inviteBack') await host.host.inviteBack!('bob', onlineOptions('both', choices));
    else if (action === 'createLink') { createdLink = await host.host.createLink('both', choices); expect(createdLink).toContain('#join='); }
    else {
      const game = await service.create('bob', { kind: 'friend', ...(action === 'join' ? {} : { recipient_handle: 'alice' }), options: onlineOptions('both', choices) });
      if (action === 'join') await host.host.join({ token: (await service.invite('bob', game.game_id)).token });
      else { await host.refresh(); await host.acceptInvite(host.incomingInvites[0]); }
      expect(opened).toHaveBeenCalledWith(game.game_id, expect.stringContaining('cannot save'));
    }
    const view = host.views[0]; expect(view).toBeTruthy();
    if (view.status === 'waiting') await service.join('bob', createdLink ? new URL(createdLink).hash.slice(6) : { invite_id: view.invitation!.invite_id });
    if (action === 'join' || action === 'acceptInvite') expect(toasts).not.toHaveBeenCalled();
    else expect(toasts).toHaveBeenCalledWith(expect.stringContaining('cannot save'));
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Shadow', power: 'Darkness' } }));
    expect(await seatKing(storage, 'alice', view)).toEqual({ king: 'Mud', power: 'March' });
    storage.setItem = write;
    const controller = peopleController({ userId: 'alice', storage, server: peopleServer(onlineClient({ token: async () => 'alice', fetch: server.fetch })) });
    await controller.open(view.game_id); await controller.ready();
    const confirmed = await service.view('alice', view.game_id);
    expect(confirmed.choices?.[view.seat]?.king).toEqual({ king: 'Mud', power: 'March' });
    expect(JSON.parse(storage.getItem(seatKingKey('alice', view))!)).toEqual({ king: 'Mud', power: 'March' });
    expect(server.calls.filter(call => call.method === 'POST' && call.path === '/api/games?reads=1')).toHaveLength(action === 'join' || action === 'acceptInvite' ? 0 : 1);
  } finally { await service.close(); }
});

it('retries a lost start reply on the same game and makes a fresh invitation on the next request', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const attempts: string[] = [];
  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    if (path === '/api/games') {
      const { command_id } = JSON.parse(String(init?.body));
      attempts.push(command_id);
      if (attempts.length === 1) throw new TypeError('Reply lost');
      return Response.json({ view: { game_id: command_id, status: 'waiting', seat: 1, options: onlineOptions('pieces') } });
    }
    if (path.endsWith('/invite')) return Response.json({ token: 'fixture', invite_id: 'made' });
    return Response.json({ me: { handle: 'alice', icon: null } });
  };
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn();
  expect(await host.host.createLink('pieces')).toContain('#join=');
  expect(attempts).toEqual([expect.any(String), attempts[0]]);
  expect(host.views).toHaveLength(1);
  await host.host.createLink('pieces');
  expect(attempts[2]).not.toBe(attempts[0]);
  expect(host.views).toHaveLength(2);
});

it.each([['link', 'aborted', 2], ['link', 'playing', 2], ['link', 'waiting', 1], ['name', 'aborted', 2], ['name', 'playing', 1], ['name', 'waiting', 1]] as const)(
  'a lost start of a %s that is %s on the next press uses %i game commands', async (kind, status, commands) => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const attempts: string[] = [];
  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    if (path === '/api/games') {
      const { command_id } = JSON.parse(String(init?.body));
      attempts.push(command_id);
      if (attempts.length <= 2) throw new TypeError('Reply lost');
      return Response.json({ view: { game_id: command_id, status: command_id === attempts[0] ? status : 'waiting', seat: 1, options: onlineOptions('pieces') } });
    }
    if (path.endsWith('/invite')) return Response.json({ token: 'fixture', invite_id: 'made' });
    return Response.json({ me: { handle: 'alice', icon: null } });
  };
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn();
  const press = () => kind === 'link' ? host.host.createLink('pieces') : host.host.invite('carol', 'pieces');
  await expect(press()).rejects.toBeInstanceOf(TypeError);
  await press();
  expect(new Set(attempts).size).toBe(commands);
  expect(attempts).toHaveLength(commands + 2);
});

describe('a lost start and what the player does before the next press', () => {
  const setup = async () => {
    vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
    vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const attempts: string[] = [], links: string[] = [], storage = memoryStorage();
    const waiting = (id: string) => ({ game_id: id, status: 'waiting', seat: 1, options: onlineOptions('pieces') }) as never;
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'https://kingdown.test').pathname, id = path.split('/')[3];
      if (path === '/api/games') {
        const { command_id } = JSON.parse(String(init?.body));
        attempts.push(command_id);
        if (attempts.length <= 2) throw new TypeError('Reply lost');
        return Response.json({ view: waiting(command_id) });
      }
      if (path.endsWith('/invite')) { links.push(id); return Response.json({ token: 'fixture', invite_id: 'made' }); }
      if (id) return Response.json(waiting(id));
      return Response.json({ me: { handle: 'alice', icon: null } });
    };
    const { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
      storage, fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
    await host.signIn();
    return { host, attempts, links, storage, waiting };
  };

  it('a new link on that game keeps it out of the next invitation', async () => {
    const { host, attempts, links, waiting } = await setup();
    await expect(host.host.createLink('pieces')).rejects.toBeInstanceOf(TypeError);
    await host.replaceLink(waiting(attempts[0]));
    await host.host.createLink('pieces');
    expect(attempts[2]).toBe(attempts[0]);
    expect(links).toEqual([attempts[0], attempts[3]]);
    expect(attempts[3]).not.toBe(attempts[0]);
  });

  it('a new link on an older game keeps the lost game, so the friend gets one invitation', async () => {
    const { host, attempts, waiting } = await setup();
    await expect(host.host.invite('carol', 'pieces')).rejects.toBeInstanceOf(TypeError);
    await host.replaceLink(waiting('older'));
    await host.host.invite('carol', 'pieces');
    expect(attempts).toHaveLength(3); expect(new Set(attempts).size).toBe(1);
  });

  it.each(['link', 'name'] as const)('a saved cancel that still waits to go out gives the next %s a new game', async kind => {
    const { host, attempts, storage } = await setup();
    const press = () => kind === 'link' ? host.host.createLink('pieces') : host.host.invite('carol', 'pieces');
    await expect(press()).rejects.toBeInstanceOf(TypeError);
    const cancel = (game: string) => storage.setItem('kingdown.account-command.alice',
      JSON.stringify({ name: 'kingdown_abort', args: { game_id: game, command_id: 'cancel', expected_revision: 1 } }));
    cancel(attempts[0]);
    await press();
    expect(new Set(attempts).size).toBe(2);
    expect(host.views.some(view => view.game_id === attempts[3])).toBe(true);
  });
});

it('a failed link fallback keeps the created game and chosen king', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const storage = memoryStorage(), view = { game_id: 'created', status: 'waiting', seat: 0, options: onlineOptions('powers') } as never;
  const send = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://kingdown.test').pathname;
    if (path === '/api/games') return Response.json({ view });
    if (path.endsWith('/invite')) return Response.json({ code: 'UNAVAILABLE', message: 'No link.' }, { status: 503 });
    return Response.json({ me: { handle: 'alice', icon: null } });
  });
  const { onlineHost } = await import('./index');
  const host = onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    storage, fetch: send, rules: () => 'powers', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn();
  const king = { king: 'Mud', power: 'Leap' } as const;
  await expect(host.host.createLink('powers', { ...PANEL_OPTIONS, king })).rejects.toBeInstanceOf(OnlineError);
  expect(host.views).toEqual([view]);
  expect(JSON.parse(storage.getItem(seatKingKey('alice', view))!)).toEqual(king);
});

it.each(['invite', 'inviteBack', 'createLink', 'createLinkFallback', 'join', 'acceptInvite'] as const)('a rejected %s checks the account before it reaches the caller', async action => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  for (const failure of ['network', 503, 401] as const) for (const replacement of ['bob', 'alice', null, 'unchanged']) {
    let actor: string | null = 'alice', onSession!: (value: any) => void;
    const started = deferred<void>(), reply = deferred<Response>(), opened = vi.fn(), changed = vi.fn(), toast = vi.fn();
    const view = { game_id: 'rejected', status: 'waiting', seat: 0, options: onlineOptions('both') } as never;
    const send = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'https://kingdown.test').pathname;
      if (path === '/api/games' && action === 'createLinkFallback') return Response.json({ view });
      if (path === '/api/games' || path === '/api/invites/redeem' || path.endsWith('/invite')) { started.resolve(); return reply.promise; }
      if (path === '/api/me/games') return Response.json({ games: [], invitations: [] });
      if (path === '/api/me/record') return Response.json({ history: [] });
      return Response.json({ me: { handle: actor, icon: null } });
    });
    const { onlineHost } = await import('./index');
    const host = onlineHost({ auth: async () => ({ onSession: (fn: typeof onSession) => { onSession = fn; return () => {}; }, readSession: async () => actor && ({ userId: actor, accessToken: actor }) }) as never,
      storage: memoryStorage(), fetch: send, rules: () => 'both', setRules() {}, changed, open: opened, home() {}, toast });
    await host.signIn();
    const pending = action === 'invite' ? host.host.invite('carol', 'both') : action === 'inviteBack' ? host.host.inviteBack!('carol', null) : action === 'createLink' || action === 'createLinkFallback' ? host.host.createLink('both')
      : action === 'join' ? host.host.join({ token: 'fixture' }) : host.acceptInvite({ invite_id: 'invite' } as never);
    const outcome = pending.catch(error => error);
    await started.promise;
    if (replacement !== 'unchanged') {
      actor = null; onSession(null); actor = replacement;
      if (actor) { onSession({ user: { id: actor } }); await host.signIn(); }
    }
    changed.mockClear(); opened.mockClear(); toast.mockClear();
    if (failure === 'network') reply.reject(new TypeError('Network failed'));
    else reply.resolve(Response.json({ code: failure === 401 ? 'UNAUTHENTICATED' : 'UNAVAILABLE', message: 'Old request fails.' }, { status: failure }));
    const error = await outcome;
    if (replacement === 'unchanged') {
      expect(error).not.toBeInstanceOf(ObsoleteAction);
      expect(error).toBeInstanceOf(failure === 'network' ? TypeError : OnlineError);
      continue;
    }
    expect(error).toBeInstanceOf(ObsoleteAction);
    expect(error).not.toBeInstanceOf(OnlineError);
    expect(host.views).toEqual([]); expect(opened).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled(); expect(toast).not.toHaveBeenCalled();
  }
});

for (const eventFirst of [false, true]) it(`keeps another session and newer sign-in records when the deletion reply is late, event first: ${eventFirst}`, async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
  const tab = memoryStorage(); vi.stubGlobal('sessionStorage', tab); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  for (const key of ['kingdown.email-code', 'kingdown.account-signin', 'kingdown.account-page.alice']) tab.setItem(key, 'opening-attempt');
  const memory = memoryStorage(), storage = { ...memory, key: (i: number) => [...memory.records.keys()][i] ?? null, get length() { return memory.records.size; } };
  storage.setItem('kingdown.people-draft.alice.game', 'private'); storage.setItem('kingdown.people-draft.bob.game', 'keep');
  let current = 'alice', changed = (_value: any) => {}, reply = (_value: Response) => {};
  let start = () => {}; const started = new Promise<void>(resolve => { start = resolve; });
  const signOut = vi.fn(async () => {});
  const auth = async () => ({ onSession: (callback: typeof changed) => { changed = callback; }, readSession: async () => ({ userId: current, accessToken: 'session-' + current }), signOut }) as never;
  const host = (await import('./index')).onlineHost({ auth, storage, fetch: async input => String(input).endsWith('/deletion') ? new Promise<Response>(resolve => { reply = resolve; start(); }) : Response.json({ me: { handle: current, icon: null } }), rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); const deletion = host.deletion, close = vi.fn(); deletion.onAccountChange(close);
  const pending = deletion.remove(); const rejected = expect(pending).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }); await started;
  current = 'bob';
  for (const key of ['kingdown.email-code', 'kingdown.account-signin', 'kingdown.account-page.alice']) tab.setItem(key, 'new-attempt');
  if (eventFirst) { changed({ user: { id: 'bob' } }); await host.signIn(); expect(close).toHaveBeenCalled(); }
  reply(Response.json({ deletion: { run_after: '2026-12-01T00:00:00Z' } })); await rejected;
  if (!eventFirst) { changed({ user: { id: 'bob' } }); await host.signIn(); }
  expect(close).toHaveBeenCalled(); expect(signOut).not.toHaveBeenCalled(); expect(host.userId).toBe('bob');
  expect(storage.getItem('kingdown.people-draft.alice.game')).toBe('private'); expect(storage.getItem('kingdown.people-draft.bob.game')).toBe('keep');
  for (const key of ['kingdown.email-code', 'kingdown.account-signin', 'kingdown.account-page.alice']) expect(tab.getItem(key)).toBe('new-attempt');
});

it('rejects a deletion sheet from an earlier session of the same account', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const jwt = (id: string) => 'fixture.' + btoa(JSON.stringify({ session_id: id })) + '.signature';
  let token = jwt('first-session'); const send = vi.fn(async () => Response.json({ me: { handle: 'alice', icon: null } }));
  const host = (await import('./index')).onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: token }) }) as never, storage: memoryStorage(), fetch: send, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
  await host.signIn(); const deletion = host.deletion; token = jwt('new-session');
  await expect(deletion.remove()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }); expect(send).toHaveBeenCalledTimes(1);
});

it('a tab with a late sign-out event cannot restore a deleted draft, even after another tab signs in again', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
  const service = fixtureService(), memory = memoryStorage(), storage = { ...memory, key: (i: number) => [...memory.records.keys()][i] ?? null, get length() { return memory.records.size; } };
  let host: ReturnType<typeof import('./index').onlineHost> | undefined;
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const view = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') }), link = await service.invite('alice', view.game_id); await service.join('bob', link.token);
    host = (await import('./index')).onlineHost({ auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never, storage, fetch: fakeServer(service).fetch, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
    await host.signIn(); await host.open(view.game_id, () => {});
    await host.controller!.stage(host.controller!.state().draft!.at(12, 28)[0]); await host.saveDraft();
    expect(storage.getItem(draftKey('alice', view.game_id))).toContain('e2-e4');
    const { receiptStore } = await import('../receipt'), { clearDeletedAccount } = await import('../../../account/local');
    await receiptStore('alice', storage).clearAccount(() => clearDeletedAccount(storage, 'alice'));
    await host.saveDraft(); expect(storage.getItem(draftKey('alice', view.game_id))).toBeNull();
    await accountData('alice', storage).confirm(async () => ({ userId: 'alice', accessToken: 'new-tab-session' })); await host.saveDraft(); expect(storage.getItem(draftKey('alice', view.game_id))).toBeNull();
  } finally { host?.stopGame(); await service.close(); }
});

import { onlineHost } from './index';
import { receiptStore, receiptOf, receiptKey } from '../receipt';
import { clearDeletedAccount, deletedAccountKey } from '../../../account/local';
function deletionStorage() {
  const memory = memoryStorage();
  return { ...memory, key: (i: number) => [...memory.records.keys()][i] ?? null, get length() { return memory.records.size; } };
}
function deletionGlobals(saved: ReturnType<typeof deletionStorage>) {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', saved);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
}
const options = { rules: () => 'pieces' as const, setRules() {}, changed() {}, open() {}, home() {}, toast() {} };

it('a delayed startup cannot reopen writes after cleanup', async () => {
  const saved = deletionStorage(); deletionGlobals(saved);
  let release!: (value: Response) => void, started!: () => void;
  const begin = new Promise<void>(resolve => { started = resolve; });
  const host = onlineHost({ ...options, storage: saved,
    auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'same-session' }) }) as never,
    fetch: async () => { started(); return new Promise<Response>(resolve => { release = resolve; }); },
  });
  const opening = host.signIn(); await begin;
  await receiptStore('alice', saved).clearAccount(() => clearDeletedAccount(saved, 'alice'));
  release(Response.json({ me: { handle: 'alice', icon: null } })); await opening;
  const writer = receiptStore('alice', saved);
  await writer.hold(receiptOf('private-game', 1, { type: 'resign' }, 'stale-startup')).catch(() => {});
  expect(JSON.parse(saved.getItem(deletedAccountKey('alice'))!).deleted).toBe(true);
  expect(saved.getItem(receiptKey('alice'))).toBeNull();
});


it('a late deletion reply keeps data from a new sign-in of the same account', async () => {
  const saved = deletionStorage(); deletionGlobals(saved);
  const jwt = (id: string) => 'fixture.' + btoa(JSON.stringify({ session_id: id })) + '.signature';
  let token = jwt('opening'), reply!: (value: Response) => void, sent!: () => void;
  const started = new Promise<void>(resolve => { sent = resolve; });
  const host = onlineHost({ ...options, storage: saved,
    auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: token }), signOut: vi.fn() }) as never,
    fetch: async input => String(input).endsWith('/deletion') ? new Promise<Response>(resolve => { reply = resolve; sent(); }) : Response.json({ me: { handle: 'alice', icon: null } }),
  });
  await host.signIn();
  const pending = host.deletion.remove().catch(() => {}); await started;
  // The server has accepted deletion, but its reply is held. A later sign-in
  // cancels deletion. The new session saves a new unsent turn on this device.
  token = jwt('new-sign-in'); await host.signIn();
  saved.setItem(draftKey('alice', 'new-game'), 'new-private-turn');
  reply(Response.json({ deletion: { run_after: '2026-12-01T00:00:00Z' } })); await pending;
  expect(saved.getItem(draftKey('alice', 'new-game'))).toBe('new-private-turn');
  expect(JSON.parse(saved.getItem(deletedAccountKey('alice'))!).deleted).toBe(false);
});

it('keeps data from a new session of A when an earlier deletion reply arrives late', async () => {
  const store = deletionStorage(); deletionGlobals(store);
  const jwt = (id: string) => 'fixture.' + btoa(JSON.stringify({ session_id: id })) + '.signature';
  let token = jwt('first-session'), changed = (_session: any) => {}, reply = (_response: Response) => {};
  let start = () => {}; const started = new Promise<void>(resolve => { start = resolve; });
  const host = onlineHost({
    auth: async () => ({ onSession(callback: typeof changed) { changed = callback; }, readSession: async () => ({ userId: 'alice', accessToken: token }), signOut: vi.fn() }) as never,
    storage: store, fetch: async input => String(input).endsWith('/deletion') ? new Promise<Response>(resolve => { reply = resolve; start(); }) : Response.json({ me: { handle: 'alice', icon: null } }),
    rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {},
  });
  await host.signIn(); const pending = host.deletion.remove();
  const rejected = expect(pending).rejects.toMatchObject({ code: 'UNAUTHENTICATED' }); await started;
  token = jwt('new-session'); changed({ user: { id: 'alice' }, access_token: token }); await host.signIn();
  store.setItem('kingdown.people-draft.alice.new-game', 'new session private turn');
  reply(Response.json({ deletion: { run_after: '2026-12-01T00:00:00Z' } })); await rejected;
  expect(store.getItem('kingdown.people-draft.alice.new-game')).toBe('new session private turn');
});


it('does not reopen deleted account writers on a plain page load with the old auth session', async () => {
  const store = deletionStorage(); deletionGlobals(store);
  await receiptStore('alice', store).clearAccount(() => clearDeletedAccount(store, 'alice'), async () => ({ userId: 'alice', accessToken: 'unchanged-session' }));
  // The deletion tab still awaits sign-out. This page only reads that existing session.
  const host = onlineHost({
    auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'unchanged-session' }) }) as never,
    storage: store, fetch: async () => Response.json({ me: { handle: 'alice', icon: null } }),
    rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {},
  });
  await host.signIn();
  const storeForOldSession = receiptStore('alice', store);
  await expect(storeForOldSession.hold(receiptOf('game-a', 1, { type: 'turn', actions: ['e2-e4'] }, 'restored-private-command'))).rejects.toThrow('deleted');
  expect(store.getItem(receiptKey('alice'))).toBeNull();
});

for (const order of ['cleanup first', 'draft queued first'] as const) it(`deletion between the draft check and write cannot restore the draft: ${order}`, async () => {
  const saved = deletionStorage(); deletionGlobals(saved);
  const service = fixtureService();
  let host: ReturnType<typeof onlineHost> | undefined;
  const requests: { name: string; run: () => Promise<unknown> }[] = [];
  let pause = false;
  const locks = { request: <T>(name: string, run: () => Promise<T>) => pause ? new Promise<T>((resolve, reject) => requests.push({ name, run: () => run().then(resolve, reject) })) : run() };
  vi.stubGlobal('navigator', { locks, onLine: true });
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const view = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') });
    const link = await service.invite('alice', view.game_id); await service.join('bob', link.token);
    host = onlineHost({ ...options, storage: saved, fetch: fakeServer(service).fetch,
      auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never });
    await host.signIn(); await host.open(view.game_id, () => {});
    await host.controller!.stage(host.controller!.state().draft!.at(12, 28)[0]);
    const deleting = accountData('alice', saved, locks); await deleting.write(() => {});
    pause = true;
    const draft = order === 'draft queued first' ? host.saveDraft() : undefined;
    if (draft) await vi.waitFor(() => expect(requests).toHaveLength(1));
    const cleanup = deleting.close(() => clearDeletedAccount(saved, 'alice'));
    await vi.waitFor(() => expect(requests).toHaveLength(draft ? 2 : 1));
    const save = draft ?? host.saveDraft();
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(requests.every(r => r.name === receiptKey('alice'))).toBe(true);
    // The lock grants cleanup first. The old writer has captured its generation.
    await requests.splice(draft ? 1 : 0, 1)[0].run(); await cleanup;
    await requests.shift()!.run(); expect(await save).toBe(false);
    expect(saved.getItem(draftKey('alice', view.game_id))).toBeNull();
  } finally { host?.stopGame(); await service.close(); }
});

it('a queued invite seen write cannot restore a record after cleanup', async () => {
  const saved = deletionStorage(); deletionGlobals(saved);
  const requests: (() => Promise<unknown>)[] = [];
  let pause = false;
  const locks = { request: <T>(_name: string, run: () => Promise<T>) => pause ? new Promise<T>((resolve, reject) => requests.push(() => run().then(resolve, reject))) : run() };
  vi.stubGlobal('navigator', { locks, onLine: true });
  const host = onlineHost({ ...options, storage: saved,
    auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    fetch: async () => Response.json({ me: { handle: 'alice', icon: null } }),
  });
  await host.signIn();
  const deleting = accountData('alice', saved, locks); await deleting.write(() => {}); pause = true;
  const cleanup = deleting.close(() => clearDeletedAccount(saved, 'alice'));
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  const seen = host.dismissInvite({ invite_id: 'private-invite', state: 'declined' } as never);
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  await requests.shift()!(); await cleanup; await requests.shift()!(); await seen;
  expect(saved.getItem('kingdown.invite-seen.alice.private-invite')).toBeNull();
});

it('a held result seen reply cannot restore a record after cleanup', async () => {
  const saved = deletionStorage(); deletionGlobals(saved);
  const service = fixtureService(); let host: ReturnType<typeof onlineHost> | undefined;
  let sent!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => { sent = resolve; });
  const reply = new Promise<void>(resolve => { release = resolve; });
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const view = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') });
    const link = await service.invite('alice', view.game_id); await service.join('bob', link.token);
    await service.command('alice', view.game_id, { command_id: 'resign', expected_revision: 1, action: { type: 'resign' } });
    const server = fakeServer(service);
    host = onlineHost({ ...options, storage: saved,
      auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
      fetch: async (input, init) => { const result = await server.fetch(input, init); if (String(input).includes('/record')) { sent(); await reply; } return result; },
    });
    await host.signIn(); await host.open(view.game_id, () => {}); await started;
    await accountData('alice', saved).close(() => clearDeletedAccount(saved, 'alice'));
    const checked = vi.spyOn(saved, 'getItem');
    release();
    await vi.waitFor(() => expect(checked).toHaveBeenCalledWith(deletedAccountKey('alice')));
    expect(saved.getItem(`kingdown.people-seen.alice.${view.game_id}`)).toBeNull();
  } finally { release(); host?.stopGame(); await service.close(); }
});


it.each(['invite', 'inviteBack', 'createLink', 'createLinkFallback', 'join', 'acceptInvite'] as const)('a late %s after deletion cannot save a king or show the save line', async action => {
  const saved = deletionStorage(); deletionGlobals(saved);
  const started = deferred<void>(), reply = deferred<Response>(), toast = vi.fn(), open = vi.fn();
  const view = { game_id: 'deleted', status: 'setup', seat: 0, options: onlineOptions('both') } as never;
  const host = onlineHost({ ...options, storage: saved, toast, open,
    auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    fetch: async input => {
      const path = new URL(String(input), 'https://kingdown.test').pathname;
      if (path === '/api/games' && action === 'createLinkFallback') return Response.json({ view });
      if (path === '/api/games' || path === '/api/invites/redeem' || path.endsWith('/invite')) { started.resolve(); return reply.promise; }
      return Response.json({ me: { handle: 'alice', icon: null } });
    },
  });
  await host.signIn();
  const pending = action === 'invite' ? host.host.invite('bob', 'both') : action === 'inviteBack' ? host.host.inviteBack!('bob', null)
    : action === 'createLink' || action === 'createLinkFallback' ? host.host.createLink('both')
    : action === 'join' ? host.host.join({ token: 'fixture' }) : host.acceptInvite({ invite_id: 'fixture' } as never);
  const outcome = pending.catch(error => error); await started.promise;
  await accountData('alice', saved).close(() => clearDeletedAccount(saved, 'alice'));
  const write = vi.spyOn(saved, 'setItem'); toast.mockClear(); open.mockClear();
  reply.resolve(Response.json(action === 'createLinkFallback' ? { token: 'fixture' } : action === 'join' || action === 'acceptInvite' ? view : { view, invite: { token: 'fixture' } }));
  expect(await outcome).toBeInstanceOf(ObsoleteAction);
  expect(write).not.toHaveBeenCalled(); expect(saved.getItem(seatKingKey('alice', view))).toBeNull();
  expect(toast).not.toHaveBeenCalled(); expect(open).not.toHaveBeenCalled();
});

it.each([
  [null, 'king'], ['bob', 'king'], ['alice-new-session', 'king'], ['stop', 'king'], ['bob-no-event', 'king'],
  [null, 'receipt'], ['bob', 'receipt'], ['stop', 'receipt'], ['bob-no-event', 'receipt'],
] as const)('stops a queued Ready after the account becomes %s during the %s lock wait', async (replacement, stage) => {
  const saved = memoryStorage(), requests: (() => Promise<unknown>)[] = [];
  let pause = false, actor: string | null = 'alice', token = 'alice', changed = (_s: any) => {};
  const locks = { request: <T>(name: string, run: () => Promise<T>) => pause && name.endsWith('.alice')
    ? new Promise<T>((resolve, reject) => requests.push(() => run().then(resolve, reject))) : run() };
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', { locks, onLine: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
  const service = fixtureService(); let host: ReturnType<typeof onlineHost> | undefined;
  try {
    await service.handle('alice', { handle: 'alice' }); await service.handle('bob', { handle: 'bob' });
    const first = await service.create('alice', { kind: 'friend', options: onlineOptions('both', { ...PANEL_OPTIONS, arrangement: 'manual' }) });
    const link = await service.invite('alice', first.game_id); await service.join('bob', link.token);
    const server = fakeServer(service);
    host = onlineHost({ storage: saved, fetch: server.fetch,
      auth: async () => ({ onSession(callback: typeof changed) { changed = callback; }, readSession: async () => actor && ({ userId: actor, accessToken: token }) }) as never,
      rules: () => 'both', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
    await host.signIn(); await host.open(first.game_id, () => {});
    const old = host.controller!, view = old.state().view!;
    saved.removeItem(seatKingKey('alice', view));
    const writes = vi.spyOn(saved, 'setItem');
    pause = true; const pending = old.ready().catch(error => error);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    if (stage !== 'king') {
      await requests.shift()!();
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    }
    if (replacement === 'stop') host.stopGame();
    else {
      actor = replacement === 'alice-new-session' ? 'alice' : replacement === 'bob-no-event' ? 'bob' : replacement; token = replacement!;
      if (replacement !== 'bob-no-event') changed(actor ? { user: { id: actor }, access_token: token } : null);
      if (replacement === 'bob') await host.signIn();
    }
    writes.mockClear(); server.calls.length = 0;
    pause = false; await requests.shift()!(); const result = await pending;
    const commands = server.calls.filter(c => c.path.split('?')[0].endsWith('/commands'));
    const kingWrites = writes.mock.calls.filter(([key]) => key.startsWith('kingdown.people-king.'));
    const after = await service.view('bob', first.game_id);
    expect({ kingWrites, commands }).toEqual({ kingWrites: [], commands: [] });
    expect(saved.getItem('kingdown.account-command.alice')).toBeNull();
    expect(result).toBe(false);
    expect(after.ready).toEqual([false, false]);
  } finally { pause = false; for (const run of requests) await run(); host?.stopGame(); await service.close(); }
});

it('keeps the online route when the initial session arrives before the host loads', async () => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html#online=manual-game'));
  vi.stubGlobal('history', { state: {}, replaceState() {} }); vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const home = vi.fn();
  const host = onlineHost({ ...options, storage: memoryStorage(), home,
    auth: async () => ({ onSession(callback: (value: any) => void) { callback({ user: { id: 'alice' }, access_token: 'alice' }); },
      readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
    fetch: async () => Response.json({ me: { handle: 'alice', icon: null } }),
  });
  await host.signIn();
  expect(host.signedIn).toBe(true); expect(home).not.toHaveBeenCalled();
});

it.each(['invite', 'inviteBack', 'createLink'] as const)('gives the invited friend White and the first move via %s', async path => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const service = fixtureService();
  try {
    for (const handle of ['alice', 'bob']) await service.handle(handle, { handle });
    const server = fakeServer(service);
    const { onlineHost } = await import('./index');
    const make = (userId: string) => onlineHost({
      auth: async () => ({ onSession() {}, readSession: async () => ({ userId, accessToken: userId }) }) as never,
      storage: memoryStorage(), fetch: server.fetch, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {},
    });
    const host = make('alice'), friend = make('bob');
    await host.signIn();
    await friend.signIn();
    if (path === 'createLink') {
      const url = await host.host.createLink('pieces');
      await friend.host.join({ token: new URL(url).hash.slice('#join='.length) });
    } else {
      if (path === 'invite') await host.host.invite('bob', 'pieces');
      else await host.host.inviteBack!('bob', null);
      await friend.refresh();
      await friend.acceptInvite(friend.incomingInvites[0]);
    }
    const create = server.calls.find(call => call.method === 'POST' && call.path === '/api/games?reads=1');
    expect(create?.body).toMatchObject({ colour: 'black' });
    expect(create?.body).not.toHaveProperty('king');
    const id = host.views[0].game_id;
    expect(await service.view('bob', id)).toMatchObject({ status: 'playing', seat: 0, turn: 0 });
    expect(await service.view('alice', id)).toMatchObject({ seat: 1, turn: 0 });
  } finally { await service.close(); }
});

it.each(['invite', 'inviteBack', 'createLink'] as const)('sends the king of the seat via %s, so the friend starts the match alone', async path => {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const parts = { ...MATCH_PARTS, kingWithInvite: true }, service = fixtureService(undefined, parts);
  try {
    for (const handle of ['alice', 'bob']) await service.handle(handle, { handle });
    const server = fakeServer(service), storage = memoryStorage();
    storage.setItem('kingdown.game-options', JSON.stringify({ king: { king: 'Flame', power: 'Haste' } }));
    const { onlineHost } = await import('./index');
    const host = onlineHost({ parts, auth: async () => ({ onSession() {}, readSession: async () => ({ userId: 'alice', accessToken: 'alice' }) }) as never,
      storage, fetch: server.fetch, rules: () => 'powers', setRules() {}, changed() {}, open() {}, home() {}, toast() {} });
    await host.signIn();
    // The New match sheet has its own king. With cards, Mud plays the power that the cards allow.
    if (path === 'invite') await host.host.invite('bob', 'both', { ...PANEL_OPTIONS, king: { king: 'Mud', power: 'Leap' } });
    else if (path === 'inviteBack') await host.host.inviteBack!('bob', null);
    else await host.host.createLink('powers');
    const king = path === 'invite' ? { king: 'Mud', power: 'March' } : { king: 'Flame', power: 'Haste' }, made = host.views[0];
    expect(server.calls.find(call => call.method === 'POST' && call.path === '/api/games?reads=1')?.body).toMatchObject({ king });
    expect(JSON.parse(storage.getItem(seatKingKey('alice', made))!)).toEqual(king);
    const sent = server.calls.length;
    await service.join('bob', path === 'createLink' ? new URL(host.linkFor(made)!).hash.slice('#join='.length) : { invite_id: made.invitation!.invite_id });
    const friend = peopleController({ userId: 'bob', storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => 'bob', fetch: server.fetch })) });
    await friend.open(made.game_id); expect(await friend.ready()).toBe(true);
    const view = await service.view('bob', made.game_id);
    expect(view).toMatchObject({ status: 'playing', seat: 0, turn: 0, action: 'ready' }); expect(view.kings![1]).toEqual(king);
    expect(server.calls.slice(sent).filter(call => call.actor === 'alice')).toEqual([]);
  } finally { await service.close(); }
});

it('names an unclaimed invitation without inventing an opponent', () => {
  const open = { game_id: 'g', status: 'waiting', seat: 0, turn: 0, last_commands: [], opponent: null } as unknown as View;
  expect(personGame(open)).toMatchObject({ name: 'Invite link', status: 'Waiting for your friend' });
});

it('keeps the draw offer visible until it gets an answer', () => {
  expect(personTurn({ phase: 'your-move', connection: 'online', draw: 'mine' })).toBe('Draw offer sent. You can still move.');
  expect(personTurn({ phase: 'their-move', connection: 'online', draw: 'mine' })).toBe('Draw offer sent. Waiting for a reply.');
  expect(personTurn({ phase: 'staged', connection: 'online', draw: 'mine' })).toBeUndefined();
});

it('tells the sender how a pending invitation ended and clears the response on Home', () => {
  const ended = (state: string) => personGame({ status: 'aborted', invitation: { state, direction: 'outgoing' } } as View);
  expect(ended('declined').status).toBe('Invite declined');
  expect(ended('expired').status).toBe('Invite expired');
  expect(ended('cancelled').status).toBe('Invite cancelled');
  expect(ended('accepted').status).toBe('The match ends with no winner.');
  expect(passingNote('Invite declined.')).toBe(true);
});

it('tells each player who stopped the game, only with a recorded decision', () => {
  const ended = (seat: number | null) => personGame({ status: 'aborted', seat: 0, opponent: { handle: 'rival' },
    last_commands: [{ seq: 2, seat, action: { type: 'abort' } }] } as View).status;
  expect(ended(1)).toBe('Your opponent ended the match. Nobody won.');
  expect(ended(0)).toBe('You ended the match. Nobody won.');
  expect(ended(null)).toBe('The match ends with no winner.');
});

it('keeps hyphenated player names in an announcement', () => {
  expect(personWords('The bot plays chess-bot.')).toBe('The opponent plays chess-bot.');
  expect(personWords("chess-bot's turn. bot-chess selected End turn.")).toBe("chess-bot's turn. bot-chess selected Send turn.");
});

describe('friends (docs/specs/friends)', () => {
  async function pages(names: readonly string[]) {
    vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
    vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const service = fixtureService(); for (const name of names) await service.handle(name, { handle: name });
    const book = fakeFriends(names, actor => service.profile(actor) as never), server = fakeServer(service, book), { onlineHost } = await import('./index');
    const page = async (actor: string, more: { session?: () => unknown; fetch?: typeof fetch } = {}) => {
      const toasts: string[] = [];
      const host = onlineHost({ auth: async () => ({ onSession: () => () => {}, readSession: async () => more.session ? more.session() : { userId: actor, accessToken: actor }, providers: async () => [] }) as never,
        storage: memoryStorage(), fetch: more.fetch ?? server.fetch, rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast: line => toasts.push(line) });
      await host.init(); await host.signIn(); await host.refresh(); return { host, toasts };
    };
    const id = async (actor: string) => ({ user_id: (await service.profile(actor)).user_id });
    /** A match that alice and bob played to its end. */
    const played = async () => {
      const game = await service.create('alice', { kind: 'friend', options: onlineOptions('pieces') });
      await service.join('bob', (await service.invite('alice', game.game_id)).token);
      await service.command('alice', game.game_id, { command_id: 'resign-friends', expected_revision: 1, action: { type: 'resign' } }); return game.game_id;
    };
    return { service, book, server, page, id, played };
  }
  it('Home shows a request once: yes says so, Not now says nothing, and neither comes back', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, book, page, id } = await pages(['alice', 'bob', 'carol']);
    try {
      await book.relate('bob', { kind: 'follow', ...await id('alice') }); await book.relate('carol', { kind: 'follow', ...await id('alice') });
      const { host, toasts } = await page('alice');
      expect(inviteURL('fixture-token', 'https://site.test', false)).toBe('https://site.test/j#fixture-token');
      expect(host.friendRequests.map(row => row.handle).sort()).toEqual(['bob', 'carol']);
      const [bob, carol] = ['bob', 'carol'].map(name => host.friendRequests.find(row => row.handle === name)!);
      await Promise.all([host.answerFriend(bob, true), host.answerFriend(bob, true)]); // two quick presses are one answer
      expect(toasts).toEqual(['bob is your friend now.']);
      await host.answerFriend(carol, false); expect(toasts).toHaveLength(1);
      await host.refresh(); expect(host.friendRequests).toEqual([]);
      expect((await book.page('alice')).friends.map(row => row.handle)).toEqual(['bob']);
      expect((await book.page('carol', 'alice')).friends[0].state).toBe('asked'); // carol does not hear of the no
    } finally { await service.close(); }
  });
  it('Home gives the place of an answered request to nobody else in the same visit', () => {
    const row = (user_id: string) => ({ user_id, handle: user_id, icon: null, source: 'lookup' as const, state: 'asks' as const }), [bob, carol] = [row('bob'), row('carol')];
    expect(requestOfVisit([], undefined)).toBeUndefined(); expect(requestOfVisit([carol, bob], undefined)).toBe(carol);
    expect(requestOfVisit([bob], 'carol')).toBeUndefined(); // carol has her answer
    expect(requestOfVisit([carol, bob], 'bob')).toBe(bob); // carol came after bob stood there
  });
  it('a yes to a request that ended, or to a player who is gone, says so and leaves Home', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, book, server, page, id } = await pages(['alice', 'bob', 'carol']);
    try {
      await book.relate('bob', { kind: 'follow', ...await id('alice') }); const { host, toasts } = await page('alice'), [bob] = host.friendRequests;
      await book.unrelate('bob', { kind: 'follow', ...await id('alice') });
      await expect(host.answerFriend(bob, true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect([toasts, host.friendRequests, await book.requests('bob')]).toEqual([[], [], []]);
      await book.relate('carol', { kind: 'follow', ...await id('alice') });
      for (const yes of [true, false]) {
        await host.refresh(); const [carol] = host.friendRequests; expect(carol.handle).toBe('carol');
        server.fail({ path: /relations/, kind: 'status', status: 404, code: 'NOT_FOUND' }); const answer = host.answerFriend(carol, yes);
        if (yes) await expect(answer).rejects.toMatchObject({ code: 'NOT_FOUND' }); else await answer;
        expect(host.friendRequests).toEqual([]);
      }
    } finally { await service.close(); }
  });
  it('a block on Home takes the request away at once, also when an older read comes back after it', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, book, server, page, id } = await pages(['alice', 'bob']);
    let hold: Promise<void> | undefined, release = () => {};
    try {
      await book.relate('bob', { kind: 'follow', ...await id('alice') });
      const { host } = await page('alice', { fetch: async (input, init) => { const reply = await server.fetch(input as never, init), wait = hold; if (String(input).includes('invitations=1')) await wait; return reply; } });
      hold = new Promise(done => { release = done; }); const older = host.refresh(), [bob] = host.friendRequests;
      await book.relate('alice', { kind: 'block', ...await id('bob') }); host.blockedPlayer(bob); expect(host.friendRequests).toEqual([]);
      hold = undefined; release(); await older; await host.refresh(); expect(host.friendRequests).toEqual([]);
    } finally { await service.close(); }
  });
  it('Report or block works on a friends page that opened before the sign-in', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, book, page, id } = await pages(['alice', 'bob']); let session: unknown = null;
    try {
      const { host } = await page('alice', { session: () => session }), kept = { ...host.host }; // the set-up page keeps this copy while its own sign-in runs
      session = { userId: 'alice', accessToken: 'alice' }; await host.signIn(); const closed = vi.fn(); kept.friends!.safety!.onAccountChange(closed);
      await kept.friends!.safety!.block({ ...await id('bob'), blocked: true });
      expect(closed).not.toHaveBeenCalled(); expect((await book.page('alice', 'bob')).friends[0].state).toBe('blocked');
    } finally { await service.close(); }
  });
  it('the opponent of a finished match can be asked with one press, read once', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, server, page, played } = await pages(['alice', 'bob']);
    try {
      const game = await played(), alice = await page('alice'), bob = await page('bob');
      expect(alice.host.rival(game)).toBeUndefined();
      expect(await alice.host.readRival(game, 'bob')).toMatchObject({ handle: 'bob', state: 'open' }); await alice.host.readRival(game, 'bob');
      expect(server.calls.filter(call => call.path.includes('handle=bob'))).toHaveLength(1);
      expect(await alice.host.befriendRival(game)).toBe('asked'); expect(alice.host.rival(game)).toMatchObject({ state: 'asked' });
      expect(await bob.host.readRival(game, 'alice')).toMatchObject({ state: 'asks' }); expect(await bob.host.befriendRival(game)).toBe('friend');
    } finally { await service.close(); }
  });
  it('the opponent is read again after a lost read, and a closed player gives no button', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, book, server, page, played } = await pages(['alice', 'bob']);
    try {
      const game = await played(), { host } = await page('alice');
      server.fail({ path: /^\/api\/friends/, kind: 'status', status: 503, code: 'UNAVAILABLE' }); await expect(host.readRival(game, 'bob')).rejects.toMatchObject({ status: 503 });
      expect(await host.readRival(game, 'bob')).toMatchObject({ handle: 'bob' });
      book.setInvites('bob', false); const other = (await page('alice')).host; expect(await other.readRival(game, 'bob')).toBeUndefined(); expect(other.rival(game)).toBeUndefined();
    } finally { await service.close(); }
  });
  it('an invite goes to the friend that was chosen, by account', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, server, page, id } = await pages(['alice', 'bob']);
    try {
      const { host } = await page('alice'), bob = await id('bob'); await host.host.invite(bob, 'pieces');
      expect(server.calls.find(call => call.method === 'POST' && call.path === '/api/games?reads=1')?.body).toMatchObject({ kind: 'friend', recipient_id: bob.user_id });
      expect((await page('bob')).host.incomingInvites).toHaveLength(1);
    } finally { await service.close(); }
  });
  it('"Invites and friend requests" keeps the answer of the server', async () => {
    vi.stubEnv('VITE_FRIENDS', '1'); const { service, page } = await pages(['alice']);
    try {
      const { host } = await page('alice'); expect(host.takesInvites).toBeUndefined();
      await host.readTakesInvites(); expect(host.takesInvites).toBe(true); await host.setTakesInvites(false); expect(host.takesInvites).toBe(false);
    } finally { await service.close(); }
  });
  it('with the build switch off, Home shows no request and nothing asks for friends', async () => {
    vi.stubEnv('VITE_FRIENDS', ''); const { service, book, server, page, id } = await pages(['alice', 'bob']);
    try {
      await book.relate('bob', { kind: 'follow', ...await id('alice') }); const { host } = await page('alice');
      expect(host.friendRequests).toEqual([]); expect(host.host.friends).toBeUndefined();
      expect(server.calls.filter(call => /mine|relations|profile/.test(call.path))).toEqual([]);
    } finally { await service.close(); }
  });
});
