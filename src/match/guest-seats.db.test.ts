/** Guest seats (docs/specs/guest-friend-links, migrations 0027 and 0028) on a disposable local database. The services
 * run as a copy of the reviewed runtime role, so a missing grant or policy fails here. The test file has its own
 * database copy (the name with "_guestseats" before "_test"), because the cleanup job acts on every seat. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { createFunnelWriter } from '../diagnostics/funnel-server';
import { cleanup } from '../online/jobs';
import { createPinnedMatch, loadMatch } from './index';
import type { View } from './protocol';
import { GameService, GUEST_HOST_SEATS, guestName } from './service';
import { MATCH_PARTS } from './parts';
import { DEFAULT_OPTIONS } from './setup';
import { PostgresMatchStore } from './store';

vi.setConfig({ testTimeout: 60_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const secret = 'local-test-invitation-secret-32-characters';
const seatKey = () => randomBytes(32).toString('base64url');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const plain = (view: View) => view.legal.find(lan => !lan.includes('!'))!;
const command = (view: View, action: object) => ({ command_id: randomUUID(), expected_revision: view.revision, action });

suite('guest seats on PostgreSQL (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, games: GameService;
 const pendingCounts: Promise<void>[] = [];
 const flushCounts = () => Promise.all(pendingCounts.splice(0));
 const role = `guest_test_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 async function account(name: string, handle = true): Promise<string> {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  if (handle) await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, `${name}-${id.slice(0, 6)}`]);
  return id;
 }
 /** An open link from `host`: the guest takes Black. */
 async function link(host: string) {
  const made = await games.create(host, { kind: 'friend', options: CLASSIC, open_link: true });
  return { gameId: made.game_id, token: made.invite!.token };
 }
 async function join(host?: string, key = seatKey()) {
  host ??= await account('host');
  const { gameId, token } = await link(host);
  const view = await games.guestJoin(sha(key), token);
  const seat = await games.guestSeat(sha(key));
  return { host, gameId, token, key, view, seat, guest: { guest: seat.id } };
 }
 const switches = (join: boolean, counts = false) => admin.query('update public.guest_access set join_enabled=$1,counts_enabled=$2', [join, counts]);

 beforeAll(async () => {
  own = await ownTestDatabase('guestseats');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const url = new URL(own.href); url.username = role; url.password = password;
  runtime = new pg.Pool({ connectionString: url.href, max: 4 });
  const write = createFunnelWriter(runtime);
  games = new GameService(new PostgresMatchStore(runtime), secret, (...args) => {
   const count = write(...args); pendingCounts.push(count); return count;
  }, { ...MATCH_PARTS, guestRematch: true });
 }, 120_000);
 beforeEach(async () => {
  await flushCounts();
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from public.funnel_counts; delete from public.funnel_budget; delete from auth.users');
  await switches(true);
 });
 afterAll(async () => {
  await flushCounts();
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('makes a repeatable schema with both switches off and no browser access', async () => {
  await admin.query('delete from public.guest_access; insert into public.guest_access default values');
  expect(await rows('select * from public.guest_access')).toEqual([{ singleton: true, join_enabled: false, counts_enabled: false, guest_seats_hard_stop: false }]);
  for (const table of ['guest_access', 'guest_seats', 'guest_budget', 'funnel_counts', 'funnel_budget']) {
   expect((await rows(`select relrowsecurity from pg_class where oid='public.${table}'::regclass`))[0].relrowsecurity, table).toBe(true);
   expect(await rows(`select a.privilege_type from pg_class c, lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
    where c.oid='public.${table}'::regclass and r.rolname in ('anon','authenticated')`), table).toEqual([]);
  }
  // The runtime role reads the switches only.
  await expect(runtime.query('update public.guest_access set join_enabled=true')).rejects.toMatchObject({ code: '42501' });
  expect(await new PostgresMatchStore(runtime).guestAccess()).toEqual({ join: false, counts: false, play: true, ready: true });
  await admin.query('delete from public.guest_access');
  expect(await new PostgresMatchStore(runtime).guestAccess()).toEqual({ join: false, counts: false, play: false, ready: false });
  await admin.query('insert into public.guest_access(join_enabled,counts_enabled,guest_seats_hard_stop) values(true,true,true)');
  const migration = await readFile(new URL('../../supabase/migrations/0028_guest_seats.sql', import.meta.url), 'utf8');
  for (const phase of migration.split(/^-- migrate:next\s*$/m)) await admin.query(phase);
  expect(await rows('select * from public.guest_access')).toEqual([{ singleton: true, join_enabled: true, counts_enabled: true, guest_seats_hard_stop: true }]);
  await admin.query('update public.guest_access set guest_seats_hard_stop=false');
 });

 it('seats a guest on an open link, keeps the same view for a retry, and shows the guest to the host', async () => {
  const { host, gameId, token, key, view, seat } = await join();
  expect(view).toMatchObject({ game_id: gameId, seat: 1, status: 'playing', kind: 'friend', rating_policy: 'casual', rematch_allowed: true });
  expect(view.invitation).toBeUndefined();
  expect(JSON.stringify(view)).not.toContain(host);
  expect(seat.name).toMatch(/^[a-z][a-z0-9_-]{1,18}[a-z0-9]$/);
  await games.store.transaction(async client => {
   const read = await games.store.load(gameId, { client });
   const locked = await games.store.load(gameId, { client, lock: true });
   // The query time can change. Seat identity and field types cannot.
   expect(read.players[1]).toMatchObject({ user_id: null, guest_id: seat.id, handle: seat.name });
   const { last_seen_ms: elapsed, ...before } = read.players[1];
   const { last_seen_ms: later, ...after } = locked.players[1];
   expect(before).toStrictEqual(after);
   if (before.last_seen_at == null) expect([elapsed, later]).toEqual([null, null]);
   else {
    expect(elapsed).toEqual(expect.any(Number));
    expect(later).toBeGreaterThanOrEqual(elapsed!);
   }
  });
  expect(await rows('select seat,user_id,guest_id,handle_at_start from public.game_players where game_id=$1 order by seat', [gameId]))
   .toEqual([{ seat: 0, user_id: host, guest_id: null, handle_at_start: expect.any(String) }, { seat: 1, user_id: null, guest_id: seat.id, handle_at_start: seat.name }]);
  expect(await rows('select state,used_by,used_by_guest from public.game_invites where game_id=$1', [gameId])).toEqual([{ state: 'accepted', used_by: null, used_by_guest: seat.id }]);
  expect(await rows("select actor_id from public.game_commands where game_id=$1 and kind='join'", [gameId])).toEqual([{ actor_id: null }]);
  // A lost reply: the same key and invite give the same view and no second row.
  const again = await games.guestJoin(sha(key), token);
  expect({ ...again, server_now: '' }).toEqual({ ...view, server_now: '' });
  expect(await rows('select count(*)::int as n from public.guest_seats')).toEqual([{ n: 1 }]);
  // The host sees a guest, not a deleted player; the host's inbox does too.
  const hostView = await games.view(host, gameId);
  expect(hostView.opponent).toMatchObject({ handle: seat.name, guest: true, deleted: false, computer: false });
  expect(hostView.rematch_allowed).toBe(true);
  expect((await games.inbox(host))[0].opponent).toMatchObject({ handle: seat.name, guest: true, deleted: false });
  expect(await games.guest(seat)).toEqual({ id: seat.id, name: seat.name, games: [gameId] });
 });

 it('refuses a used, expired or named invitation, and a second key on a taken seat', async () => {
  const { token } = await join();
  await expect(games.guestJoin(sha(seatKey()), token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  const host = await account('expiry'), expired = await link(host);
  await admin.query("update public.game_invites set expires_at=now()-interval '1 minute' where game_id=$1", [expired.gameId]);
  await expect(games.guestJoin(sha(seatKey()), expired.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE', status: 409 });
  const friend = await account('friend');
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'follow'),($2,$1,'follow')", [host, friend]);
  const named = await games.create(host, { kind: 'friend', options: CLASSIC, recipient_id: friend });
  await expect(games.guestJoin(sha(seatKey()), named.invite!.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  // A host who takes challenges from nobody, or from follows only, takes no guest.
  const shy = await account('shy'), closed = await link(shy);
  await admin.query("update public.profiles set challenge_from='follows' where id=$1", [shy]);
  await expect(games.guestJoin(sha(seatKey()), closed.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  const quiet = await account('quiet'), none = await link(quiet);
  await admin.query("update public.profiles set challenge_from='nobody' where id=$1", [quiet]);
  await expect(games.guestJoin(sha(seatKey()), none.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  // A deleted sender takes no guest.
  const gone = await account('gone'), left = await link(gone);
  await admin.query('delete from auth.users where id=$1', [gone]);
  await expect(games.guestJoin(sha(seatKey()), left.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  // A guest game is casual: an old link of a legacy game takes no guest, so a later claim cannot rate it.
  const old = await link(host);
  await admin.query(`begin; alter table public.games disable trigger games_rating_policy_fixed;
   update public.games set rating_policy='legacy' where id='${old.gameId}'; alter table public.games enable trigger games_rating_policy_fixed; commit`);
  await expect(games.guestJoin(sha(seatKey()), old.token)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  await expect(games.guestJoin(sha(seatKey()), 'not-a-token')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  // No refused join leaves a seat row.
  expect(await rows('select count(*)::int as n from public.guest_seats')).toEqual([{ n: 1 }]);
  // A refused join leaves the link open: the same link takes a guest again at the default setting.
  await admin.query("update public.profiles set challenge_from='signed-in' where id=$1", [shy]);
  expect((await games.guestJoin(sha(seatKey()), closed.token)).game_id).toBe(closed.gameId);
 });

 it('keeps a guest to 3 active games and new seats to the hourly budget', async () => {
  const key = seatKey(), host = await account('many');
  for (let i = 0; i < 3; i++) await games.guestJoin(sha(key), (await link(await account(`h${i}`))).token);
  await expect(games.guestJoin(sha(key), (await link(host)).token)).rejects.toMatchObject({ code: 'GUEST_GAME_LIMIT', status: 409 });
  await admin.query("insert into public.guest_budget values(true,date_trunc('hour',statement_timestamp()),500) on conflict(singleton) do update set hour=excluded.hour,count=500");
  const open = await link(await account('budget'));
  await expect(games.guestJoin(sha(seatKey()), open.token)).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  expect(await rows('select count(*)::int as n from public.guest_seats')).toEqual([{ n: 1 }]);
  // An old hour starts a new budget.
  await admin.query("update public.guest_budget set hour=hour-interval '1 hour'");
  await games.guestJoin(sha(seatKey()), open.token);
  expect(await rows('select count from public.guest_budget')).toEqual([{ count: 1 }]);
 });

 it('limits the new guest seats of one host in one hour, in the join transaction; known seats and other hosts still join', async () => {
  const host = await account('busy'), known = seatKey();
  await join(await account('first'), known);
  for (let i = 0; i < GUEST_HOST_SEATS; i++) {
   const { gameId } = await join(host);
   await admin.query("update public.games set status='aborted',end_reason='abort' where id=$1", [gameId]);
  }
  const seats = async () => (await rows('select count(*)::int as n from public.guest_seats'))[0].n;
  const made = async () => (await rows('select count(*)::int as n from public.guest_seats where made_by=$1', [host]))[0].n;
  const before = { seats: await seats(), budget: await rows('select count from public.guest_budget'), made: await made() };
  expect(before.made).toBe(GUEST_HOST_SEATS);
  const open = await link(host);
  await expect(games.guestJoin(sha(seatKey()), open.token)).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  // The refused join keeps no seat and spends no global budget, and the link stays open.
  expect({ seats: await seats(), budget: await rows('select count from public.guest_budget'), made: await made() }).toEqual(before);
  expect(await rows('select state from public.game_invites where game_id=$1', [open.gameId])).toEqual([{ state: 'open' }]);
  // A known seat makes no new seat: it still joins the host's link. Another host still takes a new seat.
  await games.guestJoin(sha(known), open.token);
  await join(await account('quiet'));
  expect(await made()).toBe(GUEST_HOST_SEATS);
  // A new hour: the host takes new seats again.
  await admin.query("update public.guest_seats set created_at=created_at-interval '1 hour' where made_by=$1", [host]);
  await join(host);
  // Two joins at the same time take the last place of the hour once.
  await admin.query(`insert into public.guest_seats(token_hash,name,made_by) select md5(random()::text)||md5(random()::text),'fake-seat-'||g,$1
   from generate_series(1,$2::int) g`, [host, GUEST_HOST_SEATS - 2]);
  const [a, b] = [await link(host), await link(host)];
  const raced = await Promise.allSettled([games.guestJoin(sha(seatKey()), a.token), games.guestJoin(sha(seatKey()), b.token)]);
  expect(raced.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(raced.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'RATE_LIMITED', status: 429 } });
  expect((await rows("select count(*)::int as n from public.guest_seats where made_by=$1 and created_at>statement_timestamp()-interval '1 hour'", [host]))[0].n).toBe(GUEST_HOST_SEATS);
 }, 90000);

 it('refuses a seat key that is claimed or expired', async () => {
  const { key, token, seat } = await join();
  await admin.query("update public.guest_seats set expires_at=now()-interval '1 second' where id=$1", [seat.id]);
  await expect(games.guestSeat(sha(key))).rejects.toMatchObject({ code: 'SEAT_INVALID', status: 401 });
  await expect(games.guestJoin(sha(key), token)).rejects.toMatchObject({ code: 'SEAT_INVALID' });
  await expect(games.guestSeat(sha(seatKey()))).rejects.toMatchObject({ code: 'SEAT_INVALID' });
  await admin.query("update public.guest_seats set expires_at=now()+interval '1 day',claimed_at=now() where id=$1", [seat.id]);
  await expect(games.guestSeat(sha(key))).rejects.toMatchObject({ code: 'SEAT_CLAIMED', status: 409 });
 });

 it('keeps the turn order between a guest and an account, and keeps other guests out', async () => {
  const { host, gameId, guest, view } = await join();
  await expect(games.command(guest, gameId, command(view, { type: 'turn', actions: ['e7e5'] }))).rejects.toMatchObject({ code: 'WRONG_TURN' });
  const hostView = await games.view(host, gameId);
  const moved = await games.command(host, gameId, command(hostView, { type: 'turn', actions: [plain(hostView)] }));
  await expect(games.command(host, gameId, command(moved, { type: 'turn', actions: ['a2a3'] }))).rejects.toMatchObject({ code: 'WRONG_TURN' });
  const mine = await games.view(guest, gameId);
  const reply = await games.command(guest, gameId, command(mine, { type: 'turn', actions: [plain(mine)] }));
  expect(reply).toMatchObject({ seat: 1, turn: 0 });
  expect(await rows("select actor_id from public.game_commands where game_id=$1 and kind='turn' order by seq", [gameId])).toEqual([{ actor_id: host }, { actor_id: null }]);
  // Another guest and another account have no seat.
  const other = await join();
  await expect(games.view(other.guest, gameId)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  await expect(games.command(other.guest, gameId, command(reply, { type: 'resign' }))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(games.seen(other.guest, gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(games.view(await account('stranger'), gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  // An account ID as a guest, or a guest ID as an account, matches no seat.
  await expect(games.view({ guest: host }, gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(games.view(guest.guest, gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await games.seen(guest, gameId);
 });

 it('ends a game with a guest: no rating, badge or history row for the guest, and the account rows as on main', async () => {
  const { host, gameId, guest, seat, view } = await join();
  const ended = await games.command(guest, gameId, command(view, { type: 'resign' }));
  expect(ended).toMatchObject({ status: 'finished', result: { winner: 0, reason: 'resignation' } });
  expect(await rows('select count(*)::int as n from public.rating_history where game_id=$1', [gameId])).toEqual([{ n: 0 }]);
  expect(await rows('select user_id from public.player_ratings')).toEqual([{ user_id: host }]);
  expect((await rows('select user_id,badge from public.player_badges where game_id=$1 order by badge', [gameId])).map(r => [r.user_id, r.badge]))
   .toEqual([[host, 'first_win'], [host, 'friend_match'], [host, 'purist']]);
  const full = await games.view(guest, gameId);
  expect(full.outcome).toEqual({ rating_before: null, rating: null, provisional: true, badges: [] });
  const history = await games.history(host);
  expect(history.games[0]).toMatchObject({ game_id: gameId, result: 'won', opponent: { handle: seat.name, deleted: false, computer: false } });
  expect((await games.record(host)).totals).toEqual({ played: 1, won: 1, drawn: 0, lost: 0 });
 });

 it('a guest joining a Black host moves first and reopens the same game after the first turn', async () => {
  const host = await account('host'), key = seatKey();
  const made = await games.create(host, { kind: 'friend', options: CLASSIC, open_link: true, colour: 'black' });
  const view = await games.guestJoin(sha(key), made.invite!.token);
  const guest = { guest: (await games.guestSeat(sha(key))).id };
  expect(view.seat).toBe(0);
  expect(view.turn).toBe(0);
  const moved = await games.command(guest, made.game_id, command(view, { type: 'turn', actions: [plain(view)] }));
  expect(await games.view(host, made.game_id)).toMatchObject({ seat: 1, turn: 1, revision: moved.revision });
  expect(await games.view(guest, made.game_id)).toMatchObject({ seat: 0, turn: 1, revision: moved.revision });
 });

 const ask = (choice: 'offer' | 'accept' | 'decline') => ({ type: 'rematch' as const, choice });
 it('refuses a rematch for a guest and for an account whose opponent is a guest while that part is off', async () => {
  const { host, gameId, guest, view } = await join(), today = new GameService(games.store, secret);
  expect(MATCH_PARTS.guestRematch).toBe(false);
  expect((await today.view(guest, gameId)).rematch_allowed).toBe(false);
  const ended = await today.command(guest, gameId, command(view, { type: 'resign' }));
  for (const who of [guest, host]) for (const choice of ['offer', 'accept', 'decline'] as const)
   await expect(today.command(who, gameId, command(ended, ask(choice)))).rejects.toMatchObject({ code: 'ACCOUNT_NEEDED', status: 403 });
  expect((await today.view(host, gameId)).rematch_allowed).toBe(false);
 });
 it('takes no question from a guest for a host who takes no new matches, and still takes the answer of that host', async () => {
  const { host, gameId, guest, view } = await join();
  const ended = await games.command(guest, gameId, command(view, { type: 'resign' }));
  await admin.query("update public.profiles set challenge_from='nobody' where id=$1", [host]);
  await expect(games.command(guest, gameId, command(ended, ask('offer')))).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await admin.query("update public.profiles set challenge_from='everyone' where id=$1", [host]);
  const offered = await games.command(guest, gameId, command(ended, ask('offer')));
  await admin.query("update public.profiles set challenge_from='nobody' where id=$1", [host]);
  expect((await games.command(host, gameId, command(offered, ask('accept')))).rematch_game_id).toBeTruthy();
 });
 it.each(['guest', 'host'] as const)('a rematch asked by the %s starts when the other says yes, with the sides changed and no new invitation', async first => {
  const { host, gameId, guest, view, seat } = await join();
  const ended = await games.command(guest, gameId, command(view, { type: 'resign' }));
  const [asks, answers] = first === 'guest' ? [guest, host] : [host, guest];
  const offered = await games.command(asks, gameId, command(ended, ask('offer')));
  expect(offered).toMatchObject({ rematch_allowed: true, rematch_offer: first === 'guest' ? 1 : 0 });
  await expect(games.command(asks, gameId, command(offered, ask('accept')))).rejects.toMatchObject({ code: 'NOT_ALLOWED' }); // not by the one who asked
  const accepted = await games.command(answers, gameId, command(offered, ask('accept'))), next = accepted.rematch_game_id!;
  expect(await rows('select seat,user_id,guest_id,handle_at_start from public.game_players where game_id=$1 order by seat', [next]))
   .toEqual([{ seat: 0, user_id: null, guest_id: seat.id, handle_at_start: seat.name }, { seat: 1, user_id: host, guest_id: null, handle_at_start: expect.any(String) }]);
  expect(await rows('select 1 from public.game_invites where game_id=$1', [next])).toEqual([]);
  const theirs = await games.view(guest, next); // the guest has White now
  expect(theirs).toMatchObject({ seat: 0, status: 'playing', action: 'ready', kind: 'friend', rating_policy: 'casual' });
  expect(JSON.stringify(theirs)).not.toContain(host);
  expect((await games.command(guest, next, command(theirs, { type: 'turn', actions: [theirs.legal[0]] }))).turn).toBe(1);
  expect((await games.guest(seat)).games).toEqual([next, gameId]);
  // The guest can keep both matches in an account.
  expect((await rows('select count(*)::int as n from public.guest_seats'))[0].n).toBe(1);
 });
 it('one no ends the question for the player who asked, not for the other', async () => {
  const { host, gameId, guest, view } = await join();
  let now = await games.command(guest, gameId, command(view, { type: 'resign' }));
  now = await games.command(guest, gameId, command(now, ask('offer'))); now = await games.command(host, gameId, command(now, ask('decline')));
  expect([(await games.view(guest, gameId)).rematch_allowed, (await games.view(host, gameId)).rematch_allowed]).toEqual([false, true]);
  await expect(games.command(guest, gameId, command(now, ask('offer')))).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await games.command(host, gameId, command(now, ask('offer')))).toMatchObject({ rematch_offer: 0 });
 });
 it('starts no rematch with guests switched off, with three open matches, with a seat that is gone, or after a claim, when the rule for two accounts counts', async () => {
  const { host, gameId, guest, view, key, seat } = await join();
  const ended = await games.command(guest, gameId, command(view, { type: 'resign' })), offered = await games.command(guest, gameId, command(ended, ask('offer')));
  const yes = () => games.command(host, gameId, command(offered, ask('accept')));
  await switches(false);
  await expect(yes()).rejects.toMatchObject({ code: 'GUEST_OFF' }); expect((await games.view(host, gameId)).rematch_allowed).toBe(false);
  await switches(true);
  const more = [await join(undefined, key), await join(undefined, key), await join(undefined, key)];
  await expect(yes()).rejects.toMatchObject({ code: 'GUEST_GAME_LIMIT' });
  await games.command(guest, more[0].gameId, command(more[0].view, { type: 'resign' }));
  await admin.query("update public.guest_seats set expires_at=now()-interval '1 minute' where id=$1", [seat.id]);
  await expect(yes()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await admin.query("update public.guest_seats set expires_at=now()+interval '30 days' where id=$1", [seat.id]);
  const keeper = await account('keeper'); await games.claim(keeper, key);
  // Two accounts now. A guest's join is no proof that these accounts met, so neither page offers it and the server refuses.
  for (const who of [keeper, host]) expect((await games.view(who, gameId)).rematch_allowed).toBe(false);
  await expect(yes()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  expect(await rows('select 1 from public.games where rematch_game_id is not null', [])).toEqual([]);
 });

 it('starts only one more match for a guest when two people say yes at the same moment', async () => {
  const key = seatKey(), asked: Awaited<ReturnType<typeof join>>[] = [];
  for (let i = 0; i < 2; i++) {
   const made = await join(undefined, key), ended = await games.command(made.guest, made.gameId, command(made.view, { type: 'resign' }));
   asked.push({ ...made, view: await games.command(made.guest, made.gameId, command(ended, ask('offer'))) });
  }
  for (let i = 0; i < 2; i++) await join(undefined, key);
  const answers = await Promise.allSettled(asked.map(({ host, gameId, view }) => games.command(host, gameId, command(view, ask('accept')))));
  expect(answers.flatMap(answer => answer.status === 'rejected' ? [answer.reason.code] : [])).toEqual(['GUEST_GAME_LIMIT']);
  expect(await rows("select count(*)::int as n from public.game_players p join public.games g on g.id=p.game_id where p.guest_id=$1 and g.status in ('waiting','setup','playing')", [asked[0].seat.id])).toEqual([{ n: 3 }]);
 });

 it('plays four plies with the pinned engine, manual setup and the eleven-card pool, then claims the board', async () => {
  const host = await account('host'), keeper = await account('keeper'), key = seatKey();
  const created = await games.create(host, { kind: 'friend', open_link: true, colour: 'white', options: { ...DEFAULT_OPTIONS, pool: ['Q', 'R', 'B', 'N'], cards: true, kingPowers: true } });
  const id = created.game_id, joined = await games.guestJoin(sha(key), created.invite!.token);
  expect(joined.status).toBe('setup'); expect(joined.options?.cardPool).toHaveLength(11);
  const guest = { guest: (await games.guestSeat(sha(key))).id };
  for (const actor of [host, guest]) {
   const view = await games.view(actor, id);
   await games.command(actor, id, command(view, { type: 'choose', choice: { king: { king: 'Shadow', power: 'Darkness' }, order: 'RNBQKBNR' }, ready: true }));
  }
  const [row] = await rows('select setup,engine_fingerprint from public.games where id=$1', [id]);
  // The local service stamps its source worker. Compare it with the released kernel bundle from the same base.
  const release = 'e5b4924aac1cb1a1cf3251f4a206bc1c77f89e5a5261816e69f5a81f1465cfe4';
  const archive = new URL('../../engines/' + release + '.save.json', import.meta.url);
  const fingerprint = JSON.parse(await readFile(archive, 'utf8')).engine;
  expect(fingerprint).toBe('sha256:' + release);
  const oracle = await createPinnedMatch(row.setup, fingerprint);
  try {
   expect((await oracle.snapshot()).rules.beastChainMax).toBe(3);
   expect((await oracle.snapshot()).rules.promotionSet).toBe('standard');
   const promotionSet = 'standard'; // ONLINE_PROMOTION
   for (const [ply, squares] of ['e2e4', 'e7e5', 'g1f3', 'b8c6'].entries()) {
    const actor = ply % 2 ? guest : host, view = await games.view(actor, id), expected = await oracle.snapshot();
    // Ice Wall, the reach of Death Touch and the two recorded starting ranks are the only rule changes since that release.
    expect(view.rules).toEqual({ ...expected.rules, iceWallUses: 1, deathTouchReach: false, promotionSet }); expect(view.legal).toEqual(expected.legal);
    const lan = view.legal.find(move => move.replace(/[^a-h1-8]/g, '') === squares);
    expect(lan, squares).toBeDefined();
    const after = await oracle.apply({ id: 'turn-' + ply, expectedRevision: ply, lan: lan! });
    const played = await games.command(actor, id, command(view, { type: 'turn', actions: [lan] }));
    expect(played).toMatchObject({ fen: after.fen, turn: after.turn, engine_fingerprint: row.engine_fingerprint });
   }
   const before = await games.view(guest, id);
   expect(await games.claim(keeper, key)).toEqual({ games: [id] });
   const after = await games.view(keeper, id);
   expect(after).toMatchObject({ fen: before.fen, rules: before.rules, history: before.history, revision: before.revision, seat: before.seat });
   const [saved] = await rows('select state from public.games where id=$1', [id]);
   const replay = await loadMatch(saved.state);
   try { const released = await oracle.snapshot(); expect(await replay.snapshot()).toEqual({ ...released, rules: { ...released.rules, iceWallUses: 1, deathTouchReach: false, promotionSet } }); } finally { await replay.close(); }
  } finally { await oracle.close(); }
 });

 it('returns an empty transfer for a seat with no remaining game', async () => {
  const { gameId, key } = await join(), keeper = await account('keeper');
  await admin.query('delete from public.games where id=$1', [gameId]);
  expect(await Promise.all([games.claim(keeper, key), games.claim(keeper, key)])).toEqual([{ games: [] }, { games: [] }]);
 });

 it('returns the open link while the count writer is still pending', async () => {
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  const write = vi.fn(() => held);
  try {
   const host = await account('host'), service = new GameService(games.store, secret, write);
   expect((await service.create(host, { kind: 'friend', open_link: true, options: CLASSIC })).invite).toBeDefined();
   expect(write).toHaveBeenCalledWith('challenge_made', 'friend');
  } finally { release(); }
 });

 it('claims the active games in one step, then refuses the key; the same account gets the same reply', async () => {
  const key = seatKey(), first = await join(undefined, key), second = await join(undefined, key);
  const ended = await join(undefined, key);
  await games.command(ended.guest, ended.gameId, command(ended.view, { type: 'resign' }));
  const me = await account('keeper');
  const reply = await games.claim(me, key);
  // Claiming a finished guest game cannot turn it into a signed-in meeting.
  for (const [actor, other] of [[me, ended.host], [ended.host, me]]) {
   expect((await games.friends(actor, { mine: '1' })).opponents ?? []).toEqual([]);
   await expect(games.create(actor, { kind: 'friend', options: CLASSIC, recipient_id: other })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  }
  expect(reply).toEqual({ games: [first.gameId, second.gameId, ended.gameId].sort() });
  expect(await rows('select game_id,user_id,guest_id from public.game_players where seat=1 order by game_id'))
   .toEqual([first.gameId, second.gameId, ended.gameId].sort().map(game_id => ({ game_id, user_id: me, guest_id: null })));
  expect(await games.claim(me, key)).toEqual(reply);
  await expect(games.claim(await account('thief'), key)).rejects.toMatchObject({ code: 'SEAT_CLAIMED', status: 409 });
  await expect(games.guestSeat(sha(key))).rejects.toMatchObject({ code: 'SEAT_CLAIMED' });
  await expect(games.view(first.guest, first.gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  // The account plays the moved seat, and the host sees the account.
  const view = await games.view(me, first.gameId);
  expect(view.seat).toBe(1);
  const seen = (await games.view(first.host, first.gameId)).opponent!;
  expect([seen.deleted, seen.guest]).toEqual([false, undefined]);
  expect(await rows('select claimed_by from public.guest_seats where id=$1', [first.seat.id])).toEqual([{ claimed_by: me }]);
  await expect(games.claim(me, 'short')).rejects.toMatchObject({ code: 'SEAT_INVALID', status: 401 });
  await expect(games.claim(me, seatKey())).rejects.toMatchObject({ code: 'SEAT_INVALID' });
 });

 it('refuses a claim by the opponent, across a block, past the pair limit, and with no handle', async () => {
  const { host, key, seat } = await join();
  await expect(games.claim(host, key)).rejects.toMatchObject({ code: 'OWN_GAME', status: 409 });
  const blocked = await account('blocked');
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'block')", [host, blocked]);
  await expect(games.claim(blocked, key)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
  await expect(games.claim(await account('nameless', false), key)).rejects.toMatchObject({ code: 'HANDLE_NEEDED' });
  // Five live games with the host already: one more would pass the pair limit.
  const busy = await account('busy');
  for (let i = 0; i < 5; i++) { const made = await link(host); await games.join(busy, made.token); }
  await expect(games.claim(busy, key)).rejects.toMatchObject({ code: 'FRIEND_GAME_LIMIT', status: 409 });
  expect(await rows('select claimed_at from public.guest_seats where id=$1', [seat.id])).toEqual([{ claimed_at: null }]);
 });

 it('cleans seat rows 30 days after the last use when they hold no active game', async () => {
  const active = await join(), done = await join(), idle = await join();
  await games.command(done.guest, done.gameId, command(done.view, { type: 'resign' }));
  await games.command(idle.guest, idle.gameId, command(idle.view, { type: 'resign' }));
  await admin.query("update public.guest_seats set expires_at=now()-interval '1 day',last_used_at=now()-interval '31 days' where id=any($1)", [[active.seat.id, done.seat.id]]);
  expect((await cleanup(games, new Date())).guests).toBe(1);
  expect((await rows('select id from public.guest_seats order by id')).map(r => r.id)).toEqual([active.seat.id, idle.seat.id].sort());
  // The ended game keeps its moves; its guest seat now has no player.
  expect(await rows('select user_id,guest_id from public.game_players where game_id=$1 and seat=1', [done.gameId])).toEqual([{ user_id: null, guest_id: null }]);
  expect((await games.view(done.host, done.gameId)).opponent).toMatchObject({ deleted: true });
  // The role cannot delete a live seat.
  expect((await runtime.query('delete from public.guest_seats where id=$1', [idle.seat.id])).rowCount).toBe(0);
 });

 it('counts the loop steps only with the counts switch, within the hourly budget, with no seat or game data', async () => {
  await join(); await flushCounts();
  expect(await rows('select * from public.funnel_counts')).toEqual([]);
  await switches(true, true);
  const { host, gameId, guest, key } = await join();
  const hostView = await games.view(host, gameId);
  const moved = await games.command(host, gameId, command(hostView, { type: 'turn', actions: [plain(hostView)] }));
  const mine = await games.view(guest, gameId);
  const next = await games.command(guest, gameId, command(mine, { type: 'turn', actions: [plain(mine)] }));
  expect(moved.revision).toBeLessThan(next.revision);
  await games.claim(await account('counted'), key); await flushCounts();
  expect(await rows('select event,source,detail,count::int from public.funnel_counts order by event')).toEqual([
   { event: 'challenge_made', source: 'friend', detail: '', count: 1 },
   { event: 'first_move', source: 'friend', detail: '', count: 1 },
   { event: 'guest_made', source: 'friend', detail: '', count: 1 },
   { event: 'guest_upgraded', source: 'friend', detail: '', count: 1 },
  ]);
  expect(Object.keys((await rows('select * from public.funnel_counts'))[0]).sort()).toEqual(['count', 'day', 'detail', 'event', 'source']);
  // A rotated code for the same link is no new challenge.
  const again = await link(host);
  await games.invite(host, again.gameId, {}); await flushCounts();
  expect(await rows("select count::int from public.funnel_counts where event='challenge_made'")).toEqual([{ count: 2 }]);
  // A spent budget drops the count; the caller still succeeds.
  await admin.query("update public.funnel_budget set count=20000");
  const write = createFunnelWriter(runtime);
  await write('land', 'friend');
  await link(host); await flushCounts();
  expect(await rows("select count::int from public.funnel_counts where event in ('land','challenge_made') order by event")).toEqual([{ count: 2 }]);
  await admin.query("update public.funnel_budget set hour=hour-interval '1 hour'");
  await write('land', 'friend', 'x-1');
  await write('land', 'bad' as never);
  await write('land', 'friend', 'Bad Detail');
  expect(await rows("select source,detail,count::int from public.funnel_counts where event='land'")).toEqual([{ source: 'friend', detail: 'x-1', count: 1 }]);
 });

 it('lists at most 20 games of a guest seat, the active games first', async () => {
  const key = seatKey(), ended: string[] = [];
  for (let i = 0; i < 21; i++) {
   const { gameId } = await join(undefined, key);
   await admin.query("update public.games set status='aborted',end_reason='abort' where id=$1", [gameId]);
   ended.push(gameId);
  }
  const live = await join(undefined, key);
  // The ended games are newer than the active one: the order puts the active game first all the same.
  await admin.query("update public.games set updated_at=statement_timestamp()+interval '1 hour' where id=any($1::uuid[])", [ended]);
  const listed = (await games.guest(live.seat)).games;
  expect(listed).toHaveLength(20);
  expect(listed[0]).toBe(live.gameId);
  expect(new Set(listed).size).toBe(20);
 });

 it('makes names in the handle format', () => {
  for (let i = 0; i < 200; i++) expect(guestName()).toMatch(/^[a-z]{3,6}-[a-z]{3,6}-[a-z2-9]{4}$/);
 });
});
