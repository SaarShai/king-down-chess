// The shown king names use the display map; saved IDs and art paths stay unchanged.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env, answerCheckHost } from './lib/checks.mjs';
import { choice, closeChoice, DOUBLE_TAP, guideFromMenu, plate, play, returning, showSetup, turn } from './lib/screen-names.mjs';
const NAMES = { Frost: 'Frost', Flame: 'Flame', Stratus: 'Sky', Mud: 'Earth', Spirit: 'Spirit', Shadow: 'Shadow' };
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
      await returning(context);
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => {
        // In WebKit a notice, not a fault: entry.ts leaves it out of the error reports too.
        if (name === 'webkit' && /^ResizeObserver loop completed with undelivered notifications\.?$/.test(error.message)) return;
        errors.push(error.message);
      });
      // The kings are chosen on Home: Powers, then your plate.
      await page.goto(next); await showSetup(page); await turn(page, 'powers', true);
      await plate(page, 'own').click(); await choice(page).locator('[data-king]').first().waitFor();
      const shown = await choice(page).locator('[data-king]').evaluateAll(all => all.map(n => [n.dataset.king, (n.getAttribute('aria-label') || n.textContent).trim()]));
      assert.deepEqual(shown.map(([id]) => id).sort(), Object.keys(NAMES).sort());
      for (const [id, words] of shown) assert.match(words, new RegExp(`\\b${NAMES[id]}\\b`), `${id} is shown as ${words}`);
      await choice(page).locator('[data-king="Stratus"]').click();
      await cleanWords(page); await shot(page, name, 'powers');
      await closeChoice(page); await play(page).click();
      // The game screen stays hidden until the new board can draw (main.ts: progressive art); hidden text reads empty.
      await page.waitForFunction(() => { const game = document.querySelector('.play-game'); return game?.dataset.state === 'ready' && getComputedStyle(game).visibility === 'visible' && !document.querySelector('.play-versus'); });
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
      assert.deepEqual(saved.rules.kings[0], { king: 'Stratus', power: 'Flight' });
      assert.match(await page.locator('.play-own .play-power-coin img').getAttribute('src'), /\/(?:medal-)?flight[\w.-]*$/);
      // The paper skin draws the power name in capitals (paper-skin-hud.css).
      assert.match(await page.locator('.play-own .play-power').innerText(), /Flight/i);
      await cleanWords(page); await shot(page, name, 'sky-game');
      // The Field Guide (owner, 2026-12-04): The six Kings lists each king by its shown name and opens one king at a time.
      // A section or king change draws a new book. The whole Guide stands in the menu of the match.
      await guideFromMenu(page);
      const book = page.locator('dialog.guide-dialog[open]');
      await book.getByRole('toolbar', { name: 'Guide sections', exact: true }).getByRole('button', { name: 'Kings', exact: true }).click(); await page.waitForTimeout(DOUBLE_TAP);
      const kings = book.locator('nav.fg-rail[aria-label="Kings"]');
      for (const king of ['Earth King', 'Sky King']) {
        assert.equal(await kings.getByRole('button', { name: king, exact: true }).count(), 1);
        await kings.getByRole('button', { name: king, exact: true }).click(); await page.waitForTimeout(DOUBLE_TAP);
        // The page of this king is open: his powers stand on it. A phone leaves out the heading with his name, because the row above says it.
        await book.locator(`nav.fg-power-tabs[aria-label="${king} powers"]`).waitFor();
        assert.equal(await kings.getByRole('button', { name: king, exact: true }).getAttribute('aria-current'), 'true');
        assert.equal(await book.getByRole('heading', { name: king, exact: true, includeHidden: true }).count(), 1);
        await cleanWords(page);
      }
      await page.waitForTimeout(700);
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode().catch(() => {}))); });
      const skyBox = await book.locator('h2, nav.fg-rail strong').filter({ hasText: /^Sky(?: King)?$/ }).locator('visible=true').first().boundingBox();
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
