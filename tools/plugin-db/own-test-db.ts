/** A test file's own disposable database: the name of PLUGIN_TEST_DATABASE_URL with `_<suffix>` before `_test`, made if
 * absent, then given every migration (bootstrap-test.mjs). Test files run at the same time on the shared database, so a
 * test that ends every due game (a sweep), sets a deadline in the past, or changes the schema (also grants and role
 * drops) uses its own copy. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export async function ownTestDatabase(suffix: string, shared = process.env.PLUGIN_TEST_DATABASE_URL ?? '', linksOnly = false): Promise<URL> {
 const url = new URL(shared);
 if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/[a-z0-9_]+_test$/.test(url.pathname) || !/^[a-z0-9]+$/.test(suffix)) throw new Error('Database tests require a disposable loopback database ending in _test');
 const own = new URL(url.href), name = url.pathname.slice(1).replace(/_test$/, `_${suffix}_test`); own.pathname = `/${name}`;
 const server = new URL(url.href); server.pathname = '/postgres';
 const client = new pg.Client({ connectionString: server.href }); await client.connect();
 try {
  if (!(await client.query('select from pg_database where datname=$1', [name])).rowCount) await client.query(`create database ${name}`);
  // Match production for all new test sessions; each session can still select another time zone.
  await client.query(`alter database ${name} set timezone to 'UTC'`);
 }
 finally { await client.end(); }
 execFileSync(process.execPath, [fileURLToPath(new URL('./bootstrap-test.mjs', import.meta.url)), ...(linksOnly ? ['--links-only'] : [])], { env: { ...process.env, PLUGIN_TEST_DATABASE_URL: own.href } });
 // No autovacuum on the copy. A VACUUM or ANALYZE that ends after a role script grants on its table waits for the script's
 // transaction (the in-place pg_class update), and the script's next create policy or drop owned waits for the vacuum's
 // table lock: PostgreSQL then ends one of the two with "deadlock detected" (CI run 39247632012, the jobs test). The tests
 // delete their rows, so one VACUUM here keeps a copy that later runs use again small.
 const copy = new pg.Client({ connectionString: own.href }); await copy.connect();
 try {
  const tables = (await copy.query(`select c.oid::regclass::text as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where c.relkind='r' and c.relpersistence='p' and n.nspname not in ('pg_catalog','information_schema')`)).rows.map(row => row.name as string);
  await copy.query(tables.map(table => `alter table ${table} set (autovacuum_enabled=false);`).join('\n'));
  await copy.query(`vacuum ${tables.join(',')}`);
 } finally { await copy.end(); }
 return own;
}
