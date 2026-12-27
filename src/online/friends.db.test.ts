/** Friends on a real local database, as the server's own role (docs/specs/friends/README.md): two follows are a
 * friendship, one is a request. A player who gets "Not now", a block or "takes no invites" cannot tell which. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigration } from '../../tools/plugin-db/apply-migration.mjs';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { INVITE_NOTICES } from '../match/invite-notices';
import { GameService } from '../match/service';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { PluginService } from '../plugin/service';
import { AccountService } from './accounts';
import { cleanup } from './jobs';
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
 const state = async (actor: string, other: string) => (await look(actor, other)).friends[0].state;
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
 });
 afterAll(async () => {
  if (!admin) return;
  await Promise.all(pools.map(pool => pool.end()));
  await admin.query('delete from public.games'); await admin.query('delete from auth.users');
  await lock(`drop owned by ${role}; drop role ${role}`);
  await admin.end();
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

 it('makes one friendship when both ask at the same time', async () => {
  for (let n = 0; n < 5; n++) {
   await admin.query('delete from public.relations');
   const both = await Promise.all([ask(ana, ben, 0), ask(ben, ana, 1)]);
   expect(both.map(reply => reply!.state).sort()).toEqual(['asked', 'friend']);
   expect([await state(ana, ben), await state(ben, ana)]).toEqual(['friend', 'friend']);
  }
 });

 it('gives the asking player the same answers before and after Not now', async () => {
  await ask(ana, ben);
  const seen = async () => JSON.stringify([await look(ana, ben), await games[0].friends(ana, { handle: 'ben' }), await games[0].friends(ana), await page(ana),
   await ask(ana, ben), (await accounts[0].relations(ana)), await games[0].invitations(ana), await games[0].friendRequests(ana), await accounts[0].profile(ana)]);
  const before = await seen();
  expect(await notNow(ben, ana)).toBeUndefined();
  expect(await seen()).toBe(before);
  expect(await requestsOf(ben)).toEqual([]);
  expect(await games[0].friendRequests(ben)).toEqual([]);
  expect(await state(ben, ana)).toBe('open');
  // The one who said Not now does not read the private row either.
  expect(await accounts[0].relations(ben)).toEqual([]);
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

 it('hides a refused player for 90 days, and lets them ask again after 30', async () => {
  await ask(ana, ben); await notNow(ben, ana); await notNow(ben, ana);
  await age(ana, ben, 'follow', 31); await age(ben, ana, 'decline', 31);
  expect(await state(ana, ben)).toBe('open');
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await state(ana, ben)).toBe('asked');
  expect(await requestsOf(ben)).toEqual([]);
  await age(ben, ana, 'decline', 90);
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
  expect(await state(ben, ana)).toBe('open');
  expect(await ask(ben, ana)).toEqual({ state: 'asked' });
  expect(await requestsOf(ana)).toEqual([]);
  // The one who ended it can still start again.
  expect(await ask(ana, ben)).toEqual({ state: 'friend' });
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
  await ask(ana, ben);
  expect([await state(ana, ben), await requestsOf(ben), await games[0].friendRequests(ben)]).toEqual(['asked', [], []]);
  await ask(ben, ana); await notNow(ben, ana); // friends now: an old page can still send it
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
   // Both ended: after the 30 days a new request is new.
   await back(); await age(ana, ben, 'withdrawn', 30); await ask(ana, ben);
   expect([await requestsOf(ben), await kinds(ana, ben)], `undo ${n}`).toEqual([['ana', 'cyd'], ['follow']]);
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
  expect(await ask(ana, ben)).toEqual({ state: 'asked' }); // by the account that she kept
  expect(await lists(ana)).not.toContain('quiet-otter-13');
  // A block: the whole new name finds a player, but nothing says which one.
  await block(ben, ana); await rename('quiet-otter-14');
  const found = JSON.stringify(await look(ana, ben)); expect(found).toContain('"closed"'); expect(found).not.toContain(ben);
  // Also when both block: the list of blocked players hides the name then too.
  await block(ana, ben); expect(await look(ana, ben)).toEqual(JSON.parse(found));
 });

 it('hides a request while the player who sent it is suspended', async () => {
  await ask(ana, ben); await ask(cy, ben);
  const notice = (kind: string, payload: object) => admin.query('insert into public.notifications(user_id,kind,payload) values($1,$2,$3)', [ana, kind, payload]);
  await notice('moderation', { action_id: 7, action: 'warning', statement: 'x', ends_at: null });
  await notice('moderation', { action_id: 8, action: 'suspension', statement: 'x', ends_at: new Date(Date.now() - 1000).toISOString() });
  expect(await requestsOf(ben)).toEqual(['cyd', 'ana']);
  await notice('moderation', { action_id: 9, action: 'suspension', statement: 'x', ends_at: new Date(Date.now() + 86_400_000).toISOString() });
  expect([await requestsOf(ben), (await games[0].friendRequests(ben)).map(r => r.handle), await state(ben, ana)]).toEqual([['cyd'], ['cyd'], 'open']);
  await notice('appeal', { action_id: 9, status: 'reversed', note: 'x' });
  expect(await requestsOf(ben)).toEqual(['cyd', 'ana']);
 });

 it('keeps a refused or removed player out of the invitations by name too, and does not tell them', async () => {
  const waiting = async (actor: string) => (await games[0].invitations(actor)).invitations.filter(i => i.direction === 'incoming' && i.state === 'open').map(i => i.game_id);
  const early = await send(ana, ben);
  await ask(ana, ben); await notNow(ben, ana);
  expect(await waiting(ben)).toEqual([early.game_id]); // it was there before the answer
  const later = await send(ana, ben);
  expect(await waiting(ben)).toEqual([early.game_id]);
  const mine = (await games[0].invitations(ana)).invitations.map(({ game_id, state: at, player }) => [game_id, at, player!.handle]);
  expect(mine).toEqual([[later.game_id, 'open', 'ben'], [early.game_id, 'open', 'ben']]);
  await ask(ben, ana); // ben changes his mind: friends
  expect((await waiting(ben)).sort()).toEqual([early.game_id, later.game_id].sort());
  await end(ben, ana);
  await games[0].command(ana, early.game_id, { command_id: randomUUID(), expected_revision: (await games[0].view(ana, early.game_id)).revision, action: { type: 'abort' } });
  await send(ana, ben); expect(await waiting(ben)).toEqual([later.game_id]);
  // Ben can still send one himself.
  expect(await waiting(ana)).toEqual([]); const his = await send(ben, ana); expect(await waiting(ana)).toEqual([his.game_id]);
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

 it('ends everything with a block, and an unblock brings nothing back', async () => {
  await ask(ana, ben); await notNow(ben, ana); await block(ben, ana);
  expect([await kinds(ana, ben), await kinds(ben, ana)]).toEqual([['withdrawn'], ['block', 'decline']]); // her first request keeps its time, so a new one is no new request
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['closed', 'blocked']);
  await expect(ask(ana, ben)).rejects.toMatchObject(REFUSED);
  await expect(ask(ben, ana)).rejects.toMatchObject(REFUSED);
  await unblock(ben, ana);
  expect([await state(ana, ben), await state(ben, ana)]).toEqual(['open', 'open']);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
  expect(await requestsOf(ben)).toEqual([]); // the old Not now still stands
  await admin.query('delete from public.relations');
  await befriend(ana, ben); await block(ana, ben); await unblock(ana, ben);
  expect([await friendsOf(ana), await friendsOf(ben), await requestsOf(ana), await requestsOf(ben)]).toEqual([[], [], [], []]);
 });

 it('gives byte for byte the same answers for a block and for "takes no invites"', async () => {
  const answers = async () => {
   await admin.query('delete from public.friend_tries');
   return JSON.stringify([await look(ana, ben), await settle(games[0].friends(ana, { handle: 'ben' })), await settle(ask(ana, ben)),
    await settle(accounts[0].relate(ana, { kind: 'follow', handle: 'ben' })), await settle(send(ana, ben)), await page(ana), await games[0].invitations(ana), await games[0].friends(ana), await accounts[0].relations(ana),
    await rows('select purpose,tries from public.friend_tries where user_id=$1 order by purpose', [ana])]);
  };
  for (const asked of [false, true]) {
   await admin.query('delete from public.relations'); await admin.query('delete from public.friend_tries');
   if (asked) await ask(ana, ben);
   await accounts[0].updateSettings(ben, { accepting_games: false, icon: 'rook' }); // a figure would tell who it is
   const off = await answers();
   expect(JSON.parse(off)[0].friends[0]).toEqual({ user_id: null, handle: 'ben', icon: null, source: 'lookup', state: 'closed' });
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
  expect([await friendsOf(ana), await state(ana, ben), await requestsOf(ben)]).toEqual([['ben'], 'friend', []]);
  await expect(send(ana, ben)).rejects.toMatchObject(REFUSED);
  await expect(games[0].create(ana, { kind: 'friend', options: DEFAULT_OPTIONS, recipient_handle: 'ben' }, randomUUID())).rejects.toMatchObject(REFUSED);
  // Ben still answers what he has, still asks, and his own link still opens a game.
  await games[0].join(ben, { invite_id: waiting.invite!.invite_id });
  expect(await ask(ben, cy)).toEqual({ state: 'friend' });
  const link = await games[0].create(ben, { kind: 'friend', options: DEFAULT_OPTIONS, open_link: true }, randomUUID());
  expect((await games[0].preview(cy, link.invite!.token)).creator.handle).toBe('ben');
  await games[0].join(cy, link.invite!.token);
 });

 it('obeys who may invite a player', async () => {
  await accounts[0].updateSettings(ben, { challenge_from: 'nobody' });
  expect(await state(ana, ben)).toBe('closed');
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
  await expect(ask(ana, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  for (const handle of ['be', 'ben-', 'ana']) await expect(games[0].friends(ana, { mine: '1', handle }), handle).rejects.toMatchObject({ code: 'NOT_FOUND', message: INVITE_NOTICES.notFound });
  expect((await games[0].friends(ana, { mine: '1', handle: ' BEN ' })).friends[0].handle).toBe('ben');
 });

 it('allows ten requests in a day and always an Accept', async () => {
  await ask(cy, ana);
  for (let n = 0; n < 10; n++) expect(await ask(ana, await user(`player-${n}`))).toEqual({ state: 'asked' });
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  expect(await ask(ana, cy)).toEqual({ state: 'friend' });
  await admin.query("update public.friend_tries set window_start=now()-interval '1 day' where user_id=$1", [ana]);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
 });

 it('allows twenty open requests; one with Not now still counts, one after 30 days does not', async () => {
  const others = await Promise.all(Array.from({ length: 20 }, (_, n) => user(`player-${n}`)));
  for (const other of others) { await ask(ana, other); await admin.query('delete from public.friend_tries'); }
  await notNow(others[0], ana);
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  // A block takes the request away, but the number stays, as it does for a player who takes no invites.
  await block(others[2], ana);
  await expect(ask(ana, ben)).rejects.toMatchObject(TOO_MANY);
  await age(ana, others[1], 'follow', 30);
  expect(await ask(ana, ben)).toEqual({ state: 'asked' });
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
  await admin.query("insert into public.relations(user_id,other_id,kind,created_at) select id,$1::uuid,'follow',now()-n*interval '1 hour' from unnest($2::uuid[]) with ordinality u(id,n)", [ben, many.map(row => row.id)]);
  const requests = await requestsOf(ben);
  expect([requests.length, requests[0], requests[19]]).toEqual([20, 'friend-1', 'friend-20']);
 });

 it('keeps the older list in its shape, with friends of both sides only', async () => {
  await ask(ana, ben); expect(await games[0].friends(ana)).toEqual({ friends: [], next_after: null });
  await ask(ben, ana);
  expect(await games[0].friends(ana)).toEqual({ friends: [{ user_id: ben, handle: 'ben', icon: null, source: 'follow' }], next_after: null });
  expect(await games[0].friends(ana, { handle: 'cyd' })).toEqual({ friends: [{ user_id: cy, handle: 'cyd', icon: null, source: 'lookup' }], next_after: null });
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

 it('blocks, takes a request back and invites on a database before 0038; only a new request needs it', async () => {
  await ask(ana, ben); await ask(ana, cy);
  await applyMigration(admin, await read('supabase/ops/undo-0038-friends.sql'));
  try {
   await block(ben, ana); await end(ana, cy);
   expect([await kinds(ana, ben), await kinds(ben, ana), await kinds(ana, cy)]).toEqual([[], ['block'], []]);
   await accounts[0].relate(cy, { kind: 'block', handle: 'ben' });
   expect(await kinds(cy, ben)).toEqual(['block']);
   expect((await send(cy, ana)).invitation).toMatchObject({ state: 'open' });
   expect(await games[0].store.hasFriends()).toBe(false);
   await expect(page(ana)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
   expect(await ask(ana, cy)).toBeUndefined();
   expect(await games[0].friendRequests(cy)).toEqual([]);
   await age(ana, cy, 'follow', 31);
   expect(await cleanup(games[0])).toMatchObject({ friends: 0 });
   expect(await kinds(ana, cy)).toEqual(['follow']);
   expect(await ask(cy, ana)).toBeUndefined();
   await end(cy, ana);
   expect(await kinds(ana, cy)).toEqual(['follow']);
  } finally { await applyMigration(admin, await read('supabase/migrations/0038_friends.sql')); await lock(grants.match(/^begin;[\s\S]*?^commit;$/gm)!.at(-1)!); } // block 18
  expect(await ask(ana, cy)).toEqual({ state: 'asked' });
 });
});
