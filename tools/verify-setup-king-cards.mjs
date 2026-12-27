// The sheet of a match (a friend's match, and with ?custom=1 one against the Bot): the Bot's random king, its picker, and the Cards popup. Set PLAYABLE_URL and PLAYABLE_OUT.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openCustomSetup, returning } from './lib/screen-names.mjs';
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
      const flow = getComputedStyle(node).overflowX, box = node.getBoundingClientRect();
      // A clipped box cannot scroll: there only a part that ends outside it counts.
      const wide = flow === 'clip' ? [...node.children].some(child => child.getBoundingClientRect().right > box.right + 1) : node.scrollWidth > node.clientWidth + 1 && flow !== 'visible';
      if (wide) bad.push(`${node.localName}.${node.className || node.id} is wider than its place: ${node.scrollWidth} in ${node.clientWidth} (${flow})`);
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
async function open(page, friend) {
  // Home has the choices of a plain Bot match; ?custom=1 keeps the whole sheet.
  // A friend's match has the sheet without it.
  await returning(page); await page.goto(friend ? next : `${next}?custom=1`);
  if (friend) { await page.locator('.home-friend').click(); await panel(page).waitFor(); } else await openCustomSetup(page);
  await settled(page);
  // Clock, powers and cards stand under one line that opens.
  const more = panel(page).locator('.setup-options:not([open]) > summary').locator('visible=true');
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

async function checkKings(page) {
  const names = await sheet(page).locator('.king-choice [data-button-label]').allInnerTexts();
  assert.deepEqual(names.sort(), ['Earth', 'Flame', 'Frost', 'Shadow', 'Sky', 'Spirit']);
  assert.equal(await sheet(page).locator('.king-pick[aria-pressed=true]').count(), 1);
  // The name of the power, in brackets how often it can be used (nothing there: always), and its rule.
  assert.match(await sheet(page).locator('.power-rule').innerText(), /^[A-Z][\w ]+?(?: \((?:once per match|\d+ uses)\))?\n.{20,}/);
}

await run('random-bot-king', 1440, 900, async page => {
  // Adding powers brings in the first rival of the crown road. Random king is a separate action.
  await open(page); await powersOn(page);
  assert.equal(await panel(page).locator('#setup-own-king').textContent(), 'Spirit King');
  assert.equal(await botKing(page), 'Earth King');
  const seat = panel(page).locator('[data-focus="opponent"]');
  assert.equal(await seat.getAttribute('aria-haspopup'), 'dialog');
  assert.match(await seat.innerText(), /Opponent \(Black\)[\s\S]*Change king/);
  await shot(page, '01-new-game-opponent-1440.png');
  const cards = panel(page).locator('[data-focus="cards-switch"]');
  assert.equal(await cards.getAttribute('aria-checked'), 'false', 'each switch changes alone');
  await cards.click(); await settled(page);
  assert.match(await botKing(page), /earth|spirit|shadow/i);
  await cards.click(); await settled(page);
  // All six houses are available with cards off.
  await seat.click(); await sheet(page).waitFor(); await settled(page);
  assert.equal(await sheet(page).locator('h2').textContent(), 'Enemy king');
  await checkKings(page);
  // Powers kept the king who stood there, so no random king has been asked for yet.
  assert.equal(await sheet(page).locator('[data-focus="random-king"]').getAttribute('aria-pressed'), 'false');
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
  await panel(page).getByRole('button', { name: 'Start match' }).click();
  await page.locator('.play-game').waitFor();
  await page.waitForTimeout(500);
  const save = await page.evaluate(() => localStorage.getItem('kingdown.save'));
  assert(save, 'the started game is saved');
  const kings = [...save.matchAll(/"king":"(\w+)"/g)].map(m => ({ king: m[1] }));
  assert(kings.some(k => k?.king === (other === 'Frost' ? 'Frost' : 'Shadow')), `the started game plays the picked Bot king: ${JSON.stringify(kings)}`);
});

await run('cards-popup', 1440, 900, async page => {
  await open(page, true);
  const switchCards = panel(page).locator('[data-focus="cards-switch"]');
  if (await switchCards.getAttribute('aria-checked') !== 'true') { await switchCards.click(); await settled(page); }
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
  assert.match(await freeze.locator('.gallery-card-rule').innerText(), /An enemy piece misses its next turn\./i);
  const burn = sheet(page).locator('[data-focus="Burn"]');
  await burn.click(); await settled(page);
  assert.equal(await freeze.getAttribute('aria-expanded'), 'false');
  assert.match(await burn.locator('.gallery-card-rule').innerText(), /Capture like a Queen, but only on the 4 centre squares\./);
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
  await open(page, true);
  await fits(page);
  await panel(page).locator('[data-focus="cards"]').click(); await sheet(page).waitFor(); await settled(page);
  // Haste is outside the fair band: the default gallery leaves it out.
  assert.equal(await sheet(page).locator('[data-focus="Haste"]').count(), 0);
  const flight = sheet(page).locator('[data-focus="Flight"]');
  await flight.click(); await settled(page);
  assert.equal(await flight.getAttribute('aria-expanded'), 'true');
  await shot(page, '05-cards-popup-phone-390.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // A king can be chosen while Powers is on.
  await powersOn(page);
  await panel(page).getByRole('button', { name: /^You\b.*Change king$/ }).click(); await sheet(page).waitFor(); await settled(page);
  await checkKings(page);
  await shot(page, 'extra-powers-popup-phone-390.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await shot(page, 'extra-new-game-phone-390.png');
});

await browser.close();
if (failures.length) { console.log(`${failures.length} failed: ${failures.join(', ')}`); process.exit(1); }
console.log('all passed');
