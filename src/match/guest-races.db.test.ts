/** Races on guest seats (docs/specs/guest-friend-links, "Checks to add"): two browsers on one link, one key on many
 * links, two accounts on one claim, a claim against a turn or a join. Two service instances on two pools of the
 * reviewed runtime role run each race many times. Each loser gets a typed refusal, never a server error, and the rows
 * stay consistent. The file has its own database copy (the name with "_guestraces" before "_test"). */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import type { View } from './protocol';
import { GameService, MatchServiceError } from './service';
import { DEFAULT_OPTIONS } from './setup';
import { PostgresMatchStore } from './store';

vi.setConfig({ testTimeout: 180_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const secret = 'local-test-invitation-secret-32-characters';
const ROUNDS = 12;
const seatKey = () => randomBytes(32).toString('base64url');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const plain = (view: View) => view.legal.find(lan => !lan.includes('!'))!;
/** Starts `run` after `ms`: a race spreads its start times over the rounds, so both orders happen. */
const later = <T>(ms: number, run: () => Promise<T>): Promise<T> => new Promise(done => setTimeout(done, ms)).then(run);
const command = (view: View, action: object) => ({ command_id: randomUUID(), expected_revision: view.revision, action });
/** The refusals of a race: each one a typed service error, as `code`. A server error shows its message. */
function codes(results: PromiseSettledResult<unknown>[]): string[] {
 return results.flatMap(result => result.status === 'fulfilled' ? [] : [result.reason instanceof MatchServiceError ? result.reason.code : `SERVER ${String(result.reason?.message ?? result.reason)}`]).sort();
}

suite('guest seat races on PostgreSQL (runtime role, two instances)', () => {
 let own: URL, admin: pg.Pool, pools: pg.Pool[], services: GameService[];
 const role = `guest_race_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const service = (i: number) => services[i % services.length];
 /** Which side won each round of a race: printed, so a run shows whether both orders happened. */
 const orders: string[] = [];
 const report = (race: string) => { const seen: Record<string, number> = {}; for (const o of orders.splice(0)) seen[o] = (seen[o] ?? 0) + 1; process.stdout.write(`${race}: ${JSON.stringify(seen)}\n`); };
 async function account(name: string): Promise<string> {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, `${name}-${id.slice(0, 6)}`]);
  return id;
 }
 async function link(host?: string) {
  host ??= await account('host');
  const made = await services[0].create(host, { kind: 'friend', options: CLASSIC, open_link: true });
  return { host, gameId: made.game_id, token: made.invite!.token };
 }
 async function seated(key = seatKey()) {
  const made = await link();
  const view = await services[0].guestJoin(sha(key), made.token), seat = await services[0].guestSeat(sha(key));
  return { ...made, key, view, seat, guest: { guest: seat.id } };
 }
 /** The game rows that must agree: both seats, the invitation and the join log. */
 const gameRows = (gameId: string) => rows(`select (select json_agg(json_build_object('seat',seat,'user_id',user_id,'guest_id',guest_id) order by seat) from public.game_players where game_id=$1) as players,
  (select json_agg(json_build_object('state',state,'used_by_guest',used_by_guest)) from public.game_invites where game_id=$1) as invites,
  (select count(*)::int from public.game_commands where game_id=$1 and kind='join') as joins, (select status from public.games where id=$1) as status`, [gameId]).then(r => r[0]);

 beforeAll(async () => {
  own = await ownTestDatabase('guestraces');
  admin = new pg.Pool({ connectionString: own.href, max: 3 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const url = new URL(own.href); url.username = role; url.password = password;
  pools = [new pg.Pool({ connectionString: url.href, max: 6 }), new pg.Pool({ connectionString: url.href, max: 6 })];
  services = pools.map(pool => new GameService(new PostgresMatchStore(pool), secret));
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from public.plugin_tool_tries; delete from auth.users');
  await admin.query('update public.guest_access set join_enabled=true,counts_enabled=false');
 });
 afterAll(async () => {
  for (const pool of pools ?? []) await pool.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('rejects a join that passed admission before the operator closed it', async () => {
  const open = await link(), store = services[0].store;
  const original = store.lockAccounts.bind(store);
  const lock = vi.spyOn(store, 'lockAccounts').mockImplementationOnce(async (client, ids) => {
   await original(client, ids);
   await admin.query('update public.guest_access set join_enabled=false');
  });
  try {
   await expect(services[0].guestJoin(sha(seatKey()), open.token)).rejects.toMatchObject({ code: 'GUEST_OFF' });
   expect((await gameRows(open.gameId)).joins).toBe(0);
   expect(await rows('select id from public.guest_seats')).toEqual([]);
  } finally { lock.mockRestore(); }
 });

 it('seats exactly one of four keys that open one link at the same time, each round', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const { gameId, token } = await link(), keys = [seatKey(), seatKey(), seatKey(), seatKey()];
   const results = await Promise.allSettled(keys.map((key, i) => service(i).guestJoin(sha(key), token)));
   const won = results.flatMap((result, i) => result.status === 'fulfilled' ? [i] : []);
   expect([round, won.length, codes(results)]).toEqual([round, 1, ['INVITE_UNAVAILABLE', 'INVITE_UNAVAILABLE', 'INVITE_UNAVAILABLE']]);
   const seats = await rows('select id,token_hash from public.guest_seats where token_hash=any($1)', [keys.map(sha)]);
   expect([round, seats.map(s => s.token_hash)]).toEqual([round, [sha(keys[won[0]])]]);
   expect(await gameRows(gameId)).toEqual({ players: [{ seat: 0, user_id: expect.any(String), guest_id: null }, { seat: 1, user_id: null, guest_id: seats[0].id }],
    invites: [{ state: 'accepted', used_by_guest: seats[0].id }], joins: 1, status: 'playing' });
  }
 });

 it('gives one key the same seat when it sends one join twice at once, and keeps one row for one key on four links at once', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const key = seatKey(), { gameId, token } = await link();
   const twice = await Promise.allSettled([services[0].guestJoin(sha(key), token), services[1].guestJoin(sha(key), token)]);
   expect([round, codes(twice)]).toEqual([round, []]);
   const [a, b] = twice.map(result => (result as PromiseFulfilledResult<View>).value);
   expect([a.game_id, a.seat, a.revision]).toEqual([gameId, 1, b.revision]);
   expect(await rows('select count(*)::int as n from public.guest_seats where token_hash=$1', [sha(key)])).toEqual([{ n: 1 }]);
   expect((await gameRows(gameId)).joins).toBe(1);
  }
  // A new key on four links at once: one seat row, three games (the limit), one GUEST_GAME_LIMIT; no unique-key error.
  for (let round = 0; round < ROUNDS / 2; round++) {
   const key = seatKey(), links = await Promise.all([link(), link(), link(), link()]);
   const results = await Promise.allSettled(links.map((made, i) => service(i).guestJoin(sha(key), made.token)));
   expect([round, codes(results)]).toEqual([round, ['GUEST_GAME_LIMIT']]);
   const [seat] = await rows('select id from public.guest_seats where token_hash=$1', [sha(key)]);
   expect(await rows('select count(*)::int as n from public.game_players where guest_id=$1', [seat.id])).toEqual([{ n: 3 }]);
   const refused = links[results.findIndex(result => result.status === 'rejected')];
   expect(await gameRows(refused.gameId)).toMatchObject({ players: [{ seat: 0, guest_id: null }, { seat: 1, user_id: null, guest_id: null }], invites: [{ state: 'open', used_by_guest: null }], joins: 0, status: 'waiting' });
  }
 });

 it('lets exactly one of two accounts claim one key at the same time, each round', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const guest = await seated(), first = await account('first'), second = await account('second');
   const results = await Promise.allSettled([services[0].claim(first, guest.key), services[1].claim(second, guest.key)]);
   expect([round, codes(results)]).toEqual([round, ['SEAT_CLAIMED']]);
   const winner = results[0].status === 'fulfilled' ? first : second;
   expect((results.find(result => result.status === 'fulfilled') as PromiseFulfilledResult<unknown>).value).toEqual({ games: [guest.gameId] });
   expect(await rows('select claimed_by from public.guest_seats where id=$1', [guest.seat.id])).toEqual([{ claimed_by: winner }]);
   expect((await gameRows(guest.gameId)).players).toEqual([{ seat: 0, user_id: guest.host, guest_id: null }, { seat: 1, user_id: winner, guest_id: null }]);
   await expect(services[0].guestSeat(sha(guest.key))).rejects.toMatchObject({ code: 'SEAT_CLAIMED' });
  }
 });

 it('gives the same reply to one account that claims one key twice at once', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const key = seatKey(), first = await seated(key), second = await seated(key), me = await account('me');
   const results = await Promise.allSettled([services[0].claim(me, key), services[1].claim(me, key)]);
   expect([round, codes(results)]).toEqual([round, []]);
   const replies = results.map(result => (result as PromiseFulfilledResult<unknown>).value);
   expect(replies[0]).toEqual({ games: [first.gameId, second.gameId].sort() });
   expect(replies[1]).toEqual(replies[0]);
   expect(await rows('select count(*)::int as n from public.game_players where user_id=$1 and seat=1', [me])).toEqual([{ n: 2 }]);
  }
 });

 it('loses no turn when the guest moves while a claim runs; the account\'s resend of the same command gets one turn', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const guest = await seated(), me = await account('me');
   const hostView = await services[0].view(guest.host, guest.gameId);
   await services[0].command(guest.host, guest.gameId, command(hostView, { type: 'turn', actions: [plain(hostView)] }));
   const mine = await services[0].view(guest.guest, guest.gameId), sent = command(mine, { type: 'turn', actions: [plain(mine)] });
   const results = await Promise.allSettled([services[0].command(guest.guest, guest.gameId, sent), later(round * 15, () => services[1].claim(me, guest.key))]);
   // The claim always wins its seat; the turn either lands before it or is refused because the seat moved.
   expect([round, codes(results).filter(code => code !== 'FORBIDDEN')]).toEqual([round, []]);
   orders.push(codes(results).includes('FORBIDDEN') ? 'claim first' : 'turn first');
   expect(await rows('select claimed_by from public.guest_seats where id=$1', [guest.seat.id])).toEqual([{ claimed_by: me }]);
   const resent = await services[1].command(me, guest.gameId, sent);
   if (round === ROUNDS - 1) report('claim against turn');
   expect([round, resent.seat, resent.turn]).toEqual([round, 1, 0]);
   expect(await rows('select count(*)::int as n,min(seat) as seat from public.game_commands where game_id=$1 and command_id=$2', [guest.gameId, sent.command_id])).toEqual([{ n: 1, seat: 1 }]);
   expect(await rows('select revision from public.games where id=$1', [guest.gameId])).toEqual([{ revision: mine.revision + 1 }]);
   // A resend with other input is a conflict, whoever sent the first.
   await expect(services[0].command(me, guest.gameId, { ...sent, action: { type: 'resign' } })).rejects.toMatchObject({ code: 'COMMAND_CONFLICT' });
  }
 });

 it('leaves no active game on a claimed seat when a join and a claim of one key race', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const guest = await seated(), me = await account('me'), next = await link();
   const results = await Promise.allSettled([later(round * 40, () => services[round % 2].claim(me, guest.key)), services[1 - round % 2].guestJoin(sha(guest.key), next.token)]);
   // A join that lands first gives the claim a new opponent: the claim asks for a retry (UNAVAILABLE), and the retry moves both games.
   expect([round, codes(results).every(code => ['SEAT_CLAIMED', 'UNAVAILABLE'].includes(code))]).toEqual([round, true]);
   orders.push(results[1].status === 'rejected' ? 'claim first' : results[0].status === 'rejected' ? 'join first, claim retried' : 'join first');
   if (round === ROUNDS - 1) report('claim against join');
   if (results[0].status === 'rejected') expect(await services[0].claim(me, guest.key)).toEqual({ games: [guest.gameId, next.gameId].sort() });
   expect(await rows(`select g.id from public.game_players p join public.games g on g.id=p.game_id join public.guest_seats s on s.id=p.guest_id
    where s.claimed_at is not null and g.status in ('waiting','setup','playing')`)).toEqual([]);
   expect((await gameRows(guest.gameId)).players[1]).toEqual({ seat: 1, user_id: me, guest_id: null });
   const nextRows = await gameRows(next.gameId);
   expect([round, nextRows.players[1].user_id === me || nextRows.status === 'waiting']).toEqual([round, true]);
  }
 });

 it('keeps the finished board when a resign and a claim race', async () => {
  for (let round = 0; round < ROUNDS; round++) {
   const guest = await seated(), me = await account('me');
   const hostView = await services[0].view(guest.host, guest.gameId);
   const results = await Promise.allSettled([later(round % 2 ? 0 : round * 4, () => services[round % 2].claim(me, guest.key)),
    later(round % 2 ? round : 0, () => services[1 - round % 2].command(guest.host, guest.gameId, command(hostView, { type: 'resign' })))]);
   expect([round, codes(results)]).toEqual([round, []]);
   const after = await gameRows(guest.gameId), claimed = (results[0] as PromiseFulfilledResult<{ games: string[] }>).value.games;
   expect(claimed).toEqual([guest.gameId]);
   expect(after.status).toBe('finished');
   expect(after.players[1]).toMatchObject({ user_id: me, guest_id: null });
   expect(await rows('select count(*)::int as n from public.rating_history where game_id=$1', [guest.gameId])).toEqual([{ n: 0 }]);
  }
 });
});
