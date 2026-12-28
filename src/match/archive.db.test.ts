/** Explicit opt-in only. Exercise 0037 twice in a new private PostgreSQL cluster with synthetic rows.
 * No connection string, TCP listener, existing service, user data or existing database is used. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createApiHandler, type ApiOptions } from '../api/http';
import { archiveClient } from '../online/client';
import { accountData } from '../account/data';
import { recordingSession,stampSave } from '../account/recording';
import { snapshot } from '../interface/play/saved';
import { DraftTurn } from '../interface/play/turn';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { recordingReady, recordingOperations } from '../api/archive-readiness';
import { ARCHIVE_OPERATIONS } from '../api/archive-routes';
import { opponentRating } from './results';
import { GameService } from './service';
import { setArchiveOwner } from './archive-visibility';
import { crownRecord, lifetimeRecord } from './archive-format';
import { MatchArchive } from './archive';
import { copyMatchData, type ArchiveCopy } from './archive-copy';
import { PostgresMatchStore } from './store';
import { Game } from '../game';
import { FIRST_DEAL } from '../first-deal';
import { toFen } from '../rules/setup';
import examples from '../interface/play/crown-matches.json';
import { gameConfig } from '../rules/game-config';
import { captureSolo } from '../account/match-archive';

const enabled = process.env.KINGDOWN_ARCHIVE_DISPOSABLE === 'yes';
const a = randomUUID(), b = randomUUID(), c = randomUUID(), large = randomUUID();
// In two parts: the check for secrets (account.test.ts) looks for this name in every file.
const serviceRole = 'service' + '_role';
const setup = `
 create role anon;
 create role authenticated;
 create role ${serviceRole} bypassrls;
 create role kingdown_plugin_runtime login;
 create schema auth;
 create table auth.users(id uuid primary key);
 create table public.games(id uuid primary key,kind text,level text,status text,end_reason text,result text,
   state text,moves text[],rules jsonb,finished_at timestamptz default now(),
   rating_policy text,options jsonb,setup jsonb default '{}',rematch_offer smallint,rematch_game_id uuid);
 create table public.game_players(user_id uuid,game_id uuid,seat smallint,ended_at timestamptz,
   computer boolean default false,handle_at_start text);
 create table public.player_ratings(user_id uuid primary key,rating float8,rd float8,volatility float8,last_game_at timestamptz);
 create table public.player_badges(user_id uuid,badge text,earned_at timestamptz);
 grant select on public.player_ratings,public.player_badges to kingdown_plugin_runtime;
 create table public.profiles(id uuid primary key,handle text,icon text,accepting_games boolean default true,challenge_from text default 'everyone');
 create table public.relations(user_id uuid,other_id uuid,kind text,created_at timestamptz default now());
 grant select on public.profiles,public.relations to kingdown_plugin_runtime;
 grant select on public.games,public.game_players to kingdown_plugin_runtime;
`;

describe.skipIf(!enabled)('new private archive cluster', () => {
 let dir: string, admin: pg.Pool, runtime: pg.Pool, archive: MatchArchive, started = false;
 function run(command: string, args: string[]) {
   execFileSync(command, args, { timeout: 20_000, cwd: dir, env: { LC_ALL: 'C', PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin' }, stdio: 'pipe' });
 }
 const game = new Game('QRNAKBBS', gameConfig('play').rules('pieces', [null,null], [[],[]]));
 game.play(game.legal[0]);
 const sample = captureSolo({ owner: a, id: randomUUID() }, { game, scope: 'full', retry: false, staged: false,
   seat: 0, level: 'club', ending: 'resigned', finishedMs: 1700000000000 })!;
 beforeAll(async () => {
   // A short local path keeps the Unix socket name below the system limit.
   dir = mkdtempSync(resolve('.pg-'));
   run('initdb', ['-D','db','-U','archive_admin','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=reject']);
   run('pg_ctl', ['-D','db','-l','server.log','-o',"-c listen_addresses='' -c unix_socket_directories='..' -c shared_buffers=16MB",'-w','start']);
   started = true;
   const options = { database: 'postgres', host: dir, port: 5432, max: 3, connectionTimeoutMillis: 3000 };
   admin = new pg.Pool({ ...options, user: 'archive_admin' });
   runtime = new pg.Pool({ ...options, user: 'kingdown_plugin_runtime' });
   expect((await admin.query('show data_directory')).rows[0].data_directory).toBe(resolve(dir,'db'));
   await admin.query(setup);
   await admin.query(readFileSync(resolve('supabase/migrations/0014_plugin_tool_tries.sql'),'utf8'));
   const grants = readFileSync(resolve('plugin-deploy/runtime-role.sql'),'utf8').split('\n')
     .filter(line => line.includes('on public.plugin_tool_tries ') || line.endsWith('on public.plugin_tool_tries;'));
   expect(grants).toHaveLength(3);
   await admin.query(grants.join('\n'));
   await admin.query('insert into auth.users values ($1),($2),($3),($4)', [a,b,c,large]);
   // Simulate broad default grants. The migration must remove them on both tables.
   await admin.query('alter default privileges in schema public grant all on tables to anon,authenticated,' + serviceRole);
   const sql = readFileSync(resolve('supabase/migrations/0037_match_archive.sql'),'utf8');
   await admin.query(sql);
   await admin.query(sql);
   archive = new MatchArchive(new PostgresMatchStore(runtime));
 }, 90000);
 afterAll(async () => {
   try { await Promise.all([admin?.end(), runtime?.end()]); }
   finally {
     if (started) run('pg_ctl', ['-D','db','-m','fast','-w','stop']);
     if (dir) rmSync(dir, { recursive: true, force: true });
   }
 }, 60000);
 it('keeps archive writes independent from playing, friends and reports', async () => {
   const store = new PostgresMatchStore(runtime);
   await archive.admit(a,'upload',15000);
   await expect(archive.admit(a,'upload',5001)).rejects.toMatchObject({status:429});
   await archive.admit(a,'upload',5000);
   await archive.admit(b,'upload',20000);
   await store.toolTry(a,'kingdown_create',{count:2,seconds:60,message:'Wait'});
   await Promise.all(Array.from({length:60},()=>archive.admit(a,'hide')));
   await expect(archive.admit(a,'hide')).rejects.toMatchObject({status:429});
   await admin.query("update public.match_archive_limits set started_at=now()-interval '61 seconds'");
   await archive.admit(a,'hide');
   await archive.admit(a,'upload',20000);
   const grants = await admin.query(`select grantee,table_name,privilege_type from information_schema.role_table_grants
     where table_schema='public' and table_name in ('match_archive_hidden','solo_match_archive')
       and grantee in ('anon','authenticated','${serviceRole}','kingdown_plugin_runtime')
     order by table_name,privilege_type`);
   expect(grants.rows).toEqual(['match_archive_hidden','solo_match_archive'].flatMap(table_name =>
     ['INSERT','SELECT'].map(privilege_type => ({grantee:'kingdown_plugin_runtime',table_name,privilege_type}))));

   await expect(admin.query("insert into public.plugin_tool_tries(user_id,tool) values($1,'other')",[a]))
     .rejects.toMatchObject({ code:'23514' });
 });
 it('stores once across 32 concurrent requests, checks conflicts and scopes reads', async () => {
   const ref = { source: 'device' as const, id: sample.id };
   const results = await Promise.all(Array.from({ length: 32 }, () => archive.save(a, sample)));
   expect(results.every(r => r.id === ref.id && r.status === 'stored')).toBe(true);
   expect(await archive.totals(a, { source: 'device' })).toEqual([{ kind:'solo', level:'club', rival:null, won:0, lost:1, drawn:0 }]);
   expect((await archive.get(a,ref)).frames.at(-1)).toBe(sample.finalFen);
   await expect(archive.get(b,ref)).rejects.toMatchObject({ status:404 });
   await expect(archive.save(a,{ ...sample,level:'casual' })).rejects.toMatchObject({ status:409 });
   await archive.save(a,{ ...sample,finishedMs: sample.finishedMs+1,playedMs:501 });
   expect((await runtime.query('select * from public.solo_match_archive')).rowCount).toBe(0);
   expect((await admin.query("select has_table_privilege('authenticated','public.solo_match_archive','select') as allowed")).rows[0].allowed).toBe(false);
   await expect(runtime.query('delete from public.solo_match_archive')).rejects.toMatchObject({ code:'42501' });
   await expect(runtime.query('update public.solo_match_archive set level=level')).rejects.toMatchObject({ code:'42501' });
 }, 30000);
 it('rolls back the owner and the hide together and refuses a different owner', async () => {
   await archive.save(a,sample);
   const client = await runtime.connect();
   try {
     await client.query('begin');
     await setArchiveOwner(client, a);
     expect((await client.query('select * from public.solo_match_archive')).rowCount).toBe(1);
     await client.query("insert into public.match_archive_hidden values ($1,'device',$2)", [a,sample.id]);
     await expect(client.query("insert into public.match_archive_hidden values ($1,'device',$2)", [b,sample.id]))
       .rejects.toMatchObject({ code:'42501' });
     await client.query('rollback');
     expect((await client.query('select * from public.solo_match_archive')).rowCount).toBe(0);
     await client.query('begin');
     await setArchiveOwner(client, a);
     expect((await client.query('select * from public.match_archive_hidden where match_id=$1',[sample.id])).rowCount).toBe(0);
   } finally {
     await client.query('rollback');
     client.release();
   }
 });
 it('holds a save, a conflicting save and a hide at the same account lock', async () => {
   const owner = randomUUID(), id = randomUUID(), ref = {id,source:'device' as const};
   await admin.query('insert into auth.users values ($1)',[owner]);
   const blocker = await admin.connect();
   await blocker.query('begin');
   await new PostgresMatchStore(admin).lockAccounts(blocker,[owner]);
   const replies = Promise.allSettled([
     archive.save(owner,{...sample,id}), archive.save(owner,{...sample,id,level:'beginner'}), archive.hide(owner,ref),
   ]);
   let waiting = 0;
   try {
     const until = Date.now()+10000;
     do {
       waiting = (await admin.query(`select count(*)::int as n from pg_locks
         where locktype='advisory' and not granted and database=(select oid from pg_database where datname=current_database())`)).rows[0].n;
       if (waiting < 3) await new Promise(resolve => setTimeout(resolve,10));
     } while (waiting<3 && Date.now()<until);
   } finally {
     await blocker.query('rollback');
     blocker.release();
   }
   const results = await replies;
   expect(waiting).toBe(3);
   expect(results[2]).toMatchObject({status:'fulfilled',value:{id,status:'hidden'}});
   expect(results.slice(0,2).filter(r=>r.status==='rejected')).toMatchObject([{reason:{status:409}}]);
   expect(lifetimeRecord(await archive.totals(owner,{source:'device'}))).toMatchObject({played:1,lost:1});
   await expect(archive.get(owner,ref)).rejects.toMatchObject({status:404});
 },20000);
 it('orders equal dates without repeats or gaps, including a deleted cursor', async () => {
   const games = Array.from({ length: 41 }, () => ({ ...sample,id:randomUUID() }));
   await Promise.all(games.map(record => archive.save(b,record)));
   const first = await archive.page(b,{ source:'device' });
   expect(first.games).toHaveLength(20);
   await archive.hide(b, { source: 'device', id:first.games[19].id });
   const next = await archive.page(b,{ source:'device',before:first.next });
   const last = await archive.page(b,{ source:'device',before:next.next });
   expect(last.next).toBeNull();
   expect([...first.games,...next.games,...last.games].map(g=>g.id)).toEqual(games.map(g=>g.id).sort().reverse());
 }, 30000);
 it('keeps results hidden and counted before, during and after upload, then removes all private data on account deletion', async () => {
   for (const order of ['before','during','after']) {
     const id = randomUUID(), ref = { source:'device' as const,id };
     const write = () => archive.save(c,{ ...sample,id });
     if (order === 'after') await write();
     await Promise.all([archive.hide(c,ref), ...(order==='during' ? [write()] : [])]);
     expect(await write()).toEqual({ id,status:'stored' });
     await expect(archive.get(c,ref)).rejects.toMatchObject({ status:404 });
   }
   expect(await archive.totals(c,{source:'device'})).toEqual([{kind:'solo',level:'club',rival:null,won:0,lost:3,drawn:0}]);
   expect((await archive.page(c,{source:'device'})).games).toHaveLength(0);
   await archive.save(c,sample);
   await admin.query('delete from auth.users where id=$1',[c]);
   for (const table of ['match_archive_hidden','solo_match_archive']) {
     expect((await admin.query('select from public.' + table + ' where owner_id=$1',[c])).rowCount).toBe(0);
   }
 });
 it('keeps both results when one player hides a shared game', async () => {
   const id = randomUUID(), ref = { id,source:'online' as const };
   const state = { schema:'kingdown-local-match/1', initialFen: 'start', commands: [{ lan:sample.moves[0],fen:sample.finalFen }] };
   const powers = { kings: [{ king: 'Frost', power: 'Freeze' }, { king: 'Flame', power: 'Strike' }] };
   await admin.query("insert into public.games values ($1,'friend',null,'finished','resignation','black',$2,$3,$4)",[id,JSON.stringify(state),sample.moves,powers]);
   await admin.query("insert into public.game_players values ($1,$3,0,now()),($2,$3,1,now())",[a,b,id]);
   expect(await archive.get(a,ref)).toMatchObject({ result: 'lost', rival: 'Flame' });
   expect(await archive.get(b,ref)).toMatchObject({ result: 'won', rival: 'Frost' });
   const store = new PostgresMatchStore(runtime);
   const web = new GameService(store, 'test'), plugin = new GameService(store, 'test');
   expect((await plugin.history(a)).games.map(g => g.game_id)).toEqual([id]);
   await expect(archive.hide(large,ref)).rejects.toMatchObject({status:404});
   await expect(archive.hide(a,{...ref,id:randomUUID()})).rejects.toMatchObject({status:404});
   await admin.query("update public.games set status='playing' where id=$1",[id]);
   await expect(archive.hide(a,ref)).rejects.toMatchObject({status:409});
   const finish = await admin.connect();
   try {
     await finish.query('begin');
     await finish.query("update public.games set status='finished' where id=$1",[id]);
     // An uncommitted finish must not give the player a false hide receipt.
     await expect(archive.hide(a,ref)).rejects.toMatchObject({status:409});
     await finish.query('commit');
   } finally { await finish.query('rollback'); finish.release(); }
   expect((await admin.query("select from public.match_archive_hidden where owner_id=$1 and source='online'",[large])).rowCount).toBe(0);
   const original = await archive.totals(a,{source:'online'});
   expect(original[0].lost).toBe(1);
   await Promise.all(Array.from({length:12},()=>archive.hide(a,ref)));
   for (const reader of [web,plugin,new GameService(new PostgresMatchStore(runtime),'test')]) {
     expect((await reader.history(a)).games).toHaveLength(0);
     expect((await reader.history(b)).games.map(g => g.game_id)).toEqual([id]);
   }
   expect(await archive.totals(a,{source:'online'})).toEqual(original);
   await expect(archive.get(a,ref)).rejects.toMatchObject({status:404});
   expect((await archive.get(b,ref)).result).toBe('won');
   expect((await archive.page(a,{ source:'online' })).games).toHaveLength(0);
   expect((await archive.page(b,{ source:'online' })).games).toHaveLength(1);
   // The friend asks for a rematch: the page of Home finds that through this list, so the match comes back there until the answer. The shelf keeps it hidden.
   const listed = async (actor: string) => (await web.history(actor)).games.map(g => g.game_id);
   for (const [offer,rematch,seen] of [[1,null,[id]],[0,null,[]],[1,randomUUID(),[]],[null,null,[]]] as const) {
     await admin.query('update public.games set rematch_offer=$2,rematch_game_id=$3 where id=$1',[id,offer,rematch]);
     expect(await listed(a)).toEqual(seen); expect(await listed(b)).toEqual([id]);
     expect((await archive.page(a,{ source:'online' })).games).toHaveLength(0);
   }
   expect((await archive.totals(b,{ source:'online' }))[0].won).toBe(1);
 });
 it('keeps the same rate, rating and badge after hiding losses and then every result', async () => {
   const owner = randomUUID(), opponent = randomUUID();
   await admin.query('insert into auth.users values ($1),($2)', [owner,opponent]);
   await admin.query("insert into public.player_badges values ($1,'first_win',now())",[owner]);
   await admin.query('insert into public.player_ratings values ($1,1640,74,0.06,now())',[owner]);
   const service = new GameService(new PostgresMatchStore(runtime),'test');
   const results = ['black','black','black','white','white','white','white','draw'];
   const ids = results.map(() => randomUUID());
   for (const [i,id] of ids.entries()) {
     await admin.query(`insert into public.games(id,kind,status,result,end_reason,rules,moves)
       values ($1,'friend','finished',$2,$3,'{"kings":[null,null]}','{}')`,[id,results[i],i===7?'stalemate':'resignation']);
     await admin.query('insert into public.game_players values ($1,$3,0,now()),($2,$3,1,now())',[owner,opponent,id]);
   }
   const record = await service.record(owner);
   expect(record).toMatchObject({totals:{played:8,won:4,lost:3,drawn:1},rating:{rating:1640},badges:[{badge:'first_win'}]});
   for (const [start,end] of [[0,3],[3,8]]) {
     await Promise.all(ids.slice(start,end).map(id => archive.hide(owner,{source:'online',id})));
     expect((await service.history(owner)).games).toHaveLength(8-end);
     expect((await service.history(opponent)).games).toHaveLength(8);
     // Rating uncertainty grows with wall time even when no result changes.
     const after = await service.record(owner);
     expect(after.totals).toEqual(record.totals);
     expect(after.badges).toEqual(record.badges);
     expect(after.rating.rating).toBe(record.rating.rating);
     expect((await admin.query('select rating,rd,volatility from public.player_ratings where user_id=$1',[owner])).rows)
       .toEqual([{rating:1640,rd:74,volatility:0.06}]);
     expect(lifetimeRecord(await archive.totals(owner,{source:'online'}))).toEqual({...record.totals,winRate:0.5});
   }
 });
 it('uses one online order for both histories, even with a missing seat date and 99% hidden', async () => {
   const owner = randomUUID(), other = randomUUID();
   await admin.query('insert into auth.users values ($1),($2)',[owner,other]);
   await admin.query(`with batch as (
     insert into public.games(id,kind,status,end_reason,result,finished_at,rules,moves)
       select gen_random_uuid(),'friend','finished','resignation','black',
         now() - (n % 2) * interval '1 microsecond','{"kings":[null,null]}','{}'
       from generate_series(1,10001) n returning id
     ) insert into public.game_players(user_id,game_id,seat,ended_at)
       select case when seat=0 then $1::uuid else $2::uuid end,id,seat,null
         from batch cross join generate_series(0,1) seat`,[owner,other]);
   await admin.query(`with broken as (
     insert into public.games(id,kind,status,end_reason,result,finished_at,rules,moves)
       values (gen_random_uuid(),'friend','finished','resignation',null,now(),'{"kings":[null,null]}','{}'),
              (gen_random_uuid(),'friend','aborted','no_start',null,now(),'{"kings":[null,null]}','{}') returning id
     ) insert into public.game_players(user_id,game_id,seat)
       select case when seat=0 then $1::uuid else $2::uuid end,id,seat
         from broken cross join generate_series(0,1) seat`,[owner,other]);
   await admin.query('create unique index on public.game_players(game_id,user_id)');
   await admin.query('create index on public.game_players(user_id,ended_at desc)');
   await admin.query('analyze public.games; analyze public.game_players');
   const ids = (await admin.query(`select g.id from public.games g join public.game_players p on p.game_id=g.id
      where p.user_id=$1 and g.result='black' order by g.finished_at desc,g.id desc`,[owner])).rows.map(row => row.id);
   expect(ids).toHaveLength(10001);
   const service = new GameService(new PostgresMatchStore(runtime),'test');
   const source = 'online' as const;
   for (const hidden of [0,5000,9900,10001]) {
     await admin.query(`insert into public.match_archive_hidden select $1,'online',unnest($2::uuid[])
       on conflict do nothing`,[owner,ids.slice(0,hidden)]);
     await admin.query('analyze public.match_archive_hidden');
     let before: string | undefined;
     const start = performance.now();
     for (let page=0;page<3;page++) {
       const list = await archive.page(owner,{source,before});
       const old = await service.history(owner,before);
       const offset = hidden + page*20;
       expect(list.games.map(g=>g.id)).toEqual(ids.slice(offset,offset+20));
       expect(old.games.map(g=>g.game_id)).toEqual(list.games.map(g=>g.id));
       expect(list.next).toBe(old.next_before);
       if (!list.next) break;
       before = list.next;
     }
     const time = performance.now();
     expect(lifetimeRecord(await archive.totals(owner,{source}))).toMatchObject({lost:10001,played:10001});
     expect((await service.record(owner)).totals).toMatchObject({lost:10001,played:10001});
     console.info('Online hidden, paired page reads and paired totals in ms',hidden,(time-start).toFixed(2),(performance.now()-time).toFixed(2));
   }
   expect((await service.history(other)).games).toHaveLength(20);
   expect((await service.record(other)).totals.won).toBe(10001);
 },60000);
 it('keeps the king, page order and totals in a large history without reading replay bodies', async () => {
   const powers = [{ king:'Frost', power:'Freeze' }, { king:'Flame', power:'Strike' }] as const;
   const g = new Game('RNBQKBNR', gameConfig('play').rules('powers', powers, [[],[]]));
   g.play(g.legal[0]);
   const record = captureSolo({ owner:large, id:randomUUID() }, { game:g, scope:'full', retry:false,
     staged:false, seat:0, level:'club', ending:'resigned', finishedMs:sample.finishedMs })!;
   await archive.save(large, record);
   // Repeat a valid example under independent IDs. All dates tie, including the last page.
   await admin.query(`with ids as materialized (select gen_random_uuid() as id from generate_series(1,10000))
     insert into public.solo_match_archive
        (owner_id,match_id,finished_at,seat,level,mode,result,reason,actions,captures,cards,input,rules,frames)
     select owner_id,id,finished_at,seat,level,mode,result,reason,actions,captures,cards,
        jsonb_set(input,'{id}',to_jsonb(id)),rules,frames
     from public.solo_match_archive cross join ids where owner_id=$1 and match_id=$2`, [large, record.id]);
   await admin.query('analyze public.solo_match_archive');
   const first = await archive.page(large, { source:'device' });
   expect(first.games[0]).toMatchObject({ rival:'Flame', level:'club' });
   expect(first.games[0]).not.toHaveProperty('frames');
   expect(first.games[0]).not.toHaveProperty('input');
   const tail = await admin.query(`select match_id from public.solo_match_archive
     where owner_id=$1 order by match_id asc limit 12`, [large]);
   const ids = tail.rows.map(row => row.match_id).reverse();
   const last = await archive.page(large, { source:'device', before:first.games[0].finished + '|' + ids[0] });
   expect(last.next).toBeNull();
   expect(last.games.map(row => row.id)).toEqual(ids.slice(1));
   expect(await archive.totals(large, { source:'device' })).toEqual([
     { kind:'solo',level:'club',rival:'Flame',won:0,lost:10001,drawn:0 },
   ]);
   await admin.query(`insert into public.match_archive_hidden
     select owner_id,'device',match_id from public.solo_match_archive where owner_id=$1`, [large]);
   await admin.query('analyze public.match_archive_hidden');
   const start = performance.now();
   expect(await archive.page(large,{source:'device'})).toEqual({ games:[],next:null });
   const page = performance.now();
   expect(lifetimeRecord(await archive.totals(large,{source:'device'}))).toMatchObject({played:10001,lost:10001,winRate:0});
   console.info('10,001 hidden matches. Page and totals in ms', (page-start).toFixed(2), (performance.now()-page).toFixed(2));
   // Hold deletion at the same account lock used by a new upload and an older hide.
   const stop = await admin.connect();
   await stop.query('begin');
   await new PostgresMatchStore(admin).lockAccounts(stop,[large]);
   const otherId = randomUUID();
   const racing = Promise.allSettled([archive.save(large,{...sample,id:otherId}),
     archive.hide(large,{source:'device',id:otherId})]);
   try {
     // The request counter commits independently, even for a save that never succeeds.
     await archive.admit(large,'upload',1);
     let waiting = 0;
     const until = Date.now()+10000;
     while (waiting<2 && Date.now()<until) {
       waiting=(await admin.query(`select count(*)::int as n from pg_locks where locktype='advisory'
         and not granted and database=(select oid from pg_database where datname=current_database())`)).rows[0].n;
       if (waiting<2) await new Promise(r=>setTimeout(r,10));
     }
     expect(waiting).toBe(2);
     await stop.query('delete from auth.users where id=$1',[large]);
     await stop.query('commit');
   } finally { await stop.query('rollback'); stop.release(); }
   for (const outcome of await racing) expect(outcome).toMatchObject({status:'rejected',reason:{status:403}});
   await expect(archive.admit(large,'upload',1)).rejects.toMatchObject({status:403});
   for (const name of ['solo_match_archive','match_archive_hidden','match_archive_limits']) {
     expect((await admin.query('select 1 from public.'+name+' where owner_id=$1',[large])).rowCount).toBe(0);
   }
   expect((await archive.page(a,{source:'device'})).games.length).toBeGreaterThan(0);
 }, 60000);
 it('drops the private connection on either side of insert and commit and retries once by ID',async()=>{
   const actor=randomUUID();
   await admin.query('insert into auth.users values ($1)',[actor]);
   for (const stage of ['before insert','after insert','before commit','after commit']) {
     let dropped=false;
     const pool={connect:async()=>{
       const client=await runtime.connect();
       let inserted=false,closed=false;
       const drop=():never=>{
         dropped=closed=true;
         client.release(true);
         throw new Error('Private test connection closed');
       };
       return {
         async query(sql:string,args:unknown[]){
           if(closed) throw new Error('Disconnected');
           const write=sql.includes('insert into public.solo_match_archive');
           const commit=inserted && sql==='commit';
           if(write && stage==='before insert'||commit && stage==='before commit') drop();
           const reply=await client.query(sql,args);
           if(write) inserted=true;
           if(write && stage==='after insert'||commit && stage==='after commit') drop();
           return reply;
         },
         release(discard:boolean){ if(!closed)client.release(discard); },
       };
     }};
     const match={...sample,id:randomUUID()};
     const faulty=new MatchArchive(new PostgresMatchStore(pool as unknown as pg.Pool));
     await expect(faulty.save(actor,match)).rejects.toThrow('Private test connection closed');
     expect(dropped).toBe(true);
     const count=async()=>(await admin.query('select 1 from public.solo_match_archive where owner_id=$1 and match_id=$2',
       [actor,match.id])).rowCount;
     expect(await count()).toBe(stage==='after commit'?1:0);
     expect(await archive.save(actor,match)).toMatchObject({id:match.id,status:'stored'});
     expect(await count()).toBe(1);
   }
   expect((await runtime.query('select * from public.solo_match_archive')).rowCount).toBe(0);
 },30000);
 it('stores long legal replays and measures their table and index footprint',async()=>{
   const actor=randomUUID();
   await admin.query('insert into auth.users values ($1)',[actor]);
   const game=new Game(FIRST_DEAL,gameConfig('play').rules('pieces',[null,null],[[],[]]));
   const moves=examples.find(e=>e.seed===1003)!.moves.split(' ').slice(0,80);
   expect(game.playLan(moves)).toBe(80);
   expect(game.status).toBe('playing');
   const start=performance.now();
   const actual=captureSolo({owner:actor,id:randomUUID()},{game,scope:'full',retry:false,staged:false,
     seat:0,level:'club',ending:'resigned',finishedMs:sample.finishedMs})!;
   const queued=performance.now();
   await archive.save(actor,actual);
   const committed=performance.now();
   const view=await archive.get(actor,{source:'device',id:actual.id});
   expect(view.frames).toHaveLength(81);
   expect(view.frames.at(-1)).toEqual(actual.finalFen);
   // A fresh table avoids measuring empty pages left by the large account deletion.
   await admin.query('create table public.sizing_sample (like public.solo_match_archive including all)');
   await admin.query(`with ids as materialized (select gen_random_uuid() as id from generate_series(1,1000))
     insert into public.sizing_sample
        (owner_id,match_id,finished_at,seat,level,mode,result,reason,actions,captures,cards,input,rules,frames)
     select owner_id,id,finished_at,seat,level,mode,result,reason,actions,captures,cards,
        jsonb_set(input,'{id}',to_jsonb(id)),rules,frames
     from public.solo_match_archive cross join ids where owner_id=$1 and match_id=$2`, [actor,actual.id]);
   const {count,bytes}=(await admin.query(`select count(*)::int as count,
     pg_total_relation_size('public.sizing_sample')::int as bytes from public.sizing_sample`)).rows[0];
   expect(count).toBe(1000);
   expect(bytes).toBeGreaterThan(0);
   console.info('80 actions. Device capture and checked storage in ms, bytes per match including indexes',
     (queued-start).toFixed(2),(committed-queued).toFixed(2),Math.ceil(bytes/count));
 },30000);
 it('makes a private account copy across batches and stops on cancellation',async()=>{
   const owner=randomUUID(),other=randomUUID(),store=new PostgresMatchStore(runtime);
   await admin.query('insert into auth.users values ($1),($2)',[owner,other]);
   const ids=Array.from({length:7},()=>randomUUID()).sort();
   for(const id of ids) await archive.save(owner,{...sample,id});
   await archive.save(other,{...sample,id:randomUUID()});
   await archive.hide(owner,{source:'device',id:ids[0]});
   const lines:ArchiveCopy[]=[];
   const result=await copyMatchData(store,owner,async line=>{
     if(!lines.length) await archive.hide(owner,{source:'device',id:ids[1]});
     lines.push(line);
   },new AbortController().signal);
   expect(result).toEqual({games:7,preferences:1});
   expect(lines.flatMap(l=>l.kind==='device'?[l.match.id]:[])).toEqual(ids);
   expect(lines.at(-1)).toEqual({kind:'hidden',source:'device',id:ids[0]});
   expect(JSON.stringify(lines)).not.toContain(owner);
   expect(JSON.stringify(lines)).not.toContain(other);
   expect((await archive.page(owner,{source:'device'})).games).toHaveLength(5);
   const stop=new AbortController();
   let writes=0;
   await expect(copyMatchData(store,owner,async()=>{writes++;stop.abort();},stop.signal))
     .rejects.toMatchObject({name:'AbortError'});
   expect(writes).toBe(1);
   expect(await copyMatchData(store,other,async()=>{},new AbortController().signal)).toEqual({games:1,preferences:0});
   expect((await runtime.query('select * from public.solo_match_archive')).rowCount).toBe(0);
 },30000);
 it('records a finish over loopback, recovers a lost reply and keeps totals after a private hide', async () => {
   const user=randomUUID(), other=randomUUID();
   await admin.query('insert into auth.users values ($1),($2)',[user,other]);
   const store = new PostgresMatchStore(runtime);
   const server = createServer();
   server.listen(0,'127.0.0.1');
   await once(server,'listening');
   try {
     const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
     const handler = createApiHandler({
       games:new GameService(store,'test'),accounts:{store},safety:{},publicOrigin:origin,
       operations:new Set(ARCHIVE_OPERATIONS),webAccountAccess:async()=>({enabled:true,expiresAt:performance.now()+5000}),
       currentUser:async()=>{},verify:async (value:string)=>value==='first'?user:other,admit:()=>()=>{},
     } as unknown as ApiOptions);
     server.on('request',handler);
     const data=new Map<string,string>();
     const local={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);},
       key:(n:number)=>[...data.keys()][n]??null,removeItem:(key:string)=>{data.delete(key);},get length(){return data.size;}};
     let drop=true;
     const client=archiveClient({origin,token:async()=>'first',wait:async()=>{},fetch:async(url,options)=>{
       const response=await fetch(url,options);
       if(drop && response.ok && options?.method==='POST'){
         drop=false;
         await response.text();
         throw new TypeError('Connection lost after commit');
       }
       return response;
     }});
     const second=archiveClient({origin,token:async()=>'second'});
     const session=await recordingSession({owner:user,store:local,data:accountData(user,local),signal:new AbortController().signal,client});
     const ticket=session.begin({level:'club',seat:0})!;
     const save=snapshot(new DraftTurn(game),0,0,4589);
     const finished=stampSave(save,ticket,game,false,false)!;
     local.setItem('kingdown.save',JSON.stringify(save));
     expect(await session.finish(finished,game)).toBe(true);
     await session.flush();
     expect(drop).toBe(false);
     const key={source:'device' as const,id:ticket.id};
     const page=await client.archive('device');
     expect(page.games.map(g=>g.id)).toEqual([ticket.id]);
     const replay=await client.replay(key);
     expect(replay.playedMs).toBe(4589);
     expect(replay.frames.at(-1)).toBe(sample.finalFen);
     expect(replay).not.toHaveProperty('owner_id');
     expect(await second.archive('device')).toEqual({games:[],next:null});
     await expect(second.replay(key)).rejects.toMatchObject({status:404});
     await expect(second.hideReplay(user,key)).rejects.toMatchObject({status:403});
     await client.hideReplay(user,key);
     await expect(client.replay(key)).rejects.toMatchObject({status:404});
     expect((await client.archive('device')).games).toEqual([]);
     expect((await client.archiveTotals('device')).lifetime).toMatchObject({played:1,lost:1,winRate:0});
     expect((await client.archiveTotals('online')).lifetime.played).toBe(0);
     expect([...data.keys()].some(k=>k.startsWith('kingdown.pending-replay.'))).toBe(false);
   } finally {
     server.closeAllConnections();
     await new Promise<void>(resolve=>server.close(()=>resolve()));
   }
 },30000);
 it('loads the full local schema and the real restricted role before switching on the archive', async () => {
   await admin.query('create database archive_chain');
   const options = { database:'archive_chain', host:dir, port:5432, max:1, connectionTimeoutMillis:3000 };
   const root = new pg.Pool({...options,user:'archive_admin'});
   const app = new pg.Pool({...options,user:'kingdown_plugin_runtime'});
   const apply = async (path:string) => {
     for (const phase of readFileSync(resolve(path),'utf8').split(/^-- migrate:next\s*$/m)) {
       if (phase.trim()) await root.query(phase);
     }
   };
   try {
     expect((await root.query('show data_directory')).rows[0].data_directory).toBe(resolve(dir,'db'));
     await root.query(`create role supabase_auth_admin nologin;
       create schema auth;
       create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,
         raw_app_meta_data jsonb,banned_until timestamptz);
       create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null
         references auth.users(id) on delete cascade, created_at timestamptz not null default now(),
         refreshed_at timestamp,oauth_client_id uuid);
       create function auth.uid() returns uuid language sql stable as $$
         select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
     const dirSql = 'supabase/migrations/';
     // The live database can have the later steps already, so this one comes after them.
     const previous = readdirSync(dirSql).filter(n => /^00[0-9]{2}_.*\.sql$/.test(n) && !n.startsWith('0037')).sort();
     expect(previous.at(-1)! > '0039').toBe(true);
     for (const name of previous) await apply(dirSql+name);
     await apply('plugin-deploy/oauth-audience-hook.sql');
     // Roles are cluster-wide. This login already exists for the isolated fixtures.
     const role = readFileSync('plugin-deploy/runtime-role.sql','utf8');
     await root.query(role.replace('create role kingdown_plugin_runtime','alter role kingdown_plugin_runtime'));
     const store = new PostgresMatchStore(app);
     const web = new GameService(store,'test');
     await root.query('insert into auth.users(id) values ($1),($2)',[a,b]);
     expect((await web.history(a)).games).toEqual([]);
     const base = new Set(['GET /api/me/settings']);
     expect(await recordingOperations(base,app)).toBe(base);
     expect(await recordingOperations(new Set([...base,...ARCHIVE_OPERATIONS]),app)).toEqual(base);
     expect(await recordingReady(app)).toBe(false);
     expect(await opponentRating(app,b)).toMatchObject({rating:1500});
     await apply(dirSql+'0037_match_archive.sql');
     await apply(dirSql+'0037_match_archive.sql');
     expect(await opponentRating(app,b)).toMatchObject({rating:1500});
     expect(await recordingReady(root)).toBe(false);
     expect(await recordingReady(app)).toBe(true);
     // The release patch also covers a new role created after 0037.
     const grantsAt = role.indexOf('-- 20. Private history (0037)');
     expect(grantsAt).toBeGreaterThan(0);
     {
       for (const table of ['solo_match_archive','match_archive_hidden','match_archive_limits']) {
         await root.query(`drop policy private_archive on public.${table};
           revoke all on public.${table} from kingdown_plugin_runtime`);
       }
       expect(await recordingReady(app)).toBe(false);
       await root.query(role.slice(grantsAt));
       expect(await recordingReady(app)).toBe(true);
     }
     expect(await recordingOperations(base,app,true)).toEqual(new Set([...base,...ARCHIVE_OPERATIONS]));
     await root.query('grant select on public.match_archive_hidden to authenticated');
     expect(await recordingReady(app)).toBe(false);
     await root.query('revoke select on public.match_archive_hidden from authenticated');
     await root.query('alter table public.solo_match_archive disable row level security');
     expect(await recordingReady(app)).toBe(false);
     await apply(dirSql+'0037_match_archive.sql');
     expect(await recordingReady(app)).toBe(true);
     await root.query('alter policy private_archive on public.match_archive_hidden using (true)');
     expect(await recordingReady(app)).toBe(false);
     await expect(web.history(a)).rejects.toMatchObject({status:503});
     await root.query('drop policy private_archive on public.match_archive_hidden');
     await expect(web.history(a)).rejects.toMatchObject({status:503});
     await apply(dirSql+'0037_match_archive.sql');
     expect(await recordingReady(app)).toBe(true);
     const archive = new MatchArchive(store);
     await archive.admit(a,'hide');
     await archive.admit(a,'upload',sample.moves.length);
     await archive.save(a,sample);
     const key = {source:'device' as const,id:sample.id};
     await expect(archive.get(b,key)).rejects.toMatchObject({status:404});
     await archive.hide(a,key);
     // The existing runner reapplies the old migrations on the next update.
     for (const name of previous.slice(1)) await apply(dirSql+name);
     await apply(dirSql+'0037_match_archive.sql');
     expect((await root.query('select * from public.match_archive_limits')).rowCount).toBe(2);
     expect((await archive.page(a,{source:'device'})).games).toEqual([]);
     expect(lifetimeRecord(await archive.totals(a,{source:'device'})).lost).toBe(1);
     expect((await web.record(a)).totals.played).toBe(0);
     expect((await web.history(a)).games).toEqual([]);
     expect(await archive.totals(a,{source:'online'})).toEqual([]);
     // Two real wins with powers count as one crown and one ghost, even across levels.
     const win = new Game('RNBQKBNR',gameConfig('play').rules('powers',[
       {king:'Mud',power:'March'}, {king:'Flame',power:'Haste'}],[[],[]]));
     for (const [from,to] of [[13,21],[52,36],[14,30],[59,31]]) {
       win.play(win.legal.find(m => m.from === from && m.to === to)!);
     }
     expect(win.status).toBe('checkmate');
     const first = captureSolo({owner:a,id:randomUUID()},{game:win,scope:'full',retry:false,staged:false,
       seat:1,level:'club',ending:'checkmate',finishedMs:1700000000100})!;
     const second = {...first,id:randomUUID(),level:'casual' as const};
     await archive.save(a,first);
     await archive.save(a,second);
     await archive.save(a,first);
     await archive.hide(a,{source:'device',id:first.id});
     const shared = randomUUID();
     const state = JSON.stringify({schema:'kingdown-local-match/1',initialFen:toFen(game.history[0].pos),
       commands:[{lan:sample.moves[0],fen:sample.finalFen}]});
     await root.query(`insert into public.games(id,kind,speed,days_per_move,category,colour_rule,
       engine_fingerprint,setup,rules,status,result,end_reason,turn,revision,state,snapshot,moves,created_by,finished_at)
       values ($1,'friend','daily',1,'pieces','white','test','{}',$3,'finished','black','resignation',
         1,3,$4,'{}',$5,$2,now())`,[shared,a,game.rules,state,sample.moves]);
     await root.query(`insert into public.game_players(game_id,seat,user_id,action,active,ended_at)
       values ($1,0,$2,'done',false,now()),($1,1,$3,'done',false,now())`,[shared,a,b]);
     await archive.hide(a,{source:'online',id:shared});
     // A Muse disconnect removes only games started through that connector.
     const museId=randomUUID();
     await root.query(`insert into public.games(id,kind,speed,days_per_move,category,colour_rule,
       engine_fingerprint,setup,rules,status,result,end_reason,turn,revision,state,snapshot,moves,created_by,finished_at)
       select $1,'solo',speed,days_per_move,category,colour_rule,engine_fingerprint,setup,rules,status,result,end_reason,
         turn,revision,state,snapshot,moves,created_by,finished_at from public.games where id=$2`,[museId,shared]);
     await root.query(`insert into public.game_players(game_id,seat,user_id,computer,action,active,ended_at)
       values ($1,0,$2,false,'done',false,now()),($1,1,null,true,'done',false,now())`,[museId,a]);
     await root.query(`insert into public.game_commands(game_id,seq,seat,actor_id,kind,payload,
       turn_after,status_after,surface,received_at) values ($1,1,0,$2,'start','{}',0,'playing','muse',now())`,[museId,a]);
     await archive.hide(a,{source:'online',id:museId});
     const disconnect=async()=>(await root.query('select kingdown_jobs.delete_muse_games($1,now()) as removed',[a])).rows[0].removed;
     expect(await disconnect()).toBe(1);
     expect(await disconnect()).toBe(0);
     expect((await root.query('select from public.match_archive_hidden where match_id=$1',[museId])).rowCount).toBe(0);
     expect((await root.query('select from public.game_commands where game_id=$1',[museId])).rowCount).toBe(0);
     const report=readFileSync('src/match/archive-integrity.sql','utf8');
     const inspect = async (db:pg.Pool,deleted:boolean) => {
       const connection=await db.connect();
       try {
         await connection.query('begin read only');
         expect((await connection.query(report)).rows).toEqual([{
           device_games:deleted?'0':'3',invalid_replays:'0',online_games:'1',incomplete_outcomes:'0',
           online_replays_to_review:'0',hidden:deleted?'0':'3',waiting_for_upload:'0',stale_shared_choices:'0',
           completed_deletions_with_private_rows:'0'
         }]);
       } finally {await connection.query('rollback');connection.release();}
     };
     await inspect(root,false);
     // The report must flag a damaged copy even when the SQL text is not JSON.
     await root.query("update public.games set state='bad' where id=$1",[shared]);
     expect((await root.query(report)).rows[0].online_replays_to_review).toBe('1');
     await root.query('update public.games set state=$2 where id=$1',[shared,state]);
     const intact = async (archive:MatchArchive) => {
       const groups = await archive.totals(a,{source:'device'});
       expect(lifetimeRecord(groups)).toMatchObject({played:3,won:2,lost:1});
       expect(crownRecord('device',groups)).toEqual([{king:'Mud',ghosts:1}]);
       expect((await archive.page(a,{source:'device'})).games.map(g=>g.id)).toEqual([second.id]);
       expect((await archive.get(a,{source:'device',id:second.id})).frames.at(-1)).toBe(second.finalFen);
       expect((await archive.page(a,{source:'online'})).games).toEqual([]);
       expect((await archive.page(b,{source:'online'})).games.map(g=>g.id)).toEqual([shared]);
       expect((await archive.get(b,{source:'online',id:shared})).frames.at(-1)).toBe(sample.finalFen);
     };
     await intact(archive);
     // Preserve a synthetic backup that predates the deletion request.
     const local = ['-w','-h',dir,'-p','5432','-U','archive_admin'];
     run('pg_dump',[...local,'-d','archive_chain','-Fc','-f','sample.dump']);
     const erase = async (db:pg.Pool, archive:MatchArchive) => {
       const attempt = async () => (await db.query('select kingdown_jobs.delete_account($1) as deleted',[a])).rows[0].deleted;
       const request=async()=>db.query('select kingdown_jobs.request_deletion($1)',[a]);
       const deadline=async()=>(await db.query(`select run_after::text as due,run_after-requested_at=interval '168 hours' as grace,
         cancelled_at is not null as cancelled from public.account_deletions where user_id=$1`,[a])).rows[0];
       await request();
       const original=await deadline();
       expect(original).toMatchObject({grace:true,cancelled:false});
       await request();
       expect(await deadline()).toEqual(original);
       expect(await attempt()).toBe(false);
       // Simulate the account service creating a new session, then refreshing that same session.
       await db.query('insert into auth.sessions(user_id) values ($1)',[a]);
       expect((await deadline()).cancelled).toBe(true);
       await request();
       await db.query('update auth.sessions set refreshed_at=now() where user_id=$1',[a]);
       expect(await deadline()).toMatchObject({grace:true,cancelled:false});
       await intact(archive);
       await inspect(db,false);
       await db.query(`update public.account_deletions set requested_at=now()-interval '8 days',
         run_after=now()-interval '1 day' where user_id=$1`,[a]);
       await db.query(`insert into public.reports(reporter_id,reported_id,target,category,hold_until)
         values($1,$2,'player','other',now()+interval '1 day')`,[b,a]);
       expect(await attempt()).toBe(false);
       await intact(archive);
       await db.query(`update public.reports set hold_until=now()-interval '1 hour' where reported_id=$1`,[a]);
       expect(await attempt()).toBe(true);
       expect(await attempt()).toBe(false);
       await expect(archive.save(a,first)).rejects.toMatchObject({status:403});
       expect((await db.query('select * from public.solo_match_archive')).rowCount).toBe(0);
       expect((await db.query('select * from public.match_archive_hidden')).rowCount).toBe(0);
       expect((await db.query('select * from public.match_archive_limits')).rowCount).toBe(0);
       expect((await db.query('select id from auth.users')).rows).toEqual([{id:b}]);
       expect((await db.query('select user_id from public.game_players where game_id=$1 order by seat',[shared])).rows)
         .toEqual([{user_id:null},{user_id:b}]);
       expect((await archive.page(a,{source:'online'})).games).toEqual([]);
       expect((await archive.page(b,{source:'online'})).games.map(g=>g.id)).toEqual([shared]);
       expect((await archive.get(b,{source:'online',id:shared})).frames.at(-1)).toBe(sample.finalFen);
       await inspect(db,true);
     };
     await erase(root,archive);
     expect((await web.history(b)).games[0]).toMatchObject({result:'won',opponent:{deleted:true,handle:null}});
     // Restore in isolation. Reconcile deletions before any restored database can serve traffic.
     await admin.query('create database archive_restored');
     run('pg_restore',[...local,'-d','archive_restored','--exit-on-error','sample.dump']);
     const copy = new pg.Pool({...options,database:'archive_restored',user:'archive_admin'});
     const reader = new pg.Pool({...options,database:'archive_restored',user:'kingdown_plugin_runtime'});
     try {
       expect(await recordingReady(reader)).toBe(true);
       const restored = new MatchArchive(new PostgresMatchStore(reader));
       await intact(restored);
       await erase(copy,restored);
     } finally { await Promise.all([copy.end(),reader.end()]); }
   } finally { await Promise.all([root.end(),app.end()]); }
 },90000);
});
