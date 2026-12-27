/* Friends on a disposable database under the runtime role. Only explicit asks count as requests.
 * A sender gets one response for a refusal, block, closed account or unknown target. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigration } from '../../tools/plugin-db/apply-migration.mjs';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { INVITE_NOTICES } from '../match/invite-notices';
import { finishedPair } from '../match/finished-pair.fixture';
import { GameService } from '../match/service';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { PluginService } from '../plugin/service';
import { AccountService } from './accounts';
import { cleanup, runDeletions } from './jobs';
import { SafetyService } from './safety';

const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const TOO_MANY = { code: 'RATE_LIMITED', status: 429, message: 'Too many tries. Try again later.' };
const REFUSED = { code: 'FORBIDDEN', status: 403, message: INVITE_NOTICES.permission };

suite('friends', () => {
 let admin: pg.Pool, pools: pg.Pool[], accounts: AccountService[], games: GameService[], lock: (sql: string) => Promise<unknown>;
 let ana: string, ben: string, cy: string, grants: string;
 const read = (file: string) => readFile(new URL(`../../${file}`, import.meta.url), 'utf8');
 const role = `friends_test_${randomUUID().replaceAll('-', '')}`, password = randomUUID();
 const names = new Map<string, string>();
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const user = async (handle: string | null) => {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  if (handle) await admin.query('update public.profiles set handle=$2 where id=$1', [id, handle]);
  if (handle) names.set(id, handle);
  return id;
 };
 const ask = (from: string, to: string, n = 0) => accounts[n].relate(from, { kind: 'follow', user_id: to });
 const notNow = (from: string, to: string) => accounts[0].relate(from, { kind: 'decline', user_id: to });
 const end = (from: string, to: string) => accounts[0].unrelate(from, { kind: 'follow', user_id: to });
 const block = (from: string, to: string) => accounts[0].relate(from, { kind: 'block', user_id: to });
 const unblock = (from: string, to: string) => accounts[0].unrelate(from, { kind: 'block', user_id: to });
 const befriend = async (a: string, b: string) => { await ask(a, b); await ask(b, a); };
 const page = (actor: string) => games[0].friends(actor, { mine: '1' });
 const friendsOf = async (actor: string) => (await page(actor)).friends.map(f => f.handle);
 const requestsOf = async (actor: string) => (await page(actor)).requests!.map(f => f.handle);
 const look = (actor: string, other: string) => games[0].friends(actor, { mine: '1', handle: names.get(other)! });
 const state = async (actor: string, other: string) => look(actor, other).then(page => page.friends[0].state, error => {
  if (error.code === 'NOT_FOUND') return 'unavailable';
  throw error;
 });
 const kinds = async (from: string, to: string) => (await rows('select kind from public.relations where user_id=$1 and other_id=$2 order by kind', [from, to])).map(row => row.kind);
 const age = (from: string, to: string, kind: string, days: number) => admin.query("update public.relations set created_at=now()-$4*interval '1 day' where user_id=$1 and other_id=$2 and kind=$3", [from, to, kind, days]);
 const settle = async (action: Promise<unknown>) => { try { return { ok: await action }; } catch (error) { const { code, status, message, details } = error as Record<string, unknown>; return { code, status, message, details }; } };
 const send = (from: string, to: string) => games[0].create(from, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_id: to }, randomUUID());

 beforeAll(async () => {
  const own = await ownTestDatabase('friends'), url = new URL(own.href); url.username = role; url.password = password;
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  lock = sql => withRoleLock(own.href, () => admin.query(sql));
  pools = [0, 1].map(() => new pg.Pool({ connectionString: url.href, max: 1 }));
  const stores = pools.map(pool => new PostgresMatchStore(pool));
  accounts = stores.map(store => new AccountService(store));
  games = stores.map(store => new GameService(store, 'local-test-invitation-secret-32-characters'));
  grants = (await read('plugin-deploy/runtime-role.sql')).replaceAll('kingdown_plugin_runtime', role);
  await lock(`${grants}; alter role ${role} password '${password}'`);
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games'); await admin.query('delete from auth.users'); await admin.query('delete from public.reserved_handles');
  names.clear();
  [ana, ben, cy] = [await user('ana'), await user('ben'), await user('cyd')];
  await finishedPair(admin, ana, ben, cy); await finishedPair(admin, ben, cy);
 });
 afterAll(async () => {
  if (!admin) return;
  await Promise.all(pools.map(pool => pool.end()));
  await admin.query('delete from public.games'); await admin.query('delete from auth.users');
  await lock(`drop owned by ${role}; drop role ${role}`);
  await admin.end();
 });

 it('requires a finished signed-in link or found game at every entry point and rechecks acceptance', async () => {
  const rival = await user('rival'), options = { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false };
  const open = () => games[0].create(ana, { kind: 'friend', options, open_link: true }, randomUUID());
  const first = await open();
  const privatePair = async () => {
   await expect(look(ana, rival)).rejects.toMatchObject({ code: 'NOT_FOUND' });
   await expect(games[0].friends(ana, { handle: 'rival' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
   await expect(ask(ana, rival)).rejects.toMatchObject(REFUSED);
   await expect(send(ana, rival)).rejects.toMatchObject(REFUSED);
  };
  await games[0].preview(rival, first.invite!.token);
  await privatePair();
  const playing = await games[0].join(rival, first.invite!.token);
  await privatePair();
  await expect(accounts[0].relate(ana, { kind: 'follow', game_id: first.game_id })).rejects.toMatchObject(REFUSED);
  await games[0].command(ana, first.game_id, { command_id: randomUUID(), expected_revision: playing.revision, action: { type: 'abort' } });
  await privatePair();
  const second = await open(), start = await games[0].join(rival, second.invite!.token);
  await games[0].command(ana, second.game_id, { command_id: randomUUID(), expected_revision: start.revision, action: { type: 'resign' } });
  await admin.query('delete from public.game_invites where game_id=$1', [second.game_id]);
  expect(await state(ana, rival)).toBe('open');
  expect(await accounts[0].relate(ana, { kind: 'follow', game_id: second.game_id })).toEqual({ state: 'asked' });
  const request_id = (await page(rival)).requests![0].request_id;
  // A guest join always has a null actor, even after an account claims the seat.
  await admin.query("update public.game_commands set actor_id=null where game_id=$1 and kind='join'", [second.game_id]);
  await privatePair();
  expect(await requestsOf(rival)).toEqual([]);
  await expect(accounts[1].relate(rival, { kind: 'accept', user_id: ana, request_id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await finishedPair(admin, rival, ana);
  expect(await accounts[1].relate(rival, { kind: 'accept', user_id: ana, request_id })).toEqual({ state: 'friend' });
 });

 it('lets two accounts connect after Find an opponent only once the match finishes', async () => {
  const other = await user('found'), options = { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false };
  const open = await games[0].find(ana, options, 'white', randomUUID());
  const joined = await games[1].find(other, options, 'black', randomUUID());
  expect(joined).toMatchObject({ game_id: open.game_id, status: 'playing' });
  expect(await state(ana, other)).toBe('unavailable');
  await expect(ask(other, ana)).rejects.toMatchObject(REFUSED);
  await games[0].command(ana, open.game_id, { command_id: randomUUID(), expected_revision: joined.revision, action: { type: 'resign' } });
  expect(await state(ana, other)).toBe('open');
  expect((await page(other)).opponents).toContainEqual(expect.objectContaining({ user_id: ana, state: 'open' }));
  expect(await ask(other, ana)).toEqual({ state: 'asked' });
  const request_id = (await page(ana)).requests![0].request_id;
  expect(await accounts[1].relate(ana, { kind: 'accept', request_id, user_id: other })).toEqual({ state: 'friend' });
 });

 it('stops a running server and connector on account closure, including when the switch is missing', async () => {
  const store = new PostgresMatchStore(pools[1], 'account'), server = new GameService(store), account = new AccountService(store);
  const open = async (enabled: boolean) => admin.query('insert into public.web_account_access(singleton,enabled) values(true,$1) on conflict(singleton) do update set enabled=excluded.enabled', [enabled]);
  const before = (await rows('select enabled from public.web_account_access'))[0];
  try {
   await open(true);
   await account.relate(ana, { kind: 'follow', user_id: ben });
   expect(await server.friendRequests(ben)).toHaveLength(1);
   const link = await games[0].create(ana, { kind: 'friend', open_link: true, options: DEFAULT_OPTIONS }, randomUUID());
   await ask(cy, ana);
   await age(cy, ana, 'follow', 31);
   await open(false);
   expect(await cleanup(server)).toMatchObject({ friends: 0 });
   expect(await kinds(cy, ana)).toEqual(['follow']);
   expect((await server.inbox(ana)).find(row => row.game_id === link.game_id)?.invite_id).toBeNull();
   for (const missing of [false, true]) {
    if (missing) await admin.query('delete from public.web_account_access');
    expect(await server.friendRequests(ben)).toEqual([]);
    await expect(server.friends(ana, { mine: '1' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(account.relate(ben, { kind: 'follow', user_id: ana })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(server.preview(ben, link.invite!.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
    await expect(server.create(ana, { kind: 'friend', open_link: true, options: DEFAULT_OPTIONS })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
    expect(await kinds(ana, ben)).toEqual(['follow']);
   }
   await open(true);
   expect(await server.friendRequests(ben)).toHaveLength(1);
  } finally {
   if (before) await open(before.enabled);
   else await admin.query('delete from public.web_account_access');
  }
 });

 it('closes contact at the server while keeping records, blocks and existing games', async () => {
  const store = new PostgresMatchStore(pools[1], false), stopped = new GameService(store), off = new AccountService(store);
  const named = await send(ana, ben), link = await games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, open_link: true }, randomUUID());
  await ask(ana, ben); const request_id = (await page(ben)).requests![0].request_id;
  await befriend(ana, cy);
  const snapshot = () => rows('select * from public.relations order by user_id,other_id,kind');
  const before = await snapshot();
  await expect(stopped.friends(ana, { mine: '1' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  expect(await stopped.friendRequests(ben)).toEqual([]);
  expect((await stopped.invitations(ben)).invitations).toEqual([]);
  expect(await off.relations(ana)).toEqual([]);
  await expect(off.relate(ana, { kind: 'follow', user_id: ben })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  await expect(off.relate(ben, { kind: 'accept', user_id: ana, request_id })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  for (const invite of [link.invite!, named.invite!]) {
   await expect(stopped.join(ben, invite.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
   await expect(stopped.preview(ben, invite.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  }
  await expect(stopped.create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_id: ben })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(stopped.invite(ana, link.game_id)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(stopped.declineInvite(ben, named.invite!.invite_id)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(stopped.claim(ben, 'a'.repeat(43))).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(off.unrelate(ana, { kind: 'follow', user_id: cy })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  expect((await stopped.view(ana, named.game_id)).status).toBe('waiting');
  expect(await snapshot()).toEqual(before);
  await off.relate(ben, { kind: 'block', user_id: ana });
  expect((await off.relations(ben))[0].kind).toBe('block');
 });

 it('asks once, shows the request to the other player, and makes friends of both with one Accept', async () => {
  expect(await state(ana, ben)).toBe('open');
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['asked', 'asks']);
  const { user_id, handle, icon, source, state: shown } = (await page(ben)).requests![0];
  expect({ user_id, handle, icon, source, shown }).toEqual({ user_id: ana, handle: 'ana', icon: null, source: 'lookup', shown: 'asks' });
  expect([await friendsOf(ana), await friendsOf(ben), await requestsOf(ana)]).toEqual([[], [], []]);
  expect((await games[0].friendRequests(ben)).map(r => r.handle)).toEqual(['ana']);
  expect(await games[0].friendRequests(ana)).toEqual([]);
  expect(await ask(ben, ana)).toEqual({ state: 'friend' });
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['friend', 'friend']);
  expect([await friendsOf(ana), await friendsOf(ben), await requestsOf(ben)]).toEqual([['ben'], ['ana'], []]);
  expect(await ask(ana, ben)).toEqual({ state: 'friend' });
 });

 it('keeps requests wordless and rejects extra fields before any change', async () => {
  const extra = 'untrusted.example/message';
  const snapshot = async () => JSON.stringify([await rows('select * from public.relations order by user_id,kind'), await page(ana), await page(ben)]);
  for (const kind of ['follow', 'accept', 'decline']) {
   const target = kind === 'follow' ? { user_id: ben } : { user_id: ana, request_id: (await page(ben)).requests![0].request_id };
   const before = await snapshot();
   for (const field of ['text', 'message', 'note', 'url', 'link']) {
    await expect(accounts[0].relate(kind === 'follow' ? ana : ben, { kind, ...target, [field]: extra })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await snapshot()).toBe(before);
    expect(before).not.toContain(extra);
   }
   if (kind === 'follow') await ask(ana, ben);
  }
  expect(await requestsOf(ben)).toEqual(['ana']);
 });

 it('makes one friendship when both ask at the same time', async () => {
  for (let n = 0; n < 5; n++) {
   await admin.query('delete from public.relations');
   const both = await Promise.all([ask(ana, ben, 0), ask(ben, ana, 1)]);
   expect(both.map(reply => reply!.state).sort()).toEqual(['asked', 'friend']);
   expect([await state(ana, ben), await state(ben, ana)]).toEqual(['friend', 'friend']);
  }
 });

 it.each([true, false])('keeps Not now across devices when Accept arrives first = %s', async first => {
  await ask(ana, ben);
  const request_id = (await page(ben)).requests![0].request_id;
  expect(request_id).toEqual(expect.any(String));
  expect((await look(ben, ana)).friends[0].request_id).toBe(request_id);
  const answer = (kind: 'accept' | 'decline') => accounts[kind === 'accept' ? 1 : 0].relate(ben, { kind, user_id: ana, request_id });
  if (first) {
   expect(await answer('accept')).toEqual({ state: 'friend' });
   expect(await answer('accept')).toEqual({ state: 'friend' });
  }
  await answer('decline');
  await expect(answer('accept')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect([await state(ana, ben), await requestsOf(ben), await friendsOf(ana)]).toEqual(['unavailable', [], []]);
  expect(await rows("select from public.friend_tries where user_id=$1 and purpose='ask'", [ben])).toEqual([]);
  expect(await ask(ben, ana)).toEqual({ state: 'friend' });
  await expect(answer('decline')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await friendsOf(ana)).toEqual(['ben']);
 });

 it('binds an answer to the original request across withdrawal, renewal, a block and expiry', async () => {
  await ask(ana, ben);
  const target = { user_id: ana, request_id: (await games[0].friendRequests(ben))[0].request_id };
  const accept = () => accounts[1].relate(ben, { kind: 'accept', ...target });
  await end(ana, ben);
  await expect(accept()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await requestsOf(ana)).toEqual([]);
  await ask(ana, ben);
  await expect(accept()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(accounts[1].relate(ben, { kind: 'decline', ...target })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  target.request_id = (await page(ben)).requests![0].request_id;
  await block(ana, ben);
  await expect(accept()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await unblock(ana, ben); await ask(ana, ben);
  target.request_id = (await page(ben)).requests![0].request_id;
  await age(ana, ben, 'follow', 30);
  await expect(accept()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await kinds(ben, ana)).toEqual([]);
 });

 it('gives the same answer for refusal, block, closed, unseen and missing accounts', async () => {
  const stranger = await user('stranger');
  const seen = async (id: string, handle: string) => {
   await admin.query('delete from public.friend_tries');
   return [await settle(games[0].friends(ana, { mine: '1', handle })), await settle(games[0].friends(ana, { handle })),
    await settle(ask(ana, id)), await settle(accounts[0].relate(ana, { kind: 'follow', handle })),
    await settle(send(ana, id)), await settle(games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_handle: handle }, randomUUID())),
    await settle(accounts[0].relate(ana, { kind: 'accept', user_id: id, request_id: randomUUID() })),
    await settle(accounts[0].relate(ana, { kind: 'decline', handle, request_id: randomUUID() })),
    await settle(accounts[0].relate(ana, { kind: 'decline', handle })),
    await rows('select purpose, tries from public.friend_tries where user_id=$1 order by purpose', [ana])];
  };
  const no = await seen(randomUUID(), 'unknown');
  expect(no).toMatchObject([{ code: 'NOT_FOUND' }, { code: 'NOT_FOUND' }, REFUSED, REFUSED, REFUSED, REFUSED,
   { code: 'NOT_FOUND' }, { code: 'NOT_FOUND' }, { ok: undefined }, expect.any(Array)]);
  expect(await seen(stranger, 'stranger')).toEqual(no);
  expect(await kinds(ana, stranger)).toEqual([]);
  await ask(ana, ben); await notNow(ben, ana);
  expect(await seen(ben, 'ben')).toEqual(no);
  expect(await requestsOf(ben)).toEqual([]);
  await admin.query('delete from public.relations'); await block(ben, ana);
  expect(await seen(ben, 'ben')).toEqual(no);
  await unblock(ben, ana); await accounts[0].updateSettings(ben, { accepting_games: false });
  expect(await seen(ben, 'ben')).toEqual(no);
 });

 it('lets a player change their mind after Not now: friends at once while the request is open, else a new request', async () => {
  await ask(ana, ben); await notNow(ben, ana);
  expect(await ask(ben, ana)).toEqual({ state: 'friend' });
  expect(await kinds(ben, ana)).toEqual(['follow']);
  await admin.query('delete from public.relations');
  await ask(ana, ben); await notNow(ben, ana); await age(ana, ben, 'follow', 30);
  expect(await ask(ben, ana)).toEqual({ state: 'asked' });
  expect([await kinds(ana, ben), await kinds(ben, ana)]).toEqual([[], ['follow']]);
  expect(await state(ana, ben)).toBe('asks');
 });

 it('hides a refused player and prevents new requests for 90 days', async () => {
  await ask(ana, ben); await notNow(ben, ana); await notNow(ben, ana);
  await age(ana, ben, 'follow', 31); await age(ben, ana, 'decline', 31);
  expect(await state(ana, ben)).toBe('unavailable');
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  expect(await requestsOf(ben)).toEqual([]);
  await age(ben, ana, 'decline', 90);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await requestsOf(ben)).toEqual(['ana']);
  // An old refusal that the cleanup has not deleted yet does not make the new one short.
  await notNow(ben, ana);
  expect(await requestsOf(ben)).toEqual([]);
 });

 it('never makes a friendship from a request of 30 days or more', async () => {
  await ask(ana, ben); await age(ana, ben, 'follow', 30);
  expect(await requestsOf(ben)).toEqual([]);
  expect(await ask(ben, ana)).toEqual({ state: 'asked' });
  expect(await friendsOf(ben)).toEqual([]);
 });

 it('ends a friendship on both sides; the other player is not told and does not come back for 90 days', async () => {
  await befriend(ana, ben); await end(ana, ben);
  expect([await friendsOf(ana), await friendsOf(ben), await requestsOf(ana), await requestsOf(ben)]).toEqual([[], [], [], []]);
  expect(await state(ben, ana)).toBe('unavailable');
  await expect(ask(ben, ana)).rejects.toMatchObject(REFUSED);
  expect(await requestsOf(ana)).toEqual([]);
  // The one who ended it can still start again.
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
 });

 it('takes back only an own request, and an end without a friendship changes nothing for the other player', async () => {
  await ask(ana, ben); await end(ben, ana);
  expect([await kinds(ana, ben), await kinds(ben, ana)]).toEqual([['follow'], []]);
  expect([await state(ana, ben), await requestsOf(ben)]).toEqual(['asked', ['ana']]);
  await end(ana, ben);
  expect([await kinds(ana, ben), await kinds(ben, ana)]).toEqual([['withdrawn'], []]);
  expect([await state(ana, ben), await state(ben, ana), await requestsOf(ben)]).toEqual(['open', 'open', []]);
 });

 it('writes Not now also when the request is gone in that moment, and never for a friend', async () => {
  // The player reads the request, the other side takes it back, and the answer comes after that.
  await ask(ana, ben); await end(ana, ben); await notNow(ben, ana);
  expect(await kinds(ben, ana)).toEqual(['decline']);
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  expect([await state(ana, ben), await requestsOf(ben), await games[0].friendRequests(ben)]).toEqual(['unavailable', [], []]);
  await ask(ben, ana); await ask(ana, ben); await notNow(ben, ana); // friends now: an old page can still send it
  expect([await kinds(ben, ana), await friendsOf(ben)]).toEqual([['follow'], ['ana']]);
 });

 it('brings a request that was taken back only once: its place and its 30 days stay, with a take-back and with a block', async () => {
  const undo = [() => end(ana, ben), async () => { await block(ana, ben); await unblock(ana, ben); }];
  for (const [n, back] of undo.entries()) {
   await admin.query('delete from public.relations'); await admin.query('delete from public.friend_tries');
   await ask(ana, ben); await age(ana, ben, 'follow', 29); await ask(cy, ben);
   const at = async () => (await rows("select created_at::text from public.relations where user_id=$1 and other_id=$2 and kind='follow'", [ana, ben]))[0]?.created_at;
   const first = await at();
   for (let i = 0; i < 3; i++) {
    await back(); expect(await requestsOf(ben), `undo ${n}`).toEqual(['cyd']);
    expect(await ask(ana, ben)).toEqual({ state: 'asked' });
    expect(await requestsOf(ben), `undo ${n}`).toEqual(['cyd', 'ana']); // never above the newer request again
   }
   expect(await at()).toBe(first);
   expect(await rows("select tries from public.friend_tries where user_id=$1 and purpose='ask'", [ana])).toEqual([{ tries: 1 }]);
   // Both ended: after the 30 days a new request is new.
   await back(); await age(ana, ben, 'withdrawn', 30); await ask(ana, ben);
   expect([await requestsOf(ben), await kinds(ana, ben)], `undo ${n}`).toEqual([['ana', 'cyd'], ['follow']]);
   expect(await rows("select tries from public.friend_tries where user_id=$1 and purpose='ask'", [ana])).toEqual([{ tries: 2 }]);
  }
 });

 it('gives a player who was refused or removed no new name of the other player', async () => {
  const lists = async (actor: string) => JSON.stringify([await accounts[0].relations(actor), await games[0].friends(actor), await page(actor)]);
  const rename = async (handle: string) => { await admin.query('update public.profiles set handle=$2 where id=$1', [ben, handle]); names.set(ben, handle); };
  await ask(ana, ben); await notNow(ben, ana); await rename('quiet-otter-12');
  expect(await lists(ana)).not.toContain('quiet-otter-12');
  await admin.query('delete from public.relations');
  await befriend(ana, ben); expect(await lists(ana)).toContain('quiet-otter-12');
  await end(ben, ana); await rename('quiet-otter-13');
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED); // even with a retained ID
  expect(await lists(ana)).not.toContain('quiet-otter-13');
  await block(ben, ana); await rename('quiet-otter-14');
  const found = await settle(look(ana, ben)); expect(found).toMatchObject({ code: 'NOT_FOUND' });
  // Also when both block: the list of blocked players hides the name then too.
  await block(ana, ben); expect(await settle(look(ana, ben))).toEqual(found);
 });

 it.each(['refused', 'removed'])('protects a renamed opponent after being %s across games, old invitations and errors', async reason => {
  const { game_id, invite } = await games[0].create(ana, { kind: 'friend', options: { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false }, recipient_id: ben }, randomUUID());
  const start = await games[0].join(ben, invite!.token);
  const old = (await send(ana, ben)).invite!;
  await ask(ana, ben);
  if (reason === 'removed') { await ask(ben, ana); await end(ben, ana); }
  else await notNow(ben, ana);
  expect((await games[0].preview(ana, old.token)).recipient_handle).toBe('ben');
  expect((await games[0].friends(ana)).friends.map(f => f.handle)).not.toContain('ben');
  await accounts[0].setHandle(ben, { handle: 'benny' });
  const limit = await settle(send(ana, ben));
  expect(limit).toMatchObject(REFUSED);
  const seen = [await games[0].friends(ana), await games[0].inbox(ana), await games[0].view(ana, game_id), limit,
   await games[0].preview(ana, old.token), await games[0].preview(ana, invite!.token, true), await games[0].invitations(ana)];
  await games[0].command(ben, game_id, { command_id: randomUUID(), expected_revision: start.revision, action: { type: 'resign' } });
  expect(JSON.stringify([...seen, await games[0].view(ana, game_id), await games[0].history(ana)])).not.toContain('benny');
  await block(ana, ben);
  expect((await accounts[0].relations(ana))[0].handle).toBeNull();
 }, 30_000);

 it('hides a request while the player who sent it is suspended', async () => {
  await ask(ana, ben); await ask(cy, ben);
  const notice = (kind: string, payload: object) => admin.query('insert into public.notifications(user_id,kind,payload) values($1,$2,$3)', [ana, kind, payload]);
  await notice('moderation', { action_id: 7, action: 'warning', statement: 'x', ends_at: null });
  await notice('moderation', { action_id: 8, action: 'suspension', statement: 'x', ends_at: new Date(Date.now() - 1000).toISOString() });
  expect(await requestsOf(ben)).toEqual(['cyd', 'ana']);
  await notice('moderation', { action_id: 9, action: 'suspension', statement: 'x', ends_at: new Date(Date.now() + 86_400_000).toISOString() });
  expect([await requestsOf(ben), (await games[0].friendRequests(ben)).map(r => r.handle), await state(ben, ana)]).toEqual([['cyd'], ['cyd'], 'unavailable']);
  await notice('appeal', { action_id: 9, status: 'reversed', note: 'x' });
  expect(await requestsOf(ben)).toEqual(['cyd', 'ana']);
 });

 it('checks an old offer at preview, rotation and join after refusal, including after a removal', async () => {
  const early = await send(ana, ben);
  await ask(ana, ben); await notNow(ben, ana);
  const key = { invite_id: early.invite!.invite_id };
  const closed = async () => {
   expect((await games[0].invitations(ben)).invitations).toEqual([]);
   await expect(send(ana, ben)).rejects.toMatchObject(REFUSED);
   await expect(games[0].invite(ana, early.game_id)).rejects.toMatchObject(REFUSED);
   await expect(games[0].preview(ben, key)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
   await expect(games[0].join(ben, key)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  };
  await closed();
  await ask(ben, ana);
  expect((await games[0].invitations(ben)).invitations[0].game_id).toBe(early.game_id);
  await end(ben, ana); await closed();
 });

 it('keeps the friendship through a new name, leaves out a player with no name, and drops a deleted account', async () => {
  await befriend(ana, ben); await ask(cy, ana);
  await admin.query("update public.profiles set handle='benny' where id=$1", [ben]);
  expect(await friendsOf(ana)).toEqual(['benny']);
  await expect(look(ana, ben)).rejects.toMatchObject({ code: 'NOT_FOUND', message: INVITE_NOTICES.notFound });
  await admin.query('update public.profiles set handle=null where id=any($1)', [[ben, cy]]);
  expect([await friendsOf(ana), await requestsOf(ana)]).toEqual([[], []]);
  await admin.query('delete from auth.users where id=$1', [ben]);
  expect(await rows('select kind from public.relations where $1 in (user_id,other_id)', [ben])).toEqual([]);
 });

 it('keeps hidden presets hidden after the deletion job removes the sender and the block', async () => {
  const { game_id, invite } = await games[0].create(ana, { kind: 'friend', options: { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false }, recipient_id: ben }, randomUUID());
  const start = await games[0].join(ben, invite!.token);
  const say = await games[0].command(ana, game_id, { command_id: randomUUID(), expected_revision: start.revision, action: { type: 'say', preset: 'hello' } });
  const finished = await games[0].command(ana, game_id, { command_id: randomUUID(), expected_revision: say.revision, action: { type: 'resign' } });
  await games[0].command(ana, game_id, { command_id: randomUUID(), expected_revision: finished.revision, action: { type: 'rematch', choice: 'offer' } });
  const read = () => games[0].view(ben, game_id, 0);
  expect((await read()).last_commands[1].action.type).toBe('say');
  await block(ben, ana);
  expect((await read()).last_commands[1].action.type).toBe('hidden');
  await admin.query("insert into public.account_deletions(user_id,run_after) values($1,now()-interval '1 minute')", [ana]);
  const beforeDeletion = await games[0].store.load(game_id);
  expect(await runDeletions(games[0])).toBe(1);
  // A view can have fetched the seats just before the job and read privacy just afterwards.
  const store = games[1].store, load = store.load;
  try {
   store.load = async () => beforeDeletion;
   const overlapping = await games[1].view(ben, game_id, 0);
   expect(overlapping.opponent).toMatchObject({ deleted: true, handle: null });
   expect(overlapping.last_commands[1].action.type).toBe('hidden');
  } finally { store.load = load; }
  const retained = await read();
  expect(retained.last_commands[1].action.type).toBe('hidden');
  expect(retained).toMatchObject({ opponent: { deleted: true, handle: null, last_seen_ms: null }, rematch_allowed: false, rematch_offer: null });
 });

 it('ends everything with a block, and an unblock brings nothing back', async () => {
  await ask(ana, ben); await notNow(ben, ana); await block(ben, ana);
  expect([await kinds(ana, ben), await kinds(ben, ana)]).toEqual([['withdrawn'], ['block', 'decline']]); // her first request keeps its time, so a new one is no new request
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['unavailable', 'unavailable']);
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  await expect(ask(ben, ana)).rejects.toMatchObject(REFUSED);
  await unblock(ben, ana);
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['unavailable', 'open']);
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  expect(await requestsOf(ben)).toEqual([]); // the old Not now still stands
  await admin.query('delete from public.relations');
  await befriend(ana, ben); await block(ana, ben); await unblock(ana, ben);
  expect([await friendsOf(ana), await friendsOf(ben), await requestsOf(ana), await requestsOf(ben)]).toEqual([[], [], [], []]);
 });

 it('returns an open named invitation behind 50 newer rows to the runtime role', async () => {
  const last = await send(ana, ben);
  for (let i = 0; i < 50; i++) { const visitor = await user(`visitor-${i}`); await finishedPair(admin, ben, visitor); await send(visitor, ben); }
  const first = await games[0].invitations(ben, { limit: 50 });
  expect(first.invitations).toHaveLength(50);
  expect(first.next_before).toBeTruthy();
  const second = await games[1].invitations(ben, { before: first.next_before, limit: 50 });
  expect(second.invitations).toMatchObject([{ game_id: last.game_id, direction: 'incoming', state: 'open' }]);
  expect(second.next_before).toBeNull();
 }, 30_000);

 it('shares game activity by default only after mutual consent and stops after a refusal on another device', async () => {
  const { invite, game_id } = await send(ana, ben);
  await games[0].join(ben, invite!.token);
  const activity = async () => [(await games[0].view(ana, game_id)).opponent?.last_seen_ms,
   (await games[0].inbox(ana)).find(row => row.game_id === game_id)?.opponent?.last_seen_ms];
  await ask(ana, ben);
  expect(await activity()).toEqual([null, null]);
  const target = { user_id: ana, request_id: (await page(ben)).requests![0].request_id };
  await accounts[0].relate(ben, { kind: 'accept', ...target });
  expect(await activity()).toEqual([expect.any(Number), expect.any(Number)]);
  await accounts[1].relate(ben, { kind: 'decline', ...target });
  expect(await activity()).toEqual([null, null]);
 });

 it('keeps a new name out of open and accepted previews held by a blocked sender', async () => {
  const open = (await send(ana, ben)).invite!, accepted = (await send(ana, ben)).invite!;
  expect((await games[0].preview(ana, open.token)).recipient_handle).toBe('ben');
  const joined = await games[0].join(ben, { invite_id: accepted.invite_id });
  await block(ben, ana); await accounts[0].setHandle(ben, { handle: 'benny' });
  const list = (await games[0].invitations(ana)).invitations;
  for (const key of [open.code, open.token]) expect((await games[0].preview(ana, key)).recipient_handle).toBeNull();
  await expect(games[0].preview(ana, { invite_id: open.invite_id })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(games[0].preview(ben, { invite_id: open.invite_id })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  expect(await games[0].preview(ana, accepted.token, true)).toMatchObject({ resume_game_id: joined.game_id, recipient_handle: 'ben' });
  expect(list.find(i => i.invite_id === open.invite_id)?.player?.handle).toBeNull();
  expect(list.find(i => i.invite_id === accepted.invite_id)?.player?.handle).toBe('ben');
  expect(JSON.stringify(await games[0].view(ana, joined.game_id))).not.toContain('benny');
 });

 it('gives byte for byte the same answers for a block and for "takes no invites"', async () => {
  const answers = async () => {
   await admin.query('delete from public.friend_tries');
   return JSON.stringify([await settle(look(ana, ben)), await settle(games[0].friends(ana, { handle: 'ben' })), await settle(ask(ana, ben)),
    await settle(accounts[0].relate(ana, { kind: 'follow', handle: 'ben' })), await settle(send(ana, ben)), await page(ana), await games[0].invitations(ana), await games[0].friends(ana), await accounts[0].relations(ana),
    await rows('select purpose,tries from public.friend_tries where user_id=$1 order by purpose', [ana])]);
  };
  for (const asked of [false, true]) {
   await admin.query('delete from public.relations'); await admin.query('delete from public.friend_tries');
   if (asked) await ask(ana, ben);
   await accounts[0].updateSettings(ben, { accepting_games: false, icon: 'rook' }); // a figure would tell who it is
   const off = await answers();
   expect(JSON.parse(off)[0]).toMatchObject({ code: 'NOT_FOUND' });
   expect(JSON.parse(off)[2]).toMatchObject(REFUSED);
   await accounts[0].updateSettings(ben, { accepting_games: true });
   expect(await state(ana, ben)).toBe(asked ? 'asked' : 'open');
   await block(ben, ana);
   expect(await answers()).toBe(off);
   await unblock(ben, ana);
  }
 });

 it('keeps friends and links when a player takes no invites, but no request and no invitation by name', async () => {
  await befriend(ana, ben); await ask(cy, ben);
  const waiting = await send(ana, ben);
  await accounts[0].updateSettings(ben, { accepting_games: false });
  expect([await friendsOf(ana), await state(ana, ben), await requestsOf(ben)]).toEqual([[], 'unavailable', []]);
  await expect(send(ana, ben)).rejects.toMatchObject(REFUSED);
  await expect(games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_handle: 'ben' }, randomUUID())).rejects.toMatchObject(REFUSED);
  await expect(games[0].join(ben, { invite_id: waiting.invite!.invite_id })).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  expect(await kinds(ana, ben)).toEqual(['follow']);
  expect(await ask(ben, cy)).toEqual({ state: 'friend' });
  const link = await games[0].create(ben, { kind: 'friend', options: DEFAULT_OPTIONS, open_link: true }, randomUUID());
  expect((await games[0].preview(cy, link.invite!.token)).creator.handle).toBe('ben');
  await games[0].join(cy, link.invite!.token);
 });

 it('obeys who may invite a player', async () => {
  await accounts[0].updateSettings(ben, { challenge_from: 'nobody' });
  expect(await state(ana, ben)).toBe('unavailable');
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  await accounts[0].updateSettings(ben, { challenge_from: 'follows' });
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  await expect(send(ana, ben)).rejects.toMatchObject(REFUSED);
  await ask(ben, ana);
  expect((await send(ana, ben)).invite!.recipient_id).toBe(ben);
 });

 it('needs a player name, one other player, and a name that exists', async () => {
  const none = await user(null);
  await expect(ask(none, ana)).rejects.toMatchObject({ code: 'HANDLE_NEEDED', status: 409 });
  await expect(ask(ana, none)).rejects.toMatchObject(REFUSED);
  await expect(ask(ana, ana)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(ask(ana, randomUUID())).rejects.toMatchObject(REFUSED);
  for (const handle of ['be', 'ben-', 'ana']) await expect(games[0].friends(ana, { mine: '1', handle }), handle).rejects.toMatchObject({ code: 'NOT_FOUND', message: INVITE_NOTICES.notFound });
  expect((await games[0].friends(ana, { mine: '1', handle: ' BEN ' })).friends[0].handle).toBe('ben');
 });

 it('allows ten requests in a day and always an Accept', async () => {
  await ask(cy, ana);
  for (let n = 0; n < 10; n++) { const p = await user(`player-${n}`); await finishedPair(admin, ana, p); expect(await ask(ana, p)).toEqual({ state: 'asked' }); }
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  expect(await ask(ana, cy)).toEqual({ state: 'friend' });
  await admin.query("update public.friend_tries set window_start=now()-interval '1 day' where user_id=$1", [ana]);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
 });

 it('allows twenty open requests; one with Not now still counts, one after 30 days does not', async () => {
  const others = await Promise.all(Array.from({ length: 20 }, (_, n) => user(`player-${n}`)));
  await finishedPair(admin, ana, ...others);
  for (const other of others) { await ask(ana, other); await admin.query('delete from public.friend_tries'); }
  await notNow(others[0], ana);
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  // A block takes the request away, but the number stays, as it does for a player who takes no invites.
  await block(others[2], ana);
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  await age(ana, others[1], 'follow', 30);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
 });

 it('charges concurrent copies of the tenth request once across two connections', async () => {
  for (let n = 0; n < 9; n++) { const p = await user(`other-${n}`); await finishedPair(admin, ana, p); await ask(ana, p); }
  const copies = await Promise.all([ask(ana, ben, 0), ask(ana, ben, 1)]);
  expect(copies).toEqual([{ state: 'asked' }, { state: 'asked' }]);
  expect(await kinds(ana, ben)).toEqual(['follow']);
  expect(await rows("select tries from public.friend_tries where user_id=$1 and purpose='ask'", [ana])).toEqual([{ tries: 10 }]);
  await expect(ask(ana, cy)).rejects.toMatchObject(TOO_MANY);
 });

 it('charges a new request when the incoming one expired before cleanup', async () => {
  await ask(ben, ana); await age(ben, ana, 'follow', 30);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await rows("select tries from public.friend_tries where user_id=$1 and purpose='ask'", [ana])).toEqual([{ tries: 1 }]);
  expect(await requestsOf(ben)).toEqual(['ana']);
 });

 it('counts the same request once in a day, so that a lost reply and a retry cost nothing', async () => {
  const tries = async () => (await rows("select tries from public.friend_tries where user_id=$1 and purpose='ask'", [ana]))[0]?.tries ?? 0;
  for (let n = 0; n < 12; n++) expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await tries()).toBe(1);
  expect(await ask(ana, cy)).toEqual({ state: 'asked' });
  // A refusal counts each time, with a block and with "takes no invites".
  await accounts[0].updateSettings(ben, { accepting_games: false }); await settle(ask(ana, ben)); expect(await tries()).toBe(3);
  await accounts[0].updateSettings(ben, { accepting_games: true }); await block(ben, ana); await settle(ask(ana, ben)); expect(await tries()).toBe(4);
 });

 it('never lets the limit of names stop a block or a report by name, and gives no way to try all names', async () => {
  const safety = new SafetyService(games[0].store), plugin = new PluginService(games[0].store, 'local-test-invitation-secret-32-characters');
  const report = (handle: string) => safety.report(ana, { target: 'player', category: 'other', handle }), byName = (handle: string) => accounts[0].relate(ana, { kind: 'block', handle });
  // The check of a free name counts as a lookup: it tells which names exist too.
  await expect(plugin.handle(ana, { handle: 'ben', check: true })).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  expect((await rows("select tries from public.friend_tries where user_id=$1 and purpose='lookup'", [ana]))[0].tries).toBe(1);
  await admin.query("update public.friend_tries set tries=200 where user_id=$1", [ana]);
  await expect(plugin.handle(ana, { handle: 'cyd', check: true })).rejects.toMatchObject(TOO_MANY);
  await expect(look(ana, ben)).rejects.toMatchObject(TOO_MANY);
  await report('ben'); await byName('ben'); expect(await kinds(ana, ben)).toEqual(['block']);
  // Only a name that nobody has counts here: 20 in a day, then a name does not help until tomorrow.
  for (let n = 0; n < 10; n++) for (const act of [report, byName]) await expect(act(`nobody-${n}`)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  for (const act of [report, byName]) for (const handle of ['cyd', 'nobody-1']) await expect(act(handle)).rejects.toMatchObject(TOO_MANY);
  // An account that the page knows always works.
  await block(ana, cy); await safety.report(ana, { target: 'player', category: 'other', user_id: cy });
  await admin.query("update public.friend_tries set window_start=now()-interval '1 day' where user_id=$1", [ana]);
  await report('cyd');
 });

 it('counts each whole name that a player sends, at most 200 in a day', async () => {
  const waiting = await games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS }, randomUUID());
  const calls: [string, () => Promise<unknown>][] = [
   ['the page', () => look(ana, ben)], ['the older list', () => games[0].friends(ana, { handle: 'ben' })],
   ['a request', () => accounts[0].relate(ana, { kind: 'follow', handle: 'ben' })], ['a refusal', () => accounts[0].relate(ana, { kind: 'decline', handle: 'ben' })], ['an end', () => accounts[0].unrelate(ana, { kind: 'follow', handle: 'ben' })],
   ['a new match', () => games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_handle: 'ben' }, randomUUID())],
   ['an invitation', () => games[0].invite(ana, waiting.game_id, { recipient_handle: 'ben' })],
  ];
  const tries = async () => (await rows("select tries from public.friend_tries where user_id=$1 and purpose='lookup'", [ana]))[0]?.tries ?? 0;
  for (const [name, call] of calls) { const before = await tries(); await settle(call()); expect(await tries(), name).toBe(before + 1); }
  for (const call of [() => page(ana), () => games[0].friends(ana), () => ask(ana, ben)]) { const before = await tries(); await settle(call()); expect(await tries()).toBe(before); }
  await admin.query("update public.friend_tries set tries=200 where user_id=$1 and purpose='lookup'", [ana]);
  for (const [name, call] of calls) await expect(call(), name).rejects.toMatchObject(TOO_MANY);
  expect((await page(ana)).friends).toEqual([]);
 });

 it('shows the newest of last match or friendship first, 200 friends at most and 20 requests', async () => {
  const many = await rows("with u as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,205) returning id) select id from u");
  await admin.query("update public.profiles p set handle='friend-'||n from unnest($1::uuid[]) with ordinality u(id,n) where p.id=u.id", [many.map(row => row.id)]);
  await admin.query("insert into public.relations(user_id,other_id,kind,created_at) select $1::uuid,id,'follow',now()-n*interval '1 hour' from unnest($2::uuid[]) with ordinality u(id,n) union all select id,$1::uuid,'follow',now()-interval '400 days' from unnest($2::uuid[]) u(id)", [ana, many.map(row => row.id)]);
  const list = await friendsOf(ana);
  expect([list.length, list[0], list[199]]).toEqual([200, 'friend-1', 'friend-200']);
  await games[0].join(many[150].id, (await send(ana, many[150].id)).invite!.token);
  const first = (await page(ana)).friends[0];
  expect([first.handle, first.source, first.state]).toEqual(['friend-151', 'recent', 'friend']);
  await finishedPair(admin, ben, ...many.map(row => row.id));
  await admin.query("insert into public.relations(user_id,other_id,kind,created_at,request_id) select id,$1::uuid,'follow',now()-n*interval '1 hour',overlay(gen_random_uuid()::text placing '8' from 15 for 1)::uuid from unnest($2::uuid[]) with ordinality u(id,n)", [ben, many.map(row => row.id)]);
  const requests = await requestsOf(ben);
  expect([requests.length, requests[0], requests[19]]).toEqual([20, 'friend-1', 'friend-20']);
 });

 it('keeps the older list in its shape, now restricted to friends and finished opponents', async () => {
  const outsider = await user('outsider');
  expect((await games[0].friends(ana)).friends.map(f => f.handle).sort()).toEqual(['ben', 'cyd']);
  await expect(games[0].friends(ana, { handle: 'outsider' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'follow'),($2,$1,'follow')", [ana, outsider]);
  expect((await games[0].friends(ana, { handle: 'outsider' })).friends).toEqual([{ user_id: outsider, handle: 'outsider', icon: null, source: 'follow' }]);
  expect((await send(ana, outsider)).invite!.recipient_id).toBe(outsider);
 });

 it('expires a withdrawal even while a newer request in the opposite direction is open', async () => {
  await ask(ana, ben); await end(ana, ben); await age(ana, ben, 'withdrawn', 29);
  await ask(ben, ana); await age(ana, ben, 'withdrawn', 31);
  expect(await cleanup(games[0])).toMatchObject({ friends: 1 });
  expect([await kinds(ana, ben), await requestsOf(ana)]).toEqual([[], ['ben']]);
 });

 it('cleans old requests and old refusals each day, never a friendship', async () => {
  await befriend(ana, ben); await ask(ana, cy); await ask(cy, ben); await notNow(ben, cy);
  for (const [from, to] of [[ana, ben], [ben, ana]]) await age(from, to, 'follow', 400);
  await age(ana, cy, 'follow', 31); await age(cy, ben, 'follow', 29); await age(ben, cy, 'decline', 89);
  expect(await cleanup(games[0])).toMatchObject({ friends: 1 });
  expect([await kinds(ana, cy), await kinds(cy, ben), await kinds(ben, cy), await friendsOf(ana)]).toEqual([[], ['follow'], ['decline'], ['ben']]);
  await age(ben, cy, 'decline', 91); await end(cy, ben); await age(cy, ben, 'withdrawn', 29);
  expect(await cleanup(games[0])).toMatchObject({ friends: 1 });
  expect([await kinds(ben, cy), await kinds(cy, ben)]).toEqual([[], ['withdrawn']]);
  await age(cy, ben, 'withdrawn', 30); expect(await cleanup(games[0])).toMatchObject({ friends: 1 });
  expect(await kinds(cy, ben)).toEqual([]);
 });

 it('requires two open accounts to offer a rematch and keeps an existing offer answerable', async () => {
  const { game_id, invite } = await games[0].create(ana, { kind: 'friend', options: { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false }, recipient_id: ben }, randomUUID());
  const start = await games[0].join(ben, invite!.token);
  const finished = await games[0].command(ben, game_id, { command_id: randomUUID(), expected_revision: start.revision, action: { type: 'resign' } });
  const offer = (actor: string) => games[0].command(actor, game_id, { command_id: randomUUID(), expected_revision: finished.revision, action: { type: 'rematch', choice: 'offer' } });
  await accounts[0].updateSettings(ben, { accepting_games: false });
  for (const actor of [ana, ben]) {
   expect((await games[0].view(actor, game_id)).rematch_allowed).toBe(false);
   await expect(offer(actor)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  }
  await accounts[0].updateSettings(ben, { accepting_games: true });
  await ask(ana, ben); await notNow(ben, ana);
  for (const actor of [ana, ben]) {
   expect((await games[0].view(actor, game_id)).rematch_allowed).toBe(false);
   await expect(offer(actor)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  }
  await ask(ben, ana); // explicit change of mind
  const offered = await offer(ben);
  await accounts[0].updateSettings(ben, { accepting_games: false });
  expect(await games[0].view(ana, game_id)).toMatchObject({ rematch_allowed: true, rematch_offer: offered.seat });
  const answer = () => games[1].command(ana, game_id, { command_id: randomUUID(), expected_revision: offered.revision, action: { type: 'rematch', choice: 'accept' } });
  await end(ben, ana);
  expect(await games[0].view(ana, game_id)).toMatchObject({ rematch_allowed: false, rematch_offer: null });
  await expect(answer()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await age(ben, ana, 'decline', 91);
  await block(ben, ana);
  expect((await games[0].view(ana, game_id)).rematch_allowed).toBe(false);
  await expect(answer()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await unblock(ben, ana);
  expect((await answer()).rematch_game_id).toBeTruthy();
 });

 it('shows the same match name and rematch choice for a closed account and a block', async () => {
  const { game_id, invitation } = await games[0].create(ana, { kind: 'friend', options: { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: false, cards: false }, recipient_id: ben }, randomUUID());
  const started = await games[0].join(ben, { invite_id: invitation!.invite_id });
  const read = async () => {
   const view = await games[0].view(ana, game_id);
   return [view.opponent?.handle, view.rematch_allowed, (await games[0].inbox(ana)).find(g => g.game_id === game_id)?.opponent?.handle];
  };
  await admin.query("update public.profiles set handle='benny' where id=$1", [ben]);
  expect((await read())[0]).toBe('benny');
  await accounts[0].updateSettings(ben, { accepting_games: false });
  const closed = await read();
  expect(closed).toEqual(['ben', false, 'ben']);
  await accounts[0].updateSettings(ben, { accepting_games: true });
  await block(ben, ana);
  expect(await read()).toEqual(closed);
  await games[0].command(ben, game_id, { command_id: randomUUID(), expected_revision: started.revision, action: { type: 'resign' } });
  const result = async () => {
   const view = await games[0].view(ana, game_id);
   return [view.opponent?.handle, view.rematch_allowed, (await games[0].history(ana)).games[0].opponent.handle];
  };
  expect(await result()).toEqual(closed);
  await accounts[0].updateSettings(ben, { accepting_games: false });
  await unblock(ben, ana);
  expect(await result()).toEqual(closed);
  await accounts[0].updateSettings(ben, { accepting_games: true });
  expect(await result()).toEqual(['benny', true, 'benny']);
 });

 it('keeps legacy follows invisible through migration, repeat migration and daily cleanup', async () => {
  const fourth = await user('fourth'); await finishedPair(admin, fourth, ben, cy);
  await ask(ana, ben); await ask(ana, cy); await ask(fourth, ben); await notNow(ben, fourth);
  await applyMigration(admin, await read('supabase/ops/undo-0038-friends.sql'));
  try {
   await block(ben, ana); await end(ana, cy);
   expect([await kinds(ana, ben), await kinds(ben, ana), await kinds(ana, cy)]).toEqual([[], ['block'], []]);
   await accounts[0].relate(cy, { kind: 'block', handle: 'ben' });
   expect(await kinds(cy, ben)).toEqual(['block']);
   await expect(send(cy, ana)).rejects.toMatchObject(REFUSED);
   expect(await games[0].store.hasFriends()).toBe(false);
   await expect(page(ana)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
   await expect(ask(ana, cy)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
   await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'follow'),($2,$3,'follow')", [ana, cy, fourth]);
   expect(await games[0].friendRequests(cy)).toEqual([]);
   await age(ana, cy, 'follow', 31);
   expect(await cleanup(games[0])).toMatchObject({ friends: 0 });
   expect(await kinds(ana, cy)).toEqual(['follow']);
   await expect(ask(cy, ana)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
   await end(cy, ana);
   expect(await kinds(ana, cy)).toEqual(['follow']);
  } finally { await applyMigration(admin, await read('supabase/migrations/0038_friends.sql')); await lock(grants.match(/^begin;[\s\S]*?^commit;$/gm)!.at(-1)!); } // block 18
  expect(await requestsOf(ben)).toEqual([]); // undo and reapply never revive a refused follow
  expect(await kinds(cy, ben)).toEqual(['block']);
  expect(await kinds(fourth, ben)).toEqual([]);
  const legacy = (await rows("select request_id from public.relations where user_id=$1 and other_id=$2", [cy, fourth]))[0].request_id;
  await applyMigration(admin, await read('supabase/migrations/0038_friends.sql'));
  expect(await requestsOf(fourth)).toEqual([]);
  await expect(accounts[1].relate(fourth, { kind: 'accept', user_id: cy, request_id: legacy })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await cleanup(games[0])).toMatchObject({ friends: 0 });
  expect(await kinds(ana, cy)).toEqual(['follow']);
  expect(await ask(fourth, cy)).toEqual({ state: 'asked' });
  expect(await friendsOf(fourth)).toEqual([]);
  expect(await requestsOf(cy)).toEqual(['fourth']);
  expect(await requestsOf(fourth)).toEqual([]);
  expect((await rows('select request_id from public.relations where user_id=$1 and other_id=$2', [cy, fourth]))[0].request_id).toBe(legacy);
 });
});
