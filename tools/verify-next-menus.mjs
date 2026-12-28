// The menus and sides repair. Run through check:browser next-menus, or with PLAYABLE_URL and PLAYABLE_OUT.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';
import { assertNoErrors, env, launch, trapErrors } from './lib/checks.mjs';
import { checkBodies } from './lib/king-art.mjs';
import { AGAIN, choice, CUSTOM_NEW_GAME, done, DOUBLE_TAP, isOn, NEW_MATCH_ITEM, pickKing, pickLevel, plate, play, resign, RETURNING, returning, showSetup, tile, turn } from './lib/screen-names.mjs';

const { outputFiles: [copy] } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    contents: `
      export { text, panelText, pieces } from './src/interface/play/texts.ts';
      export { homeText } from './src/interface/play/home.ts';
      export { sideText } from './src/interface/play/sides.ts';
      export { SETTING_ORDER } from './src/interface/play/menus.ts';
      export { POWER_NAME } from './src/powers-ui.ts';
      export { kingDisplayName } from './src/king-label.ts';
      export { M, parseSq } from './src/rules/engine.ts';
      export { Game } from './src/game.ts';
      export { toFen } from './src/rules/setup.ts';
      export { DraftTurn } from './src/interface/play/turn.ts';
      export { gameJSON } from './src/screen/save.ts';
      export { rulesOf, snapshot } from './src/interface/play/saved.ts';`,
  },
  bundle: true, platform: 'node', format: 'esm', write: false, loader: { '.svg': 'text', '.webp': 'text', '.css': 'empty' },
});
const { text, panelText, pieces, homeText, sideText, SETTING_ORDER, POWER_NAME, kingDisplayName, M, parseSq, Game, toFen, DraftTurn, gameJSON, rulesOf, snapshot } =
  await import('data:text/javascript;base64,' + Buffer.from(copy.contents).toString('base64'));

const browser = await launch(), out = env('PLAYABLE_OUT');
mkdirSync(out, { recursive: true });
const sizes = (process.env.MENUS_SIZES || '360x640,375x667,390x844,430x932,667x375,844x390,932x430,768x1024,820x1180,1024x768,1180x820,1366x1024,1280x720,1440x900,1920x1080,2560x1440,320x568').split(',');
const NEXT = new URL('next.html', env('PLAYABLE_URL')).href;
const results = [];
const ready = page => page.waitForFunction(() => { const g = document.querySelector('.play-game'); return g?.style.visibility !== 'hidden' && g?.dataset.state === 'ready' && !document.querySelector('.play-home, .play-versus'); });
const saved = page => page.evaluate(() => localStorage.getItem('kingdown.save'));
const sameSave = (a, b) => {
  if (!a || !b) return a === b;
  const x = JSON.parse(a), y = JSON.parse(b);
  delete x.summary; delete y.summary;
  return JSON.stringify(x) === JSON.stringify(y);
};
const order = page => page.locator('[data-setting]').evaluateAll(nodes => nodes.map(n => n.dataset.setting));
// The crowd sound is parked (CROWD_AVAILABLE, arena-audio.ts), and its row stays away with it. Every other row must show.
const SETTINGS = SETTING_ORDER.filter(name => name !== 'crowd').join();
// The menu of a match shows four switches at once, and the rest under More settings.
const QUICK_SETTINGS = ['sound', 'music', 'voices', 'danger'], MENU_SETTINGS = [...QUICK_SETTINGS, ...SETTINGS.split(',').filter(name => !QUICK_SETTINGS.includes(name))].join();
const shot = async (page, name) => {
  await page.waitForTimeout(650); // Capture the settled page, after the sheet and dialog departure.
  return page.screenshot({ path: join(out, `${page.viewportSize().width}x${page.viewportSize().height}-${name}.png`) });
};
// An empty set fails: a stale selector must not pass.
const unbroken = (page, target) => (typeof target === 'string' ? page.locator(target) : target).evaluateAll(nodes => nodes.length > 0 && nodes.every(node => {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const text = walker.currentNode; for (const match of text.textContent.matchAll(/\S+/g)) {
    const range = document.createRange(); range.setStart(text, match.index); range.setEnd(text, match.index + match[0].length);
    if (new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1) return false;
  } } return true;
}));
// A stored session and a stand-in server: no network and no real account. An online game request stays pending.
const invite = (id, handle) => ({ revision: 1, invite_id: id, game_id: `game-${id}`, direction: 'incoming', recipient_id: 'u-tester', player: { user_id: `u-${handle}`, handle, icon: null }, options: null, expires_at: new Date(Date.now() + 864e5).toISOString(), state: 'open' });
async function signedIn(context, invites, redeem, polls = {}) {
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('kingdown.auth', JSON.stringify({ access_token: 'local-check', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'local-check', user: { id: 'u-tester', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  });
  await context.route(/supabase\.co/, route => route.abort());
  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname, json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/me/settings') return json({ settings: {}, me: { handle: 'tester', icon: null } });
    if (path === '/api/me/games') return polls.held ? polls.held.then(() => json({ games: [], invitations: invites })) : json({ games: [], invitations: invites });
    if (path === '/api/me/record') return json({ handle: 'tester', icon: null, record: {}, blocks: [], history: [], next_before: null, next_blocks_after: null });
    if (path === '/api/invites/redeem' && redeem) return redeem(json);
    if (path.startsWith('/api/games/')) return;
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}
//Accept, open New game, then press `action`. The page holds every Back in window.kdBacks, and home polls wait, until
// the app has handled the late invite reply: only that reply can remove the invite row. The route must wait for the
// Back. `preload` starts a local game first, so a faulty local start fails at once instead of after a slow import.
// `reopen` presses New game again while the Back is held: the panel waits, and the game route goes first.
// The sheet of a match opens from the Friend door. With ?custom=1 New game opens it for a match against the Bot too.
const CUSTOM = `${NEXT}?custom=1`;
const PAPER = `${NEXT}?board=paper`; // the look that only an address shows: its valley and its stills are files of their own
const openSetup = page => page.locator('.play-home').locator(CUSTOM_NEW_GAME).locator('visible=true').first();
const friendDoor = page => page.locator('.play-home').getByRole('button', { name: 'Play a friend', exact: true });
// Play starts the match that Home shows (DESIGN.md).
const QUICK = '.play-home .home-quick';
const startMatch = async page => { await showSetup(page); await play(page).click(); };
// With ?custom=1 the clock, Powers and Cards share one shut fold (setup-table.ts). A friend's game has no fold.
const FOLD = '.setup-options:not([hidden])';
const unfold = async setup => {
  await setup.page().waitForTimeout(550); // the same place within 500 ms is a double tap (double-hit.ts)
  const options = setup.locator(FOLD); if (await options.count() && !await options.evaluate(node => node.open)) await options.locator(':scope > summary').click();
};
/** Learn is the one door of Home to the Guide: Home, Learn, then a section. */
const openGuide = async (page, section) => { await page.locator('.play-home .home-learn').click(); await page.locator('.kd-learn-map').getByRole('button', { name: section, exact: true }).click(); await page.waitForSelector(BOOK); };
// The static check site has no /api: this is the answer of the status read of a guest (src/online/client.ts, `status`) when the service is closed.
const statusClosed = route => route.fulfill({ json: { account_access: 'closed', valid_for_ms: 0, guest_join: false, guest_counts: false } });
// The painting of Home, and the crown and helmet of each king in it (parts of its width and height; the thin cross is out).
const PAINTING = fileURLToPath(new URL('../public/interface/dusk.webp', import.meta.url)), HEADS = [[.097, .07, .205, .26], [.803, .07, .927, .3]];
/**
 * What the screen shows at each king's head. `likeness` compares the screenshot with the painting: 1 is the same picture,
 * a sky with no king has .4 or less. It reads pixels, so it holds for each way to draw the kings and for each size of the file.
 */
const LIKE = .5;
async function kingHeads(page, pictures) {
  const { place, view, near } = await page.evaluate(heads => {
    const r = document.querySelector('.title-valley').getBoundingClientRect(), front = [...document.querySelectorAll('.play-home h1 img, .play-home .kd-button')].filter(n => n.checkVisibility({ visibilityProperty: true }) && n.getClientRects().length);
    const place = heads.map(([a, b, c, d]) => ({ x: r.x + a * r.width, y: r.y + b * r.height, right: r.x + c * r.width, bottom: r.y + d * r.height }));
    return { place, view: [innerWidth, innerHeight], near: place.map(p => front.filter(n => { const q = n.getBoundingClientRect(); return q.left < p.right && p.x < q.right && q.top < p.bottom && p.y < q.bottom; }).map(n => n.getAttribute('aria-label') ?? n.alt ?? n.textContent)) };
  }, HEADS);
  const { width, height } = await sharp(PAINTING).metadata();
  const grey = async (file, x, y, right, bottom) => sharp(file).extract({ left: Math.max(0, Math.round(x)), top: Math.max(0, Math.round(y)), width: Math.round(right) - Math.max(0, Math.round(x)), height: Math.round(bottom) - Math.max(0, Math.round(y)) }).resize(20, 26, { fit: 'fill' }).greyscale().raw().toBuffer();
  const heads = screen => Promise.all(place.map(async (p, i) => {
    const inside = p.x >= -1 && p.y >= -1 && p.right <= view[0] + 1 && p.bottom <= view[1] + 1;
    if (!inside) return { inside, likeness: 0, covered: near[i] };
    const [a, b, c, d] = HEADS[i], one = [...await grey(screen, p.x, p.y, Math.min(p.right, view[0]), Math.min(p.bottom, view[1]))], two = [...await grey(PAINTING, a * width, b * height, c * width, d * height)];
    const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length, m = mean(one), n = mean(two);
    const both = one.reduce((sum, v, k) => sum + (v - m) * (two[k] - n), 0), size = Math.sqrt(one.reduce((sum, v) => sum + (v - m) ** 2, 0) * two.reduce((sum, v) => sum + (v - n) ** 2, 0));
    return { inside, likeness: size ? Number((both / size).toFixed(2)) : 0, covered: near[i] };
  }));
  return pictures ? Promise.all(pictures.map(heads)) : heads(await page.screenshot());
}
/** Every picture that the window draws during `act`. A gap of a few frames shows here and not in a screenshot after it. */
async function drawn(page, act) {
  const cdp = await page.context().newCDPSession(page), pictures = [];
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => { pictures.push(Buffer.from(data, 'base64')); void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'png' });
  await act();
  await cdp.send('Page.stopScreencast'); await cdp.detach();
  return pictures;
}
const BOOK = '.field-guide:not(.shell-departing)';
const backHome = () => text.backTo(text.homeLabel);
// The house tint of each seat (own, opponent), and the feet line: both figure boxes end on the same line.
const seatTints = setup => setup.locator('.setup-figures').evaluate(node => `${node.dataset.own ?? ''},${node.dataset.opponent ?? ''}`);
const tintTime = setup => setup.locator('.setup-figures').evaluate(node => getComputedStyle(node).transitionDuration);
const feetLevel = setup => setup.locator('.setup-figure').evaluateAll(nodes => nodes.length === 2 && Math.abs(nodes[0].getBoundingClientRect().bottom - nodes[1].getBoundingClientRect().bottom) < 1);
async function panelRace(page, context, check, action, game, { preload = false, reopen = false } = {}) {
  const invites = [{ ...invite('i1', 'ada'), game_id: game }], polls = {};
  let release; const held = new Promise(done => { release = done; });
  await signedIn(context, invites, async json => { await held; invites.length = 0; return json({ game_id: game, revision: 1, status: 'setup', seat: 0, kind: 'person', action: 'wait', deadline_at: null }); }, polls);
  await page.goto(CUSTOM); await page.waitForSelector('.home-invite-row');
  const newGame = () => openSetup(page), panel = page.locator('dialog.new-game-panel');
  if (preload) {
    await newGame().click(); await page.waitForSelector('dialog.new-game-panel[open]');
    await panel.getByRole('button', { name: homeText.startGame, exact: true }).click(); await ready(page);
    await page.goBack(); await page.waitForSelector('.home-invite-row');
    await page.waitForTimeout(650); // Start blocks page clicks for --dur-sheet-in + 300 ms (begin() in home.ts)
  }
  let openPolls; polls.held = new Promise(done => { openPolls = done; });
  await page.evaluate(() => {
    const back = history.back.bind(history); window.kdBacks = []; history.back = () => { window.kdBacks.push(back); };
    if (window.navigation) {
      const traverse = navigation.traverseTo.bind(navigation);
      navigation.traverseTo = key => {
        const committed = new Promise(done => { window.kdBacks.push(() => { traverse(key); done(); }); });
        return { committed, finished: committed };
      };
    }
  });
  const start = await page.evaluate(() => history.length), save = await saved(page);
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await newGame().click(); await page.waitForSelector('dialog.new-game-panel[open]');
  await panel.getByRole('button', { name: action, exact: true }).click();
  check(await page.waitForFunction(() => window.kdBacks.length === 1).then(() => true, () => false), `the Back of ${action} is held`);
  release();
  check(await page.waitForFunction(() => !document.querySelector('.home-invite-row')).then(() => true, () => false), 'the late reply reaches the app while the Back is held');
  check(await page.evaluate(() => !location.hash.startsWith('#online') && document.body.dataset.page === 'home'), 'the route waits for the held Back');
  if (reopen) {
    await newGame().click();
    check(await page.locator('dialog.new-game-panel[open]').count() === 0, 'New game waits for the held Back');
    if (await page.locator('dialog.new-game-panel[open]').count()) await panel.getByRole('button', { name: backHome(), exact: true }).click();
  }
  await page.evaluate(() => { while (window.kdBacks.length) window.kdBacks.shift()(); });
  check(await page.waitForFunction(id => location.hash === `#online=${id}`, game, { timeout: 5000 }).then(() => true, () => false), 'the reply opens the online game after the Back');
  await page.waitForTimeout(500); // a wrong order returns to Play, opens a panel or starts a local game here
  check(await page.evaluate(id => location.hash === `#online=${id}` && document.body.dataset.page === 'game' && !document.querySelector('.play-game'), game), 'the online game stays open');
  // A preload leaves the local game as a forward entry, which the panel entry replaces.
  check(await page.evaluate(n => history.length === n && !document.querySelector('dialog.new-game-panel') && window.kdBacks.length === 0, start + (preload ? 0 : 1)), 'one history entry for the game, no panel, no other Back');
  check(await saved(page) === save, 'no local game is written');
  openPolls();
}
// An online game with a power and four cards for each side. `answer` holds the game view; the page reads it at each request.
const HAND = ['IceWall', 'Haste', 'Salvation', 'MirrorB'], ONLINE = '00000000-0000-4000-8000-0000000000aa';
const onlineRules = rulesOf('both', [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Shadow', power: 'DeathTouch' }], [HAND, HAND]);
// A playing server view needs its engine identity and the legal turns of the displayed position.
const onlineGame = new Game('RNBQKBNR', onlineRules);
const onlineFen = toFen(onlineGame.pos);
const onlineLegal = onlineGame.legal.map(move => onlineGame.context.toLan(onlineGame.pos, move));
const onlineView = (extra = {}) => { const at = new Date().toISOString(); return { game_id: ONLINE, rating_policy: 'casual', revision: 7, created_at: at, server_now: at, abort_open: false, seat: 0, kind: 'friend', speed: 'daily', days_per_move: 3,
  status: 'playing', turn: 0, action: 'ready', in_check: false, engine_fingerprint: 'menu-fixture', legal: onlineLegal, last_commands: [], draw_offer: null, rematch_allowed: true, rematch_game_id: null, rematch_offer: null,
  deadline_at: new Date(Date.now() + 2.5 * 864e5).toISOString(), fen: onlineFen, rules: onlineRules, kings: onlineRules.kings, hands: onlineRules.hands,
  history: { initial_fen: onlineFen, actions: [] },
  opponent: { handle: 'test-b', icon: 'frost', avatar: null, computer: false, deleted: false, last_seen_ms: 0 }, ...extra }; };
async function openOnline(page, context, answer) {
  await signedIn(context, []);
  await page.route(`**/api/games/${ONLINE}**`, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/seen')) return route.fulfill({ status: 204 });
    if (path === `/api/games/${ONLINE}` && route.request().method() === 'GET') return answer.status ? route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify({ code: 'UNAUTHENTICATED', message: 'Sign in again' }) }) : route.fulfill({ json: answer.view });
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`${NEXT}#online=${ONLINE}`);
  await page.waitForSelector('.play-game:has(.play-hand > .play-card:nth-child(4):last-child) .play-own .play-power');
}
const handTop = page => page.locator('.play-own').evaluate(n => Math.round(n.getBoundingClientRect().top));
// The words of a notice stand on your scroll, beside your time; its controls stand at the foot, in the places of Undo and End turn.
// Each word shows whole on the paper and off the time. Each control holds its words, takes a press, and covers nothing. Returns the faults.
const noticeFaults = async page => {
  // An attached notice can still sit behind the board's loading curtain.
  await page.waitForFunction(() => document.querySelector('.online-status')?.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  await page.waitForTimeout(700); // the words and the controls slide to their places
  return page.evaluate(() => {
    const faults = [], reader = document.querySelector('.play-reader'), detail = reader?.querySelector(':scope > .play-detail');
    if (!detail) return ['no reader'];
    const seen = node => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && node.getClientRects().length > 0;
    const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const lines = node => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()].filter(r => r.width > 0); };
    const paper = reader.getBoundingClientRect(), page = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }, clock = [...detail.querySelectorAll('.turn-clock')].filter(seen).map(node => node.getBoundingClientRect());
    const words = [...detail.querySelectorAll('*')].filter(node => !node.closest('.kd-button, .turn-clock') && seen(node) && [...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()));
    if (!words.length) faults.push('no words');
    for (const node of words) for (const line of lines(node)) {
      if (!inside(line, paper)) faults.push(`"${node.textContent.trim()}" leaves the paper`);
      if (clock.some(time => meet(line, time))) faults.push(`"${node.textContent.trim()}" lies under the time`);
    }
    if (detail.scrollHeight > detail.clientHeight + 1) faults.push(`the words need a scroll (${detail.scrollHeight} in ${detail.clientHeight})`);
    const controls = [...detail.querySelectorAll('.online-actions .kd-button')].filter(seen), rest = [document.querySelector('.play-board'), reader, ...[...document.querySelectorAll('.play-hand > .play-card, .play-own .play-power')].filter(seen)];
    if (!controls.length) faults.push('no control');
    for (const node of controls) {
      const own = node.getBoundingClientRect(), name = node.textContent.trim(), hit = document.elementFromPoint((own.left + own.right) / 2, (own.top + own.bottom) / 2);
      if (!inside(own, page)) faults.push(`${name} leaves the screen`);
      if (lines(node).some(line => !inside(line, own))) faults.push(`${name} does not hold its words`);
      if (!node.contains(hit)) faults.push(`${name} takes no press`);
      if ([...rest, ...controls.filter(other => other !== node)].some(other => meet(own, other.getBoundingClientRect()))) faults.push(`${name} covers something`);
    }
    return [...new Set(faults)];
  });
};
const cases = {
  async code_fault(page, context, check) {
    const pattern = /\/assets\/board-api-[\w-]+\.js$/;
    await context.route(pattern, r => r.abort());
    // Play has two ways into a game: the first exercise, and the match that Home shows. Each one shows the fault.
    for (const [way, press] of [['the first Play', () => page.locator(QUICK).click()], ['Play', () => startMatch(page)]]) {
      await page.goto(NEXT);
      if (way === 'Play') { await page.evaluate(marks => { for (const [key, value] of Object.entries(marks)) localStorage.setItem(key, value); }, RETURNING); await page.reload(); }
      await press();
      await page.waitForFunction(() => document.querySelector('body > .kd-sr')?.textContent.includes('The board cannot load.'));
      check(await page.locator('.home-load-fault').isVisible(), `${way}: the board-code fault has a visible line`);
      check(await page.locator('.home-load-fault').textContent().catch(() => '') === text.loadFailed, `${way}: the visible line names the safe step`);
      check(await saved(page) === null, `${way}: the failed load writes no game`);
      check(await page.locator(QUICK).getAttribute('aria-busy') !== 'true', `${way}: Play takes a new press after the fault`);
    }
    await shot(page, 'code-fault');
    await context.unroute(pattern); await startMatch(page); await ready(page);
    check(await page.locator('.home-load-fault').count() === 0, 'a new press clears the fault and opens the game');
    // A reload on an open result card: Home opens when the board code cannot load.
    await resign(page);
    await page.waitForSelector('.play-result', { state: 'attached' });
    await context.route(pattern, r => r.abort());
    // The failed board file can come after Home draws: wait for it, then one frame, before the count (seam ticket 13).
    const boardFails = page.waitForEvent('requestfailed', { predicate: r => pattern.test(new URL(r.url()).pathname) }).then(() => true, () => false);
    await page.reload();
    const homeOpens = await page.waitForSelector('.play-home h1').then(() => true, () => false);
    check(await boardFails, 'the board request fails on the reload');
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done())));
    check(homeOpens && await page.locator('#boot-fault, .people-loading').count() === 0, 'a result card with no board code opens Home');
    await context.unroute(pattern);
  },
  async offline_sign_in(page, context, check, size) {
    // A stored session, and the account code cannot load (offline; the launch worker does not keep it): Home does not
    // know the account, so it shows the neutral settings button and no Sign in.
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    await signedIn(context, []);
    // Two chunks are named client-*: the small online client that Home needs, and the large account client (sign-in library).
    await context.route(/\/assets\/client-[\w-]+\.js$/, async r => { const reply = await r.fetch(); return (await reply.body()).length > 50_000 ? r.abort('internetdisconnected') : r.fulfill({ response: reply }); });
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    // The load fault is announced (body > .kd-sr); a failed check waits for it, so a route that blocks nothing fails.
    check(await page.waitForFunction(() => document.querySelector('body > .kd-sr')?.textContent.includes('Online play cannot load')).then(() => true, () => false), 'the account load fails');
    await page.waitForTimeout(250);
    check(await page.locator('.play-home .home-signin:not([hidden])').count() === 0, 'no Sign in while the account cannot load');
    check(await page.locator('.play-home .home-note:visible', { hasText: 'Online play cannot load' }).count() === 1, 'Home shows the load note');
    check(await page.locator('.play-home .home-settings-btn:visible').count() === 1, 'the settings button shows');
    await shot(page, 'offline-sign-in');
  },
  async offline_signed_out(page, context, check, size) {
    // No stored session, and the people code cannot load (offline): Home shows Sign in (only a stored session hides it).
    // With no stored session, init does not load the account client, so this case aborts the people host chunk instead.
    // Two chunks are named host-*; only the people host holds the seen-game key.
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    await context.route(/\/assets\/host-[\w-]+\.js$/, async r => { const reply = await r.fetch(); return (await reply.text()).includes('kingdown.people-seen') ? r.abort('internetdisconnected') : r.fulfill({ response: reply }); });
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    check(await page.waitForFunction(() => document.querySelector('body > .kd-sr')?.textContent.includes('Online play cannot load')).then(() => true, () => false), 'the account load fails');
    check(await page.locator('.play-home .home-signin:not([hidden])').count() === 1, 'Sign in shows with no stored session');
    await shot(page, 'offline-signed-out');
  },
  async join_loading(page, context, check, size) {
    // A signed-in player opens an invite link: a loading line shows at once, while the account and the invite read run.
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    await signedIn(context, []);
    let release; const held = new Promise(done => { release = done; });
    await page.route('**/api/me/settings', async route => { await held; return route.fulfill({ json: { settings: {}, me: { handle: 'tester', icon: null } } }); });
    // The join page reads the service state for guest links (/api/status?guest=1).
    await page.route(url => url.pathname === '/api/status', statusClosed);
    // The stand-in has no invite: the preview read gets a 404, and the console gives the line that the runner accepts for this case.
    const missing = []; page.on('response', r => { if (r.status() === 404) missing.push(new URL(r.url()).pathname); });
    await page.goto(`${NEXT}#join=${'k'.repeat(43)}`);
    check(await page.locator('#app .people-loading').filter({ hasText: 'Loading the invite' }).waitFor({ timeout: 2000 }).then(() => true, () => false), 'the join page shows a loading line at once');
    release();
    check(await page.locator('.people-landing').waitFor().then(() => true, () => false), 'the landing replaces the loading line');
    check(missing.every(path => path === '/api/invites/preview'), `only the invite preview is missing: ${missing.join(', ')}`);
  },
  async font_fault(page, context, check) {
    await context.route('**/fonts/alegreya-sans-bold-latin.woff2', r => r.abort());
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    await page.waitForTimeout(250);
    check(await page.locator('#boot-fault').count() === 0, 'a failed font does not show a page-code fault');
  },
  async skip_link(page, context, check, size) {
    // Ticket 16, point 6: the skip link shows for keyboard focus only, not when a mouse click moves the focus.
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    const shown = () => page.locator('.shell-skip').evaluate(node => node === document.activeElement && getComputedStyle(node).transform === 'none');
    const focusSkip = () => page.locator('.shell-skip').evaluate(node => { node.blur(); node.focus(); });
    // Settings opens and closes with the mouse, and a script gives the focus back to its button: no ring. The next focus of a script shows none either.
    await page.evaluate(() => document.activeElement?.blur());
    const gear = page.locator('.home-topbar .home-settings-btn'); await gear.click();
    const sheet = page.locator('dialog.settings-sheet[open]'); await sheet.waitFor(); await page.waitForTimeout(DOUBLE_TAP);
    await sheet.locator('.kd-x').first().click(); await sheet.waitFor({ state: 'detached' });
    check(await gear.evaluate(node => node === document.activeElement && !node.matches(':focus-visible')), 'the focus of a script after a mouse click shows no ring');
    await focusSkip();
    check(await page.locator('.shell-skip').evaluate(node => node === document.activeElement), 'a script can focus the skip link');
    check(!await shown(), 'focus after a mouse click does not show the skip link');
    // A key press makes the next focus a keyboard focus.
    await page.keyboard.press('Shift'); await focusSkip();
    check(await shown(), 'keyboard focus shows the skip link');
  },
  async first_tab(page, context, check, size) {
    // Ticket 17, point 2: the first draw moves no focus, so the first Tab on Home goes to the skip link and shows it.
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    await page.goto(NEXT); await page.waitForSelector('.play-home .home-topbar');
    await page.waitForTimeout(500);
    check(await page.evaluate(() => document.activeElement === document.body), `the first draw moves no focus: ${await page.evaluate(() => document.activeElement?.tagName)}`);
    check(await page.title() === 'King Down', 'the document title names the page on load');
    await page.keyboard.press('Tab');
    check(await page.locator('.shell-skip').evaluate(node => node === document.activeElement && node.matches(':focus-visible') && getComputedStyle(node).transform === 'none'), 'the first Tab on Home focuses and shows the skip link');
    // A route change in the app still moves the focus: to the title of the new page, and Back returns it to the control
    // that opened the page (shell.ts). Learn on Home is the door to the Guide. The shown skip link covers the top bar on a
    // phone: blur it first.
    await page.evaluate(() => document.activeElement?.blur()); await openGuide(page, 'Pieces');
    check(await page.waitForFunction(() => document.activeElement?.matches('.field-guide h1'), null, { timeout: 3000 }).then(() => true, () => false), `the Guide moves the focus to its title: ${await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName)}`);
    await page.goBack(); await page.waitForSelector('.play-home .home-topbar');
    check(await page.evaluate(() => document.activeElement?.matches('.play-home .home-learn')), `Back to Home moves the focus to Learn, the door to the Guide: ${await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName)}`);
  },
  async home_art(page, context, check) {
    let blocked = 0; const films = [];
    await context.route('**/ui/pixel/*.webp', r => { blocked++; return r.abort(); });
    page.on('request', r => { if (/\.mp4$/.test(new URL(r.url()).pathname)) films.push(r.url()); });
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    // Intro loads the film on demand (DESIGN.md): it plays in its own layer over Home, whole, in the shape of the window.
    await page.waitForTimeout(1500);
    check(!films.length && await page.locator('video').count() === 0, `Home loads no film before Intro: ${films}`);
    // The film stands in the head of the Guide, behind Learn.
    await openGuide(page, 'Pieces'); await page.waitForFunction(() => !document.querySelector('.shell-departing'));
    check(!films.length && await page.locator('video').count() === 0, `the Guide loads no film before Intro: ${films}`);
    const intro = page.getByRole('button', { name: 'Watch the intro', exact: true }), film = page.locator('dialog.table-film[open] video');
    await intro.click();
    await page.waitForFunction(() => { const v = document.querySelector('dialog.table-film[open] video'); return v?.readyState >= 2 && v.currentTime > 0; });
    const { width, height } = page.viewportSize(), shape = width / height <= .78 ? 'portrait' : width / height <= 1.25 ? 'square' : 'wide';
    check(await film.evaluate((v, shape) => new RegExp(`${shape}[^/]*\\.mp4$`).test(v.src) && new RegExp(`${shape}[^/]*\\.webp$`).test(v.poster), shape), `the film and its still have the ${shape} shape of the window: ${await film.evaluate(v => `${v.src} ${v.poster}`)}`);
    check(await film.evaluate(v => { const r = v.getBoundingClientRect(); return getComputedStyle(v).objectFit === 'contain' && Math.abs(r.width - innerWidth) <= 1 && Math.abs(r.height - innerHeight) <= 1; }), 'the film shows whole, with no cut edge');
    // The page under the film does not cover its lettering: each point of the head of the Guide is film.
    check(await page.evaluate(() => { const r = document.querySelector('.field-guide h1').getBoundingClientRect(); return [.1, .5, .9].every(x => [.2, .5, .8].every(y => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)?.closest('dialog.table-film'))); }), 'the Guide title clears the film lettering while it plays');
    const back = page.locator('.film-back');
    check(await back.evaluate(n => { const r = n.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), 'Back is a 44 px target over the film');
    await shot(page, 'home-film');
    await back.click(); await film.waitFor({ state: 'detached' });
    check(await intro.isVisible() && await page.locator(BOOK).count() === 1, 'Back closes the film and the Guide stays');
    await page.waitForFunction(() => !history.state?.layer);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(250);
    check(await page.locator('.home-army-block').count() === 0, 'the removed next-army block stays absent');
    // The piece pool is a customizer: New Game shows More options only with ?custom=1 (customSetupEnabled, new-game.ts).
    await page.goto(CUSTOM); await openSetup(page).click(); await unfold(page.locator('dialog.new-game-panel[open]'));
    await page.getByRole('button', { name: panelText.more, exact: true }).click();
    await page.getByRole('radio', { name: panelText.pool, exact: true }).click();
    check(await page.locator('.pool-row').evaluateAll(rows => rows.length === 15 && rows.every(row => row.textContent.trim())), 'each piece option keeps its name when art fails');
    check(await unbroken(page, '.pool-row > span'), 'piece names keep whole words');
    check(blocked > 0, 'the piece art is blocked');
    await shot(page, 'home-art');
  },
  async home_wide(page, context, check, size) {
    // Home is one painting at each size (title/valley.ts): a king at each side, the sun between them, the actions on the
    // land below. Each window keeps both kings, clear of the actions, and each control is 44 px or more and inside it.
    const settled = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    // Only the painted valley opens its sky and has the two painted heads; the valley of Pixel stands still.
    const drawn = async () => { await page.waitForFunction(() => document.querySelector(document.documentElement.dataset.gui === 'pixel' ? '.play-home .title-valley' : '.title-valley[data-sky]')); await page.waitForTimeout(1200); };
    // A control that a fold or a later row hides does not count. `reach`: a long list may scroll the page, never sideways.
    const controls = async (label, { reach = false } = {}) => {
      await settled();
      const bad = await page.evaluate(reach => {
        window.scrollTo(0, 0);
        const shown = [...document.querySelectorAll('.home-start .kd-button, .home-start .home-card, .home-tile, .home-plate, .home-topbar .kd-button, .home-topbar-modes .kd-button')].filter(n => n.checkVisibility({ visibilityProperty: true }) && n.getClientRects().length);
        const box = n => n.getBoundingClientRect(), name = n => n.getAttribute('aria-label') ?? n.textContent.trim().slice(0, 30), end = reach ? Math.max(innerHeight, document.documentElement.scrollHeight) : innerHeight;
        const cut = shown.filter(n => { const r = box(n); return r.height < 44 || r.width < 44 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > end; });
        // The whole row of a saved match is Continue, and New match lies on it: there the press must reach New match.
        const reached = n => { const r = box(n); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
        const over = shown.flatMap((a, i) => shown.slice(i + 1).filter(b => { const r = box(a), s = box(b); if (a.matches('.home-resume') && /^New match/.test(name(b)) && reached(b)) return false; return r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1; }).map(b => `${name(a)} on ${name(b)}`));
        return [...shown.length < 6 ? [`only ${shown.length} controls`] : [], ...cut.map(n => { const r = box(n); return `${name(n)} ${[r.left, r.top, r.width, r.height].map(Math.round)}`; }), ...over, ...document.documentElement.scrollWidth > innerWidth ? ['the page scrolls sideways'] : []];
      }, reach);
      check(!bad.length, `${label}: each Home control is 44 px or more in width and height, inside the ${reach ? 'page' : 'window'}, and clear of the others: ${bad.join(' | ')}`);
    };
    // The keyboard outline must stand out from the picture on one of its two sides: the painting outside it, or the dark
    // line that the ring brings inside. Only its visible pixels count (the gear of a signed-in player lies on one corner).
    const ring = async label => {
      const utility = page.locator('.home-topbar .home-settings-btn');
      await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Shift'); await utility.focus();
      const at = await utility.evaluate(n => { const css = getComputedStyle(n), r = n.getBoundingClientRect(), c = document.createElement('canvas').getContext('2d'); c.fillStyle = css.outlineColor; c.fillRect(0, 0, 1, 1);
        const wide = parseFloat(css.outlineWidth), offset = parseFloat(css.outlineOffset);
        return { shown: n.matches(':focus-visible') && css.outlineStyle === 'solid' && wide >= 2, blur: css.backdropFilter, colour: [...c.getImageData(0, 0, 1, 1).data], wide, box: [r.left - offset - wide / 2, r.top - offset - wide / 2, r.right + offset + wide / 2, r.bottom + offset + wide / 2], round: parseFloat(css.borderTopLeftRadius) >= Math.min(r.width, r.height) / 2 || css.borderTopLeftRadius.endsWith('%') }; });
      const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true }), scale = info.width / page.viewportSize().width;
      const lum = rgb => [...rgb].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      const pixel = ([x, y]) => { const i = (Math.floor(y * scale) * info.width + Math.floor(x * scale)) * 3; return [...data.subarray(i, i + 3)]; }, far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      const contrast = (a, b) => { const [high, low] = [lum(a), lum(b)].sort((m, n) => n - m); return (high + .05) / (low + .05); };
      const [left, top, right, bottom] = at.box, middle = [(left + right) / 2, (top + bottom) / 2], colour = at.colour.slice(0, 3);
      // One point for each CSS pixel of the ring, with its direction to the outside.
      const line = at.round ? Array.from({ length: Math.floor(Math.PI * (right - left)) }, (_, i) => { const angle = i * 2 / (right - left), out = [Math.cos(angle), Math.sin(angle)]; return { at: middle.map((m, k) => m + out[k] * (right - left) / 2), out }; })
        : [...Array.from({ length: Math.floor(right - left) - 8 }, (_, i) => [{ at: [left + 4 + i, top], out: [0, -1] }, { at: [left + 4 + i, bottom], out: [0, 1] }]).flat(), ...Array.from({ length: Math.floor(bottom - top) - 8 }, (_, i) => [{ at: [left, top + 4 + i], out: [-1, 0] }, { at: [right, top + 4 + i], out: [1, 0] }]).flat()];
      const whole = line.filter(p => p.at[0] >= 4 && p.at[0] < info.width / scale - 4 && p.at[1] >= 4 && p.at[1] < info.height / scale - 4), seen = whole.filter(p => far(pixel(p.at), colour) < 24);
      const beside = (p, by) => contrast(colour, pixel(p.at.map((v, k) => v + p.out[k] * by * (at.wide / 2 + 1.5)))), clear = seen.filter(p => beside(p, 1) >= 3 || beside(p, -1) >= 3).length / Math.max(1, seen.length);
      check(at.shown && at.colour[3] === 255 && at.blur === 'none' && whole.length > 40 && seen.length / whole.length >= .75 && clear >= .9, `${label}: the utilities have a solid focus ring at 3:1, and no blur: ${JSON.stringify(at)} ${whole.length} points, ${(seen.length / whole.length).toFixed(2)} seen, ${clear.toFixed(2)} clear`);
    };
    const heads = async label => {
      if (await page.locator('.title-valley[data-sky]').count() === 0) return;
      await page.evaluate(() => window.scrollTo(0, 0)); await settled();
      const seen = await kingHeads(page);
      check(seen.every(head => head.inside && head.likeness >= LIKE), `${label}: both kings show whole heads: ${JSON.stringify(seen)}`);
      // A window of 1200 px or wider at 3:2 or wider has room for this. A smaller one lets a corner of a control touch a crown.
      const { width, height } = page.viewportSize();
      if (width >= 1200 && width / height >= 1.5) check(seen.every(head => !head.covered.length), `${label}: the title and the controls stay clear of the kings: ${JSON.stringify(seen.map(head => head.covered))}`);
    };
    await page.goto(NEXT); await drawn();
    await controls('new'); await heads('new'); await ring('new');
    await shot(page, 'home-wide-new');
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    await controls('new, 150% text'); await heads('new, 150% text');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    // Focus order follows the picture: the utilities above the title, the title, then Play.
    await page.locator('.play-home h1').focus(); await page.keyboard.press('Shift+Tab');
    check(await page.evaluate(() => !!document.activeElement?.closest('.home-topbar')), 'the utilities come before the title');
    await page.locator('.play-home h1').focus(); await page.keyboard.press('Tab');
    check(await page.evaluate(() => !!document.activeElement?.matches('.home-quick')), 'the first Tab after the title goes to Play');
    // A match later the two plates and the three tiles stand there too.
    await page.evaluate(marks => { for (const [key, value] of Object.entries(marks)) localStorage.setItem(key, value); }, RETURNING);
    await page.reload(); await tile(page, 'powers').waitFor(); await drawn();
    await controls('returning'); await heads('returning'); await shot(page, 'home-wide-returning');
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    await controls('returning, 150% text', { reach: true });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    if (size !== '1280x720' && size !== '1920x1080') return;
    // Both sides of each layout edge (title/opening.css, title/cover.css): the picture file, the tall window, the wide
    // window, and the two short windows.
    for (const [w, h] of [[640, 900], [641, 900], [1100, 1000], [1101, 1000], [1200, 800], [1899, 1000], [1900, 1000], [1000, 670], [1000, 671], [900, 510], [900, 511], [800, 370], [800, 371]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
      await page.waitForLoadState('networkidle'); await controls(`${w}x${h}`); await heads(`${w}x${h}`);
    }
    // A saved game keeps the painting, and Continue opens it. The sizes are the two that the wide layout promised.
    const wide = size === '1280x720' ? [1280, 800] : [1920, 1080];
    await page.setViewportSize({ width: wide[0], height: wide[1] });
    const save = { back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', sound: false };
    await context.addInitScript(s => localStorage.setItem('kingdown.save', s), JSON.stringify(save));
    await page.goto(NEXT); await page.waitForSelector('.home-resume');
    await controls('saved'); await ring('saved');
    // In Pixel the painting lies behind the kings, from the top of the window to the wood; the other looks paint the whole page.
    const painted = () => page.evaluate(async () => { const pixel = document.documentElement.dataset.gui === 'pixel', n = document.querySelector(pixel ? '.home-duel' : '.play-home'), css = getComputedStyle(n, '::before'), img = new Image(); img.src = css.backgroundImage.match(/url\("(.*?)"\)/)?.[1] ?? ''; await img.decode().catch(() => {});
      if (!(img.naturalWidth > 0) || parseFloat(css.width) < innerWidth - 1) return false;
      if (!pixel) return parseFloat(css.height) >= innerHeight * .9;
      const top = n.getBoundingClientRect().top + parseFloat(css.top), wood = document.querySelector('.home-stage').getBoundingClientRect().top;
      return top <= 0 && top + parseFloat(css.height) >= wood; });
    check(await painted(), 'a saved game keeps the painting over the window');
    await shot(page, 'home-wide-saved');
    await page.locator('.home-resume').click(); await ready(page);
    check((await page.locator('.play-game').count()) === 1, 'Continue opens the saved game');
    // Signed-in rows, at 100% and 150% text, and in a short window: the page may scroll to a control, and each one is whole.
    await signedIn(context, [invite('i1', 'ada'), invite('i2', 'bo'), invite('i3', 'cy'), invite('i4', 'di')]);
    await page.goto(NEXT); await page.waitForSelector('.home-resume'); await page.waitForSelector('.home-invite-row');
    await controls('saved, signed in', { reach: true }); await ring('saved, signed in');
    check(await painted(), 'signed-in rows keep the painting over the window');
    await shot(page, 'home-wide-signed-in');
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    await controls('saved, signed in, 150% text', { reach: true });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.setViewportSize({ width: wide[0], height: Math.round(wide[0] / 2.4) });
    await controls('saved, signed in, short window', { reach: true });
  },
  // The painting has two files, one for a window of 640 px or less (title/opening.css). A resize or a turn asks for the
  // other one. Both kings stay on the screen while it loads, when it fails and when it comes, and the actions stay.
  async home_resize(page, context, check, size) {
    if (size !== '1280x720') return 'skip';
    const open = async (viewport, { reduced = false, touch = false } = {}) => {
      // The case holds and fails picture requests; the launch worker would answer them from its cache.
      const tab = await (await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] }, hasTouch: touch, reducedMotion: reduced ? 'reduce' : 'no-preference', serviceWorkers: 'block' })).newPage();
      let release; const held = new Promise(done => { release = done; }), asked = [], state = { fail: false };
      await tab.route(viewport[0] <= 640 ? '**/interface/dusk.webp' : '**/interface/dusk-phone.webp', async r => { asked.push(r); await held; return state.fail ? r.abort() : r.continue(); });
      await tab.addInitScript(() => { localStorage.setItem('kingdown.solo-launch-seen', '1'); window.kdErrors = []; addEventListener('error', event => { if (event.message) window.kdErrors.push(event.message); }); });
      await tab.goto(PAPER); await tab.waitForSelector('.title-valley[data-sky]', { state: 'attached' }); await tab.waitForTimeout(900);
      return { tab, asked, state, release, resize: async (width, height) => { await tab.setViewportSize({ width, height }); await tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); },
        kings: async label => { const seen = await kingHeads(tab); check(seen.every(head => head.inside && head.likeness >= LIKE), `${label}: both kings show: ${JSON.stringify(seen.map(head => head.likeness))}`);
          check(await tab.locator(QUICK).isVisible(), `${label}: Play stays`); },
        close: async label => { check(!(await tab.evaluate(() => window.kdErrors)).length, `${label}: no error in the window: ${await tab.evaluate(() => window.kdErrors)}`); await tab.context().close(); } };
    };
    for (const [label, from, to, how] of [['narrow to wide', [500, 1000], [1280, 720], {}], ['narrow to wide, reduced motion', [500, 1000], [1280, 720], { reduced: true }], ['wide to narrow', [1280, 720], [500, 1000], {}],
      ['a phone turns', [390, 844], [844, 390], { touch: true }], ['a phone turns upright', [844, 390], [390, 844], { touch: true }]]) for (const fail of [false, true]) {
      const home = await open(from, how), name = `${label}${fail ? ', load error' : ''}`; home.state.fail = fail;
      await home.kings(`${name}: at first`);
      await home.resize(...to); await home.kings(`${name}: while the picture loads`);
      await home.tab.waitForTimeout(700); await home.kings(`${name}: a slow load`);
      check(home.asked.length > 0, `${name}: the resize asks for the other picture`);
      await home.tab.screenshot({ path: join(out, `resize-${name.replace(/[ ,]+/g, '-')}-held.png`) });
      const pictures = await drawn(home.tab, async () => { home.release(); await home.tab.waitForTimeout(700); }), each = await kingHeads(home.tab, pictures);
      const lost = each.findIndex(heads => heads.some(head => head.likeness < LIKE));
      check(each.length > 0 && lost < 0, `${name}: both kings show in each of the ${each.length} pictures of the change: ${lost < 0 ? '' : `number ${lost + 1}, ${JSON.stringify(each[lost].map(head => head.likeness))}`}`);
      await home.kings(`${name}: after the load`);
      if (fail) { home.state.fail = false; await home.resize(...from); await home.tab.waitForTimeout(400); await home.resize(...to); await home.tab.waitForTimeout(900); await home.kings(`${name}: a later resize`); }
      await home.close(name);
    }
    // Two fast resizes, and a turn between two shapes of one file, ask for nothing that takes a king away.
    const back = await open([500, 1000]);
    await back.resize(1280, 720); await back.resize(500, 1000); await back.kings('resize back'); back.release(); await back.tab.waitForTimeout(400); await back.kings('resize back, loaded'); await back.close('resize back');
    const tablet = await open([1024, 768], { touch: true });
    await tablet.resize(768, 1024); await tablet.kings('a tablet turns'); check(!tablet.asked.length, 'a tablet turns: no other picture'); await tablet.close('a tablet turns');
    // Home has its place from its first frame: the title and Play do not move when the page has loaded.
    for (const [w, h] of [[1280, 720], [390, 844]]) {
      const tab = await (await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' })).newPage();
      await tab.addInitScript(() => { localStorage.setItem('kingdown.solo-launch-seen', '1'); window.kdHome = [];
        const frame = () => requestAnimationFrame(() => setTimeout(() => { const nodes = ['.play-home h1', '.play-home .home-quick', '.title-valley'].map(at => document.querySelector(at)?.getBoundingClientRect()); if (nodes.every(Boolean) && document.documentElement.dataset.gui === 'pixel') window.kdHome.push(nodes.map(r => [r.x, r.y, r.width, r.height].map(Math.round).join()).join(' ')); frame(); })); frame(); });
      for (const visit of ['new', 'cached']) {
        await tab.goto(NEXT); await tab.waitForFunction(() => window.kdHome.length > 40);
        const places = await tab.evaluate(() => [...new Set(window.kdHome)]);
        check(places.length === 1, `${w}x${h}, ${visit}: Home does not move after its first frame: ${places.join(' then ')}`);
      }
      await tab.context().close();
    }
  },
  async panel(page, context, check) {
    // The choices of a match against the Bot stand on Home (owner, 25 December): two plates, two switches that move alone, the clock and Play.
    await returning(context);
    await page.goto(NEXT); await showSetup(page);
    const before = await saved(page), start = page.locator('.play-home'), { width, height } = page.viewportSize();
    check(await page.locator('dialog[open]').count() === 0, 'the choices open no sheet');
    check(await page.getByRole('radiogroup', { name: homeText.side, exact: true }).count() === 0, 'Home has no side choice');
    check(await start.getByRole('button', { name: panelText.more, exact: true }).count() === 0, 'Home has no More options sheet');
    const parts = async label => {
      const bad = await start.locator('.home-tile, .home-plate, .home-quick').evaluateAll(nodes => nodes.flatMap(node => { const r = node.getBoundingClientRect(), name = node.getAttribute('aria-label') ?? node.textContent.trim();
        return [...!node.checkVisibility({ visibilityProperty: true }) ? [`${name} is hidden`] : [], ...r.width < 44 || r.height < 44 ? [`${name} ${Math.round(r.width)}x${Math.round(r.height)}`] : [], ...r.left < 0 || r.right > innerWidth ? [`${name} is cut at the side`] : [], ...node.scrollWidth > node.clientWidth + 1 ? [`${name} has a cut word`] : []]; }));
      check(!bad.length && await start.locator('.home-tile:visible').count() === 3 && await start.locator('.home-plate:visible').count() === 2, `${label}: two plates, three tiles and Play show whole: ${bad.join(' | ')}`);
    };
    // Nothing on Home moves when a switch moves: the thumb finds Play and the doors where they were.
    const places = () => start.locator('.home-quick, .home-tile, .home-plate, .home-friend, .home-daily-btn, .home-learn').evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join(' '));
    const states = async () => `${await isOn(page, 'powers')},${await isOn(page, 'cards')}`;
    check(await states() === 'false,false', `both switches are off at first: ${await states()}`);
    await parts('off'); await shot(page, 'panel');
    const still = await places();
    for (const [name, want] of [['powers', 'true,false'], ['cards', 'true,true'], ['powers', 'false,true'], ['powers', 'true,true']]) {
      await tile(page, name).click();
      check(await states() === want, `${name} changes only itself: ${await states()}`);
      check(await places() === still, `${name}: nothing on Home moves: ${still} then ${await places()}`);
    }
    await parts('both on'); await shot(page, 'panel-both');
    if (width < height) check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Home cannot drift sideways');
    // The page of a plate and of the clock open inside the wood, each with its Done in sight.
    for (const [name, open] of [['your king', () => plate(page, 'own')], ['the Bot', () => plate(page, 'other')], ['the clock', () => tile(page, 'clock')]]) {
      await open().click(); await choice(page).waitFor();
      check(await done(page).evaluate(node => { const r = node.getBoundingClientRect(); return r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.bottom <= Math.max(innerHeight, document.documentElement.scrollHeight); }), `${name}: Done is a whole target`);
      check(await choice(page).evaluate(node => node.scrollWidth <= node.clientWidth + 1), `${name}: the page is not cut at the side`);
      await shot(page, `choice-${name.split(' ').at(-1)}`);
      await page.keyboard.press('Escape'); await choice(page).waitFor({ state: 'hidden' });
    }
    const words = await start.locator('.home-tile, .home-plate').allInnerTexts();
    check(await saved(page) === before, 'a choice writes no save');
    await page.reload(); await showSetup(page);
    check(await states() === 'true,true' && (await start.locator('.home-tile, .home-plate').allInnerTexts()).join() === words.join(), `the choices of the next match stay: ${words.join(' | ')}`);
  },
  async friend_side(page, context, check) {
    // A friend game (the Friend button of Home): the friend starts as White (KD-2026-12-19-FRIEND-FIRST), so each seat names
    // its side and shows the king of that side, also with Powers and Cards off.
    await page.goto(NEXT); await page.waitForSelector('.play-home');
    await page.getByRole('button', { name: 'Play a friend', exact: true }).click();
    const setup = page.locator('dialog.new-game-panel[open]');
    await setup.getByRole('button', { name: panelText.inviteLink, exact: true }).waitFor();
    check(await setup.getByRole('radio', { name: /^(?:Bot|Friend)$/ }).count() === 0, 'the sheet of a friend has no choice of the opponent');
    check(await setup.getByRole('switch', { name: /^(?:Powers|Cards)$/ }).evaluateAll(nodes => nodes.length === 2 && nodes.every(node => node.checkVisibility())), 'both switches are in sight, with no fold and no button for two choices');
    // No part of the sheet is cut at its side: a body that only hides what is too wide would hide a name or a switch.
    const { width, height } = page.viewportSize();
    if (width < height && height >= 568) {
      const cut = await setup.locator('.setup-body').evaluate(body => { const frame = body.getBoundingClientRect(); return [...body.querySelectorAll('button, [role="switch"], .setup-figure, .setup-seat-copy, p')].filter(node => node.checkVisibility() && node.getClientRects().length)
        .filter(node => { const r = node.getBoundingClientRect(); return r.left < frame.left - 1 || r.right > frame.right + 1; }).map(node => node.getAttribute('aria-label') ?? node.className); });
      check(!cut.length, `setup cannot drift sideways, and nothing is cut at its side: ${cut.join(', ')}`);
    }
    for (const name of ['Powers', text.cards]) {
      const toggle = setup.getByRole('switch', { name, exact: true });
      if (await toggle.getAttribute('aria-checked') === 'true') await toggle.click();
    }
    const seats = await setup.locator('.setup-seat').evaluateAll(nodes => nodes.map(node => { const img = node.querySelector('.setup-figure img');
      return [node.querySelector('.setup-seat-who')?.textContent, node.querySelector('.setup-seat-copy strong')?.textContent, img?.getAttribute('src'), img?.complete && img.naturalWidth > 0 ? 'drawn' : 'no picture'].join(', '); }));
    check(seats.join(' | ') === `You (Black), ${kingDisplayName('Shadow')} King, /ui/pixel/king-shadow-b.webp, drawn | Friend (White), ${kingDisplayName('Spirit')} King, /ui/pixel/king-spirit-w.webp, drawn`, `each friend seat names its side and shows its king: ${seats.join(' | ')}`);
    check(await setup.locator('.setup-figure img').evaluateAll(nodes => nodes.every(node => !/grayscale/.test(getComputedStyle(node).filter))), 'a seat with a known side is not grey');
    check(await seatTints(setup) === ',', 'Powers off has no house tint');
    // A tint layer paints its full box on each frame of a sheet slide (WebKit CI, no GPU): no tint, no layer.
    const tintLayers = await setup.locator('.setup-figures').evaluate(node => ['::before', '::after'].map(part => getComputedStyle(node, part).content).join() + ' ' + getComputedStyle(node).isolation);
    check(tintLayers === 'none,none isolate', `no tint draws no tint layer: ${tintLayers}`);
    // Each extra layer under the slide costs the same CPU-only WebKit: the kings and the crest draw none, the row is static.
    const stone = await setup.locator('.setup-figures, .setup-figure, .setup-vs').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).position + ' ' + getComputedStyle(node, '::before').content).join());
    check(stone === 'static none,relative none,relative none,relative none', `the contact shadow and crest draw no layer: ${stone}`);
    // A layer that a king has must at least keep still: a slide then only copies it.
    const layers = await setup.locator('.setup-figure').evaluateAll(nodes => nodes.flatMap(node => ['::before', '::after'].map(part => { const css = getComputedStyle(node, part);
      return [css.animationName, css.transitionDuration, css.mixBlendMode, css.filter, css.backdropFilter, css.willChange].join(' '); })));
    check(layers.every(layer => layer === 'none 0s normal none none auto'), `a layer behind a king keeps still: ${[...new Set(layers)]}`);
    check(/^0s/.test(await tintTime(setup)), 'reduced motion: the tint has no transition');
    check(await feetLevel(setup), 'both kings share one ground line');
    // At 150% text a caption can wrap in one seat only: the kings still share one ground line. The figure box itself has no
    // picture: the plinth of the old panel stays away (menus.css).
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    const short = page.viewportSize().height <= 500;
    const grounds = await setup.locator('.setup-figure').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage.slice(0, 15)));
    check(grounds.length === 2 && grounds.every(image => image === 'none'), `the figure boxes draw no plinth: ${grounds}`);
    check(short || await feetLevel(setup), 'both kings share one ground line at 150% text');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await shot(page, 'friend-side');
  },
  async seat_tint(page, context, check) {
    // A known king has a quiet house tint only with Powers on. The Bot seat shows its random king (setup-table.ts), so both
    // seats have a tint. The tint changes in 180 ms (friend_side: reduced motion has none).
    await page.goto(CUSTOM); await page.waitForSelector('.play-home');
    await openSetup(page).click();
    const setup = page.locator('dialog.new-game-panel[open]'), powers = setup.getByRole('switch', { name: 'Powers', exact: true });
    await unfold(setup);
    if (await powers.getAttribute('aria-checked') !== 'true') await powers.click();
    // The tint name is the king ID; the seat shows the display name (king-label.ts).
    const houseOf = words => ['Frost', 'Flame', 'Stratus', 'Mud', 'Spirit', 'Shadow'].find(king => new RegExp(`^${kingDisplayName(king)} King$`, 'i').test(words.trim()))?.toLowerCase();
    const own = await setup.locator('#setup-own-king').innerText(), rival = await setup.locator('#setup-opponent-king').innerText();
    check(!!houseOf(own) && !!houseOf(rival) && await seatTints(setup) === `${houseOf(own)},${houseOf(rival)}`, `Powers on tints each known king: ${await seatTints(setup)} for ${own} and ${rival}`);
    // A short landscape seat row has no shared rows (menus.css, max-height 500px): a king label of two lines moves its
    // king there, as a wrapped caption can in friend_side at 150% text.
    check(page.viewportSize().height <= 500 || await feetLevel(setup), 'both kings share one ground line');
    check(/^0\.18s/.test(await tintTime(setup)), `the tint changes in 180 ms: ${await tintTime(setup)}`);
    await powers.click();
    check(await seatTints(setup) === ',', 'Powers off removes the tint');
  },
  async panel_refresh(page, context, check) {
    // A signed-in player opens the sheet of a match with a friend; a new invite arrives through the home poll and redraws Play.
    // The open sheet, its draft choice and the focus stay.
    const invites = [invite('i1', 'ada')];
    await signedIn(context, invites); await returning(context); // a first visit has no switches
    await page.goto(NEXT); await page.waitForSelector('.home-invite-row');
    const scene = await page.locator('.play-home .title-valley').elementHandle(), brand = await page.locator('.play-home .horizon').elementHandle();
    await friendDoor(page).click(); await page.waitForSelector('dialog.new-game-panel[open]');
    const powers = page.locator('dialog.new-game-panel').getByRole('switch', { name: 'Powers', exact: true }), was = await powers.getAttribute('aria-checked');
    await powers.click();
    invites.push(invite('i2', 'bo'));
    const refreshed = await page.waitForFunction(() => document.querySelectorAll('.home-invite-row').length === 2, null, { timeout: 15000 }).then(() => true, () => false);
    check(refreshed, 'a new invite redraws Play while the panel is open');
    check(await scene.evaluate(node => node === document.querySelector('.play-home .title-valley')) && await brand.evaluate(node => node === document.querySelector('.play-home .horizon')), 'the Home painting and title stay in place after the refresh');
    check(await page.locator('dialog.new-game-panel[open]').count() === 1, 'the panel stays open after the refresh');
    check(await powers.getAttribute('aria-checked') !== was, 'the draft choice stays after the refresh');
    check(await page.evaluate(() => !!document.activeElement?.closest('dialog.new-game-panel')), 'the focus stays in the panel after the refresh');
    await shot(page, 'panel-refresh');
    if (await page.locator('dialog.new-game-panel[open]').count()) {
      await page.locator('dialog.new-game-panel').getByRole('button', { name: backHome(), exact: true }).click();
      await page.waitForFunction(() => !history.state?.layer);
      check(await page.waitForFunction(() => document.activeElement?.matches('.play-home .home-friend')).then(() => true, () => false), 'Close returns the focus to the Friend door on the redrawn Play');
    }
    // The choices on Home stay too when the next invite arrives.
    await showSetup(page); await turn(page, 'powers', !await isOn(page, 'powers')); await pickLevel(page, text.club);
    const words = () => page.locator('.play-home').locator('.home-tile, .home-plate').allInnerTexts(), chosen = (await words()).join();
    invites.push(invite('i3', 'cy'));
    await page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/me/games', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    check(await tile(page, 'powers').isVisible() && (await words()).join() === chosen, `the switches, the kings and the level stay on Home after a refresh: ${chosen} then ${await words()}`);
  },
  async panel_first_invite(page, context, check) {
    // No games: Play shows the large Play button. The first invite redraws Play while the panel is open.
    const invites = [];
    await signedIn(context, invites);
    await page.goto(NEXT); await friendDoor(page).click(); await page.waitForSelector('dialog.new-game-panel[open]');
    invites.push(invite('i1', 'ada'));
    check(await page.waitForSelector('.home-invite-row', { timeout: 15000 }).then(() => true, () => false), 'the first invite redraws Play while the panel is open');
    check(await page.locator('dialog.new-game-panel[open]').count() === 1, 'the panel stays open after the first invite');
    await page.locator('dialog.new-game-panel').getByRole('button', { name: backHome(), exact: true }).click();
    const back = await page.waitForFunction(control => { const a = document.activeElement; return !!a?.matches(control) && a.isConnected && a.getClientRects().length > 0; }, '.play-home .home-friend', { timeout: 3000 }).then(() => true, () => false);
    check(back, 'Close returns the focus to the visible Friend door on the redrawn Play');
  },
  async panel_accept(page, context, check) {
    // Accept, then open the sheet of a friend before the reply. The reply opens the online game: the panel closes, and its history
    // entry becomes the game, so Back returns to Play.
    const invites = [invite('i1', 'ada')], game = '00000000-0000-4000-8000-000000000001';
    let release; const held = new Promise(done => { release = done; });
    await signedIn(context, invites, async json => { await held; invites.length = 0; return json({ game_id: game, revision: 1, status: 'setup', seat: 0, kind: 'person', action: 'wait', deadline_at: null }); });
    await page.goto(NEXT); await page.waitForSelector('.home-invite-row');
    const start = await page.evaluate(() => history.length);
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await friendDoor(page).click(); await page.waitForSelector('dialog.new-game-panel[open]');
    release();
    check(await page.waitForFunction(id => location.hash === `#online=${id}`, game).then(() => true, () => false), 'the late reply opens the online game');
    check(await page.waitForFunction(() => !document.querySelector('dialog.new-game-panel')).then(() => true, () => false), 'the panel leaves with the route change');
    check(await page.evaluate(n => !history.state?.layer && history.length === n + 1, start), 'the game replaces the panel history entry');
    await page.goBack();
    check(await page.waitForFunction(() => document.body.dataset.page === 'home' && !location.hash.startsWith('#online')).then(() => true, () => false), 'Back from the game returns to Play');
    check(await page.locator('dialog.new-game-panel').count() === 0, 'Back shows no panel');
  },
  async panel_close_race(page, context, check) {
    // Accept, open New game, then Close: the late reply arrives while the Back of Close is still pending. The game
    // opens after that Back and stays open.
    await panelRace(page, context, check, backHome(), '00000000-0000-4000-8000-000000000002');
  },
  async panel_start_race(page, context, check) {
    // The same order with Start match: the local start stops, and no local game is written.
    await panelRace(page, context, check, homeText.startGame, '00000000-0000-4000-8000-000000000003', { preload: true });
  },
  async panel_double_reopen(page, context, check) {
    // Close, then the Friend door twice before the Back lands: one panel opens after the Back, with one history entry.
    await page.goto(NEXT); await friendDoor(page).waitFor();
    await page.evaluate(() => {
      const back = history.back.bind(history); window.kdBacks = []; history.back = () => { window.kdBacks.push(back); };
      if (window.navigation) {
        const traverse = navigation.traverseTo.bind(navigation);
        navigation.traverseTo = key => {
          const committed = new Promise(done => { window.kdBacks.push(() => { traverse(key); done(); }); });
          return { committed, finished: committed };
        };
      }
    });
    const start = await page.evaluate(() => history.length), change = friendDoor(page), panel = page.locator('dialog.new-game-panel');
    await change.click(); await page.waitForSelector('dialog.new-game-panel[open]');
    await panel.getByRole('button', { name: backHome(), exact: true }).click();
    check(await page.waitForFunction(() => window.kdBacks.length === 1).then(() => true, () => false), 'the Back of Close is held');
    await change.click(); await change.click();
    check(await page.locator('dialog.new-game-panel[open]').count() === 0, 'both opens wait for the held Back');
    await page.evaluate(() => window.kdBacks.shift()());
    check(await page.waitForFunction(() => document.querySelectorAll('dialog.new-game-panel[open]').length === 1).then(() => true, () => false), 'one panel opens after the Back');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => document.querySelectorAll('dialog.new-game-panel').length === 1 && history.state?.layer === true), 'only one panel and one layer entry');
    await panel.getByRole('button', { name: backHome(), exact: true }).click();
    check(await page.waitForFunction(() => window.kdBacks.length === 1).then(() => true, () => false), 'the second Close holds one Back');
    await page.evaluate(() => window.kdBacks.shift()());
    check(await page.waitForFunction(n => !history.state?.layer && history.length === n + 1 && !document.querySelector('dialog.new-game-panel'), start).then(() => true, () => false), 'Play with no panel and no extra entry');
  },
  async panel_reopen_race(page, context, check) {
    // Close, a late reply, then New game again before the Back lands: the game opens; no panel opens over it.
    await panelRace(page, context, check, backHome(), '00000000-0000-4000-8000-000000000004', { reopen: true });
  },
  async you(page, context, check) {
    await page.goto(`${NEXT}#you`); await page.waitForSelector('dialog.settings-sheet[open]');
    const settings = (await order(page)).join(',');
    check(settings === SETTINGS, `settings keep one order: ${settings}`);
    check(await page.getByText('Motion speed', { exact: true }).count() === 0, 'no choice of a motion speed');
    check(await page.locator('[role="switch"]').evaluateAll(nodes => nodes.every(n => !n.hasAttribute('aria-describedby') && n.querySelectorAll('.kd-switch-copy > span').length === 0)), 'an empty switch description creates no empty note');
    // Sound is on by default (54ff36db6): each press changes the value, and the state word follows it.
    const sound = page.getByRole('switch', { name: text.sound, exact: true });
    const state = async () => `${await sound.getAttribute('aria-checked')} ${await sound.locator('.kd-switch-state').innerText()}`;
    const first = await state(); await sound.click(); const second = await state(); await sound.click();
    check(first === `true ${text.on}` && second === `false ${text.off}` && await state() === first, `the switch state word follows its value: ${first}, then ${second}, then ${await state()}`);
    // Decision 35: a touch screen gets no hover style. One known rule is open (the help tip in help.css).
    const loose = await page.evaluate(() => {
      const found = [], scan = (rules, hover = false) => { for (const rule of rules) {
        if (rule.selectorText?.includes(':hover') && !hover) found.push(rule.selectorText);
        if (rule.cssRules) scan(rule.cssRules, hover || !!rule.conditionText?.includes('(hover: hover)'));
      } };
      for (const sheet of document.styleSheets) scan(sheet.cssRules);
      return found;
    });
    check(loose.every(rule => rule === '.daylight-help-info:is(:hover, :focus-visible)::before'), `hover rules require a hover pointer: ${loose.join(' | ')}`);
    await shot(page, 'you');
  },
  // The Field Guide (owner, 2026-12-04) is a book of three sections. It fills the window: its panes scroll, the page does not.
  async guide(page, context, check, size) {
    const w = Number(size.split('x')[0]), narrow = w <= 736; // page.css: at 46em and below, the Cards section shows its list or one card
    await page.goto(`${NEXT}#guide`); await page.waitForSelector('.field-guide'); await page.evaluate(() => document.fonts.ready);
    // A section or entry change draws a new book; the old one leaves with .shell-departing.
    const book = page.locator(BOOK), sections = book.getByRole('toolbar', { name: 'Guide sections', exact: true }).getByRole('button'), rail = book.locator('nav.fg-rail'), folio = book.locator('.fg-folio:not(.motion-copy)');
    const bar = (await sections.evaluateAll(nodes => nodes.map(n => `${n.getAttribute('aria-label') ?? n.innerText.trim()}${n.getAttribute('aria-current') === 'page' ? '*' : ''}`))).join();
    check(bar === 'Pieces*,Kings,Cards,Rules', `the Guide opens on Pieces, with four sections: ${bar}`);
    const fills = () => book.evaluate(node => { const r = node.getBoundingClientRect(), root = document.documentElement; return Math.abs(r.width - innerWidth) < 1 && Math.abs(r.height - innerHeight) < 1 && root.scrollWidth <= innerWidth && root.scrollHeight <= innerHeight; });
    check(await fills(), 'the book fills the window, and the page does not scroll');
    check(await folio.isVisible() && await rail.isVisible() === !narrow, narrow ? 'a narrow window opens on the practice page alone' : 'a wide window shows the piece list and a piece');
    if (narrow) {
      await book.getByRole('button', { name: 'All pieces', exact: true }).click();
      check(await rail.isVisible() && !await folio.isVisible() && await rail.getByRole('button').count() === 12, 'All pieces shows the list of twelve pieces alone');
    }
    await rail.getByRole('button', { name: pieces[M].name, exact: true }).click();
    await book.getByRole('heading', { level: 2, name: pieces[M].name, exact: true }).waitFor();
    check(await folio.isVisible() && await rail.isVisible() === !narrow, narrow ? 'a narrow window shows the open piece alone' : 'a wide window keeps the piece list beside the open piece');
    check(await book.locator('nav.fg-rail[aria-label="Pieces"]').count() === 1, 'the named entry list is navigation');
    check(await rail.locator('button[aria-current="true"]').getAttribute('aria-label') === pieces[M].name, 'the entry list marks the open entry');
    check(await unbroken(page, book.locator('.fg-folio').locator('h2, .fg-headline, .fg-notes dt, .fg-notes dd, .fg-watch p')), 'entry text keeps each word on one line');
    await sections.nth(2).click(); await book.locator('nav.fg-rail[data-section="card"]').waitFor();
    check(await rail.isVisible() && await folio.isVisible() === !narrow, narrow ? 'a narrow window shows the card list alone' : 'a wide window shows the card list and a card');
    const card = rail.getByRole('button').first(), name = await card.getAttribute('aria-label');
    await card.click(); await book.getByRole('heading', { level: 2, name, exact: true }).waitFor();
    check(await folio.isVisible() && await rail.isVisible() === !narrow, narrow ? 'a narrow window shows the open card alone' : 'a wide window keeps the card list beside the open card');
    // The page has its size when the old book has left.
    await page.waitForFunction(() => !document.querySelector('.shell-departing'));
    check(await fills(), 'the book fills the window with a card open');
    await shot(page, 'guide-entry');
    const all = book.getByRole('button', { name: 'All cards', exact: true });
    if (!narrow) { check(!await all.count(), 'a wide window needs no way back to the list'); return; }
    await all.click();
    await book.locator('.fg-spread[data-card="list"]').waitFor();
    check(await rail.isVisible() && !await folio.isVisible(), 'All cards shows the card list again');
    await shot(page, 'guide-back');
  },
  // A reload keeps the open section and entry of the Field Guide.
  async guide_reload(page, context, check) {
    await page.goto(`${NEXT}#guide`);
    const book = page.locator(BOOK);
    await page.waitForSelector(BOOK);
    if (page.viewportSize().width <= 736) await book.getByRole('button', { name: 'All pieces', exact: true }).click(); // a narrow window opens on the practice page
    await book.locator('nav.fg-rail').getByRole('button', { name: pieces[M].name, exact: true }).click();
    const heading = book.getByRole('heading', { level: 2, name: pieces[M].name, exact: true });
    await heading.waitFor();
    await page.reload();
    check(await heading.waitFor().then(() => true, () => false), 'the Maester entry stays open after a reload');
    check(await book.getByRole('toolbar', { name: 'Guide sections', exact: true }).getByRole('button', { name: 'Pieces', exact: true }).getAttribute('aria-current') === 'page' && await book.locator('nav.fg-rail button[aria-current="true"]').getAttribute('aria-label') === pieces[M].name, 'the section bar and the entry list mark the open entry after a reload');
  },
  async home_piece_close(page, context, check) {
    // The card pool editor is a customizer (?custom=1); the default New Game shows the card gallery.
    await page.goto(CUSTOM); await openSetup(page).click(); await unfold(page.locator('dialog.new-game-panel[open]'));
    const preview = page.getByRole('button', { name: 'Edit cards', exact: true });
    await preview.press('Enter');
    // Cards are off at first, and the pool is then the fair band. The popup switch turns cards on with the full deal pool.
    await page.locator('dialog.new-game-panel[open] [data-focus="cards-sheet-switch"]').press('Space');
    const card = page.getByRole('button', { name: POWER_NAME.IceWall, exact: true });
    check(await card.getAttribute('aria-pressed') === 'true', 'the card is in the pool at first');
    await card.press('Space');
    check(await card.getAttribute('aria-pressed') === 'false', 'Space removes the card from the pool');
    const box = await card.boundingBox(); check(box.width >= 44 && box.height >= 44, 'The card is a 44 px target');
    check(await card.evaluate(n => n === document.activeElement), 'The card keeps focus after a change');
    await page.keyboard.press('Escape');
    check(await preview.evaluate(n => n === document.activeElement), 'Escape returns focus to the Cards preview');
    await page.goBack(); check(await page.locator('dialog[open]').count() === 0, 'Browser Back closes New game');
  },
  // Online notices with a control (decision of tweaks-2): the hand keeps one place under an open reader; the notice and
  // its controls show whole; Menu asks the server for the block state.
  async notice(page, context, check, size) {
    if (!['320x568', '360x640', '390x844', '667x375'].includes(size)) return 'skip';
    const portrait = size === '320x568' || size === '360x640', answer = { view: onlineView({ draw_offer: 1 }) };
    const longName = size === '360x640' || size === '390x844';
    if (longName) answer.view.opponent.handle = 'w'.repeat(20);
    let release; const held = new Promise(done => { release = done; }), blocks = [];
    await page.route(url => url.pathname === '/api/blocks', async route => { blocks.push(route.request().postDataJSON()); await held; return route.fulfill({ json: { blocked: true } }); });
    await openOnline(page, context, answer);
    const decline = page.locator('.play-game').getByRole('button', { name: /^Decline(?: draw)?$/ });
    await decline.waitFor();
    check(await page.locator('.play-game[data-online-action="true"]').count() === 1, 'a draw offer sets the mark');
    const before = await handTop(page);
    if (portrait || longName) {
      const faults = await noticeFaults(page);
      check(!faults.length, `the draw offer and its controls show whole: ${faults.join(', ')}`);
      const message = await page.locator('.online-status .play-turn-state').innerText();
      const brief = longName && await page.locator('.play-game[data-sword]').count();
      check(message === (brief ? 'Draw offered.' : `${answer.view.opponent.handle} offers a draw.`), 'one draw message for the current board');
    }
    await shot(page, 'draw-offer');
    await page.locator('.play-square[data-square="6"]').click();
    await page.locator('.play-reader .play-title', { hasText: 'Knight' }).waitFor();
    const reading = await handTop(page);
    check(reading === before, `the hand stays in place under a piece reader (${before} then ${reading})`);
    await shot(page, 'draw-offer-piece');
    await page.locator('.play-square[data-square="6"]').click();
    await decline.waitFor();
    check(await handTop(page) === before, 'the hand stays in place when the reader closes');
    // A card opens beside the offer: the hand stays, and a tap in the middle of the next card still reaches that card.
    const cards = page.locator('.play-hand > .play-card:not([aria-disabled="true"])');
    for (const at of [1, 0]) {
      const box = await cards.nth(at).boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      check(await page.waitForFunction(at => document.querySelectorAll('.play-hand > .play-card:not([aria-disabled="true"])')[at]?.getAttribute('aria-pressed') === 'true', at, { timeout: 3000 }).then(() => true, () => false), `a tap opens card ${at + 1} beside a draw offer`);
      check(await handTop(page) === before, 'the hand stays in place under an open card');
    }
    await page.keyboard.press('Escape');
    await decline.waitFor();
    if (size === '390x844') {
      await page.getByRole('button', { name: text.menu, exact: true }).click();
      const control = page.locator('dialog.game-menu-dialog[open] .online-menu-actions .kd-button').last();
      check(await control.evaluate(n => n.getAttribute('aria-busy') === 'true' && n.querySelector('[data-button-label]').textContent === 'Block player'), 'Menu shows a busy Block player while the server answer waits');
      release();
      check(await control.filter({ hasText: 'Unblock player' }).waitFor().then(() => true, () => false), 'Menu shows Unblock player for a blocked player');
      check(blocks.length === 1 && JSON.stringify(blocks[0]) === JSON.stringify({ game_id: ONLINE }), `Menu reads the block state once (${JSON.stringify(blocks)})`);
      await shot(page, 'menu-unblock');
      await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]', { state: 'detached' });
    }
    // The opponent's next read clears the offer: the mark goes with the notice.
    answer.view = onlineView({ revision: 8 });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    check(await page.waitForSelector('.play-game[data-online-action="false"]').then(() => true, () => false), 'the mark goes when the offer goes');
    if (!portrait) return;
    // A lost sign-in keeps the turn on this device.
    answer.status = 401;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('.online-status .kd-button', { hasText: 'Sign in again' }).waitFor({ state: 'attached' });
    // onlineRecovery awaits the sheet module after the board has drawn the button.
    await page.locator('dialog.people-sheet[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[open]', { state: 'detached' });
    { const faults = await noticeFaults(page); check(!faults.length, `the sign-in notice and its control show whole: ${faults.join(', ')}`); }
    await shot(page, 'notice-auth');
    // A saved send that this device cannot read: the turn needs a check, and Stop checking shows at once.
    const second = await context.newPage();
    await second.addInitScript(() => localStorage.setItem('kingdown.account-command.u-tester', 'not a receipt'));
    await openOnline(second, context, { view: onlineView() });
    await second.locator('.online-status .kd-button', { hasText: 'Stop checking' }).waitFor();
    { const faults = await noticeFaults(second); check(!faults.length, `the check notice and its controls show whole: ${faults.join(', ')}`); }
    await shot(second, 'notice-check');
    await second.close();
  },
  async menu(page, context, check, size) {
    await returning(context);
    await page.goto(NEXT); await startMatch(page); await ready(page);
    const before = await saved(page);
    await page.getByRole('button', { name: text.menu, exact: true }).click();
    // The game actions come first: the settings open below them.
    await page.locator('.menu-preferences summary').click();
    const settings = (await order(page)).join(',');
    check(settings === MENU_SETTINGS, `settings keep one order: ${settings}`);
    check(await page.locator('.menu-note').count() === 0, 'a healthy save shows no warning note in Menu');
    check(await page.locator('.menu-settings').evaluateAll(all => all.length === 2 && all.every(n => n.clientHeight >= 44)), 'at least one whole setting row fits');
    check(await unbroken(page, '.menu-settings [role="switch"]'), 'Menu labels keep each word on one line');
    const [w, h] = size.split('x').map(Number), landscape = w > h;
    await page.evaluate(landscape => {
      for (const [edge, value] of Object.entries(landscape ? { top: 0, left: 59, right: 59, bottom: 21 } : { top: 59, right: 0, left: 0, bottom: 34 })) document.documentElement.style.setProperty(`--safe-${edge}`, `${value}px`);
      window.dispatchEvent(new Event('resize'));
    }, landscape);
    const rect = await page.locator('.play-game').boundingBox();
    check(rect.x >= (landscape ? 59 : 0) && rect.y >= (landscape ? 0 : 59) && rect.x + rect.width <= w - (landscape ? 59 : 0) + 1 && rect.y + rect.height <= h - (landscape ? 21 : 34) + 1, 'the game and Menu use the safe-area variables');
    await page.waitForTimeout(200); await shot(page, 'safe-menu');
    await page.getByRole('button', { name: text.homeLabel, exact: true }).click(); await page.waitForSelector('.play-home');
    check(sameSave(await saved(page), before), 'an immediate Menu exit keeps the save');
    await startMatch(page); await ready(page);
    // New match in the menu leads to the choices on Home, and the saved match stays until Play asks.
    await page.getByRole('button', { name: text.menu, exact: true }).click(); await page.locator('dialog.game-menu-dialog[open]').getByRole('button', { name: NEW_MATCH_ITEM, exact: true }).click();
    check(await tile(page, 'powers').waitFor().then(() => true, () => false), 'New match in Menu shows the switches of Home');
    await startMatch(page); await ready(page);
    await resign(page);
    await page.waitForSelector('.play-result', { state: 'attached' });
    check(await page.locator('.play-result-actions .kd-button').evaluateAll(nodes => nodes.every(n => !getComputedStyle(n).textDecorationLine.includes('underline'))), 'result controls have no underline');
  },
  // A reload on the open result card shows it again, at rest, and writes nothing. Each other way back opens Home.
  async result_reload(page, context, check, size) {
    if (!['390x844', '1280x720'].includes(size)) return 'skip';
    const ended = (fen, moves, { player = 0, resigned = null } = {}) => {
      const game = new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []]));
      if (fen) game.load(game.context.fromFen(fen));
      for (const [from, to] of moves) { const draft = new DraftTurn(game); draft.stage(draft.at(parseSq(from), parseSq(to))[0]); draft.commit(); }
      return { ...snapshot(new DraftTurn(game), resigned, player, 125000), skill: 'casual', sound: true, pace: 'normal', gameAt: 500 };
    };
    const MATE = '7k/6pp/8/8/8/R7/8/6K1 w - - 0 1', KEY = 'kingdown.result';
    // The scroll above the board says You win or You lose (owner, 25 December), and the reason below it.
    const ends = [
      ['win', ended(MATE, [['a3', 'a8']]), 'You win', 'Your Rook gave checkmate on move 1.'],
      ['loss', ended(MATE, [['a3', 'a8']], { player: 1 }), 'You lose', 'The Rook gave checkmate on move 1.'],
      ['draw', ended('k7/8/8/8/8/8/1p6/K7 w - - 0 1', [['a1', 'b2']]), 'Draw', 'Neither side can checkmate.'],
      ['resign', ended('7k/7p/8/8/8/8/P7/K7 w - - 0 1', [['a2', 'a3']], { resigned: 0 }), 'You lose', 'You resigned.'],
      ['resign before a move', ended(null, [], { resigned: 0 }), 'You lose', 'You resigned.'],
    ];
    const markOf = save => `${save.gameAt}|${gameJSON(save)}`;
    await context.addInitScript(() => {
      window.kdSeen = { writes: [], moments: [] };
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) { if (key === 'kingdown.result') window.kdRead ??= performance.now(); return get.call(this, key); };
      // The first frame that shows the loading line, in ms after the page reads the mark.
      const line = () => requestAnimationFrame(() => { if (document.querySelector('.people-loading')) window.kdLine ??= performance.now() - window.kdRead; line(); });
      line();
      const set = Storage.prototype.setItem, animate = Element.prototype.animate, start = AudioBufferSourceNode.prototype.start;
      Storage.prototype.setItem = function (key, value) { if (this === localStorage) window.kdSeen.writes.push(key); return set.call(this, key, value); };
      Element.prototype.animate = function (...args) { window.kdSeen.moments.push(`animate ${this.className}`); return animate.apply(this, args); };
      // With Sound on, the page starts one silent sample on load to unlock audio (unlockSharedAudioContext, audio-context.ts): no sound.
      AudioBufferSourceNode.prototype.start = function (...args) { if (this.buffer?.length !== 1) window.kdSeen.moments.push('sound'); return start.apply(this, args); };
      new MutationObserver(records => { for (const { addedNodes } of records) for (const node of addedNodes) if (node instanceof Element && (node.matches('.play-sequence-skip, .play-versus, .play-home') || node.querySelector('.play-sequence-skip, .play-versus, .play-home'))) window.kdSeen.moments.push(node.className); }).observe(document, { childList: true, subtree: true });
    });
    const seed = (save, mark) => page.evaluate(([save, mark, key]) => {
      localStorage.setItem('kingdown.save', save); sessionStorage.removeItem(key); if (mark) sessionStorage.setItem(key, mark);
      history.replaceState(null, '', '#game');
    }, [JSON.stringify(save), mark, KEY]);
    const card = () => page.locator('.play-game:not([style*="hidden"]) .play-result').waitFor({ state: 'attached' });
    const home = async label => check(await page.waitForFunction(key => document.body.dataset.page === 'home' && document.querySelector('.play-home h1') && !document.querySelector('.play-result') && sessionStorage.getItem(key) === null, KEY, { timeout: 6000 }).then(() => true, () => false), label);
    const press = control => control.evaluate(node => node.click()); // the short result layout can hide a control
    // The invite link at the end of this case reads the service state for guest links (/api/status?guest=1).
    await context.route(url => url.pathname === '/api/status', statusClosed);
    await page.goto(NEXT); await page.waitForSelector('.play-home h1');
    for (const [name, save, title, cause] of ends) {
      await seed(save, markOf(save)); await page.reload(); await card(); await page.waitForTimeout(800);
      const words = await page.locator('.play-result').evaluate(n => [n.querySelector('h3').textContent, n.querySelector('.play-result-cause').textContent]);
      check(words.join('|') === `${title}|${cause}`, `${name}: the card shows its own result: ${words}`);
      const seen = await page.evaluate(() => window.kdSeen); seen.moments = seen.moments.filter(what => what !== 'animate rival-bust'); // his portrait lives behind the scroll
      check(seen.moments.length === 0, `${name}: the card comes at rest, with no Home before it: ${seen.moments}`);
      check(!seen.writes.some(key => ['kingdown.save', 'kingdown.sync'].includes(key)) && await saved(page) === JSON.stringify(save), `${name}: no second record: ${seen.writes}`);
      check(await page.evaluate(() => !(window.kdLine < 250)), `${name}: the loading line does not flash: ${await page.evaluate(() => window.kdLine)} ms`);
      check(await page.evaluate(() => document.activeElement?.closest('.play-result-actions') !== null), `${name}: the first action has the focus`);
      check((await page.locator('.play-game').getAttribute('data-moment')) === ({ win: 'win', loss: 'loss' }[name] ?? null), `${name}: the board has the light of its result`);
      if (name === 'win') await page.screenshot({ path: join(out, `reload-result-${size.split('x')[0]}.png`) });
      await press(page.locator('.play-result-actions .kd-button', { hasText: 'Home' })); await home(`${name}: Home clears the mark`);
      await page.reload(); await home(`${name}: a reload after Home opens Home`);
      await seed(save, null); await page.reload(); await home(`${name}: no mark opens Home`);
      await seed(save, markOf(save)); await page.goto(`${NEXT}?visit`); await home(`${name}: a new visit to the tab opens Home`);
      // Play again of the restored card: the same level and the other side, as on the first open.
      await seed(save, markOf(save)); await page.reload(); await card();
      await press(page.locator('.play-result').locator('.kd-button', { hasText: AGAIN }));
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save')).resigned === null && !document.querySelector('.play-result'));
      const next = JSON.parse(await saved(page));
      check(next.skill === 'casual' && next[save.white === 'human' ? 'black' : 'white'] === 'human', `${name}: Play again keeps the level and swaps the side: ${next.skill} ${next.white}`);
      check(await page.evaluate(key => sessionStorage.getItem(key) === null, KEY), `${name}: Play again clears the mark`);
    }
    // The player's own checkmate, then a reload keeps the mark; Back opens Home.
    await page.evaluate(save => { localStorage.setItem('kingdown.save', save); location.hash = ''; }, JSON.stringify({ ...ends[0][1], moves: [] }));
    await page.goto(`${NEXT}?play`); await page.locator('.home-resume').click(); await ready(page);
    await page.locator('.play-square[data-square="16"]').click(); await page.locator('.play-square[data-square="56"]').click();
    await page.getByRole('button', { name: text.finish, exact: true }).click(); await card();
    check(await page.evaluate(key => sessionStorage.getItem(key) !== null, KEY), 'the open card sets the mark');
    const entries = await page.evaluate(() => history.length);
    await page.reload(); await card();
    check(await page.evaluate(() => history.length) === entries, 'a reload adds no history entry');
    await page.goBack(); await home('Back from the restored card opens Home');
    if (size !== '1280x720') return;
    // The restore waits for the board code: `reload` returns while the code is held, and `free` lets it load.
    const [, win] = ends[0], BOARD = /\/assets\/board-api-[\w-]+\.js$/;
    let asked, free;
    const held = async (pattern, run) => {
      const open = new Promise(done => { free = done; });
      asked = 0;
      await context.route(pattern, async route => { asked++; await open; await route.continue().catch(() => {}); });
      await run(); free(); await context.unroute(pattern);
    };
    const reload = async () => {
      const before = asked; await page.reload({ waitUntil: 'commit' });
      const end = Date.now() + 8000; while (asked === before && Date.now() < end) await page.waitForTimeout(20);
      check(asked > before, 'the reload asks for the board code');
      check(await page.waitForFunction(() => window.kdRead, null, { timeout: 2000 }).then(() => true, () => false), 'the reload reads the mark');
    };
    const card2 = async label => check(await page.locator('.play-game:not([style*="hidden"]) .play-result').waitFor({ state: 'attached', timeout: 6000 }).then(() => true, () => false), label);
    await held(BOARD, async () => {
      await seed(win, markOf(win)); await reload();
      check(await page.locator('.people-loading').waitFor({ timeout: 3000 }).then(() => true, () => false), 'a slow load shows the loading line');
      check(await page.evaluate(() => location.hash) === '#game', 'the address of the game stays during the load');
      await reload(); check(await page.evaluate(() => location.hash) === '#game', 'a second reload keeps the address');
    });
    await card2('a second reload during the load shows the card'); check(await page.locator('.people-loading').count() === 0, 'the loading line goes when the board opens');
    // Another tab replaces the save during the load; the same moves at another time are another game.
    const again = { ...win, gameAt: win.gameAt + 1 };
    await held(BOARD, async () => { await seed(win, markOf(win)); await reload(); await page.evaluate(save => localStorage.setItem('kingdown.save', save), JSON.stringify(again)); });
    await home('a save that another tab replaces during the load opens Home');
    await seed(again, markOf(win)); await page.reload(); await home('the same moves in a later game open Home');
    // Back during the load: Home stays, and its entry does too.
    await page.goto(`${NEXT}?back`); await page.waitForSelector('.play-home h1');
    await held(BOARD, async () => {
      await seed(win, null); await page.evaluate(([mark, key]) => { history.replaceState({ shell: { place: 'play' }, key: 'home' }, '', location.pathname); history.pushState({ shell: { place: 'game' }, key: 'game' }, '', '#game'); sessionStorage.setItem(key, mark); }, [markOf(win), KEY]);
      await reload(); await page.evaluate(() => history.back()); await page.waitForFunction(() => location.hash !== '#game');
    });
    await page.waitForTimeout(600); await home('Back during the load opens Home'); check(await page.evaluate(() => location.hash !== '#game' && history.state.key === 'home'), 'Back during the load keeps the Home entry');
    // A new visit with a copied mark is not a reload.
    await seed(win, markOf(win)); await page.goto(`${NEXT}?copied#game`); await home('a new visit with a copied mark opens Home');
    // An invite link that opens during the load keeps its route, also when its own page is slow.
    await seed(win, markOf(win)); let letGo; const slow = new Promise(done => { letGo = done; });
    await context.route(/\/assets\/landing-[\w-]+\.js$/, async route => { await slow; await route.continue(); });
    await held(BOARD, async () => { await reload(); await page.evaluate(() => { location.hash = '#join=abcdefgh'; }); });
    await page.waitForTimeout(600);
    check(await page.evaluate(() => location.hash) === '#join=abcdefgh', `an invite link that opens during the load keeps its route: ${await page.evaluate(() => location.hash)}`);
    letGo(); check(await page.waitForFunction(() => document.body.dataset.page === 'join' && !document.querySelector('.people-loading, .play-home, .play-result')).then(() => true, () => false), 'the invite page opens after the load');
  },
  async rematch_art(page, context, check) {

    // Rematch must request a king still that the first game does not use. A rematch keeps both kings and changes sides
    // (main.ts), so it needs the other still of each king. Two equal kings have both stills from the first game, and
    // then no request is sure: the Bot gets a king that is not the player's king.
    await context.addInitScript(() => localStorage.setItem('kingdown.setup', 'powers'));
    await returning(context);
    await page.goto(PAPER); await showSetup(page); await turn(page, 'powers', true);
    await pickKing(page, 'other', /Shadow/.test(await plate(page, 'own').innerText()) ? 'Frost' : 'Shadow');
    await play(page).click(); await ready(page);
    await resign(page);
    await page.waitForSelector('.play-result', { state: 'attached' });
    let failed = 0; await context.route('**/ui/pieces/*.webp', r => { failed++; return r.abort(); });
    // The base result layout has no height at 667x375. This case tests the retained board callback only.
    const rematch = page.locator('.play-result').locator('button', { hasText: AGAIN });
    if (await rematch.isVisible()) await rematch.click(); else await rematch.evaluate(n => n.click());
    await ready(page);
    check(failed > 0, 'the rematch asks for a new still');
    check(await page.locator('.play-board-host canvas').isVisible(), 'the board draws after a rematch art fault');
    await page.locator('.play-game[data-state="ready"] .play-board-host[data-figures="paper"]').waitFor();
    const missing = await checkBodies(page, 'rematch-art-kings').then(() => '', error => error.message);
    check(!missing, `both kings stand after a rematch art fault: ${missing}`);
    check(await page.locator('.play-fault').count() === 0, 'the rematch can play after a failed still');
    await shot(page, 'rematch-art');
  },
};
try {
  const only = process.env.MENUS_CASES ? process.env.MENUS_CASES.split(',') : null;
  const list = !process.env.MENUS_SIZES && only?.length === 1 && only[0] === 'notice'
    ? ['320x568', '360x640', '390x844', '667x375'] : sizes;
  for (const size of list) for (const [name, run] of Object.entries(cases)) {
    if (only && !only.includes(name)) continue;
    // These cases hold or fail the board code or the piece art. The launch worker (src/interface/platform.ts:46) takes
    // control of the page some time after the first load; from then on it answers these requests, and a route of the
    // check does not see a request that a worker answers.
    const workers = ['code_fault', 'result_reload', 'home_art', 'rematch_art'].includes(name) ? 'block' : 'allow';
    const [width, height] = size.split('x').map(Number), context = await browser.newContext({ viewport: { width, height }, reducedMotion: ['guide', 'home_art', 'seat_tint', 'result_reload'].includes(name) ? 'no-preference' : 'reduce', serviceWorkers: workers });
    // The launch page shows a notice to a returning player and waits for Continue (src/interface/platform.ts). These cases test
    // the menus, so each one starts past the notice.
    await context.addInitScript(() => localStorage.setItem('kingdown.solo-launch-seen', '1'));
    const page = await context.newPage(), failures = [], errors = [];
    page.setDefaultTimeout(12000);
    // join_loading: the stand-in has no invite, so the preview read is a 404 (the case checks that no other path is).
    const known = name === 'join_loading' ? /^Failed to load resource: the server responded with a status of 404 \(Not Found\)$/ : null;
    const trapped = trapErrors(page, known ? [{ pattern: known.source, reason: 'the stand-in has no invite preview' }] : []);
    page.on('console', m => { if (m.type() === 'error' && !known?.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    const check = (ok, label) => { if (!ok) failures.push(label); };
    let skipped = false;
    try { skipped = await run(page, context, check, size) === 'skip'; } catch (e) { failures.push(String(e)); }
    if (skipped) { console.log(`SKIP ${size} ${name} (not run at this size)`); await context.close(); continue; }
    // Only these fault cases deliberately abort requests (notice: a 401 read and the aborted account project). A page exception is never expected.
    const offline = ['offline_sign_in', 'offline_signed_out'].includes(name);
    if (!['code_fault', 'font_fault', 'home_art', 'rematch_art', 'notice'].includes(name) && !offline) {
      try { assertNoErrors(trapped); } catch (e) { failures.push(String(e)); }
      check(errors.length === 0, `no console error: ${errors.join('; ')}`);
    } else check(!errors.some(e => !(offline ? /Failed to load resource|Load failed|net::ERR_FAILED|net::ERR_INTERNET_DISCONNECTED/ : /Failed to load resource|Load failed|net::ERR_FAILED/).test(e)), `only blocked requests fail: ${errors.join('; ')}`);
    const result = { size, name, failures, errors }; results.push(result);
    console.log(`${failures.length ? 'FAIL' : 'PASS'} ${size} ${name} ${failures.join(' | ')}`);
    await context.close();
  }
} finally { await browser.close(); writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2)); }
if (!results.length) console.error('FAIL no menu cases ran');
process.exitCode = !results.length || results.some(r => r.failures.length) ? 1 : 0;
