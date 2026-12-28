/** Opt-in integration tests; PLUGIN_TEST_DATABASE_URL must name a disposable real PostgreSQL database.
 * The player-facing services run as a copy of the reviewed runtime role; the owner's run as the admin. */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finishedPair } from '../match/finished-pair.fixture';
import { GameService } from '../match/service';
import { gameHistory } from '../match/results';
import { PostgresMatchStore } from '../match/store';
import { DEFAULT_OPTIONS } from '../match/setup';
import { AccountService } from './accounts';
import { cleanup, runDeletions } from './jobs';
import { APPEAL, SafetyService } from './safety';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
const url = process.env.PLUGIN_TEST_DATABASE_URL;
if (url) {
 const target = new URL(url);
 if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !target.pathname.endsWith('_test')) throw new Error('Database tests require a disposable loopback database ending in _test');
}
const suite = url ? describe : describe.skip;
const DAY = 86_400_000;
const later = (days: number) => new Date(Date.now() + days * DAY);

suite('PostgreSQL accounts and safety (runtime role and owner)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, games: GameService, accounts: AccountService, safety: SafetyService, owner: SafetyService;
 const role = `accounts_test_${randomUUID().replaceAll('-', '')}`, password = randomUUID();
 const users: string[] = [], tag = randomUUID().replace(/\d/g, d => 'ghijkmnopq'[+d]).slice(0, 6);
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const locked = (sql: string) => withRoleLock(own.href, () => admin.query(sql));
 async function user(handle?: string) {
  const id = randomUUID(); users.push(id);
  await admin.query('insert into auth.users(id) values($1)', [id]);
  if (handle) await admin.query('update public.profiles set handle=$2 where id=$1', [id, `${handle}-${tag}`]);
  return id;
 }
 const handleOf = async (id: string) => (await rows('select handle from public.profiles where id=$1', [id]))[0]?.handle ?? null;
 const READY = { ...DEFAULT_OPTIONS, arrangement: false }; // no seat choices: the game starts at the join
async function friend(host: string, guest: string) {
  const created = await games.create(host, { kind: 'friend', colour: 'white', options: READY });
  await games.join(guest, (await games.invite(host, created.game_id)).token);
  return created.game_id;
 }
 const say = async (actor: string, gameId: string, preset: string) => games.command(actor, gameId, { command_id: randomUUID(), expected_revision: (await games.view(actor, gameId)).revision, action: { type: 'say', preset } });

 beforeAll(async () => {
  own = await ownTestDatabase('accounts');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const runtimeUrl = new URL(own.href); runtimeUrl.username = role; runtimeUrl.password = password;
  runtime = new pg.Pool({ connectionString: runtimeUrl.href, max: 2 });
  const store = new PostgresMatchStore(runtime);
  games = new GameService(store); accounts = new AccountService(store); safety = new SafetyService(store); owner = new SafetyService(new PostgresMatchStore(admin));
  await locked(`${(await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')).replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`);
 }, 120_000);
 afterAll(async () => {
  if (!admin) return;
  await runtime.end();
  await admin.query('delete from public.reports where reporter_id=any($1) or reported_id=any($1)', [users]);
  await admin.query('delete from public.mod_actions where user_id=any($1)', [users]);
  await admin.query('delete from public.games g where created_by=any($1) or exists(select from public.game_players p where p.game_id=g.id and p.user_id=any($1))', [users]);
  await admin.query('delete from public.account_deletions where user_id=any($1)', [users]);
  await admin.query('delete from auth.users where id=any($1)', [users]);
  await locked(`drop owned by ${role}; drop role ${role}`);
  await admin.end();
 });

 it('checks handles, allows one rename in 90 days and never gives an old or deleted handle again', async () => {
  const [a, b, c] = [await user(), await user(), await user('cy')];
  for (const bad of ['GM_Bob', 'admin-x', 'ab', 'a b c']) await expect(accounts.setHandle(a, { handle: bad }), bad).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(accounts.setHandle(a, `ann-${tag}`)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const first = await accounts.setHandle(a, { handle: ` Ann-${tag} ` });
  expect([first.handle, first.can_rename_at]).toEqual([`ann-${tag}`, null]);
  await expect(accounts.setHandle(b, { handle: `ann-${tag}` })).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  const renamed = await accounts.setHandle(a, { handle: `ann2-${tag}` }); // the first change is free
  expect(new Date(renamed.can_rename_at!).getTime() - later(90).getTime()).toBeLessThan(60_000);
  await expect(accounts.setHandle(a, { handle: `ann3-${tag}` })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  await expect(accounts.setHandle(b, { handle: `ann-${tag}` })).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  expect(await rows('select reason,user_id from public.reserved_handles where handle=$1', [`ann-${tag}`])).toEqual([{ reason: 'old', user_id: a }]);
  await admin.query("update public.profiles set handle_changed_at=now()-interval '91 days' where id=$1", [a]);
  expect((await accounts.setHandle(a, { handle: `ann3-${tag}` })).handle).toBe(`ann3-${tag}`);
  // A deleted player's handle stays reserved, with no user.
  await admin.query('delete from auth.users where id=$1', [c]);
  expect(await rows('select reason,user_id from public.reserved_handles where handle=$1', [`cy-${tag}`])).toEqual([{ reason: 'deleted', user_id: null }]);
  await expect(accounts.setHandle(b, { handle: `cy-${tag}` })).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  // A name from before the newer rules stays, also when a page sends it again with a new picture; nobody can pick it now.
  const before = await user(); await admin.query('update public.profiles set handle=$2 where id=$1', [before, `jo-2009-${tag}`]);
  expect((await accounts.setHandle(before, { handle: `jo-2009-${tag}` })).handle).toBe(`jo-2009-${tag}`);
  await expect(accounts.setHandle(before, { handle: `joe-2009-${tag}` })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  // One handle wanted twice at once; and a handle wanted while its owner leaves it: the lock lets nobody take it.
  const [d, e] = [await user(), await user()];
  // A name that looks like another player's name is taken too, also when it is that player's old one. A new look of the name that a player has now is free.
  for (const twin of [`ann3_${tag}`, `ann_${tag}`]) await expect(accounts.setHandle(b, { handle: twin }), twin).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  const look = await user(`lo-ok-${tag}`); expect((await accounts.setHandle(look, { handle: `look_${tag}` })).handle).toBe(`look_${tag}`);
  const race = await Promise.allSettled([accounts.setHandle(d, { handle: `dee-${tag}` }), accounts.setHandle(e, { handle: `dee-${tag}` })]);
  expect(race.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  await admin.query("update public.profiles set handle_changed_at=now()-interval '91 days' where id=$1", [a]);
  const leaving = await Promise.allSettled([accounts.setHandle(a, { handle: `ann4-${tag}` }), accounts.setHandle(b, { handle: `ann3-${tag}` })]);
  expect(leaving.map(result => result.status === 'rejected' ? result.reason.code : 'ok')).toEqual(['ok', 'HANDLE_TAKEN']);
 }, 30000);

 it('keeps a handle that its owner leaves while another player asks for it at the same time', async () => {
  const [a, b] = [await user('lv'), await user()], old = (await handleOf(a))!;
  // A fixed order: A changes the handle and holds the commit; B asks for the old handle and waits; then A commits.
  const leaving = await admin.connect(), taking = new pg.Client({ connectionString: own.href }); await taking.connect();
  try {
   await leaving.query('begin'); await leaving.query('update public.profiles set handle=$2 where id=$1', [a, `lv2-${tag}`]);
   const pid = (await taking.query('select pg_backend_pid() as pid')).rows[0].pid;
   const take = taking.query('update public.profiles set handle=$2 where id=$1', [b, old]).then(() => 'taken', error => error.code);
   for (let i = 0; i < 250 && !(await rows("select from pg_stat_activity where pid=$1 and wait_event_type='Lock'", [pid])).length; i++) await new Promise(resolve => setTimeout(resolve, 20));
   await leaving.query('commit');
   expect([await take, await handleOf(b)]).toEqual(['23505', null]);
  } finally { leaving.release(); await taking.end(); }
 }, 30000);

 it('saves settings and applies them to views: last seen, presets, a block and quiet mode', async () => {
  const [a, b] = [await user('ada'), await user('ben')];
  await finishedPair(admin, a, b);
  const set = await accounts.updateSettings(a, { icon: 'flame', online_visible_to: 'everyone' });
  expect(set).toMatchObject({ icon: 'flame', online_visible_to: 'everyone', challenge_from: 'signed-in', quiet_mode: false, accepting_games: true, on_leaderboards: true, deletion: null });
  for (const bad of [{ icon: 'selfie' }, {}, { handle: 'x' }, { quiet_mode: 'yes' }]) await expect(accounts.updateSettings(a, bad), JSON.stringify(bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const id = await friend(a, b);
  const seen = async () => [(await games.view(b, id)).opponent?.last_seen_ms ?? null, (await games.inbox(b)).find(entry => entry.game_id === id)?.opponent?.last_seen_ms ?? null];
  expect((await seen()).every(ms => typeof ms === 'number')).toBe(true);
  await accounts.updateSettings(a, { online_visible_to: 'mutual' });
  expect(await seen()).toEqual([null, null]);
  await accounts.relate(a, { kind: 'follow', game_id: id }); await accounts.relate(b, { kind: 'follow', handle: await handleOf(a) });
  expect((await seen()).every(ms => typeof ms === 'number')).toBe(true);
  await accounts.updateSettings(a, { online_visible_to: 'nobody' });
  expect(await seen()).toEqual([null, null]);
  await accounts.updateSettings(a, { online_visible_to: 'everyone' });
  // Presets: hidden both ways by a block, and from a player in quiet mode; the revision stays, so the list has no gap.
  await say(a, id, 'hello'); await say(b, id, 'good_luck');
  const shown = async (viewer: string) => (await games.view(viewer, id, 0)).last_commands.map(entry => entry.action.type === 'say' ? entry.action.preset : entry.action.type);
  expect([await shown(a), await shown(b)]).toEqual([['join', 'hello', 'good_luck'], ['join', 'hello', 'good_luck']]);
  await accounts.relate(b, { kind: 'block', user_id: a });
  expect([await shown(a), await shown(b)]).toEqual([['join', 'hello', 'hidden'], ['join', 'hidden', 'good_luck']]);
  expect((await games.view(b, id, 0)).last_commands.map(entry => entry.seq)).toEqual([1, 2, 3]);
  expect(await seen()).toEqual([null, null]);
  await accounts.unrelate(b, { kind: 'block', user_id: a });
  await accounts.updateSettings(b, { quiet_mode: true });
  expect([await shown(a), await shown(b)]).toEqual([['join', 'hello', 'good_luck'], ['join', 'hidden', 'good_luck']]);
 }, 30000);

 it('follows and blocks: a block ends follows, refuses a follow and refuses invitations both ways', async () => {
  const [a, b] = [await user('fo'), await user('bo')];
  await finishedPair(admin, a, b);
  await accounts.relate(a, { kind: 'follow', handle: (await handleOf(b))!.toUpperCase() });
  await accounts.relate(a, { kind: 'follow', user_id: b }); // twice is once
  await accounts.relate(b, { kind: 'follow', user_id: a });
  expect((await accounts.relations(a)).map(r => [r.kind, r.user_id, r.handle])).toEqual([['follow', b, await handleOf(b)]]);
  await accounts.relate(b, { kind: 'block', user_id: a });
  expect(await rows('select user_id,kind from public.relations where user_id=any($1) order by kind', [[a, b]])).toEqual([{ user_id: b, kind: 'block' }]);
  await expect(accounts.relate(a, { kind: 'follow', user_id: b })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  for (const [host, guest] of [[a, b], [b, a]]) {
   const created = await games.create(host, { kind: 'friend', options: READY });
   await expect(games.join(guest, (await games.invite(host, created.game_id)).code)).rejects.toMatchObject({ code: 'INVITE_UNAVAILABLE' });
  }
  await accounts.unrelate(b, { kind: 'block', user_id: a });
  expect((await games.view(b, await friend(a, b))).status).toBe('playing');
  await expect(accounts.relate(a, { kind: 'follow', user_id: a })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(accounts.relate(a, { kind: 'follow', handle: `nobody-${tag}` })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(accounts.relate(a, { kind: 'follow', handle: 'x', user_id: b })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(accounts.relate(a, { kind: 'mute', user_id: b })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
 }, 30000);

 it('hides the new name of a player from the player whom they blocked', async () => {
  const [child, other] = [await user('old'), await user('stay')], playing = await friend(child, other), done = await friend(child, other);
  await games.command(other, done, { command_id: randomUUID(), expected_revision: (await games.view(other, done)).revision, action: { type: 'resign' } });
  const old = await handleOf(child), fresh = `fresh-${tag}`;
  await admin.query('update public.profiles set handle=$2 where id=$1', [child, fresh]);
  const read = async () => JSON.stringify([await games.view(other, playing), await games.view(other, done), await games.inbox(other), await gameHistory(runtime, other, undefined, 50), await accounts.relations(other)]);
  expect(await read()).toContain(fresh);
  await accounts.relate(other, { kind: 'block', user_id: child }); // the reader's own block hides nothing in the list of blocked players
  expect((await accounts.relations(other))[0].handle).toBe(fresh);
  await accounts.relate(child, { kind: 'block', user_id: other });
  const after = await read(); expect(after).not.toContain(fresh); expect(after).toContain(old);
  expect((await accounts.relations(other))[0]).toMatchObject({ user_id: child, handle: null });
  // Both block now, so each list hides the other name. The name returns when that player ends the block.
  expect((await accounts.relations(child))[0]).toMatchObject({ user_id: other, handle: null });
  await accounts.unrelate(other, { kind: 'block', user_id: child });
  expect((await accounts.relations(child))[0].handle).toBe(await handleOf(other));
 }, 30000);

 it('takes reports from the reporter’s own identity and queues them, child safety first, with their evidence', async () => {
  const [a, b, c] = [await user('rep'), await user('bad'), await user('wit')];
  const id = await friend(a, b); await say(b, id, 'good_game');
  const handle = await handleOf(b);
  const message = await safety.report(a, { target: 'message', game_id: id, preset: 'good_game', category: 'harassment', note: 'Line one.\nLine two.' });
  const named = await safety.report(a, { target: 'handle', handle, category: 'offensive_handle' });
  const urgent = await safety.report(c, { target: 'player', user_id: a, category: 'child_safety_or_illegal', intimate_image: true });
  for (const [input, code] of [
   [{ target: 'player', user_id: b, category: 'other', intimate_image: true }, 'INVALID_INPUT'],
   [{ target: 'message', game_id: id, category: 'harassment' }, 'INVALID_INPUT'],
   [{ target: 'player', user_id: b, category: 'other', preset: 'hello' }, 'INVALID_INPUT'],
   [{ target: 'message', game_id: id, preset: 'hello', category: 'harassment' }, 'NOT_FOUND'],
   [{ target: 'player', user_id: a, category: 'other' }, 'INVALID_INPUT'],
   [{ target: 'player', user_id: b, category: 'other', note: 'look \u001b[2J' }, 'INVALID_INPUT'],
   [{ target: 'player', user_id: b, category: 'other', note: 'look \u009b2J' }, 'INVALID_INPUT'], // C1: the same escape in one character
   [{ target: 'player', user_id: b, category: 'other', note: 'look \u202ekool' }, 'INVALID_INPUT'], // bidi: reverses what the owner reads
   [{ target: 'player', user_id: b, category: 'other', reporter_id: c }, 'INVALID_INPUT'],
   [{ target: 'player', game_id: id, category: 'cheating' }, 'INVALID_INPUT'],
  ] as const) await expect(safety.report(a, input), JSON.stringify(input)).rejects.toMatchObject({ code });
  expect(await rows('select id::int,reporter_id,reported_id,target,content,source,status from public.reports where id=any($1) order by id', [[message.id, named.id, urgent.id]])).toEqual([
   { id: message.id, reporter_id: a, reported_id: b, target: 'message', content: 'good_game', source: 'player', status: 'open' },
   { id: named.id, reporter_id: a, reported_id: b, target: 'handle', content: handle, source: 'player', status: 'open' },
   { id: urgent.id, reporter_id: c, reported_id: a, target: 'player', content: await handleOf(a), source: 'player', status: 'open' }]);
  const queue = (await owner.queue()).filter(entry => [message.id, named.id, urgent.id].includes(entry.id as number));
  expect(queue.map(entry => entry.id)).toEqual([urgent.id, message.id, named.id]);
  expect((queue[0].take_down_by as Date).getTime() - new Date(urgent.created_at).getTime()).toBe(48 * 3_600_000);
  expect(queue[1]).toMatchObject({ reported_handle: handle, reporter_handle: await handleOf(a), game_id: id, note: 'Line one.\nLine two.', take_down_by: null });
  await expect(safety.queue()).rejects.toMatchObject({ code: '42501' }); // the runtime role cannot read the queue
 }, 30000);

 it('keeps each report, and lets no reporter stand before the others with more than three of a kind', async () => {
  const [loud, quiet, other] = [await user('loud'), await user('quiet'), await user('other')];
  const many: number[] = []; for (let i = 0; i < 5; i++) many.push((await safety.report(loud, { target: 'player', user_id: other, category: 'other' })).id);
  const one = (await safety.report(quiet, { target: 'player', user_id: other, category: 'other' })).id;
  const all = await owner.queue(), ids = all.map(row => row.id).filter(id => [...many, one].includes(id as number));
  expect(ids).toEqual([...many.slice(0, 3), one, ...many.slice(3)]);
  expect(all[0].open_total).toBe((await rows("select count(*)::int as n from public.reports where status='open'"))[0].n);
 }, 30000);

 it('records support evidence under the verified reporter and keeps the report through action and appeal', async () => {
  const [a, b] = [await user('support-a'), await user('support-b')], game = await friend(a, b);
  const report = await owner.intake(a, { target: 'player', game_id: game, category: 'harassment', evidence: 'support/mail-001', note: 'The player supplied this game and time.' });
  expect(report).toMatchObject({ id: expect.any(Number), created_at: expect.any(String) });
  const note = 'Support evidence: support/mail-001\nThe player supplied this game and time.';
  expect(await rows('select id::int,reporter_id,reported_id,game_id,target,category,note,content,source from public.reports where id=$1', [report.id])).toEqual([
   { id: report.id, reporter_id: a, reported_id: b, game_id: game, target: 'player', category: 'harassment', note, content: await handleOf(b), source: 'player' }]);
  expect((await owner.queue()).find(row => row.id === report.id)).toMatchObject({ game_id: game, note });
  const { action_id } = await owner.act(report.id, { action: 'warning', facts: 'A repeated preset disrupted this game.', rule: 'Terms: no harassment.' });
  expect((await accounts.notices(b)).notices).toMatchObject([{ kind: 'moderation', action_id, action: 'warning', text: expect.stringContaining(APPEAL) }]);
  await owner.appeal(action_id!, { status: 'open', note: 'The player asks for a review.' });
  await owner.appeal(action_id!, { status: 'reversed', note: 'The report referred to a different incident.' });
  expect(await rows('select user_id,report_id::int,appeal_status,statement from public.mod_actions where id=$1', [action_id])).toEqual([
   { user_id: b, report_id: report.id, appeal_status: 'reversed', statement: `What happened: A repeated preset disrupted this game.\nThe rule: Terms: no harassment.\n${APPEAL}` }]);
  expect(await owner.show(report.id)).toMatchObject({ id: report.id, reporter_id: a, reported_id: b, note, actions: [{ id: action_id, appeal_status: 'reversed' }] });
  const notices = await accounts.notices(b);
  expect(notices.notices).toMatchObject([{ kind: 'appeal', action_id, status: 'reversed', text: 'The report referred to a different incident.' }, { kind: 'moderation', action_id }]);
  expect(JSON.stringify(notices)).not.toContain('support/mail-001');
  expect((await accounts.notices(a)).notices).toEqual([]);
 }, 30000);

 it('requires the moderation connection and validates support actor, target and evidence before inserting', async () => {
  const [a, b, c] = [await user('intake-a'), await user('intake-b'), await user('intake-c')], game = await friend(a, b);
  const input = { target: 'handle', handle: await handleOf(b), category: 'offensive_handle', evidence: 'support/mail-002', note: 'A handle report.' };
  const count = async () => (await rows('select count(*)::int as n from public.reports where reporter_id=any($1)', [[a, b, c]]))[0].n;
  const before = await count();
  await expect(safety.intake(a, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  for (const [actor, value, code] of [
   [a, { ...input, reporter_id: c }, 'INVALID_INPUT'],
   [a, { ...input, user_id: b }, 'INVALID_INPUT'],
   [a, { ...input, handle: undefined, user_id: a }, 'INVALID_INPUT'],
   [c, { ...input, handle: undefined, game_id: game }, 'NOT_FOUND'],
   [a, { ...input, evidence: '' }, 'INVALID_INPUT'],
   [a, { ...input, evidence: 'first\nsecond' }, 'INVALID_INPUT'],
   [a, { ...input, evidence: 'x'.repeat(201) }, 'INVALID_INPUT'],
   [a, { ...input, evidence: 'mail\u001b[2J' }, 'INVALID_INPUT'],
   [a, { ...input, note: 'x'.repeat(701) }, 'INVALID_INPUT'],
  ] as const) await expect(owner.intake(actor, value)).rejects.toMatchObject({ code });
  expect(await count()).toBe(before);
  const byHandle = await owner.intake(a, input), byId = await owner.intake(a, { ...input, handle: undefined, user_id: b });
  expect(await rows('select reporter_id,reported_id,content from public.reports where id=any($1)', [[byHandle.id, byId.id]])).toEqual([
   { reporter_id: a, reported_id: b, content: input.handle }, { reporter_id: a, reported_id: b, content: input.handle }]);
 }, 30000);

 it('reads only the actor’s moderation and appeal notices with safe fields and exact bigint pages', async () => {
  const [a, b] = [await user('notice-a'), await user('notice-b')];
  const report = await safety.report(a, { target: 'player', user_id: b, category: 'other' });
  const { action_id } = await owner.act(report.id, { action: 'warning', facts: 'A recorded incident.', rule: 'Terms: play fairly.' });
  await owner.appeal(action_id!, { status: 'upheld', note: 'We reviewed the supplied information.' });
  const initial = await accounts.notices(b);
  expect(initial.notices.map(row => row.kind)).toEqual(['appeal', 'moderation']);
  expect(initial.notices).toEqual([
   { id: expect.any(String), created_at: expect.any(String), kind: 'appeal', action_id, status: 'upheld', text: 'We reviewed the supplied information.' },
   { id: expect.any(String), created_at: expect.any(String), kind: 'moderation', action_id, action: 'warning', text: `What happened: A recorded incident.\nThe rule: Terms: play fairly.\n${APPEAL}`, ends_at: null },
  ]);
  await admin.query("insert into public.notifications(user_id,kind,payload) values($1,'turn',$2)", [b, { secret: 'unrelated-game' }]);
  await admin.query(`insert into public.notifications(id,user_id,kind,payload,created_at)
   select 9007199254740993+i,$1,'moderation',$2,'2026-10-20T12:00:00Z' from generate_series(0,22) i`, [b, { action_id: 7, action: 'warning', statement: '<b>Reason</b>', ends_at: null, report_id: report.id, user_id: a, private_mark: 'private-note', evidence: 'private-evidence' }]);
  const first = await accounts.notices(b), ids = Array.from({ length: 23 }, (_, i) => String(9007199254741015n-BigInt(i)));
  expect(first.notices.map(row => row.id)).toEqual(ids.slice(0,20));
  expect(first.next_notices_before).toBe(ids[19]);
  const last = await accounts.notices(b, first.next_notices_before!);
  expect(last.notices.map(row => row.id)).toEqual([...ids.slice(20), ...initial.notices.map(row=>row.id)]);
  expect(last.next_notices_before).toBeNull();
  expect(await accounts.notices(a)).toEqual({ notices: [], next_notices_before: null });
  expect(await accounts.notices(b, '1')).toEqual({ notices: [], next_notices_before: null });
  const visible = JSON.stringify(first);
  for (const secret of [a, b, 'private-note', 'private-evidence', 'unrelated-game', 'report_id', 'payload']) expect(visible).not.toContain(secret);
  expect(Object.keys(first.notices[0]).sort()).toEqual(['action','action_id','created_at','ends_at','id','kind','text']);
  for (const cursor of ['0', '-1', '01', '1.2', '1e3', '9223372036854775808', 'x', '1'.repeat(100)]) await expect(accounts.notices(b,cursor)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(accounts.notices(b,'9223372036854775807')).resolves.toEqual(first);
  for (const column of ['read_at','expires_at']) await expect(runtime.query(`select ${column} from public.notifications limit 0`)).rejects.toMatchObject({code:'42501'});
 }, 30000);

 it('orders exact bigint notice IDs numerically across a digit boundary and continues the cursor', async () => {
  const actor = await user(), older = '999999999999999999', newer = '1000000000000000000';
  await admin.query(`insert into public.notifications(id,user_id,kind,payload,created_at)
   values($1::bigint,$3,'moderation',$4,'2026-10-20T12:00:00Z'),($2::bigint,$3,'moderation',$4,'2026-10-20T12:00:00Z')`,
   [older, newer, actor, { action_id: 7, action: 'warning', statement: 'A safe reason.', ends_at: null, user_id: actor, report_id: 'private-report', evidence: 'private-evidence' }]);
  const first = await accounts.notices(actor);
  expect(first.notices).toEqual([newer, older].map(id => ({ id, created_at: '2026-10-20T12:00:00.000Z', kind: 'moderation', action_id: 7, action: 'warning', text: 'A safe reason.', ends_at: null })));
  expect(first.next_notices_before).toBeNull();
  expect(await accounts.notices(actor, newer)).toEqual({ notices: [first.notices[1]], next_notices_before: null });
  expect(await accounts.notices(actor, older)).toEqual({ notices: [], next_notices_before: null });
  for (const secret of [actor, 'private-report', 'private-evidence', 'user_id', 'report_id', 'payload']) expect(JSON.stringify(first)).not.toContain(secret);
 }, 30000);

 it('refuses malformed stored notice text without exposing its payload', async () => {
  const actor = await user('notice-bad');
  await admin.query("insert into public.notifications(user_id,kind,payload) values($1,'moderation',$2)", [actor, { action_id: 1, action: 'warning', statement: { evidence: 'private' }, ends_at: null }]);
  await expect(accounts.notices(actor)).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'An account notice could not be read' });
 });

 it('the files of supabase/ops/reports do the same as the owner tool, and refuse an empty form', async () => {
  const file = (name: string) => readFile(new URL(`../../supabase/ops/reports/${name}.sql`, import.meta.url), 'utf8');
  /** One file as the owner runs it: the values between the two lines are filled in. */
  const run = async (name: string, values: Record<string, string> = {}) => {
   let sql = await file(name);
   for (const [key, value] of Object.entries(values)) { const next = sql.replace(new RegExp(`^(  ${key} \\w+ := )[^;]*;`, 'm'), (_, head: string) => `${head}${value};`); expect(next, key).not.toBe(sql); sql = next; }
   return admin.query(sql);
  };
  const [a, b, c, d] = [await user('byhand'), await user('shout'), await user('sentby'), await user('minor')];
  const report = async (who: string, category = 'harassment') => (await safety.report(a, { target: 'player', user_id: who, category })).id;
  const [one, two, three, four] = [await report(b), await report(c), await report(b), await report(b, 'child_safety_or_illegal')], ours = (list: { [key: string]: unknown }[], key: string) => list.map(row => Number(row[key])).filter(n => [one, two, three, four].includes(n));
  expect(ours((await run('1-list')).rows, 'report')).toEqual(ours(await owner.queue(), 'id')); expect(ours((await run('1-list')).rows, 'report')[0]).toBe(four);
  for (const name of ['2-act', '3-keep', '4-delete-account', '5-take-back']) await expect(run(name), name).rejects.toThrow();
  const words = { facts: "'You sent the same words again and again.'", the_rule: "'Terms: no harassment.'" };
  const named = async (who: string) => ({ player_name: `'${await handleOf(who) ?? '-'}'` });
  await expect(run('2-act', { report_number: String(one), ...await named(b), what: "'suspension'", ...words })).rejects.toThrow('days belongs to a suspension');
  await expect(run('2-act', { report_number: String(one), ...await named(c), what: "'none'" })).rejects.toThrow('about another name');
  await expect(run('2-act', { report_number: String(one), ...await named(b), what: 'null' })).rejects.toThrow('what is none');
  // The same report handled by the tool for one player and by the file for the other: the rows are the same.
  for (const [action, days] of [['suspension', 7], ['hide', undefined]] as const) {
   const mine = action === 'suspension' ? one : three, theirs = action === 'suspension' ? two : await report(c);
   await run('2-act', { report_number: String(mine), ...await named(b), what: `'${action}'`, ...(days && { days: String(days) }), ...words });
   await owner.act(theirs, { action, ...(days && { days }), facts: 'You sent the same words again and again.', rule: 'Terms: no harassment.' });
   const left = async (who: string, id: number) => rows(`select m.action,m.statement,m.by,m.appeal_status,m.handle is not null as took,round(extract(epoch from m.ends_at-m.created_at)/86400) as days,r.status,r.outcome,r.reviewed_at is not null as reviewed,
     u.banned_until is not null as banned,p.handle,(select h.reason from public.reserved_handles h where h.handle=m.handle) as reserved,n.payload->>'statement'=m.statement as told,(n.payload->>'action_id')::bigint=m.id as named
    from public.reports r join public.mod_actions m on m.report_id=r.id join auth.users u on u.id=m.user_id join public.profiles p on p.id=u.id
    join public.notifications n on n.user_id=u.id and n.payload->>'action'=m.action where r.id=$2 and u.id=$1`, [who, id]);
   const done = await left(b, mine), same = await left(c, theirs), name = await handleOf(b); // only the players' own names differ
   expect(done).toHaveLength(1); expect(done).toEqual(same.map(row => ({ ...row, handle: name }))); expect(name === null).toBe(action === 'hide');
  }
  expect((await accounts.notices(b)).notices).toHaveLength(2); // the player can read both
  await expect(run('2-act', { report_number: String(one), what: "'none'" })).rejects.toThrow('no open report');
  // Taking both back: the file for one player, the tool for the other.
  const acts = async (who: string) => (await rows('select id::int from public.mod_actions where user_id=$1 order by id', [who])).map(row => row.id as number), took = (await rows('select handle from public.mod_actions where user_id=$1 and handle is not null', [b]))[0].handle;
  for (const [i, action] of (await acts(b)).entries()) {
   await expect(run('5-take-back', { action_number: String(action), player_name: "'somebody'", answer: "'You were right.'" })).rejects.toThrow('about another name');
   await run('5-take-back', { action_number: String(action), ...await named(b), answer: "'You were right.'" }); await owner.appeal((await acts(c))[i], { status: 'reversed', note: 'You were right.' });
   const left = async (who: string, id: number) => rows(`select m.appeal_status,m.appeal_note,m.ends_at<=now() as ended,u.banned_until,p.handle=m.handle as back,(select count(*)::int from public.reserved_handles h where h.handle=m.handle) as reserved,n.payload->>'note' as told
     from public.mod_actions m join auth.users u on u.id=m.user_id join public.profiles p on p.id=u.id join public.notifications n on n.user_id=u.id and n.kind='appeal' and (n.payload->>'action_id')::bigint=m.id where m.id=$2 and u.id=$1`, [who, id]);
   const done = await left(b, action); expect(done).toHaveLength(1); expect(done).toEqual(await left(c, (await acts(c))[i])); expect(done[0]).toMatchObject({ appeal_status: 'reversed', ended: true, banned_until: null, told: 'You were right.' });
   await expect(run('5-take-back', { action_number: String(action), ...await named(b), answer: "'Again.'" })).rejects.toThrow('taken back already');
  }
  expect(await handleOf(b)).toBe(took); expect((await accounts.notices(b)).notices).toHaveLength(4);
  await expect(run('3-keep', { report_number: String(four), ...await named(c), reference: "'NCA-1'" })).rejects.toThrow('about another name');
  await run('3-keep', { report_number: String(four), ...await named(b), reference: "'NCA-1'" });
  expect(await rows('select nca_reference,hold_until>now()+interval \'364 days\' as kept from public.reports where id=$1', [four])).toEqual([{ nca_reference: 'NCA-1', kept: true }]);
  // The deletion by hand: the wrong name stops it, a kept report holds it back, the daily job does the rest.
  await expect(run('4-delete-account', { player: `'${d}'`, player_name: "'somebody'" })).rejects.toThrow('another name');
  const game = await friend(d, a);
  await run('4-delete-account', { player: `'${d}'`, player_name: `'${await handleOf(d)}'` }); await run('4-delete-account', { player: `'${b}'`, player_name: `'${took}'` });
  await runDeletions(new GameService(new PostgresMatchStore(runtime)));
  expect((await rows('select id from auth.users where id=any($1)', [[b, d]])).map(row => row.id)).toEqual([b]);
  expect((await rows("select banned_until>now()+interval '390 days' as closed from auth.users where id=$1", [b]))[0].closed).toBe(true); // a sign-in would cancel the kept deletion
  // The same for the player who sent a kept report: the deletion waits for that report too.
  const sender = await user('sender');
  await admin.query("update public.reports set reporter_id=$1,hold_until=now()+interval '365 days' where id=$2", [sender, two]);
  await run('4-delete-account', { player: `'${sender}'`, player_name: `'${await handleOf(sender)}'` });
  expect((await rows("select banned_until>now()+interval '390 days' as closed from auth.users where id=$1", [sender]))[0].closed).toBe(true);
  expect((await games.view(a, game)).status).not.toBe('playing');
 }, 60_000);

 it('writes a statement of reasons with each action, applies it, and reverses it on appeal', async () => {
  const [a, b] = [await user('ma'), await user('nasty')];
  const id = await friend(a, b), old = (await handleOf(b))!;
  const report = async (category = 'offensive_handle') => (await safety.report(a, { target: 'handle', user_id: b, category })).id;
  const first = await report();
  await expect(owner.act(first, { action: 'hide', facts: 'The handle insults a group.' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(owner.act(first, { action: 'rename', facts: 'x', rule: 'y' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const { action_id } = await owner.act(first, { action: 'hide', facts: 'Your handle insults a group of people.', rule: 'Terms: handles must not insult anyone.' });
  expect((await rows('select action,statement,by,report_id::int,handle from public.mod_actions where id=$1', [action_id]))[0]).toEqual({ action: 'hide', by: 'owner', report_id: first, handle: old,
   statement: `What happened: Your handle insults a group of people.\nThe rule: Terms: handles must not insult anyone.\n${APPEAL}` });
  expect((await rows(`select payload from public.notifications where user_id=$1 and kind='moderation'`, [b]))[0].payload).toMatchObject({ action_id, action: 'hide' });
  expect((await rows('select status,outcome,reviewed_at is not null as reviewed from public.reports where id=$1', [first]))[0]).toEqual({ status: 'closed', outcome: 'hide', reviewed: true });
  expect([await handleOf(b), (await games.view(a, id)).opponent?.handle]).toEqual([null, null]);
  expect(await rows('select handle_at_start from public.game_players where game_id=$1 and user_id=$2', [id, b])).toEqual([{ handle_at_start: null }]);
  expect(await rows('select reason from public.reserved_handles where handle=$1', [old])).toEqual([{ reason: 'blocked' }]);
  await expect(accounts.setHandle(b, { handle: old })).rejects.toMatchObject({ code: 'HANDLE_TAKEN' });
  expect((await accounts.setHandle(b, { handle: `nice-${tag}` })).handle).toBe(`nice-${tag}`); // the player picks again at once
  await owner.appeal(action_id!, { status: 'open', note: 'The player says it is a family name.' });
  await owner.appeal(action_id!, { status: 'reversed', note: 'It is a family name.' });
  expect(await handleOf(b)).toBe(old);
  expect(await rows('select reason from public.reserved_handles where handle=any($1) order by reason', [[old, `nice-${tag}`]])).toEqual([{ reason: 'old' }]);
  expect((await rows('select appeal_status,appeal_note,ends_at is not null as ended from public.mod_actions where id=$1', [action_id]))[0]).toEqual({ appeal_status: 'reversed', appeal_note: 'It is a family name.', ended: true });
  await expect(owner.appeal(action_id!, { status: 'upheld', note: 'x' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  // A rename gives a handle that the owner chooses; a suspension bans through Supabase Auth until its end; none closes the report.
  await owner.act(await report(), { action: 'rename', handle: `player-${tag}`, facts: 'Your handle insults a group of people.', rule: 'Terms: handles.' });
  expect(await handleOf(b)).toBe(`player-${tag}`);
  const ban = await owner.act(await report('harassment'), { action: 'suspension', days: 7, facts: 'You sent the same preset to harass a player.', rule: 'Terms: no harassment.' });
  const banned = async () => (await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until;
  expect(Math.abs((await banned()).getTime() - later(7).getTime())).toBeLessThan(60_000);
  await owner.appeal(ban.action_id!, { status: 'reversed', note: 'Wrong player.' });
  expect(await banned()).toBeNull();
  const none = await report('other');
  expect(await owner.act(none, { action: 'none' })).toEqual({ action_id: null });
  expect((await rows('select status,outcome from public.reports where id=$1', [none]))[0]).toEqual({ status: 'closed', outcome: 'none' });
  expect((await owner.show(first)).actions).toHaveLength(3);
 }, 30000);

 it('keeps the latest end when a shorter suspension overlaps it', async () => {
  const [a, b] = [await user(), await user()];
  const suspend = async (days: number) => {
   const report = await safety.report(a, { target: 'player', user_id: b, category: 'harassment' });
   return (await owner.act(report.id, { action: 'suspension', days, facts: 'Repeated harassment.', rule: 'Terms: no harassment.' })).action_id!;
  };
  const long = await suspend(30);
  const end = (await rows('select ends_at from public.mod_actions where id=$1', [long]))[0].ends_at;
  await suspend(1);
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toEqual(end);
 });

 it.each([[1, 30, 1], [30, 1, 1], [30, 1, 0]])('keeps other active suspensions after appeal (%i, %i, reverse %i)', async (firstDays, secondDays, reversed) => {
  const [a, b] = [await user(), await user()];
  const actions: number[] = [];
  for (const days of [firstDays, secondDays]) {
   const report = await safety.report(a, { target: 'player', user_id: b, category: 'harassment' });
   actions.push((await owner.act(report.id, { action: 'suspension', days, facts: 'Repeated harassment.', rule: 'Terms: no harassment.' })).action_id!);
  }
  const kept = actions[1 - reversed];
  const end = (await rows('select ends_at from public.mod_actions where id=$1', [kept]))[0].ends_at;
  await owner.appeal(actions[reversed], { status: 'reversed', note: 'Wrong player.' });
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toEqual(end);
  await owner.appeal(kept, { status: 'open', note: 'Please review.' });
  await owner.appeal(kept, { status: 'upheld', note: 'The action stands.' });
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toEqual(end);
  await owner.appeal(kept, { status: 'reversed', note: 'New evidence.' });
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toBeNull();
 });

 it('clears the ban after appeal when the other suspension has expired', async () => {
  const [a, b] = [await user(), await user()];
  const actions: number[] = [];
  for (const days of [30, 1]) {
   const report = await safety.report(a, { target: 'player', user_id: b, category: 'harassment' });
   actions.push((await owner.act(report.id, { action: 'suspension', days, facts: 'Repeated harassment.', rule: 'Terms: no harassment.' })).action_id!);
  }
  await admin.query("update public.mod_actions set ends_at=now()-interval '1 day' where id=$1", [actions[0]]);
  await owner.appeal(actions[1], { status: 'reversed', note: 'Wrong player.' });
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toBeNull();
 });

 it.each(['suspension', 'appeal'])('holds the account lock for a %s', async action => {
  const [a, b] = [await user(), await user()];
  const report = async () => safety.report(a, { target: 'player', user_id: b, category: 'harassment' });
  const input = { action: 'suspension', days: 30, facts: 'Repeated harassment.', rule: 'Terms: no harassment.' };
  const first = await owner.act((await report()).id, input), next = await report();
  const blocker = await admin.connect(), observer = new pg.Client({ connectionString: own.href });
  await observer.connect();
  let pending: Promise<unknown> | undefined;
  try {
   await blocker.query('begin');
   await owner.store.lockAccounts(blocker, [b]);
   pending = Promise.allSettled([action === 'suspension' ? owner.act(next.id, { ...input, days: 1 })
    : owner.appeal(first.action_id!, { status: 'reversed', note: 'Wrong player.' })]);
   let blocked = false;
   for (let i = 0; i < 100 && !blocked; i++) {
    blocked = (await observer.query("select from pg_stat_activity where datname=current_database() and wait_event='advisory'")).rowCount! > 0;
    if (!blocked) await new Promise(resolve => setTimeout(resolve, 10));
   }
   expect(blocked).toBe(true);
  } finally {
   await blocker.query('rollback'); blocker.release();
   const result = await pending;
   await observer.end();
   expect(result).toEqual([{ status: 'fulfilled', value: action === 'suspension' ? { action_id: expect.any(Number) } : undefined }]);
  }
  const end = (await rows('select ends_at from public.mod_actions where id=$1', [first.action_id]))[0].ends_at;
  expect((await rows('select banned_until from auth.users where id=$1', [b]))[0].banned_until).toEqual(action === 'suspension' ? end : null);
 });

 it.each([['2026-03-01T12:00:00Z', 167], ['2026-10-25T12:00:00Z', 169]])('uses UTC for a 7-day grace from %s', async (at, localHours) => {
  const local = new pg.Client({ connectionString: own.href, options: '-c timezone=America/Los_Angeles' });
  await local.connect();
  try {
   expect((await runtime.query('show timezone')).rows[0].TimeZone).toBe('UTC');
   const sql = "select (extract(epoch from (($1::timestamptz + interval '7 days') - $1::timestamptz)) / 3600)::int as hours";
   expect((await runtime.query(sql, [at])).rows[0].hours).toBe(168);
   expect((await local.query(sql, [at])).rows[0].hours).toBe(localHours);
  } finally { await local.end(); }
 });

 it('asks for a deletion with a 7-day grace that a sign-in cancels, and holds a reported player’s data', async () => {
  const [x, y, z] = [await user('del'), await user('held'), await user('rpc')];
  const asked = await accounts.requestDeletion(x);
  expect(new Date(asked.deletion!.run_after).getTime() - new Date(asked.deletion!.requested_at).getTime()).toBe(7 * DAY);
  expect((await accounts.requestDeletion(x)).deletion).toEqual(asked.deletion); // a second request keeps the date
  await admin.query('insert into auth.sessions(user_id) values($1)', [x]); // a new sign-in
  expect((await accounts.profile(x)).deletion).toBeNull();
  expect((await accounts.requestDeletion(x)).deletion).not.toBeNull(); // after a cancel, a new grace
  expect((await accounts.cancelDeletion(x)).deletion).toBeNull();
  // The website's "Delete my account" asks for the same deletion.
  const rpc = async () => { const client = await admin.connect(); try { await client.query('begin'); await client.query("select set_config('request.jwt.claim.sub',$1,true)", [z]); await client.query('select public.delete_my_account()'); await client.query('commit'); } finally { client.release(); } };
  await rpc(); const kept = (await accounts.profile(z)).deletion; await rpc();
  expect([kept?.run_after, (await accounts.profile(z)).deletion]).toEqual([expect.any(String), kept]);
  expect(await rows('select count(*)::int as n from auth.users where id=$1', [z])).toEqual([{ n: 1 }]);
  // An NCA hold on a report against the player: the deletions job skips the player (src/online/jobs.db.test.ts), and the player is not told.
  await accounts.requestDeletion(y);
  const report = await safety.report(x, { target: 'player', user_id: y, category: 'child_safety_or_illegal' });
  const { hold_until } = await owner.hold(report.id, { nca_reference: 'NCA-TEST-1' });
  expect(Math.abs(new Date(hold_until).getTime() - later(365).getTime())).toBeLessThan(60_000);
  expect((await owner.hold(report.id, { nca_reference: 'NCA-TEST-1', days: 30 })).hold_until).toBe(hold_until); // a hold only grows
  expect(Object.keys((await accounts.profile(y)).deletion!)).toEqual(['requested_at', 'run_after']);
 }, 30000);

 it.each(['first request', 'request after cancel'])('keeps a 168-hour grace in Los Angeles: %s', async request => {
  const actor = await user(), client = await admin.connect();
  try {
   await client.query('begin');
   await client.query("set local timezone = 'America/Los_Angeles'");
   if (request === 'request after cancel') await client.query(`insert into public.account_deletions(user_id,requested_at,run_after,cancelled_at)
    values($1,now()-interval '1 year',now()-interval '1 day',now())`, [actor]);
   await client.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
   const rpc = async () => {
    await client.query('set local role authenticated');
    expect((await client.query('select current_user as role')).rows[0].role).toBe('authenticated');
    await client.query('select public.delete_my_account()');
    expect((await client.query('show timezone')).rows[0].TimeZone).toBe('America/Los_Angeles');
    await client.query('reset role');
   };
   await rpc();
   const deletion = async () => (await client.query(`select requested_at,run_after,cancelled_at,
    extract(epoch from run_after-requested_at)::float8 as seconds from public.account_deletions where user_id=$1`, [actor])).rows[0];
   const first = await deletion();
   expect(first.seconds).toBe(168 * 3600);
   expect(first.cancelled_at).toBeNull();
   if (request === 'request after cancel') expect(first.requested_at.getTime()).toBe((await client.query('select now() as at')).rows[0].at.getTime());
   await rpc();
   expect(await deletion()).toEqual(first);
  } finally { await client.query('rollback'); client.release(); }
 });

 it.each(['2026-03-07T12:00:00Z', '2026-10-31T12:00:00Z'])('keeps the deletion default at 168 hours across the clock change from %s', async at => {
  const client = await admin.connect();
  try {
   await client.query('begin');
   await client.query("set local timezone = 'America/Los_Angeles'");
   const { expression } = (await client.query(`select pg_get_expr(d.adbin,d.adrelid) as expression
    from pg_attrdef d join pg_attribute a on a.attrelid=d.adrelid and a.attnum=d.adnum
    where d.adrelid='public.account_deletions'::regclass and a.attname='run_after'`)).rows[0];
   // The function uses the database clock. Use fixed dates in its stored insert default.
   const fixed = expression.replace('now()', '$1::timestamptz');
   expect((await client.query(`select extract(epoch from (${fixed})-$1::timestamptz)::float8 as seconds`, [at])).rows[0].seconds).toBe(168 * 3600);
  } finally { await client.query('rollback'); client.release(); }
 });

 it('keeps alert choices with defaults and partial changes', async () => {
  const x = await user(), before = await user();
  // The "your turn" emails are off: the choices are those of the servers before 0030, and no email choice is stored.
  const off = new AccountService(accounts.store, false);
  expect(await off.notificationPrefs(before)).toEqual({ turn: { email: true, push: false }, reminder: { email: true, push: false }, game_finished: { email: false, push: false } });
  await Promise.all([off.setNotificationPrefs(before, { turn: { push: true } }), off.setNotificationPrefs(before, { turn: { email: false } })]);
  expect(await off.setNotificationPrefs(before, { game_finished: { email: true } })).toEqual({ turn: { email: false, push: true }, reminder: { email: true, push: false }, game_finished: { email: true, push: false } });
  await off.here(before);
  expect((await admin.query('select email_choice from public.notification_prefs where user_id=$1 and email_choice is not null', [before])).rows).toEqual([]);
  expect((await admin.query('select from public.alert_state where user_id=$1', [before])).rows).toEqual([]);
  const on = new AccountService(accounts.store, true);
  expect(await on.notificationPrefs(x)).toEqual({ turn: { email: false, push: false }, reminder: { email: false, push: false }, game_finished: { email: false, push: false } });
  await Promise.all([on.setNotificationPrefs(x, { turn: { push: true } }), on.setNotificationPrefs(x, { turn: { email: true } })]);
  expect((await on.setNotificationPrefs(x, { game_finished: { email: true } }))).toEqual({ turn: { email: true, push: true }, reminder: { email: false, push: false }, game_finished: { email: true, push: false } });
  // The push choice alone stores no email choice, so nobody can take it for a yes.
  await on.setNotificationPrefs(x, { reminder: { push: true } });
  expect((await admin.query("select email_choice,push from public.notification_prefs where user_id=$1 and kind='reminder'", [x])).rows).toEqual([{ email_choice: null, push: true }]);
  for (const bad of [{ digest: { email: true } }, { turn: { sms: true } }, { turn: { email: 'no' } }]) await expect(on.setNotificationPrefs(x, bad), JSON.stringify(bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
 });

 it('gives the runtime role what the services need and no more', async () => {
  for (const statement of [
   'select * from public.mod_actions', 'select note from public.reports', 'update public.reports set hold_until=null',
   "insert into public.reports(source,target,category) values('automatic','player','other')",
   "insert into public.reserved_handles(handle,reason) values('free-me','old')", 'delete from public.reserved_handles',
   'update public.account_deletions set done_at=now()', 'delete from public.account_deletions', 'update public.profiles set rating=1',
   // The grace is a trust boundary: no date written by this role (where false: refused before any row is read).
   'insert into public.account_deletions(user_id,run_after) select gen_random_uuid(),now() where false', 'update public.account_deletions set run_after=now() where false',
   'update public.account_deletions set requested_at=now() where false',
   'select avatar_url from public.profiles', 'select * from auth.sessions', 'update auth.users set banned_until=null',
  ]) await expect(runtime.query(statement), statement).rejects.toMatchObject({ code: '42501' });
  // The report delete is for the daily cleanup only (runtime-role.sql, tenth block): a fresh or held report stays.
  const [a, b] = [await user(), await user()];
  const report = async (age: string, hold: string | null) => Number((await rows(`insert into public.reports(reporter_id,reported_id,target,category,created_at,hold_until)
   values($1,$2,'player','other',now()-$3::interval,now()+$4::interval) returning id`, [a, b, age, hold]))[0].id);
  const [fresh, held, expired] = [await report('1 day', null), await report('13 months', '30 days'), await report('13 months', null)];
  expect((await runtime.query('delete from public.reports where id=any($1)', [[fresh, held]])).rowCount).toBe(0);
  await cleanup(games);
  expect((await rows('select id::int from public.reports where id=any($1) order by id', [[fresh, held, expired]])).map(row => row.id)).toEqual([fresh, held]);
  expect((await runtime.query('delete from public.reports')).rowCount).toBe(0);
 });

 it.each(['source', 'compiled'])('runs the %s owner command line over the same functions', async mode => {
  const artifact = await mkdtemp(join(tmpdir(), 'kingdown-operator-'));
  try {
  if (mode === 'compiled') await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../../tools/mod-build.mjs', import.meta.url)), artifact]);
  const entry = mode === 'compiled' ? [join(artifact, 'mod.mjs')] : ['--import', 'tsx', fileURLToPath(new URL('../../tools/mod.ts', import.meta.url))];
  if (mode === 'compiled') {
   for (const target of [
    'postgresql://postgres:private-value@db.utqzovjmclfyojedmwok.supabase.co/postgres?sslmode=require',
    'postgresql://postgres:private-value@db.puhspsyjyzaghmgtkzqd.supabase.co/postgres?sslmode=require&host=other.example',
   ]) {
    await expect(promisify(execFile)(process.execPath, [...entry, 'list'], { cwd: artifact, timeout: 3000,
     env: { ...process.env, KINGDOWN_ADMIN_DATABASE_URL: target } })).rejects.toMatchObject({ code: 1,
      stderr: expect.stringContaining('Compiled moderation requires the isolated staging admin database with verified TLS') });
   }
  }
  const [a, b] = [await user(`cli-${mode}`), await user(`clo-${mode}`)];
  const mod = (...args: string[]) => promisify(execFile)(process.execPath, [...entry, ...args], { cwd: mode === 'compiled' ? artifact : undefined, env: { ...process.env, KINGDOWN_ADMIN_DATABASE_URL: own.href } });
  const { id } = JSON.parse((await mod('intake', a, '--target', 'player', '--user', b, '--category', 'other', '--evidence', 'support/cli-01', '--note', 'Seen in the CLI.')).stdout);
  // A note that came in before the service refused controls: the output escapes them, and the JSON keeps the text.
  const raw = 'Old \u009b2J \u202e\u007f note.', old = Number((await rows(`insert into public.reports(reporter_id,reported_id,target,category,note) values($1,$2,'player','other',$3) returning id`, [a, b, raw]))[0].id);
  const listed = (await mod('list')).stdout;
  expect(listed).not.toMatch(/[\u007f-\u009f\u202e]/);
  expect(JSON.parse(listed).find((entry: { id: number }) => entry.id === old)).toMatchObject({ note: raw });
  expect(JSON.parse(listed).find((entry: { id: number }) => entry.id === id)).toMatchObject({ category: 'other', note: 'Support evidence: support/cli-01\nSeen in the CLI.' });
  const action = JSON.parse((await mod('act', String(id), 'warning', '--facts', 'You left games.', '--rule', 'Terms: play on.')).stdout);
  expect(action.action_id).toEqual(expect.any(Number));
  await mod('appeal', String(action.action_id), 'open', '--note', 'The player disputes the report.');
  await mod('appeal', String(action.action_id), 'reversed', '--note', 'The supplied time did not match.');
  expect(JSON.parse((await mod('show', String(id))).stdout)).toMatchObject({ id, reporter_id: a, reported_id: b, status: 'closed', outcome: 'warning',
   note: 'Support evidence: support/cli-01\nSeen in the CLI.', actions: [{ id: action.action_id, action: 'warning', appeal_status: 'reversed' }] });
  expect((await accounts.notices(b)).notices).toMatchObject([{ kind: 'appeal', action_id: action.action_id, status: 'reversed' }, { kind: 'moderation', action_id: action.action_id }]);
  const statement = (await accounts.notices(b)).notices.find(notice => notice.kind === 'moderation')!.text;
  expect(statement).toContain(mode === 'compiled' ? 'https://kingdown-staging.vercel.app/support.html#appeals' : 'https://kingdown.dev/support.html#appeals');
  if (mode === 'compiled') expect(statement).not.toContain('https://kingdown.dev');
  expect(JSON.stringify(await accounts.notices(b))).not.toContain('support/cli-01');
  expect((await accounts.notices(a)).notices).toEqual([]);
  await expect(mod('act', String(id), 'ban')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('INVALID_INPUT') });
  } finally { await rm(artifact, { recursive: true, force: true }); }
 }, 30000);
});
