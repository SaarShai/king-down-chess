import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { answerCheckHost, CHECK_SITE_ENV, sheetRests } from './checks.mjs';
import { CUSTOM_NEW_GAME, DOUBLE_TAP, HOME, PANEL, PLAY, RESUME, showSetup, tile } from './screen-names.mjs';
import previewOrigin from '../release/preview-host.json' with { type: 'json' };

const repo = fileURLToPath(new URL('../../', import.meta.url));
// Load the real copy tables. Node needs Vite's extensionless imports and SVG assets bundled first.
const { outputFiles: [copy] } = await build({
  stdin: {
    resolveDir: repo,
    contents: `
      export { text, panelText, squareLabel } from './src/interface/play/texts.ts';
      export { stateText } from './src/interface/play/mini-board.ts';
      export { kingDisplayName } from './src/king-label.ts';
      export { signInText } from './src/interface/people/screens/copy.ts';
      export { P, R, parseSq } from './src/rules/engine.ts';`,
  },
  bundle: true, platform: 'node', format: 'esm', write: false, loader: { '.svg': 'text', '.webp': 'text', '.css': 'empty' },
});
const { text, panelText, squareLabel, stateText, kingDisplayName, signInText, P, R, parseSq } =
  await import('data:text/javascript;base64,' + Buffer.from(copy.contents).toString('base64'));

export { previewOrigin };
export { text, panelText, squareLabel, stateText, kingDisplayName, P, R, parseSq };
export const releaseEngines = [chromium, webkit];

export async function withReleaseSite(url, check) {
  if (url) {
    if (new URL(url).origin === previewOrigin) {
      const home = await fetch(previewOrigin, { credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      const target = new URL(home.headers.get('location') ?? '/', previewOrigin);
      await home.body?.cancel();
      if (home.status >= 300 && home.status < 400 && (target.hostname === 'vercel.com' || target.hostname.endsWith('.vercel.com'))) {
        throw new Error('Preview redirects to Vercel sign-in. The preview address must open signed out.');
      }
      assert.equal(home.status, 200, 'The preview home must answer HTTP 200');
    }
    return check(url);
  }
  const built = process.env.KINGDOWN_RELEASE_SITE_ROOT;
  const root = built || repo;
  // A combined run keeps serving the shared build while the release check uses its own build.
  const outDir = built ? undefined : await mkdtemp(join(tmpdir(), 'kingdown-release-site-'));
  try {
    if (outDir) {
      execFileSync('npm', ['run', 'build', '--', '--outDir', outDir], {
        cwd: root, stdio: 'inherit', env: { ...process.env, ...CHECK_SITE_ENV },
      });
    }
    const { preview } = await import('vite');
    const server = await preview({ root, ...(outDir ? { build: { outDir } } : {}), logLevel: 'silent', preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
    try { await check(server.resolvedUrls.local[0]); }
    finally { await server.close(); }
  } finally {
    if (outDir) await rm(outDir, { recursive: true, force: true });
  }
}

export async function releaseContext(browser, url, options) {
  const origin = new URL(url).origin;
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const request = route.request(), address = new URL(request.url());
    if (address.origin === origin && address.pathname === '/api/client-errors' && request.method() === 'POST') {
      return route.fulfill({ status: 204 });
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ||
        request.isNavigationRequest() && address.origin !== origin) return route.abort();
    await route.continue();
  });
  await answerCheckHost(context);
  await context.addInitScript(() => localStorage.setItem('kingdown.solo-launch-seen', '1'));
  return context;
}

/** WebKit reports an observer that resizes again in the same frame as a page error. */
export const resizeNotice = [{ pattern: /^ResizeObserver loop completed with undelivered notifications\.?$/, reason: 'A notice, not a fault: entry.ts leaves it out of the error reports too' }];

export function releaseRequestFailures(page) {
  const bad = [];
  page.on('requestfailed', request => {
    const error = request.failure()?.errorText;
    // The page cancels its own pending requests when it leaves a screen; a cancel is not a network failure.
    if (error === 'net::ERR_ABORTED' || error === 'cancelled') return;
    // Switching scores aborts the pending part. WebKit reports that fetch with a longer cancellation message.
    if (error === 'Load request cancelled' && new URL(request.url()).pathname.startsWith('/audio/music/')) return;
    bad.push(`${error} ${new URL(request.url()).pathname}`);
  });
  page.on('response', response => {
    const address = new URL(response.url()), status = response.status();
    if (address.origin === previewOrigin && address.pathname === '/api/status' && status === 403) return;
    if (status >= 400) bad.push(`${status} ${address.pathname}`);
  });
  return bad;
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const guideSections = ['Pieces', 'Kings', 'Cards', 'Rules'];

// The staging project enables GitHub and email. Every other host must still offer Google.
export function releaseSignIn(url) {
  const origin = new URL(url).origin;
  if (origin === 'https://kingdown-staging.vercel.app') return ['github', 'email'];
  if (origin === 'https://kingdown.dev') return ['google', 'github', 'apple', 'email'];
  return ['google'];
}

export function releaseDriver(page, url, touch = false) {
  const action = async locator => { await sheetRests(page); await (touch ? locator.tap() : locator.click()); };
  const setup = page.locator(PANEL); // a match with a friend; with ?custom=1 also one against the Bot
  const moreOptions = dialog(page, panelText.more);
  const pool = moreOptions.getByText(panelText.poolLock, { exact: true });
  // The hall replaces the contents of Settings. The dialog retains its original name.
  const signInChoices = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: text.signIn, exact: true }) });
  const friendSignIn = dialog(page, signInText.person).or(signInChoices);
  const menu = dialog(page, text.menu);
  const grid = page.getByRole('grid', { name: text.title, exact: true });
  const square = name => grid.getByRole('gridcell', { name });
  const settingsSheet = dialog(page, text.settings);
  const home = page.locator(HOME);
  const play = home.locator(PLAY).and(button(home, /^Play (?:the (?:Archer|Beast) exercise|a short battle against the Bot|against the Bot)$/));
  const skip = button(page, 'Skip to the battle');
  // Skip is in the layout before the entrance loads. A tap on the dark strip is deliberately ignored.
  const pressSkip = async control => {
    const settled = page.locator('.play-game[data-state=ready]:not([data-waits]):not(:has([data-mustering], .kd-muster))');
    const target = control.and(settled.locator('.battle-skip'));
    await target.waitFor();
    await page.waitForFunction(() => {
      const strip = document.querySelector('.play-game .play-opp:has(.battle-skip)');
      return strip && Number(getComputedStyle(strip).opacity) > 0;
    });
    await action(target);
  };
  const waitHome = () => home.locator(`:is(${PLAY}, ${RESUME})`).first().waitFor();
  const guide = dialog(page, text.guide);
  const guideSection = name => button(guide, name).and(guide.locator(`[data-key="${name}"]`));
  // With ?custom=1 one fold can hold the clock, the powers, the cards and More options of a game against the Bot.
  const unfoldSetup = async () => {
    const options = setup.locator('.setup-options:not([open]) > summary');
    if (await options.isVisible()) await action(options);
  };
  /** Where the pieces of one side stand, in the words that a screen reader gets. */
  const army = side => grid.getByRole('gridcell').evaluateAll((cells, side) => cells.map(cell => cell.getAttribute('aria-label')).filter(name => name?.includes(` ${side} `)).sort().join(), side);

  return {
    async openHome() {
      const start = performance.now();
      try { await page.goto(url, { waitUntil: 'domcontentloaded' }); }
      finally {
        const elapsed = performance.now() - start;
        if (elapsed > 5_000) console.warn(`WARN navigation ${new URL(url).pathname} took ${(elapsed / 1_000).toFixed(2)} s`);
      }
      await waitHome();
    },
    // A first visit offers guided Play and a separate New match, with the switches inside setup.
    async redesignedHome() {
      await play.waitFor();
      return !await page.locator('.shell-nav').count() && !await button(home, 'Gauntlet').count() &&
        await button(home, /^New (?:game|match)\b/).isVisible() && !await tile(page, 'powers').isVisible() &&
        (await Promise.all(['Play a friend', 'Daily Puzzles', /^Learn\b/, text.settingsLabel]
          .map(name => button(home, name).isVisible()))).every(Boolean);
    },
    async openSignIn() {
      await action(button(settingsSheet, text.signIn));
      assert.equal(new URL(page.url()).origin, new URL(url).origin);
      for (const way of releaseSignIn(url)) await button(signInChoices, signInText.way(way)).waitFor();
      return true;
    },
    async hasFacebook() { return button(signInChoices, signInText.way('facebook')).isVisible(); },
    async closeSignIn() {
      await action(button(page, signInText.notNow));
      await signInChoices.waitFor({ state: 'hidden' });
      await settingsSheet.waitFor();
      return await button(settingsSheet, text.signIn).isVisible();
    },
    async openSettings() {
      await action(button(page, text.settingsLabel));
      await settingsSheet.waitFor();
      return await settingsSheet.getByText(text.coordinates, { exact: true }).isVisible() &&
        await settingsSheet.getByText(text.sound, { exact: true }).isVisible();
    },
    async closeSettings() {
      await page.keyboard.press('Escape');
      await settingsSheet.waitFor({ state: 'hidden' });
      await waitHome();
    },
    // Learn holds the way from Home to the Guide: one button for each section.
    async openGuide() {
      await action(button(home, /^Learn\b/));
      await action(button(page.getByRole('dialog'), guideSections[0]));
      await guideSection(guideSections[0]).waitFor();
      return (await Promise.all(guideSections.map(name => guideSection(name).isVisible()))).every(Boolean) &&
        await guideSection(guideSections[0]).getAttribute('aria-current') === 'page';
    },
    guideTabs: guideSections.slice(1),
    async selectGuideTab(name) {
      await action(guideSection(name));
      await guideSection(name).and(guide.locator('[aria-current="page"]')).waitFor();
      return true;
    },
    async backToHome() {
      await action(button(guide, 'Learn'));
      await action(button(dialog(page, 'Learn'), text.homeLabel));
      await waitHome();
    },
    async openFriendSetup() {
      await action(button(home, 'Play a friend'));
      await button(setup, panelText.inviteLink).waitFor();
      return !await button(setup, panelText.byName).isVisible() &&
        (await Promise.all(['Powers', text.cards].map(name => setup.getByRole('switch', { name, exact: true }).isVisible()))).every(Boolean) &&
        !await setup.getByRole('radio', { name: /^(?:Bot|Friend)$/ }).count() &&
        !/Choose cards|shared cards|No powers|In pool|powers (?:&|and) cards/i.test(await setup.innerText());
    },
    async openMoreOptions() { await unfoldSetup(); await action(button(setup, panelText.more)); await moreOptions.waitFor(); },
    async sendInviteLink() { await action(button(setup.or(moreOptions), panelText.inviteLink)); await friendSignIn.waitFor(); return true; },
    async closeFriendSignIn() {
      await page.waitForTimeout(DOUBLE_TAP); // the sheet opens under the finger: until then a press is a double tap (play/double-hit.ts)
      await action(button(friendSignIn, signInText.notNow));
      await friendSignIn.waitFor({ state: 'hidden' });
      await setup.or(moreOptions).waitFor();
      return await page.getByRole('dialog').count() === 1;
    },
    // One press starts the match that Home shows.
    async startGame() {
      const start = page.locator('dialog.look-page[open] [data-key=play]');
      await action(await start.isVisible() ? start : play);
      const squares = grid.getByRole('gridcell');
      await squares.nth(63).waitFor();
      return await squares.count() === 64;
    },
    // The first Play of a new player opens an exercise on the match board. Skip goes to the short battle, and its Skip to the match.
    async openFirstExercise() {
      await action(play);
      await skip.waitFor();
      await square('d7 Black Queen').waitFor();
      return await grid.getByRole('gridcell').count() === 64;
    },
    async skipToMatch() {
      await pressSkip(skip);
      const toMatch = button(page, 'Skip to a full match');
      await toMatch.waitFor();
      await pressSkip(toMatch);
      await square('e2 White Pawn').waitFor();
      return !await skip.count() && !await toMatch.count() && await grid.getByRole('gridcell').count() === 64;
    },
    // The choices of a Bot match stand on Home. A first visit has none: open the page as a returning player (screen-names.mjs).
    openSoloSetup: () => showSetup(page),
    // The preview card of the saved game is the Continue button.
    async continueGame() { await action(home.locator(RESUME)); },
    async movePawn() {
      await action(square(/^e2 /));
      await action(square(/^e4 /));
      const e4 = parseSq('e4');
      await square(squareLabel({ board: { [e4]: P } }, e4)).waitFor();
      return true;
    },
    // The Bot answers: a page that only takes your move looks well and is dead.
    async endTurn() {
      const before = await army('Black');
      await action(button(page, text.finish));
      await page.waitForFunction(before => [...document.querySelectorAll('.play-square')].map(cell => cell.getAttribute('aria-label')).filter(name => name?.includes(' Black ')).sort().join() !== before, before, { timeout: 30_000 });
      await page.waitForFunction(() => document.querySelector('.play-game')?.dataset.state === 'ready', null, { timeout: 30_000 });
      return await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save') ?? '{}').moves?.length) === 2;
    },
    async openBoardGuide() {
      await action(button(page, text.menu)); await menu.waitFor();
      await page.waitForTimeout(DOUBLE_TAP);
      await action(button(menu, text.guide));
      const book = dialog(page, text.guide);
      await book.waitFor();
      await page.keyboard.press('Escape');
      await book.waitFor({ state: 'hidden' });
      return await grid.isVisible();
    },
    async openMenu(canExplore = true) {
      await action(button(page, text.menu));
      await menu.waitFor();
      const names = button(menu, 'Piece names');
      for (const plate of [text.homeLabel, 'New match', text.guide, text.resign]) if (!await button(menu, plate).isVisible()) return false;
      if (await names.isVisible()) return false; // it waits under More settings
      await action(menu.locator('summary').filter({ hasText: 'More settings' }));
      await menu.locator('details[open]').waitFor();
      return await names.isVisible() === canExplore;
    },
    async openHistorySetup() {
      await page.goto(new URL('/privacy.html', url).href);
      // Piece pool belongs to the full custom sheet. The hall has a different match dialog.
      await page.goto(new URL('/?custom=1&look=before', url).href);
      await action(home.locator(CUSTOM_NEW_GAME).locator('visible=true').first());
      await setup.waitFor();
    },
    async openPiecePool() {
      await action(moreOptions.getByRole('radio', { name: panelText.pool, exact: true }));
      await page.waitForFunction(() => history.state?.layerDepth === 2);
      await pool.waitFor();
    },
    async goBack(depth) {
      await page.evaluate(() => history.back());
      await page.waitForFunction(want => (history.state?.layer ? history.state.layerDepth : -1) === want, depth);
      if (depth === 1) await pool.waitFor({ state: 'hidden' });
      if (depth === 0) await setup.waitFor();
      if (depth === -1) await setup.waitFor({ state: 'hidden' });
      return true;
    },
    homeVisible: () => play.isVisible(),
    async backToPrivacy() {
      await page.evaluate(() => history.back());
      await page.waitForURL('**/privacy.html');
      return true;
    },
    async forwardToHome() { await page.goForward(); await play.waitFor(); return true; },
  };
}
