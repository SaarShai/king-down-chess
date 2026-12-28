/**
 * The guest seat in its launch states, over real HTTP and PostgreSQL as the runtime role:
 * - a database with every migration: what a guest may read of the host, and a host who did not allow guests;
 * - a database that stops at migration 0026: the release goes out before the operator adds the guest tables, so the
 *   account game must work and each guest route must give its "closed" answer, never a server error.
 * Each part has its own database copy ("_guestlaunch" and "_guestbefore" before "_test").
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMigration } from '../../tools/plugin-db/apply-migration.mjs';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { checkPluginDatabase } from '../../tools/plugin-db-check.mjs';
import { createFunnelWriter } from '../diagnostics/funnel-server';
import type { View } from '../match/protocol';
import { GameService } from '../match/service';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { AccountService } from '../online/accounts';
import { cleanup, runDeletions, sweepDeadlines } from '../online/jobs';
import { SafetyService } from '../online/safety';
import { PluginService } from '../plugin/service';
import { createAdmission } from './admission';
import { createApiHandler, sessionVerifier } from './http';

vi.setConfig({ testTimeout: 90_000 });
const suite = process.env.PLUGIN_TEST_DATABASE_URL ? describe : describe.skip;
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
type Reply = { status: number; body: any; text: string };

/** The website API on a loopback port, with the services on `runtime`. */
async function website(admin: pg.Pool, runtime: pg.Pool) {
 const supabase = 'https://project.supabase.co', secret = randomUUID() + randomUUID();
 const routes = [...read('src/api/http.ts').matchAll(/^\s*'((?:GET|POST|PUT|PATCH|DELETE) \/api\/[^']*)':/gm)].map(match => match[1]);
 const store = new PostgresMatchStore(runtime), funnel = createFunnelWriter(runtime), games = new GameService(store, secret, funnel);
 const pair = await generateKeyPair('ES256'), jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'local', alg: 'ES256' }] });
 const sign = (sub: string) => { const now = Math.floor(Date.now() / 1000); return new SignJWT({ iss: `${supabase}/auth/v1`, aud: 'authenticated', sub, role: 'authenticated', is_anonymous: false, iat: now, exp: now + 600 }).setProtectedHeader({ alg: 'ES256', kid: 'local' }).sign(pair.privateKey); };
 const server: Server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
 const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
 const api = createApiHandler({ games, players: new PluginService(store, secret), accounts: new AccountService(store), safety: new SafetyService(store), publicOrigin: address,
  operations: new Set(routes), funnel, verify: sessionVerifier(supabase, jwks), webAccountAccess: async () => ({ enabled: true, expiresAt: performance.now() + 5000 }), admit: createAdmission(), currentUser: async () => {} });
 server.on('request', (req, res) => { void api(req, res); });
 const call = async (key: string, { seat, user, body }: { seat?: string; user?: string; body?: unknown } = {}): Promise<Reply> => {
  const [method, path] = key.split(' ');
  const response = await fetch(address + path, { method, headers: { ...seat !== undefined && { 'X-Kingdown-Seat': seat }, ...user && { Authorization: `Bearer ${await sign(user)}` }, ...body !== undefined && { 'Content-Type': 'application/json' } },
   ...body !== undefined && { body: JSON.stringify(body) } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined, text };
 };
 const account = async (name: string) => {
  const id = randomUUID(), handle = `${name}-${id.slice(0, 6)}`;
  await admin.query('insert into auth.users(id) values($1)', [id]);
  await admin.query('update public.profiles set handle=$2 where id=$1', [id, handle]);
  return { id, handle };
 };
 const link = async (owner: string) => {
  const made = await call('POST /api/games', { user: owner, body: { kind: 'friend', open_link: true, options: CLASSIC, command_id: randomUUID() } });
  expect(made.status, made.text).toBe(201);
  return { gameId: made.body.view.game_id as string, token: made.body.invite.token as string };
 };
 const move = (gameId: string, view: View, who: { seat?: string; user?: string }) => call(`POST /api/games/${gameId}/commands`, { ...who, body: { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [view.legal.find(lan => !lan.includes('!'))!] } } });
 return { games, call, account, link, move, close: async () => { server.closeAllConnections(); await new Promise(done => server.close(done)); } };
}
const seatKey = () => randomBytes(32).toString('base64url');
async function runtimePool(own: URL, admin: pg.Pool, role: string, sql: string) {
 const password = randomUUID();
 await withRoleLock(own.href, () => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`));
 const url = new URL(own.href); url.username = role; url.password = password;
 return new pg.Pool({ connectionString: url.href, max: 5 });
}
async function dropRole(own: URL, admin: pg.Pool, role: string) {
 try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
 finally { await admin.end(); }
}

suite('the guest seat with the join switch on', () => {
 const role = `guestlaunch_${randomUUID().replaceAll('-', '')}`;
 let own: URL, admin: pg.Pool, runtime: pg.Pool, site: Awaited<ReturnType<typeof website>>;
 beforeAll(async () => {
  own = await ownTestDatabase('guestlaunch');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  runtime = await runtimePool(own, admin, role, read('plugin-deploy/runtime-role.sql'));
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from auth.users; update public.guest_access set join_enabled=true,counts_enabled=false,guest_seats_hard_stop=false');
  site = await website(admin, runtime);
 }, 120_000);
 afterAll(async () => { await site?.close(); await runtime?.end(); if (admin) await dropRole(own, admin, role); });

 it('shows a guest the name and icon of the host, and no other fact of the account', async () => {
  const host = await site.account('host'), key = seatKey(), { gameId, token } = await site.link(host.id);
  await admin.query('update auth.users set raw_user_meta_data=$2,email=$3 where id=$1', [host.id, { avatar_url: 'https://lh3.googleusercontent.com/a/host-picture', full_name: 'Private Name' }, 'private@example.invalid']);
  const joined = await site.call('POST /api/guest/join', { seat: key, body: { token } });
  expect(joined.status, joined.text).toBe(200);
  const full = await site.call(`GET /api/games/${gameId}`, { seat: key }), listed = await site.call('GET /api/guest', { seat: key });
  for (const reply of [joined, full]) {
   expect(reply.body.opponent).toEqual({ handle: host.handle, icon: null, avatar: null, computer: false, deleted: false, last_seen_ms: null });
  }
  for (const reply of [joined, full, listed]) for (const secret of [host.id, 'host-picture', 'Private Name', 'private@example.invalid']) expect(reply.text).not.toContain(secret);
 });

 it('takes one guest on the open link of a host who changed no setting', async () => {
  const host = await site.account('host'), friend = await site.account('friend'), { token } = await site.link(host.id);
  expect((await admin.query('select challenge_from from public.profiles where id=$1', [host.id])).rows).toEqual([{ challenge_from: 'signed-in' }]);
  const joined = await site.call('POST /api/guest/join', { seat: seatKey(), body: { token } });
  expect(joined.status, joined.text).toBe(200);
  expect((await admin.query('select count(*)::int as n from public.guest_seats where made_by=$1', [host.id])).rows).toEqual([{ n: 1 }]);
  // The seat is taken: neither an account nor a second guest gets it.
  expect((await site.call('POST /api/invites/redeem', { user: friend.id, body: { token } })).status).toBe(409);
  expect((await site.call('POST /api/guest/join', { seat: seatKey(), body: { token } })).status).toBe(409);
 });
});

suite('the guest seat before migrations 0027 to 0029', () => {
 const role = `guestbefore_${randomUUID().replaceAll('-', '')}`;
 let own: URL, admin: pg.Pool, runtime: pg.Pool, site: Awaited<ReturnType<typeof website>>;
 beforeAll(async () => {
  own = await ownTestDatabase('guestbefore');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  // The live database before the operator adds the guest tables: migrations 0001 to 0026 and the role blocks 1 to 15.
  await withRoleLock(own.href, async () => {
   await admin.query(`drop schema public cascade; drop schema auth cascade; drop schema if exists kingdown_jobs cascade; drop schema if exists kingdown_oauth cascade;
    create schema public; create schema auth; grant usage on schema public to anon, authenticated;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, banned_until timestamptz);
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), refreshed_at timestamp, oauth_client_id uuid);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
   for (const name of readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter(name => /^\d{4}_.*\.sql$/.test(name) && name < '0027').sort()) await applyMigration(admin, read(`supabase/migrations/${name}`));
   await admin.query(read('plugin-deploy/oauth-audience-hook.sql'));
  });
  const blocks = read('plugin-deploy/runtime-role.sql').match(/^begin;[\s\S]*?^commit;$/gm)!;
  expect(blocks).toHaveLength(23);
  runtime = await runtimePool(own, admin, role, blocks.slice(0, 15).join('\n'));
  site = await website(admin, runtime);
 }, 120_000);
 afterAll(async () => { await site?.close(); await runtime?.end(); if (admin) await dropRole(own, admin, role); });

 it('passes the start check of the server with no guest table', async () => {
  expect((await admin.query("select to_regclass('public.guest_access') as access, to_regclass('public.funnel_counts') as counts")).rows).toEqual([{ access: null, counts: null }]);
  await checkPluginDatabase(runtime);
 });

 it('says that guests are off and closes each guest route with no server error', async () => {
  const host = await site.account('host'), { gameId, token } = await site.link(host.id), seat = seatKey();
  expect((await site.call('GET /api/status?guest=1')).body).toMatchObject({ account_access: 'open', guest_join: false, guest_counts: false });
  for (const [route, body] of [['POST /api/guest/join', { token }], ['GET /api/guest', undefined], [`GET /api/games/${gameId}`, undefined], [`POST /api/games/${gameId}/seen`, {}]] as const) {
   const reply = await site.call(route, { seat, body });
   expect([reply.status, reply.body.code], route).toEqual([403, 'GUEST_OFF']);
  }
  const claim = await site.call('POST /api/guest/claim', { user: host.id, body: { seat_key: seat } });
  expect([claim.status, claim.body.code]).toEqual([403, 'GUEST_OFF']);
  expect((await site.call('POST /api/f', { body: { event: 'land', source: 'friend' } })).status).toBe(204);
 });

 it('keeps account link games and both histories, but no direct rematch before the Friends tables', async () => {
  const host = await site.account('host'), friend = await site.account('friend'), { gameId, token } = await site.link(host.id);
  expect((await site.call('POST /api/invites/preview', { user: friend.id, body: { token } })).status).toBe(200);
  expect((await site.call('POST /api/invites/redeem', { user: friend.id, body: { token } })).status).toBe(200);
  let turn = host.id;
  for (let ply = 0; ply < 4; ply++) {
   const view = (await site.call(`GET /api/games/${gameId}`, { user: turn })).body as View, sent = await site.move(gameId, view, { user: turn });
   expect(sent.status, sent.text).toBe(200);
   turn = turn === host.id ? friend.id : host.id;
  }
  const command = async (user: string, action: object) => site.call(`POST /api/games/${gameId}/commands`, { user, body: { command_id: randomUUID(), expected_revision: ((await site.call(`GET /api/games/${gameId}`, { user })).body as View).revision, action } });
  expect((await command(friend.id, { type: 'resign' })).status).toBe(200);
  for (const user of [host.id, friend.id]) {
   expect((await site.call(`GET /api/games/${gameId}`, { user })).body).toMatchObject({ status: 'finished', rematch_allowed: false, rematch_offer: null });
  }
  const offer = await command(host.id, { type: 'rematch', choice: 'offer' });
  expect([offer.status, offer.body.code]).toEqual([409, 'NOT_ALLOWED']);
  for (const [user, other] of [[host, friend], [friend, host]]) expect((await site.call('GET /api/me/record', { user: user.id })).body.history).toMatchObject([{ game_id: gameId, opponent: { handle: other.handle } }]);
 });

 it('runs the deadline sweep, the daily cleanup and an account deletion with no logged fault', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
   const leaver = await site.account('leaver'); await site.link(leaver.id);
   await admin.query("insert into public.account_deletions(user_id,requested_at,run_after) values($1,now()-interval '8 days',now()-interval '1 day')", [leaver.id]);
   await sweepDeadlines(site.games); await runDeletions(site.games);
   expect(await cleanup(site.games)).toMatchObject({ guests: 0 });
   expect(errors.mock.calls).toEqual([]);
  } finally { errors.mockRestore(); }
 });
});
