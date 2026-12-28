/** A friend game keeps the sender's king from the invite, so the friend starts it alone. A disposable local database;
 * the service runs as a copy of the reviewed runtime role, so a missing grant or policy fails here. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import type { View } from './protocol';
import { MATCH_PARTS } from './parts';
import { GameService, type Actor } from './service';
import { DEFAULT_OPTIONS, type Options } from './setup';
import { PostgresMatchStore } from './store';

vi.setConfig({ testTimeout: 60_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
// No card has the name of the sender's power: `expectHidden` looks for that name in the whole reply.
const POWERS: Options = { ...DEFAULT_OPTIONS, arrangement: false, kingPowers: true, cardPool: ['Flight', 'March', 'Leap', 'Salvation'] };
const KING = { king: 'Flame', power: 'Haste' } as const, FRIEND_KING = { king: 'Mud', power: 'March' } as const;
const DAY = 86_400_000;
const command = (view: View, action: object) => ({ command_id: randomUUID(), expected_revision: view.revision, action });
const expectHidden = (reply: unknown) => {
 const text = JSON.stringify(reply, (key, value) => key === 'setup_admission' ? undefined : value);
 for (const secret of [KING.king, KING.power]) expect(text).not.toContain(secret);
};

suite('the sender\'s king in a friend invite', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, games: GameService, host: string, friend: string, handle: string;
 const role = `sender_king_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const send = (input: object = { open_link: true }, id = randomUUID()) => games.create(host, { kind: 'friend', colour: 'black', options: POWERS, king: KING, ...input }, id);
 /** The one call of a page that confirms its seat. */
 const confirm = (who: Actor, view: View, king: object | null = FRIEND_KING) => games.command(who, view.game_id, command(view, { type: 'choose', choice: { king, order: view.draw }, ready: true }));
 beforeAll(async () => {
  own = await ownTestDatabase('senderking');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const password = randomUUID(), grants = await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8');
  await withRoleLock(own.href, () => admin.query(`${grants.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`));
  const login = new URL(own.href); login.username = role; login.password = password;
  runtime = new pg.Pool({ connectionString: login.href, max: 4 });
  games = new GameService(new PostgresMatchStore(runtime), 'local-test-invitation-secret-32-characters', undefined, { ...MATCH_PARTS, kingWithInvite: true });
  await admin.query('update public.guest_access set join_enabled=true');
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games; delete from public.guest_seats; delete from auth.users');
  host = randomUUID(); friend = randomUUID(); handle = `friend-${friend.slice(0, 6)}`;
  for (const [id, name] of [[host, `host-${host.slice(0, 6)}`], [friend, handle]]) {
   await admin.query('insert into auth.users(id) values($1)', [id]);
   await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, name]);
  }
 });
 afterAll(async () => {
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('takes no king with an invitation while that part is off', async () => {
  expect(MATCH_PARTS.kingWithInvite).toBe(false);
  const today = new GameService(games.store, 'local-test-invitation-secret-32-characters');
  await expect(today.create(host, { kind: 'friend', colour: 'black', options: POWERS, open_link: true, king: KING }, randomUUID())).rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
  expect(await rows('select 1 from public.games')).toEqual([]);
  expect(await today.create(host, { kind: 'friend', colour: 'black', options: POWERS, open_link: true }, randomUUID())).toMatchObject({ status: 'waiting', ready: [false, false] });
 });
 it.each(['link', 'code', 'name', 'guest'] as const)('starts when the friend confirms, with no call from the sender: %s', async way => {
  if (way === 'name') await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'follow'),($2,$1,'follow')", [host, friend]);
  const sent = await send(way === 'name' ? { recipient_handle: handle } : { open_link: true });
  expect(sent).toMatchObject({ status: 'waiting', seat: 1, action: 'waiting', ready: [false, true], opponent: null });
  expect(sent.choices).toEqual([null, { king: KING, order: sent.draw }]);
  const { token, code, invite_id } = sent.invite!, key = way === 'code' ? code : way === 'name' ? { invite_id } : token;
  // Nothing before the match starts names the sender's king. The invite waits for two days.
  if (way !== 'guest') expectHidden([await games.preview(friend, key), await games.invitations(friend), await games.inbox(friend)]);
  await admin.query("update public.games set created_at=created_at-interval '2 days' where id=$1", [sent.game_id]);
  const seat = createHash('sha256').update(randomBytes(32).toString('base64url')).digest('hex');
  const joined = way === 'guest' ? await games.guestJoin(seat, token) : await games.join(friend, key);
  const who: Actor = way === 'guest' ? { guest: (await games.guestSeat(seat)).id } : friend;
  // Black's page waits for a White that is not ready, and the page of a ready seat sends nothing: both read `ready`.
  expect(joined).toMatchObject({ status: 'setup', seat: 0, action: 'ready', ready: [false, true] });
  expect(joined.choices![1]).toBeNull();
  expectHidden([joined, await games.view(who, sent.game_id), await games.view(who, sent.game_id, 0)]);
  if (way !== 'guest') expectHidden([await games.join(friend, key), await games.inbox(friend), await games.invitations(friend)]);
  // The first turn has its whole time, from the start of the match and not from the join.
  await admin.query("update public.games set setup_deadline_at=setup_deadline_at-interval '1 day' where id=$1", [sent.game_id]);
  const from = Date.now(), started = await confirm(who, joined), to = Date.now();
  expect(started).toMatchObject({ status: 'playing', seat: 0, turn: 0, action: 'ready', kings: [FRIEND_KING, KING] });
  expect(started.legal.length).toBeGreaterThan(0);
  expect(Date.parse(started.deadline_at!)).toBeGreaterThanOrEqual(from + 3 * DAY);
  expect(Date.parse(started.deadline_at!)).toBeLessThanOrEqual(to + 3 * DAY);
  expect(await rows('select deadline_kind,setup_deadline_at from public.games where id=$1', [sent.game_id])).toEqual([{ deadline_kind: 'first_turn', setup_deadline_at: null }]);
  expect(await rows('select kind,seat from public.game_commands where game_id=$1 order by seq', [sent.game_id])).toEqual([{ kind: 'start', seat: 1 }, { kind: 'join', seat: 0 }, { kind: 'choose', seat: 0 }]);
  expect(await games.view(host, sent.game_id)).toMatchObject({ status: 'playing', seat: 1, action: 'waiting', legal: [], kings: [FRIEND_KING, KING] });
 });

 it('gives a sender with White the first turn, timed from the friend\'s Ready', async () => {
  const sent = await send({ open_link: true, colour: 'white' }), joined = await games.join(friend, sent.invite!.token);
  expect(joined).toMatchObject({ status: 'setup', seat: 1, ready: [true, false] }); expectHidden(joined);
  const from = Date.now(), started = await confirm(friend, joined);
  expect(started).toMatchObject({ status: 'playing', turn: 0, action: 'waiting', kings: [KING, FRIEND_KING] });
  const mine = await games.view(host, sent.game_id);
  expect(mine).toMatchObject({ status: 'playing', seat: 0, action: 'ready' });
  expect(Date.parse(mine.deadline_at!)).toBeGreaterThanOrEqual(from + 3 * DAY);
 });

 it('keeps the king but waits for the sender when each player lines up the pieces', async () => {
  const sent = await send({ open_link: true, options: { ...POWERS, arrangement: true } });
  expect(sent).toMatchObject({ status: 'waiting', ready: [false, false] });
  expect(sent.choices![1]).toEqual({ king: KING, order: sent.draw });
  const joined = await games.join(friend, sent.invite!.token), waiting = await confirm(friend, joined);
  expect(waiting).toMatchObject({ status: 'setup', action: 'waiting', ready: [true, false] });
  expect(waiting.choices![1]).toBeNull(); expectHidden([joined, waiting, await games.view(friend, sent.game_id)]);
  const mine = await games.view(host, sent.game_id);
  expect(mine).toMatchObject({ status: 'setup', action: 'ready' });
  expect(mine.choices![1]!.king).toEqual(KING);
  const order = [...sent.draw!].reverse().join('');
  // The lineup is the sender's Ready. It can still change the king.
  expect(await games.command(host, sent.game_id, command(mine, { type: 'choose', choice: { king: { king: 'Spirit', power: 'Mercy' }, order }, ready: true })))
   .toMatchObject({ status: 'playing', kings: [FRIEND_KING, { king: 'Spirit', power: 'Mercy' }], choices: [{ order: sent.draw }, { order }] });
 });

 it('waits for both players and keeps the old start receipt when no king comes', async () => {
  const id = randomUUID(), sent = await send({ open_link: true, king: undefined }, id);
  expect(sent).toMatchObject({ status: 'waiting', ready: [false, false], choices: [null, { king: { king: 'Shadow', power: 'Darkness' } }] });
  // The exact input that the receipts of older starts hold: one more field would refuse their retries.
  expect((await rows("select payload from public.game_commands where game_id=$1 and kind='start'", [sent.game_id]))[0].payload)
   .toEqual({ mode: 'casual', kind: 'friend', speed: 'daily', days_per_move: 3, colour: 'black', level: 'club', options: POWERS, setup: null, any_rules: false });
  expect(await send({ open_link: true, king: undefined }, id)).toMatchObject({ game_id: sent.game_id });
  const joined = await games.join(friend, sent.invite!.token), waiting = await confirm(friend, joined);
  expect(waiting).toMatchObject({ status: 'setup', ready: [true, false] });
  expect(await confirm(host, await games.view(host, sent.game_id), KING)).toMatchObject({ status: 'playing', kings: [FRIEND_KING, KING] });
 });

 it('gives the same match for the same command and king, and refuses the command with another king', async () => {
  const id = randomUUID(), sent = await Promise.all([send(undefined, id), send(undefined, id)]);
  expect(sent[0].game_id).toBe(sent[1].game_id);
  expect(await send(undefined, id)).toMatchObject({ game_id: sent[0].game_id, ready: [false, true] });
  for (const king of [{ king: 'Mud', power: 'March' }, undefined]) await expect(send({ open_link: true, king }, id)).rejects.toMatchObject({ code: 'COMMAND_CONFLICT', status: 409 });
  expect(await rows('select id from public.games')).toEqual([{ id: sent[0].game_id }]);
  expect((await games.view(host, sent[0].game_id)).choices![1]!.king).toEqual(KING);
 });

 it.each([
  ['a power that the cards refuse', { options: { ...POWERS, cards: true } }],
  ['a match with powers off', { options: { ...POWERS, kingPowers: false } }],
  ['a power of another king', { king: { king: 'Flame', power: 'Mercy' } }],
  ['a lineup with the king', { king: { ...KING, order: 'RNBQKBNR' } }],
  ['a match with the computer', { kind: 'solo' }],
  ['an open random match', { kind: 'random' }],
 ])('refuses %s and makes no match', async (_, input) => {
  await expect(games.create(host, { kind: 'friend', options: POWERS, king: KING, ...input }, randomUUID())).rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
  expect(await rows('select id from public.games')).toEqual([]);
 });
});
