/** guest-link (docs/specs/guest-friend-links): a friend opens an open invite link, plays with no account, then keeps the
 * seat with an account. Real emitted website and compiled server on the disposable test database. A loopback account
 * server answers the provider sign-in (a controlled WebKit page cannot use Playwright routes as its auth server).
 * No provider, production or other external request. Runs at 390x844 and 1280x800 on the browser in PLAYABLE_BROWSER. */
import { LOOK_BACK } from './lib/screen-names.mjs';
import { nameTag } from './lib/name-tag.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import pg from 'pg';
import { register } from 'tsx/esm/api';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { testDatabase } from './plugin-db-config.mjs';
import { buildPluginServer } from './plugin-server-build.mjs';
import { serveSite } from './web-online-check.mjs';
import { assertNoErrors, env, launch, sheetRests, shot, STEP, trapErrors } from './lib/checks.mjs';

const unregister = register();
const connectionString = process.env.PLUGIN_TEST_DATABASE_URL;
testDatabase(connectionString);
// Another branch can change the shared test schema before this check gets its slot.
execFileSync(process.execPath, [fileURLToPath(new URL('./plugin-db/bootstrap-test.mjs', import.meta.url))], { timeout: 60_000 });
const issuerOrigin = 'https://web-proof.supabase.co';
const work = await mkdtemp(join(tmpdir(), 'kingdown-guest-link-'));
// Each journey has its own sender A and keeper C; the last actor sends the link of the switch-off landing.
const VIEWPORTS = [{ name: 'phone', width: 390, height: 844, touch: true, claim: 'provider' }, { name: 'desktop', width: 1280, height: 800, touch: false, claim: 'stored' }];
const actors = Array.from({ length: VIEWPORTS.length * 2 + 1 }, () => randomUUID());
const OFF_SENDER = actors.length - 1;
// Classic pieces with no powers, no cards and no arrangement: both seats are ready at the join, so play starts at once.
const CLASSIC = { fairy: false, pool: [], arrangement: false, classic: true, cards: false, cardPool: [], kingPowers: false };
const SEAT_STORE = 'kingdown.guest-seat.v1';
const FUNNEL_STEPS = ['challenge_made', 'land', 'guest_made', 'first_move', 'guest_upgraded'];
const pool = new pg.Pool({ connectionString, max: 1 });
let app, server, accountServer, browser, savedAccess, savedGuest;
// A wait made before its click is marked handled, so a fault before the reply is reported, not the closed wait.
const failures = [], requests = [], seatKeys = new Set(), proof = [];
let accountFor = -1, lastPage;
const unexpectedAuth = [];
try {
  // The account project: a loopback server that answers the PKCE sign-in with the session of `accountFor`.
  let sessionOf;
  accountServer = createServer((req, res) => { void (async () => {
    const url = new URL(req.url, 'http://fixture');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, apikey, x-client-info, content-type, prefer, accept-profile, content-profile, x-supabase-api-version');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    let body = ''; for await (const part of req) body += part;
    const json = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (url.pathname === '/auth/v1/settings') return json({ external: { google: true, github: true } });
    if (url.pathname === '/auth/v1/authorize') {
      const target = new URL(url.searchParams.get('redirect_to'));
      target.searchParams.set('code', 'local-proof-code');
      res.writeHead(302, { Location: target.href }).end(); return;
    }
    if (url.pathname === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type'), input = JSON.parse(body || '{}');
      if (grant === 'pkce' && input.auth_code === 'local-proof-code' && input.code_verifier && accountFor >= 0) return json(sessionOf(accountFor));
      unexpectedAuth.push(`token ${grant}`); return json({ error: 'invalid_grant' }, 400);
    }
    if (url.pathname === '/auth/v1/logout') { res.writeHead(204).end(); return; }
    if (url.pathname.startsWith('/rest/v1/')) return json(req.method === 'GET' ? [] : body ? JSON.parse(body) : {});
    unexpectedAuth.push(`${req.method} ${url.pathname}`); res.writeHead(404).end();
  })().catch(() => res.destroy()); });
  accountServer.listen(0, '127.0.0.1'); await once(accountServer, 'listening');
  const accountOrigin = `http://127.0.0.1:${accountServer.address().port}`;
  await build({ logLevel: 'warn', plugins: [{ name: 'guest-loopback-auth', enforce: 'pre', transform(code, id) {
    if (id !== resolve('src/account/public-config.ts')) return;
    // Keep the config check; connect the real SDK to the loopback account server after it passes.
    const result = 'return { url: url.origin, publishableKey };';
    assert(code.includes(result));
    return code.replace(result, `return { url: ${JSON.stringify(accountOrigin)}, publishableKey };`);
  } }], define: {
    'import.meta.env.VITE_KINGDOWN_STAGE': JSON.stringify(''),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(issuerOrigin),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('sb_publishable_local_test'),
  }, build: { outDir: join(work, 'site'), emptyOutDir: true } });
  // The MCP tools set the handles, so the tree keeps the parked plugin.
  const root = await buildPluginServer(join(work, 'combined'), { site: join(work, 'site'), chatgpt: true, connectOrigins: [accountOrigin] });
  process.env.NODE_ENV = 'test';
  const config = JSON.parse(await readFile(join(root, 'config.json'), 'utf8'));
  const { configurePlugin } = await import(pathToFileURL(join(root, 'functions/mcp.func/server.mjs')).href);
  await pool.query('insert into auth.users(id) select unnest($1::uuid[])', [actors]);
  savedAccess = (await pool.query('select enabled from public.web_account_access where singleton=true')).rows[0].enabled;
  savedGuest = (await pool.query('select join_enabled, counts_enabled from public.guest_access where singleton')).rows[0];
  assert(savedGuest, 'The test database has the guest_access row (migration 0028)');
  await pool.query('update public.web_account_access set enabled=true where singleton=true');
  const guestSwitches = (join, counts) => pool.query('update public.guest_access set join_enabled=$1, counts_enabled=$2 where singleton', [join, counts]);
  await guestSwitches(false, false);
  server = createServer((req, res) => { void serveSite({ root, config, handler: app.handler }, req, res).catch(() => res.destroy()); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  // WebKit reports a site load that a navigation or a reload cancels as a page error ("due to access control checks"):
  // a game read, a sound file (src/render/sfx.ts catches it) or the offline worker update. Only loads of this site pass;
  // a refused load of another origin (the account server) still fails the check.
  const CANCELLED = [{ pattern: new RegExp(`(?:^|/)${origin.replace(/^https?:\/\//, '').replace(/\./g, '\\.')}/\\S* due to access control checks\\.$`), reason: 'WebKit logs a site load that a navigation cancels' }];
  const pair = await generateKeyPair('ES256');
  const websiteKeys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'local-web', alg: 'ES256' }] });
  const tokens = await Promise.all(actors.map(sub => new SignJWT({ sub, iss: issuerOrigin + '/auth/v1', aud: 'authenticated', role: 'authenticated', is_anonymous: false })
    .setProtectedHeader({ alg: 'ES256', kid: 'local-web' }).setExpirationTime('15m').sign(pair.privateKey)));
  sessionOf = i => ({ access_token: tokens[i], refresh_token: 'local-test-refresh', token_type: 'bearer', expires_in: 900, expires_at: Math.floor(Date.now() / 1000) + 900,
    user: { id: actors[i], aud: 'authenticated', role: 'authenticated', email: 'browser@example.invalid', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: new Date().toISOString() } });
  app = await configurePlugin({ NODE_ENV: 'test', KINGDOWN_PLUGIN_ORIGIN: origin, KINGDOWN_PLUGIN_DATABASE_URL: connectionString,
    KINGDOWN_INTERNAL_SECRET: randomUUID(), SUPABASE_URL: issuerOrigin, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_test', KINGDOWN_PLUGIN_OAUTH_CLIENT_IDS: randomUUID() },
  { localDev: true, websiteKeys, websiteCurrentUser: async (token, actor) => { assert.equal(tokens[actors.indexOf(actor)], token); } });
  let rpcId = 0;
  async function tool(i, name, args = {}) {
    const response = await fetch(origin + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json,text/event-stream', 'X-Kingdown-Dev-Actor': actors[i], 'MCP-Protocol-Version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }) });
    assert.equal(response.status, 200);
    const { result, error } = await response.json(); assert(!error, `${name}: RPC error`); assert(!result.isError, `${name}: ${JSON.stringify(result)}`); return result;
  }
  /** One HTTP call with the account bearer of actor `i`, or with a guest seat key (`{ seat }`). */
  async function http(who, path, body, status = 200) {
    const headers = { 'Content-Type': 'application/json', ...typeof who === 'number' ? { Authorization: `Bearer ${tokens[who]}` } : { 'X-Kingdown-Seat': who.seat } };
    const response = await fetch(origin + path, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text(), value = text ? JSON.parse(text) : null;
    assert.equal(response.status, status, `${path}: ${response.status} ${text.slice(0, 200)}`); return value;
  }
  const link = async i => {
    const made = await http(i, '/api/games', { kind: 'friend', colour: 'white', options: CLASSIC, command_id: randomUUID() }, 201);
    assert.match(made.invite.token, /^[A-Za-z0-9_-]{43}$/, 'An open link carries its 43-character key');
    assert.equal(made.invite.url, `${origin}/j#${made.invite.token}`);
    return { id: made.view.game_id, token: made.invite.token, url: made.invite.url };
  };
  /** A's turn through the HTTP API: a plain move from the server's legal list. */
  async function accountMove(i, gameId) {
    const view = await http(i, `/api/games/${gameId}`);
    assert.equal(view.turn, view.seat, 'The account seat moves now');
    const lan = view.legal.find(move => /^[a-h][1-8]-[a-h][1-8]$/.test(move)); assert(lan, 'A plain legal move');
    await http(i, `/api/games/${gameId}/commands`, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'turn', actions: [lan] } });
  }
  const squareIndex = sq => (sq.charCodeAt(1) - 49) * 8 + sq.charCodeAt(0) - 97;
  /** The page's turn through the board: two square taps and Send. `reader` reads the seat's legal list from the server. */
  async function boardMove(page, gameId, reader) {
    await page.locator('.play-game[data-state="ready"]').waitFor();
    const view = await reader();
    assert.equal(view.turn, view.seat, 'The page seat moves now');
    const lan = view.legal.find(move => /^[a-h][1-8]-[a-h][1-8]$/.test(move)); assert(lan, 'A plain legal move');
    const [from, to] = lan.split('-');
    // On a restored phone the renderer can refit its camera without a window
    // resize. The tap targets and the artwork must agree on both outer files.
    const alignment = diagnostic => {
      const host = document.querySelector('.play-board-host');
      const cells = [...document.querySelectorAll('.play-grid .play-square')], paper = window.__kdPaperBoard;
      const info = { viewport: [innerWidth, innerHeight], engine: host?.dataset.engine, host: !!host, cells: cells.length,
        projected: document.querySelector('.play-grid')?.hasAttribute('data-projected'), probe: !!paper };
      if (info.engine !== 'papercraft') return diagnostic || host ? info : false;
      if (!paper || cells.length !== 64) return diagnostic ? info : false;
      const deltas = cells.map(cell => {
        const square = Number(cell.dataset.square), r = cell.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const live = paper.screenOf(square);
        const delta = { square, dx: x - live.x, dy: y - live.y };
        if (diagnostic) {
          // Compare with the resting camera too, so a moving board and a stale grid look different in the log.
          const rest = paper.screenOf(square, 0, undefined, true);
          return { ...delta, restDx: x - rest.x, restDy: y - rest.y };
        }
        return delta;
      });
      const maxDx = Math.max(...deltas.map(d => Math.abs(d.dx))), maxDy = Math.max(...deltas.map(d => Math.abs(d.dy)));
      // Still strictly under one CSS pixel on BOTH axes for ALL 64 live centres. Resting deltas never pass the gate.
      if (diagnostic) return { ...info, maxDx, maxDy, deltas };
      return maxDx < 1 && maxDy < 1 && { ...info, maxDx, maxDy };
    };
    try {
      const aligned = await page.waitForFunction(alignment, false, { timeout: 3000 * STEP });
      console.log('Guest board alignment (CSS px)', await aligned.jsonValue());
      await aligned.dispose();
    } catch (error) {
      console.error('Guest board after timeout (CSS px)', JSON.stringify(await page.evaluate(alignment, true).catch(() => null)));
      throw error;
    }
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    for (const square of [from, to]) {
      const cell = page.locator(`.play-square[data-square="${squareIndex(square)}"]`);
      if (touch) await cell.tap();
      else await cell.click();
      if (square === from) await page.locator(`.play-square[data-square="${squareIndex(from)}"][aria-selected="true"]`).waitFor({ state: 'attached', timeout: 10_000 * STEP });
    }
    await page.locator('.play-game[data-can-finish="true"]').waitFor();
    const sent = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/games/${gameId}/commands`);
    sent.catch(() => {});
    await page.getByRole('button', { name: 'Send turn', exact: true }).click();
    assert.equal((await sent).status(), 200, 'The board sends the turn');
    const after = await reader();
    assert.equal(after.revision, view.revision + 1); assert.equal(after.history.actions.at(-1), lan);
    return lan;
  }
  /** A context with no session. Each request is logged; any origin other than the site and the account server is refused. */
  async function guestContext({ width, height, touch }) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
    // The route refuses an external request; the request log fails the check on one.
    await context.route('**/*', route => {
      const at = new URL(route.request().url()).origin;
      if (at === origin || at === accountOrigin) return route.continue();
      return route.abort();
    });
    context.on('request', request => {
      const at = new URL(request.url()).origin;
      if (at !== origin && at !== accountOrigin) failures.push(`External request: ${at}`);
      requests.push({ url: request.url(), path: new URL(request.url()).pathname, body: request.postData() ?? '' });
    });
    return context;
  }
  /** The text of a control as written: innerText follows CSS text-transform. */
  const words = locator => locator.evaluate(node => (node.textContent ?? '').trim().replace(/\s+/g, ' '));
  /** Measure the guest reminder and the real online controls above the hand. */
  async function readerRoom(page, label, offer = false) {
    await page.waitForTimeout(700); // the words slide into place with the tray (about 0.4 s): measure where they come to rest
    const got = await page.evaluate(() => {
      const reader = document.querySelector('.play-reader'), detail = reader?.querySelector(':scope > .play-detail'), line = reader?.querySelector(':scope > .guest-keep');
      if (!reader || !detail || !line) return { missing: true };
      const box = node => { const r = node.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
      const r = box(reader), edge = reader.getBoundingClientRect();
      // Your scroll shows your last move or the words, never both at once. The words cover neither the board nor a control.
      const seen = node => !!node?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && node.getClientRects().length > 0;
      const scroll = document.querySelector('.match-scroll'), clock = detail.querySelector('.turn-clock');
      const said = [...detail.querySelectorAll('*')].filter(node => !node.closest('.turn-clock') && ([...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()) || node.matches('img, svg, button, input')) && seen(node));
      // The words lie on the paper of the scroll, so the paper stays: its own words count.
      const moves = [...scroll?.querySelectorAll('*') ?? []].filter(node => [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()) && seen(node));
      const both = moves.length > 0 && said.length > 0;
      // With a clock your time alone is no sentence: it stands at the end of your last move, and on none of its words.
      const time = !said.length && seen(clock) ? clock.getBoundingClientRect() : null;
      const move = !time ? [] : [...scroll?.querySelectorAll('.scroll-mine .scroll-words') ?? []].filter(seen).flatMap(node => {
        const own = node.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(node);
        return [...range.getClientRects()].filter(line => line.width > 0 && line.top < own.bottom - 1);
      });
      const onMove = move.filter(line => Math.min(time.right, line.right) - Math.max(time.left, line.left) > 1 && Math.min(time.bottom, line.bottom) - Math.max(time.top, line.top) > 1).length;
      // The host includes empty space below the tilted board. Check all the actual squares, including both outer files.
      const covered = [...document.querySelectorAll('.play-square, .play-own button, .play-turn button')].filter(node => {
        const other = node.getBoundingClientRect();
        return node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && Math.min(edge.right, other.right) - Math.max(edge.left, other.left) > 1 && Math.min(edge.bottom, other.bottom) - Math.max(edge.top, other.top) > 1;
      }).map(node => node.className);
      // The answers to an offer stand at the foot, in the places of Undo and End turn. Each holds its own words, on the screen, and covers neither the board nor the scroll nor the other answer.
      const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const answers = [...detail.querySelectorAll('.online-actions .kd-button')].filter(seen), foot = answers.filter(node => node.getBoundingClientRect().top >= edge.bottom - 1);
      const loose = foot.filter(node => {
        const own = node.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(node);
        const text = range.getBoundingClientRect(), others = [...document.querySelectorAll('.play-square'), reader, ...answers.filter(other => other !== node)];
        // On the sword the DOM label is transparent. The visible answer and its hit area must share the same place.
        const x = own.left + own.width / 2, y = own.top + own.height / 2;
        const blade = node.closest('[data-sword]')?.querySelector('.kd-sword');
        const area = blade?.getBoundingClientRect();
        const fits = area && !seen(node.querySelector('[data-button-label]'))
          ? seen(blade) && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom
          : text.left >= own.left && text.right <= own.right && text.top >= own.top && text.bottom <= own.bottom;
        return !fits || !node.contains(document.elementFromPoint(x, y)) || own.left < 0 || own.right > innerWidth || own.bottom > innerHeight || others.some(other => meet(own, other.getBoundingClientRect()));
      }).map(node => node.textContent.trim());
      const leaves = [...detail.querySelectorAll('*')].filter(node => !node.children.length && node.textContent.trim() && node.getClientRects().length && !foot.some(button => button.contains(node)))
        .map(node => ({ text: node.textContent.trim().slice(0, 40), ...box(node) }));
      const text = line.querySelector('p:not([hidden]), [data-guest=keep-action] [data-button-label]');
      const cut = !text || (() => {
        const range = document.createRange(); range.selectNodeContents(text);
        const ink = range.getBoundingClientRect(), cell = (text.closest('button') ?? text).getBoundingClientRect();
        return !seen(text) || ink.width <= 0 || ink.left < cell.left - 1 || ink.right > cell.right + 1 || ink.top < cell.top - 1 || ink.bottom > cell.bottom + 1;
      })();
      const controls = [...line.querySelectorAll('button')];
      const usable = controls.every(button => {
        const r = button.getBoundingClientRect();
        return seen(button) && r.width >= 44 && r.height >= 44 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
          && button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          && ![...document.querySelectorAll('.play-square'), ...controls.filter(other => other !== button), ...time ? [clock] : []]
            .some(other => meet(r, other.getBoundingClientRect()));
      });
      const out = { reader: r, usable, reminder: seen(line), both, onMove, time: time ? clock.textContent.trim() : null, move: move.length, moves: moves.length, said: said.length, foot: foot.length, loose, covered, screen: innerHeight, cut, line: getComputedStyle(line).display === 'none' ? 0 : Math.round(line.getBoundingClientRect().height),
        overflow: detail.scrollHeight - detail.clientHeight, outside: leaves.filter(leaf => leaf.top < r.top - 1 || leaf.bottom > r.bottom + 1),
        buttons: Math.max(0, ...[...detail.querySelectorAll('.kd-button')].map(node => box(node).bottom)) };
      return out;
    });
    const at = `${label}: ${JSON.stringify(got)}`;
    assert(!got.missing, `${at}: the reader, the detail and the keep line show`);
    if (offer) {
      assert.equal(got.line, 0, `${at}: the keep line hides while the reader shows an offer`);
      assert(got.buttons > 0 && got.buttons <= got.screen, `${at}: the offer buttons stand on the screen`);
    } else {
      assert(got.reminder && got.usable, `${at}: the reminder is visible and its controls take a tap`);
      assert(got.line > 0 && got.line <= 24, `${at}: the keep line is one row`);
      assert(!got.cut, `${at}: the line shows its whole text`);
      assert(got.reader.bottom <= got.screen, `${at}: the reader ends on the screen`);
      assert.deepEqual(got.covered, [], `${at}: the reader covers nothing`);
    }
    assert(!got.both, `${at}: only one of your last move and the words shows`);
    assert(!got.time || got.move > 0 || got.reminder, `${at}: your last move or the reminder shows beside your time`);
    assert(got.moves + got.said > 0 || got.reminder, `${at}: the scroll shows a move, a message or the reminder`);
    assert.equal(got.onMove, 0, `${at}: your time stands on no word of your last move`);
    assert(got.overflow <= 1, `${at}: the detail shows all its words`);
    assert.deepEqual(got.outside, [], `${at}: each text of the detail lies in the reader, or on its own answer at the foot`);
    assert.deepEqual(got.loose, [], `${at}: each answer at the foot holds its words and covers nothing`);
  }
  /** readerRoom at the viewport size and at a compact size of the same kind (375x667 phone, 844x390 rail). */
  async function readerRooms(page, viewport, label, offer = false) {
    await readerRoom(page, `${label} ${viewport.name}`, offer);
    const compact = viewport.width < viewport.height ? { width: 375, height: 667 } : { width: 844, height: 390 };
    await page.setViewportSize(compact);
    await page.locator(`.play-game[data-form="compact"]`).waitFor();
    await page.waitForTimeout(200);
    await readerRoom(page, `${label} ${viewport.name} compact`, offer);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.locator(`.play-game:not([data-form="compact"])`).waitFor();
    // The board draws again after the resize (WebKit takes a moment): the next shot shows it.
    await page.waitForTimeout(1000);
  }
  const storedSeat = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), SEAT_STORE);
  // The browser requests bundled reads. Compare the route without that flag, retaining any unexpected query.
  const routeOf = response => `${response.request().method()} ${response.url().replace(origin, '').replace(/\?reads=1$/, '')}`;
  const funnel = async () => Object.fromEntries((await pool.query("select event, sum(count)::int as n from public.funnel_counts where source='friend' and day=(now() at time zone 'UTC')::date group by event")).rows.map(row => [row.event, row.n]));
  /** The names of the visible controls of Home. */
  const homeControls = async (page, guest = false) => {
    await page.goto(origin + '/');
    await page.locator('.play-home').waitFor();
    await page.waitForLoadState('networkidle');
    // Both devices are signed out. Check the account state before comparing their Home screens.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 30_000 * STEP });
    await sheetRests(page);
    await page.waitForTimeout(520); // on a wide screen X stands where Settings was pressed: until then the press is a double tap (play/double-hit.ts)
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
    // The seat read can finish after the settings sheet closes, especially after reconnecting.
    if (guest) await page.getByRole('button', { name: /^Continue: / }).waitFor();
    await page.getByRole('button', { name: 'New match', exact: true }).waitFor();
    return page.evaluate(() => [...document.querySelectorAll('button, a[href], [role="button"]')].filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      .map(node => `${node.tagName.toLowerCase()}:${(node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ')}`));
  };
  for (const i of actors.keys()) if (i % 2 === 0 || i === OFF_SENDER) await tool(i, 'kingdown_handle', { handle: `gl${i}-${nameTag(actors[i])}` });
  // Each keeper gets a handle too, or the claim answers HANDLE_NEEDED (a name sheet; not this check's path).
  for (const i of actors.keys()) if (i % 2 === 1 && i !== OFF_SENDER) await tool(i, 'kingdown_handle', { handle: `gk${i}-${nameTag(actors[i])}` });
  browser = await launch({ headless: true });
  await mkdir(env('PLAYABLE_OUT'), { recursive: true });

  // 1. With both switches off a visitor can sign in or return Home.
  {
    const offLink = await link(OFF_SENDER);
    for (const viewport of VIEWPORTS) {
      const context = await guestContext(viewport), page = await context.newPage(), errors = trapErrors(page);
      page.setDefaultTimeout(15_000 * STEP);
      // The status read hangs: the landing must draw the page of main with no wait for it (the client gives up after 12 s).
      let release = () => {}; const held = new Promise(done => { release = done; });
      await page.route(url => url.pathname === '/api/status', async route => { await held; await route.continue().catch(() => {}); });
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const landing = document.querySelector('.people-landing');
          if (!landing) return;
          window.landingStarted ??= performance.now();
          if (landing.querySelector('button')) { window.landingShown = performance.now(); observer.disconnect(); }
        });
        observer.observe(document, { childList: true, subtree: true });
      });
      await page.goto(offLink.url);
      await page.waitForURL(url => new URL(url).pathname === '/next.html');
      assert.equal(new URL(page.url()).hash, `#join=${offLink.token}`);
      const join = page.getByRole('button', { name: 'Sign in to join', exact: true });
      await join.waitFor({ timeout: 10_000 });
      // The held-status budget starts when the invite is known (guest-friend-links/spec.md, Landing).
      // Keep the full cold time in the log so a slow preview remains visible.
      const { cold, elapsed } = await page.evaluate(() => {
        const preview = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname === '/api/invites/preview');
        const start = Math.max(window.landingStarted, preview?.responseEnd || 0);
        return { cold: window.landingShown - window.landingStarted, elapsed: window.landingShown - start };
      });
      release();
      console.log(`Held status: landing controls in ${cold} ms, ${elapsed} ms after preview at ${viewport.name}`);
      assert(elapsed >= 0 && elapsed <= 400, `Signed-out landing took ${elapsed} ms after preview with status held`);
      assert.equal(await page.locator('.people-landing').getAttribute('data-guest'), null, 'Switch off: no guest landing');
      assert.equal(await page.locator('[data-guest]').count(), 0, 'Switch off: no guest control');
      assert(await page.getByRole('button', { name: 'Home', exact: true }).isVisible(), 'A visitor can return Home');
      assert.equal(await page.getByText('Join as guest', { exact: true }).count(), 0);
      await shot(page, `guest-off-landing-${viewport.name}`);
      await join.click();
      await page.getByRole('button', { name: 'Continue with Google', exact: true }).waitFor();
      const stored = await page.evaluate(() => Object.keys(localStorage).filter(key => /^kingdown\.(guest|funnel)/.test(key)));
      assert.deepEqual(stored, [], 'Switch off: no seat key and no count list on the device');
      assert.equal(requests.filter(request => request.path === '/api/f').length, 0, 'Switch off: no count beacon');
      await context.close(); assertNoErrors(errors);
    }
  }
  await guestSwitches(true, true);
  const before = await funnel();

  // 2. The journey at each size.
  for (const [index, viewport] of VIEWPORTS.entries()) {
    const A = index * 2, C = index * 2 + 1, row = { viewport: viewport.name, claim: viewport.claim };
    proof.push(row);
    const game = await link(A);
    const context = await guestContext(viewport), page = await context.newPage();
    // During the claim the page can still ask for the guest's games with the old key; the server answers SEAT_CLAIMED, or
    // FORBIDDEN when the seat moves between its two reads (the key, then the game).
    const errors = trapErrors(page, [...CANCELLED, { pattern: /^Failed to load resource: the server responded with a status of 40[39]\b/, reason: 'Each refusal is checked against its route and error code at the end of the journey' }]);
    const conflicts = [];
    page.on('response', response => { if (response.status() >= 400) conflicts.push(response.json().then(body => `${routeOf(response)} ${response.status()} ${body.code}`, () => `${routeOf(response)} ${response.status()} without JSON`)); });
    lastPage = page;
    page.setDefaultTimeout(15_000 * STEP);
    await page.goto(game.url);
    await page.waitForURL(url => new URL(url).pathname === '/next.html');
    assert.equal(new URL(page.url()).hash, `#join=${game.token}`, 'The link lands on the join page with its key');
    const play = page.locator('.people-landing[data-guest="on"] [data-guest="play"]');
    await play.waitFor();
    assert.equal(await words(play), 'Join as guest');
    assert.equal(await words(page.locator('.people-guest-line')), 'No account needed. Play in this browser.');
    assert.equal(await words(page.locator('.people-landing [data-guest="sign-in"]')), 'Sign in instead');
    assert.equal(await page.getByRole('button', { name: 'Sign in to join', exact: true }).count(), 0, 'No sign-in wall');
    assert.equal(await page.getByRole('button', { name: 'Continue with Google', exact: true }).count(), 0, 'No sign-in sheet');
    await shot(page, `guest-landing-${viewport.name}`);
    // One tap: the seat and the board.
    const joined = page.waitForResponse(response => new URL(response.url()).pathname === '/api/guest/join');
    joined.catch(() => {});
    await play.click();
    assert.equal((await joined).status(), 200, 'The guest join');
    await page.waitForURL(url => new URL(url).hash === `#online=${game.id}`);
    await page.locator('.play-game .play-board-host').waitFor();
    assert.equal(await page.locator('.play-square').count(), 64, 'The board shows after one tap');
    const seat = await storedSeat(page);
    assert.match(seat?.key ?? '', /^[A-Za-z0-9_-]{43}$/, 'The device keeps the seat key');
    assert.deepEqual(seat.games, [game.id]); assert.match(seat.id, /^guest-/);
    seatKeys.add(seat.key);
    const guest = { seat: seat.key }, guestView = () => http(guest, `/api/games/${game.id}`);
    const guestRow = (await pool.query('select p.guest_id, p.user_id from public.game_players p where p.game_id=$1 and p.guest_id is not null', [game.id])).rows;
    assert.equal(guestRow.length, 1, 'One guest seat in the game'); assert.equal(guestRow[0].user_id, null);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('kingdown.funnel.v1') ?? 'null')) !== null, true, 'The landing kept its count list');
    // A (Light) moves first through the API; then the guest's first move on the board.
    await accountMove(A, game.id);
    const board = () => page.locator('.play-square').evaluateAll(cells => cells.map(cell => {
      const { x, y, width, height } = cell.getBoundingClientRect();
      return [x, y, width, height];
    }));
    await page.locator('.play-game[data-state="ready"]').waitFor();
    const beforeKeep = await board();
    row.first = await boardMove(page, game.id, guestView);
    const keep = page.locator('.guest-keep[data-guest="keep"]');
    await keep.waitFor();
    assert.equal(await words(keep.locator('p')), 'This match is only in this browser.');
    assert.equal(await words(keep.locator('[data-guest="keep-action"]')), 'Keep this match');
    assert.deepEqual(await board(), beforeKeep, 'The reminder leaves all 64 squares in place');
    await keep.getByRole('button', { name: 'Keep this match', exact: true }).click({ trial: true });
    assert(await keep.locator('p').isHidden(), 'Only the action is printed on the scroll');
    // A card or power panel floats over the board: the keep line is not in it.
    const floating = await page.evaluate(() => {
      const reader = document.querySelector('.play-reader'), keepLine = reader?.querySelector(':scope > .guest-keep');
      if (!reader || !keepLine) return 'missing';
      reader.dataset.floating = 'true'; const shown = getComputedStyle(keepLine).display; delete reader.dataset.floating; return shown;
    });
    assert.equal(floating, 'none', 'The keep line hides in the floating panel');
    await readerRooms(page, viewport, 'keep line, their move');
    await shot(page, `guest-keep-line-${viewport.name}`);
    // A poll draws the page again: focus stays on Keep this match.
    await keep.locator('[data-guest="keep-action"]').focus();
    await page.locator('.play-game[data-state="thinking"]').waitFor();
    await accountMove(A, game.id);
    await page.locator('.play-game[data-state="ready"]').waitFor();
    assert(await keep.locator('[data-guest="keep-action"]').evaluate(node => node === document.activeElement), 'Focus stays on Keep this match after a poll');
    await readerRooms(page, viewport, 'keep line, your turn');
    // A real offer changes the layout and the available actions. Decline and keep the turn.
    const beforeOffer = await guestView();
    await http(A, `/api/games/${game.id}/commands`, {
      command_id: randomUUID(), expected_revision: beforeOffer.revision, action: { type: 'draw', choice: 'offer' },
    });
    const accept = page.getByRole('button', { name: 'Accept draw', exact: true });
    await accept.waitFor();
    await readerRooms(page, viewport, 'draw offer', true);
    const [declined] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/games/${game.id}/commands`),
      page.getByRole('button', { name: 'Decline draw', exact: true }).click(),
    ]);
    assert.equal(declined.status(), 200, 'the server recorded the declined draw');
    await accept.waitFor({ state: 'hidden' });
    await keep.waitFor();
    const afterOffer = await guestView();
    assert.equal(afterOffer.draw_offer, null);
    assert.equal(afterOffer.turn, beforeOffer.turn);
    // Reload: the same game and the same seat.
    await page.reload();
    await page.locator('.play-game .play-board-host').waitFor();
    assert.equal(new URL(page.url()).hash, `#online=${game.id}`, 'The reload opens the same game');
    assert.deepEqual(await storedSeat(page), seat, 'The reload keeps the seat key');
    await keep.waitFor();
    await keep.getByRole('button', { name: 'Keep this match', exact: true }).click({ trial: true });
    // Offline, then online: A moves while the device is offline; the page shows that move after the outage, and a turn goes through.
    row.second = await boardMove(page, game.id, guestView);
    await page.locator('.play-game[data-state="thinking"]').waitFor();
    const offlineFrom = errors.length;
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await accountMove(A, game.id);
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('.play-game[data-state="thinking"]').count(), 1, 'Offline: the page cannot see the new move');
    await context.setOffline(false);
    await page.waitForFunction(() => navigator.onLine);
    await page.locator('.play-game[data-state="ready"]').waitFor({ timeout: 30_000 * STEP });
    const offlineTo = errors.length;
    row.offline_errors = errors.slice(offlineFrom, offlineTo);
    row.after_offline = await boardMove(page, game.id, guestView);
    await accountMove(A, game.id);
    await page.locator('.play-game[data-state="ready"]').waitFor();
    // Home shows a guest the running match and otherwise the controls of a device with no key.
    {
      const home = await context.newPage(), homeErrors = trapErrors(home, CANCELLED);
      const blank = await guestContext(viewport), other = await blank.newPage(), otherErrors = trapErrors(other, CANCELLED);
      const [withSeat, without] = [await homeControls(home, true), await homeControls(other)];
      // Continue replaces the first visit's guided Play. Both devices keep New match and Play a friend.
      assert.equal(withSeat.filter(name => name.startsWith('button:Continue: ')).length, 1, 'One Continue for the guest match');
      assert(withSeat.includes('button:New match'), 'The guest can start a new match');
      assert.deepEqual(withSeat.filter(name => !name.startsWith('button:Continue: ')), without.filter(name => !/^button:Play(?! a friend$)\b/.test(name)), 'Home keeps its other controls for a guest');
      row.home_controls = withSeat.length;
      await shot(home, `guest-home-${viewport.name}`);
      await home.close(); await blank.close(); assertNoErrors(homeErrors); assertNoErrors(otherErrors);
    }
    // Keep this match: sign in as C, and the seat moves to C.
    const claimed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/guest/claim', { timeout: 30_000 * STEP });
    claimed.catch(() => {});
    if (viewport.claim === 'provider') {
      await keep.locator('[data-guest="keep-action"]').click();
      const provider = page.getByRole('button', { name: 'Continue with Google', exact: true });
      await provider.waitFor(); await sheetRests(page);
      await shot(page, `guest-keep-sign-in-${viewport.name}`);
      accountFor = C;
      await provider.click();
    } else {
      // A session that this device already holds (signed in on another tab): Keep this match names it and asks one time.
      await page.evaluate(session => localStorage.setItem('kingdown.auth', JSON.stringify(session)), sessionOf(C));
      await page.reload();
      // Wait for the painted controls. The reminder can move from its loading position onto the scroll.
      await page.locator('.play-game[data-sword][data-keep][data-state=ready]').waitFor();
      await keep.getByRole('button', { name: 'Keep this match', exact: true }).click();
      const own = page.getByRole('button', { name: /^Keep it as / });
      await own.waitFor(); await sheetRests(page);
      await shot(page, `guest-keep-whose-${viewport.name}`);
      await own.click();
    }
    const claim = await claimed;
    assert.equal(claim.status(), 200, 'The claim');
    assert.deepEqual((await claim.json()).games, [game.id]);
    const note = page.locator('.guest-keep[data-guest="note"]');
    await note.waitFor({ timeout: 30_000 * STEP });
    assert.equal(await words(note.locator('p')), 'This match is now in your account.');
    await page.waitForURL(url => new URL(url).hash === `#online=${game.id}`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), SEAT_STORE), null, 'The device drops the claimed key');
    assert.equal(await page.locator('.guest-keep[data-guest="keep"]').count(), 0, 'No keep line after the claim');
    await readerRoom(page, `claim note ${viewport.name}`);
    await shot(page, `guest-claimed-${viewport.name}`);
    await note.getByRole('button', { name: 'Close this note' }).click();
    assert(await page.locator('.play-square:focus').count(), 'Dismissing the seat update returns focus to the board');
    const players = (await pool.query('select user_id, guest_id from public.game_players where game_id=$1 order by seat', [game.id])).rows;
    assert.deepEqual(players.map(p => [p.user_id, p.guest_id]), [[actors[A], null], [actors[C], null]], 'The seat belongs to C');
    assert.equal((await http(guest, '/api/guest', undefined, 409)).code, 'SEAT_CLAIMED', 'The old key is refused');
    assert.equal((await http(guest, `/api/games/${game.id}`, undefined, 409)).code, 'SEAT_CLAIMED');
    row.third = await boardMove(page, game.id, () => http(C, `/api/games/${game.id}`));
    // The result card of the person game: main's plates, with Challenge a friend in the slot of the one offer.
    {
      const view = await http(A, `/api/games/${game.id}`);
      await http(A, `/api/games/${game.id}/commands`, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'resign' } });
      const ended = await http(C, `/api/games/${game.id}`);
      assert.equal(ended.status, 'finished');
      const actions = page.locator('.play-result .play-result-actions');
      await page.locator('.play-game[data-ends] > .kd-sword').waitFor();
      await actions.waitFor();
      await page.locator('.play-result-actions [data-guest="challenge"]:not(.motion-copy)').waitFor(); // a copy of each button moves in first (motion)
      const plates = actions.locator('button:visible:not(.motion-copy) [data-button-label]');
      const labels = await plates.allTextContents();
      assert.deepEqual(labels, ended.rematch_allowed === false ? [LOOK_BACK, 'Challenge a friend', 'Home'] : ['Rematch', 'Home', LOOK_BACK, 'Challenge a friend']);
      await page.locator('.play-result .crown-print[data-net=link]').waitFor();
      row.result_plates = labels;
      await shot(page, `guest-result-card-${viewport.name}`);
      // Open the same controls on the painted result without submitting either action.
      const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
      const menu = page.locator('dialog.game-menu-dialog[open]');
      for (const name of ['Report player', 'Block player']) {
        await menuButton.click();
        await menu.getByRole('button', { name: 'Share result', exact: true }).waitFor();
        await sheetRests(page);
        if (name === 'Report player') await shot(page, `guest-result-menu-${viewport.name}`);
        await menu.getByRole('button', { name, exact: true }).click();
        const sheet = page.getByRole('dialog', { name: name === 'Block player' ? 'Block player?' : name, exact: true });
        await sheet.waitFor();
        await sheetRests(page);
        await sheet.locator('.people-sheet-close').click();
        await sheet.waitFor({ state: 'hidden' });
        await menuButton.waitFor();
        assert.deepEqual(await plates.allTextContents(), labels);
      }
      // Challenge a friend for an account: the present send-link flow makes a link at once.
      const made = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/games');
      made.catch(() => {});
      await page.locator('.play-result-actions [data-guest="challenge"]:not(.motion-copy)').click();
      assert.equal((await made).status(), 201, 'Challenge a friend makes a link');
      await page.keyboard.press('Escape');
    }
    // A second device opens the used link. The desktop hall offers a fresh invitation.
    {
      const other = await guestContext(viewport), late = await other.newPage();
      const lateErrors = trapErrors(late, [...CANCELLED, { pattern: /^Failed to load resource: the server responded with a status of 40[1349]\b/, reason: 'Each refusal is checked against its route, status and error code below' }]);
      late.setDefaultTimeout(15_000 * STEP);
      const refusals = [];
      late.on('response', response => {
        if (response.status() >= 400) refusals.push(response.json().then(body => [
          routeOf(response),
          response.status(), body.code,
        ], () => [routeOf(response), response.status(), 'Unexpected error without JSON']));
      });
      const dead = async (url, state, recover) => {
        await late.goto(url);
        const play = late.locator('.people-landing[data-guest="on"] [data-guest="play"]');
        await play.waitFor();
        // After the first attempt this browser has a seat key that the server never took. The page asks for the games of
        // this seat once, and the refusal drops the key. The landing asks whether the seat belongs to this link, unless
        // the key has gone by then. A failed lookup must not join.
        if (recover) for (let turn = 0; turn < 100 && !(await Promise.all(refusals)).some(([route]) => route === 'GET /api/guest'); turn++) await late.waitForTimeout(100 * STEP);
        if (recover) await late.waitForTimeout(500);
        const told = await Promise.all(refusals.splice(0)), lookups = told.filter(([route]) => route !== 'GET /api/guest');
        assert.deepEqual(told.filter(([route]) => route === 'GET /api/guest'), recover ? [['GET /api/guest', 401, 'SEAT_INVALID']] : []);
        assert.deepEqual(lookups, recover && lookups.length ? [['POST /api/guest/join', 403, 'GUEST_OFF']] : []);
        await play.click();
        await late.locator(`.people-landing[data-state="${state}"]`).waitFor();
        assert.deepEqual(await Promise.all(refusals.splice(0)), [['POST /api/guest/join', state === 'bad' ? 404 : 409, 'INVITE_UNAVAILABLE']]);
        if (state === 'ended' && viewport.name === 'desktop') {
          const letter = late.locator('.past-invite[data-ready]');
          await letter.waitFor();
          assert.equal(await words(letter.locator('h1')), 'This link has expired.');
          await letter.getByRole('button', { name: 'Invite a friend', exact: true }).click({ trial: true });
        } else {
          if (state === 'ended') assert.equal(await words(late.locator('#people-landing-title')), 'This invite has ended');
          assert(await late.getByRole('button', { name: 'Play Bot', exact: true }).isVisible(), `The ${state} line has the Bot button`);
        }
        await shot(late, `guest-${state}-${viewport.name}-${url === game.url ? 'used' : 'other'}`);
      };
      await dead(game.url, 'ended', false);
      const expired = await link(A);
      await pool.query("update public.game_invites set expires_at=now()-interval '1 second' where game_id=$1", [expired.id]);
      await dead(expired.url, 'ended', true);
      // An unknown key of the right form: the landing says the link does not open a game ("bad"), also with the Bot button.
      await dead(`${origin}/j#${randomBytes(32).toString('base64url')}`, 'bad', true);
      const lateSeat = await storedSeat(late);
      if (lateSeat?.key) seatKeys.add(lateSeat.key);
      await late.getByRole('button', { name: 'Play Bot', exact: true }).click();
      await late.waitForFunction(() => !location.hash.startsWith('#join='));
      // Home asks for the games of the key that the last dead link left behind. No other request may fail.
      // Read the answers before the window closes: a closed window loses the text of an answer that is still on its way.
      const left = await Promise.all(refusals);
      await other.close(); assertNoErrors(lateErrors);
      assert.deepEqual(left, left.length ? [['GET /api/guest', 401, 'SEAT_INVALID']] : [], 'No other request failed');
    }
    row.conflicts = (await Promise.allSettled(conflicts)).map(answer => answer.value);
    for (const conflict of row.conflicts) assert([`GET /api/guest 409 SEAT_CLAIMED`, `GET /api/games/${game.id} 409 SEAT_CLAIMED`, `GET /api/games/${game.id} 403 FORBIDDEN`].includes(conflict), `Only a question with the claimed key meets a conflict: ${conflict}`);
    await context.close();
    // Only network faults while the device is offline.
    // While offline: network faults only. WebKit names a sound file that cannot load (sfx.ts catches it and plays the synth).
    const network = /Failed to fetch|Load failed|NetworkError|net::ERR_INTERNET_DISCONNECTED|network connection was lost|Could not connect|King Down connection failed|Failed to load resource|\/audio\/[\w/-]+\.mp3\.?$/;
    for (const error of row.offline_errors) assert.match(String(error), network, `Offline: network faults only: ${row.offline_errors.join(' | ')}`);
    assertNoErrors([...errors.slice(0, offlineFrom), ...errors.slice(offlineTo)]);
    console.log(`guest-link ${env('PLAYABLE_BROWSER')} ${viewport.name}: link, Play now, board, move 1, keep line, reload, offline, ${viewport.claim} claim, result card, dead links`);
  }

  // 2b. An unclaimed guest on a finished game: Challenge a friend asks for sign-in first. A key claimed on another
  // device shows the lost state on its own game only; another game page keeps main's Sign in again.
  {
    const viewport = VIEWPORTS[0], game = await link(0);
    const context = await guestContext(viewport), page = await context.newPage();
    const errors = trapErrors(page, [...CANCELLED, { pattern: /Failed to load resource: the server responded with a status of 409/, reason: 'The refused claimed key is the case under test' }]);
    lastPage = page; page.setDefaultTimeout(15_000 * STEP);
    await page.goto(game.url);
    await page.locator('.people-landing[data-guest="on"] [data-guest="play"]').click();
    await page.waitForURL(url => new URL(url).hash === `#online=${game.id}`);
    await page.locator('.play-game .play-board-host').waitFor();
    const seat = await storedSeat(page); seatKeys.add(seat.key);
    const view = await http(0, `/api/games/${game.id}`);
    await http(0, `/api/games/${game.id}/commands`, { command_id: randomUUID(), expected_revision: view.revision, action: { type: 'resign' } });
    const challenge = page.locator('.play-result-actions [data-guest="challenge"]:not(.motion-copy)');
    await challenge.waitFor();
    assert.equal(await page.locator('.play-result-actions').getByText('Report or block', { exact: true }).count(), 0, 'No Player options for a guest');
    await challenge.click();
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).waitFor();
    await shot(page, `guest-challenge-sign-in-${viewport.name}`);
    await page.keyboard.press('Escape');
    await http(1, '/api/guest/claim', { seat_key: seat.key });
    await page.reload();
    const lost = page.locator('.online-recovery[data-state="seat-lost"]');
    await lost.waitFor();
    assert.equal(await words(lost.locator('h2')), 'This guest seat has ended');
    assert(await lost.locator('[data-guest="sign-in"]').isVisible(), 'The lost state offers sign-in');
    assert.deepEqual(await storedSeat(page), { lost: true, id: seat.id, games: [game.id] }, 'The device keeps the lost mark of this game only');
    await shot(page, `guest-seat-lost-${viewport.name}`);
    const other = await link(0);
    await page.goto(`${origin}/next.html#online=${other.id}`);
    await page.locator('.online-recovery[data-state="auth"]').waitFor();
    assert.equal(await page.locator('.online-recovery[data-state="seat-lost"]').count(), 0, 'Another game keeps main\'s sign-in state');
    await context.close(); assertNoErrors(errors);
    console.log(`guest-link ${env('PLAYABLE_BROWSER')}: guest Challenge a friend signs in first, lost key on its own game only`);
  }

  // 3. The counts: each step of the loop at least once with the source friend, and no other data.
  const columns = (await pool.query("select column_name from information_schema.columns where table_schema='public' and table_name='funnel_counts' order by ordinal_position")).rows.map(row => row.column_name);
  assert.deepEqual(columns, ['day', 'event', 'source', 'detail', 'count'], 'A count row holds no account, game, seat or address');
  let after;
  for (let attempt = 0; attempt < 40; attempt++) {
    after = await funnel();
    if (FUNNEL_STEPS.every(event => (after[event] ?? 0) - (before[event] ?? 0) >= 1)) break;
    await new Promise(done => setTimeout(done, 250));
  }
  for (const event of FUNNEL_STEPS) assert((after[event] ?? 0) - (before[event] ?? 0) >= 1, `The count ${event} (friend) grows: ${JSON.stringify({ before, after })}`);
  const details = (await pool.query("select distinct detail from public.funnel_counts where source='friend' and day=(now() at time zone 'UTC')::date and event=any($1)", [FUNNEL_STEPS])).rows.map(row => row.detail);
  assert.deepEqual(details, [''], 'The loop counts carry no detail');

  // 4. The seat key never goes into an address; only the claim body holds it.
  for (const key of seatKeys) {
    assert(!requests.some(request => request.url.includes(key)), 'No request address holds a seat key');
    assert.deepEqual([...new Set(requests.filter(request => request.body.includes(key)).map(request => request.path))].filter(path => path !== '/api/guest/claim'), [], 'Only the claim body holds a seat key');
  }
  assert.deepEqual(failures, [], 'No external request');
  assert.deepEqual(unexpectedAuth, [], 'The account server gets only the sign-in calls');
  await writeFile(join(env('PLAYABLE_OUT'), 'guest-link-proof.json'), JSON.stringify({ browser: env('PLAYABLE_BROWSER'), journeys: proof,
    counts: Object.fromEntries(FUNNEL_STEPS.map(event => [event, (after[event] ?? 0) - (before[event] ?? 0)])), requests: requests.length }, null, 2));
  console.log(`PASS guest-link: ${env('PLAYABLE_BROWSER')} at ${VIEWPORTS.map(v => `${v.width}x${v.height}`).join(' and ')}; proof ${resolve(env('PLAYABLE_OUT'))}`);
} catch (error) {
  // The journey page at the fault, for the log reader.
  await lastPage?.screenshot({ path: join(env('PLAYABLE_OUT'), 'guest-link-fault.png') }).catch(() => {});
  if (lastPage) console.error('Fault page:', await lastPage.evaluate(() => ({ path: location.pathname, text: document.body.innerText.slice(0, 1500) })).catch(() => null));
  throw error;
} finally {
  // The switches go back first: an open wait that rejects when the browser closes cannot leave them on.
  if (savedGuest) await pool.query('update public.guest_access set join_enabled=$1, counts_enabled=$2 where singleton', [savedGuest.join_enabled, savedGuest.counts_enabled]);
  await browser?.close();
  if (server) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
  if (accountServer) { accountServer.closeAllConnections(); await new Promise(done => accountServer.close(done)); }
  await app?.pool.end();
  if (savedAccess !== undefined) await pool.query('update public.web_account_access set enabled=$1 where singleton=true', [savedAccess]);
  const games = "select g.id from public.games g where exists(select from public.game_players p where p.game_id=g.id and p.user_id=any($1::uuid[])) or g.created_by=any($1::uuid[])";
  const seats = (await pool.query(`select distinct guest_id from public.game_players where guest_id is not null and game_id in (${games})
    union select id from public.guest_seats where claimed_by=any($1::uuid[])`, [actors])).rows.map(row => row.guest_id);
  await pool.query(`delete from public.outbox where payload->>'game_id' in (select id::text from (${games}) g)`, [actors]);
  await pool.query(`delete from public.games where id in (${games})`, [actors]);
  await pool.query('delete from public.guest_seats where id=any($1::uuid[])', [seats]);
  await pool.query('delete from auth.users where id=any($1::uuid[])', [actors]);
  await pool.end(); await rm(work, { recursive: true, force: true }); unregister();
}
