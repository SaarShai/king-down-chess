import assert from 'node:assert/strict';
import { CHECK_SITE_ENV, env, launch, shot } from './lib/checks.mjs';
import { newGame, openFriendSetup, setupTable } from './lib/daylight-home-check.mjs';

const url = new URL('/next.html', env('PLAYABLE_URL'));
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
  await page.waitForURL('**/next.html#guide');
};
const guideSection = (book, name) => button(book.getByRole('toolbar', { name: 'Guide sections', exact: true }), name);
const settingsOrder = ['board', 'pieces', 'coords', 'sound', 'music', 'voices', 'vibration', 'motion', 'pause'];
const soloSave = JSON.stringify({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', rules: { kings: [null, null], hands: [[], []] }, pace: 'off' });
// White plays a2-a3; Black then mates with Qd8-h4.
const mateSave = JSON.stringify({ back: '', fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR w KQkq - 0 3', moves: [], white: 'human', black: 'ai', skill: 'club', pace: 'normal', sound: false, rules: { kings: [null, null], hands: [[], []] } });

async function oneDialog(page, dialog) {
  await dialog.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 1);
  assert.equal(await page.evaluate(() => !!history.state?.layer), true);
}
async function noDialog(page) {
  await page.waitForFunction(() => !history.state?.layer && !document.querySelector('dialog[open]'));
}
async function focusIs(control) {
  await control.page().waitForFunction(selector => document.activeElement?.matches(selector), await control.evaluate(node => '.' + [...node.classList].at(-1)));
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
    if (path === '/api/me/settings') return json(route, { settings: {}, me: { handle: 'tester', icon: null } }, settingsStatus);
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
    await run('Home has room for all actions', async page => {
      await page.goto(url.href);
      const sizes = phone ? [[320, 568], [360, 640], [390, 844], [844, 390]] : [[1280, 800], [1920, 1080]];
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(async height => {
          document.documentElement.style.setProperty('--safe-top', height === 844 ? '44px' : '0px');
          document.documentElement.style.setProperty('--safe-bottom', height === 844 ? '34px' : '0px');
          await document.fonts.ready;
        }, height);
        const bounds = selector => home(page).locator(selector).boundingBox();
        const title = await bounds('.table-title img');
        assert(title && title.width && title.height, 'the title is visible');
        const occupied = [['title', title]];
        // The exercises open from Play and Learn, so the cover holds no puzzle board (b49b576da).
        assert.equal(await home(page).locator('.seal-board').count(), 0, 'the cover shows no puzzle board');
        // Learn is the one door to the exercises, the Guide and the film (home.test.ts): the cover has no button of their own.
        assert.equal(await home(page).locator(':is(.home-film, .home-practice, .home-guide):visible').count(), 0, 'Learn is the only door to the Guide');
        for (const name of ['settings-btn', 'quick', 'hero-new', 'friend', 'daily-btn', 'learn']) {
          const box = await bounds('.home-' + name);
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
      await page.waitForURL('**/next.html#guide');
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await room(page.locator(BOOK), ['Home', 'Watch the intro', 'Pieces', 'Kings', 'Cards'], { width, height }, false);
        await shot(page, `guide-${width}x${height}`, { animations: 'disabled' });
      }
    }, { reducedMotion: 'reduce' });

    await run('Home setup, Guide, and settings each have one owner', async page => {
      await page.goto(url.href);
      await openFriendSetup(page);
      const setup = setupTable(page);
      await oneDialog(page, setup);
      assert.equal(await setup.getByRole('radio', { name: 'Friend' }).getAttribute('aria-checked'), 'true');
      await page.goBack();
      await noDialog(page);
      await newGame(page).click();
      await oneDialog(page, setup);
      // New game is against the Bot: two kings face to face, each with its own Change king. The Friend button of Home opens the other kind.
      assert.equal(await setup.locator('.setup-table').getAttribute('data-opponent'), 'computer');
      assert.equal(await setup.getByRole('radio', { name: /^(Bot|Friend)$/ }).count(), 0, 'no second place to choose the opponent');
      for (const name of ['You (White). Change king', 'Shadow King (Black). Change king']) assert.ok(await button(setup, name).isVisible(), name);
      await page.keyboard.press('Escape');
      await noDialog(page);
      await openGuide(page, 'Pieces');
      const book = page.locator(BOOK);
      assert.equal(await guideSection(book, 'Pieces').getAttribute('aria-current'), 'page', 'the door Pieces opens Pieces');
      await guideSection(book, 'Cards').click();
      await button(book.locator('nav.fg-rail'), 'Freeze').click();
      await book.getByRole('heading', { level: 2, name: 'Freeze', exact: true }).waitFor();
      await noDialog(page);
      if (phone) { await button(book, 'All cards').click(); await book.locator('.fg-spread[data-card="list"]').waitFor(); }
      await button(book, 'Home').click();
      await home(page).waitFor();
      await focusIs(home(page).locator('.home-learn')); // the control that opened the way to the Guide
      await openSettings(page);
      await oneDialog(page, settings(page));
      assert.deepEqual(await settings(page).locator('[data-setting]').evaluateAll(rows => rows.map(row => row.dataset.setting)), settingsOrder);
      assert.equal(await settings(page).locator('[data-setting="board"]').evaluate(row => row.hidden), false);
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

    await run('Play checks for a new save and starts solo from New Game on fresh Home', async page => {
      await page.goto(url.href);
      await home(page).locator('.home-hero-new').evaluate((play, save) => {
        localStorage.setItem('kingdown.save', save);
        play.click();
      }, soloSave);
      const setup = setupTable(page);
      await oneDialog(page, setup);
      await button(setup, 'Start game').click();
      await setup.getByRole('heading', { name: 'Start a new game?' }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), soloSave);
      await page.evaluate(() => localStorage.removeItem('kingdown.save'));
      // Sound is on by default, so the sound files load now; WebKit reports a load that a reload cuts as a page error.
      await page.waitForLoadState('networkidle');
      await page.reload();
      await home(page).locator('.home-hero-new').click();
      await oneDialog(page, setup);
      await button(setup, 'Start game').click();
      await page.waitForSelector('.play-grid:not([inert])');
      await noDialog(page);
      assert.equal(await page.locator('.play-history-strip').isVisible(), false);
      await button(page, 'Menu').click();
      await oneDialog(page, menu(page));
      assert.equal(await button(menu(page), 'Move history').count(), 0);
      assert.equal(await menu(page).locator('.menu-note').count(), 0);
    }, { reducedMotion: 'reduce' });

    await run('Menu, Guide, History and result actions keep the game route', async page => {
      await page.addInitScript(save => {
        if (!localStorage.getItem('kingdown.save')) localStorage.setItem('kingdown.save', save);
        localStorage.setItem('kingdown.hand', 'ribbon');
        // This returning player has already tried powers. Results now offer New game.
        localStorage.setItem('kingdown.progress', JSON.stringify({ tried: true }));
      }, soloSave);
      await page.goto(url.href);
      await home(page).locator('.home-resume').click();
      await page.waitForSelector('.play-grid:not([inert])');
      await page.locator('.play-board-host').evaluate(board => { window.testBoard = board; });
      assert.equal(await page.locator('.play-game').getAttribute('data-hand'), 'hand');
      // The iron beam took the place of Replay (beam.ts): a slider with one stop for each move. The keys look back and come home.
      const beam = page.getByRole('slider', { name: 'Look back through the match', exact: true });
      const beamWorks = async at => {
        await beam.waitFor();
        const box = await beam.boundingBox(), stud = await beam.locator('.beam-stud').boundingBox(), { width, height } = page.viewportSize();
        assert(box.height >= 32 && box.width >= 200 && box.x >= -1 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= height, `the beam fits ${at}: ${JSON.stringify(box)}`);
        assert(stud.width >= 22 && stud.x >= 0 && stud.x + stud.width <= width, `the stud is on the screen at ${at}: ${JSON.stringify(stud)}`);
        assert.equal(await page.locator('.play-turn').getByRole('button', { name: 'Replay', exact: true }).count(), 0, 'one way to look back');
        // A press on the stud reaches the beam, and a press on the Guide disc under it reaches the disc, from its upper edge down.
        const reach = await page.evaluate(() => {
          const at = (x, y) => document.elementFromPoint(x, y), stud = document.querySelector('.play-beam .beam-stud').getBoundingClientRect(), disc = document.querySelector('.play-turn-buttons .play-book'), r = disc.getBoundingClientRect();
          return { stud: !!at(stud.x + stud.width / 2, stud.y + stud.height / 2)?.closest('.play-beam'), disc: [2, 6, 12, r.height / 2].filter(y => !disc.contains(at(r.x + r.width / 2, r.y + y))) };
        });
        assert.deepEqual(reach, { stud: true, disc: [] }, `the beam and the Guide disc each take their own presses at ${at}`);
        assert.deepEqual([await beam.getAttribute('aria-valuemax'), await beam.getAttribute('aria-valuetext')], ['2', 'Now']);
        await beam.focus(); await page.keyboard.press('ArrowLeft');
        await page.waitForFunction(() => document.querySelector('.play-game')?.dataset.looking === 'true');
        assert.match(await beam.getAttribute('aria-valuetext'), /e4/, 'one step back says the move that stands there');
        assert.ok(await beam.locator('.beam-words').isVisible(), 'the words of the move show');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !('looking' in document.querySelector('.play-game').dataset));
        assert.equal(await beam.getAttribute('aria-valuetext'), 'Now');
        assert.match(await page.locator('.play-square[data-square="36"]').getAttribute('aria-label'), /Pawn/, 'the board comes back to now');
      };
      await beamWorks(`${viewport.width} px`);
      const guideButton = button(page.locator('.play-game'), 'Guide');
      assert((await guideButton.boundingBox()).height >= 44);
      assert.equal(await button(page, 'Rule').count(), 0);
      if (phone) {
        await page.setViewportSize({ width: 360, height: 640 });
        assert.ok(await guideButton.isVisible(), 'Guide stays available at 360 px');
        await beamWorks('360 px');
        await page.setViewportSize(viewport);
      }
      const sameBoard = () => page.locator('.play-board-host').evaluate(board => board === window.testBoard);
      const menuButton = button(page.locator('.play-opp'), 'Menu');
      const openMenu = async () => { await menuButton.click(); await oneDialog(page, menu(page)); };
      await openMenu();
      assert.deepEqual(await menu(page).locator('[data-setting]').evaluateAll(rows => rows.map(row => row.dataset.setting)), settingsOrder);
      assert.equal(await menu(page).locator('[data-setting="board"]').evaluate(row => row.hidden), false);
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
      await guideButton.click();
      const guide = page.locator('dialog.guide-dialog[open]');
      await oneDialog(page, guide);
      await guide.getByRole('heading', { name: 'Pawn', exact: true }).waitFor();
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
      await focusIs(guideButton);
      assert(await sameBoard());
      assert.equal(new URL(page.url()).hash, '#game');
      await openMenu();
      await button(menu(page), 'Move history').click();
      const history = page.locator('dialog.history-dialog[open]');
      await oneDialog(page, history);
      assert.equal(await history.locator('.play-history-turn').count(), 2);
      await button(history, 'Close moves').click();
      await noDialog(page);
      await focusIs(menuButton);
      const resign = async () => {
        await openMenu();
        await button(menu(page), 'Resign').click();
        const confirm = page.getByRole('dialog', { name: 'Resign this game?' });
        await oneDialog(page, confirm);
        await button(confirm, 'Resign').click();
        await noDialog(page);
      };
      await resign();
      await button(page.locator('.play-result'), 'Rematch').click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.white === 'ai');
      assert(await sameBoard());
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).back), 'RNBQKBNR');
      await resign();
      await button(page.locator('.play-result'), 'New game').click();
      const setup = setupTable(page);
      await oneDialog(page, setup);
      assert.equal(new URL(page.url()).hash, '#game');
      const previous = await page.evaluate(() => localStorage.getItem('kingdown.save'));
      await button(setup, 'Start game').evaluate((start, save) => {
        start.click();
        localStorage.setItem('kingdown.save', save);
      }, soloSave);
      await noDialog(page);
      await page.getByRole('status').getByText('A saved game changed. Check before starting.').waitFor();
      assert.equal(new URL(page.url()).hash, '#game');
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), soloSave);
      await page.evaluate(save => localStorage.setItem('kingdown.save', save), previous);
      await button(page.locator('.play-result'), 'New game').click();
      await oneDialog(page, setup);
      const level = setup.getByRole('radiogroup', { name: 'Difficulty' });
      await level.getByRole('radio', { checked: true }).press('End');
      await button(setup, 'Start game').click();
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
        await oneDialog(page, page.getByRole('dialog', { name: 'Resign this game?' }));
      }
      assert.equal(await page.locator('.play-result').count(), 0, `${open} opens before the bot replies`);
      assert.ok(asked, 'the check holds the search code');
      release();
      await page.locator('.play-result').waitFor({ state: 'attached' });
      await noDialog(page);
      await page.locator('.play-result').getByText('Shadow King wins').waitFor();
      await capture(page, `mate-${open.toLowerCase()}`);
      await page.reload();
      await page.locator('.play-result').getByText('Shadow King wins').waitFor();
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
        if (providerReturn === 'ok') await button(account(page), 'Sign out').waitFor();
        else await account(page).getByText('Sign-in does not finish. Try again.').waitFor();
        await oneDialog(page, settings(page));
        assert.equal(authPaths.includes('/auth/v1/token'), providerReturn === 'ok');
        assert.equal(new URL(page.url()).hash, '#play');
      }, { providerReturn, reducedMotion: 'reduce' });

      await run(`friend provider return ${providerReturn}`, async page => {
        await page.goto(url.href);
        await openFriendSetup(page);
        const setup = setupTable(page);
        await button(setup, 'Invite by name').click();
        await button(setup, 'Continue with Google').click();
        if (providerReturn === 'ok') await setup.getByRole('textbox', { name: 'Friend’s name' }).waitFor();
        else {
          await home(page).getByText('Sign-in does not finish. Try again.').waitFor();
          assert.equal(await setup.getByRole('textbox', { name: 'Friend’s name' }).count(), 0);
          assert.equal(await button(setup, 'Continue with Google').count(), 0);
        }
        await oneDialog(page, setup);
        assert.equal(await setup.getByRole('radio', { name: 'Friend', includeHidden: true, exact: true }).getAttribute('aria-checked'), 'true');
        assert.notEqual(new URL(page.url()).hash, '#person');
      }, { providerReturn, reducedMotion: 'reduce' });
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
