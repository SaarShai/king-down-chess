/**
 * Guest seats over real HTTP and PostgreSQL (docs/specs/guest-friend-links): the X-Kingdown-Seat credential, the fixed
 * guest route list, the switches, the claim and the count beacon. The services run as a copy of the reviewed runtime
 * role. The file has its own database copy (the name with "_guestapi" before "_test").
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { guestCounts } from '../../tools/lib/guest-counts.mjs';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { createFunnelWriter } from '../diagnostics/funnel-server';
import type { View } from '../match/protocol';
import { GameService } from '../match/service';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { AccountService } from '../online/accounts';
import { SafetyService } from '../online/safety';
import { PluginService } from '../plugin/service';
import { createAdmission } from './admission';
import { createApiHandler, GUEST_ROUTES, sessionVerifier, type ApiOptions } from './http';

vi.setConfig({ testTimeout: 60_000 });
const url = process.env.PLUGIN_TEST_DATABASE_URL, supabase = 'https://project.supabase.co', secret = randomUUID() + randomUUID();
const suite = url ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
// The deployed list (tools/plugin-server.mjs ENABLED_WEB_OPERATIONS).
const operations = new Set([
 'GET /api/status',
 'POST /api/games',
 'GET /api/games/:id',
 'POST /api/games/:id/seen',
 'POST /api/games/:id/commands',
 'POST /api/games/:id/preview',
 'POST /api/games/:id/invite',
 'POST /api/invites/redeem',
 'GET /api/me/games',
 'GET /api/friends',
 'POST /api/invites/:id/decline',
 'GET /api/me/profile',
 'PATCH /api/me/profile',
 'POST /api/me/handle',
 'POST /api/me/deletion',
 'DELETE /api/me/deletion',
 'GET /api/me/notifications',
 'PUT /api/me/notifications',
 'POST /api/me/progress',
 'GET /api/relations',
 'POST /api/relations',
 'DELETE /api/relations',
 'POST /api/reports',
 'POST /api/invites/preview',
 'GET /api/lobby',
 'POST /api/games/find',
 'POST /api/games/:id/accept',
 'POST /api/games/:id/cancel',
 'GET /api/me/settings',
 'PATCH /api/me/settings',
 'GET /api/me/record',
 'GET /api/blocks',
 'POST /api/blocks',
 'POST /api/guest/join',
 'GET /api/guest',
 'POST /api/guest/claim',
]);
const seatKey = () => randomBytes(32).toString('base64url');
const plain = (view: View) => view.legal.find(lan => !lan.includes('!'))!;

suite('guest seats over the website API (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, server: Server, address: string, sign: (sub: string) => Promise<string>;
 let api: ReturnType<typeof createApiHandler>, options: ApiOptions;
 const role = `guestapi_${randomUUID().replaceAll('-', '')}`;
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 const switches = (join: boolean, counts = false) => admin.query('update public.guest_access set join_enabled=$1,counts_enabled=$2', [join, counts]);
 async function account(name: string): Promise<string> {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, `${name}-${id.slice(0, 6)}`]);
  return id;
 }
 /** One API call. `seat` sends the guest key; `user` sends a session for that account. */
 async function call(key: string, { seat, user, body, headers = {} }: { seat?: string; user?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const [method, path] = key.split(' ');
  const response = await fetch(address + path, { method, headers: { ...seat !== undefined && { 'X-Kingdown-Seat': seat }, ...user && { Authorization: `Bearer ${await sign(user)}` }, ...body !== undefined && { 'Content-Type': 'application/json' }, ...headers },
   ...body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined, text, headers: response.headers };
 }
 async function link(host: string) {
  const made = await call('POST /api/games', { user: host, body: { kind: 'friend', options: CLASSIC, command_id: randomUUID() } });
  expect(made.status).toBe(201);
  return { gameId: made.body.view.game_id as string, token: made.body.invite.token as string };
 }

 beforeAll(async () => {
  own = await ownTestDatabase('guestapi');
  admin = new pg.Pool({ connectionString: own.href, max: 2 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const runtimeUrl = new URL(own.href); runtimeUrl.username = role; runtimeUrl.password = password;
  runtime = new pg.Pool({ connectionString: runtimeUrl.href, max: 4 });
  const store = new PostgresMatchStore(runtime), funnel = createFunnelWriter(runtime), games = new GameService(store, secret, funnel);
  const pair = await generateKeyPair('ES256'), keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'local', alg: 'ES256' }] });
  sign = sub => { const now = Math.floor(Date.now() / 1000); return new SignJWT({ iss: `${supabase}/auth/v1`, aud: 'authenticated', sub, role: 'authenticated', is_anonymous: false, iat: now, exp: now + 600 }).setProtectedHeader({ alg: 'ES256', kid: 'local' }).sign(pair.privateKey); };
  server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  options = { games, players: new PluginService(store, secret), accounts: new AccountService(store), safety: new SafetyService(store), publicOrigin: address, operations, funnel,
   verify: sessionVerifier(supabase, keys), webAccountAccess: async () => ({ enabled: true, expiresAt: performance.now() + 5000 }), admit: createAdmission(), currentUser: async () => {} };
  api = createApiHandler(options);
  server.on('request', (req, res) => { void api(req, res); });
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from public.funnel_counts; delete from public.funnel_budget; delete from auth.users');
  await switches(true);
  api = createApiHandler(options);
 });
 afterAll(async () => {
  server?.closeAllConnections(); await new Promise(done => server?.close(done));
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('keeps the replies of main with the join switch off; a guest key gets GUEST_OFF', async () => {
  await switches(false);
  const host = await account('off');
  expect((await call('GET /api/status')).body).toEqual({ account_access: 'open', valid_for_ms: expect.any(Number) });
  expect((await call('GET /api/status?guest=1')).body).toEqual({ account_access: 'open', valid_for_ms: expect.any(Number), guest_join: false, guest_counts: false });
  const { gameId, token } = await link(host);
  expect((await call('GET /api/me/games', { user: host })).status).toBe(200);
  for (const key of ['POST /api/guest/join', 'GET /api/guest', `GET /api/games/${gameId}`]) {
   const reply = await call(key, { seat: seatKey(), body: key === 'POST /api/guest/join' ? { token } : undefined });
   expect([reply.status, reply.body.code]).toEqual(key === 'POST /api/guest/join' ? [403, 'GUEST_OFF'] : [401, 'SEAT_INVALID']);
  }
  expect(await rows('select count(*)::int as n from public.guest_seats')).toEqual([{ n: 0 }]);
  expect((await call('POST /api/f', { body: { e: 'land', s: 'friend' }, headers: { Origin: address } })).status).toBe(204);
  expect(await rows('select * from public.funnel_counts')).toEqual([]);
 });

 it('seats a guest by link with one header, and serves only its own seat', async () => {
  const host = await account('host'), key = seatKey(), { gameId, token } = await link(host);
  expect((await call('GET /api/status?guest=1')).body).toMatchObject({ guest_join: true });
  const joined = await call('POST /api/guest/join', { seat: key, body: { token } });
  expect([joined.status, joined.body.game_id, joined.body.seat, joined.body.status]).toEqual([200, gameId, 1, 'playing']);
  expect(joined.text).not.toContain(key);
  expect((await call('POST /api/guest/join', { seat: key, body: { token } })).body.game_id).toBe(gameId);
  const me = await call('GET /api/guest', { seat: key });
  expect(me.body).toEqual({ id: expect.any(String), name: expect.stringMatching(/^[a-z]+-[a-z]+-[a-z2-9]{4}$/), games: [gameId] });
  expect(me.text).not.toContain(key);
  expect(await rows('select token_hash from public.guest_seats')).toEqual([{ token_hash: createHash('sha256').update(key).digest('hex') }]);
  // The host moves; the guest reads, previews and answers.
  const hostView = (await call(`GET /api/games/${gameId}`, { user: host })).body as View;
  expect(hostView.opponent).toMatchObject({ handle: me.body.name, icon: null, avatar: null, computer: false, guest: true, deleted: false });
  expect(hostView.opponent).toHaveProperty('last_seen_ms');
  expect((await call(`GET /api/games/${gameId}?seat_only=1`, { user: host })).body).toBe(true);
  expect((await call(`GET /api/games/${gameId}?seat_only=1`, { user: await account('other') })).body).toBe(false);
  const moved = await call(`POST /api/games/${gameId}/commands`, { user: host, body: { command_id: randomUUID(), expected_revision: hostView.revision, action: { type: 'turn', actions: [plain(hostView)] } } });
  expect(moved.status).toBe(200);
  const mine = (await call(`GET /api/games/${gameId}`, { seat: key })).body as View;
  expect([mine.seat, mine.turn, mine.legal.length > 0]).toEqual([1, 1, true]);
  expect((await call(`POST /api/games/${gameId}/seen`, { seat: key, body: {} })).status).toBe(204);
  const preview = await call(`POST /api/games/${gameId}/preview`, { seat: key, body: { expected_revision: mine.revision, engine_fingerprint: mine.engine_fingerprint, actions: [plain(mine)] } });
  expect(preview.status).toBe(200);
  const answered = await call(`POST /api/games/${gameId}/commands`, { seat: key, body: { command_id: randomUUID(), expected_revision: mine.revision, action: { type: 'turn', actions: [plain(mine)] } } });
  expect([answered.status, answered.body.type, answered.body.view.turn]).toEqual([200, 'ack', 0]);
  // Wrong turn, a rematch, and another guest on this game.
  const early = await call(`POST /api/games/${gameId}/commands`, { seat: key, body: { command_id: randomUUID(), expected_revision: answered.body.revision, action: { type: 'turn', actions: ['a7a6'] } } });
  expect([early.status, early.body.code]).toEqual([403, 'WRONG_TURN']);
  const rematch = await call(`POST /api/games/${gameId}/commands`, { seat: key, body: { command_id: randomUUID(), expected_revision: answered.body.revision, action: { type: 'rematch', choice: 'offer' } } });
  expect([rematch.status, rematch.body.code, rematch.body.type]).toEqual([403, 'ACCOUNT_NEEDED', 'reject']);
  const stranger = seatKey();
  await call('POST /api/guest/join', { seat: stranger, body: { token: (await link(await account('other'))).token } });
  for (const key of [`GET /api/games/${gameId}`, `POST /api/games/${gameId}/seen`, `POST /api/games/${gameId}/commands`]) {
   const reply = await call(key, { seat: stranger, body: key.startsWith('POST') ? key.endsWith('seen') ? {} : { command_id: randomUUID(), expected_revision: answered.body.revision, action: { type: 'resign' } } : undefined });
   expect([key, reply.status, reply.body.code]).toEqual([key, 403, 'FORBIDDEN']);
  }
 });

 it("hides a guest's preset message from an account with quiet mode on, as from an account opponent", async () => {
  const host = await account('quiet'), key = seatKey(), { gameId, token } = await link(host);
  await admin.query('update public.profiles set quiet_mode=true where id=$1', [host]);
  const joined = (await call('POST /api/guest/join', { seat: key, body: { token } })).body as View;
  const said = await call(`POST /api/games/${gameId}/commands`, { seat: key, body: { command_id: randomUUID(), expected_revision: joined.revision, action: { type: 'say', preset: 'hello' } } });
  expect(said.status).toBe(200);
  const seen = (await call(`GET /api/games/${gameId}`, { user: host })).body as View;
  expect(seen.last_commands.filter(entry => entry.seat === 1 && entry.action.type !== 'join').map(entry => entry.action.type)).toEqual(['hidden']);
  expect(seen.opponent).toMatchObject({ guest: true });
  await admin.query('update public.profiles set quiet_mode=false where id=$1', [host]);
  const open = (await call(`GET /api/games/${gameId}`, { user: host })).body as View;
  expect(open.last_commands.filter(entry => entry.seat === 1 && entry.action.type !== 'join').map(entry => entry.action)).toEqual([{ type: 'say', preset: 'hello' }]);
 });

 it('refuses a seat key on every other route, two credentials, and a bad or unknown key', async () => {
  const key = seatKey(), host = await account('routes'), { token } = await link(host);
  await call('POST /api/guest/join', { seat: key, body: { token } });
  const others = [...operations].filter(route => !GUEST_ROUTES.has(route) && route !== 'GET /api/status');
  expect(others.length).toBeGreaterThan(25);
  for (const route of others) {
   const [method, path] = route.split(' ');
   const reply = await call(`${method} ${path.replace(':id', randomUUID())}`, { seat: key, body: method === 'GET' ? undefined : {} });
   expect([route, reply.status, reply.body.code]).toEqual([route, 401, 'UNAUTHENTICATED']);
  }
  const both = await call('GET /api/guest', { seat: key, user: host });
  expect([both.status, both.body.code]).toEqual([400, 'BAD_REQUEST']);
  expect((await call('GET /api/me/games', { seat: key, user: host })).status).toBe(400);
  for (const bad of ['', 'short', `${key}x`, `${key.slice(0, 42)}=`]) {
   const reply = await call('GET /api/guest', { seat: bad });
   expect([bad, reply.status, reply.body.code]).toEqual([bad, 401, 'SEAT_INVALID']);
  }
  expect((await call('GET /api/guest', { seat: seatKey() })).body.code).toBe('SEAT_INVALID');
  const signedIn = await call('GET /api/guest', { user: host });
  expect([signedIn.status, signedIn.body.code]).toEqual([403, 'FORBIDDEN']);
 });

 it('claims by account session; the key then gets SEAT_CLAIMED', async () => {
  const key = seatKey(), host = await account('claim-host'), { gameId, token } = await link(host);
  await call('POST /api/guest/join', { seat: key, body: { token } });
  const me = await account('claimer');
  const claimed = await call('POST /api/guest/claim', { user: me, body: { seat_key: key } });
  expect([claimed.status, claimed.body]).toEqual([200, { games: [gameId] }]);
  expect((await call('POST /api/guest/claim', { user: me, body: { seat_key: key } })).body).toEqual({ games: [gameId] });
  const gone = await call(`GET /api/games/${gameId}`, { seat: key });
  expect([gone.status, gone.body.code]).toEqual([409, 'SEAT_CLAIMED']);
  expect((await call(`GET /api/games/${gameId}`, { user: me })).body.seat).toBe(1);
  const own = await call('POST /api/guest/claim', { user: host, body: { seat_key: key } });
  expect([own.status, own.body.code]).toEqual([409, 'SEAT_CLAIMED']);
  // A guest key cannot claim, and the claim works with the join switch off.
  expect((await call('POST /api/guest/claim', { seat: seatKey(), body: { seat_key: key } })).status).toBe(401);
  await switches(false);
  const unknown = await call('POST /api/guest/claim', { user: me, body: { seat_key: seatKey() } });
  expect([unknown.status, unknown.body.code]).toEqual([401, 'SEAT_INVALID']);
  expect(unknown.headers.get('WWW-Authenticate')).toBeNull();
 });

 it('limits joins for each instance and commands for each guest', async () => {
  const { token } = await link(await account('limits'));
  const statuses: number[] = [];
  // A join with no invite row spends nothing: junk keys and tokens cannot shut the door on real guests.
  for (let i = 0; i < 40; i++) statuses.push((await call('POST /api/guest/join', { seat: seatKey(), body: { token: i % 2 ? 'x'.repeat(43) : 'x' } })).status);
  expect(statuses.every(status => status === 404 || status === 400)).toBe(true);
  const own = seatKey(), join = async (seat: string) => (await call('POST /api/guest/join', { seat, body: { token } })).status;
  expect(await join(own)).toBe(200);
  // A closed link spends nothing: 40 other guests on it leave the window as it is.
  for (let i = 0; i < 40; i++) expect(await join(seatKey())).toBe(409);
  // The guest who plays on it joins again and counts: 1 + 29, then the 31st gets 429. A full window refuses each
  // join before a database read, so a closed link says 429 too until the minute ends.
  const counted: number[] = [];
  for (let i = 0; i < 30; i++) counted.push(await join(own));
  expect(counted.slice(0, 29).every(status => status === 200)).toBe(true);
  expect([counted[29], await join(seatKey())]).toEqual([429, 429]);
  api = createApiHandler(options);
  const key = seatKey(), { gameId, token: second } = await link(await account('moves'));
  await call('POST /api/guest/join', { seat: key, body: { token: second } });
  const replies: number[] = [];
  for (let i = 0; i < 121; i++) replies.push((await call(`POST /api/games/${gameId}/commands`, { seat: key, body: {} })).status);
  expect(replies.slice(0, 120).every(status => status === 400)).toBe(true);
  expect(replies[120]).toBe(429);
 });

 it.each([0, 1])('keeps the guest journey across UTC midnight and rejects detail on day %i', async offset => {
  const steps = ['land', 'first_move', 'guest_upgraded'];
  const client = await admin.connect();
  try {
   await client.query('begin');
   const { rows: [day] } = await client.query("select ((now() at time zone 'UTC')::date - 1)::text as start");
   const add = (offset: number, event: string, source = 'friend', detail = '') =>
    client.query('insert into public.funnel_counts(day, event, source, detail) values ($1::date + $2::int, $3, $4, $5)',
     [day.start, offset, event, source, detail]);
   await add(-1, 'land', 'friend', 'old');
   await add(0, 'land');
   const before = await guestCounts(client, steps, day.start);
   expect(before).toEqual({ land: 1 });
   await add(1, 'land');
   await add(1, 'guest_upgraded');
   await add(1, 'first_move', 'direct', 'other');
   await add(2, 'first_move');
   expect(await guestCounts(client, steps, day.start)).toEqual({ land: 2, guest_upgraded: 1 });
   await add(0, 'first_move');
   const after = await guestCounts(client, steps, day.start);
   for (const step of steps) expect((after[step] ?? 0) - (before[step] ?? 0)).toBe(1);
   await add(offset, 'first_move', 'friend', 'extra');
   await expect(guestCounts(client, steps, day.start)).rejects.toThrow('no detail');
  } finally {
   try { await client.query('rollback'); } finally { client.release(); }
  }
 });

 it('answers every count beacon with 204 and stores only an allowed land count', async () => {
  await switches(true, true);
  // The landing sends its beacon only when the status reply says so: each switch reads alone.
  expect((await call('GET /api/status?guest=1')).body).toMatchObject({ guest_join: true, guest_counts: true });
  await switches(false, true);
  expect((await call('GET /api/status?guest=1')).body).toMatchObject({ guest_join: false, guest_counts: true });
  await switches(true, true);
  let lastWrite = Promise.resolve();
  api = createApiHandler({ ...options, funnel: (...args) => lastWrite = options.funnel!(...args) });
  const beacons: [unknown, Record<string, string>][] = [
   [{ e: 'land', s: 'friend' }, { Origin: address }],
   [{ e: 'land', s: 'friend', d: '' }, { Origin: address, 'Sec-Fetch-Site': 'same-origin' }],
   [{ e: 'land', s: 'friend', d: 'ab-1' }, { Origin: address }],
   [{ e: 'land', s: 'direct' }, { Origin: address }],
   [{ e: 'guest_made', s: 'friend' }, { Origin: address }],
   [{ e: 'land', s: 'nowhere' }, { Origin: address }],
   [{ e: 'land', s: 'friend', d: 'UPPER' }, { Origin: address }],
   [{ e: 'land', s: 'friend', extra: 1 }, { Origin: address }],
   ['{broken', { Origin: address }],
   ['x'.repeat(400), { Origin: address }],
   [{ e: 'land', s: 'friend' }, { Origin: 'https://evil.example' }],
   [{ e: 'land', s: 'friend' }, { Origin: 'capacitor://localhost', 'Sec-Fetch-Site': 'cross-site' }],
   [{ e: 'land', s: 'friend' }, {}],
  ];
  for (const [body, headers] of beacons) {
   const reply = await call('POST /api/f', { body, headers });
   expect([body, reply.status, reply.text]).toEqual([body, 204, '']);
   await lastWrite;
  }
  // Only what the landing sends: 'friend' with no detail. One row a day at most.
  expect(await rows('select event,source,detail,count::int from public.funnel_counts order by detail')).toEqual([
   { event: 'land', source: 'friend', detail: '', count: 2 }]);
  // Beacons stop at half the hourly budget; the server's own counts still have the other half.
  await admin.query("update public.funnel_budget set count=10000");
  expect((await call('POST /api/f', { body: { e: 'land', s: 'friend' }, headers: { Origin: address } })).status).toBe(204);
  const { token } = await link(await account('budget'));
  expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token } })).status).toBe(200);
  await vi.waitFor(async () => expect(await rows('select event,count::int from public.funnel_counts order by event')).toEqual([
   { event: 'challenge_made', count: 1 }, { event: 'guest_made', count: 1 }, { event: 'land', count: 2 }]));
 });
});
