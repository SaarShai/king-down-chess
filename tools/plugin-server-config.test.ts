import { afterEach, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { checkPluginDatabase } from './plugin-db-check.mjs';
import { configurePlugin, ENABLED_WEB_OPERATIONS } from './plugin-server.mjs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { STAGING_ORIGIN, STAGING_SUPABASE_URL } from './staging-config.mjs';
import { MUSE_PATHS } from './muse-connector.mjs';
import { STOP_PATH, stopToken, TURN_EMAILS } from '../src/online/turn-messages';
import { CHATGPT_PLUGIN, PARKED_PATHS } from './chatgpt-plugin.mjs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
vi.mock('pg', () => ({ Pool: vi.fn() }));
vi.mock('@vercel/functions', () => ({ attachDatabasePool: vi.fn(), waitUntil: vi.fn() }));
vi.mock('./plugin-db-check.mjs', () => ({ checkPluginDatabase: vi.fn() }));
vi.mock('node:fs/promises', () => ({ readFile: vi.fn(async () => '__KINGDOWN_CONSENT_CONFIG__') }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const settings = { KINGDOWN_STAGE: 'staging', SUPABASE_URL: STAGING_SUPABASE_URL, KINGDOWN_PLUGIN_ORIGIN: STAGING_ORIGIN, KINGDOWN_PLUGIN_DATABASE_URL: 'postgresql://kingdown_plugin_runtime:fake@db.puhspsyjyzaghmgtkzqd.supabase.co/postgres?sslmode=require' };
it('rejects wrong staging targets before provider or database access', async () => {
  const request = vi.fn(); vi.stubGlobal('fetch', request);
  for (const changes of [{ SUPABASE_URL: 'https://utqzovjmclfyojedmwok.supabase.co' }, { KINGDOWN_PLUGIN_ORIGIN: 'https://kingdown.dev' }, { KINGDOWN_PLUGIN_DATABASE_URL: settings.KINGDOWN_PLUGIN_DATABASE_URL.replace('puhspsyjyzaghmgtkzqd', 'another') }, { KINGDOWN_PLUGIN_DATABASE_URL: settings.KINGDOWN_PLUGIN_DATABASE_URL.replace('kingdown_plugin_runtime:', 'postgres:') }]) await expect(configurePlugin({ ...settings, ...changes })).rejects.toThrow(/production project|isolated/);
  expect(request).not.toHaveBeenCalled(); expect(Pool).not.toHaveBeenCalled();
});
it('keeps test keys and current-user hooks on loopback only', async () => {
  const websiteKeys = async () => { throw new Error('unused'); };
  await expect(configurePlugin(settings, { websiteKeys })).rejects.toThrow('Website test keys require');
  await expect(configurePlugin(settings, { websiteCurrentUser: async () => {} })).rejects.toThrow('requires website test keys');
  await expect(configurePlugin(settings, { localDev: true })).rejects.toThrow('local personas');
  expect(Pool).not.toHaveBeenCalled();
});
it.each([false, true])('configures the real runtime pool for serverless=%s', async serverless => {
  const pool = { on: vi.fn(), end: vi.fn() };
  vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ issuer: `${STAGING_SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
  const app = await configurePlugin({ ...settings,
    KINGDOWN_PLUGIN_DATABASE_URL: 'postgresql://kingdown_plugin_runtime.puhspsyjyzaghmgtkzqd:fake@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require',
    KINGDOWN_PLUGIN_OAUTH_READY: '1', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: '00000000-0000-4000-8000-000000000001',
  }, { serverless, chatgpt: false, muse: false });
  expect(app.pool).toBe(pool);
  expect(Pool).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    port: serverless ? 6543 : 5432, max: 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000,
    ssl: expect.objectContaining({ rejectUnauthorized: true, servername: 'aws-0-eu-west-1.pooler.supabase.com' }),
  }));
  // Without a connector: no OAuth client allowlist and no resource to check.
  expect(checkPluginDatabase).toHaveBeenCalledWith(pool, undefined, []);
  if (serverless) expect(attachDatabasePool).toHaveBeenCalledExactlyOnceWith(pool);
  else expect(attachDatabasePool).not.toHaveBeenCalled();
});

const production: Record<string, string | undefined> = { SUPABASE_URL: 'https://utqzovjmclfyojedmwok.supabase.co', KINGDOWN_PLUGIN_ORIGIN: 'https://kingdown.dev', KINGDOWN_PLUGIN_OAUTH_READY: '1', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: '00000000-0000-4000-8000-000000000001',
  KINGDOWN_PLUGIN_DATABASE_URL: 'postgresql://kingdown_plugin_runtime.utqzovjmclfyojedmwok:fake@aws-0-us-east-2.pooler.supabase.com:6543/postgres?sslmode=require' };
/** Configure the production profile with the switch row `enabled`, and serve its handler on loopback. */
async function productionServer(enabled: boolean, chatgpt?: boolean) {
  const query = vi.fn(async () => ({ rows: [{ singleton: true, enabled }] }));
  vi.mocked(Pool).mockImplementation(function () { return { on: vi.fn(), end: vi.fn(), query } as unknown as Pool; });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ issuer: `${production.SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
  const app = await configurePlugin(production, { serverless: true, ...(chatgpt !== undefined && { chatgpt }) });
  const server = createServer(app.handler);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const call = (key: string) => new Promise<{ status: number; body: { code?: string; account_access?: string } }>((done, fail) => {
    const [method, path] = key.split(' ');
    const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path: path.replace(':id', '00000000-0000-4000-8000-000000000002'), headers: { host: 'kingdown.dev' } }, res => {
      let data = ''; res.on('data', chunk => { data += chunk; }); res.on('end', () => done({ status: res.statusCode!, body: JSON.parse(data) }));
    });
    req.on('error', fail); req.end();
  });
  return { call, query, close: () => new Promise(done => server.close(done)) };
}
it.each([undefined, ''])('starts the production profile with KINGDOWN_STAGE=%s and keeps every web operation closed while the switch is off', async KINGDOWN_STAGE => {
  production.KINGDOWN_STAGE = KINGDOWN_STAGE;
  const { call, query, close } = await productionServer(false);
  try {
    expect(await call('GET /api/status')).toEqual({ status: 200, body: { account_access: 'closed', valid_for_ms: 0 } });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('web_account_access'));
    const operations = [...ENABLED_WEB_OPERATIONS].filter(key => key !== 'GET /api/status');
    expect(operations).toHaveLength(34);
    for (const key of operations) expect([key, await call(key)]).toEqual([key, { status: 503, body: expect.objectContaining({ code: 'UNAVAILABLE' }) }]);
  } finally { await close(); delete production.KINGDOWN_STAGE; }
});
it('opens the production web API only when the switch row is on', async () => {
  const { call, close } = await productionServer(true);
  try {
    expect(await call('GET /api/status')).toEqual({ status: 200, body: { account_access: 'open', valid_for_ms: expect.any(Number) } });
    expect(await call('GET /api/me/games')).toEqual({ status: 401, body: expect.objectContaining({ code: 'UNAUTHENTICATED' }) });
  } finally { await close(); }
});
it('stops the "your turn" emails from their link while the account switch is off, with no session', async () => {
  const query = vi.fn(async (_text: string, _values?: unknown[]) => ({ rows: [{ singleton: true, enabled: false }] })), secret = 'x'.repeat(40), player = '00000000-0000-4000-8000-000000000003';
  vi.mocked(Pool).mockImplementation(function () { return { on: vi.fn(), end: vi.fn(), query } as unknown as Pool; });
  const app = await configurePlugin({ ...production, KINGDOWN_INTERNAL_SECRET: secret }, { serverless: true, chatgpt: false, muse: false, turnEmails: true });
  const server = createServer(app.handler);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const call = (method: string, token: string) => new Promise<number>((done, fail) => {
    const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path: `${STOP_PATH}?t=${token}`, headers: { host: 'kingdown.dev' } }, res => { res.resume(); res.on('end', () => done(res.statusCode!)); });
    req.on('error', fail); req.end();
  });
  try {
    const token = stopToken(secret, player);
    expect([await call('GET', token), await call('POST', `${token}x`)]).toEqual([200, 404]);
    expect(query).not.toHaveBeenCalled();
    expect(await call('POST', token)).toBe(200);
    expect(query.mock.calls[0]).toEqual([expect.stringContaining('insert into public.notification_prefs'), [player, 'turn', false, null, true, false]]);
  } finally { await new Promise(done => server.close(done)); }
});
it('has no stop link before the owner turns the "your turn" emails on', async () => {
  const query = vi.fn(async () => ({ rows: [{ singleton: true, enabled: true }] })), secret = 'x'.repeat(40);
  vi.mocked(Pool).mockImplementation(function () { return { on: vi.fn(), end: vi.fn(), query } as unknown as Pool; });
  const app = await configurePlugin({ ...production, KINGDOWN_INTERNAL_SECRET: secret }, { serverless: true, chatgpt: false, muse: false, ...(TURN_EMAILS && { turnEmails: false }) });
  const server = createServer(app.handler);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    const status = await new Promise<number>((done, fail) => {
      const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method: 'POST', path: `${STOP_PATH}?t=${stopToken(secret, '00000000-0000-4000-8000-000000000003')}`, headers: { host: 'kingdown.dev' } }, res => { res.resume(); res.on('end', () => done(res.statusCode!)); });
      req.on('error', fail); req.end();
    });
    expect(status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(query.mock.calls)).not.toContain('notification_prefs');
  } finally { await new Promise(done => server.close(done)); }
});
it('production refuses staging targets before provider or database access', async () => {
  const request = vi.fn(); vi.stubGlobal('fetch', request);
  for (const changes of [{ SUPABASE_URL: STAGING_SUPABASE_URL }, { KINGDOWN_PLUGIN_ORIGIN: STAGING_ORIGIN }, { KINGDOWN_PLUGIN_DATABASE_URL: settings.KINGDOWN_PLUGIN_DATABASE_URL }]) await expect(configurePlugin({ ...production, ...changes })).rejects.toThrow('Production refuses the staging project');
  expect(request).not.toHaveBeenCalled(); expect(Pool).not.toHaveBeenCalled();
});

it('serves the ChatGPT plugin by default; without it each plugin path answers 404 and the website API stays', async () => {
  expect(CHATGPT_PLUGIN).toBe(true);
  const { call, close } = await productionServer(true, false);
  try {
    for (const path of [...PARKED_PATHS, '/plugin-art/scroll-0123abcd.webp', '/unknown']) for (const method of ['GET', 'POST']) {
      expect([method, path, await call(`${method} ${path}`)]).toEqual([method, path, { status: 404, body: { code: 'NOT_FOUND', message: 'Not found' } }]);
    }
    expect(await call('GET /api/status')).toEqual({ status: 200, body: { account_access: 'open', valid_for_ms: expect.any(Number) } });
  } finally { await close(); }
});
it('starts the parked production server without the ChatGPT OAuth setup', async () => {
  // The owner can turn off the Supabase OAuth server, delete the OAuth client and unset KINGDOWN_PLUGIN_OAUTH_READY: the
  // website API still starts, and it makes no provider call at start.
  const { KINGDOWN_PLUGIN_OAUTH_READY: _ready, KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: _clients, ...parked } = production;
  const query = vi.fn(async () => ({ rows: [{ singleton: true, enabled: false }] })), pool = { on: vi.fn(), end: vi.fn(), query };
  vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
  const provider = vi.fn(async () => new Response('OAuth server is off', { status: 404 })); vi.stubGlobal('fetch', provider);
  const app = await configurePlugin(parked, { serverless: true, chatgpt: false, muse: false });
  expect(app.chatgpt).toBe(false);
  expect(provider).not.toHaveBeenCalled();
  expect(checkPluginDatabase).toHaveBeenCalledExactlyOnceWith(pool, undefined, []);
  // The website API still needs its public Supabase settings.
  for (const name of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']) await expect(configurePlugin({ ...parked, [name]: undefined }, { chatgpt: false, muse: false })).rejects.toThrow(/supabase/i);
  // The plugin path keeps its OAuth gate.
  const degraded = await configurePlugin(parked, { chatgpt: true });
  expect(degraded.chatgpt).toBe(false); expect(degraded.pool).toBe(pool);
});
it('serves the plugin metadata again with chatgpt: true', async () => {
  const { call, close } = await productionServer(true, true);
  try {
    expect(await call('GET /.well-known/oauth-protected-resource/mcp')).toEqual({ status: 200, body: expect.objectContaining({ resource: 'https://kingdown.dev/mcp' }) });
  } finally { await close(); }
});

it.each([false, true])('parks a Muse build with only the ChatGPT client, with chatgpt=%s', async chatgpt => {
  const pool = { on: vi.fn(), end: vi.fn(), query: vi.fn(async () => ({ rows: [{ singleton: true, enabled: true }] })) };
  vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ issuer: `${production.SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
  const info = vi.spyOn(console, 'info').mockImplementation(() => {}), warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const museHttp = await import('../src/muse/http');
  const construct = vi.spyOn(museHttp, 'createMuseHandler');
  // With ChatGPT off, a listed ChatGPT ID is invalid. Use no OAuth config in this comparison.
  const env = chatgpt ? production : { ...production, KINGDOWN_PLUGIN_OAUTH_READY: '0' };
  const callApp = async (muse: boolean) => {
    vi.mocked(checkPluginDatabase).mockResolvedValueOnce(chatgpt ? [{ client_id: production.KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS!, resource: 'https://kingdown.dev/mcp' }] : []);
    const app = await configurePlugin(env, { serverless: true, chatgpt, muse });
    expect(app.muse).toBe(false);
    const server = createServer(app.handler); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const call = (method: string, path: string) => new Promise<any>((done, fail) => {
      const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path, headers: { host: 'kingdown.dev' } }, res => {
        let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => done({ status: res.statusCode, type: res.headers['content-type'], cache: res.headers['cache-control'], nosniff: res.headers['x-content-type-options'], body: JSON.parse(text) }));
      }); req.on('error', fail); req.end();
    });
    try {
      const replies: unknown[] = [];
      for (const path of MUSE_PATHS) for (const method of ['GET', 'POST']) {
        const reply = await call(method, path); expect(reply.status).toBe(404); replies.push(reply);
      }
      expect((await call('GET', '/api/status')).body.muse).not.toBe(true);
      expect((await call('GET', '/api/status?muse=1')).body.muse).toBe(false);
      if (chatgpt) expect((await call('GET', '/authorize?authorization_id=x')).body.museClientIds).toEqual([]);
      return replies;
    } finally { await new Promise(done => server.close(done)); }
  };
  try {
    expect(await callApp(true)).toEqual(await callApp(false));
    expect(construct).not.toHaveBeenCalled();
    if (chatgpt) {
      expect(checkPluginDatabase).toHaveBeenNthCalledWith(1, pool, expect.objectContaining({ clientIds: [production.KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS] }), ['https://kingdown.dev/mcp', 'https://kingdown.dev/muse/mcp']);
      expect(info.mock.calls.filter(call => call[0] === 'Muse parked: no Muse OAuth client listed')).toHaveLength(1);
      expect(warn).not.toHaveBeenCalled();
    }
  } finally { info.mockRestore(); warn.mockRestore(); construct.mockRestore(); }
});

it('serves both connectors in one build: each path accepts only a token for its own resource and client', async () => {
  const chatgptClient = '00000000-0000-4000-8000-000000000001', museClient = '00000000-0000-4000-8000-000000000003', actor = '00000000-0000-4000-8000-000000000004';
  const issuer = `${production.SUPABASE_URL}/auth/v1`, pair = await generateKeyPair('ES256');
  const jwks = { keys: [{ ...await exportJWK(pair.publicKey), kid: 'oauth', alg: 'ES256' }] };
  const query = vi.fn(async () => ({ rows: [{ singleton: true, enabled: true }] })), pool = { on: vi.fn(), end: vi.fn(), query };
  vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
  vi.mocked(checkPluginDatabase).mockResolvedValueOnce([{ client_id: chatgptClient, resource: 'https://kingdown.dev/mcp' }, { client_id: museClient, resource: 'https://kingdown.dev/muse/mcp' }]);
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/jwks.json')) return Response.json(jwks);
    if (path.endsWith('/user')) return Response.json({ id: actor });
    return Response.json({ issuer, scopes_supported: ['openid'] });
  }));
  const app = await configurePlugin({ ...production, KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: `${chatgptClient},${museClient}` }, { serverless: true, chatgpt: true, muse: true });
  expect([app.chatgpt, app.muse]).toEqual([true, true]);
  // The start check accepts each listed client whose resource is one of the two served resources.
  expect(checkPluginDatabase).toHaveBeenCalledExactlyOnceWith(pool, expect.objectContaining({ clientIds: [chatgptClient, museClient] }), ['https://kingdown.dev/mcp', 'https://kingdown.dev/muse/mcp']);
  const server = createServer(app.handler);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const call = (method: string, path: string, headers: Record<string, string> = {}, body?: string) => new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path, headers: { host: 'kingdown.dev', ...headers } }, res => {
      let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => done({ status: res.statusCode!, headers: res.headers, text }));
    });
    req.on('error', fail); req.end(body);
  });
  const token = (aud: string, client_id: string) => new SignJWT({ iss: issuer, aud, sub: actor, role: 'authenticated', client_id, scope: 'openid', exp: Math.floor(Date.now() / 1000) + 300 }).setProtectedHeader({ alg: 'ES256', kid: 'oauth' }).sign(pair.privateKey);
  const list = async (path: string, aud: string, client: string) => (await call('POST', path, { Authorization: `Bearer ${await token(`https://kingdown.dev${aud}`, client)}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' }, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }))).status;
  try {
    expect(JSON.parse((await call('GET', '/api/status')).text).muse).toBeUndefined();
    expect(JSON.parse((await call('GET', '/api/status?muse=1')).text).muse).toBe(true);
    for (const [path, aud, client, status] of [
      ['/mcp', '/mcp', chatgptClient, 200], ['/muse/mcp', '/muse/mcp', museClient, 200],
      // A token for the other connector's resource.
      ['/muse/mcp', '/mcp', chatgptClient, 401], ['/mcp', '/muse/mcp', museClient, 401],
      // The right resource, but a client that maps to the other one (a fault in the audience hook).
      ['/mcp', '/mcp', museClient, 401], ['/muse/mcp', '/muse/mcp', chatgptClient, 401],
    ] as const) expect([path, aud, client, await list(path, aud, client)]).toEqual([path, aud, client, status]);
    for (const path of ['/mcp', '/muse/mcp']) {
      const metadata = await call('GET', `/.well-known/oauth-protected-resource${path}`);
      expect(JSON.parse(metadata.text)).toMatchObject({ resource: `https://kingdown.dev${path}`, authorization_servers: [issuer] });
      expect((await call('POST', path, { 'Content-Type': 'application/json' }, '{}')).headers['www-authenticate']).toBe(`Bearer resource_metadata="https://kingdown.dev/.well-known/oauth-protected-resource${path}", scope="openid"`);
    }
    // The consent page gets the Muse clients, so that it names Muse for them (src/plugin/consent.ts).
    expect(JSON.parse((await call('GET', '/authorize?authorization_id=x')).text)).toMatchObject({ clientIds: [chatgptClient, museClient], museClientIds: [museClient] });
  } finally { await new Promise(done => server.close(done)); }
});
it('starts a one-connector build with a client of the other connector in the list refused', async () => {
  vi.mocked(Pool).mockImplementation(function () { return { on: vi.fn(), end: vi.fn(), query: vi.fn() } as unknown as Pool; });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ issuer: `${production.SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
  await configurePlugin(production, { serverless: true, chatgpt: false, muse: true });
  // Muse only: the check reads only the Muse resource, so a listed ChatGPT client fails the start (CONFIG_REQUIRED).
  expect(checkPluginDatabase).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.anything(), ['https://kingdown.dev/muse/mcp']);
});


it.each(['readiness', 'discovery', 'metadata', 'audience', 'verifier', 'assets', 'handler'])('keeps the API and internal jobs when connector %s fails, with a release log', async fault => {
 const pool = { on: vi.fn(), end: vi.fn(), query: vi.fn(async () => ({ rows: [{ singleton: true, enabled: true }] })) };
 vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
 const log = vi.spyOn(console, 'info').mockImplementation(() => {}), error = vi.spyOn(console, 'error').mockImplementation(() => {});
 const pair = await generateKeyPair('ES256'), actor = '00000000-0000-4000-8000-000000000004';
 const jwks = { keys: [{ ...await exportJWK(pair.publicKey), kid: 'website', alg: 'ES256' }] };
 vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => new URL(url).pathname.endsWith('/jwks.json') ? Response.json(jwks) : new URL(url).pathname.endsWith('/user') ? Response.json({ id: actor }) : fault === 'discovery' ? new Response('', { status: 503 }) : Response.json({ issuer: fault === 'metadata' ? 'wrong' : `${production.SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
 const tokenAuth = await import('../src/plugin/auth');
 const verifier = fault === 'verifier' ? vi.spyOn(tokenAuth, 'createTokenVerifier').mockImplementationOnce(() => { throw new Error('private verifier value'); }) : undefined;
 if (fault === 'audience') vi.mocked(checkPluginDatabase).mockRejectedValueOnce(Object.assign(new Error('private value'), { code: 'CONFIG_REQUIRED' }));
 const { readFile } = await import('node:fs/promises');
 if (fault === 'assets') vi.mocked(readFile).mockRejectedValueOnce(new Error('private file path'));
 const pluginHttp = await import('../src/plugin/http');
 const construction = fault === 'handler' ? vi.spyOn(pluginHttp, 'createPluginHandler').mockImplementationOnce(() => { throw new Error('private handler value'); }) : undefined;
 const { GameService } = await import('../src/match/service');
 const inbox = vi.spyOn(GameService.prototype, 'inbox').mockResolvedValueOnce([]);
 const command = vi.spyOn(GameService.prototype, 'command').mockResolvedValueOnce({ game_id: 'friend', revision: 2, kind: 'friend' } as never);
 const app = await configurePlugin({ ...production, KINGDOWN_INTERNAL_SECRET: 'x'.repeat(40), KINGDOWN_PLUGIN_OAUTH_READY: fault === 'readiness' ? '0' : '1' }, { chatgpt: true, muse: false });
 verifier?.mockRestore(); construction?.mockRestore();
 const server = createServer(app.handler); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
 const token = await new SignJWT({ iss: `${production.SUPABASE_URL}/auth/v1`, aud: 'authenticated', sub: actor, role: 'authenticated', is_anonymous: false, session_id: 'test-session' }).setIssuedAt().setExpirationTime('5m').setProtectedHeader({ alg: 'ES256', kid: 'website' }).sign(pair.privateKey);
 const call = (path: string, method = 'GET', body?: unknown) => new Promise<{ status: number; body: any }>((done, fail) => {
  const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers: { host: 'kingdown.dev', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-kingdown-internal': 'x'.repeat(40) } }, res => { let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => done({ status: res.statusCode!, body: JSON.parse(text) })); }); req.on('error', fail); req.end(body === undefined ? undefined : JSON.stringify(body));
 });
 try {
  expect(app.chatgpt).toBe(false);
  expect(await call('/api/status')).toEqual({ status: 200, body: { account_access: 'open', valid_for_ms: expect.any(Number) } });
  expect(await call('/api/me/games')).toEqual({ status: 200, body: [] });
  expect(inbox).toHaveBeenCalledWith(actor);
  expect((await call('/api/games/00000000-0000-4000-8000-000000000005/commands', 'POST', { command_id: 'friend-command', expected_revision: 1, action: { type: 'resign' } })).status).toBe(200);
  expect(command).toHaveBeenCalledWith(actor, '00000000-0000-4000-8000-000000000005', expect.objectContaining({ action: { type: 'resign' } }), 'web', 0);
  // The internal handler answers its own method guard, not a connector failure.
  expect((await call('/internal/daily')).status).toBe(405);
  for (const path of ['/mcp', '/authorize', '/consent.mjs', '/.well-known/oauth-protected-resource/mcp']) expect((await call(path)).status).toBe(['discovery', 'metadata'].includes(fault) ? 503 : 404);
  // A provider fault is temporary: the function adapter sets the connector up again (tools/plugin-server.mjs).
  expect(app.connectorFailed).toBe(['discovery', 'metadata'].includes(fault));
  expect(log).toHaveBeenCalledWith('King Down release', expect.objectContaining({ build: expect.stringMatching(/^(?:[a-f0-9]{40}|dev)$/), chatgpt: false }));
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/private value|private file path|private verifier value|private handler value/);
  expect(pool.end).not.toHaveBeenCalled();
 } finally { await new Promise(done => server.close(done)); log.mockRestore(); error.mockRestore(); inbox.mockRestore(); command.mockRestore(); }
});
it('keeps a database schema fault fatal, including the connector fallback', async () => {
 const pool = { on: vi.fn(), end: vi.fn() };
 vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ issuer: `${production.SUPABASE_URL}/auth/v1`, scopes_supported: ['openid'] })));
 vi.mocked(checkPluginDatabase).mockRejectedValueOnce(new Error('schema')).mockRejectedValueOnce(new Error('schema'));
 await expect(configurePlugin(production, { chatgpt: true, muse: false })).rejects.toThrow('schema');
 expect(pool.end).toHaveBeenCalledExactlyOnceWith();
});
it('serves the ChatGPT connector and its consent page in local mode with website settings, with no OAuth client check', async () => {
 const pool = { on: vi.fn(), end: vi.fn(), query: vi.fn() };
 vi.mocked(Pool).mockImplementation(function () { return pool as unknown as Pool; });
 const provider = vi.fn(); vi.stubGlobal('fetch', provider);
 const client = '11111111-1111-4111-8111-111111111111', origin = 'http://127.0.0.1:39999';
 // The env of tools/vercel-check.mjs and tools/plugin-server-check.mjs: a test database has no row for this client.
 vi.mocked(checkPluginDatabase).mockImplementation(async (_pool, config) => { if (config) throw Object.assign(new Error('no client row'), { code: 'CONFIG_REQUIRED' }); return []; });
 const app = await configurePlugin({ NODE_ENV: 'test', KINGDOWN_PLUGIN_ORIGIN: origin, KINGDOWN_PLUGIN_DATABASE_URL: 'postgresql://127.0.0.1:5/local_test', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local', KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: client, KINGDOWN_INTERNAL_SECRET: 'x'.repeat(40) }, { localDev: true, chatgpt: true, muse: false });
 expect(app.chatgpt).toBe(true);
 expect(checkPluginDatabase).toHaveBeenCalledExactlyOnceWith(pool, undefined, [`${origin}/mcp`]);
 expect(provider).not.toHaveBeenCalled();
 const server = createServer(app.handler); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
 const call = (method: string, path: string, headers: Record<string, string> = {}, body?: string) => new Promise<{ status: number; text: string }>((done, fail) => {
  const req = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, method, path, headers: { host: '127.0.0.1:39999', ...headers } }, res => { let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => done({ status: res.statusCode!, text })); });
  req.on('error', fail); req.end(body);
 });
 try {
  expect(JSON.parse((await call('GET', '/authorize?authorization_id=x')).text)).toMatchObject({ clientIds: [client] });
  const list = await call('POST', '/mcp', { 'X-Kingdown-Dev-Actor': '00000000-0000-4000-8000-000000000004', 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' }, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
  expect(list.status).toBe(200);
 } finally { await new Promise(done => server.close(done)); vi.mocked(checkPluginDatabase).mockReset(); }
});
