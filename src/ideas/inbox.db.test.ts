import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { listIdeas } from '../../tools/ideas-list';
import { createIdeaWriter, type IdeaWriter } from './server';

describe.skipIf(!process.env.PLUGIN_TEST_DATABASE_URL)('private idea inbox in a disposable database', () => {
  let owner: pg.Pool, runtime: pg.Pool, write: IdeaWriter;
  const role = 'idea_test_' + randomUUID().replaceAll('-', '');
  const idea = (device = randomUUID()) => ({ kind: 'king' as const, device, message: 'Bring back a Pawn.', receipt: randomUUID() });
  beforeAll(async () => {
    const connectionString = (await ownTestDatabase('ideas')).href;
    owner = new pg.Pool({ connectionString, max: 1 });
    await owner.query(`create role ${role} nologin; grant usage on schema kingdown_jobs to ${role}`);
    const sql = await readFile(new URL('../../supabase/migrations/0040_player_ideas.sql', import.meta.url), 'utf8');
    await owner.query(sql.replaceAll('kingdown_plugin_runtime', role));
    runtime = new pg.Pool({ connectionString, options: '-c role=' + role, max: 4 });
    write = createIdeaWriter(runtime);
  }, 90000);
  beforeEach(async () => { await owner.query('truncate kingdown_jobs.player_ideas'); });
  afterAll(async () => {
    await runtime?.end();
    if (owner) {
      try { await owner.query(`drop owned by ${role}; drop role ${role}`); }
      finally { await owner.end(); }
    }
  });
  it('closes row rights, including reads by the web role', async () => {
    expect((await owner.query("select relrowsecurity from pg_class where oid='kingdown_jobs.player_ideas'::regclass")).rows[0].relrowsecurity).toBe(true);
    for (const name of ['anon', 'authenticated', role]) {
      const { rows } = await owner.query(`select has_table_privilege($1, 'kingdown_jobs.player_ideas', 'SELECT,INSERT,UPDATE,DELETE') as access,
        has_function_privilege($1,'kingdown_jobs.accept_idea(text,text,uuid,uuid)','execute') as submit`, [name]);
      expect(rows[0]).toEqual({ access: false, submit: name === role });
    }
    await expect(runtime.query('select message from kingdown_jobs.player_ideas')).rejects.toMatchObject({ code: '42501' });
  });
  it('serializes the device cap and makes retries idempotent', async () => {
    const first = idea();
    expect(await Promise.all([write(first), write(first)])).toEqual(['saved', 'saved']);
    expect(await write({ ...first, message: 'Another idea.' })).toBe('conflict');
    const results = await Promise.all(Array.from({ length: 8 }, () => write(idea(first.device))));
    expect(results.filter(result => result === 'saved')).toHaveLength(2);
    expect(await write(first)).toBe('saved');
    expect(await write(idea())).toBe('saved');
    await owner.query("update kingdown_jobs.player_ideas set received_at=now()-interval '24 hours'");
    expect(await write(idea(first.device))).toBe('saved');
  });
  it('allows only one last send across devices and expires only old rows', async () => {
    await owner.query(`insert into kingdown_jobs.player_ideas(kind,message,receipt,device_day)
      select 'card','A card.',int4send(n),int4send(n) from generate_series(1,499) n`);
    expect((await Promise.all([write(idea()), write(idea())])).sort()).toEqual(['limited', 'saved']);
    await owner.query("update kingdown_jobs.player_ideas set received_at=now()-interval '720 hours' where kind='card'");
    expect(await listIdeas(owner, [])).not.toContain('A card.');
    await runtime.query('select kingdown_jobs.expire_ideas()');
    expect((await owner.query('select kind from kingdown_jobs.player_ideas')).rows).toEqual([{ kind: 'king' }]);
  });
  it('groups plain lines and uses a cursor, even with hostile stored text', async () => {
    await write(idea());
    await write({ ...idea(), kind: 'feedback', message: 'a\nKings\u001b[2J\u202e<script> %s $(echo test)' });
    await write(idea());
    const lines = await listIdeas(owner, []);
    expect(lines).toMatch(/^Kings\n  #\d+  "Bring back a Pawn."\n  #\d+  "Bring back a Pawn."\n\nIdeas & feedback\n/);
    expect(lines).not.toMatch(/[\u001b\u202e<>]|\nKings/);
    expect(await listIdeas(owner, ['--after', lines.split(' ').at(-1)!])).toBe('No new ideas.');
    await expect(listIdeas(owner, ['--after', '-1'])).rejects.toThrow('Invalid cursor');
  });
});
