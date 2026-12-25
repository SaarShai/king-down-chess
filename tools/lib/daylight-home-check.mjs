import assert from 'node:assert/strict';
import { minTarget, noSidewaysScroll, trapErrors, assertNoErrors } from './checks.mjs';

// New game opens setup. Play starts immediately.
export const newGame = page => page.locator('.play-home:not(.shell-departing) :is(.home-hero-new, .home-side-new)');
export const setupTable = page => page.locator('dialog.new-game-panel[open]');
/** Check that the Friend shortcut opens setup with the right opponent. */
export async function openFriendSetup(page) {
  await page.getByRole('button', { name: 'Play a friend', exact: true }).click();
  await setupTable(page).getByRole('radio', { name: 'Friend', exact: true, checked: true }).waitFor();
}

/**
 * The clock, the powers and the cards of a Bot game share one fold (setup-table.ts). It is shut when New game opens and names what is on.
 * It is a <details>, so nothing inside it is in the accessibility tree until this press.
 */
export async function openOptions(setup, on = 'Off') {
  const fold = setup.locator('.setup-options'), title = fold.locator(':scope > summary');
  assert.equal(await fold.evaluate(node => node.open), false, 'the fold is shut at first');
  assert.equal((await title.innerText()).replace(/\s+/g, ' ').trim(), `Clock, powers and cards ${on}`, 'the fold says what is on');
  assert.equal(await setup.getByRole('switch').count(), 0, 'a shut fold shows no switch');
  const { height } = await title.boundingBox();
  assert.ok(height >= 44, `the fold is a 44 px target: ${height}`);
  await title.click();
  await setup.getByRole('switch', { name: 'Powers', exact: true }).waitFor();
}

export async function checkDaylightSetup(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = trapErrors(page);
  try {
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    // Default MVP setup dev-gates power-user customizers (opponent king, card pool, piece pool, manual arrangement).
    await page.goto(origin + '/next.html');
    await newGame(page).click();
    const mvpSetup = setupTable(page);
    await mvpSetup.getByRole('button', { name: 'Start game', exact: true }).waitFor();
    assert.equal(await mvpSetup.getByRole('button', { name: 'Opponent', exact: true }).count(), 0);
    // New Game puts the clock, Powers and Cards in one fold. A first visit has all three off, and each switch changes alone.
    await openOptions(mvpSetup);
    assert.equal(await mvpSetup.getByRole('button', { name: 'More options', exact: true }).count(), 0);
    assert.equal(await mvpSetup.getByRole('radiogroup', { name: 'Your side' }).count(), 0);
    const value = async () => (await mvpSetup.locator('.setup-options > summary > :nth-child(2)').innerText()).trim();
    for (const [name, other, on] of [['Powers', 'Cards', 'Powers'], ['Cards', 'Powers', 'Powers, Cards']]) {
      const toggle = mvpSetup.getByRole('switch', { name, exact: true }), before = await mvpSetup.getByRole('switch', { name: other, exact: true }).getAttribute('aria-checked');
      assert.equal(await toggle.getAttribute('aria-checked'), 'false', `${name} is off on a first visit`);
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      assert.equal(await mvpSetup.getByRole('switch', { name: other, exact: true }).getAttribute('aria-checked'), before, `${name} leaves ${other} alone`);
      assert.equal(await value(), on, 'the fold names what is on');
    }
    // Viewing the 11 fair-band cards preserves the player's choice in either state.
    const cards = mvpSetup.getByRole('switch', { name: 'Cards', exact: true });
    for (const checked of ['true', 'false']) {
      if (checked === 'false') await cards.click();
      // With Cards on, the four cards of the deal lie under the switch: they open the same list as View.
      assert.equal(await mvpSetup.locator('.setup-card-strip .setup-card-tile').count(), checked === 'true' ? 4 : 0);
      await mvpSetup.locator('.setup-feature-edit').and(mvpSetup.getByRole('button', { name: 'View cards', exact: true })).click();
      await mvpSetup.locator('.setup-sheet .card-gallery').waitFor();
      assert.equal(await mvpSetup.locator('.gallery-card').count(), 11);
      assert.equal(await mvpSetup.locator('[data-focus="cards-sheet-switch"]').getAttribute('aria-checked'), checked);
      await page.goBack();
      await mvpSetup.locator('.setup-overlay').waitFor({ state: 'hidden' });
      assert.equal(await cards.getAttribute('aria-checked'), checked);
    }
    assert.equal(await mvpSetup.getByRole('radio', { name: 'Piece pool' }).count(), 0);
    assert.equal(await mvpSetup.getByRole('radio', { name: 'Manual' }).count(), 0);
    // ?custom=1 exposes the full power-user customizers unchanged.
    await page.goto(origin + '/next.html?custom=1');
    await newGame(page).click();
    const setup = setupTable(page);
    await setup.getByRole('button', { name: 'Start game', exact: true }).waitFor();
    assert.equal(await setup.locator('input[type="checkbox"]').count(), 0);
    const level = setup.getByRole('radiogroup', { name: 'Difficulty' });
    await level.getByRole('radio', { checked: true }).press('End');
    assert.equal(await level.getByRole('radio', { name: 'Fierce' }).getAttribute('aria-checked'), 'true');
    await level.getByRole('radio', { checked: true }).press('Home');
    assert.equal(await level.getByRole('radio', { name: 'Friendly' }).getAttribute('aria-checked'), 'true');
    await setup.getByRole('button', { name: 'You (White). Change king', exact: true }).click();
    const shadow = setup.locator('[data-focus="opponent"] .setup-figure img');
    // With Powers on, the Bot's seat shows its random king; a change of your king leaves it.
    await setup.locator('[data-king="Flame"]').click();
    const unknown = await shadow.getAttribute('src');
    await setup.locator('[data-king="Frost"]').click();
    assert.equal(await shadow.getAttribute('src'), unknown);
    await page.keyboard.press('Escape');
    // A king with a power turns Powers on, and the line under the kings says so.
    assert.match(await setup.locator('.king-change').innerText(), /^The Frost King needs Powers, so Powers are on\.$/);
    await openOptions(setup, 'Powers');
    assert.equal(await setup.getByRole('switch', { name: 'Powers', exact: true }).getAttribute('aria-checked'), 'true');
    // The Cards box opens the card pool; the popup switch turns cards on.
    await setup.getByRole('button', { name: 'Edit cards', exact: true }).click();
    await setup.locator('[data-focus="cards-sheet-switch"]').click();
    assert.match(await setup.locator('.king-change').innerText(), /^The Frost King cannot use cards\. You play as the Spirit King\.$/);
    assert.equal(await setup.locator('.panel-card').count(), 21);
    const freeze = setup.getByRole('button', { name: 'Freeze', exact: true });
    assert.equal(await freeze.getAttribute('aria-pressed'), 'true');
    await freeze.click();
    assert.equal(await freeze.getAttribute('aria-pressed'), 'false');
    await freeze.press('Space');
    assert.equal(await freeze.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await setup.locator('[data-focus="opponent"]').click();
    await setup.getByRole('button', { name: 'Earth', exact: true }).click();
    assert.match(await shadow.getAttribute('src'), /mud-b\.webp$/);
    // Random king deals a new random king to the Bot (each New Game entry does the same).
    await setup.getByRole('button', { name: 'Random king', exact: true }).click();
    assert.equal(await setup.locator('[data-focus="random-king"]').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await setup.getByRole('button', { name: 'More options', exact: true }).click();
    await setup.getByRole('radio', { name: 'Piece pool' }).click();
    const row = setup.locator('.pool-row').first(), piece = row.getByRole('checkbox');
    assert.equal(await piece.isChecked(), true);
    await row.click();
    assert.equal(await piece.isChecked(), false);
    await piece.press('Space');
    assert.equal(await piece.isChecked(), true);
    assert.equal(await setup.getByRole('radiogroup', { name: 'Your side' }).count(), 0);
    await minTarget(page, '.setup-sheet button:not([hidden])');
    await noSidewaysScroll(page);
    await page.goBack();
    await setup.locator('.pool-list').waitFor({ state: 'detached' });
    await setup.getByRole('heading', { name: 'More options', exact: true }).waitFor();
    await page.goBack();
    await setup.locator('.setup-overlay').waitFor({ state: 'hidden' });
    await page.goBack();
    await setup.waitFor({ state: 'detached' });
    await newGame(page).waitFor();
    assertNoErrors(errors);
  } finally { await page.close(); }
}

export async function checkDaylightSave(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const save = JSON.stringify({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4', 'e7-e5'], white: 'human', black: 'ai', rules: { kings: [null, null], hands: [[], []] }, pace: 'off' });
  try {
    // The launch page greets a returning player once; this check starts after that notice.
    await page.addInitScript(save => { localStorage.setItem('kingdown.solo-launch-seen', '1'); if (!localStorage.getItem('kingdown.save')) localStorage.setItem('kingdown.save', save); }, save);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    // Home shows "+ New game" beside a saved game only to a signed-in player, so the save guard needs a session: a
    // stored one, and a stand-in for the account service. The last route goes first: no request reaches a real /api.
    await page.addInitScript(() => {
      const now = Math.floor(Date.now() / 1000);
      localStorage.setItem('kingdown.auth', JSON.stringify({ access_token: 'local-check', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'local-check', user: { id: 'u-tester', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
    });
    await page.route(address => address.origin === origin && address.pathname.startsWith('/api/'), route => {
      const path = new URL(route.request().url()).pathname, json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (path === '/api/me/settings') return json({ settings: {}, me: { handle: 'tester', icon: null } });
      if (path === '/api/me/games') return json({ games: [], invitations: [] });
      if (path === '/api/me/record') return json({ handle: 'tester', icon: null, record: {}, blocks: [], history: [], next_before: null, next_blocks_after: null });
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });
    await page.goto(origin + '/next.html');
    await page.locator('.home-resume').waitFor();
    await newGame(page).click();
    const setup = setupTable(page);
    await setup.getByRole('button', { name: 'Start game', exact: true }).click();
    await setup.getByRole('heading', { name: 'Start a new game?' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), save);
    await setup.getByRole('button', { name: 'Keep my game' }).click();
    await setup.getByRole('button', { name: 'Start game', exact: true }).click();
    await setup.getByRole('heading', { name: 'Start a new game?' }).waitFor();
    await page.goBack();
    await setup.locator('.setup-overlay').waitFor({ state: 'hidden' });
    await page.goBack();
    await page.locator('.home-resume').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), save);
    await newGame(page).click();
    await setup.getByRole('button', { name: 'Start game', exact: true }).click();
    await setup.getByRole('button', { name: 'Start a new game', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.play-game') && JSON.parse(localStorage.getItem('kingdown.save'))?.moves.length === 0);
    // Home stays until the new board can draw (main.ts: progressive art), which is slow on a runner without a GPU.
    await page.locator('.home-topbar').waitFor({ state: 'hidden', timeout: 20000 });
  } finally { await page.close(); }
}
