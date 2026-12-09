// The shown king names use the display map; saved IDs and art paths stay unchanged.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env, answerCheckHost } from './lib/checks.mjs';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
const out = process.env.KING_LABEL_SHOTS || env('PLAYABLE_OUT'); mkdirSync(out, { recursive: true });
const next = new URL('next.html', env('PLAYABLE_URL')).href;
const sizes = [[360, 640], [390, 844], [430, 932], [768, 1024], [844, 390], [1440, 900]];
const results = [];
async function cleanWords(page) {
  const words = await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[aria-label], [alt], [title]')].filter(node => node.getClientRects().length).flatMap(node => ['aria-label', 'alt', 'title'].map(attr => node.getAttribute(attr) || ''))].join('\n'));
  assert.doesNotMatch(words, /\b(Stratus|Mud)\b/);
}
async function shot(page, browser, name) {
  await page.waitForTimeout(700); // Wait for the shell view transition before the capture.
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); });
  await page.screenshot({ path: join(out, `${browser}-${page.viewportSize().width}x${page.viewportSize().height}-${name}.png`) });
}
for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await type.launch({ headless: true });
  try {
    for (const [width, height] of sizes.filter(([w, h]) => name === 'chromium' || w <= 430 || h <= 430)) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await answerCheckHost(context);
      await context.addInitScript(() => localStorage.setItem('kingdown.solo-launch-seen', '1'));
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // Play on a fresh Home opens New Game (owner, 2026-12-04).
      await page.goto(next); await page.locator('.home-hero-new').click();
      const panel = page.locator('dialog.new-game-panel[open]'); await panel.waitFor();
      // A new player finds Powers and Cards inside "More" (progress.ts): one press shows both.
      const more = panel.locator('[data-focus="fold"]'); if (await more.count()) await more.click();
      await panel.getByRole('switch', { name: 'Powers', exact: true }).click();
      await panel.getByRole('button', { name: 'Choose king', exact: true }).click();
      assert.deepEqual(await panel.locator('.king-choice').allTextContents(), ['Frost', 'Flame', 'Sky', 'Earth', 'Spirit', 'Shadow']);
      assert.equal(await panel.getByRole('button', { name: 'Sky', exact: true }).getAttribute('data-king'), 'Stratus');
      assert.equal(await panel.getByRole('button', { name: 'Earth', exact: true }).getAttribute('data-king'), 'Mud');
      await panel.getByRole('button', { name: 'Sky', exact: true }).click();
      await panel.locator('.king-grid').scrollIntoViewIfNeeded(); await cleanWords(page); await shot(page, name, 'powers');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Start game', exact: true }).click();
      // The game screen stays hidden until the new board can draw (main.ts: progressive art); hidden text reads empty.
      await page.waitForFunction(() => { const game = document.querySelector('.play-game'); return game?.dataset.state === 'ready' && getComputedStyle(game).visibility === 'visible' && !document.querySelector('.play-versus'); });
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
      assert.deepEqual(saved.rules.kings[0], { king: 'Stratus', power: 'Flight' });
      assert.equal(await page.locator('.play-own .play-power-coin img').getAttribute('src'), '/ui/powers/flight.webp');
      // The paper skin draws the power name in capitals (paper-skin-hud.css).
      assert.match(await page.locator('.play-own .play-power').innerText(), /Flight/i);
      await cleanWords(page); await shot(page, name, 'sky-game');
      // The Field Guide (owner, 2026-12-04): The six Kings lists each king by its shown name and opens one king at a time.
      // A section or king change draws a new book; the old one leaves with .shell-departing.
      await page.goto(next + '#guide');
      const book = page.locator('.field-guide:not(.shell-departing)');
      await book.getByRole('navigation', { name: 'Field Guide sections', exact: true }).getByRole('button', { name: 'The six Kings', exact: true }).click();
      const kings = book.locator('nav.fg-rail[aria-label="The six Kings"]');
      for (const king of ['Earth King', 'Sky King']) {
        assert.equal(await kings.getByRole('button', { name: king, exact: true }).count(), 1);
        await kings.getByRole('button', { name: king, exact: true }).click();
        await book.getByRole('heading', { level: 2, name: king, exact: true }).waitFor();
        assert.equal(await book.getByRole('heading', { name: king, exact: true }).count(), 1);
        await cleanWords(page);
      }
      await page.waitForTimeout(700);
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); });
      const skyBox = await book.getByRole('heading', { name: 'Sky King', exact: true }).boundingBox();
      assert(skyBox && skyBox.y >= 0 && skyBox.y + skyBox.height < height - 56, 'The Sky label is in the guide capture.');
      await cleanWords(page); await shot(page, name, 'guide-kings');
      assert.deepEqual(errors, []);
      results.push({ browser: name, width, height, checks: ['powers labels and IDs', 'Sky game and coin', 'saved Stratus ID', 'guide labels', 'visible and accessible text', 'no page errors'] });
      await context.close();
    }
    // The old page still uses the same picker IDs, with the new shown text and titles.
    const context = await browser.newContext({ reducedMotion: 'reduce' }); await answerCheckHost(context);
    const page = await context.newPage(); await page.goto(new URL('index.html', env('PLAYABLE_URL')).href);
    await page.locator('#new-game').evaluate(dialog => dialog.showModal());
    assert.deepEqual(await page.locator('#pick-0 .em-name').allTextContents(), ['Frost', 'Flame', 'Sky', 'Earth', 'Spirit', 'Shadow']);
    assert.match(await page.locator('#pick-0 [data-king="Stratus"]').getAttribute('title'), /^Sky king:/);
    await cleanWords(page); await context.close();
  } finally { await browser.close(); }
}
writeFileSync(join(out, 'checks.json'), JSON.stringify(results, null, 2));
console.log(`PASS: ${results.length} screen and browser cases, plus both old-page pickers.`);
