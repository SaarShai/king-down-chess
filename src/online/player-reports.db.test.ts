/** The files in tools/player-reports are what the owner runs by hand on the database. Each must do the same as the service.
 * Opt-in; PLUGIN_TEST_DATABASE_URL must name a disposable local PostgreSQL database. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresMatchStore } from '../match/store';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { AccountService } from './accounts';
import { SafetyService } from './safety';
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const text = (name: string) => readFile(new URL(`../../tools/player-reports/${name}.sql`, import.meta.url), 'utf8');

suite('the files that the owner runs for player reports', () => {
 let db: pg.Pool, safety: SafetyService, accounts: AccountService, sender: string;
 const user = async (handle: string | null) => {
  const id = randomUUID(); await db.query('insert into auth.users(id) values($1)', [id]);
  await db.query('update public.profiles set handle=$2 where id=$1', [id, handle]); return id;
 };
 const report = async (about: string, input: object = { target: 'handle', category: 'offensive_handle' }) => (await safety.report(sender, { user_id: about, ...input })).id;
 /** Fill in the lines at the top, as the owner does. */
 const run = async (name: string, lines: Record<string, string | number>) => {
  let sql = await text(name);
  for (const [line, value] of Object.entries(lines)) {
   const before = sql;
   sql = sql.replace(new RegExp(`^(  ${line} \\w+ := )[^;]*;`, 'm'), (_, start: string) => start + (typeof value === 'number' ? value : `$t$${value}$t$`) + ';');
   expect(sql, line).not.toBe(before);
  }
  await db.query(sql);
 };
 /** All that an answer leaves behind, without the numbers and times that differ in each run. */
 const left = async (player: string, id: number) => {
  const all = async (sql: string, value: unknown) => (await db.query(sql, [value])).rows;
  return {
   report: await all('select status,outcome,reviewed_at is not null as read from public.reports where id=$1', id),
   actions: await all('select action,statement,by,handle,appeal_status,appeal_note,round(extract(epoch from ends_at-now())/3600) as hours from public.mod_actions where user_id=$1 order by id', player),
   name: await all('select handle,handle_changed_at from public.profiles where id=$1', player),
   kept: await all('select handle,reason from public.reserved_handles where user_id=$1', player),
   banned: await all('select round(extract(epoch from banned_until-now())/3600) as hours from auth.users where id=$1', player),
   told: await all(`select kind,payload-'action_id'-'ends_at' as payload,round(extract(epoch from (payload->>'ends_at')::timestamptz-now())/3600) as hours from public.notifications where user_id=$1 order by id`, player),
  };
 };
 beforeAll(async () => {
  db = new pg.Pool({ connectionString: (await ownTestDatabase('playerreports')).href, max: 2 });
  const store = new PostgresMatchStore(db); safety = new SafetyService(store); accounts = new AccountService(store); sender = await user('sender');
 }, 120000);
 afterAll(async () => { await db?.end(); });

 // First: the list holds each open report, so this test needs the new, empty database.
 it('lists the same open reports as the service, child safety first', async () => {
  const [a, b, c] = [await user('ann-a'), await user('bob-b'), await user(null)];
  await report(a, { target: 'player', category: 'leaving_or_stalling', note: "It's slow" });
  await report(b, { target: 'player', category: 'child_safety_or_illegal' });
  await report(b, { target: 'player', category: 'child_safety_or_illegal', intimate_image: true });
  await safety.act(await report(c, { target: 'player', category: 'other' }), { action: 'none' });
  const queue = await safety.queue(), seen = (await db.query(await text('1-look'))).rows;
  expect(seen.map(row => Number(row.report))).toEqual(queue.map(row => row.id));
  expect(seen.map(row => [row.reason, row.about_player, row.from_player, row.what_they_wrote, row.open_about_player])).toEqual([
   ['INTIMATE PICTURE', 'bob-b', 'sender', null, '2'], ['CHILD SAFETY OR ILLEGAL', 'bob-b', 'sender', null, '2'], ['leaving or stalling', 'ann-a', 'sender', "It's slow", '1']]);
  expect(seen[0].remove_before).toEqual(queue[0].take_down_by); expect(seen[1].remove_before).toBeNull();
 });
 it.each([
  ['nothing', { action: 'none' }, {}],
  ['warning', { action: 'warning', facts: "You didn't stop.", rule: 'Be kind.' }, { what_happened: "You didn't stop.", which_rule: 'Be kind.' }],
  ['hide name', { action: 'hide', facts: 'Your name is a slur.', rule: 'No slurs.' }, { what_happened: 'Your name is a slur.', which_rule: 'No slurs.' }],
  ['suspend', { action: 'suspension', facts: 'Threats.', rule: 'No threats.', days: 30 }, { what_happened: 'Threats.', which_rule: 'No threats.', days: 30 }],
 ] as [string, { action: string }, Record<string, string | number>][])('"%s" leaves the same behind as the service, and taking it back too', async (what, service, lines) => {
  const tag = what.slice(0, 4).trim(), [one, two] = [`one-${tag}`, `two-${tag}`];
  const [mine, theirs] = [await user(one), await user(two)], [r1, r2] = [await report(mine), await report(theirs)];
  await run('2-answer', { report_number: r1, what_to_do: what, ...lines }); await safety.act(r2, service);
  const same = async () => {
   const own = JSON.parse(JSON.stringify(await left(mine, r1)).replaceAll(one, two)); expect(own).toEqual(JSON.parse(JSON.stringify(await left(theirs, r2)))); return own;
  };
  const state = await same();
  expect(state.report).toEqual([{ status: 'closed', outcome: service.action, read: true }]);
  expect(state.name[0].handle).toBe(what === 'hide name' ? null : two); expect(state.banned[0].hours).toBe(what === 'suspend' ? '720' : null);
  await expect(run('2-answer', { report_number: r1, what_to_do: 'nothing' })).rejects.toThrow('no open report');
  // The player's page can read what the file wrote.
  const read = async (player: string) => (await accounts.notices(player)).notices.map(notice => ({ ...notice, id: 0, created_at: 0, action_id: 0, ...('ends_at' in notice && { ends_at: notice.ends_at && new Date(notice.ends_at).toISOString().slice(0, 13) }) }));
  expect(await read(mine)).toEqual(await read(theirs)); expect(await read(mine)).toHaveLength(what === 'nothing' ? 0 : 1);
  const action = async (player: string) => Number((await db.query('select id from public.mod_actions where user_id=$1', [player])).rows[0]?.id);
  if (what === 'nothing') return;
  await run('4-take-back', { action_number: await action(mine), answer: "We're sorry." }); await safety.appeal(await action(theirs), { status: 'reversed', note: "We're sorry." });
  const after = await same(); expect(after.name[0].handle).toBe(two); expect(after.banned[0].hours).toBeNull(); expect(after.told).toHaveLength(2);
  await expect(run('4-take-back', { action_number: await action(mine), answer: 'Again' })).rejects.toThrow('taken back already');
 });
 it('refuses an empty or wrong form and then changes nothing', async () => {
  const player = await user('form-a'), id = await report(player), before = await left(player, id);
  for (const [lines, says] of [
   [{}, 'number of the report'], [{ report_number: id }, 'what_to_do'], [{ report_number: id, what_to_do: 'ban' }, 'what_to_do'], [{ report_number: id, what_to_do: 'warning' }, 'Say what happened'],
   [{ report_number: id, what_to_do: 'suspend', what_happened: 'a', which_rule: 'b' }, 'days is only'], [{ report_number: id, what_to_do: 'nothing', days: 3 }, 'days is only'], [{ report_number: id + 99, what_to_do: 'nothing' }, 'no open report'],
  ] as [Record<string, string | number>, string][]) await expect(run('2-answer', lines), says).rejects.toThrow(says);
  await expect(db.query(await text('3-keep'))).rejects.toThrow('reference'); await expect(db.query(await text('4-take-back'))).rejects.toThrow('Write an answer');
  expect(await left(player, id)).toEqual(before);
 });
 it('keeps the data for a year, also a longer time that was set before', async () => {
  const id = await report(await user('keep-a')); await run('3-keep', { report_number: id, nca_number: 'NCA-1' });
  const kept = async () => (await db.query('select nca_reference,round(extract(epoch from hold_until-now())/86400) as days from public.reports where id=$1', [id])).rows[0];
  expect(await kept()).toEqual({ nca_reference: 'NCA-1', days: '365' });
  await safety.hold(id, { nca_reference: 'NCA-2', days: 400 }); await run('3-keep', { report_number: id, nca_number: 'NCA-3' });
  expect(await kept()).toEqual({ nca_reference: 'NCA-3', days: '400' });
 });
});
