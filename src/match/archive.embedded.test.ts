/** Optional local proof of the archive queries when this host cannot start PostgreSQL.
 * One in-memory SQLite connection. No PostgreSQL policies, privileges or locking are simulated.
 * Keep the independent native tests in archive.db.test.ts as the release gate. */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { captureSolo } from '../account/match-archive';
import { Game } from '../game';
import { gameConfig } from '../rules/game-config';
import { MatchArchive } from './archive';
import { lifetimeRecord } from './archive-format';
import type { PostgresMatchStore } from './store';

function portable(sql: string) {
  return sql.replaceAll('public.', '').replaceAll('auth.users','users')
    .replaceAll('select from ', 'select 1 from ')
    .replace(/\b(uuid|timestamptz|jsonb)\b|text\[\]/g, 'text')
    .replaceAll('jsonb_typeof(', 'json_type(').replaceAll('jsonb_array_length(', 'json_array_length(')
    .replaceAll('cardinality(', 'json_array_length(').replaceAll('statement_timestamp()', 'CURRENT_TIMESTAMP')
    .replace('frames[actions + 1]', "json_extract(frames,'$[' || actions || ']')")
    .replace(/include \([^)]+\)/, '')
    .replace(/to_char\(([spg]\.\w+) at time zone [^)]+\)/, '$1')
    .replace(/::(text|int)\b/g,'')
    .replace(/\((input|\$3)-'finishedMs'-'playedMs'\)/g, "json_remove($1,'$.finishedMs','$.playedMs')");
}

function embedded(db: DatabaseSync) {
  const sql = readFileSync('supabase/migrations/0037_match_archive.sql','utf8');
  const ddl = sql.slice(sql.indexOf('create table'), sql.indexOf('do $$'));
  db.function('isfinite', value => Number.isFinite(Date.parse(String(value))) ? 1 : 0);
  db.exec(`pragma foreign_keys=on;
    create table users(id text primary key);
    create table games(id text primary key,kind text,level text,status text,end_reason text,result text,
      state text,moves text,rules text,finished_at text);
    create table game_players(user_id text,game_id text,seat integer,ended_at text);
    ${portable(ddl)}`);
  const plans: string[] = [];
  const client = {
    async query(sql: string, values: unknown[] = []) {
      if (sql.startsWith('select set_config(')) return; // No per-connection settings on SQLite.
      const args: SQLInputValue[] = [];
      const query = portable(sql).replace(/\$(\d+)/g, (_, index) => {
        const v = values[Number(index)-1];
        args.push(v instanceof Date ? v.toISOString().replace('Z','000Z')
          : typeof v === 'object' ? JSON.stringify(v) : v as string | number);
        return '?';
      });
      if (/^(delete|insert) /i.test(query)) return { rowCount: db.prepare(query).run(...args).changes };
      if (query.includes('limit 21')) {
        plans.push(...db.prepare('explain query plan ' + query).all(...args).map(row => String(row.detail)));
      }
      const rows = db.prepare(query).all(...args).map(row => {
        const output: Record<string,unknown> = { ...row };
        for (const field of ['rules','moves','frames']) {
          if (typeof row[field] === 'string') output[field] = JSON.parse(row[field]);
        }
        if (row.same != null) output.same = !!row.same;
        return output;
      });
      return { rows, rowCount: rows.length };
    },
  };
  const store = {
    async transaction<T>(task: (client: PoolClient) => Promise<T>) {
      db.exec('begin immediate');
      try { const result = await task(client as unknown as PoolClient); db.exec('commit'); return result; }
      catch (error) { db.exec('rollback'); throw error; }
    },
    async lockAccounts() { /* A single writer already owns the whole transaction. */ },
  } as unknown as PostgresMatchStore;
  return { archive: new MatchArchive(store), plans };
}

describe.skipIf(process.env.KINGDOWN_ARCHIVE_DISPOSABLE !== 'embedded')('isolated in-memory match archive', () => {
  it('counts a full game once after a hide arrives first, including repeat wins and a draw', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    try {
      const { archive } = embedded(db);
      const owner = randomUUID(), source = 'device' as const;
      db.prepare('insert into users values (?)').run(owner);
      const mates = [[13,21],[52,36],[14,30],[59,31]];
      const cycle = [[6,21],[62,45],[21,6],[45,62]];
      for (const [i,seat] of ([1,1,0,0] as const).entries()) {
        const game = new Game('RNBQKBNR', gameConfig('play').rules('pieces',[null,null],[[],[]]));
        for (const [from,to] of (i===3 ? [...cycle,...cycle] : mates)) {
          game.play(game.legal.find(m=>m.from===from && m.to===to)!);
        }
        const id = randomUUID(), key = {source,id};
        const record = captureSolo({owner,id},{game,scope:'full',retry:false,staged:false,seat,level:'club',
          ending:i===3?'drawRepetition':'checkmate',finishedMs:1700000000000})!;
        if (i%2===0) await archive.hide(owner,key);
        await archive.save(owner,record);
        await archive.hide(owner,key);
        await archive.save(owner,record);
        await expect(archive.get(owner,key)).rejects.toMatchObject({status:404});
      }
      expect((await archive.page(owner,{source})).games).toEqual([]);
      expect(lifetimeRecord(await archive.totals(owner,{source}))).toEqual({won:2,lost:1,drawn:1,played:4,winRate:0.5});
      expect(db.prepare('select count(*) as n from solo_match_archive').get()?.n).toBe(4);
    } finally { db.close(); }
  });
  it('keeps a 50% record and every win when a player hides all their losses, then everything', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    try {
      const { archive } = embedded(db);
      const a=randomUUID(), b=randomUUID(), outsider=randomUUID();
      db.prepare('insert into users values (?),(?),(?)').run(a,b,outsider);
      const source='online' as const;
      expect(lifetimeRecord(await archive.totals(a,{source})).winRate).toBeNull();
      const ids = Array.from({length:8}, () => randomUUID());
      const time='2026-12-26T12:34:56.123000Z';
      const powers=JSON.stringify({kings:[{king:'Frost',power:'Freeze'},{king:'Flame',power:'Strike'}]});
      for (const [n,id] of ids.entries()) {
        const result = n<4 ? 'white' : n<7 ? 'black' : 'draw';
        db.prepare("insert into games values (?,?,null,'finished',?,?,'{}','[]',?,?)")
          .run(id,n===7?'random':'friend',n===7?'agreement':'resignation',result,powers,time);
        db.prepare('insert into game_players values (?,?,0,?),(?,?,1,?)').run(a,id,time,b,id,time);
      }
      const before=await archive.totals(a,{source});
      expect(lifetimeRecord(before)).toEqual({played:8,won:4,lost:3,drawn:1,winRate:0.5});
      expect(before.find(r=>r.rival==='Flame' && r.kind==='friend')?.won).toBe(4);
      for (const id of ids.slice(4,7)) {
        for (let i=0;i<32;i++) await archive.hide(a,{source,id});
        await expect(archive.hide(outsider,{source,id})).rejects.toMatchObject({status:404});
      }
      const visible=(await archive.page(a,{source})).games;
      expect(visible).toHaveLength(5);
      expect(visible.every(g=>g.result!=='lost')).toBe(true);
      expect(await archive.totals(a,{source})).toEqual(before);
      expect(db.prepare('select count(*) as n from match_archive_hidden').get()?.n).toBe(3);
      for (const id of ids) await archive.hide(a,{source,id});
      expect((await archive.page(a,{source})).games).toHaveLength(0);
      expect(await archive.totals(a,{source})).toEqual(before);
      expect((await archive.page(b,{source})).games).toHaveLength(8);
      expect(lifetimeRecord(await archive.totals(b,{source})).winRate).toBe(3/8);
      expect(db.prepare('select count(*) as n from games').get()?.n).toBe(8);
    } finally { db.close(); }
  });
  it('executes the application queries, owner filters, hiding, replay, totals and deep pages', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    try {
      const { archive, plans } = embedded(db);
      const a = randomUUID(), b = randomUUID(), id = randomUUID();
      db.prepare('insert into users values (?),(?)').run(a,b);
      const kings = [{ king:'Frost', power:'Freeze' }, { king:'Flame', power:'Strike' }] as const;
      const game = new Game('RNBQKBNR',gameConfig('play').rules('powers',kings,[[],[]]));
      game.play(game.legal[0]);
      const record = captureSolo({owner:a,id}, {game,scope:'full',retry:false,staged:false,seat:0,
        level:'club',ending:'resigned',finishedMs:1700000000000})!;
      const ref = {source:'device' as const,id};
      for (let i=0; i<32; i++) {
        expect(await archive.save(a,{...record,finishedMs:record.finishedMs+i})).toEqual({id,status:'stored'});
      }
      expect(await archive.totals(a,deviceSource)).toEqual([{kind:'solo',level:'club',rival:'Flame',won:0,lost:1,drawn:0}]);
      await expect(archive.save(a,{...record,level:'beginner'})).rejects.toMatchObject({status:409});
      await expect(archive.get(b,ref)).rejects.toMatchObject({status:404});
      await archive.hide(b,ref);
      expect(await archive.save(b,record)).toEqual({id,status:'stored'});
      const replay = await archive.get(a,ref);
      expect(replay.frames.at(-1)).toBe(record.finalFen);
      expect(replay.moves).toEqual(record.moves);
      expect(replay.finished).toBe(new Date(record.finishedMs).toISOString().replace('Z','000Z'));
      const insert = db.prepare(`insert into solo_match_archive
        (owner_id,match_id,finished_at,seat,level,mode,result,reason,actions,captures,cards,input,rules,frames)
        select owner_id,?,finished_at,seat,level,mode,result,reason,actions,captures,cards,
          json_set(input,'$.id',?),rules,frames from solo_match_archive where owner_id=? and match_id=?`);
      const ids = [id];
      db.exec('begin');
      for (let i=0; i<10000; i++) {
        const next = randomUUID();
        insert.run(next,next,a,id);
        ids.push(next);
      }
      db.exec('commit');
      ids.sort().reverse();
      const start = performance.now();
      const first = await archive.page(a,deviceSource);
      const firstMs = performance.now()-start;
      expect(first.games.map(row=>row.id)).toEqual(ids.slice(0,20));
      expect(first.games[0]).not.toHaveProperty('frames');
      expect(first.games[0]).not.toHaveProperty('input');
      await archive.hide(a,{...ref,id:ids[19]});
      const next = await archive.page(a,{source:'device',before:first.next});
      expect(next.games.map(row=>row.id)).toEqual(ids.slice(20,40));
      const tailStart = performance.now();
      const last = await archive.page(a,{source:'device',before:replay.finished+'|'+ids.at(-12)});
      const tailMs = performance.now()-tailStart;
      expect(last.games.map(row=>row.id)).toEqual(ids.slice(-11));
      expect(last.next).toBeNull();
      expect(plans.filter(p=>p.includes('solo_archive_page'))).toHaveLength(3);
      const countStart = performance.now();
      const totals = await archive.totals(a,deviceSource);
      const countMs = performance.now()-countStart;
      expect(totals).toEqual([{kind:'solo',level:'club',rival:'Flame',won:0,lost:10001,drawn:0}]);
      console.info('SQLite in memory, synthetic data only, milliseconds', {firstMs,tailMs,countMs});
      expect((await archive.totals(b,deviceSource))[0].lost).toBe(1);
      expect((await archive.page(b,deviceSource)).games).toHaveLength(0);
      await expect(archive.get(b,ref)).rejects.toMatchObject({status:404});
      await archive.hide(a,ref);
      expect(await archive.save(a,record)).toEqual({id,status:'stored'});
      await expect(archive.save(a,{...record,level:'beginner'})).rejects.toMatchObject({status:409});
      await expect(archive.get(a,ref)).rejects.toMatchObject({status:404});
      expect(await archive.totals(a,deviceSource)).toEqual(totals);
      expect(db.prepare('select frames from solo_match_archive where owner_id=? and match_id=?').get(a,id)?.frames)
        .toBe(JSON.stringify(replay.frames));
      db.prepare("insert or ignore into match_archive_hidden select owner_id,'device',match_id from solo_match_archive where owner_id=?").run(a);
      expect((await archive.page(a,deviceSource)).games).toHaveLength(0);
      expect(await archive.totals(a,deviceSource)).toEqual(totals);
      expect(db.prepare('select count(*) as n from solo_match_archive where owner_id=?').get(a)?.n).toBe(10001);
      const shared = {source:'online' as const,id:randomUUID()};
      const state = {schema:'kingdown-local-match/1',initialFen:replay.frames[0],commands:[{lan:record.moves[0],fen:record.finalFen}]};
      db.prepare("insert into games values (?,'friend',null,'finished','resignation','black',?,?,?,?)")
        .run(shared.id,JSON.stringify(state),JSON.stringify(record.moves),JSON.stringify({kings}),replay.finished);
      db.prepare('insert into game_players values (?,?,0,?),(?,?,1,?)').run(a,shared.id,replay.finished,b,shared.id,replay.finished);
      expect(await archive.get(a,shared)).toMatchObject({result:'lost',rival:'Flame'});
      expect(await archive.get(b,shared)).toMatchObject({result:'won',rival:'Frost'});
      await archive.hide(a,shared);
      expect(await archive.totals(a,{source:'online'})).toEqual([{kind:'friend',level:null,rival:'Flame',won:0,lost:1,drawn:0}]);
      expect((await archive.page(a,{source:'online'})).games).toHaveLength(0);
      await expect(archive.get(a,shared)).rejects.toMatchObject({status:404});
      expect((await archive.page(b,{source:'online'})).games).toHaveLength(1);
      db.prepare('delete from users where id=?').run(a);
      for (const table of ['solo_match_archive','match_archive_hidden']) {
        expect(db.prepare('select count(*) as n from '+table+' where owner_id=?').get(a)?.n).toBe(0);
      }
    } finally { db.close(); }
  }, 60000);
});
const deviceSource = {source:'device'};
