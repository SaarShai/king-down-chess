// New Game: the Bot's random king, its picker, and the Cards popup. Set PLAYABLE_URL and PLAYABLE_OUT.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const engines = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
const browser = await engines.chromium.launch({ headless: true });
const base = process.env.PLAYABLE_URL, out = process.env.PLAYABLE_OUT;
assert(base && out, 'Set PLAYABLE_URL and PLAYABLE_OUT.'); mkdirSync(out, { recursive: true });
const next = new URL('next.html', base).href;
const panel = page => page.locator('dialog.new-game-panel[open]');
const sheet = page => page.locator('.setup-sheet');
const failures = [];
async function settled(page) {
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('dialog[open] img')].map(img => img.decode().catch(() => {}))); });
  await page.waitForTimeout(250);
}
/** No box in the open dialog is wider than its parent's scroll box, and the sheet fits the view. */
async function fits(page) {
  const faults = await panel(page).evaluate(dialog => {
    const bad = [];
    for (const node of dialog.querySelectorAll('*')) {
      if (node.closest('[hidden], .kd-sr') || !node.getClientRects().length) continue;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') bad.push(`${node.className} scrolls sideways`);
    }
    const s = dialog.querySelector('.setup-sheet');
    if (s && !s.closest('[hidden]')) {
      const r = s.getBoundingClientRect();
      if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('sheet leaves the view');
    }
    return bad;
  });
  assert.deepEqual(faults, []);
}
async function shot(page, name) { await settled(page); await fits(page); await page.screenshot({ path: join(out, name) }); }
async function open(page) {
  // Play on a fresh Home, "+ New game" below the games of a signed-in player (owner, 2026-12-04).
  await page.goto(next); await page.locator('.home-hero-new, .home-side-new').first().click(); await panel(page).waitFor(); await settled(page);
  // The first-visit control reveals Powers and Cards.
  const more = panel(page).locator('[data-focus="fold"]');
  if (await more.count()) { await more.click(); await settled(page); }
}
async function run(name, width, height, task) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 900, serviceWorkers: 'block', deviceScaleFactor: 2 });
  await context.route('**/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  try { await task(page); assert.deepEqual(errors, []); console.log(`PASS ${width}x${height} ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${width}x${height} ${name}: ${error}`); await page.screenshot({ path: join(out, `fault-${name}.png`) }).catch(() => {}); }
  finally { await context.close(); }
}
const botKing = page => panel(page).locator('#setup-opponent-king').textContent();
const powersOn = async page => {
  const s = panel(page).locator('[data-focus="powers-switch"]');
  if (await s.getAttribute('aria-checked') !== 'true') { await s.click(); await settled(page); }
};

await run('random-bot-king', 1440, 900, async page => {
  // Each entry deals a new random Bot king: over several entries more than one king shows.
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    await open(page); await powersOn(page);
    const name = await botKing(page);
    assert.doesNotMatch(name, /Random/); seen.add(name);
    await page.keyboard.press('Escape'); await panel(page).waitFor({ state: 'detached' });
  }
  assert(seen.size > 1, `the Bot's king changes between entries: ${[...seen]}`);
  await open(page); await powersOn(page);
  const seat = panel(page).locator('[data-focus="opponent"]');
  assert.equal(await seat.getAttribute('aria-haspopup'), 'dialog');
  assert.match(await seat.innerText(), /Bot Brain · Black[\s\S]*Change king/);
  await shot(page, '01-new-game-random-opponent-1440.png');
  // Cards on: a random Bot king that cards rule out gives way to Earth, Spirit or Shadow; cards off again keeps it.
  await panel(page).locator('[data-focus="cards-switch"]').click(); await settled(page);
  assert.match(await botKing(page), /earth|spirit|shadow/i);
  await panel(page).locator('[data-focus="cards-switch"]').click(); await settled(page);
  // The seat opens the Bot's king picker with the one-line intro; a pick changes the seat and the started game.
  await seat.click(); await sheet(page).waitFor(); await settled(page);
  assert.equal(await sheet(page).locator('h2').textContent(), 'Bot Brain’s king');
  assert.match(await sheet(page).locator('.setup-intro').innerText(), /Each king plays with one power/);
  assert.equal(await sheet(page).locator('[data-focus="random-king"]').getAttribute('aria-pressed'), 'true');
  // Random king deals a new random king.
  const first = await botKing(page); let changed = false;
  for (let i = 0; i < 8 && !changed; i++) {
    await sheet(page).locator('[data-focus="random-king"]').click(); await settled(page);
    changed = await botKing(page) !== first;
  }
  assert(changed, 'Random king deals a new king');
  assert.equal(await sheet(page).locator('[data-focus="random-king"]').getAttribute('aria-pressed'), 'true');
  const current = await botKing(page);
  const other = /frost/i.test(current) ? 'Shadow' : 'Frost';
  await sheet(page).locator(`[data-king="${other}"]`).click(); await settled(page);
  assert.equal(await sheet(page).locator(`[data-king="${other}"]`).getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).locator('[data-focus="random-king"]').getAttribute('aria-pressed'), 'false');
  await shot(page, '02-opponent-king-picker-1440.png');
  const picked = await botKing(page);
  assert.match(picked, other === 'Frost' ? /Frost/i : /Shadow/i);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await panel(page).getByRole('button', { name: 'Start game' }).click();
  await page.locator('.play-game').waitFor();
  await page.waitForTimeout(500);
  const save = await page.evaluate(() => localStorage.getItem('kingdown.save'));
  assert(save, 'the started game is saved');
  const kings = [...save.matchAll(/"king":"(\w+)"/g)].map(m => ({ king: m[1] }));
  assert(kings.some(k => k?.king === (other === 'Frost' ? 'Frost' : 'Shadow')), `the started game plays the picked Bot king: ${JSON.stringify(kings)}`);
});

await run('cards-popup', 1440, 900, async page => {
  await open(page);
  const switchCards = panel(page).locator('[data-focus="cards-switch"]');
  const before = await switchCards.getAttribute('aria-checked');
  // The Cards box opens the popup; it does not flip the switch.
  await panel(page).locator('[data-focus="cards"]').click(); await sheet(page).waitFor(); await settled(page);
  assert.equal(await switchCards.getAttribute('aria-checked'), before);
  assert.equal(await sheet(page).locator('h2').textContent(), 'Cards');
  assert.match(await sheet(page).locator('.setup-intro').innerText(), /same 4 cards/);
  // The gallery shows the default deal pool: the 11 fair-band cards.
  assert.equal(await sheet(page).locator('.gallery-card').count(), 11);
  assert.equal(await sheet(page).locator('.gallery-card img').count(), 11);
  await shot(page, '03-cards-popup-gallery-1440.png');
  const freeze = sheet(page).locator('[data-focus="Freeze"]');
  await freeze.click(); await settled(page);
  assert.equal(await freeze.getAttribute('aria-expanded'), 'true');
  assert.match(await freeze.locator('.gallery-card-rule').innerText(), /freeze an enemy piece/i);
  const burn = sheet(page).locator('[data-focus="Burn"]');
  await burn.click(); await settled(page);
  assert.equal(await freeze.getAttribute('aria-expanded'), 'false');
  assert.match(await burn.locator('.gallery-card-rule').innerText(), /captures an enemy piece/);
  await freeze.click(); await settled(page);
  await sheet(page).locator('.panel-body').evaluate(node => { node.scrollTop = 0; });
  await shot(page, '04-cards-popup-detail-1440.png');
  // The popup switch turns cards on and off, and the New Game switch follows.
  const inner = sheet(page).locator('[data-focus="cards-sheet-switch"]');
  await inner.click(); await settled(page);
  assert.notEqual(await switchCards.getAttribute('aria-checked'), before);
  await inner.click(); await settled(page);
  assert.equal(await switchCards.getAttribute('aria-checked'), before);
  // The switch on the New Game screen toggles alone and opens nothing.
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await switchCards.click(); await settled(page);
  assert.equal(await page.locator('.setup-overlay').isHidden(), true);
  assert.notEqual(await switchCards.getAttribute('aria-checked'), before);
});

await run('cards-popup-phone', 390, 844, async page => {
  await open(page);
  await fits(page);
  await panel(page).locator('[data-focus="cards"]').click(); await sheet(page).waitFor(); await settled(page);
  // Haste is outside the fair band: the default gallery leaves it out.
  assert.equal(await sheet(page).locator('[data-focus="Haste"]').count(), 0);
  const flight = sheet(page).locator('[data-focus="Flight"]');
  await flight.click(); await settled(page);
  assert.equal(await flight.getAttribute('aria-expanded'), 'true');
  await shot(page, '05-cards-popup-phone-390.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await panel(page).getByRole('button', { name: 'You · White. Change king', exact: true }).click(); await sheet(page).waitFor(); await settled(page);
  assert.match(await sheet(page).locator('.setup-intro').innerText(), /Each king plays with one power/);
  await shot(page, 'extra-powers-popup-phone-390.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await shot(page, 'extra-new-game-phone-390.png');
});

await browser.close();
if (failures.length) { console.log(`${failures.length} failed: ${failures.join(', ')}`); process.exit(1); }
console.log('all passed');
