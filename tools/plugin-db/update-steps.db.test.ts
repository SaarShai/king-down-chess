/**
 * The account parts of the first update on the database of the launch (0001 to 0039, without the steps below). With every
 * switch off the server gives the same answers and asks nothing of a step that is not there. Each step works alone, twice,
 * and after 0039, and the role blocks run also when the other steps are missing.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recordingOperations } from '../../src/api/archive-readiness';
import { createIdeaWriter } from '../../src/ideas/server';
import { MatchArchive } from '../../src/match/archive';
import { GameService } from '../../src/match/service';
import { DEFAULT_OPTIONS } from '../../src/match/setup';
import { PostgresMatchStore } from '../../src/match/store';
import { AccountService } from '../../src/online/accounts';
import { cleanup } from '../../src/online/jobs';
import { createReportNotice } from '../../src/online/report-notice';
import { createTurnMessages } from '../../src/online/turn-messages';
import { applyMigration } from './apply-migration.mjs';
import { ownTestDatabase } from './own-test-db';
import { withRoleLock } from './role-lock.mjs';

const read = (file: string) => readFileSync(file, 'utf8'), step = (name: string) => read(`supabase/migrations/${name}`);
const LATER = ['0030_turn_messages.sql', '0031_player_progress.sql', '0033_report_notice.sql', '0037_match_archive.sql', '0040_player_ideas.sql'] as const;
const secret = 'local-test-server-secret-of-32-characters';
/** What only one of the later steps has. */
const NEW = /email_choice|player_is_here|claim_turn_message|join_progress|untold_reports|reports_told|solo_match_archive|match_archive_|accept_idea|expire_ideas/;
/** Two questions stay with everything off: is there a list of hidden matches, and the daily cleanup of old ideas. */
const ASKED = (text: string) => text.includes("to_regclass('public.match_archive_hidden')") || text === 'select kingdown_jobs.expire_ideas()';

const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
suite('the first update on the database of the launch', () => {
 let own: URL, server: pg.Pool;
 const made: { url: URL; role: string }[] = [];
 beforeAll(async () => {
  own = await ownTestDatabase('updatesteps');
  const admin = new pg.Pool({ connectionString: own.href, max: 1 });
  try {
   await withRoleLock(own.href, async () => {
    await admin.query(`drop schema public cascade; drop schema auth cascade; drop schema if exists kingdown_jobs cascade; drop schema if exists kingdown_oauth cascade;
     create schema public; create schema auth; grant usage on schema public to anon, authenticated;
     create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, banned_until timestamptz, email_confirmed_at timestamptz);
     create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), refreshed_at timestamp, oauth_client_id uuid);
     create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
    for (const name of readdirSync('supabase/migrations').filter(name => /^\d{4}_.*\.sql$/.test(name) && !LATER.some(later => later === name)).sort()) await applyMigration(admin, step(name));
    await admin.query(read('plugin-deploy/oauth-audience-hook.sql'));
   });
  } finally { await admin.end(); }
  const url = new URL(own.href); url.pathname = '/postgres';
  server = new pg.Pool({ connectionString: url.href, max: 1 });
 }, 180_000);
 afterAll(async () => {
  for (const { url, role } of made) {
   const admin = new pg.Pool({ connectionString: url.href, max: 1 });
   try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); } finally { await admin.end(); }
   await server.query(`drop database if exists ${url.pathname.slice(1)}`);
  }
  await server?.end();
 }, 60_000);

 /** A copy of the database of the launch with these steps, and the server's role made by the whole role file. */
 async function copy(...steps: string[]) {
  const url = new URL(own.href); url.pathname = `/kd_steps_${randomUUID().replaceAll('-', '')}_test`;
  const role = `steps_${randomUUID().replaceAll('-', '')}`;
  await server.query(`create database ${url.pathname.slice(1)} template ${own.pathname.slice(1)}`); made.push({ url, role });
  const admin = new pg.Pool({ connectionString: url.href, max: 1 }), runtime = new pg.Pool({ connectionString: url.href, max: 3, options: `-c role=${role}` });
  for (const name of steps) for (let i = 0; i < 2; i++) await applyMigration(admin, step(name));
  await withRoleLock(own.href, () => admin.query(read('plugin-deploy/runtime-role.sql').replaceAll('kingdown_plugin_runtime', role)));
  const asked: string[] = [];
  runtime.on('connect', client => {
   const query = client.query.bind(client) as (...args: unknown[]) => unknown;
   client.query = ((...args: unknown[]) => { asked.push(typeof args[0] === 'string' ? args[0] : String((args[0] as { text?: string })?.text)); return query(...args); }) as typeof client.query;
  });
  const people = [randomUUID(), randomUUID()];
  for (const id of people) {
   await admin.query('insert into auth.users(id) values($1)', [id]);
   await admin.query('update public.profiles set handle=$2 where id=$1', [id, `p-${id.slice(0, 8)}`]);
  }
  await admin.query('insert into public.web_account_access(singleton,enabled) values(true,true) on conflict(singleton) do update set enabled=true');
  return { admin, runtime, asked, people, store: new PostgresMatchStore(runtime), end: async () => { await runtime.end(); await admin.end(); } };
 }
 /** An evening with every switch as it is in the code. */
 async function evening({ store, runtime, people: [ann, bob] }: Awaited<ReturnType<typeof copy>>) {
  const games = new GameService(store, secret), accounts = new AccountService(store), fault = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
   const alerts = [await accounts.notificationPrefs(ann), await accounts.setNotificationPrefs(ann, { turn: { push: true }, reminder: { email: false } })];
   const { game_id } = await games.create(ann, { kind: 'friend', options: { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true } });
   const view = await games.join(bob, (await games.invite(ann, game_id)).token), open = (await games.inbox(bob)).length;
   await games.command(bob, game_id, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'resign' } });
   const operations = new Set(['GET /api/me/settings']);
   return { alerts, open, history: (await games.history(ann)).games.map(({ result, reason }) => [result, reason]), played: (await games.record(ann)).totals.played,
    cleaned: await cleanup(games), operations: [...await recordingOperations(operations, runtime)], faults: fault.mock.calls };
  } finally { fault.mockRestore(); }
 }
 const alerts = (turnPush: boolean, reminderEmail: boolean) => ({ turn: { email: true, push: turnPush }, reminder: { email: reminderEmail, push: false }, game_finished: { email: false, push: false } });
 const USUAL = { alerts: [alerts(false, true), alerts(true, false)], open: 1, history: [['won', 'resignation']], played: 1, operations: ['GET /api/me/settings'], faults: [] };

 it('answers as at the launch without the steps, and asks nothing of them', async () => {
  const at = await copy();
  try {
   expect(await evening(at)).toMatchObject(USUAL);
   expect(at.asked.length).toBeGreaterThan(20);
   expect(at.asked.filter(text => NEW.test(text) && !ASKED(text))).toEqual([]);
  } finally { await at.end(); }
 }, 120_000);

 const part: Record<typeof LATER[number], (at: Awaited<ReturnType<typeof copy>>) => Promise<void>> = {
  '0030_turn_messages.sql': async ({ admin, runtime, store, people: [ann] }) => {
   const on = new AccountService(store, true), send = vi.fn(async () => {});
   expect((await on.setNotificationPrefs(ann, { turn: { email: true } })).turn.email).toBe(true);
   await on.here(ann);
   expect((await admin.query('select returned_at is not null as here from public.alert_state where user_id=$1', [ann])).rows).toEqual([{ here: true }]);
   expect(await createTurnMessages({ pool: () => runtime, publicOrigin: 'https://kingdown.dev', secret, send })(Date.now() + 25_000)).toEqual({ sent: 0, failed: 0 });
   expect(send).not.toHaveBeenCalled();
  },
  '0031_player_progress.sql': async ({ store, people: [ann] }) => {
   expect(await new AccountService(store).joinProgress(ann, { marks: { 'd.14.review': 9 } })).toEqual({ marks: { 'd.14.review': 9 } });
  },
  '0033_report_notice.sql': async ({ runtime }) => {
   expect((await runtime.query('select count(*)::int as n from kingdown_jobs.untold_reports()')).rows).toEqual([{ n: 0 }]);
   expect(await createReportNotice({ pool: () => runtime, to: 'owner@example.test', send: async () => {} })(Date.now() + 25_000)).toEqual({ told: 0 });
  },
  '0037_match_archive.sql': async ({ store, people: [ann] }) => {
   expect((await new MatchArchive(store).page(ann, { source: 'device' })).games).toEqual([]);
  },
  '0040_player_ideas.sql': async ({ runtime }) => {
   expect(await createIdeaWriter(runtime)({ kind: 'piece', message: 'A piece that jumps.', device: randomUUID(), receipt: randomUUID() })).toBe('saved');
  },
 };
 it.each(LATER)('takes %s alone, after 0039: the same answers with everything off, and the part works', async name => {
  const at = await copy(name);
  try {
   expect(await evening(at)).toMatchObject(USUAL);
   await part[name](at);
  } finally { await at.end(); }
 }, 120_000);
 it('takes all of them in the other order', async () => {
  const at = await copy(...[...LATER].reverse());
  try {
   expect(await evening(at)).toMatchObject(USUAL);
   for (const name of LATER) await part[name](at);
  } finally { await at.end(); }
 }, 120_000);
});
