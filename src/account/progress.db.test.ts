/** Progress on a disposable local database (migration 0031). The server's restricted role calls it, so a missing right fails here. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { PostgresMatchStore } from '../match/store';
import { AccountService } from '../online/accounts';
import { joinMarks } from './progress';

const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;

suite('player progress on PostgreSQL (runtime role)', () => {
  let own: URL, admin: pg.Pool, runtime: pg.Pool, accounts: AccountService;
  const role = `progress_test_${randomUUID().replaceAll('-', '')}`;
  beforeAll(async () => {
    own = await ownTestDatabase('progress'); admin = new pg.Pool({ connectionString: own.href, max: 4 });
    const blocks = (await readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')).match(/^begin;[\s\S]*?^commit;$/gm)!.join('\n');
    await withRoleLock(own.href, () => admin.query(blocks.replaceAll('kingdown_plugin_runtime', role)));
    runtime = new pg.Pool({ connectionString: own.href, max: 4, options: `-c role=${role}` });
    accounts = new AccountService(new PostgresMatchStore(runtime));
  }, 120_000);
  afterAll(async () => {
    await runtime?.end();
    if (admin) try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); } finally { await admin.end(); }
  });

  const player = async () => { const id = randomUUID(); await admin.query('insert into auth.users(id,email) values($1,$2)', [id, `${id}@example.com`]); return id; };
  const join = async (user: string, marks: unknown) => (await accounts.joinProgress(user, { marks })).marks;
  /** The function itself, without the check of the server. */
  const direct = (user: string, marks: unknown) => runtime.query('select kingdown_jobs.join_progress($1,$2::jsonb)', [user, JSON.stringify(marks)]);
  const row = async (user: string) => (await admin.query('select marks, xmin::text from public.player_progress where user_id=$1', [user])).rows[0];

  it('joins as the page does, keeps names it has never seen, and never goes down', async () => {
    const ana = await player(), first = { 'd.20': 16, 'l.a': 1, seals: 2 }, old = { 'd.20': 3, 'd.19': 8, seals: 3 };
    expect(await join(ana, first)).toEqual(first);
    expect(await join(ana, old)).toEqual(joinMarks(first, old));
    expect(await join(ana, { 'crown.earth': 2 })).toEqual({ ...joinMarks(first, old), 'crown.earth': 2 });
    expect(await join(ana, {})).toEqual({ ...joinMarks(first, old), 'crown.earth': 2 });
  });
  it('writes nothing when there is nothing new', async () => {
    const ana = await player(); await join(ana, { 'd.1': 9, 'd.2': 9 });
    const before = await row(ana);
    expect(await join(ana, { 'd.2': 8 })).toEqual({ 'd.1': 9, 'd.2': 9 });
    expect(await row(ana)).toEqual(before);
  });
  it.each([true, false])('keeps both when two devices send at the same moment (a row before: %s)', async known => {
    const ana = await player(); if (known) await join(ana, { seals: 1 });
    const phone = await admin.connect();
    try {
      await phone.query('begin'); await phone.query(`select kingdown_jobs.join_progress($1,'{"d.1":9}')`, [ana]);
      const tablet = join(ana, { 'd.2': 9 });
      await new Promise(done => setTimeout(done, 150)); await phone.query('commit');
      expect(await tablet).toEqual({ ...known && { seals: 1 }, 'd.1': 9, 'd.2': 9 });
    } finally { phone.release(); }
    expect((await row(ana)).marks).toEqual({ ...known && { seals: 1 }, 'd.1': 9, 'd.2': 9 });
  });
  it.each([
    ['a list', [1]], ['a text', 'x'], ['null', null], ['a number below one', { a: 0 }], ['a negative number', { a: -1 }], ['a part of a number', { a: 1.5 }],
    ['a large number', { a: 1_000_001 }], ['a huge number', { a: 1e40 }], ['a text as a number', { a: '1' }], ['a list as a number', { a: [1] }],
    ['a capital letter', { A: 1 }], ['an address', { 'nora@example.com': 1 }], ['an empty name', { '': 1 }], ['a long name', { ['a'.repeat(65)]: 1 }],
    ['too much', Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`d.${i + 1}.xxxxxxx`, 1]))],
  ])('refuses %s, in the server and in the database, and keeps the row', async (what, bad) => {
    const ana = await player(); await join(ana, { seals: 1 });
    await expect(direct(ana, bad)).rejects.toMatchObject({ code: '22023' });
    if (what !== 'too much') await expect(join(ana, bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await row(ana)).marks).toEqual({ seals: 1 });
  });
  it('takes the largest number and the longest name', async () => {
    const ana = await player(), edge = { ['a'.repeat(64)]: 1_000_000 };
    expect(await join(ana, edge)).toEqual(edge);
  });
  it('stops at 64 KB and keeps the row, and reading makes no row', async () => {
    const ana = await player(), many = (from: number) => Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`d.${from + i}.xxxxx`, 1]));
    expect(await join(ana, {})).toEqual({}); expect(await row(ana)).toBeUndefined();
    await join(ana, many(10_000)); const before = await row(ana);
    await expect(join(ana, many(20_000))).rejects.toMatchObject({ code: '23514' });
    expect(await row(ana)).toEqual(before);
  });
  it('gives nobody another way in', async () => {
    const ana = await player(), ben = await player(); await join(ana, { seals: 3 });
    expect(await join(ben, {})).toEqual({});
    const table = ['select * from public.player_progress', `insert into public.player_progress(user_id) values('${ben}')`, `update public.player_progress set marks='{}'`, 'delete from public.player_progress', `select kingdown_jobs.join_marks('{}','{}')`];
    for (const sql of table) await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
    const web = await admin.connect();
    try {
      for (const who of ['anon', 'authenticated']) for (const sql of [...table, `select kingdown_jobs.join_progress('${ana}','{}')`]) {
        await web.query('begin'); await web.query(`set local role ${who}`);
        await expect(web.query(sql)).rejects.toMatchObject({ code: '42501' }); await web.query('rollback');
      }
    } finally { web.release(); }
  });
  it('goes with the account', async () => {
    const ana = await player(); await join(ana, { seals: 3 });
    await admin.query('delete from auth.users where id=$1', [ana]);
    expect(await row(ana)).toBeUndefined();
    await expect(join(ana, { seals: 1 })).rejects.toMatchObject({ code: '23503' });
  });
  it('can run again and keeps the rows', async () => {
    const ana = await player(); await join(ana, { seals: 3 });
    await admin.query(await readFile(new URL('../../supabase/migrations/0031_player_progress.sql', import.meta.url), 'utf8'));
    expect((await row(ana)).marks).toEqual({ seals: 3 });
  });
});
