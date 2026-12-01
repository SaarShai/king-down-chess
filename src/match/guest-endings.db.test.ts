/** How a game with a guest seat ends (docs/specs/guest-friend-links, Rules): checkmate, resignation, a missed deadline
 * through the sweep and through a claim, a draw, an abort, a setup that runs out, the sender's account deletion and a
 * deleted seat row. No ending writes a rating, badge or history row for the guest or fails on a foreign key, and the
 * account side gets what a casual game between two accounts gives. The services run as a copy of the reviewed runtime
 * role. The file has its own database copy (the name with "_guestendings" before "_test"). */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { runDeletions } from '../online/jobs';
import type { View } from './protocol';
import { GameService, type Actor } from './service';
import { DEFAULT_OPTIONS } from './setup';
import { PostgresMatchStore } from './store';

vi.setConfig({ testTimeout: 90_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const secret = 'local-test-invitation-secret-32-characters';
const seatKey = () => randomBytes(32).toString('base64url');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
/** The legal move with these squares, for example "f2f3". */
const move = (view: View, squares: string) => view.legal.find(lan => lan.replace(/[^a-h1-8]/g, '') === squares) ?? `missing ${squares} in ${view.legal.join(' ')}`;
const command = (view: View, action: object) => ({ command_id: randomUUID(), expected_revision: view.revision, action });

suite('games with a guest seat end safely on PostgreSQL (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, games: GameService;
 const role = `guest_end_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 async function account(name: string): Promise<string> {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, `${name}-${id.slice(0, 6)}`]);
  return id;
 }
 /** A game on an open link: the host is White; Black is a guest, or the account `joiner`. */
 async function game(options = CLASSIC, joiner?: string) {
  const host = await account('host');
  const made = await games.create(host, { kind: 'friend', options, open_link: true });
  if (joiner) { await games.join(joiner, made.invite!.token); return { host, gameId: made.game_id, black: joiner as Actor, guestId: undefined }; }
  const key = seatKey();
  await games.guestJoin(sha(key), made.invite!.token);
  const seat = await games.guestSeat(sha(key));
  return { host, gameId: made.game_id, black: { guest: seat.id } as Actor, guestId: seat.id, key };
 }
 async function play(gameId: string, who: Actor, squares: string): Promise<View> {
  const view = await games.view(who, gameId);
  return games.command(who, gameId, command(view, { type: 'turn', actions: [move(view, squares)] }));
 }
 /** The rows a finished game gives one account; the game ID is left out, so two games compare. */
 async function accountRows(user: string, gameId: string) {
  return {
   badges: (await rows('select badge from public.player_badges where user_id=$1 and game_id=$2 order by badge', [user, gameId])).map(r => r.badge),
   history: (await rows('select count(*)::int as n from public.rating_history where user_id=$1 and game_id=$2', [user, gameId]))[0].n,
   rating: (await rows('select rating,rd,volatility,last_game_at is not null as played from public.player_ratings where user_id=$1', [user]))[0] ?? null,
   record: (await games.record(user)).totals,
  };
 }
 /** No row of any results table names the guest seat. */
 async function noGuestRows(guestId: string) {
  for (const table of ['player_ratings', 'rating_history', 'player_badges'])
   expect([table, (await rows(`select count(*)::int as n from public.${table} where user_id=$1`, [guestId]))[0].n]).toEqual([table, 0]);
  expect(await rows('select count(*)::int as n from public.game_commands where actor_id=$1', [guestId])).toEqual([{ n: 0 }]);
 }

 beforeAll(async () => {
  own = await ownTestDatabase('guestendings');
  admin = new pg.Pool({ connectionString: own.href, max: 3 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const url = new URL(own.href); url.username = role; url.password = password;
  runtime = new pg.Pool({ connectionString: url.href, max: 4 });
  games = new GameService(new PostgresMatchStore(runtime), secret);
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from public.account_deletions; delete from public.plugin_tool_tries; delete from auth.users');
  await admin.query('update public.guest_access set join_enabled=true,counts_enabled=false');
 });
 afterAll(async () => {
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('ends by the guest\'s checkmate: the host gets the rows of a casual loss to an account, the guest none', async () => {
  const withGuest = await game(), withAccount = await game(CLASSIC, await account('black'));
  for (const g of [withGuest, withAccount]) {
   await play(g.gameId, g.host, 'f2f3'); await play(g.gameId, g.black, 'e7e5'); await play(g.gameId, g.host, 'g2g4');
   expect(await play(g.gameId, g.black, 'd8h4')).toMatchObject({ status: 'finished', result: { winner: 1, reason: 'checkmate' } });
  }
  expect(await accountRows(withGuest.host, withGuest.gameId)).toEqual(await accountRows(withAccount.host, withAccount.gameId));
  await noGuestRows(withGuest.guestId!);
  const guestView = await games.view(withGuest.black, withGuest.gameId);
  expect(guestView.outcome).toEqual({ rating_before: null, rating: null, provisional: true, badges: [] });
  expect((await games.history(withGuest.host)).games[0]).toMatchObject({ game_id: withGuest.gameId, result: 'lost', reason: 'checkmate', opponent: { deleted: false, computer: false, guest: true } });
  // An account opponent's history row has no guest field, as on main.
  expect((await games.history(withAccount.host)).games[0].opponent).not.toHaveProperty('guest');
 });

 it('ends by the host\'s resignation and by the guest\'s, with the same account rows as an account game', async () => {
  for (const resigner of ['host', 'black'] as const) {
   const withGuest = await game(), withAccount = await game(CLASSIC, await account('black'));
   for (const g of [withGuest, withAccount]) {
    await play(g.gameId, g.host, 'e2e4');
    const view = await games.view(g[resigner], g.gameId);
    expect(await games.command(g[resigner], g.gameId, command(view, { type: 'resign' }))).toMatchObject({ status: 'finished', result: { reason: 'resignation' } });
   }
   expect([resigner, await accountRows(withGuest.host, withGuest.gameId)]).toEqual([resigner, await accountRows(withAccount.host, withAccount.gameId)]);
   await noGuestRows(withGuest.guestId!);
  }
 });

 it('ends on a missed deadline through the sweep and through the guest\'s claim; a missed first turn aborts', async () => {
  // The guest misses a move: the sweep gives the host the win.
  const swept = await game();
  await play(swept.gameId, swept.host, 'e2e4'); await play(swept.gameId, swept.black, 'e7e5'); await play(swept.gameId, swept.host, 'd2d4');
  await admin.query("update public.games set deadline_at=now()-interval '1 second' where id=$1", [swept.gameId]);
  expect(await games.sweep()).toBe(1);
  expect(await games.view(swept.host, swept.gameId)).toMatchObject({ status: 'finished', result: { winner: 0, reason: 'timeout' } });
  expect((await games.record(swept.host)).totals).toMatchObject({ played: 1, won: 1 });
  await noGuestRows(swept.guestId!);
  // The host misses a move: the guest claims the win.
  const claimed = await game();
  await play(claimed.gameId, claimed.host, 'e2e4'); await play(claimed.gameId, claimed.black, 'e7e5');
  await admin.query("update public.games set deadline_at=now()-interval '1 second' where id=$1", [claimed.gameId]);
  const mine = await games.view(claimed.black, claimed.gameId);
  expect(await games.command(claimed.black, claimed.gameId, command(mine, { type: 'claim', reason: 'timeout' }))).toMatchObject({ status: 'finished', result: { winner: 1, reason: 'timeout' } });
  expect((await games.record(claimed.host)).totals).toMatchObject({ played: 1, lost: 1 });
  await noGuestRows(claimed.guestId!);
  // No first turn: the game ends with no result and no record.
  const late = await game();
  await admin.query("update public.games set deadline_at=now()-interval '1 second' where id=$1", [late.gameId]);
  expect(await games.sweep()).toBe(1);
  expect(await games.view(late.black, late.gameId)).toMatchObject({ status: 'aborted', result: { winner: null, reason: 'no_start' } });
  expect((await games.record(late.host)).totals.played).toBe(0);
 });

 it('ends by a draw that the guest offers and by an abort from either side', async () => {
  const drawn = await game();
  await play(drawn.gameId, drawn.host, 'e2e4');
  const offered = await games.command(drawn.black, drawn.gameId, command(await games.view(drawn.black, drawn.gameId), { type: 'draw', choice: 'offer' }));
  expect(offered.draw_offer).toBe(1);
  expect(await games.command(drawn.host, drawn.gameId, command(await games.view(drawn.host, drawn.gameId), { type: 'draw', choice: 'accept' }))).toMatchObject({ status: 'finished', result: { winner: null } });
  await noGuestRows(drawn.guestId!);
  for (const side of ['black', 'host'] as const) {
   const aborted = await game();
   const view = await games.view(aborted[side], aborted.gameId);
   expect(await games.command(aborted[side], aborted.gameId, command(view, { type: 'abort' }))).toMatchObject({ status: 'aborted' });
   expect([side, (await games.record(aborted.host)).totals.played]).toEqual([side, 0]);
   await noGuestRows(aborted.guestId!);
  }
 });

 it('runs a setup with a guest: choose and ready, an abort in setup, and a setup that runs out', async () => {
  const set = await game(DEFAULT_OPTIONS);
  const mine = await games.view(set.black, set.gameId);
  expect(mine.status).toBe('setup');
  const army = (await rows('select draw from public.games where id=$1', [set.gameId]))[0].draw as string;
  const ready = await games.command(set.black, set.gameId, command(mine, { type: 'choose', choice: mine.choices?.[1] ?? { king: { king: 'Shadow', power: 'Darkness' }, order: army }, ready: true }));
  expect(ready).toMatchObject({ status: 'setup' });
  expect(ready.ready?.[1]).toBe(true);
  // The host still sees no choice of the guest before both are ready.
  expect((await games.view(set.host, set.gameId)).choices?.[1]).toBeNull();
  const quit = await game(DEFAULT_OPTIONS);
  expect(await games.command(quit.black, quit.gameId, command(await games.view(quit.black, quit.gameId), { type: 'abort' }))).toMatchObject({ status: 'aborted' });
  const slow = await game(DEFAULT_OPTIONS);
  await admin.query("update public.games set setup_deadline_at=now()-interval '1 second' where id=$1", [slow.gameId]);
  expect(await games.sweep()).toBe(1);
  expect(await games.view(slow.black, slow.gameId)).toMatchObject({ status: 'aborted', result: { winner: null, reason: 'no_start' } });
  for (const g of [set, quit, slow]) await noGuestRows(g.guestId!);
 });

 it('rates a claimed game as a casual game between two accounts', async () => {
  const withGuest = await game(), keeper = await account('keeper'), withAccount = await game(CLASSIC, await account('black'));
  await play(withGuest.gameId, withGuest.host, 'f2f3');
  expect(await games.claim(keeper, withGuest.key!)).toEqual({ games: [withGuest.gameId] });
  await play(withGuest.gameId, keeper, 'e7e5'); await play(withGuest.gameId, withGuest.host, 'g2g4');
  expect(await play(withGuest.gameId, keeper, 'd8h4')).toMatchObject({ status: 'finished', result: { winner: 1, reason: 'checkmate' } });
  await play(withAccount.gameId, withAccount.host, 'f2f3'); await play(withAccount.gameId, withAccount.black, 'e7e5'); await play(withAccount.gameId, withAccount.host, 'g2g4');
  await play(withAccount.gameId, withAccount.black, 'd8h4');
  expect(await rows('select rating_policy from public.games where id=$1', [withGuest.gameId])).toEqual([{ rating_policy: 'casual' }]);
  expect(await accountRows(keeper, withGuest.gameId)).toEqual(await accountRows(withAccount.black as string, withAccount.gameId));
  expect(await accountRows(withGuest.host, withGuest.gameId)).toEqual(await accountRows(withAccount.host, withAccount.gameId));
 });

 it('ends the game of a deleted sender: the guest wins and sees a deleted opponent', async () => {
  const playing = await game(), setup = await game(DEFAULT_OPTIONS);
  await play(playing.gameId, playing.host, 'e2e4');
  await admin.query("insert into public.account_deletions(user_id,requested_at,run_after) values($1,now()-interval '8 days',now()-interval '1 minute'),($2,now()-interval '8 days',now()-interval '1 minute')", [playing.host, setup.host]);
  expect(await runDeletions(games)).toBe(2);
  expect(await rows('select id from auth.users where id=any($1)', [[playing.host, setup.host]])).toEqual([]);
  const seen = await games.view(playing.black, playing.gameId);
  expect(seen).toMatchObject({ status: 'finished', result: { winner: 1, reason: 'resignation' }, opponent: { deleted: true, handle: null } });
  expect(seen.opponent?.guest).toBeUndefined();
  expect(await games.view(setup.black, setup.gameId)).toMatchObject({ status: 'aborted', opponent: { deleted: true } });
  expect((await games.guest({ id: playing.guestId!, name: 'x' })).games).toEqual([playing.gameId]);
  await expect(games.command(playing.black, playing.gameId, command(seen, { type: 'resign' }))).rejects.toMatchObject({ code: 'MATCH_TERMINAL' });
  await noGuestRows(playing.guestId!);
  // The guest seat stays live and can join the next link.
  const next = await account('next'), made = await games.create(next, { kind: 'friend', options: CLASSIC, open_link: true });
  expect(await games.guestJoin(sha(playing.key!), made.invite!.token)).toMatchObject({ status: 'playing' });
 });

 it('keeps an active game playable for the host when the guest seat row is deleted', async () => {
  const g = await game();
  await play(g.gameId, g.host, 'e2e4');
  await admin.query('delete from public.guest_seats where id=$1', [g.guestId]);
  expect(await rows('select user_id,guest_id from public.game_players where game_id=$1 and seat=1', [g.gameId])).toEqual([{ user_id: null, guest_id: null }]);
  await expect(games.guestSeat(sha(g.key!))).rejects.toMatchObject({ code: 'SEAT_INVALID' });
  await expect(games.view(g.black, g.gameId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  const hostView = await games.view(g.host, g.gameId);
  expect(hostView.opponent).toMatchObject({ deleted: true });
  expect((await games.inbox(g.host))[0].opponent).toMatchObject({ deleted: true });
  expect(await games.command(g.host, g.gameId, command(hostView, { type: 'resign' }))).toMatchObject({ status: 'finished' });
  expect((await games.history(g.host)).games[0]).toMatchObject({ result: 'lost', opponent: { deleted: true } });
 });
});
