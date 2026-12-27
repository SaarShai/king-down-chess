/** Check the site build in a local copy with a disposable PostgreSQL database.
 * Account routes serve the browser entry. The default API stays closed; local test keys enable dispatch probes. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { cp, mkdtemp, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { checkPublicTypes } from './deploy-live-check.mjs';
import { FILMS } from '../src/render/lands/giant-films.ts';
import { ENGINES } from './plugin-runtime-build.mjs';
import { isCharacterRuntimePublic, isCharacterRuntimeStartup } from './lib/character-runtime-public.mjs';
import { privateRuntimeData, validateManifest, validateRuntimeImage } from './lib/character-runtime-guard.mjs';
import { splitManifest } from './lib/character-runtime-split.mjs';
import { CHATGPT_PLUGIN, PARKED_PATHS } from './chatgpt-plugin.mjs';
import { siteRoute } from './lib/site-route.mjs';
import { CLEAN_PAGES } from './plugin-server-build.mjs';
import { MUSE_CONNECTOR, MUSE_PATHS } from './muse-connector.mjs';

// The tree's connectors follow the switches; --chatgpt and --muse add one, for a tree built with that flag of
// tools/plugin-server-build.mjs (with both: the tree that serves both connectors).
const args = process.argv.slice(2), treeArg = args.find(arg => !arg.startsWith('--'));
if (args.filter(arg => !arg.startsWith('--')).length > 1 || args.some(arg => arg.startsWith('--') && !['--chatgpt', '--muse'].includes(arg))) throw new Error('Usage: node tools/vercel-check.mjs [tree] [--chatgpt] [--muse]');
const CHATGPT = CHATGPT_PLUGIN || args.includes('--chatgpt'), MUSE = MUSE_CONNECTOR || args.includes('--muse');
const connectionString = process.env.PLUGIN_TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set PLUGIN_TEST_DATABASE_URL to a disposable loopback PostgreSQL database');
const url = new URL(connectionString);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.pathname.endsWith('_test')) throw new Error('This check requires a disposable loopback database ending in _test');
const tree = await mkdtemp(join(tmpdir(), 'kingdown-vercel-'));
const pool = new pg.Pool({ connectionString });
const actor = randomUUID(), guest = randomUUID(), clientId = randomUUID(), secret = randomUUID() + randomUUID();
const server = createServer(); let app, savedAccountAccess, actorCreated = false;
const exists = path => stat(path).then(s => s, () => undefined);
try {
  // Keep the relative function links: they must resolve inside the copy.
  await cp(resolve(treeArg || 'kingdown-deploy/.vercel/output'), tree, { recursive: true, verbatimSymlinks: true });
  checkPublicTypes(join(tree, 'static'));
  const config = JSON.parse(await readFile(join(tree, 'config.json'), 'utf8'));
  assert.equal(config.version, 3);
  const fn = join(tree, 'functions/mcp.func');
  assert.equal(JSON.parse(await readFile(join(fn, '.vc-config.json'), 'utf8')).handler, 'server.mjs');
  // The parked ChatGPT plugin (tools/chatgpt-plugin.mjs) has no OAuth function paths, board, art or consent files.
  const pluginLinks = ['authorize', 'consent.mjs', '.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'];
  for (const path of ['internal', ...(CHATGPT ? pluginLinks : [])]) assert.equal(await realpath(join(tree, `functions/${path}.func`)), await realpath(fn), `${path} is the one function`);
  if (!CHATGPT) {
    for (const path of pluginLinks) assert.equal(await exists(join(tree, `functions/${path}.func`)), undefined, `The parked tree has no ${path} function`);
    // A Muse build has the shared consent page.
    for (const file of [join(fn, 'board.html'), ...MUSE ? [] : [join(fn, 'consent.html'), join(fn, 'consent.mjs')], join(tree, 'static/plugin-art'), join(tree, 'static/.well-known/openai-apps-challenge')]) assert.equal(await exists(file), undefined, `The parked tree has no ${file.slice(tree.length + 1)}`);
    // The iOS app link file and the Muse challenge are not part of the ChatGPT plugin: a parked tree keeps them.
    assert(!config.routes.some(route => /plugin-art|well-known/.test(route.src) && !/\/muse\/mcp|apple-app-site-association|muse-challenge/.test(route.src)), 'The parked tree has no plugin art or challenge route');
  }
  const museRoutes = config.routes.filter(route => route.dest === '/mcp' && [...MUSE_PATHS, '/authorize', '/consent.mjs'].some(path => new RegExp(route.src).test(path)));
  assert.equal(museRoutes.length, MUSE ? MUSE_PATHS.length + (CHATGPT ? 0 : 2) : 0, MUSE ? 'The tree routes the Muse paths' : 'This tree has no Muse route');
  assert.equal(await exists(join(tree, 'functions/api.func')), undefined, 'No website API function');
  const apiRule = { src: '^/api(?:/.*)?$', dest: '/mcp' };
  // Routes after `handle: filesystem` apply only when no file or earlier route answers: the launch tree ends with its 404 page.
  // Only a route with a destination sends /api to a place: a header route (the staging noindex) does not.
  const filesystem = config.routes.findIndex(route => route.handle === 'filesystem');
  assert.deepEqual(config.routes.slice(0, filesystem < 0 ? undefined : filesystem).filter(route => route.dest && new RegExp(route.src).test('/api/games')), [apiRule]);
  for (const path of ['/api', '/api/', '/api/games', '/api/me/games']) assert(new RegExp(apiRule.src).test(path), path);
  for (const path of ['/apix', '/apiary', '/play', '/unrelated-path']) assert(!new RegExp(apiRule.src).test(path), path);
  for (const path of (await readdir(join(tree, 'functions'), { recursive: true })).filter(path => path.endsWith('.func'))) {
    assert.equal(await realpath(join(tree, 'functions', path)), await realpath(fn), `${path} is the one function`);
  }
  const runtimeDir = join(tree, 'static/character-runtime');
  if (await exists(runtimeDir)) for (const file of await readdir(runtimeDir, { recursive: true })) {
    const path = join(runtimeDir, file);
    if (!(await stat(path)).isFile()) continue;
    const contents = await readFile(path);
    assert(isCharacterRuntimePublic(`character-runtime/${file}`), `Only public runtime files: ${file}`);
    assert(!privateRuntimeData(contents, file.endsWith('.json')), `No private metadata in published runtime: ${file}`);
    if (file === 'manifest.json') validateManifest(JSON.parse(contents.toString('utf8')));
    validateRuntimeImage(contents, file);
    assert(!/(?:^|\/)provenance\/|(?:^|\/)sources\.json$/.test(file), `No provenance in published runtime: ${file}`);
  }
  // The index and the parts that the game loads hold the published manifest, and only it.
  if (await exists(join(runtimeDir, 'manifest.json'))) {
    const { index, files } = splitManifest(validateManifest(JSON.parse(await readFile(join(runtimeDir, 'manifest.json'), 'utf8'))));
    assert.equal(await readFile(join(runtimeDir, 'index.json'), 'utf8'), index, 'The runtime index is the published manifest');
    assert.deepEqual((await readdir(join(runtimeDir, 'parts'))).sort(), Object.keys(files).map(path => path.slice('parts/'.length)).sort(), 'One runtime part for each character and army');
    for (const [path, text] of Object.entries(files)) assert.equal(await readFile(join(runtimeDir, path), 'utf8'), text, `The runtime part is the published manifest: ${path}`);
  }
  const immutable = config.routes.find(route => route.src === '^/character-runtime/assets/[a-f0-9]{64}\\.webp$');
  assert.equal(config.routes.find(route => route.src === '^/audio/(?:armour|board)/[\\w-]+\\.wav$')?.headers?.['Content-Type'], 'audio/wav', 'The character and board sounds serve as audio/wav');
  assert.equal(config.routes.find(route => route.src === '^/audio/(?:foley|crowd|cast|music)/[\\w-]+\\.mp3$')?.headers?.['Content-Type'], 'audio/mpeg', 'The foley, crowd, voice and music files serve as audio/mpeg');
  assert.match(immutable?.headers?.['Cache-Control'] ?? '', /max-age=31536000.*immutable/);
  const worker = await readFile(join(tree, 'static/sw.js'), 'utf8');
  const version = /^const VERSION = '([a-f0-9]{12})';$/m.exec(worker)?.[1];
  assert(version, 'The worker has a built content version');
  assert.match(worker, /^const POLICY = 'public-build-v1';$/m);
  const workerList = name => {
    const matches = [...worker.matchAll(new RegExp(`^const ${name} = (\\[.*\\]);$`, 'gm'))];
    assert.equal(matches.length, 1, `One ${name} list`);
    const list = JSON.parse(matches[0][1]);
    assert(Array.isArray(list) && list.length > 0, `${name} is set`);
    assert.equal(new Set(list).size, list.length, `${name} has no duplicate`);
    return list;
  };
  assert(await exists(join(tree, 'static/solo-launch.json')), 'The build writes the launch marker');
  const home = 'next.html';
  const allowlist = workerList('ALLOWLIST'), precache = workerList('PRECACHE');
  assert(!allowlist.includes('muse-connector.html'), 'The public Muse page bypasses the service worker');
  assert.deepEqual(allowlist.slice(0, 2), ['./', 'index.html']);
  assert.deepEqual(precache, allowlist.filter(file => precache.includes(file)), 'The install list is an ordered subset of public files');
  // './' is next.html. The old page (index.html) stays public, but only a visit keeps it.
  assert(precache.includes('./') && allowlist.includes(home), 'The launch shell is offline');
  assert(!allowlist.some(file => file.startsWith('character-runtime/') && !isCharacterRuntimeStartup(file)), 'Optional runtime art stays out of the worker');
  if (await exists(join(runtimeDir, 'index.json'))) assert(precache.includes('character-runtime/index.json'), 'The character index is offline');
  const fixedPublicFiles = ['./', 'index.html',
    'next.html', 'browser-support.js', 'interface/stone-refined-light.webp', 'interface/king-down-logo.webp',
    'interface/reveal/hero-portrait.webp', 'interface/reveal/hero-square.webp', 'interface/reveal/hero-wide.webp',
    'interface/dusk.webp', 'interface/dusk-phone.webp', 'interface/title.svg', 'interface/pass.webp', 'interface/pass-small.webp',
    'interface/computer-king-1-96.webp', 'interface/computer-king-2-96.webp', 'interface/computer-king-3-96.webp',
  ];
  // The current sound bank and the enabled King films load only when the match calls for them.
  const matchMedia = new Set(['audio/pixel-v1.bin', ...FILMS.filter(([, , on]) => on)
    .map(([king, , , file]) => `ui/lands/kings/${file ? 'waiting/' + file : king + '/loom'}.pack`)]);
  let installBytes = 0;
  for (const file of allowlist) {
    assert(typeof file === 'string' && (fixedPublicFiles.includes(file) || matchMedia.has(file) || isCharacterRuntimeStartup(file) || /^(?:assets\/(?:[\w-]+\/)*[\w-]+\.(?:js|css|wasm|webp|png|svg|woff2)|ui\/[\w/-]+\.(?:webp|png|svg)|fonts\/[\w-]+\.woff2|icons\/[\w-]+\.png|audio\/(?:armour|board)\/[\w-]+\.wav|audio\/(?:foley|crowd|cast|music)\/[\w-]+\.mp3|manifest\.webmanifest)$/.test(file)), `Public build file: ${file}`);
    if (matchMedia.has(file)) assert(!precache.includes(file), `Match media loads on demand: ${file}`);
    assert(!file.startsWith('ui/workshop/') || !precache.includes(file), `Custom-piece art loads on first use: ${file}`);
    const info = await exists(join(tree, 'static', file === './' ? home : file));
    assert(info?.isFile(), `Offline file exists: ${file}`);
    if (precache.includes(file)) installBytes += info.size;
  }
  assert(installBytes < 5_000_000, `The offline install is below 5 MB: ${installBytes} bytes`);
  const index = await readFile(join(tree, 'static/index.html'), 'utf8');
  for (const [html, list] of [[index, allowlist], [await readFile(join(tree, 'static', home), 'utf8'), precache]]) {
    const entryFiles = [...html.matchAll(/(?:src|href)="(?:\.\/|\/)(assets\/[^"?]+)"/g)]
      .map(match => match[1]).filter(file => /\.(?:js|css)$/.test(file));
    assert(entryFiles.length > 0, 'The local page has a build entry');
    for (const file of entryFiles) assert(list.includes(file), `The local entry is offline: ${file}`);
  }
  const archive = (await readdir(ENGINES)).filter(file => file.endsWith('.mjs')).sort();
  assert.deepEqual((await readdir(join(fn, 'runtime/engines'))).sort(), archive);
  // Each archived fixture game continues on its own bundle in the compiled runtime.
  const { loadMatch } = await import(pathToFileURL(join(fn, 'runtime/index.mjs')).href);
  for (const file of archive) {
    const old = await loadMatch(await readFile(join(ENGINES, file.replace(/\.mjs$/, '.save.json')), 'utf8'));
    try { const { revision, legal } = await old.snapshot(); assert.equal((await old.apply({ id: 'vercel-check', expectedRevision: revision, lan: legal[0] })).revision, revision + 1); }
    finally { await old.close(); }
  }

  for (const id of [actor, guest]) {
    await pool.query('insert into auth.users(id) values($1)', [id]); actorCreated = true;
    await pool.query('update public.profiles set handle=$2 where id=$1', [id, `vercel-${id.slice(0,8)}`]);
  }
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { configurePlugin } = await import(pathToFileURL(join(fn, 'server.mjs')).href);
  const webEnv = { NODE_ENV: 'test', KINGDOWN_PLUGIN_ORIGIN: origin, KINGDOWN_PLUGIN_DATABASE_URL: connectionString, SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_vercelcheck', KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: clientId, KINGDOWN_INTERNAL_SECRET: secret };
  const pair = await generateKeyPair('ES256'), websiteKeys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'website', alg: 'ES256' }] });
  const sign = (claims = {}) => new SignJWT({ iss: `${webEnv.SUPABASE_URL}/auth/v1`, aud: 'authenticated', sub: actor, role: 'authenticated', is_anonymous: false, exp: Math.floor(Date.now() / 1000) + 300, ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'website' }).sign(pair.privateKey);
  const token = await sign();
  app = await configurePlugin(webEnv, { localDev: true });
  const served = new Set();
  server.on('request', async (req, res) => {
    try {
      const path = new URL(req.url, origin).pathname;
      const original = join(tree, 'static', path.endsWith('/') ? `${path}index.html` : path);
      const present = (await exists(original))?.isFile() || !!await exists(join(tree, 'functions', `${path}.func`));
      const { dest, headers, status } = siteRoute(config, path, present);
      for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
      const file = join(tree, 'static', dest.endsWith('/') ? `${dest}index.html` : dest);
      if (['GET', 'HEAD'].includes(req.method) && (await exists(file))?.isFile()) {
        if (status) res.statusCode = status;
        if (file.endsWith('.html') && !res.hasHeader('Content-Type')) res.setHeader('Content-Type', 'text/html');
        served.add(`static ${path.startsWith('/plugin-art/') ? '/plugin-art/*' : path}`);
        res.end(req.method === 'HEAD' ? undefined : await readFile(file));
        return;
      }
      // Vercel gives the function the original request path, also after a route.
      if (await exists(join(tree, 'functions', `${dest}.func`))) { served.add(`function ${path}`); await app.handler(req, res); return; }
      res.writeHead(404).end();
    } catch { if (!res.headersSent) res.writeHead(500); res.end(); }
  });

  const closedApi = [['GET', '/api/status'], ['POST', '/api/status'], ['GET', '/api'], ['GET', '/api/'], ['GET', '/api/me/games'], ['GET', `/api/games/${randomUUID()}?since=0`], ['GET', '/api/unknown'], ['POST', '/api/games'], ['POST', '/api/games/inert/commands'], ['OPTIONS', '/api/me/profile'], ['HEAD', '/api/me/games']];
  let queries = 0, connections = 0, closedCases = 0;
  const query = app.pool.query, connect = app.pool.connect;
  app.pool.query = function (...args) { queries++; return query.apply(this, args); };
  app.pool.connect = function (...args) { connections++; return connect.apply(this, args); };
  const assertClosure = async (response, method = 'GET') => {
    assert.equal(response.status, 404); assert.equal(response.headers.get('location'), null);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(method === 'HEAD' ? await response.text() : await response.json(), method === 'HEAD' ? '' : { code: 'NOT_FOUND', message: 'Not found' });
  };
  try {
    for (const [method, path] of closedApi) for (const headers of [{}, { Authorization: `Bearer ${token}`, 'X-Kingdown-Dev-Actor': actor }]) {
      await assertClosure(await fetch(origin + path, { method, headers, ...(!['GET', 'HEAD'].includes(method) && { body: '{broken' }), redirect: 'manual' }), method);
      closedCases++;
    }
    assert.equal(queries, 0); assert.equal(connections, 0);
  } finally { app.pool.query = query; app.pool.connect = connect; }

  for (const [path, status] of [['/', 200], ['/j', 200], ['/play', 200], ['/privacy.html', 200], ['/unrelated-path', 404]]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, status, path);
    for (const [name, value] of Object.entries({
      'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'x-frame-options': 'DENY',
    })) assert.equal(response.headers.get(name), value, `${path}: ${name}`);
    assert.match(response.headers.get('content-security-policy') ?? '', /script-src 'self' 'sha256-/);
    assert.equal(response.headers.get('content-security-policy-report-only'), null, path);
    await response.text();
  }
  // Each public page also answers without ".html" (a query stays), and the www host sends both addresses to the same
  // path on kingdown.dev. Vercel keeps the query on that redirect; a local server cannot show the host's part.
  // The test site has no www host: only its build holds staging.json, and that build has no such route.
  const www = config.routes.find(route => route.has), staging = !!await exists(join(tree, 'staging.json'));
  assert.equal(!!www, !staging, staging ? 'The staging tree has no host redirect' : 'The production tree redirects the www host');
  for (const page of CLEAN_PAGES) {
    const file = await readFile(join(tree, `static/${page}.html`), 'utf8');
    for (const query of ['', '?try=archer']) {
      const response = await fetch(`${origin}/${page}${query}`, { redirect: 'manual' });
      assert.equal(response.status, 200, `/${page}${query}`);
      assert.match(response.headers.get('content-security-policy') ?? '', /script-src 'self' 'sha256-/, `/${page}`);
      assert.equal(await response.text(), file, `/${page} is its page`);
    }
    if (www) for (const path of [`/${page}`, `/${page}.html`]) assert.equal(path.replace(new RegExp(www.src), www.headers.Location), `https://kingdown.dev${path}`, `www ${path}`);
  }
  const apiStatus = await fetch(origin + '/api/status');
  assert.equal(apiStatus.headers.get('x-frame-options'), null);
  assert.equal(apiStatus.headers.get('content-security-policy'), null);
  await apiStatus.text();
  for (const path of ['/', '/sw.js']) {
    const head = await fetch(origin + path, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
    assert.equal((await fetch(origin + path, { method: 'POST' })).status, 404);
  }
  assert((await (await fetch(origin)).text()).includes('<html'));
  // Google needs this public file to verify site ownership for Google sign-in.
  const googleVerification = 'googlea1baf648ae09b150.html';
  const publicPaths = ['/muse-connector.html', `/${googleVerification}`, ...allowlist.map(file => new URL(file, origin + '/').pathname)];
  for (const path of publicPaths) {
    const response = await fetch(origin + path, { redirect: 'manual' });
    assert.equal(response.status, 200, path);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(join(tree, 'static', path === '/' ? home : path)), path);
  }
  const musePage = await readFile('public/muse-connector.html');
  for (const query of ['', '?probe=1']) {
    const response = await fetch(origin + '/muse-connector.html' + query, { redirect: 'manual' });
    assert.equal(response.status, 200, 'The public Muse page serves as a static file');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), musePage);
    assert.equal((await fetch(origin + '/muse-connector.html' + query, { method: 'HEAD' })).status, 200);
  }
  const verification = await fetch(`${origin}/${googleVerification}`, { credentials: 'omit', redirect: 'manual' });
  assert.deepEqual({
    status: verification.status,
    location: verification.headers.get('location'),
    text: /^text\/(?:plain|html)(?:\s*;|$)/i.test(verification.headers.get('content-type') ?? ''),
    body: (await verification.text()).replace(/\r?\n$/, ''),
  }, { status: 200, location: null, text: true, body: `google-site-verification: ${googleVerification}` }, googleVerification);
  const challenge = '/.well-known/openai-apps-challenge';
  const challengeFile = join(tree, 'static', challenge);
  const hasChallenge = (await exists(challengeFile))?.isFile();
  if (hasChallenge) {
    const response = await fetch(origin + challenge, { redirect: 'manual' });
    assert.equal(response.status, 200, challenge);
    assert.match(response.headers.get('content-type') ?? '', /^text\/plain(?:\s*;|$)/i, challenge);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(challengeFile), challenge);
  }
  // The game that the API reads below: made through MCP with the plugin, else through the website API (enabled section).
  let game_id, lastCommand, art = [];
  if (CHATGPT) {
    let requestId = 0;
    const tool = async (name, args) => {
      const response = await fetch(`${origin}/mcp`, { method: 'POST', headers: { 'X-Kingdown-Dev-Actor': actor, 'Content-Type': 'application/json', Accept: 'application/json,text/event-stream', 'MCP-Protocol-Version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method: 'tools/call', params: { name, arguments: args } }) });
      assert.equal(response.status, 200); return JSON.parse(await response.text()).result;
    };
    // The board names each art file of the static tree, and Vercel serves it with long cache and CORS headers.
    art = (await readdir(join(tree, 'static/plugin-art'))).sort();
    for (const type of ['webp', 'png', 'svg', 'woff2']) assert(art.some(file => file.endsWith(`.${type}`)), `The tree has ${type} art`);
    assert.deepEqual([...new Set((await readFile(join(fn, 'board.html'), 'utf8')).match(/(?<=https:\/\/kingdown-art\.invalid\/plugin-art\/)[\w-]+\.(?:webp|png|svg|woff2|mjs)/g))].sort(), art);
    for (const file of art) {
      const response = await fetch(`${origin}/plugin-art/${file}`);
      assert.equal(response.status, 200, file); assert.equal(response.headers.get('content-type'), { webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', mjs: 'text/javascript' }[file.split('.').at(-1)]); assert.equal(response.headers.get('access-control-allow-origin'), '*'); assert.match(response.headers.get('cache-control'), /max-age=31536000.*immutable/);
    }
    const open = await tool('kingdown_open', {}); assert(!open.isError);
    assert.equal(open.structuredContent.screen, 'home'); assert.equal(open._meta.view, undefined);
    let created = await tool('kingdown_create', { kind: 'solo' }); assert(!created.isError);
    if (created._meta.view.status === 'setup') {
      const v = created._meta.view;
      created = await tool('kingdown_choose', { game_id: v.game_id, command_id: 'vercel-ready', expected_revision: v.revision, ...v.choices[v.seat], ready: true });
      assert(!created.isError);
    }
    ({ game_id } = created._meta.view);
    const { legal, revision } = created._meta.view;
    const moved = await tool('kingdown_move', { game_id, command_id: 'vercel-first', expected_revision: revision, lan: legal.find(lan => !lan.includes('!')) });
    assert(!moved.isError); assert.equal(moved._meta.view.revision, revision + 1);
    lastCommand = moved._meta.view.last_commands.at(-1);
    const authorize = await fetch(`${origin}/authorize?authorization_id=${randomUUID()}`);
    assert.equal(authorize.status, 200); assert.match(authorize.headers.get('content-type'), /^text\/html/);
    assert((await authorize.text()).includes(clientId)); assert.match(authorize.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const script = await fetch(`${origin}/consent.mjs`); assert.equal(script.status, 200); assert.match(script.headers.get('content-type'), /^text\/javascript/);
    for (const [path, status] of [['/.well-known/oauth-protected-resource', 404], ['/.well-known/oauth-protected-resource/mcp', 404]]) {
      const response = await fetch(origin + path);
      assert.equal(response.status, status, path); assert.match(response.headers.get('content-type'), /^application\/json/, `${path} reaches the function`);
    }
  }
  // Parked: no path of a connector that is off reaches a page or an MCP handler. /mcp reaches the function, which answers 404.
  // The launch tree answers the other parked paths with its static 404 page.
  const museStatus = (await fetch(`${origin}/muse/mcp`)).status;
  assert([404, 405].includes(museStatus), 'Muse is parked or serves MCP');
  const serveMuse = museStatus === 405;
  for (const path of [...CHATGPT ? [] : [...PARKED_PATHS.filter(path => !serveMuse || !['/authorize', '/consent.mjs'].includes(path)), '/plugin-art/scroll-0123abcd.webp'], ...serveMuse ? [] : MUSE_PATHS]) for (const method of ['GET', 'POST']) {
    const response = await fetch(origin + path, { method, redirect: 'manual', headers: { 'X-Kingdown-Dev-Actor': actor, 'Content-Type': 'application/json', Accept: 'application/json,text/event-stream' }, ...(method === 'POST' && { body: '{}' }) });
    assert.equal(response.status, 404, `${method} ${path}`); assert.equal(response.headers.get('location'), null, path);
  }
  if (serveMuse) {
    await app.pool.end();
    app = await configurePlugin(webEnv, { localDev: true, muse: false });
    assert.equal(app.muse, false);
    for (const path of MUSE_PATHS) for (const method of ['GET', 'POST']) {
      const response = await fetch(origin + path, { method, ...(method === 'POST' && { body: '{}' }) });
      assert.equal(response.status, 404, `Muse off: ${method} ${path}`);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    await app.pool.end();
    app = await configurePlugin(webEnv, { localDev: true });
    // The Muse endpoint lists its tools for a local persona, and the consent page serves.
    const list = await fetch(`${origin}/muse/mcp`, { method: 'POST', headers: { 'X-Kingdown-Dev-Actor': actor, 'Content-Type': 'application/json', Accept: 'application/json,text/event-stream', 'MCP-Protocol-Version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
    assert.equal(list.status, 200, 'POST /muse/mcp');
    // A 2025-era request may get its one reply as an event stream.
    const reply = await list.text();
    assert.deepEqual(JSON.parse(reply.startsWith('event:') ? reply.split('\n').find(line => line.startsWith('data:')).slice(5) : reply).result.tools.map(tool => tool.name).sort(), ['kingdown_end', 'kingdown_explain', 'kingdown_games', 'kingdown_move', 'kingdown_new_game', 'kingdown_view']);
    const authorize = await fetch(`${origin}/authorize?authorization_id=${randomUUID()}`);
    assert.equal(authorize.status, 200); assert.match(authorize.headers.get('content-type'), /^text\/html/);
    assert((await authorize.text()).includes(clientId)); assert.match(authorize.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const script = await fetch(`${origin}/consent.mjs`); assert.equal(script.status, 200); assert.match(script.headers.get('content-type'), /^text\/javascript/);
    const metadata = await fetch(origin + MUSE_PATHS[1]);
    assert.equal(metadata.status, 404, 'Local personas have no OAuth metadata'); assert.match(metadata.headers.get('content-type'), /^application\/json/, 'The Muse metadata path reaches the function');
  }
  {
    const response = await fetch(origin + '/internal/sweep');
    assert.equal(response.status, 403, '/internal/sweep'); assert.match(response.headers.get('content-type'), /^application\/json/, '/internal/sweep reaches the function');
  }

  for (const path of ['/api', '/api/games', '/api/me/games']) {
    await assertClosure(await fetch(origin + path));
    await assertClosure(await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'random', speed: 'live', setup: { fen: '7k/8/8/8/8/8/8/K7 w - - 0 1' } }) }));
  }
  const accountPaths = ['/play', '/play/', '/play/profile', '/play/settings', '/g/test-id', '/j', '/j/'];
  for (const path of accountPaths) for (const query of ['', '?probe=1']) {
    const response = await fetch(origin + path + query, { redirect: 'manual' });
    assert.equal(response.status, 200, path + query);
    assert.equal(response.headers.get('location'), null, path + query);
    // The launch build answers /j with the page that hands the invite to the new page.
    assert.equal(await response.text(), /^\/j\/?$/.test(path) ? await readFile(join(tree, 'static/join.html'), 'utf8') : index, `${path + query} serves only the browser entry`);
    const head = await fetch(origin + path + query, { method: 'HEAD', redirect: 'manual' });
    assert.equal(head.status, 200, `HEAD ${path + query}`); assert.equal(await head.text(), '');
    assert.equal((await fetch(origin + path + query, { method: 'POST', redirect: 'manual' })).status, 404, `POST ${path + query}`);
  }
  const closedPaths = ['/play.html', '/j/inert-token', '/unrelated-path'];
  for (const path of [...closedPaths, '/api', '/api/games', '/api/me/games']) for (const query of ['', '?probe=1']) {
    const response = await fetch(origin + path + query, { redirect: 'manual' });
    assert.equal(response.status, 404, path + query);
    assert.equal(response.headers.get('location'), null, path + query);
    if (path.startsWith('/api')) await assertClosure(response);
  }

  // /internal runs a job only with the secret; the removed email job has no endpoint.
  const job = (path, key) => fetch(origin + path, { method: 'POST', headers: key ? { 'X-Kingdown-Internal': key } : {} });
  assert.equal((await job('/internal/tick')).status, 403); assert.equal((await job('/internal/tick', `${secret}x`)).status, 403);
  const tick = await job('/internal/tick', secret); assert.equal(tick.status, 200); assert.equal(typeof (await tick.json()).ended, 'number');
  const outbox = await job('/internal/outbox', secret); assert.equal(outbox.status, 404);
  assert.deepEqual(await outbox.json(), { code: 'NOT_FOUND', message: 'Not found' });
  const unknownJob = await job('/internal/unknown', secret); assert.equal(unknownJob.status, 404);
  const pluginServed = [...CHATGPT ? ['function /.well-known/oauth-protected-resource', 'function /.well-known/oauth-protected-resource/mcp', 'function /authorize', 'function /consent.mjs', 'static /plugin-art/*'] : [], ...MUSE ? [...MUSE_PATHS, '/authorize', '/consent.mjs'].map(path => `function ${path}`) : []];
  assert.deepEqual([...served].sort(), [...new Set([...pluginServed, 'function /internal/outbox', 'function /internal/sweep', 'function /internal/tick', 'function /internal/unknown', 'function /mcp', 'function /api/games', ...closedApi.map(([, path]) => `function ${new URL(path, origin).pathname}`), 'static /', 'static /privacy.html', 'static /sw.js', ...accountPaths.map(path => `static ${path}`), ...publicPaths.map(path => `static ${path}`), ...closedPaths.map(path => `static ${path}`), ...CLEAN_PAGES.map(page => `static /${page}`), ...!MUSE ? MUSE_PATHS.map(path => `static ${path}`) : [], ...!CHATGPT ? ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/openai-apps-challenge', '/plugin-art/*'].map(path => `static ${path}`) : [], ...(hasChallenge ? [`static ${challenge}`] : [])])].sort(), 'Closed/default served paths');

  await app.pool.end(); app = undefined;
  savedAccountAccess = (await pool.query('select enabled from public.web_account_access where singleton=true')).rows[0]?.enabled;
  assert.equal(typeof savedAccountAccess, 'boolean');
  await pool.query('update public.web_account_access set enabled=false where singleton=true');
  app = await configurePlugin(webEnv, { localDev: true, websiteKeys });
  const off = await fetch(`${origin}/api/me/profile`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(off.status, 503); assert.match(off.headers.get('content-type'), /^application\/json/);
  assert.equal(off.headers.get('cache-control'), 'no-store'); assert.equal(off.headers.get('retry-after'), '5');
  assert.deepEqual(await off.json(), { code: 'UNAVAILABLE', message: 'Account play is temporarily unavailable. Try again or play on this device.' });
  const offStatus = await fetch(`${origin}/api/status`);
  assert.equal(offStatus.status, 200); assert.equal(offStatus.headers.get('cache-control'), 'no-store'); assert.equal(offStatus.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(await offStatus.json(), { account_access: 'closed', valid_for_ms: 0 });
  const museStatusResponse = await fetch(`${origin}/api/status?muse=1`);
  assert.equal(museStatusResponse.status, 200); assert.equal(museStatusResponse.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await museStatusResponse.json(), { account_access: 'closed', valid_for_ms: 0, muse: app.muse });
  await app.pool.end(); app = undefined;
  await pool.query('update public.web_account_access set enabled=true where singleton=true');
  if (!CHATGPT) {
    // Two browser sessions play the friend game. Solo work stays on the device.
    const guestToken = await sign({ sub: guest });
    app = await configurePlugin(webEnv, { localDev: true, websiteKeys, websiteCurrentUser: async (bearer, user) => { assert([token, guestToken].includes(bearer)); assert([actor, guest].includes(user)); } });
    const web = async (path, body, status = 200, bearer = token) => {
      const response = await fetch(origin + path, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
      const value = await response.json(); assert.equal(response.status, status, `${path}: ${JSON.stringify(value)}`); return value;
    };
    const options = { fairy: true, pool: ['R', 'A', 'G', 'Q', 'M', 'S', 'O'], arrangement: false, classic: false, cards: false, cardPool: [], kingPowers: false };
    assert.equal((await web('/api/games', { kind: 'solo', command_id: randomUUID() }, 403)).code, 'NOT_ALLOWED');
    const created = await web('/api/games', { kind: 'friend', options, colour: 'white', command_id: randomUUID() }, 201);
    game_id = created.view.game_id;
    await web('/api/invites/redeem', { token: created.invite.token }, 200, guestToken);
    const initial = await web(`/api/games/${game_id}`);
    assert.equal((await web(`/api/games/${game_id}/commands`, { command_id: 'vercel-cpu', expected_revision: initial.revision, action: { type: 'computer' } }, 403)).code, 'NOT_ALLOWED');
    const moved = await web(`/api/games/${game_id}/commands`, { command_id: 'vercel-first', expected_revision: initial.revision, action: { type: 'turn', actions: [initial.legal.find(lan => !lan.includes('!'))] } });
    assert.equal(moved.revision, initial.revision + 1);
    lastCommand = moved.view.last_commands.at(-1);
    await app.pool.end(); app = undefined;
  }
  const currentUserRequests = [];
  app = await configurePlugin(webEnv, { localDev: true, websiteKeys, websiteCurrentUser: async (bearer, user) => {
    currentUserRequests.push([bearer, user]);
    throw new Error('The local provider probe refuses the current session');
  } });
  served.clear();
  let enabledCases = 0;
  const checkApi = response => {
    enabledCases++;
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('location'), null);
    return response;
  };
  const api = (path, init) => fetch(origin + path, { redirect: 'manual', ...init }).then(checkApi);
  const signed = { Authorization: `Bearer ${token}` };
  // One compiled getter supplies both routes. SQL changes need no rebuild or handler restart.
  const originalQuery = app.pool.query;
  let switchQueries = 0;
  app.pool.query = function (...args) { if (String(args[0]).includes('from public.web_account_access')) switchQueries++; return originalQuery.apply(this, args); };
  const effects = [];
  try {
    const schema = await app.pool.query('select singleton, enabled from public.web_account_access where singleton=true');
    assert.deepEqual(schema.rows, [{ singleton: true, enabled: true }], 'Required web schema/grant probe');
    switchQueries = 0;
    for (const enabled of [false, true]) {
      const requestStart = performance.now(), held = await api('/api/status');
      const previous = await held.clone().json();
      assert.equal(previous.account_access, enabled ? 'closed' : 'open');
      const reads = switchQueries;
      assert.equal((await api('/api/me/profile', { headers: signed })).status, enabled ? 503 : 200);
      assert(switchQueries === reads || switchQueries === reads + 1 && performance.now() >= requestStart + previous.valid_for_ms, 'Status and private reads share the proof until its deadline');
      const changed = performance.now();
      await pool.query('update public.web_account_access set enabled=$1 where singleton=true', [enabled]);
      // Expire every proof admitted before the SQL change, including a refresh between requests.
      const deadline = performance.now() + 5000;
      await new Promise(done => setTimeout(done, Math.max(0, deadline - performance.now()) + 2));
      const beforeRefresh = switchQueries;
      const direct = await api('/api/me/profile', { headers: signed });
      assert.equal(switchQueries, beforeRefresh + 1, 'An expired direct proof refreshes once');
      assert.equal(direct.status, enabled ? 200 : 503);
      const current = await api('/api/status'); assert.equal(current.status, 200);
      const next = await current.json(); assert.equal(next.account_access, enabled ? 'open' : 'closed');
      if (!enabled) {
        assert.deepEqual(next, { account_access: 'closed', valid_for_ms: 0 });
        assert.deepEqual(await held.json(), previous, 'The old open response can arrive after direct closure');
        assert(performance.now() >= requestStart + previous.valid_for_ms, 'A held open status cannot renew its lease');
      }
      assert.equal(switchQueries, beforeRefresh + 2, 'Public status reads a fresh database proof');
      effects.push({ enabled, observed_ms: Math.round(performance.now() - changed) });
    }
  } finally { app.pool.query = originalQuery; }
  const status = await api('/api/status'); assert.equal(status.status, 200); assert.equal(status.headers.get('referrer-policy'), 'no-referrer');
  const lease = await status.json(); assert.equal(lease.account_access, 'open');
  assert(Number.isInteger(lease.valid_for_ms) && lease.valid_for_ms > 0 && lease.valid_for_ms <= 5000);
  for (const [headers, status] of [[{}, 401], [{ 'X-Kingdown-Dev-Actor': actor }, 401], [{ Authorization: `Bearer ${await sign({ exp: Math.floor(Date.now() / 1000) - 60 })}` }, 401], [{ Authorization: `Bearer ${await sign({ aud: `${origin}/mcp`, client_id: clientId })}` }, 401], [signed, 200]]) {
    const response = await api('/api/me/profile', { headers });
    assert.equal(response.status, status);
    if (status === 401) { assert.equal(response.headers.get('www-authenticate'), 'Bearer'); assert.equal((await response.json()).code, 'UNAUTHENTICATED'); }
    else assert.equal((await response.json()).user_id, actor);
  }
  for (const headers of [{ Origin: 'https://foreign.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const response = await api('/api/me/profile', { headers: { ...signed, ...headers } });
    assert.equal(response.status, 403); assert.equal(response.headers.get('access-control-allow-origin'), null); assert.equal((await response.json()).code, 'FORBIDDEN');
  }
  const raw = (path, headers, chunks = []) => new Promise((done, reject) => {
    const req = request(origin + path, { method: chunks.length ? 'POST' : 'GET', headers }, res => {
      const body = []; res.on('data', part => body.push(part)); res.on('error', reject);
      res.on('end', () => done(new Response(Buffer.concat(body), { status: res.statusCode, headers: res.headers })));
    });
    req.on('error', reject); for (const chunk of chunks) req.write(chunk); req.end();
  }).then(checkApi);
  const foreignHost = await raw('/api/me/profile', { ...signed, Host: 'foreign.example' });
  assert.equal(foreignHost.status, 403); assert.equal(foreignHost.headers.get('access-control-allow-origin'), null); assert.equal((await foreignHost.json()).code, 'FORBIDDEN');
  const wrongMethod = await api('/api/me/games', { method: 'POST', headers: signed });
  assert.equal(wrongMethod.status, 405); assert.equal(wrongMethod.headers.get('allow'), 'GET'); assert.equal((await wrongMethod.json()).code, 'NOT_ALLOWED');
  for (const path of ['/api', '/api/', '/api/unknown?probe=1']) await assertClosure(await api(path));
  const fullResponse = await api(`/api/games/${game_id}`, { headers: signed }); assert.equal(fullResponse.status, 200); const full = await fullResponse.json();
  const sinceResponse = await api(`/api/games/${game_id}?since=0`, { headers: signed }); assert.equal(sinceResponse.status, 200); const since = await sinceResponse.json();
  assert.equal(full.game_id, game_id); assert(full.rules); assert.equal(since.game_id, game_id); assert.equal(since.rules, undefined); assert.equal(since.revision, full.revision); assert.deepEqual(since.last_commands.at(-1), lastCommand);
  const invalidSince = await api(`/api/games/${game_id}?since=-1`, { headers: signed });
  assert.equal(invalidSince.status, 400); assert.equal((await invalidSince.json()).code, 'INVALID_INPUT');
  const gameRows = () => pool.query('select to_jsonb(g) as game from public.games g where exists(select from public.game_players p where p.game_id=g.id and p.user_id=$1) order by g.id', [actor]);
  const before = (await gameRows()).rows;
  const assertProviderRefusal = async response => {
    assert.equal(response.status, 503); assert.equal(response.headers.get('retry-after'), '5');
    assert.deepEqual(await response.json(), { code: 'UNAVAILABLE', message: 'Sign-in verification is temporarily unavailable. Retry.' });
  };
  // The token first, then the body with its limits, then the provider session: a body that cannot be read costs no provider call.
  const assertInputRefusal = async (response, status, message) => { assert.equal(response.status, status); assert.deepEqual(await response.json(), { code: 'INVALID_INPUT', message }); };
  const post = (headers, body) => api('/api/games', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body });
  const unsigned = await post({}, '{broken'); assert.equal(unsigned.status, 401); assert.equal((await unsigned.json()).code, 'UNAUTHENTICATED');
  await assertInputRefusal(await post(signed, '{broken'), 400, 'Malformed JSON');
  const large = 'x'.repeat(32 * 1024);
  for (const headers of [{ 'Content-Length': String(Buffer.byteLength(large)) }, { 'Transfer-Encoding': 'chunked' }]) {
    const response = await raw('/api/games', { ...signed, 'Content-Type': 'application/json', ...headers }, [large.slice(0, 8192), large.slice(8192)]);
    await assertInputRefusal(response, 413, 'Request body too large');
  }
  assert.deepEqual(currentUserRequests, [], 'A body that cannot be read costs no provider call');
  for (const body of ['{}', JSON.stringify({ kind: 'solo' })]) await assertProviderRefusal(await post(signed, body));
  assert.deepEqual(currentUserRequests, [[token, actor], [token, actor]], 'Every signed write checks the current provider session before its work');
  assert.deepEqual((await gameRows()).rows, before, 'Provider-refused writes have no game effect');
  assert.deepEqual([...served].sort(), ['/api', '/api/', '/api/games', `/api/games/${game_id}`, '/api/me/games', '/api/me/profile', '/api/status', '/api/unknown'].map(path => `function ${path}`).sort(), 'Enabled/test served paths');
  console.log(`Same-switch compiled status/direct effects: ${JSON.stringify(effects)}`);
  console.log(`Site tree: worker ${version} / public-build-v1, ${precache.length} offline URLs, ${accountPaths.length} browser entry routes, ${closedPaths.length} closed legacy/unknown paths, ${CHATGPT ? `${art.length} board art files, MCP open and move, OAuth` : 'ChatGPT plugin parked (plugin paths 404), website API game and move'}${serveMuse ? ', Muse connector (six tools, consent page)' : ', Muse paths 404'}, ${closedCases} closed/default API probes with zero pool calls, off-switch closure, ${enabledCases} enabled/test API probes with 2 current-provider refusals, internal jobs and ${archive.length} archived engine(s) passed`);
} finally {
  try {
    if (savedAccountAccess !== undefined) {
      await pool.query('update public.web_account_access set enabled=$1 where singleton=true', [savedAccountAccess]);
      assert.equal((await pool.query('select enabled from public.web_account_access where singleton=true')).rows[0]?.enabled, savedAccountAccess, 'Restore account switch');
    }
  } finally {
    server.closeAllConnections(); await new Promise(done => server.close(done));
    await app?.pool.end();
    if (actorCreated) {
      await pool.query('delete from public.games g where exists(select from public.game_players p where p.game_id=g.id and p.user_id=any($1::uuid[]))', [[actor, guest]]);
      await pool.query('delete from auth.users where id=any($1::uuid[])', [[actor, guest]]);
    }
    await pool.end();
    await rm(tree, { recursive: true, force: true });
  }
}
