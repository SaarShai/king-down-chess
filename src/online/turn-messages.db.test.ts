/**
 * "Your turn" emails on a disposable local database (migration 0030). The game and account services and the job run as a
 * copy of the reviewed runtime role, so a missing grant fails here. The rules use the database clock, so `pass` moves
 * every stored time back in place of moving the clock forward. The sender is a fake that keeps Resend's rule for keys:
 * a second send with a known key delivers nothing. The file has its own database, because the job reads every game.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { createInternalHandler } from '../api/http';
import { createStopEmails } from '../api/stop-emails';
import { GameService } from '../match/service';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { AccountService } from './accounts';
import type { Mail, Sender } from './mail';
import { createTurnMessages } from './turn-messages';

vi.setConfig({ testTimeout: 60_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const secret = 'local-test-server-secret-of-32-characters', origin = 'https://kingdown.dev';
const migration = () => readFile(new URL('../../supabase/migrations/0030_turn_messages.sql', import.meta.url), 'utf8');

suite('"your turn" emails on PostgreSQL (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, games: GameService, accounts: AccountService;
 const role = `turn_test_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const address = (id: string) => `${id}@example.com`;

 /** What arrived, and what the job tried. `fault` runs before the delivery, `after` when the message has arrived. */
 let arrived: Mail[], tries: Mail[], fault: (() => unknown) | undefined, after: (() => unknown) | undefined;
 const send: Sender = async mail => {
  tries.push(mail);
  await fault?.();
  const known = tries.find(other => other.key === mail.key)!;
  // Another text with a known key is refused. (`pass` moves the deadline in the text, real time does not.)
  const same = (other: Mail) => JSON.stringify(other).replace(/Move before .*? UTC/, '');
  if (same(known) !== same(mail)) throw new Error('Resend refused the email (409)');
  if (!arrived.some(other => other.key === mail.key)) arrived.push(mail);
  await after?.();
 };
 const job = (pool = runtime, sender = send) => createTurnMessages({ pool: () => pool, publicOrigin: origin, secret, send: sender });
 const run = () => job()(Date.now() + 25_000);
 const to = () => arrived.map(mail => mail.to);

 async function player(name: string, choice: { turn?: boolean; reminder?: boolean } = {}) {
  const id = randomUUID();
  await admin.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [id, address(id)]);
  await admin.query('update public.profiles set handle=$2 where id=$1', [id, `${name}-${id.slice(0, 6)}`]);
  for (const [kind, email] of Object.entries(choice)) await accounts.setNotificationPrefs(id, { [kind]: { email } });
  return id;
 }
 const handle = async (id: string) => (await rows('select handle from public.profiles where id=$1', [id]))[0].handle as string;
 /** A match that started now: `white` has the first turn, and `black` just opened it. */
 async function match(white: string, black: string) {
  const { game_id } = await games.create(white, { kind: 'friend', options: CLASSIC, colour: 'white' });
  await games.join(black, (await games.invite(white, game_id)).token);
  return game_id;
 }
 async function move(actor: string | { guest: string }, gameId: string) {
  const view = await games.view(actor, gameId);
  return games.command(actor, gameId, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [view.legal.find(lan => !lan.includes('!'))!] } });
 }
 /** Time goes by. */
 const pass = async (time: string) => {
  await admin.query('update public.games set deadline_at=deadline_at-$1::interval', [time]);
  await admin.query('update public.game_players set last_seen_at=last_seen_at-$1::interval', [time]);
  await admin.query('update public.alert_state set tried_at=tried_at-$1::interval,next_try_at=next_try_at-$1::interval,turn_email_sent_at=turn_email_sent_at-$1::interval,returned_at=returned_at-$1::interval', [time]);
 };

 beforeAll(async () => {
  own = await ownTestDatabase('turnmessages');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const password = randomUUID();
  await withRoleLock(own.href, async () => admin.query(`${(await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')).replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`));
  const url = new URL(own.href); url.username = role; url.password = password;
  runtime = new pg.Pool({ connectionString: url.href, max: 2 });
  const store = new PostgresMatchStore(runtime);
  games = new GameService(store, secret); accounts = new AccountService(store, true);
 }, 120_000);
 beforeEach(async () => {
  arrived = []; tries = []; fault = after = undefined;
  vi.restoreAllMocks();
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.account_deletions; delete from auth.users');
 });
 afterAll(async () => {
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('sends one email after the pause, to the player whose turn it is, and nothing on a second run', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob', { turn: true })];
  const id = await match(bob, ann);
  await move(bob, id); await move(ann, id);
  await pass('5 minutes'); await move(bob, id);
  expect(await run()).toEqual({ sent: 0, failed: 0 });
  await pass('9 minutes'); await run();
  expect(arrived).toEqual([]);
  await pass('2 minutes');
  expect(await run()).toEqual({ sent: 1, failed: 0 });
  expect(to()).toEqual([address(ann)]);
  expect(arrived[0].subject).toBe(`Your turn against ${await handle(bob)}`);
  expect(arrived[0].text).toContain(`https://kingdown.dev/next.html#online=${id}`);
  expect(arrived[0].text).toContain('or you lose the match.');
  expect(await run()).toEqual({ sent: 0, failed: 0 });
  await pass('1 hour'); await run();
  expect(tries).toHaveLength(1);
 });

 it('tells a player with no move yet that the match is cancelled without one', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  await match(ann, bob);
  await pass('11 minutes'); await run();
  expect(to()).toEqual([address(ann)]);
  expect(arrived[0].text).toContain('or the match is cancelled.');
 });

 it('sends nothing without a yes: not chosen, no, or a change of the push choice alone', async () => {
  const bob = await player('bob'), none = await player('none'), no = await player('no', { turn: false, reminder: false }), push = await player('push');
  await accounts.setNotificationPrefs(push, { turn: { push: true }, reminder: { push: true } });
  for (const id of [none, no, push]) await match(id, bob);
  await pass('11 minutes'); await run();
  await pass('60 hours'); await run();
  expect(tries).toEqual([]);
  // The default is the caller's one value. A choice that the player wrote wins over it.
  const claimed = new Set<string>();
  for (let row; (row = (await rows("select * from kingdown_jobs.claim_turn_message('10 minutes',true,true)"))[0]);) claimed.add(row.player);
  expect(claimed).toEqual(new Set([none, push]));
 });

 it('sends nothing to a player who answered, or who looked at the match', async () => {
  const [ann, bob] = [await player('ann', { turn: true, reminder: false }), await player('bob')];
  const [answered, looked] = [await match(ann, bob), await match(ann, bob)];
  await pass('5 minutes'); await move(ann, answered); await games.seen(ann, looked);
  await pass('1 hour'); await run();
  expect(tries).toEqual([]);
 });

 it('waits while the player is here: in another match, or on a page that lists the matches', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  const other = await match(bob, ann); await match(ann, bob);
  await pass('15 minutes'); await games.seen(ann, other); await pass('1 minute'); await run();
  await pass('1 minute'); await accounts.here(ann); await pass('1 minute'); await run();
  expect(tries).toEqual([]);
  await pass('2 minutes'); await run();
  expect(to()).toEqual([address(ann)]);
  // Home asks for the list every few seconds: one write is enough for 30 seconds.
  const seenAt = () => rows('select returned_at from public.alert_state where user_id=$1', [ann]), before = await seenAt();
  await accounts.here(ann);
  expect(await seenAt()).toEqual(before);
  // The visit is kept only for a player who gets these emails.
  await accounts.here(bob);
  expect(await rows('select from public.alert_state where user_id=$1', [bob])).toEqual([]);
 });

 it('sends no second "your turn" before the player comes back, and at most one email in 24 hours', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  const [first, second] = [await match(bob, ann), await match(bob, ann)];
  await pass('5 minutes'); await move(bob, first);
  await pass('11 minutes'); await run();
  expect(arrived).toHaveLength(1);
  await move(bob, second);
  await pass('30 hours'); await run();
  expect(arrived).toHaveLength(1);
  // Back: the turn that waited in the second match came after the last email, so it can send one now.
  await games.seen(ann, first); await move(ann, first);
  await pass('11 minutes'); await run();
  expect(arrived).toHaveLength(2);
  expect(arrived[1].text).toContain(second);
  // Back again, and a new turn: the limit holds it until 24 hours after the last email.
  await games.seen(ann, second); await move(ann, second); await move(bob, second);
  await pass('23 hours'); await run();
  expect(arrived).toHaveLength(2);
  await pass('70 minutes'); await run();
  expect(arrived).toHaveLength(3);
 });

 it('never repeats a turn, and leaves a turn that waited already to the page, when the player came back without a look', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  await match(ann, bob); await match(ann, bob);
  await pass('11 minutes'); await run();
  await pass('1 hour'); await accounts.here(ann); // Home, which lists both matches
  await pass('30 hours'); await run();
  expect(tries).toHaveLength(1);
 });

 it('tells a player who came back through another match, and never opened Home, about the turn that waited already', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  const [first, second] = [await match(bob, ann), await match(bob, ann)];
  await pass('5 minutes'); await move(bob, first); await pass('1 minute'); await move(bob, second);
  await pass('11 minutes'); await run();
  expect(arrived.map(mail => mail.text.includes(first))).toEqual([true]);
  // The link in the email opens the first match alone.
  await pass('1 hour'); await games.seen(ann, first); await move(ann, first);
  await pass('22 hours'); await run();
  expect(arrived).toHaveLength(1);
  await pass('2 hours'); await run();
  expect(arrived.map(mail => mail.text.includes(second))).toEqual([false, true]);
  // Not the same turn a second time, whatever she opens.
  await pass('1 hour'); await games.seen(ann, first); await pass('25 hours'); await run();
  expect(arrived).toHaveLength(2);
 });

 it('sends no reminder to a player who was here in the last hour, and none on the first day of an old one-day match', async () => {
  const [ann, bob, cat] = [await player('ann', { reminder: true }), await player('bob', { turn: true, reminder: true }), await player('cat')];
  const id = await match(cat, ann); await pass('5 minutes'); await move(cat, id);
  await pass('54 hours'); await games.seen(ann, id);
  await pass('50 minutes'); await run();
  expect(tries).toEqual([]);
  await pass('15 minutes'); await run();
  expect(arrived.map(mail => mail.subject)).toEqual([`Less than 24 hours to move against ${await handle(cat)}`]);

  const short = await match(cat, bob); await admin.query('update public.games set days_per_move=1 where id=$1', [short]);
  await pass('5 minutes'); await move(cat, short); await move(bob, short); await pass('70 minutes'); await move(cat, short);
  arrived = []; await pass('11 minutes'); await run();
  expect(arrived.map(mail => mail.subject)).toEqual([`Your turn against ${await handle(cat)}`]);
 });

 it('reminds once on the last day, only with its own yes, and inside the same daily limit', async () => {
  const [ann, bob, cat] = [await player('ann', { turn: false, reminder: true }), await player('bob', { turn: true, reminder: false }), await player('cat')];
  const id = await match(cat, ann); await pass('5 minutes'); await move(cat, id);
  const quiet = await match(cat, bob); await pass('5 minutes'); await move(cat, quiet); await games.seen(bob, quiet);
  await pass('47 hours'); await run();
  expect(tries).toEqual([]);
  // She looked at the match and did not move: the reminder still helps.
  await games.seen(ann, id); await pass('70 minutes'); await run();
  expect(to()).toEqual([address(ann)]);
  expect(arrived[0].subject).toBe(`Less than 24 hours to move against ${await handle(cat)}`);
  for (let hours = 0; hours < 23; hours += 4) { await pass('4 hours'); await run(); }
  expect(arrived).toHaveLength(1);

  // The limit is one for both kinds: a "your turn" email holds the reminder of another match back.
  const [dan, eve] = [await player('dan', { turn: true, reminder: true }), await player('eve')];
  const late = await match(eve, dan); await pass('5 minutes'); await move(eve, late); await games.seen(dan, late);
  await pass('47 hours'); const fresh = await match(eve, dan); await move(eve, fresh);
  await pass('11 minutes'); arrived = []; await run();
  expect(arrived.map(mail => mail.text.includes(fresh))).toEqual([true]);
  await pass('5 hours'); await run();
  expect(arrived).toHaveLength(1);
  await pass('19 hours'); await run();
  expect(arrived.map(mail => mail.subject.startsWith('Less than 24 hours'))).toEqual([false, true]);
  expect(arrived[1].text).toContain(late);
 });

 it('sends nothing to a player who must not get one', async () => {
  const bob = await player('bob');
  const [open, bare, unconfirmed, banned, unbanned, leaving, stayed, blocks, blocked, resigned, ended] = await Promise.all(
   ['open', 'bare', 'unconfirmed', 'banned', 'unbanned', 'leaving', 'stayed', 'blocks', 'blocked', 'resigned', 'ended'].map(name => player(name, { turn: true, reminder: true })));
  const ids: Record<string, string> = {};
  for (const id of [open, bare, unconfirmed, banned, unbanned, leaving, stayed, blocks, blocked, resigned, ended]) ids[id] = await match(id, bob);
  await admin.query('update auth.users set email=null where id=$1', [bare]);
  await admin.query('update auth.users set email_confirmed_at=null where id=$1', [unconfirmed]);
  await admin.query("update auth.users set banned_until=now()+interval '100 years' where id=$1", [banned]);
  await admin.query("update auth.users set banned_until=now()-interval '1 day' where id=$1", [unbanned]);
  // The Bot and a deleted opponent: no person waits for the move.
  const [solo, alone] = [await player('solo', { turn: true, reminder: true }), await player('alone', { turn: true, reminder: true })];
  await games.create(solo, { kind: 'solo', options: CLASSIC, colour: 'white' });
  const left = await match(alone, bob); await admin.query('update public.game_players set user_id=null where game_id=$1 and user_id=$2', [left, bob]);
  await accounts.requestDeletion(leaving);
  await accounts.requestDeletion(stayed); await accounts.cancelDeletion(stayed);
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'block'),($2,$3,'block')", [blocks, bob, blocked]);
  const end = async (id: string, type: string) => games.command(id, ids[id], { command_id: randomUUID(), expected_revision: (await games.view(id, ids[id])).revision, action: { type } });
  expect([(await end(resigned, 'resign')).status, (await end(ended, 'abort')).status]).toEqual(['finished', 'aborted']);
  await admin.query("update public.games set deadline_at=now()+interval '3 days',deadline_kind='move' where id=any($1)", [[ids[resigned], ids[ended]]]); // the status decides, not the clock
  await pass('11 minutes'); await run();
  expect(to().sort()).toEqual([open, unbanned, stayed].map(address).sort());
  await pass('60 hours'); await run();
  expect(new Set(to())).toEqual(new Set([open, unbanned, stayed].map(address)));
 });

 it('never writes to a guest seat, and names a guest or an unnamed opponent honestly', async () => {
  await admin.query('update public.guest_access set join_enabled=true');
  const ann = await player('ann', { turn: true }), made = await games.create(ann, { kind: 'friend', options: CLASSIC, open_link: true });
  const hash = 'a'.repeat(64); await games.guestJoin(hash, made.invite!.token);
  const seat = await games.guestSeat(hash);
  const mine = (await rows('select seat from public.game_players where game_id=$1 and user_id=$2', [made.game_id, ann]))[0].seat;
  if (mine !== 0) await move({ guest: seat.id }, made.game_id);
  await pass('11 minutes'); await run();
  expect(arrived.map(mail => mail.subject)).toEqual([`Your turn against ${seat.name}`]);
  await move(ann, made.game_id); // now the guest's turn
  await pass('60 hours'); await run();
  expect(arrived).toHaveLength(1);

  // Moderation can take a name away: the email does not bring it back.
  const [cat, rude] = [await player('cat', { turn: true }), await player('rude')];
  await match(cat, rude); await admin.query('update public.profiles set handle=null where id=$1', [rude]);
  await pass('11 minutes'); await run();
  expect(arrived.at(-1)!.subject).toBe('Your turn against your opponent');
 });

 it('sends one email when two runs work at the same time', async () => {
  const bob = await player('bob'), waiting = await Promise.all(['a1', 'b2', 'c3', 'd4'].map(name => player(name, { turn: true, reminder: true })));
  for (const id of waiting) await match(id, bob);
  await pass('11 minutes');
  const results = await Promise.all([run(), run(), run()]);
  expect(results.reduce((sum, result) => sum + result.sent, 0)).toBe(4);
  expect(tries).toHaveLength(4);
  expect(to().sort()).toEqual(waiting.map(address).sort());
 });

 it('delivers once after a crash before the send, and after a crash behind it', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  await match(ann, bob); await pass('11 minutes');
  // A process that dies right after the claim: the try is on record, and nothing went out.
  expect((await runtime.query("select * from kingdown_jobs.claim_turn_message('10 minutes',false,false)")).rows).toHaveLength(1);
  await run();
  expect(tries).toEqual([]);
  // The next try arrives, and the process dies before it can say so.
  await pass('11 minutes');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  after = () => { throw new Error('the process died'); };
  expect(await run()).toEqual({ sent: 0, failed: 1 });
  after = undefined;
  await pass('3 hours');
  expect(await run()).toEqual({ sent: 1, failed: 0 });
  expect(tries).toHaveLength(2);
  expect(tries[1].key).toBe(tries[0].key);
  expect(arrived).toHaveLength(1);
  await pass('5 hours'); await run();
  expect(tries).toHaveLength(2);
 });

 it('tries a failed send three times, with growing pauses, and checks the rules again each time', async () => {
  const [ann, bob, cat] = [await player('ann', { turn: true }), await player('bob'), await player('cat', { turn: true })];
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await match(ann, bob); const seen = await match(cat, bob); await pass('11 minutes');
  fault = () => { throw new Error('Resend refused the email (500)'); };
  const count = (id: string) => tries.filter(mail => mail.to === address(id)).length;
  await run();
  expect([count(ann), count(cat)]).toEqual([1, 1]);
  await pass('9 minutes'); await run();
  expect(count(ann)).toBe(1);
  await games.seen(cat, seen); // she came by herself: no new try
  await pass('2 minutes'); await run();
  expect(count(ann)).toBe(2);
  await pass('119 minutes'); await run();
  expect(count(ann)).toBe(2);
  await pass('2 minutes'); await run();
  expect(count(ann)).toBe(3);
  await pass('3 hours'); await run();
  expect(count(ann)).toBe(3);
  for (let i = 0; i < 6; i++) { await pass('10 hours'); await run(); }
  expect([count(ann), count(cat)]).toEqual([3, 1]);
  expect(arrived).toEqual([]);
  // The mail service works again. No email reached her, so the next turn sends one, also when she did not come back.
  fault = undefined;
  const next = await match(ann, bob); await pass('11 minutes'); await run();
  expect(arrived.map(mail => mail.text.includes(next))).toEqual([true]);
  // The log has no address.
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/@|example/);
 });

 it('gives a message up when its next try comes too late for the mail service to know the first one', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await match(ann, bob); await pass('11 minutes');
  after = () => { throw new Error('no answer'); };
  await run(); after = undefined;
  await pass('7 hours'); await run(); await pass('30 hours'); await run();
  expect(tries).toHaveLength(1);
 });

 it('holds no connection while the mail service is slow, so a move goes on', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  const id = await match(ann, bob); await pass('11 minutes');
  const url = new URL(runtime.options.connectionString!), single = new pg.Pool({ connectionString: url.href, max: 1 });
  try {
   let answer!: () => void; const slow = new Promise<void>(resolve => { answer = resolve; });
   const working = job(single, async mail => { tries.push(mail); await slow; })(Date.now() + 25_000);
   await vi.waitFor(() => expect(tries).toHaveLength(1));
   const service = new GameService(new PostgresMatchStore(single), secret), view = await service.view(ann, id);
   await service.command(ann, id, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [view.legal[0]] } });
   answer();
   expect(await working).toEqual({ sent: 1, failed: 0 });
  } finally { await single.end(); }
 });

 it('starts no message that cannot end before the deadline', async () => {
  const [ann, bob] = [await player('ann', { turn: true }), await player('bob')];
  await match(ann, bob); await pass('11 minutes');
  expect(await job()(Date.now() + 13_000)).toEqual({ sent: 0, failed: 0 });
  expect(tries).toEqual([]);
 });

 it('says once that it is off before migration 0030', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), work = job();
  await admin.query('alter function kingdown_jobs.claim_turn_message(interval,boolean,boolean) rename to parked');
  try {
   for (let i = 0; i < 2; i++) expect(await work(Date.now() + 25_000)).toEqual({ sent: 0, failed: 0 });
   expect(warn.mock.calls).toEqual([['King Down turn emails are off: migration 0030 is missing']]);
  } finally { await admin.query('alter function kingdown_jobs.parked(interval,boolean,boolean) rename to claim_turn_message'); }
 });

 it('stops both emails with the link: a look changes nothing, a press or the mail program does, twice is safe', async () => {
  const [ann, bob] = [await player('ann', { turn: true, reminder: true }), await player('bob')];
  await match(ann, bob); await pass('11 minutes');
  const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const local = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const stop = createStopEmails({ accounts, secret, publicOrigin: local }), internal = createInternalHandler({ games, publicOrigin: local, secret, send, turnEmails: true });
  server.on('request', (req, res) => { void (req.url!.startsWith('/internal') ? internal(req, res) : stop(req, res)); });
  try {
   const ran = await fetch(`${local}/internal/messages`, { method: 'POST', headers: { 'x-kingdown-internal': secret } });
   expect([ran.status, await ran.json()]).toEqual([200, { sent: 1, failed: 0 }]);
   const link = arrived[0].headers!['List-Unsubscribe'].slice(1, -1);
   expect(arrived[0].text).toContain(link);
   expect((await fetch(link)).status).toBe(200);
   expect((await accounts.notificationPrefs(ann)).turn.email).toBe(true);
   const oneClick = { method: 'POST', headers: { origin: 'null', 'sec-fetch-site': 'cross-site', 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' };
   for (let i = 0; i < 2; i++) {
    expect((await fetch(link, oneClick)).status).toBe(200);
    expect(await accounts.notificationPrefs(ann)).toMatchObject({ turn: { email: false }, reminder: { email: false } });
   }
   // A deleted account: there is nothing left to stop.
   await admin.query('delete from public.games; delete from auth.users');
   expect((await fetch(link, oneClick)).status).toBe(200);
  } finally { server.closeAllConnections(); await new Promise(done => server.close(done)); }
 });

 it('takes an old "on" for no yes and an old "off" for a no, and changes no stored row', async () => {
  const [ann, bob, cat] = [await player('ann'), await player('bob', { turn: true }), await player('cat')], sql = await migration();
  // An older server knows only the old column, and it writes "on" with a change of the push choice.
  const old = (id: string, kind: string, email: boolean) => admin.query('insert into public.notification_prefs as n (user_id,kind,email) values($1,$2,$3) on conflict (user_id,kind) do update set email=$3', [id, kind, email]);
  await old(ann, 'turn', true); await old(cat, 'turn', false);
  const stored = () => rows('select * from public.notification_prefs order by user_id,kind'), before = await stored();
  await admin.query(sql); await admin.query(sql);
  expect(await stored()).toEqual(before);
  const choice = async (id: string) => (await accounts.notificationPrefs(id)).turn.email;
  expect([await choice(ann), await choice(bob), await choice(cat)]).toEqual([false, true, false]);
  const wants = async (id: string, byDefault: boolean) => (await rows("select kingdown_jobs.wants_email($1,'turn',$2) as wants", [id, byDefault]))[0].wants;
  expect([await wants(ann, false), await wants(ann, true), await wants(cat, true)]).toEqual([false, true, false]);
  // After a rollback the older server still turns the emails off.
  await old(bob, 'turn', false);
  expect([await choice(bob), await wants(bob, true)]).toEqual([false, false]);
 });

 it('gives no address and no message row to anybody but the functions', async () => {
  for (const statement of ['select email from auth.users', 'select * from public.alert_state', 'insert into public.alert_state(user_id) values(gen_random_uuid())',
   'update public.alert_state set tried_at=null', 'delete from public.alert_state', "select kingdown_jobs.wants_email(gen_random_uuid(),'turn',true)"]) await expect(runtime.query(statement), statement).rejects.toMatchObject({ code: '42501' });
  for (const browser of ['anon', 'authenticated']) for (const fn of ['wants_email(uuid,text,boolean)', 'claim_turn_message(interval,boolean,boolean)', 'close_turn_message(uuid,text,uuid,integer)', 'player_is_here(uuid,boolean,boolean)'])
   expect((await rows('select has_function_privilege($1,$2,$3) as allowed', [browser, `kingdown_jobs.${fn}`, 'execute']))[0].allowed, `${browser} ${fn}`).toBe(false);
 });
});
