/**
 * Guest seats under attack over real HTTP and PostgreSQL (docs/specs/guest-friend-links, "Checks to add"): forged,
 * expired, claimed and replayed keys, a key on each account route, two credentials, a guest in another game, the
 * limits, the count beacon, the switches, and no key or key hash in a reply, a log line or a table row. The services
 * run as a copy of the reviewed runtime role and record each call, so a refused request shows that no route ran.
 * The file has its own database copy (the name with "_guestattacks" before "_test").
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type OutgoingHttpHeaders, type Server } from 'node:http';
import { format } from 'node:util';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownTestDatabase } from '../../tools/plugin-db/own-test-db';
import { withRoleLock } from '../../tools/plugin-db/role-lock.mjs';
import { createFunnelWriter, type FunnelWriter } from '../diagnostics/funnel-server';
import type { View } from '../match/protocol';
import { GameService } from '../match/service';
import { MATCH_PARTS } from '../match/parts';
import { DEFAULT_OPTIONS } from '../match/setup';
import { PostgresMatchStore } from '../match/store';
import { REPORT_CATEGORIES } from '../account/profile';
import { AccountService } from '../online/accounts';
import { cleanup } from '../online/jobs';
import { SafetyService } from '../online/safety';
import { AuthenticationError } from '../plugin/auth';
import { PluginService } from '../plugin/service';
import { createAdmission } from './admission';
import { createApiHandler, GUEST_ROUTES, sessionVerifier, type ApiOptions } from './http';

vi.setConfig({ testTimeout: 90_000 });
const url = process.env.PLUGIN_TEST_DATABASE_URL, supabase = 'https://project.supabase.co', secret = randomUUID() + randomUUID();
const suite = url ? describe : describe.skip;
const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const plain = (view: View) => view.legal.find(lan => !lan.includes('!'))!;
type Reply = { status: number; body: any; text: string; headers: Headers };

suite('guest seats under attack over the website API (runtime role)', () => {
 let own: URL, admin: pg.Pool, runtime: pg.Pool, server: Server, address: string, host: string, sign: (sub: string) => Promise<string>;
 let api: ReturnType<typeof createApiHandler>, options: ApiOptions, routes: string[], deployed: string[];
 const role = `guestatk_${randomUUID().replaceAll('-', '')}`;
 /** Each service method call, as "games.view": a refused request must leave this empty. */
 const calls: string[] = [];
 /** Every key this file makes, and every reply text and log line, for the privacy check at the end. */
 const keys: string[] = [], replies: string[] = [], logs: string[] = [];
 const seatKey = () => { const key = randomBytes(32).toString('base64url'); keys.push(key); return key; };
 const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
 /** The service writes a count after its reply (scheduleCount), so a test that reads the counts first waits with `settled()`.
  * `hold` delays each write until its promise resolves, to put a switch change between a request and its count. */
 const pending = new Set<Promise<void>>();
 let hold: Promise<void> | undefined;
 const settled = async () => { while (pending.size) await Promise.all(pending); };
 const switches = (join: boolean, counts = false) => admin.query('update public.guest_access set join_enabled=$1,counts_enabled=$2,guest_seats_hard_stop=false', [join, counts]);
 const record = <T extends object>(name: string, target: T): T => new Proxy(target, {
  get(object, prop) {
   const value = Reflect.get(object, prop, object);
   return typeof value === 'function' ? (...args: unknown[]) => { calls.push(`${name}.${String(prop)}`); return value.apply(object, args); } : value;
  },
 });
 async function account(name: string, handle = true): Promise<string> {
  const id = randomUUID();
  await admin.query('insert into auth.users(id) values($1)', [id]);
  if (handle) await admin.query("update public.profiles set handle=$2,challenge_from='everyone' where id=$1", [id, `${name}-${id.slice(0, 6)}`]);
  return id;
 }
 function keep(reply: Reply): Reply { replies.push(reply.text, JSON.stringify([...reply.headers])); return reply; }
 /** One API call through fetch. `seat` sends the guest key; `user` sends a session for that account. */
 async function call(key: string, { seat, user, body, headers = {} }: { seat?: string; user?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  const [method, path] = key.split(' ');
  const response = await fetch(address + path, { method, headers: { ...seat !== undefined && { 'X-Kingdown-Seat': seat }, ...user && { Authorization: `Bearer ${await sign(user)}` }, ...body !== undefined && { 'Content-Type': 'application/json' }, ...headers },
   ...body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) } });
  const text = await response.text();
  return keep({ status: response.status, body: text ? JSON.parse(text) : undefined, text, headers: response.headers });
 }
 /** One API call through node:http: repeated header lines, any Host, a chunked body, raw bytes. */
 function raw(method: string, path: string, headers: OutgoingHttpHeaders, body?: string | string[]): Promise<Reply> {
  return new Promise((done, failed) => {
   const req = request(address + path, { method, headers }, res => {
    const chunks: Buffer[] = [];
    res.on('data', chunk => chunks.push(chunk)).on('end', () => {
     const text = Buffer.concat(chunks).toString('utf8'), out = new Headers();
     for (const [name, value] of Object.entries(res.headers)) if (value !== undefined) out.set(name, String(value));
     let parsed: unknown; try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
     done(keep({ status: res.statusCode!, body: parsed, text, headers: out }));
    });
   });
   req.on('error', failed);
   for (const part of typeof body === 'string' ? [body] : body ?? []) req.write(part);
   req.end();
  });
 }
 /** An open link; each new owner keeps under the limit of open links for one sender. */
 async function link(owner?: string) {
  owner ??= await account('owner');
  const made = await call('POST /api/games', { user: owner, body: { kind: 'friend', options: CLASSIC, command_id: randomUUID() } });
  expect(made.status).toBe(201);
  return { gameId: made.body.view.game_id as string, token: made.body.invite.token as string };
 }
 /** A guest seated on a new open link of `owner`; the host (White) moves first. */
 async function seated(owner: string = host, key = seatKey()) {
  const { gameId, token } = await link(owner);
  const joined = await call('POST /api/guest/join', { seat: key, body: { token } });
  expect(joined.status).toBe(200);
  const me = await call('GET /api/guest', { seat: key });
  return { key, gameId, token, view: joined.body as View, id: me.body.id as string, name: me.body.name as string };
 }
 const revision = async (gameId: string) => (await rows('select revision from public.games where id=$1', [gameId]))[0]?.revision as number;
 const seatRows = async () => (await rows('select count(*)::int as n from public.guest_seats'))[0].n as number;
 /** A valid body for each guest route, for the game `gameId` as `view` shows it. */
 function guestBody(route: string, view: View, token = 'x'.repeat(43)) {
  if (route === 'POST /api/guest/join') return { token };
  if (route.endsWith('/commands')) return { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'resign' } };
  if (route.endsWith('/preview')) return { expected_revision: view.revision, engine_fingerprint: view.engine_fingerprint, actions: [] };
  if (route.endsWith('/seen')) return {};
  return undefined;
 }
 const path = (route: string, gameId: string) => route.replace(':id', gameId);

 beforeAll(async () => {
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logs.push(format(...args)); });
  // The route keys come from the route table in the source, not from a list in this test.
  const source = await readFile(new URL('./http.ts', import.meta.url), 'utf8');
  routes = [...source.matchAll(/^\s*'((?:GET|POST|PUT|PATCH|DELETE) \/api\/[^']*)':/gm)].map(match => match[1]);
  // The deployed list (tools/plugin-server.mjs ENABLED_WEB_OPERATIONS), read as text: src cannot import the untyped .mjs file.
  const serverSource = await readFile(new URL('../../tools/plugin-server.mjs', import.meta.url), 'utf8');
  deployed = [...(/ENABLED_WEB_OPERATIONS = new Set\(\[([\s\S]*?)\]\);/.exec(serverSource)?.[1] ?? '').matchAll(/'([A-Z]+ \/api\/[^']*)'/g)].map(match => match[1]);
  own = await ownTestDatabase('guestattacks');
  admin = new pg.Pool({ connectionString: own.href, max: 3 });
  const password = randomUUID();
  await withRoleLock(own.href, () => readFile(new URL('../../plugin-deploy/runtime-role.sql', import.meta.url), 'utf8')
   .then(sql => admin.query(`${sql.replaceAll('kingdown_plugin_runtime', role)}; alter role ${role} password '${password}'`)));
  const runtimeUrl = new URL(own.href); runtimeUrl.username = role; runtimeUrl.password = password;
  runtime = new pg.Pool({ connectionString: runtimeUrl.href, max: 6 });
  const store = new PostgresMatchStore(runtime), writer = createFunnelWriter(runtime);
  const funnel: FunnelWriter = (...args) => {
   const write = (hold ?? Promise.resolve()).then(() => writer(...args)), done = () => { pending.delete(write); };
   pending.add(write); write.then(done, done);
   return write;
  };
  const pair = await generateKeyPair('ES256'), jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'local', alg: 'ES256' }] });
  sign = sub => { const now = Math.floor(Date.now() / 1000); return new SignJWT({ iss: `${supabase}/auth/v1`, aud: 'authenticated', sub, role: 'authenticated', is_anonymous: false, iat: now, exp: now + 600 }).setProtectedHeader({ alg: 'ES256', kid: 'local' }).sign(pair.privateKey); };
  server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  options = { games: record('games', new GameService(store, secret, funnel, { ...MATCH_PARTS, guestRematch: true })), players: record('players', new PluginService(store, secret)), accounts: record('accounts', new AccountService(store)),
   safety: record('safety', new SafetyService(store)), publicOrigin: address, operations: new Set(routes), funnel,
   verify: sessionVerifier(supabase, jwks), webAccountAccess: async () => ({ enabled: true, expiresAt: performance.now() + 5000 }), admit: createAdmission(), currentUser: async () => {} };
  api = createApiHandler(options);
  server.on('request', (req, res) => { void api(req, res); });
 }, 120_000);
 beforeEach(async () => {
  await admin.query('delete from public.games; delete from public.guest_seats; delete from public.guest_budget; delete from public.funnel_counts; delete from public.funnel_budget; delete from public.plugin_tool_tries; delete from auth.users');
  await switches(true);
  options.currentUser = async () => {};
  api = createApiHandler(options);
  host = await account('host');
  calls.length = 0;
 });
 afterAll(async () => {
  vi.restoreAllMocks();
  server?.closeAllConnections(); await new Promise(done => server?.close(done));
  await runtime?.end();
  if (!admin) return;
  try { await withRoleLock(own.href, () => admin.query(`drop owned by ${role}; drop role if exists ${role}`)); }
  finally { await admin.end(); }
 });

 it('reads the route table from the source: the deployed list and the guest list are in it', () => {
  expect(routes.length).toBeGreaterThanOrEqual(35);
  expect(new Set(routes).size).toBe(routes.length);
  expect(deployed.length).toBeGreaterThanOrEqual(30);
  for (const route of deployed) expect(routes, route).toContain(route);
  for (const route of GUEST_ROUTES) expect(routes, route).toContain(route);
 });

 it('answers a seat key on each account route with 401 and runs no route, for a live, claimed, expired, unknown or bad key, with the switch on or off', async () => {
  const live = await seated(), claimed = await seated(), expired = await seated();
  expect((await call('POST /api/guest/claim', { user: await account('keeper'), body: { seat_key: claimed.key } })).status).toBe(200);
  await admin.query("update public.guest_seats set expires_at=now()-interval '1 second' where id=$1", [expired.id]);
  const accountRoutes = routes.filter(route => !GUEST_ROUTES.has(route) && route !== 'GET /api/status');
  expect(accountRoutes).toContain('POST /api/guest/claim');
  const before = await revision(live.gameId), seats = await rows('select * from public.guest_seats order by id');
  for (const join of [true, false]) {
   await switches(join);
   for (const [label, key] of [['live', live.key], ['claimed', claimed.key], ['expired', expired.key], ['unknown', seatKey()], ['bad', 'not a key'], ['empty', '']] as const) {
    for (const route of accountRoutes) {
     const [method] = route.split(' ');
     calls.length = 0;
     const reply = await call(path(route, live.gameId), { seat: key, body: method === 'GET' ? undefined : route.endsWith('/commands') ? guestBody(route, live.view) : route === 'POST /api/guest/claim' ? { seat_key: live.key } : {} });
     expect([label, join, route, reply.status, reply.body?.code, reply.headers.get('WWW-Authenticate')]).toEqual([label, join, route, 401, 'UNAUTHENTICATED', 'Bearer']);
     expect([label, route, calls]).toEqual([label, route, []]);
    }
   }
  }
  expect(await revision(live.gameId)).toBe(before);
  expect(await rows('select * from public.guest_seats order by id')).toEqual(seats);
 });

 it('ignores a seat key on the status route and the count beacon: they need no credential and read no seat', async () => {
  const { key } = await seated();
  calls.length = 0;
  const status = await call('GET /api/status?guest=1', { seat: key });
  expect([status.status, status.body]).toEqual([200, { account_access: 'open', valid_for_ms: expect.any(Number), guest_join: true, guest_counts: expect.any(Boolean) }]);
  expect(calls).toEqual(['games.guestAccess']);
  calls.length = 0;
  expect((await call('POST /api/f', { seat: key, body: { e: 'land', s: 'friend' }, headers: { Origin: address } })).status).toBe(204);
  expect(calls).toEqual([]);
 });

 it('refuses forged keys on each guest route: wrong length, alphabet or bytes, a hash, an invite key, a changed case, a key sent twice, a long header', async () => {
  const guest = await seated(), before = await revision(guest.gameId);
  const digest = createHash('sha256').update(guest.key).digest();
  const swapped = [...guest.key].map(c => c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()).join('');
  expect(swapped).not.toBe(guest.key);
  const forged: [string, string | string[]][] = [
   ['empty', ''], ['short', 'abc'], ['42', guest.key.slice(0, 42)], ['44', `${guest.key}A`], ['padding', `${guest.key.slice(0, 42)}=`],
   ['plus', `${guest.key.slice(0, 42)}+`], ['slash', `${guest.key.slice(0, 42)}/`], ['dot', `${guest.key.slice(0, 42)}.`],
   ['inner space', `${guest.key.slice(0, 20)} ${guest.key.slice(21)}`], ['latin1', 'é'.repeat(43)],
   ['hex hash', sha(guest.key)], ['hex hash upper', sha(guest.key).toUpperCase()], ['base64url hash', digest.toString('base64url')], ['base64 hash', digest.toString('base64')],
   ['invite key', guest.token], ['case swapped', swapped], ['unknown', seatKey()], ['4000', 'A'.repeat(4000)],
   ['twice same', [guest.key, guest.key]], ['twice other', [seatKey(), guest.key]], ['twice reversed', [guest.key, seatKey()]],
  ];
  // Two header lines reach the handler as one value "a, b" (node:http joins them): never one of the two keys.
  for (const route of [...GUEST_ROUTES].filter(route => route !== 'POST /api/guest/join')) {
   for (const [label, key] of forged) {
    calls.length = 0;
    const body = guestBody(route, guest.view), [method, template] = route.split(' ');
    const reply = await raw(method, path(template, guest.gameId), { 'X-Kingdown-Seat': key, ...body !== undefined && { 'Content-Type': 'application/json' } }, body === undefined ? undefined : JSON.stringify(body));
    expect([route, label, reply.status, reply.body?.code, reply.headers.get('WWW-Authenticate')]).toEqual([route, label, 401, 'SEAT_INVALID', null]);
    expect([route, label, calls.filter(name => name !== 'games.guestAccess' && name !== 'games.guestSeat')]).toEqual([route, label, []]);
   }
  }
  // On the join route a badly formed key stops before the switch read and the service; the join admission is not spent on it.
  const { token } = await link();
  for (const [label, key] of forged.filter(([, key]) => typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key))) {
   calls.length = 0;
   const reply = await raw('POST', '/api/guest/join', { 'X-Kingdown-Seat': key, 'Content-Type': 'application/json' }, JSON.stringify({ token }));
   expect([label, reply.status, reply.body?.code]).toEqual([label, 401, 'SEAT_INVALID']);
   expect([label, calls]).toEqual([label, []]);
  }
  // A header past the server's limit never reaches the handler.
  calls.length = 0;
  const huge = await raw('GET', '/api/guest', { 'X-Kingdown-Seat': 'A'.repeat(70_000) }).then(reply => reply.status, (error: { code?: string }) => error.code);
  expect(['431', 'ECONNRESET', 'EPIPE']).toContain(String(huge));
  expect(calls).toEqual([]);
  // HTTP drops the spaces around a header value, so the same key arrives: the reply is the guest's own seat or a refusal, never another seat.
  const spaced = await raw('GET', '/api/guest', { 'X-Kingdown-Seat': ` ${guest.key}  ` });
  process.stdout.write(`outer spaces: ${spaced.status} ${spaced.body?.code ?? 'own seat'}\n`);
  expect(spaced.status === 200 ? spaced.body.id : spaced.body.code).toBe(spaced.status === 200 ? guest.id : 'SEAT_INVALID');
  expect(await revision(guest.gameId)).toBe(before);
  expect(await seatRows()).toBe(1);
 });

 it('does not give the seat to a holder of the invitation link: the invite key as a seat key reaches no seat and makes none', async () => {
  const guest = await seated();
  const asSeat = await call(`GET /api/games/${guest.gameId}`, { seat: guest.token });
  expect([asSeat.status, asSeat.body.code]).toEqual([401, 'SEAT_INVALID']);
  const join = await call('POST /api/guest/join', { seat: guest.token, body: { token: guest.token } });
  expect([join.status, join.body.code]).toEqual([409, 'INVITE_UNAVAILABLE']);
  // The seat key as an invite key finds no invitation.
  const swapped = await call('POST /api/guest/join', { seat: seatKey(), body: { token: guest.key } });
  expect([swapped.status, swapped.body.code]).toEqual([404, 'INVITE_UNAVAILABLE']);
  expect(await seatRows()).toBe(1);
  expect((await rows('select guest_id from public.game_players where game_id=$1 and seat=1', [guest.gameId]))[0].guest_id).toBe(guest.id);
 });

 it('refuses two credentials on any route, whichever is valid, and runs no route', async () => {
  const guest = await seated(), other = await account('other');
  for (const route of routes.filter(route => route !== 'GET /api/status')) {
   const [method] = route.split(' ');
   calls.length = 0;
   const body = GUEST_ROUTES.has(route) ? guestBody(route, guest.view, guest.token) : method === 'GET' ? undefined : {};
   const reply = await call(path(route, guest.gameId), { seat: guest.key, user: route === 'GET /api/games/:id' ? host : other, body });
   expect([route, reply.status, reply.body.code]).toEqual([route, 400, 'BAD_REQUEST']);
   expect([route, calls]).toEqual([route, []]);
  }
  // A bad session with a good key, an empty Authorization header, and a good session with a bad key.
  for (const headers of [{ Authorization: 'Bearer nope', 'X-Kingdown-Seat': guest.key }, { Authorization: '', 'X-Kingdown-Seat': guest.key }, { Authorization: `Bearer ${await sign(host)}`, 'X-Kingdown-Seat': 'bad' }]) {
   const reply = await raw('GET', `/api/games/${guest.gameId}`, headers);
   expect([reply.status, reply.body.code]).toEqual([400, 'BAD_REQUEST']);
  }
  expect(await revision(guest.gameId)).toBe(guest.view.revision);
 });

 it('refuses a cross-site request that carries a seat key before any seat read', async () => {
  const guest = await seated();
  calls.length = 0;
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'null' }] as Record<string, string>[]) {
   const reply = await call(`POST /api/games/${guest.gameId}/commands`, { seat: guest.key, body: guestBody('POST /api/games/:id/commands', guest.view), headers });
   expect([headers, reply.status, reply.body.code]).toEqual([headers, 403, 'FORBIDDEN']);
  }
  const wrongHost = await raw('GET', '/api/guest', { Host: 'evil.example', 'X-Kingdown-Seat': guest.key });
  expect(wrongHost.status).toBe(403);
  expect(calls).toEqual([]);
  expect(await revision(guest.gameId)).toBe(guest.view.revision);
 });

 it('answers an expired, a claimed and a deleted seat on every guest route, and changes no game', async () => {
  const expired = await seated(), claimed = await seated(), removed = await seated(), keeper = await account('keeper');
  expect((await call('POST /api/guest/claim', { user: keeper, body: { seat_key: claimed.key } })).body).toEqual({ games: [claimed.gameId] });
  await admin.query("update public.guest_seats set expires_at=now()-interval '1 second' where id=$1", [expired.id]);
  await admin.query('delete from public.guest_seats where id=$1', [removed.id]);
  const games = await rows('select id,revision,status from public.games order by id'), players = await rows('select * from public.game_players order by game_id,seat');
  const states: [string, typeof expired, number, string][] = [['expired', expired, 401, 'SEAT_INVALID'], ['claimed', claimed, 409, 'SEAT_CLAIMED'], ['removed', removed, 401, 'SEAT_INVALID']];
  for (const [label, guest, status, code] of states) {
   for (const route of [...GUEST_ROUTES].filter(route => route !== 'POST /api/guest/join')) {
    const [method, template] = route.split(' ');
    const reply = await call(`${method} ${path(template, guest.gameId)}`, { seat: guest.key, body: guestBody(route, guest.view) });
    expect([label, route, reply.status, reply.body.code, reply.headers.get('WWW-Authenticate')]).toEqual([label, route, status, code, null]);
   }
  }
  // The join route checks the invitation first, so a live open link shows the seat state.
  for (const [label, guest, status, code] of states.slice(0, 2)) {
   const reply = await call('POST /api/guest/join', { seat: guest.key, body: { token: (await link()).token } });
   expect([label, reply.status, reply.body.code]).toEqual([label, status, code]);
   const again = await call('POST /api/guest/join', { seat: guest.key, body: { token: guest.token } });
   expect([label, again.status, again.body.code]).toEqual([label, status, code]);
  }
  expect(await rows('select id,revision,status from public.games where id=any($1) order by id', [games.map(g => g.id)])).toEqual(games);
  expect(await rows('select * from public.game_players where game_id=any($1) order by game_id,seat', [games.map(g => g.id)])).toEqual(players);
  // A deleted seat row: the key is unknown again, so a new join makes a new seat; the old game stays without a player.
  const fresh = await call('POST /api/guest/join', { seat: removed.key, body: { token: (await link()).token } });
  expect(fresh.status).toBe(200);
  expect((await call('GET /api/guest', { seat: removed.key })).body).toMatchObject({ id: expect.not.stringMatching(removed.id), games: [fresh.body.game_id] });
  expect((await call(`GET /api/games/${removed.gameId}`, { seat: removed.key })).body.code).toBe('FORBIDDEN');
  const hostView = (await call(`GET /api/games/${removed.gameId}`, { user: host })).body as View;
  expect(hostView.opponent).toMatchObject({ deleted: true });
  expect(hostView.opponent?.guest).toBeUndefined();
  // The host can still end that game: no foreign key error.
  const resigned = await call(`POST /api/games/${removed.gameId}/commands`, { user: host, body: { command_id: randomUUID(), expected_revision: hostView.revision, action: { type: 'resign' } } });
  expect([resigned.status, resigned.body.view?.status]).toEqual([200, 'finished']);
 });

 it('moves a live seat\'s expiry on when its last use is over one hour old, as the runtime role', async () => {
  const guest = await seated();
  await admin.query("update public.guest_seats set last_used_at=now()-interval '2 hours',expires_at=now()+interval '1 day' where id=$1", [guest.id]);
  expect((await call('GET /api/guest', { seat: guest.key })).status).toBe(200);
  const [row] = await rows("select last_used_at>now()-interval '1 minute' as touched,expires_at>now()+interval '29 days' as extended from public.guest_seats where id=$1", [guest.id]);
  expect(row).toEqual({ touched: true, extended: true });
  // A claimed seat is not touched.
  await call('POST /api/guest/claim', { user: await account('keeper'), body: { seat_key: guest.key } });
  await admin.query("update public.guest_seats set last_used_at=now()-interval '2 hours' where id=$1", [guest.id]);
  expect((await call('GET /api/guest', { seat: guest.key })).status).toBe(409);
  expect((await rows("select last_used_at<now()-interval '1 hour' as old from public.guest_seats where id=$1", [guest.id]))[0].old).toBe(true);
 });

 it('replays a join: the same key gets the same view; a used, expired, cancelled, rotated or named link, a code and a seat key as invite are refused', async () => {
  const guest = await seated(), again = await call('POST /api/guest/join', { seat: guest.key, body: { token: guest.token } });
  expect({ ...again.body, server_now: '' }).toEqual({ ...guest.view, server_now: '' });
  const refuse = async (label: string, body: unknown, status: number, code: string, key = seatKey()) => {
   const seats = await seatRows(), invites = await rows('select token_hash,state,used_by_guest from public.game_invites order by token_hash');
   const reply = await call('POST /api/guest/join', { seat: key, body });
   expect([label, reply.status, reply.body.code]).toEqual([label, status, code]);
   expect(await seatRows()).toBe(seats);
   expect(await rows('select token_hash,state,used_by_guest from public.game_invites order by token_hash')).toEqual(invites);
  };
  await refuse('used', { token: guest.token }, 409, 'INVITE_UNAVAILABLE');
  const expired = await link();
  await admin.query("update public.game_invites set expires_at=now()-interval '1 minute' where game_id=$1", [expired.gameId]);
  await refuse('expired', { token: expired.token }, 409, 'INVITE_UNAVAILABLE');
  const cancelled = await link(host);
  const hostView = (await call(`GET /api/games/${cancelled.gameId}`, { user: host })).body as View;
  expect((await call(`POST /api/games/${cancelled.gameId}/commands`, { user: host, body: { command_id: randomUUID(), expected_revision: hostView.revision, action: { type: 'abort' } } })).status).toBe(200);
  await refuse('cancelled', { token: cancelled.token }, 409, 'INVITE_UNAVAILABLE');
  const rotated = await link(host);
  const fresh = await call(`POST /api/games/${rotated.gameId}/invite`, { user: host, body: {} });
  expect(fresh.status).toBe(200);
  expect(fresh.body.token).not.toBe(rotated.token);
  await refuse('rotated', { token: rotated.token }, 404, 'INVITE_UNAVAILABLE');
  const friend = await account('friend');
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'follow'),($2,$1,'follow')", [host, friend]);
  const named = await call('POST /api/games', { user: host, body: { kind: 'friend', options: CLASSIC, command_id: randomUUID(), recipient_id: friend } });
  expect(named.status).toBe(201);
  await refuse('named', { token: named.body.invite.token }, 404, 'INVITE_UNAVAILABLE');
  await refuse('code as token', { token: fresh.body.code }, 400, 'INVALID_INPUT');
  await refuse('code field', { code: fresh.body.code }, 400, 'INVALID_INPUT');
  await refuse('invite id', { invite_id: sha(fresh.body.token) }, 400, 'INVALID_INPUT');
  await refuse('extra field', { token: fresh.body.token, seat: 0 }, 400, 'INVALID_INPUT');
  await refuse('number', { token: 7 }, 400, 'INVALID_INPUT');
  await refuse('seat key as invite', { token: guest.key }, 404, 'INVITE_UNAVAILABLE');
  // The new code of the rotated link still seats a guest.
  expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token: fresh.body.token } })).status).toBe(200);
 });

 it('seats exactly one of three browsers that open one link at the same time, with no server error', async () => {
  for (let round = 0; round < 8; round++) {
   api = createApiHandler(options);
   const { gameId, token } = await link(await account(`race${round}`)), seats = await seatRows(), racers = [seatKey(), seatKey(), seatKey()];
   const replies = await Promise.all(racers.map(key => call('POST /api/guest/join', { seat: key, body: { token } })));
   const won = replies.filter(reply => reply.status === 200);
   expect([round, won.length]).toEqual([round, 1]);
   for (const reply of replies.filter(reply => reply.status !== 200)) expect([round, reply.status, reply.body.code]).toEqual([round, 409, 'INVITE_UNAVAILABLE']);
   const winner = racers[replies.findIndex(reply => reply.status === 200)];
   const [seat] = await rows('select id from public.guest_seats where token_hash=$1', [sha(winner)]);
   expect(await seatRows()).toBe(seats + 1);
   expect(await rows('select seat,guest_id,user_id is not null as account from public.game_players where game_id=$1 order by seat', [gameId]))
    .toEqual([{ seat: 0, guest_id: null, account: true }, { seat: 1, guest_id: seat.id, account: false }]);
   expect(await rows('select state,used_by_guest from public.game_invites where game_id=$1', [gameId])).toEqual([{ state: 'accepted', used_by_guest: seat.id }]);
   expect(await rows("select count(*)::int as n from public.game_commands where game_id=$1 and kind='join'", [gameId])).toEqual([{ n: 1 }]);
  }
 });

 it('keeps a guest out of another guest\'s game and an account game: 403 on each route and no change', async () => {
  const hostB = await account('host-b'), a = await seated(), b = await seated(hostB);
  const other = await account('other'), { gameId: accountGame, token } = await link(host);
  expect((await call('POST /api/invites/redeem', { user: other, body: { token } })).status).toBe(200);
  for (const [target, owner] of [[b.gameId, hostB], [accountGame, host]]) {
   const state = await rows('select g.revision,g.status,p.seat,p.last_seen_at,p.turns_played from public.games g join public.game_players p on p.game_id=g.id where g.id=$1 order by p.seat', [target]);
   const view = (await call(`GET /api/games/${target}`, { user: owner })).body as View;
   for (const route of [...GUEST_ROUTES].filter(route => route.includes(':id'))) {
    const [method, template] = route.split(' ');
    for (const body of route.endsWith('/commands') ? [guestBody(route, view), { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [plain(view)] } }, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'abort' } }] : [guestBody(route, view)]) {
     const reply = await call(`${method} ${path(template, target)}`, { seat: a.key, body });
     expect([target, route, reply.status, reply.body.code]).toEqual([target, route, 403, 'FORBIDDEN']);
    }
   }
   expect(await rows('select g.revision,g.status,p.seat,p.last_seen_at,p.turns_played from public.games g join public.game_players p on p.game_id=g.id where g.id=$1 order by p.seat', [target])).toEqual(state);
  }
  expect((await call('GET /api/guest', { seat: a.key })).body.games).toEqual([a.gameId]);
 });

 it('keeps the turn order: out of turn, the other side\'s piece, a Bot move, a reused command ID, a stale revision; the host cannot play the guest seat', async () => {
  const guest = await seated();
  const command = (view: View, action: object, command_id: string = randomUUID()) => ({ command_id, expected_revision: view.revision, action });
  const refuse = async (who: { seat?: string; user?: string }, body: object, status: number, code: string) => {
   const before = await revision(guest.gameId);
   const reply = await call(`POST /api/games/${guest.gameId}/commands`, { ...who, body });
   expect([body, reply.status, reply.body.type, reply.body.code]).toEqual([body, status, 'reject', code]);
   expect(await revision(guest.gameId)).toBe(before);
  };
  const hostView = (await call(`GET /api/games/${guest.gameId}`, { user: host })).body as View;
  await refuse({ seat: guest.key }, command(guest.view, { type: 'turn', actions: [plain(hostView)] }), 403, 'WRONG_TURN');
  await refuse({ seat: guest.key }, command(guest.view, { type: 'computer' }), 403, 'WRONG_TURN');
  await refuse({ seat: guest.key }, command(guest.view, { type: 'claim', reason: 'timeout' }), 409, 'NOT_ALLOWED');
  const moved = await call(`POST /api/games/${guest.gameId}/commands`, { user: host, body: command(hostView, { type: 'turn', actions: [plain(hostView)] }) });
  expect(moved.status).toBe(200);
  // The host cannot move for Black.
  const mine = (await call(`GET /api/games/${guest.gameId}`, { seat: guest.key })).body as View;
  await refuse({ user: host }, command(moved.body.view, { type: 'turn', actions: [plain(mine)] }), 403, 'WRONG_TURN');
  // The guest cannot move a White piece on its own turn.
  await refuse({ seat: guest.key }, command(mine, { type: 'turn', actions: ['e2-e4'] }), 400, 'INVALID_MOVE');
  await refuse({ seat: guest.key }, command({ ...mine, revision: mine.revision - 1 }, { type: 'turn', actions: [plain(mine)] }), 409, 'STALE_REVISION');
  const sent = command(mine, { type: 'turn', actions: [plain(mine)] });
  const first = await call(`POST /api/games/${guest.gameId}/commands`, { seat: guest.key, body: sent });
  expect([first.status, first.body.view.turn]).toEqual([200, 0]);
  // The same command again: the receipt answers, no second turn. The same ID with other input: COMMAND_CONFLICT.
  const resent = await call(`POST /api/games/${guest.gameId}/commands`, { seat: guest.key, body: sent });
  expect([resent.status, resent.body.revision]).toEqual([200, first.body.revision]);
  await refuse({ seat: guest.key }, { ...sent, action: { type: 'resign' } }, 409, 'COMMAND_CONFLICT');
  await refuse({ seat: guest.key }, { ...sent, expected_revision: first.body.revision }, 409, 'COMMAND_CONFLICT');
  expect(await rows("select count(*)::int as n from public.game_commands where game_id=$1 and command_id=$2", [guest.gameId, sent.command_id])).toEqual([{ n: 1 }]);
  // The host's command with the guest's command ID is the host's own command (receipts belong to a seat), not the guest's.
  const hostNow = (await call(`GET /api/games/${guest.gameId}`, { user: host })).body as View;
  const reused = await call(`POST /api/games/${guest.gameId}/commands`, { user: host, body: command(hostNow, { type: 'turn', actions: [plain(hostNow)] }, sent.command_id) });
  expect([reused.status, reused.body.view?.seat]).toEqual([200, 0]);
  expect(await rows('select seat from public.game_commands where game_id=$1 and command_id=$2 order by seat', [guest.gameId, sent.command_id])).toEqual([{ seat: 0 }, { seat: 1 }]);
 });

 it('takes a rematch from the two players of the match only, and starts it one time', async () => {
  const guest = await seated(), stranger = await seated(await account('other')), path = `POST /api/games/${guest.gameId}/commands`;
  const ended = await call(path, { seat: guest.key, body: { command_id: randomUUID(), expected_revision: guest.view.revision, action: { type: 'resign' } } });
  const send = (who: { seat?: string; user?: string }, revision: number, choice: string, command_id = randomUUID()) => call(path, { ...who, body: { command_id, expected_revision: revision, action: { type: 'rematch', choice } } });
  for (const who of [{ seat: stranger.key }, { user: await account('nosy') }]) expect((await send(who, ended.body.revision, 'offer')).status).toBe(403);
  expect((await send({ seat: guest.key }, ended.body.revision, 'accept')).body.code).toBe('NOT_ALLOWED');
  const offered = await send({ seat: guest.key }, ended.body.revision, 'offer'), id = randomUUID();
  expect(offered.status).toBe(200);
  const twice = await Promise.all([send({ user: host }, offered.body.revision, 'accept', id), send({ user: host }, offered.body.revision, 'accept', id)]);
  expect(twice.map(reply => reply.status)).toContain(200);
  expect((await rows("select count(*)::int as n from public.games where created_by=$1 and status in ('setup','playing')", [host]))[0].n).toBe(1);
 });

 it('refuses a claim with the bearer of a banned or deleted user (the current-user check), and a claim with no current check left makes no row', async () => {
  const guest = await seated(), banned = await account('banned'), gone = await account('gone');
  options.currentUser = async (_token, actor) => { if (actor === banned || actor === gone) throw new AuthenticationError(); };
  api = createApiHandler(options);
  await admin.query('delete from auth.users where id=$1', [gone]);
  for (const user of [banned, gone]) {
   const reply = await call('POST /api/guest/claim', { user, body: { seat_key: guest.key } });
   expect([reply.status, reply.body.code]).toEqual([401, 'UNAUTHENTICATED']);
  }
  // Without that check, a deleted user has no profile: HANDLE_NEEDED, not a foreign key error.
  options.currentUser = async () => {};
  api = createApiHandler(options);
  const late = await call('POST /api/guest/claim', { user: gone, body: { seat_key: guest.key } });
  expect([late.status, late.body.code]).toEqual([409, 'HANDLE_NEEDED']);
  expect(await rows('select claimed_at,claimed_by from public.guest_seats where id=$1', [guest.id])).toEqual([{ claimed_at: null, claimed_by: null }]);
  expect((await call('GET /api/guest', { seat: guest.key })).status).toBe(200);
 });

 it('refuses claims by the opponent, across a block either way, past the pair limit and with no handle; a finished game moves with its board', async () => {
  const guest = await seated(), done = await seated(await account('done-host'), guest.key);
  expect((await call(`POST /api/games/${done.gameId}/commands`, { seat: guest.key, body: { command_id: randomUUID(), expected_revision: done.view.revision, action: { type: 'resign' } } })).status).toBe(200);
  const claim = (user: string) => call('POST /api/guest/claim', { user, body: { seat_key: guest.key } });
  expect([(await claim(host)).status, (await claim(host)).body.code]).toEqual([409, 'OWN_GAME']);
  const blocker = await account('blocker'), blocked = await account('blocked');
  await admin.query("insert into public.relations(user_id,other_id,kind) values($1,$2,'block'),($3,$4,'block')", [blocker, host, host, blocked]);
  for (const user of [blocker, blocked]) expect((await claim(user)).body.code).toBe('FORBIDDEN');
  expect((await claim(await account('nameless', false))).body.code).toBe('HANDLE_NEEDED');
  const busy = await account('busy');
  for (let i = 0; i < 5; i++) expect((await call('POST /api/invites/redeem', { user: busy, body: { token: (await link(host)).token } })).status).toBe(200);
  const limited = await claim(busy);
  expect([limited.status, limited.body.code, limited.body.count]).toEqual([409, 'FRIEND_GAME_LIMIT', 5]);
  expect(await rows('select claimed_at from public.guest_seats where token_hash=$1', [sha(guest.key)])).toEqual([{ claimed_at: null }]);
  const keeper = await account('keeper'), kept = await claim(keeper);
  expect([kept.status, kept.body]).toEqual([200, { games: [guest.gameId, done.gameId].sort() }]);
  expect(await rows('select user_id,guest_id from public.game_players where game_id=$1 and seat=1', [done.gameId])).toEqual([{ user_id: keeper, guest_id: null }]);
  expect((await call(`GET /api/games/${done.gameId}`, { user: keeper })).body).toMatchObject({ status: 'finished', seat: 1 });
  // A claim of a finished game writes no rating or badge for the account.
  expect(await rows('select count(*)::int as n from public.player_badges where user_id=$1', [keeper])).toEqual([{ n: 0 }]);
  expect(await rows('select count(*)::int as n from public.rating_history where user_id=$1', [keeper])).toEqual([{ n: 0 }]);
  const record = (await call('GET /api/me/record', { user: keeper })).body;
  expect(record.record.totals.played).toBe(1);
  expect(record.history.map((entry: { game_id: string }) => entry.game_id)).toEqual([done.gameId]);
 });

 it('limits a guest to 3 active games, new seats to the hourly budget, and joins for each instance', async () => {
  const key = seatKey();
  for (let i = 0; i < 3; i++) await seated(await account(`h${i}`), key);
  const fourth = await link(), seats = await seatRows();
  const limited = await call('POST /api/guest/join', { seat: key, body: { token: fourth.token } });
  expect([limited.status, limited.body.code]).toEqual([409, 'GUEST_GAME_LIMIT']);
  expect(await rows('select state from public.game_invites where game_id=$1', [fourth.gameId])).toEqual([{ state: 'open' }]);
  await admin.query("insert into public.guest_budget values(true,date_trunc('hour',statement_timestamp()),500) on conflict(singleton) do update set hour=excluded.hour,count=500");
  const spent = await call('POST /api/guest/join', { seat: seatKey(), body: { token: fourth.token } });
  expect([spent.status, spent.body.code]).toEqual([429, 'RATE_LIMITED']);
  expect(await seatRows()).toBe(seats);
  // A seat that exists spends no budget: an older guest still joins.
  const elder = seatKey();
  await admin.query("update public.guest_budget set hour=hour-interval '1 hour'");
  await seated(await account('elder'), elder);
  await admin.query('update public.guest_budget set count=500');
  expect((await call('POST /api/guest/join', { seat: elder, body: { token: fourth.token } })).status).toBe(200);
  // The instance admission: 30 joins in one minute for all keys that find an invite row; junk tokens spend nothing.
  // Other guest routes still answer.
  api = createApiHandler(options);
  const statuses: number[] = [];
  for (let i = 0; i < 30; i++) statuses.push((await call('POST /api/guest/join', { seat: seatKey(), body: { token: 'x'.repeat(43) } })).status);
  expect(statuses.every(status => status === 404)).toBe(true);
  for (let i = 0; i < 30; i++) expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token: fourth.token } })).status).toBe(409);
  const before = await seatRows(), open = await link();
  const shut = await call('POST /api/guest/join', { seat: seatKey(), body: { token: open.token } });
  expect([shut.status, shut.body.code, shut.headers.get('Retry-After')]).toEqual([429, 'RATE_LIMITED', '60']);
  expect(await seatRows()).toBe(before);
  expect(await rows('select state from public.game_invites where game_id=$1', [open.gameId])).toEqual([{ state: 'open' }]);
  expect((await call('GET /api/guest', { seat: elder })).status).toBe(200);
 });

 it('checks a guest join cheaply first: the body, its token and the join window come before any write slot or database read', async () => {
  const shared = options.admit!, taken: string[] = [];
  options.admit = actor => { taken.push(actor); return shared(actor); };
  try {
   api = createApiHandler(options);
   let readers = 0;
   const observe = (req: IncomingMessage) => {
    if (!req.headers['x-kingdown-seat']) return;
    const iterate = req.iterator.bind(req);
    vi.spyOn(req, 'iterator').mockImplementation(options => { readers++; return iterate(options); });
   };
   server.prependListener('request', observe);
   const slow = (seat: string) => {
    const body = JSON.stringify({ token: 'x'.repeat(43) });
    let finish = () => {};
    const status = new Promise<number>((done, failed) => {
     const req = request(address + '/api/guest/join', { method: 'POST', headers: { 'X-Kingdown-Seat': seat, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => { res.resume(); res.on('end', () => done(res.statusCode!)); });
     req.on('error', failed); req.write(body.slice(0, 5));
     finish = () => { req.end(body.slice(5)); };
    });
    return { status, finish: () => finish() };
   };
   const held = [seatKey(), seatKey(), seatKey()].map(slow);
   try {
    await vi.waitFor(() => expect(readers).toBe(3));
    expect((await call('POST /api/guest/join', { seat: seatKey(), body: {} })).status).toBe(429);
    // The door of the seats that play is another one: an unknown key is refused there before its body.
    expect((await call(`POST /api/games/${randomUUID()}/commands`, { seat: seatKey(), body: {} })).status).toBe(401);
    expect(readers).toBe(3);
    expect(taken.filter(actor => actor.startsWith('guest:'))).toEqual([]);
    const made = await call('POST /api/games', { user: host, body: { kind: 'friend', options: CLASSIC, command_id: randomUUID() } });
    expect(made.status).toBe(201);
   } finally {
    server.removeListener('request', observe);
    for (const one of held) { one.finish(); await one.status; }
   }
   expect(await Promise.all(held.map(one => one.status))).toEqual([404, 404, 404]);
   // A well-formed token with no invite row takes no write slot either; a join that finds its row takes one.
   taken.length = 0;
   expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token: 'y'.repeat(43) } })).status).toBe(404);
   expect(taken).toEqual([]);
   const open = await link(), own = seatKey();
   expect((await call('POST /api/guest/join', { seat: own, body: { token: open.token } })).status).toBe(200);
   expect(taken.filter(actor => actor.startsWith('guest:'))).toHaveLength(1);
   // A badly formed token stops before the switch read.
   calls.length = 0;
   const bad = await call('POST /api/guest/join', { seat: seatKey(), body: { token: 'short' } });
   expect([bad.status, bad.body.code, calls]).toEqual([400, 'INVALID_INPUT', []]);
   // A spent join window refuses the next join before the switch read and before a write slot. Only the guest who plays on
   // the link spends it: another key on a closed link costs nothing.
   for (let i = 0; i < 29; i++) expect((await call('POST /api/guest/join', { seat: own, body: { token: open.token } })).status).toBe(200);
   calls.length = 0; taken.length = 0;
   const shut = await call('POST /api/guest/join', { seat: seatKey(), body: { token: open.token } });
   expect([shut.status, shut.body.code, shut.headers.get('Retry-After'), calls, taken]).toEqual([429, 'RATE_LIMITED', '60', [], []]);
  } finally { options.admit = shared; api = createApiHandler(options); }
 });

 it('counts commands and previews together for each guest; another guest and reads are not limited', async () => {
  const a = await seated(), b = await seated(await account('host-b'));
  const replies: number[] = [];
  for (let i = 0; i < 60; i++) replies.push((await call(`POST /api/games/${a.gameId}/commands`, { seat: a.key, body: {} })).status, (await call(`POST /api/games/${a.gameId}/preview`, { seat: a.key, body: {} })).status);
  expect(replies.every(status => status === 400)).toBe(true);
  calls.length = 0;
  const over = await call(`POST /api/games/${a.gameId}/preview`, { seat: a.key, body: guestBody('POST /api/games/:id/preview', a.view) });
  expect([over.status, over.body.code]).toEqual([429, 'RATE_LIMITED']);
  expect(calls.filter(name => name === 'games.previewDraft')).toEqual([]);
  expect((await call(`POST /api/games/${a.gameId}/commands`, { seat: a.key, body: guestBody('POST /api/games/:id/commands', a.view) })).status).toBe(429);
  expect(await revision(a.gameId)).toBe(a.view.revision);
  expect((await call(`GET /api/games/${a.gameId}`, { seat: a.key })).status).toBe(200);
  expect((await call(`POST /api/games/${a.gameId}/seen`, { seat: a.key, body: {} })).status).toBe(204);
  expect((await call(`POST /api/games/${b.gameId}/commands`, { seat: b.key, body: {} })).status).toBe(400);
 });

 it('answers each count beacon with 204 and stores only a same-site land count within the limits', async () => {
  await switches(true, true);
  let lastWrite = Promise.resolve();
  const withWriter: ApiOptions = { ...options, funnel: (...args) => lastWrite = options.funnel!(...args) };
  api = createApiHandler(withWriter);
  const count = async () => (await rows("select coalesce(sum(count),0)::int as n from public.funnel_counts"))[0].n as number;
  const beacon = async (body: string | string[], headers: OutgoingHttpHeaders = {}) => {
   const reply = await raw('POST', '/api/f', Object.fromEntries(Object.entries({ Origin: address, 'Content-Type': 'text/plain', ...headers }).filter(([, value]) => value !== undefined)), body);
   // Exercise the minute budget independently of the writer's two-concurrent-count limit.
   await lastWrite;
   return reply;
  };
  const good = JSON.stringify({ e: 'land', s: 'friend' });
  expect((await beacon(good)).status).toBe(204);
  expect(await count()).toBe(1);
  const dropped: [string, string | string[], OutgoingHttpHeaders][] = [
   ['other event', JSON.stringify({ e: 'challenge_made', s: 'friend' }), {}], ['each server event', JSON.stringify({ e: 'guest_upgraded', s: 'friend' }), {}],
   ['bad source', JSON.stringify({ e: 'land', s: 'evil' }), {}], ['long detail', JSON.stringify({ e: 'land', s: 'friend', d: 'a'.repeat(17) }), {}],
   ['detail chars', JSON.stringify({ e: 'land', s: 'friend', d: 'a b' }), {}], ['detail type', JSON.stringify({ e: 'land', s: 'friend', d: 7 }), {}],
   ['array', JSON.stringify([{ e: 'land', s: 'friend' }]), {}], ['proto', '{"e":"land","s":"friend","__proto__":{"x":1}}', {}],
   ['chunked big', Array.from({ length: 10 }, () => ' '.repeat(100)).concat(good), { 'Transfer-Encoding': 'chunked' }],
   ['huge', ' '.repeat(200_000) + good, {}],
   ['cross site', good, { 'Sec-Fetch-Site': 'cross-site' }], ['same site', good, { 'Sec-Fetch-Site': 'same-site' }], ['evil origin', good, { Origin: 'https://evil.example' }],
   ['null origin', good, { Origin: 'null' }], ['no origin', good, { Origin: undefined }], ['app origin', good, { Origin: 'capacitor://localhost' }], ['wrong host', good, { Host: 'evil.example' }],
  ];
  for (const [label, body, headers] of dropped) {
   const reply = await beacon(body, headers);
   expect([label, reply.status, reply.text]).toEqual([label, 204, '']);
  }
  expect(await count()).toBe(1);
  // The hourly budget holds: a spent budget stores nothing; the reply stays 204.
  await admin.query("update public.funnel_budget set count=20000");
  expect((await beacon(good)).status).toBe(204);
  expect(await count()).toBe(1);
  // 300 beacons in one minute for each instance: the rest are dropped.
  await admin.query('delete from public.funnel_budget; delete from public.funnel_counts');
  api = createApiHandler(withWriter);
  for (let i = 0; i < 305; i++) expect((await beacon(good)).status).toBe(204);
  expect(await count()).toBe(300);
  // The counts switch off: nothing stored.
  await switches(true, false);
  api = createApiHandler(withWriter);
  await admin.query('delete from public.funnel_counts');
  expect((await beacon(good)).status).toBe(204);
  expect(await count()).toBe(0);
 });

 it('gives GUEST_OFF on every guest route during an emergency stop, says guest_join false, and stores no count with the counts switch off', async () => {
  const guest = await seated();
  const open = await link();
  await switches(true, true);
  await admin.query('update public.guest_access set guest_seats_hard_stop=true');
  for (const route of GUEST_ROUTES) {
   const [method, template] = route.split(' ');
   calls.length = 0;
   const reply = await call(`${method} ${path(template, guest.gameId)}`, { seat: guest.key, body: guestBody(route, guest.view, open.token) });
   expect([route, reply.status, reply.body.code]).toEqual([route, 403, 'GUEST_OFF']);
   expect([route, calls]).toEqual([route, ['games.guestAccess']]);
   // A badly formed key stops before any database read, with the switch on or off.
   calls.length = 0;
   const bad = await call(`${method} ${path(template, guest.gameId)}`, { seat: 'not a key', body: guestBody(route, guest.view, open.token) });
   expect([route, bad.status, bad.body.code, calls]).toEqual([route, 401, 'SEAT_INVALID', []]);
  }
  expect((await call('GET /api/status?guest=1')).body.guest_join).toBe(false);
  expect((await call('GET /api/status')).body).toEqual({ account_access: 'open', valid_for_ms: expect.any(Number) });
  expect(await revision(guest.gameId)).toBe(guest.view.revision);
  expect((await call('POST /api/guest/claim', { user: await account('stopped'), body: { seat_key: guest.key } })).body).toEqual({ games: [guest.gameId] });
  // The counts switch is on here, and the emergency stop leaves counts alone (issues/01-build.md: "Keep counts
  // independent"): the claim counts once. Its write runs after the reply, so wait for it before the switch goes off.
  await settled();
  expect(await rows('select event, count::int from public.funnel_counts')).toEqual([{ event: 'guest_upgraded', count: 1 }]);
  await admin.query('delete from public.funnel_counts');
  // The join switch on, the counts switch off: a link, a join, a first move and a claim store no count.
  await switches(true, false);
  const next = await seated();
  const hostView = (await call(`GET /api/games/${next.gameId}`, { user: host })).body as View;
  await call(`POST /api/games/${next.gameId}/commands`, { user: host, body: { command_id: randomUUID(), expected_revision: hostView.revision, action: { type: 'turn', actions: [plain(hostView)] } } });
  const mine = (await call(`GET /api/games/${next.gameId}`, { seat: next.key })).body as View;
  expect((await call(`POST /api/games/${next.gameId}/commands`, { seat: next.key, body: { command_id: randomUUID(), expected_revision: mine.revision, action: { type: 'turn', actions: [plain(mine)] } } })).status).toBe(200);
  expect((await call('POST /api/guest/claim', { user: await account('keeper'), body: { seat_key: next.key } })).status).toBe(200);
  expect((await call('POST /api/f', { body: { e: 'land', s: 'friend' }, headers: { Origin: address } })).status).toBe(204);
  await settled();
  expect(await rows('select * from public.funnel_counts')).toEqual([]);
 });

 it('stores no count whose write comes after the counts switch went off, also when the request came before', async () => {
  await switches(true, true);
  let release = () => {};
  hold = new Promise(done => { release = done; });
  try {
   const guest = await seated();
   expect((await call('POST /api/guest/claim', { user: await account('late'), body: { seat_key: guest.key } })).status).toBe(200);
   expect((await call('POST /api/f', { body: { e: 'land', s: 'friend' }, headers: { Origin: address } })).status).toBe(204);
   expect(pending.size).toBeGreaterThanOrEqual(3); // challenge_made, guest_made, guest_upgraded and land wait.
   await switches(true, false);
  } finally { release(); hold = undefined; }
  await settled();
  expect(await rows('select * from public.funnel_counts')).toEqual([]);
 });

 it('recovers one committed join after its reply is lost and admission closes', async () => {
  const open = await link(), key = seatKey();
  const join = () => call('POST /api/guest/join', { seat: key, body: { token: open.token } });
  await join(); // The browser never receives this view.
  await switches(false);
  expect((await join()).body).toMatchObject({ game_id: open.gameId, speed: 'daily' });
  expect((await call('GET /api/guest', { seat: key })).body.games).toEqual([open.gameId]);
  expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token: open.token } })).body.code).toBe('GUEST_OFF');
  expect(await rows('select count(*)::int as n from public.guest_seats')).toEqual([{ n: 1 }]);
  expect(await rows('select id from public.games')).toEqual([{ id: open.gameId }]);
  expect(await rows("select game_id from public.game_commands where kind='join'")).toEqual([{ game_id: open.gameId }]);
  await admin.query('update public.guest_access set guest_seats_hard_stop=true');
  expect((await call('POST /api/guest/claim', { user: await account('keeper'), body: { seat_key: key } })).body).toEqual({ games: [open.gameId] });
 });

 it('drains a seated game through preview, move, resignation and claim', async () => {
  const guest = await seated(), open = await link();
  await switches(false);
  expect((await call('POST /api/guest/join', { seat: guest.key, body: { token: open.token } })).body.code).toBe('GUEST_OFF');
  const game = `/api/games/${guest.gameId}`;
  const turn = (view: View) => ({ command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [plain(view)] } });
  const hostView = (await call('GET ' + game, { user: host })).body;
  expect((await call('POST ' + game + '/commands', { user: host, body: turn(hostView) })).status).toBe(200);
  const mine = (await call('GET ' + game, { seat: guest.key })).body;
  expect((await call('POST ' + game + '/preview', { seat: guest.key, body: guestBody('POST /api/games/:id/preview', mine) })).status).toBe(200);
  expect((await call('POST ' + game + '/commands', { seat: guest.key, body: turn(mine) })).status).toBe(200);
  const after = (await call('GET ' + game, { user: host })).body;
  expect((await call('POST ' + game + '/commands', { user: host, body: guestBody('POST /api/games/:id/commands', after) })).body.view.status).toBe('finished');
  const keeper = await account('keeper');
  expect((await call('POST /api/guest/claim', { user: keeper, body: { seat_key: guest.key } })).body).toEqual({ games: [guest.gameId] });
  expect((await call('GET ' + game, { user: keeper })).body).toMatchObject({ status: 'finished', seat: 1 });
 });

 it.each(['unknown seat', 'unknown invite', 'valid poll'])('bounds %s before any database access', async kind => {
  const guest = await seated();
  const access = vi.spyOn(options, 'webAccountAccess');
  api = createApiHandler(options);
  const probe = () => kind === 'unknown invite' ? call('POST /api/guest/join', { seat: seatKey(), body: { token: seatKey() } })
   : call('GET /api/guest', { seat: kind === 'valid poll' ? guest.key : seatKey() });
  const status = kind === 'unknown invite' ? 404 : kind === 'valid poll' ? 200 : 401;
  for (let i = 0; i < 180; i++) expect((await probe()).status).toBe(status);
  calls.length = 0; access.mockClear();
  const sql = vi.spyOn(runtime, 'query'), connect = vi.spyOn(runtime, 'connect');
  try {
   const blocked = await probe();
   expect([blocked.status, blocked.headers.get('Retry-After'), calls]).toEqual([429, '60', []]);
   expect(access).not.toHaveBeenCalled(); expect(sql).not.toHaveBeenCalled(); expect(connect).not.toHaveBeenCalled();
  } finally { sql.mockRestore(); connect.mockRestore(); access.mockRestore(); }
  expect((await call(`GET /api/games/${guest.gameId}`, { user: host })).status).toBe(200);
 });

 it('counts a guest by the seat, so one address holds many players, and a busy door stops none of them', async () => {
  const guests = [await seated(), await seated(), await seated()];
  for (const guest of guests) for (let i = 0; i < 100; i++) expect((await call('GET /api/guest', { seat: guest.key })).status).toBe(200);
  for (let i = 0; i < 181; i++) await call('GET /api/status?guest=1');
  expect((await call('GET /api/status?guest=1')).status).toBe(429);
  expect((await call('GET /api/guest', { seat: guests[0].key })).status).toBe(200);
  // Unknown keys have a limit of their own for each address; the seats that play go on.
  for (let i = 0; i < 181; i++) await call('GET /api/guest', { seat: seatKey() });
  expect((await call('GET /api/guest', { seat: seatKey() })).status).toBe(429);
  expect((await call(`GET /api/games/${guests[1].gameId}`, { seat: guests[1].key })).status).toBe(200);
 }, 60_000);

 it('refuses a closed link before the join window, and lets its own guest come back', async () => {
  const guest = await seated();
  for (let i = 0; i < 40; i++) expect((await call('POST /api/guest/join', { seat: seatKey(), body: { token: guest.token } })).body.code).toBe('INVITE_UNAVAILABLE');
  expect((await call('POST /api/guest/join', { seat: guest.key, body: { token: guest.token } })).status).toBe(200);
  await seated(); // the window is still open for a new link
 }, 60_000);

 it('answers a short database fault in the switch read with a retryable 503 on each guest route and the claim, not GUEST_OFF', async () => {
  const guest = await seated(), open = await link(), keeper = await account('keeper'), logged = logs.length;
  const spy = vi.spyOn(runtime, 'query');
  const fault = (code: string) => spy.mockImplementationOnce((() => Promise.reject(Object.assign(new Error('switch read failed'), { code }))) as never);
  try {
   for (const route of GUEST_ROUTES) {
    const [method, template] = route.split(' ');
    fault('57014');
    const reply = await call(`${method} ${path(template, guest.gameId)}`, { seat: guest.key, body: guestBody(route, guest.view, open.token) });
    expect([route, reply.status, reply.body.code, reply.headers.get('Retry-After')]).toEqual([route, 503, 'UNAVAILABLE', '5']);
   }
   fault('08006');
   const claim = await call('POST /api/guest/claim', { user: keeper, body: { seat_key: guest.key } });
   expect([claim.status, claim.body.code]).toEqual([503, 'UNAVAILABLE']);
   // The status read answers as before: a fault there means no guest offer, and account status stays open.
   fault('57014');
   expect((await call('GET /api/status?guest=1')).body).toMatchObject({ account_access: 'open', guest_join: false, guest_counts: false });
   // A missing table is still the switch off.
   fault('42P01');
   const off = await call(`GET /api/games/${guest.gameId}`, { seat: guest.key });
   expect([off.status, off.body.code]).toEqual([403, 'GUEST_OFF']);
  } finally { spy.mockRestore(); }
  // The next read works: the seat and its game are as before.
  const again = await call(`GET /api/games/${guest.gameId}`, { seat: guest.key });
  expect([again.status, again.body.revision]).toEqual([200, guest.view.revision]);
  expect(logs.slice(logged).filter(line => line.includes('King Down API failed'))).toEqual([]);
 });

 it('gives the same claim reply again after the daily cleanup removed the used invitation (spec, Rules: "same reply")', async () => {
  const guest = await seated(), keeper = await account('keeper');
  const first = await call('POST /api/guest/claim', { user: keeper, body: { seat_key: guest.key } });
  expect(first.body).toEqual({ games: [guest.gameId] });
  // The used invitation expires after its 7 days; the daily cleanup deletes it while the game goes on.
  await admin.query("update public.game_invites set expires_at=now()-interval '1 day' where game_id=$1", [guest.gameId]);
  expect((await cleanup(options.games, new Date())).invites).toBe(1);
  const again = await call('POST /api/guest/claim', { user: keeper, body: { seat_key: guest.key } });
  expect([again.status, again.body]).toEqual([200, first.body]);
 });

 it('takes a report of a guest opponent with the game and the guest name, and no block', async () => {
  const guest = await seated();
  const block = await call('POST /api/blocks', { user: host, body: { game_id: guest.gameId, blocked: true } });
  expect([block.status, block.body?.code]).toEqual([404, 'NOT_FOUND']);
  const report = await call('POST /api/reports', { user: host, body: { target: 'player', category: REPORT_CATEGORIES[0], game_id: guest.gameId } });
  expect(report.status).toBe(201);
  expect(await rows('select reporter_id,reported_id,game_id,target,content from public.reports where id=$1', [report.body.id]))
   .toEqual([{ reporter_id: host, reported_id: null, game_id: guest.gameId, target: 'player', content: expect.stringMatching(/\S/) }]);
  // Only a preset that the guest sent can be the evidence, and only a player of the game can report.
  expect((await call('POST /api/reports', { user: host, body: { target: 'message', preset: 'hello', category: 'harassment', game_id: guest.gameId } })).body.code).toBe('NOT_FOUND');
  expect((await call('POST /api/reports', { user: await account('nosy'), body: { target: 'player', category: 'other', game_id: guest.gameId } })).body.code).toBe('NOT_FOUND');
  expect((await call(`GET /api/games/${guest.gameId}`, { seat: guest.key })).status).toBe(200);
 });

 it('records a fixed claim fault when a dependency includes the request value in an error', async () => {
  const key = seatKey(), writer = vi.fn(async () => {}), user = await account('keeper');
  const fault = vi.spyOn(GameService.prototype, 'claim').mockRejectedValueOnce(new Error(key));
  api = createApiHandler({ ...options, recordError: writer, build: 'a'.repeat(40) });
  try {
   const reply = await call('POST /api/guest/claim', { user, body: { seat_key: key } });
   expect(reply.status).toBe(500);
   expect(writer).toHaveBeenCalledWith(expect.objectContaining({ message: 'Guest claim failed' }));
   expect(JSON.stringify(writer.mock.calls)).not.toContain(key);
  } finally { fault.mockRestore(); }
 });

 it('keeps the key and its hash out of every reply, log line and table row in a full journey', async () => {
  await switches(true, true);
  const guest = await seated(), stranger = seatKey();
  const hostView = (await call(`GET /api/games/${guest.gameId}`, { user: host })).body as View;
  await call(`POST /api/games/${guest.gameId}/commands`, { user: host, body: { command_id: randomUUID(), expected_revision: hostView.revision, action: { type: 'turn', actions: [plain(hostView)] } } });
  const mine = (await call(`GET /api/games/${guest.gameId}`, { seat: guest.key })).body as View;
  await call(`POST /api/games/${guest.gameId}/preview`, { seat: guest.key, body: { expected_revision: mine.revision, engine_fingerprint: mine.engine_fingerprint, actions: [plain(mine)] } });
  await call(`POST /api/games/${guest.gameId}/seen`, { seat: guest.key, body: {} });
  await call(`POST /api/games/${guest.gameId}/commands`, { seat: guest.key, body: { command_id: randomUUID(), expected_revision: mine.revision, action: { type: 'turn', actions: [plain(mine)] } } });
  await call(`GET /api/games/${guest.gameId}`, { seat: stranger });
  await call('GET /api/me/games', { user: host });
  await call('GET /api/me/record', { user: host });
  await call('POST /api/f', { body: { e: 'land', s: 'friend' }, headers: { Origin: address } });
  const keeper = await account('keeper');
  await call('POST /api/guest/claim', { user: keeper, body: { seat_key: guest.key } });
  await call(`GET /api/games/${guest.gameId}`, { seat: guest.key });
  await call('POST /api/guest/claim', { user: await account('late'), body: { seat_key: guest.key } });
  await call(`GET /api/games/${guest.gameId}`, { user: keeper });
  expect(await rows('select count(*)::int as n from public.funnel_counts')).not.toEqual([{ n: 0 }]);
  // Every public table, row by row as text; guest_seats without its hash column.
  const tables = (await rows("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")).map(r => r.table_name as string);
  expect(tables).toContain('guest_seats');
  const secrets = [guest.key, stranger].flatMap(key => [key, sha(key), createHash('sha256').update(key).digest('base64url')]);
  for (const table of tables) {
   const text = (await rows(`select ${table === 'guest_seats' ? "(to_jsonb(t)-'token_hash')::text" : 't::text'} as row from public."${table}" t`)).map(r => r.row as string).join('\n');
   for (const secret of secrets) expect([table, text.includes(secret)]).toEqual([table, false]);
  }
 });

 it('kept every seat key and hash of this file out of each reply, header and log line', () => {
  expect(keys.length).toBeGreaterThan(50);
  expect(replies.length).toBeGreaterThan(500);
  const secrets = keys.flatMap(key => [key, sha(key), createHash('sha256').update(key).digest('base64url')]);
  const leaks = secrets.filter(secret => replies.some(text => text.includes(secret)) || logs.some(line => line.includes(secret)));
  expect(leaks).toEqual([]);
 });
});
