/** Opt-in (PLUGIN_TEST_DATABASE_URL): the migrations run again on a database in use, as supabase/README.md allows, and
 * the server's start check knows the schema and the runtime role it needs. On the test's own copy (the name with
 * "_migrations" before "_test"), because the migrations change the schema and the roles change grants. */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { GameService } from '../../src/match/service';
import { PostgresMatchStore } from '../../src/match/store';
import { PluginService } from '../../src/plugin/service';
import { applyMigration } from './apply-migration.mjs';
import { ownTestDatabase } from './own-test-db';
import { withRoleLock } from './role-lock.mjs';
import { checkPluginDatabase } from '../plugin-db-check.mjs';

const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;

/** `npm run plugin:db:migrate` on this file's own database. Normal: 384 ms on the M1 through the test database tunnel. */
function migrate(own: URL): void {
 execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./migrate.ts', import.meta.url))], { env: { ...process.env, PLUGIN_DATABASE_URL: own.href }, timeout: 60_000 });
}

suite('migrations run again on a database in use', () => {
 let own: URL;
 beforeAll(async () => { own = await ownTestDatabase('migrations'); }, 120_000);
 it('keeps the boards of online games, the profile grants, the sign-up rule and the deletion grace', async () => {
  const admin = new pg.Pool({ connectionString: own.href, max: 1 });
  const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
  const users = [randomUUID(), randomUUID()];
  try {
   await admin.query('insert into auth.users(id) values($1)', [users[0]]);
   const store = new PostgresMatchStore(admin), game = await new GameService(store).create(users[0], { kind: 'solo', colour: 'white' });
   const board = await new PluginService(store).openBoard(users[0], game.game_id);
   // The owner's two paths: npm run plugin:db:migrate, then 0001 in the SQL editor.
   await withRoleLock(own.href, async () => {
    migrate(own);
    await admin.query(await readFile(new URL('../../supabase/migrations/0001_accounts.sql', import.meta.url), 'utf8'));
   });
   expect(await rows('select match_id from public.plugin_boards where id=$1', [board])).toEqual([{ match_id: game.game_id }]);
   expect(await rows(`select confrelid::regclass::text as target from pg_constraint where conrelid='public.plugin_boards'::regclass and conname='plugin_boards_match_id_fkey'`)).toEqual([{ target: 'games' }]);
   // 0005 owns the profile grants and the sign-up rule (no provider name or photo); 0008 owns the deletion (a 7-day grace).
   expect((await rows(`select column_name from information_schema.column_privileges where grantee='authenticated' and table_name='profiles' and privilege_type='SELECT' order by column_name`)).map(row => row.column_name))
    .toEqual(['handle', 'icon', 'id', 'rating']);
   await admin.query(`insert into auth.users(id,raw_user_meta_data) values($1,'{"full_name":"Ada Lovelace","avatar_url":"https://avatars.githubusercontent.com/u/1"}')`, [users[1]]);
   expect(await rows('select display_name,avatar_url from public.profiles where id=$1', [users[1]])).toEqual([{ display_name: null, avatar_url: null }]);
   const client = await admin.connect();
   try {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [users[1]]);
    await client.query('set local role authenticated');
    expect((await client.query('select id from public.profiles')).rows).toEqual([{ id: users[1] }]);
    // A November pull and its upsert receipt both ask for these three columns explicitly.
    const old = { at: 1, v: { rules: { promotionSet: 'standard' } } };
    const lineup = { at: 3, v: { rules: { promotionSet: 'lineup:ALOGKMSR:RSMGKOLA' } } };
    await client.query(`insert into public.user_data(user_id,saved_game,lineup_game) values($1,$2,$3)
     on conflict(user_id) do update set saved_game=excluded.saved_game,lineup_game=excluded.lineup_game`, [users[1], old, lineup]);
    await client.query('update public.user_data set lineup_game=$1', [{ ...lineup, at: 2 }]);
    const visible = await client.query('select settings,lessons,saved_game from public.user_data');
    expect(visible.rows[0].saved_game).toEqual(old);
    expect(visible.rows[0]).not.toHaveProperty('lineup_game');
    expect((await client.query('select lineup_game from public.user_data')).rows).toEqual([{ lineup_game: lineup }]);
    await client.query('savepoint legacy_upload');
    await expect(client.query('update public.user_data set saved_game=$1', [lineup])).rejects.toMatchObject({ constraint: 'saved_game_legacy' });
    await client.query('rollback to savepoint legacy_upload');
    await client.query('reset role');
    await client.query('select public.delete_my_account()');
    await client.query('commit');
   }
   catch (error) { await client.query('rollback'); throw error; }
   finally { client.release(); }
   expect(await rows(`select (select count(*)::int from auth.users where id=$1) as accounts,(select count(*)::int from public.account_deletions where user_id=$1 and run_after>now()+interval '6 days') as requests`, [users[1]])).toEqual([{ accounts: 1, requests: 1 }]);
  } finally {
   await admin.query('delete from public.games where created_by=any($1)', [users]);
   await admin.query('delete from public.account_deletions where user_id=any($1)', [users]);
   await admin.query('delete from auth.users where id=any($1)', [users]);
   await admin.end();
  }
 }, 120_000);

 it('0038 keeps friends, requests and refusals when the whole list runs again, and its undo restores the old rules', async () => {
  const admin = new pg.Pool({ connectionString: own.href, max: 1 });
  const read = (file: string) => readFile(new URL(`../../supabase/${file}`, import.meta.url), 'utf8');
  const [ana, ben] = [randomUUID(), randomUUID()], pair = [ana, ben];
  const kinds = async () => (await admin.query('select kind from public.relations where user_id=any($1) order by kind', [pair])).rows.map(row => row.kind);
  const relate = (kind: string) => admin.query('insert into public.relations(user_id,other_id,kind) values($1,$2,$3)', [ana, ben, kind]);
  const tries = "select has_table_privilege('authenticated','public.friend_tries','select') or has_table_privilege('anon','public.friend_tries','select') as browser,(select relrowsecurity from pg_class where oid='public.friend_tries'::regclass) as rls";
  try {
   await admin.query('insert into auth.users(id) select unnest($1::uuid[])', [pair]);
   for (const kind of ['follow', 'block', 'decline', 'withdrawn']) await relate(kind);
   await admin.query("insert into public.friend_tries(user_id,purpose) values($1,'ask'),($1,'lookup'),($1,'miss')", [ana]);
   // Run again as an operator may do on a database in use: 0022 restores its own fixed list of tool counters.
   await withRoleLock(own.href, async () => {
    migrate(own);
   });
   expect(await kinds()).toEqual(['block', 'decline', 'follow', 'withdrawn']);
   expect((await admin.query('select purpose,tries from public.friend_tries where user_id=$1 order by purpose', [ana])).rows).toEqual([{ purpose: 'ask', tries: 1 }, { purpose: 'lookup', tries: 1 }, { purpose: 'miss', tries: 1 }]);
   expect((await admin.query(tries)).rows).toEqual([{ browser: false, rls: true }]);
   await expect(relate('crush')).rejects.toMatchObject({ code: '23514' });
   await expect(admin.query("insert into public.friend_tries(user_id,purpose) values($1,'other')", [ana])).rejects.toMatchObject({ code: '23514' });
   // A test database that ran an earlier form of 0038 gets the third purpose.
   await admin.query("delete from public.friend_tries where purpose='miss'; alter table public.friend_tries drop constraint friend_tries_purpose_check, add constraint friend_tries_purpose_check check (purpose in ('ask','lookup'))");
   await applyMigration(admin, await read('migrations/0038_friends.sql'));
   await admin.query("insert into public.friend_tries(user_id,purpose) values($1,'miss')", [ana]);

   const undo = await read('ops/undo-0038-friends.sql');
   for (let n = 0; n < 2; n++) await applyMigration(admin, undo);
   expect(await kinds()).toEqual(['block', 'follow']);
   for (const kind of ['decline', 'withdrawn']) await expect(relate(kind)).rejects.toMatchObject({ code: '23514' });
   expect((await admin.query("select to_regclass('public.friend_tries') as counters")).rows).toEqual([{ counters: null }]);
   await applyMigration(admin, await read('migrations/0038_friends.sql'));
   await relate('decline');
   expect((await admin.query("select convalidated from pg_constraint where conrelid='public.relations'::regclass and conname='relations_kind_check'")).rows).toEqual([{ convalidated: true }]);
  } finally {
   await admin.query('delete from auth.users where id=any($1)', [pair]);
   await admin.end();
  }
 }, 120_000);

 it('passes startup before and after email removal, and keeps deletion', async () => {
  const admin = new pg.Pool({ connectionString: own.href, max: 1 });
  const role = `email_check_${randomUUID().replaceAll('-', '')}`;
  const grants = await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../../supabase/migrations/0015_remove_email.sql', import.meta.url), 'utf8');
  await withRoleLock(own.href, () => admin.query(grants.replaceAll('kingdown_plugin_runtime', role)));
  try {
   await admin.query(await readFile(new URL('../../supabase/migrations/0007_jobs.sql', import.meta.url), 'utf8'));
   await admin.query(`grant execute on function kingdown_jobs.user_email(uuid) to ${role}`);
   expect((await admin.query("select has_function_privilege($1,'kingdown_jobs.user_email(uuid)','execute') as allowed", [role])).rows[0].allowed).toBe(true);
   const before = await admin.connect();
   try {
    await before.query(`set role ${role}`);
    await checkPluginDatabase(before);
   } finally { await before.query('reset role'); before.release(); }
   await admin.query(migration.replaceAll('kingdown_plugin_runtime', role));
   await admin.query(migration.replaceAll('kingdown_plugin_runtime', role));
   expect((await admin.query("select to_regprocedure('kingdown_jobs.user_email(uuid)') as email")).rows[0].email).toBeNull();
   const client = await admin.connect();
   try {
    await client.query(`set role ${role}`);
    await expect(client.query('select kingdown_jobs.user_email(null::uuid)')).rejects.toMatchObject({ code: '42883' });
    expect((await client.query('select kingdown_jobs.delete_account(null::uuid) as done')).rows[0].done).toBe(false);
    await checkPluginDatabase(client);
   } finally { await client.query('reset role'); client.release(); }
  } finally {
   await admin.query(migration.replaceAll('kingdown_plugin_runtime', role));
   await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role ${role}`));
   await admin.end();
  }
 });

 it('starts the server only with the online-game schema and grants: an older runtime role is refused', async () => {
  const admin = new pg.Pool({ connectionString: own.href, max: 1 });
  const grants = await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8'), password = randomUUID();
  // The old role, the role without setup grants, and the full role.
  const roles = { old: grants.split(/^commit;$/m).slice(0, 2).join('commit;') + 'commit;', withoutsetup: grants.split(/^commit;$/m).slice(0, 6).join('commit;') + 'commit;', withoutsettings: grants.split(/^commit;$/m).slice(0, 8).join('commit;') + 'commit;', withoutreportcleanup: grants.split(/^commit;$/m).slice(0, 9).join('commit;') + 'commit;', withoutlimits: grants.split(/^commit;$/m).slice(0, 10).join('commit;') + 'commit;', full: grants };
  const made: string[] = [];
  try {
   for (const [name, sql] of Object.entries(roles)) {
    const role = `check_${name}_${randomUUID().replaceAll('-', '')}`; made.push(role);
    await withRoleLock(own.href, () => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`));
    const login = new URL(own.href); login.username = role; login.password = password;
    const pool = new pg.Pool({ connectionString: login.href, max: 1 });
    try {
     if (name !== 'full') await expect(checkPluginDatabase(pool)).rejects.toMatchObject({ code: 'SCHEMA_REQUIRED' });
     else {
      await checkPluginDatabase(pool);
      const actor = randomUUID(); await admin.query('insert into auth.users(id) values($1)',[actor]);
      try {
       const service = new PluginService(new PostgresMatchStore(pool));
       await service.toolTry(actor, 'kingdown_open');
       expect((await admin.query('select tries from public.plugin_tool_tries where user_id=$1', [actor])).rows[0].tries).toBe(1);
       expect(await service.settings(actor)).toEqual({symbols_only:false,show_threats:false,online_visible_to:'mutual',last_setup:null});
       expect(await service.settings(actor,{online_visible_to:'everyone'})).toMatchObject({online_visible_to:'everyone',symbols_only:false});
       expect(await service.settings(actor,{symbols_only:true})).toMatchObject({symbols_only:true,show_threats:false});
       expect(await service.settings(actor,{show_threats:true})).toMatchObject({symbols_only:true,show_threats:true});
      } finally {await admin.query('delete from auth.users where id=$1',[actor]);}
     }
    } finally { await pool.end(); }
   }
  } finally {
   for (const role of made) await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role ${role}`));
   await admin.end();
  }
 }, 120_000);
});
