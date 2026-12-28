/** The email to the owner about a player's report (0033), as a copy of the reviewed runtime role, with a pretend sender. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import type { Mail } from './mail';
import { createReportNotice, reportMail } from './report-notice';

const to = 'owner@example.com';

it('names no player in the email, puts child safety first, and gives each set of reports its own key', () => {
 const one = reportMail(to, [{ number: '7', urgent: false }]), two = reportMail(to, [{ number: '7', urgent: false }, { number: '9', urgent: true }]);
 expect([one.to, one.subject]).toEqual([to, 'King Down: a player report waits']);
 expect(one.text).not.toMatch(/child safety/);
 expect(two.subject).toBe('King Down: 2 player reports wait, child safety first');
 expect(two.text).toContain('One report about child safety or illegal content comes first.');
 expect(two.text).toContain('Report numbers: 9, 7.');
 expect(one.key).not.toBe(two.key);
});
it('stays short when many reports wait', () => {
 const many = reportMail(to, Array.from({ length: 200 }, (_, i) => ({ number: String(i + 1), urgent: false })));
 expect(many.subject).toBe('King Down: 200 player reports wait'); expect(many.text).toContain('19, 20 and 180 more.'); expect(many.text.length).toBeLessThan(400);
});
it('asks the database nothing without an address, without mail settings or without time for all steps', async () => {
 const pool = vi.fn();
 expect(await createReportNotice({ pool, to })(Date.now() + 25_000)).toEqual({ told: 0 });
 expect(await createReportNotice({ pool, send: vi.fn() })(Date.now() + 25_000)).toEqual({ told: 0 });
 expect(await createReportNotice({ pool, to, send: vi.fn() })(Date.now() + 3_000)).toEqual({ told: 0 });
 expect(pool).not.toHaveBeenCalled();
});

vi.setConfig({ testTimeout: 60_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
suite('the notice of a report on PostgreSQL (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, sent: Mail[];
 const role = `report_test_${randomUUID().replaceAll('-', '')}`, urgent = 'child_safety_or_illegal';
 const run = (send: (mail: Mail) => Promise<void> = async mail => { sent.push(mail); }) => createReportNotice({ pool: () => runtime, to, send })(Date.now() + 25_000);
 const older = (time: string) => admin.query(`update public.reports set told_at=told_at-$1::interval`, [time]);
 async function report(category: string, note = 'a secret note') {
  const [reporter, reported] = [randomUUID(), randomUUID()];
  for (const id of [reporter, reported]) await admin.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@example.com`]);
  return (await admin.query("insert into public.reports(reporter_id,reported_id,target,category,note) values($1,$2,'player',$3,$4) returning id", [reporter, reported, category, note])).rows[0].id as string;
 }
 beforeAll(async () => {
  own = await ownTestDatabase('reportnotice'); admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const url = new URL(own.href); url.username = role; url.password = password; runtime = new pg.Pool({ connectionString: url.href, max: 2 });
 }, 120_000);
 beforeEach(async () => { sent = []; await admin.query('delete from public.reports; delete from auth.users'); });
 afterAll(async () => {
  await runtime?.end(); if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); } finally { await admin.end(); }
 });

 it('writes one time about each kind of report, with no word of a player', async () => {
  const id = await report('harassment');
  expect(await run()).toEqual({ told: 1 }); expect(await run()).toEqual({ told: 0 });
  expect(sent).toHaveLength(1); expect(sent[0].text).toContain(`Report number: ${id}.`);
  expect(JSON.stringify(sent[0])).not.toMatch(/secret|harassment|[0-9a-f]{8}-/);
 });
 it('waits six hours after an email, but only one hour when a child safety report waits, and then names every report', async () => {
  await report('other'); await run();
  const later = await report('computer_help');
  await older('61 minutes'); expect(await run()).toEqual({ told: 0 });
  const first = await report(urgent);
  expect(await run()).toEqual({ told: 2 }); expect(sent[1].text).toContain(`Report numbers: ${first}, ${later}.`);
  await report(urgent); expect(await run()).toEqual({ told: 0 });
  await older('6 hours 1 minute'); expect(await run()).toEqual({ told: 1 });
 });
 it('tries again after a send that failed, and says nothing about a closed report', async () => {
  const id = await report(urgent), quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await run(async () => { throw new Error('Resend refused the email (500)'); })).toEqual({ told: 0 });
  expect(await run()).toEqual({ told: 1 }); quiet.mockRestore();
  await admin.query("update public.reports set told_at=null,status='closed' where id=$1", [id]);
  expect(await run()).toEqual({ told: 0 });
 });
 it('gives the server no right to read a report, and the browser no way in', async () => {
  await expect(runtime.query('select category from public.reports')).rejects.toMatchObject({ code: '42501' });
  const open = await admin.query("select r.rolname from pg_roles r where r.rolname in ('anon','authenticated') and has_function_privilege(r.rolname,'kingdown_jobs.untold_reports()','execute')");
  expect(open.rows).toEqual([]);
 });
 it('does nothing on a database without 0033', async () => {
  await admin.query('begin; drop function kingdown_jobs.untold_reports(); drop function kingdown_jobs.reports_told(bigint[]); commit');
  try { await report(urgent); expect(await run()).toEqual({ told: 0 }); expect(sent).toEqual([]); }
  finally { await admin.query(await readFile(new URL('../../supabase/migrations/0033_report_notice.sql', import.meta.url), 'utf8')); }
 });
});
