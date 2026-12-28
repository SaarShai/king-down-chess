import assert from 'node:assert/strict';
import { minTarget, noSidewaysScroll, trapErrors, assertNoErrors } from './checks.mjs';
import { choice, closeChoice, CUSTOM_NEW_GAME, home, NEW_MATCH, openCustomSetup, panel, pickKing, pickLevel, plate, play, RESUME, RETURNING, showSetup, tile, turn } from './screen-names.mjs';

// Home holds the choices of a match against the Bot. The sheet is for a match with a friend, and for ?custom=1.
export const setupTable = panel;
/** Beside a saved match it is New match, which shows the choices on Home. With ?custom=1 it opens the sheet. */
export const newGame = page => home(page).locator(CUSTOM_NEW_GAME).locator('visible=true').first();
/** Check that the Friend door opens the sheet of a match with a friend. */
export async function openFriendSetup(page) {
  await page.getByRole('button', { name: 'Play a friend', exact: true }).click();
  await setupTable(page).getByRole('button', { name: 'Get invite link', exact: true }).waitFor();
}

const states = async where => (await Promise.all(['Powers', 'Cards'].map(name => where.getByRole('switch', { name, exact: true }).getAttribute('aria-checked')))).join();
/** The owner's rule of 25 December: Powers and Cards are two switches, and each one changes only itself. All four states, each switch from each state. */
export async function switchesStandAlone(where, at) {
  await where.getByRole('switch', { name: 'Powers', exact: true }).waitFor();
  assert.equal(await where.getByRole('button', { name: /^(?:Basic|Both|Add powers.*|Add cards|Powers (?:and|&) cards)$/i }).count(), 0, `${at}: no button for two choices, and none for no choice`);
  for (const [name, want] of [['Powers', 'true,false'], ['Cards', 'true,true'], ['Powers', 'false,true'], ['Cards', 'false,false'], ['Cards', 'false,true'], ['Powers', 'true,true'], ['Cards', 'true,false'], ['Powers', 'false,false']]) {
    await where.getByRole('switch', { name, exact: true }).click();
    await where.getByRole('switch', { name, exact: true }).and(where.locator(`[aria-checked="${want.split(',')[name === 'Powers' ? 0 : 1]}"]`)).waitFor({ timeout: 3000 });
    assert.equal(await states(where), want, `${at}: ${name} changes only itself (powers, cards)`);
  }
}
/** The fold of the sheet with ?custom=1. It is a <details>, so nothing inside it is in the accessibility tree until this press. */
async function openOptions(setup) {
  const title = setup.locator('.setup-options:not([open]) > summary');
  if (await title.isVisible()) await title.click();
  await setup.getByRole('switch', { name: 'Powers', exact: true }).waitFor();
}

export async function checkDaylightSetup(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = trapErrors(page);
  try {
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    // A first visit: Play opens the first exercise, so Home shows no choice that this Play would not use.
    await page.goto(origin + '/next.html');
    await page.evaluate(() => localStorage.setItem('kingdown.solo-launch-seen', '1'));
    await play(page).waitFor();
    assert.equal(await play(page).getAttribute('aria-label'), 'Play the Archer exercise');
    assert.equal(await home(page).locator('.home-tile:visible, .home-plate:visible').count(), 0, 'a first visit has no switches and no plates');
    // Check the new hall before exercising the previous Home's inline controls.
    await home(page).locator('[data-stone=line]').click();
    const sheet = page.locator('dialog.look-page[open]');
    await switchesStandAlone(sheet, 'Hall');
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
    await page.evaluate(marks => { for (const [key, value] of Object.entries(marks)) localStorage.setItem(key, value); }, RETURNING);
    await page.goto(origin + '/next.html?look=before');
    await showSetup(page);
    assert.equal(await page.locator('dialog[open]').count(), 0, 'the choices of a match open no sheet');
    assert.equal(await home(page).getByRole('radiogroup', { name: 'Your side' }).count(), 0);
    assert.equal(await states(home(page)), 'false,false', 'both switches are off at first');
    assert.match(await plate(page, 'own').innerText(), /^You\b/);
    assert.match(await plate(page, 'other').innerText(), /^Bot\b[\s\S]*Friendly/);
    await switchesStandAlone(home(page), 'Home');
    // The clock shows all its times at once, and touches neither switch.
    assert.match(await tile(page, 'clock').innerText(), /Off/);
    await tile(page, 'clock').click();
    const times = choice(page).getByRole('radio');
    assert.ok(await times.count() > 2, 'every time of the clock is in sight');
    await times.last().click(); await closeChoice(page);
    assert.doesNotMatch(await tile(page, 'clock').innerText(), /Off/, 'the tile names the chosen time');
    assert.equal(await states(home(page)), 'false,false', 'the clock touches neither switch');
    await pickLevel(page, 'Fierce');
    assert.match(await plate(page, 'other').innerText(), /Fierce/);
    // A king who cannot play with cards: the nearest one who can takes his place, his plate says it, and Cards off brings the first one back.
    for (const seat of ['own', 'other']) {
      await turn(page, 'powers', true); await turn(page, 'cards', false);
      await pickKing(page, seat, 'Frost');
      const first = await plate(page, seat).getAttribute('aria-label') ?? '', words = await plate(page, seat).innerText();
      await turn(page, 'cards', true);
      assert.equal(await states(home(page)), 'true,true', `${seat}: Cards goes on with the Frost King on the seat, and Powers stays on`);
      // Crowns replaces the rival with the first eligible King on the road. Only our seat uses a stand-in.
      if (seat === 'other') assert.match(await plate(page, seat).getAttribute('aria-label'), /Earth King, March/, 'the first eligible rival plays with Cards');
      else assert.match(await plate(page, seat).innerText(), /cards/i, `${seat}: the plate says that this king stands here for the cards`);
      assert.doesNotMatch(await plate(page, seat).getAttribute('aria-label') + await plate(page, seat).innerText(), /Frost/, `${seat}: a king who can play with cards took the place`);
      assert.equal(await play(page).getAttribute('aria-disabled') ?? 'false', 'false', 'Play never waits for another king');
      await turn(page, 'cards', false);
      assert.deepEqual([await plate(page, seat).getAttribute('aria-label') ?? '', await plate(page, seat).innerText()], [first, words], `${seat}: Cards off brings the first king back`);
    }
    // The page of a plate marks the kings who cannot play with cards.
    await turn(page, 'cards', true);
    await plate(page, 'own').click();
    for (const king of ['Frost', 'Flame', 'Stratus']) assert.match(await choice(page).locator(`[data-king="${king}"]`).first().innerText(), /not with cards/i, `${king} cannot play with cards`);
    for (const king of ['Mud', 'Spirit', 'Shadow']) assert.doesNotMatch(await choice(page).locator(`[data-king="${king}"]`).first().innerText(), /not with cards/i, `${king} can play with cards`);
    // A line names these three before a choice. None is refused: a press chooses him, the line stays, and Cards goes off.
    const alone = /Choosing Frost, Flame or Sky turns Cards off\./;
    assert.match(await choice(page).innerText(), alone, 'the page names the kings without cards before a choice');
    await choice(page).locator('[data-king="Frost"]').first().click();
    assert.match(await choice(page).innerText(), alone, 'the line stays when such a king is chosen');
    await page.goBack(); await choice(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.home-plate')?.dataset.seat), 'own', 'Back of the browser closes the page of a plate, and the focus returns to the plate');
    assert.equal(await states(home(page)), 'true,false', 'a king who cannot play with cards turns Cards off, and Powers stays on');
    assert.match(await plate(page, 'own').getAttribute('aria-label') ?? '', /Frost/, 'the chosen king stands on the plate');
    await turn(page, 'cards', true);
    await minTarget(page, '.home-tile, .home-plate');
    await noSidewaysScroll(page);
    // The last choice stays for the next visit, and Play starts what Home shows.
    await page.reload(); await showSetup(page);
    assert.equal(await states(home(page)), 'true,true', 'the last choice stays');
    await play(page).click();
    await page.waitForFunction(() => document.querySelector('.play-game') && JSON.parse(localStorage.getItem('kingdown.save') ?? '{}').moves?.length === 0);
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
    assert.deepEqual([save.skill, save.rules.kings.every(Boolean), save.rules.hands.map(hand => hand.length)], ['club', true, [4, 4]], 'Play starts the match that Home showed: Fierce, with powers and cards');
    await page.evaluate(() => { for (const key of ['save', 'game-options', 'game-type']) localStorage.removeItem('kingdown.' + key); });
    // A match with a friend has the same two switches in sight, and no choice between Bot and Friend.
    await page.goto(origin + '/next.html'); await play(page).waitFor();
    await openFriendSetup(page);
    assert.equal(await setupTable(page).getByRole('radio', { name: /^(?:Bot|Friend)$/ }).count(), 0, 'Home is the page of the Bot');
    await switchesStandAlone(setupTable(page), 'Friend');
    await page.goBack(); await setupTable(page).waitFor({ state: 'detached' });
    // ?custom=1 exposes the full power-user customizers unchanged.
    await page.goto(origin + '/next.html?custom=1&look=before');
    await openCustomSetup(page);
    const setup = setupTable(page);
    await setup.getByRole('button', { name: 'Start match', exact: true }).waitFor();
    assert.equal(await setup.locator('input[type="checkbox"]').count(), 0);
    const level = setup.getByRole('radiogroup', { name: 'Difficulty' });
    await level.getByRole('radio', { checked: true }).press('End');
    assert.equal(await level.getByRole('radio', { name: 'Fierce' }).getAttribute('aria-checked'), 'true');
    await level.getByRole('radio', { checked: true }).press('Home');
    assert.equal(await level.getByRole('radio', { name: 'Friendly' }).getAttribute('aria-checked'), 'true');
    // With Powers off both armies have their plain king. Powers is a switch of its own: a king never turns it.
    await openOptions(setup);
    await setup.getByRole('switch', { name: 'Powers', exact: true }).click();
    assert.equal(await states(setup), 'true,false', '?custom=1: Powers changes only itself');
    await setup.getByRole('button', { name: 'You (White). Change king', exact: true }).click();
    const shadow = setup.locator('[data-focus="opponent"] .setup-figure img');
    // With Powers on, the Bot's seat shows its random king; a change of your king leaves it.
    await setup.locator('[data-king="Flame"]').click();
    const unknown = await shadow.getAttribute('src');
    await setup.locator('[data-king="Frost"]').click();
    assert.equal(await shadow.getAttribute('src'), unknown);
    await page.keyboard.press('Escape');
    // Isolate Frost's fallback. A random rival who also needs replacing gives a different two-King notice.
    await setup.locator('[data-focus="opponent"]').click();
    await setup.getByRole('button', { name: 'Earth', exact: true }).click();
    await page.keyboard.press('Escape');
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
    await setup.getByRole('radio', { name: 'Choose pieces' }).click();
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
    await page.addInitScript(save => {
      localStorage.setItem('kingdown.solo-launch-seen', '1');
      if (!sessionStorage.getItem('daylight-save.seeded')) {
        sessionStorage.setItem('daylight-save.seeded', '1');
        // This is the signed-in player's match. An unlabelled match stays with the guest.
        localStorage.setItem('kingdown.sync-owner', JSON.stringify({ userId: 'u-tester' }));
        localStorage.setItem('kingdown.save', save);
      }
    }, save);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    // Home shows New match beside a saved match only to a signed-in player, so the save guard needs a session: a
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
    await page.goto(origin + '/next.html?look=before');
    await home(page).locator(RESUME).waitFor();
    const kept = async at => assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), save, at);
    // New match shows the choices on Home and touches nothing; Play asks before the saved match goes.
    await home(page).locator(NEW_MATCH).click();
    await tile(page, 'powers').waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0, 'New match opens no sheet');
    await kept('New match keeps the saved match');
    const question = page.getByRole('heading', { name: 'Start a new match?' });
    await play(page).click(); await question.waitFor();
    await kept('the question keeps the saved match');
    await page.getByRole('button', { name: 'Keep my match', exact: true }).click(); await question.waitFor({ state: 'hidden' });
    await showSetup(page); await play(page).click(); await question.waitFor();
    await page.goBack(); await question.waitFor({ state: 'hidden' });
    await kept('Back keeps the saved match');
    await page.reload(); await home(page).locator(RESUME).waitFor();
    await kept('Reload keeps the saved match');
    await showSetup(page); await play(page).click(); await question.waitFor();
    await page.getByRole('button', { name: 'Start a new match', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.play-game') && JSON.parse(localStorage.getItem('kingdown.save'))?.moves.length === 0);
    // Home stays until the new board can draw (main.ts: progressive art), which is slow on a runner without a GPU.
    await page.locator('.home-topbar').waitFor({ state: 'hidden', timeout: 20000 });
  } finally { await page.close(); }
}
