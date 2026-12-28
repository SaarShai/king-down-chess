import assert from 'node:assert/strict';
import { CHECK_SITE_ENV, env, launch, sheetRests, shot } from './lib/checks.mjs';
import { openFriendSetup, setupTable } from './lib/daylight-home-check.mjs';
import { AGAIN, DOUBLE_TAP, EARLIER, guideFromScroll, LOOK_BACK, NOW, pickLevel, play, resign, returning, showSetup, tile } from './lib/screen-names.mjs';

const site = new URL('/next.html', env('PLAYABLE_URL'));
// The inline tiles, saved rows, Settings sheet and classic replay belong to the earlier Home.
const url = new URL('?look=before', site);
const fake = CHECK_SITE_ENV.VITE_SUPABASE_URL;
const button = (where, name) => where.getByRole('button', { name, exact: true });
const home = page => page.locator('.play-home:not(.shell-departing)');
const settings = page => page.locator('dialog.settings-sheet[open]');
const account = page => settings(page).locator('.settings-account');
const signIn = where => button(where, 'Sign in');
const sheet = page => page.locator('dialog.account-sign-in[open]');
const menu = page => page.locator('dialog.game-menu-dialog[open]');
const openSettings = page => home(page).locator('.home-settings-btn').click();
// A section or entry change draws a new book. The old one leaves with .shell-departing.
const BOOK = '.field-guide:not(.shell-departing)';
const learnMap = page => page.locator('.kd-learn-map');
/** Learn is the one door of Home to the exercises, the Guide and its film: Home, Learn, then a section of the Guide. */
const openGuide = async (page, section) => {
  await home(page).locator('.home-learn').click();
  await learnMap(page).waitFor();
  await button(learnMap(page), section).click();
  await page.waitForURL(u => u.pathname === '/next.html' && u.hash === '#guide');
};
const guideSection = (book, name) => button(book.getByRole('toolbar', { name: 'Guide sections', exact: true }), name);
const settingsOrder = ['pieces', 'coords', 'danger', 'sound', 'music', 'voices', 'vibration', 'pause'];
// The menu of a match: five settings in sight, and the rest under More settings.
const menuOrder = ['sound', 'music', 'voices', 'danger', 'pieces', 'coords', 'vibration', 'pause'];
const soloSave = JSON.stringify({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', rules: { kings: [null, null], hands: [[], []] }, pace: 'off' });
// White plays a2-a3; Black then mates with Qd8-h4.
const mateSave = JSON.stringify({ back: '', fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR w KQkq - 0 3', moves: [], white: 'human', black: 'ai', skill: 'club', pace: 'normal', sound: false, rules: { kings: [null, null], hands: [[], []] } });

async function oneDialog(page, dialog) {
  await dialog.waitFor();
  await sheetRests(page);
  assert.equal(await page.locator('dialog[open]').count(), 1);
  assert.equal(await page.evaluate(() => !!history.state?.layer), true);
}
async function noDialog(page) {
  await page.waitForFunction(() => !history.state?.layer && !document.querySelector('dialog[open]'));
}
async function focusIs(control) {
  const page = control.page(), selector = await control.evaluate(node => '.' + [...node.classList].at(-1));
  await page.waitForFunction(selector => document.activeElement?.matches(selector), selector).catch(async () => {
    throw new Error(`the focus stands on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}, not on ${selector}`);
  });
}

async function testSite(context, providerReturn) {
  const authPaths = [];
  const providerReplies = [];
  const json = (route, body, status = 200) => route.fulfill({ status, json: body, headers: {
    'access-control-allow-origin': url.origin,
    'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type, prefer, accept-profile, content-profile, x-supabase-api-version',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  } });
  await context.route('**/*', route => {
    const address = new URL(route.request().url());
    return [url.origin, fake].includes(address.origin) ? route.continue() : route.abort();
  });
  await context.route(fake + '/**', async route => {
    if (route.request().method() === 'OPTIONS') return json(route, {});
    const address = new URL(route.request().url()), path = address.pathname;
    authPaths.push(path);
    const now = Math.floor(Date.now() / 1000), user = {
      id: 'u-tester', aud: 'authenticated', role: 'authenticated', email: 'tester@example.test',
      app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
    };
    const session = { access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 600, expires_at: now + 600, user };
    if (path.endsWith('/settings')) {
      const { status = 200, delay = 0 } = providerReplies.shift() ?? {};
      if (delay) await new Promise(done => setTimeout(done, delay));
      return json(route, { external: { google: true, github: true, facebook: true, email: true } }, status);
    }
    if (path.endsWith('/authorize')) {
      const callback = new URL(address.searchParams.get('redirect_to'));
      assert.equal(callback.origin, url.origin);
      assert(callback.searchParams.has('sb_flow_id'));
      callback.searchParams.set(providerReturn === 'fail' ? 'error' : 'code', providerReturn === 'fail' ? 'access_denied' : 'local-proof-code');
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(callback.href)})</script>` });
    }
    if (path.endsWith('/token')) {
      const input = route.request().postDataJSON();
      assert.equal(address.searchParams.get('grant_type'), 'pkce');
      assert.equal(input.auth_code, 'local-proof-code');
      assert(input.code_verifier);
      return json(route, session);
    }
    if (path.endsWith('/verify')) return json(route, session);
    if (path.endsWith('/user')) return json(route, user);
    return json(route, path.startsWith('/rest/') && route.request().method() === 'GET' ? [] : {});
  });
  let settingsStatus = 200;
  let waiting;
  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/status') {
      return json(route, { account_access: 'open', valid_for_ms: 5000 });
    }
    if (path === '/api/me/settings') return json(route, { settings: {}, me: { handle: providerReturn === 'needs-name' ? null : 'tester', icon: null } }, settingsStatus);
    if (path === '/api/me/games') return json(route, { games: [], invitations: [] });
    if (path === '/api/me/record') return json(route, { handle: 'tester', icon: null, record: {}, blocks: [], history: [] });
    if (waiting && path === '/api/games/' + waiting.game_id && route.request().method() === 'GET') return json(route, waiting);
    if (path === '/api/games' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      assert.equal(input.open_link, true);
      waiting = { game_id: '11111111-1111-4111-8111-111111111111', status: 'waiting', kind: 'friend', seat: 0, revision: 0, options: input.options };
      return json(route, {
        view: waiting,
        invite: { token: 'local-proof-invite' },
      });
    }
    return route.abort();
  });
  return { authPaths, providerReplies, failSettings: () => { settingsStatus = 503; }, restoreSettings: () => { settingsStatus = 200; } };
}

const failures = [];
for (const channel of ['webkit', 'chromium']) {
  const phone = channel === 'webkit';
  const browser = await launch({ channel });
  const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const capture = async (page, name) => {
    if (phone) {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await shot(page, name, { animations: 'disabled' });
    }
  };
  async function run(name, task, options = {}) {
    const { providerReturn, ...browserOptions } = options;
    const context = await browser.newContext({
      viewport, hasTouch: true, isMobile: phone, deviceScaleFactor: phone ? 2 : 1,
      colorScheme: 'light', serviceWorkers: 'block', ...browserOptions,
    });
    try {
      await context.addInitScript(() => localStorage.setItem('kingdown.solo-launch-seen', '1'));
      const fakeSite = await testSite(context, providerReturn);
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(7000);
      // WebKit reports a load of this site that a reload or a navigation cancels as a page error. A refused load of
      // another origin still fails the case.
      page.on('pageerror', error => {
        // WebKit also reports a ResizeObserver that resizes again in the same frame: no error, as entry.ts says too.
        if (channel === 'webkit' && /^ResizeObserver loop completed with undelivered notifications\.?$/.test(error.message)) return;
        if (channel === 'webkit' && error.message.includes(`/${url.host}/`) && error.message.endsWith(' due to access control checks.')) return;
        errors.push(error.message);
      });
      await task(page, fakeSite);
      assert.deepEqual(errors, []);
      console.log(`PASS ${channel} ${viewport.width}x${viewport.height} ${name}`);
    } catch (error) {
      failures.push(error);
      console.error(`FAIL ${channel} ${name}`, error);
    } finally { await context.close(); }
  }
  try {
    await run('The hall returns from the setup sheet and Learn', async page => {
      await returning(page);
      await page.goto(site.href);
      await showSetup(page);
      const dialog = page.locator('dialog.look-page[open]');
      await oneDialog(page, dialog);
      await page.keyboard.press('Escape');
      await noDialog(page);
      await home(page).locator('.home-learn').click();
      await dialog.locator('[data-key="seal-1"]').waitFor();
      assert.equal(new URL(page.url()).hash, '#learn');
      await page.goBack();
      await noDialog(page);
      await play(page).waitFor();
    }, { reducedMotion: 'reduce' });

    await run('Home has room for all actions', async page => {
      await returning(page);
      await page.goto(url.href);
      await tile(page, 'powers').waitFor();
      const sizes = phone ? [[320, 568], [360, 640], [390, 844], [844, 390]] : [[718, 937], [768, 1024], [1280, 800], [1920, 1080]];
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(async height => {
          document.documentElement.style.setProperty('--safe-top', height === 844 ? '44px' : '0px');
          document.documentElement.style.setProperty('--safe-bottom', height === 844 ? '34px' : '0px');
          await document.fonts.ready;
        }, height);
        const bounds = selector => home(page).locator(selector).boundingBox();
        const title = await bounds('.table-title img');
        assert(title && title.width && title.height, `the title is visible at ${width}x${height}`);
        const occupied = [['title', title]];
        // The exercises open from Play and Learn, so the cover holds no puzzle board (b49b576da).
        assert.equal(await home(page).locator('.seal-board').count(), 0, 'the cover shows no puzzle board');
        // Learn is the one door to the exercises, the Guide and the film (home.test.ts): the cover has no button of their own.
        assert.equal(await home(page).locator(':is(.home-film, .home-practice, .home-guide):visible').count(), 0, 'Learn is the only door to the Guide');
        for (const name of ['.home-settings-btn', '.home-plate[data-seat=own]', '.home-plate[data-seat=other]', '.home-tile[data-tile=powers]', '.home-tile[data-tile=cards]', '.home-tile[data-tile=clock]', '.home-quick', '.home-friend', '.home-daily-btn', '.home-learn']) {
          const box = await bounds(name);
          assert(box && box.height >= 44 && box.width >= 44 && box.x >= 0 && box.y >= 0 &&
            box.x + box.width <= width + 1 && box.y + box.height <= height + 1, `${name} fits ${width}×${height}`);
          for (const [other, rect] of occupied) {
            assert(box.x >= rect.x + rect.width || rect.x >= box.x + box.width ||
              box.y >= rect.y + rect.height || rect.y >= box.y + box.height, `${name} clears ${other} at ${width}×${height}`);
          }
          occupied.push([name, box]);
        }
        await shot(page, `home-${width}x${height}`, { animations: 'disabled' });
      }
      // What left the cover has the same room behind Learn: the next exercise, the three doors of the Guide and the way back,
      // then the film in the head of the Guide.
      const room = async (where, names, at, scrolls) => {
        const occupied = [];
        for (const name of names) {
          const control = button(where, name);
          if (scrolls) await control.scrollIntoViewIfNeeded();
          const box = await control.boundingBox();
          assert(box && box.height >= 44 && box.width >= 44 && box.x >= 0 && box.y >= 0 && box.x + box.width <= at.width + 1 && box.y + box.height <= at.height + 1,
            `${name} fits ${at.width}×${at.height}: ${JSON.stringify(box)}`);
          await control.click({ trial: true });
          if (!scrolls) for (const [other, rect] of occupied) assert(box.x >= rect.x + rect.width || rect.x >= box.x + box.width ||
            box.y >= rect.y + rect.height || rect.y >= box.y + box.height, `${name} clears ${other} at ${at.width}×${at.height}`);
          occupied.push([name, box]);
        }
      };
      await home(page).locator('.home-learn').click();
      await learnMap(page).waitFor();
      const next = (await learnMap(page).locator('.kd-gauntlet-primary').innerText()).trim();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await room(learnMap(page), [next, 'Pieces', 'Kings', 'Cards', 'Home'], { width, height }, true);
        await shot(page, `learn-${width}x${height}`, { animations: 'disabled' });
      }
      await button(learnMap(page), 'Pieces').click();
      await page.waitForURL(u => u.pathname === '/next.html' && u.hash === '#guide');
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await room(page.locator(BOOK), ['Learn', 'Watch the intro', 'Pieces', 'Kings', 'Cards', 'Rules'], { width, height }, false);
        await shot(page, `guide-${width}x${height}`, { animations: 'disabled' });
      }
    }, { reducedMotion: 'reduce' });

    await run('Home setup, Guide, and settings each have one owner', async page => {
      await page.goto(url.href);
      await openFriendSetup(page);
      const setup = setupTable(page);
      await oneDialog(page, setup);
      assert.equal(await setup.locator('.setup-table').getAttribute('data-opponent'), 'person');
      assert.equal(await setup.getByRole('radio', { name: /^(Bot|Friend)$/ }).count(), 0, 'no second place to choose the opponent');
      await page.goBack();
      await noDialog(page);
      await openGuide(page, 'Pieces');
      const book = page.locator(BOOK);
      assert.equal(await guideSection(book, 'Pieces').getAttribute('aria-current'), 'page', 'the door Pieces opens Pieces');
      await guideSection(book, 'Cards').click();
      await button(book.locator('nav.fg-rail'), 'Freeze').click();
      await book.getByRole('heading', { level: 2, name: 'Freeze', exact: true }).waitFor();
      await noDialog(page);
      if (phone) { await button(book, 'All cards').click(); await book.locator('.fg-spread[data-card="list"]').waitFor(); }
      await button(book, 'Learn').click();
      await button(learnMap(page), 'Home').click();
      await home(page).waitFor();
      await focusIs(home(page).locator('.home-learn')); // the control that opened the way to the Guide
      await openSettings(page);
      await oneDialog(page, settings(page));
      assert.deepEqual(await settings(page).locator('[data-setting]').evaluateAll(rows => rows.map(row => row.dataset.setting)), settingsOrder);
      assert.deepEqual(await settings(page).locator('.about-inline a').allTextContents(), ['Privacy', 'Terms', 'Support', 'Credits']);
      await capture(page, 'account-settings');
      if (phone) await page.keyboard.press('Escape'); else await page.mouse.click(2, 2);
      await noDialog(page);
      await focusIs(home(page).locator('.home-settings-btn'));
      await page.goto(url.href + '#you');
      await oneDialog(page, settings(page));
      await page.goBack();
      await noDialog(page);
      assert.equal(new URL(page.url()).hash, '#play');
    }, { reducedMotion: 'reduce' });

    await run('Play checks for a new save and starts the match that Home shows', async page => {
      await returning(page);
      await page.goto(url.href);
      await tile(page, 'powers').waitFor();
      assert.equal(await page.locator('dialog[open]').count(), 0, 'the choices of a match stand on Home');
      await play(page).evaluate((play, save) => {
        localStorage.setItem('kingdown.save', save);
        play.click();
      }, soloSave);
      await page.getByRole('heading', { name: 'Start a new match?' }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), soloSave);
      await page.evaluate(() => localStorage.removeItem('kingdown.save'));
      // Sound is on by default, so the sound files load now; WebKit reports a load that a reload cuts as a page error.
      await page.waitForLoadState('networkidle');
      await page.reload();
      await play(page).click();
      await page.waitForSelector('.play-grid:not([inert])');
      await noDialog(page);
      assert.equal(await page.locator('.match-scroll .scroll-move').count(), 0);
      await button(page, 'Menu').click();
      await oneDialog(page, menu(page));
      assert.equal(await button(menu(page), 'Move history').count(), 0);
      assert.equal(await menu(page).locator('.menu-note').count(), 0);
    }, { reducedMotion: 'reduce' });

    await run('Menu, Guide, History and result actions keep the game route', async page => {
      await page.addInitScript(save => {
        if (!localStorage.getItem('kingdown.save')) localStorage.setItem('kingdown.save', save);
        localStorage.setItem('kingdown.hand', 'ribbon');
        // This returning player has already tried powers.
        localStorage.setItem('kingdown.progress', JSON.stringify({ games: 1, tried: true }));
      }, soloSave);
      await page.goto(url.href);
      await home(page).locator('.home-resume').click();
      await page.waitForSelector('.play-grid:not([inert])');
      await page.locator('.play-board-host').evaluate(board => { window.testBoard = board; });
      assert.equal(await page.locator('.play-game').getAttribute('data-hand'), 'hand');
      // Your scroll keeps the whole match (scroll.ts): a press opens the list, one move on each line. Look back shows the board one move back.
      const scrollWorks = async at => {
        const scroll = page.locator('.match-scroll'), game = page.locator('.play-game'), marked = scroll.locator('.scroll-move[aria-current="step"]');
        await button(game, LOOK_BACK).waitFor();
        const box = await scroll.boundingBox(), { width, height } = page.viewportSize();
        assert(box.height >= 44 && box.width >= 200 && box.x >= -1 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= height, `the scroll fits ${at}: ${JSON.stringify(box)}`);
        // A press on the paper opens the list and a second one closes it. Each move has a line of its own, and the newest one is marked.
        await scroll.click();
        await page.waitForFunction(() => document.querySelector('.match-scroll')?.hasAttribute('data-open'));
        const rows = await scroll.locator('.scroll-move').evaluateAll(moves => moves.map(move => { const { top, bottom, height } = move.getBoundingClientRect(); return { top, bottom, height }; }));
        assert.equal(rows.length, 2);
        assert.ok(rows[0].bottom <= rows[1].top + 1, `one move on each line at ${at}: ${JSON.stringify(rows)}`);
        assert.equal(await marked.getAttribute('data-step'), '2', 'the newest move is marked');
        await page.waitForTimeout(DOUBLE_TAP);
        await button(game, 'Close').click();
        await page.waitForFunction(() => !document.querySelector('.match-scroll').hasAttribute('data-open'));
        // Look back: Earlier and Later step through the match, Now comes home, and so does Escape.
        const looking = on => page.waitForFunction(on => ('looking' in document.querySelector('.play-game').dataset) === on, on);
        await page.waitForTimeout(DOUBLE_TAP);
        await button(game, LOOK_BACK).click(); await looking(true);
        for (const name of [EARLIER, 'Later', NOW]) assert.ok(await button(game, name).isVisible(), `${name} stands under the scroll at ${at}`);
        await button(game, NOW).click(); await looking(false);
        await page.waitForTimeout(DOUBLE_TAP);
        await button(game, LOOK_BACK).click(); await looking(true);
        assert.match(await marked.getAttribute('aria-label'), /e4/, 'one step back marks the move that stands there');
        await page.keyboard.press('Escape'); await looking(false);
        assert.equal(await marked.getAttribute('data-step'), '2');
        assert.match(await page.locator('.play-square[data-square="36"]').getAttribute('aria-label'), /Pawn/, 'the board comes back to now');
      };
      await scrollWorks(`${viewport.width} px`);
      assert.equal(await button(page, 'Rule').count(), 0);
      if (phone) {
        await page.setViewportSize({ width: 360, height: 640 });
        await scrollWorks('360 px');
        await page.setViewportSize(viewport);
      }
      const sameBoard = () => page.locator('.play-board-host').evaluate(board => board === window.testBoard);
      const menuButton = button(page.locator('.play-opp'), 'Menu');
      const openMenu = async () => { await menuButton.click(); await oneDialog(page, menu(page)); };
      await openMenu();
      assert.deepEqual(await menu(page).locator('[data-setting]').evaluateAll(rows => rows.map(row => row.dataset.setting)), menuOrder);
      await capture(page, 'game-menu');
      // A compact phone can reach Resign through vertical scrolling. Each control keeps a 44 px tap height.
      try {
        for (const size of [{ width: 320, height: 568 }, { width: 375, height: 667 }]) {
          const label = `${size.width}x${size.height}`;
          await page.setViewportSize(size);
          const body = menu(page).locator('.sheet-body');
          await button(menu(page), 'Resign').click({ trial: true });
          assert.ok(await body.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `the game menu fits ${label} without sideways scrolling`);
          await body.evaluate(node => { node.scrollTop = 0; });
          const short = await page.locator('dialog.game-menu-dialog[open]').evaluate(dialog =>
            [...dialog.querySelectorAll('button, [role="radio"], [role="switch"], a')]
              .map(control => ({ control, box: control.getBoundingClientRect() }))
              .filter(({ control, box }) => box.width > 0 && box.height > 0 && getComputedStyle(control).visibility !== 'hidden')
              .filter(({ box }) => box.height < 43.5)
              .map(({ control, box }) => `${control.tagName.toLowerCase()} "${control.textContent.trim()}" ${box.height.toFixed(2)}px`));
          assert.deepEqual(short, [], `each game menu control keeps a 44 px tap height at ${label}`);
        }
      } finally {
        await page.setViewportSize(viewport);
      }
      await button(menu(page), 'Close menu').click();
      await noDialog(page);
      await page.locator('.play-square[data-square="28"]').click();
      await guideFromScroll(page, 'Pawn');
      const guide = page.locator('dialog.guide-dialog[open]');
      await oneDialog(page, guide);
      await guide.getByRole('heading', { name: 'Pawn', exact: true }).waitFor();
      await page.waitForTimeout(520); // the sheet opens under the finger: until then a press there is a double tap (play/double-hit.ts)
      await button(guide, 'All topics').click();
      await guideSection(guide, 'Cards').click();
      await guide.locator('.fg-spread[data-card="list"]').waitFor();
      await guide.locator('nav.fg-rail').getByRole('button').first().click();
      await guide.locator('.fg-spread[data-card="detail"]').waitFor();
      if (phone) {
        await page.goBack();
        await guide.locator('.fg-spread[data-card="list"]').waitFor();
      }
      await page.goBack();
      await noDialog(page);
      assert.equal(new URL(page.url()).hash, '#game');
      assert(await sameBoard());
      // The moves stand on the scroll of the match: the Menu has no list of its own.
      assert.equal(await page.locator('.match-scroll .scroll-move').count(), 2);
      await resign(page); await noDialog(page);
      await button(page.locator('.play-result'), AGAIN).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.white === 'ai');
      assert(await sameBoard());
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).back), 'RNBQKBNR');
      await resign(page); await noDialog(page);
      // Another tab saved a match in the meantime: Play again asks first, and Keep my match touches nothing.
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.resigned != null);
      const previous = await page.evaluate(() => localStorage.getItem('kingdown.save'));
      await button(page.locator('.play-result'), AGAIN).evaluate((again, save) => { localStorage.setItem('kingdown.save', save); dispatchEvent(new StorageEvent('storage', { key: 'kingdown.save', newValue: save })); again.click(); }, soloSave);
      await page.getByRole('heading', { name: 'Start a new match?' }).waitFor();
      await button(page, 'Keep my match').click();
      await noDialog(page);
      assert.equal(new URL(page.url()).hash, '#game');
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), soloSave);
      await page.evaluate(save => { localStorage.setItem('kingdown.save', save); dispatchEvent(new StorageEvent('storage', { key: 'kingdown.save', newValue: save })); }, previous); // Home may already hold the other match
      // Another kind of match: Home of the result, and the switches and plates that stand there.
      await button(page.locator('.play-result'), 'Home').click();
      await showSetup(page);
      await pickLevel(page, 'Fierce');
      await play(page).click();
      await page.waitForFunction(() => {
        const save = JSON.parse(localStorage.getItem('kingdown.save'));
        return save?.white === 'human' && save?.skill === 'club' && save.resigned == null;
      });
      await noDialog(page);
      assert.equal(new URL(page.url()).hash, '#game');
    }, { reducedMotion: 'reduce' });

    // A game end closes Menu and the Resign confirm, whose actions are stale (polish item 8).
    for (const open of ['Menu', 'Resign']) await run(`the bot's checkmate closes ${open}`, async page => {
      // At normal pace a selected piece loads its painted frames (about 30 textures). With software WebGL (the CI
      // runner has no GPU) those frames take seconds, and a click waits for them: 7 s is too short there.
      page.setDefaultTimeout(20_000);
      await page.addInitScript(save => {
        if (!localStorage.getItem('kingdown.save')) localStorage.setItem('kingdown.save', save);
      }, mateSave);
      // The computer cannot reply before its search code loads: hold that file until the dialog is open.
      let release, asked = 0; const held = new Promise(resolve => { release = resolve; });
      await page.route(/\/assets\/worker-[^/]*\.js$/, async route => { asked++; await held; await route.continue(); });
      await page.goto(url.href);
      await home(page).locator('.home-resume').click();
      await page.waitForSelector('.play-grid:not([inert])');
      await page.locator('.play-square[data-square="8"]').click();
      await page.locator('.play-square[data-square="16"]').click();
      await button(page.locator('.play-turn'), 'End turn').click();
      await button(page.locator('.play-opp'), 'Menu').click();
      await oneDialog(page, menu(page));
      if (open === 'Resign') {
        await button(menu(page), 'Resign').click();
        await oneDialog(page, page.getByRole('dialog', { name: 'Resign this match?' }));
      }
      assert.equal(await page.locator('.play-result').count(), 0, `${open} opens before the bot replies`);
      assert.ok(asked, 'the check holds the search code');
      release();
      await page.locator('.play-result').waitFor({ state: 'attached' });
      await noDialog(page);
      await page.locator('.play-result').getByRole('heading', { name: 'You lose', exact: true }).waitFor();
      await capture(page, `mate-${open.toLowerCase()}`);
      await page.reload();
      await page.locator('.play-result').getByRole('heading', { name: 'You lose', exact: true }).waitFor();
      await noDialog(page);
      const save = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
      assert.deepEqual(save.moves, ['a2-a3', 'Qd8-h4']);
      assert.ok(save.resigned == null, 'the open confirmation did not resign the game');
    });

    await run('Email sign-in replaces and restores settings', async page => {
      await page.goto(url.href);
      await openSettings(page);
      await signIn(account(page)).click();
      await oneDialog(page, sheet(page));
      await button(sheet(page), 'Not now').click();
      await oneDialog(page, settings(page));
      await signIn(account(page)).click();
      await button(sheet(page), 'Continue with email').click();
      await oneDialog(page, sheet(page));
      await sheet(page).getByRole('textbox', { name: 'Email' }).fill('tester@example.test');
      await button(sheet(page), 'Send code').click();
      await sheet(page).getByRole('textbox', { name: 'Code' }).fill('123456');
      await button(sheet(page), 'Continue').click();
      await button(account(page), 'Sign out').waitFor();
      await oneDialog(page, settings(page));
      await page.setViewportSize({ width: viewport.width, height: 330 });
      assert(await settings(page).locator('.sheet-body').evaluate(body => {
        const head = body.previousElementSibling, top = head.getBoundingClientRect().top;
        body.scrollTop = body.scrollHeight;
        return body.scrollTop > 0 && head.getBoundingClientRect().top === top;
      }));
      await page.setViewportSize(viewport);
      await button(account(page), 'Blocked players').click();
      const blocks = page.getByRole('dialog', { name: 'Blocked players' });
      await oneDialog(page, blocks);
      await page.goBack();
      await noDialog(page);
      await focusIs(home(page).locator('.home-settings-btn'));
      assert.equal(await signIn(home(page)).isVisible(), false);
      assert.equal(await home(page).locator('.home-settings-btn .profile-portrait').count(), 1);
    }, { reducedMotion: 'reduce' });

    for (const providerReturn of ['ok', 'fail']) {
      await run(`account provider return ${providerReturn}`, async (page, { authPaths }) => {
        await page.goto(url.href);
        await openSettings(page);
        await signIn(account(page)).click();
        await button(sheet(page), 'Continue with Google').click();
        // The provider returns to the site default. A refused sign-in must show a visible retry message.
        const returned = page.getByRole('dialog', { name: 'Settings', exact: true });
        if (providerReturn === 'ok') await button(returned, /(?:^|, )Account$/).waitFor();
        else await returned.getByText('Sign-in did not finish. Try again.').waitFor();
        await oneDialog(page, returned);
        assert.equal(authPaths.includes('/auth/v1/token'), providerReturn === 'ok');
        assert.equal(new URL(page.url()).hash, '#play');
        if (providerReturn === 'ok') {
          await button(returned, /(?:^|, )Account$/).click();
          await button(page.getByRole('dialog'), 'Sign out').waitFor();
        }
      }, { providerReturn, reducedMotion: 'reduce' });

      await run(`friend provider return ${providerReturn}`, async page => {
        await page.goto(url.href);
        await openFriendSetup(page);
        const setup = setupTable(page);
        // This release uses links. An account without a name must see its name before making a link.
        assert.equal(await button(setup, 'Invite by name').count(), 0);
        await button(setup, 'Get invite link').click();
        await button(setup, 'Continue with Google').click();
        if (providerReturn === 'ok') await setup.getByRole('button', { name: /^Play as / }).waitFor();
        else {
          await home(page).getByText('Sign-in did not finish. Try again.').waitFor();
          assert.equal(await setup.getByRole('textbox', { name: 'Friend’s name' }).count(), 0);
          assert.equal(await setup.getByRole('button', { name: /^Play as / }).count(), 0);
          assert.equal(await button(setup, 'Continue with Google').count(), 0);
        }
        await oneDialog(page, setup);
        assert.equal(await setup.locator('.setup-table').getAttribute('data-opponent'), 'person');
        assert.notEqual(new URL(page.url()).hash, '#person');
      }, { providerReturn: providerReturn === 'ok' ? 'needs-name' : 'fail', reducedMotion: 'reduce' });
    }
    await run('friend provider return sends the pending link', async page => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined });
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.proofCopy = text; } } });
      });
      await page.goto(url.href);
      await openFriendSetup(page);
      const setup = setupTable(page);
      await button(setup, 'Get invite link').click();
      await button(setup, 'Continue with Google').click();
      await page.waitForFunction(() => window.proofCopy?.endsWith('#join=local-proof-invite'));
      await noDialog(page);
      assert.equal(new URL(page.url()).hash, '#online=11111111-1111-4111-8111-111111111111');
      await page.locator('.online-waiting').waitFor();
    }, { providerReturn: 'ok', reducedMotion: 'reduce' });
  } finally { await browser.close(); }
}
if (failures.length) throw new Error(`${failures.length} cases failed.`);
