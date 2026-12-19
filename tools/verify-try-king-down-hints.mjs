// The parked hints in the Try King Down studies (prototypes/try-king-down, KD-2026-12-13-HINTS). Each page opens from
// disk at 390x844, without and with ?hints=on:
//   Start: board 1 shows Hint only with hints=on; after a wrong move the nudge shows either way, and Hint sits beside
//   Try again only with hints=on.
//   Week one and Week two: Get a clue shows only with hints=on (Week two after a wrong move).
//   index.html: the clue sentences show only with hints=on.
// Usage: npm run check:browser try-king-down-hints
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertNoErrors, launch, trapErrors } from './lib/checks.mjs';

const root = resolve('prototypes/try-king-down');
const url = (file, hints) => pathToFileURL(resolve(root, file)).href + (hints ? '?hints=on' : '');
const shown = page => page.$$eval('[data-do]', els => els.filter(el => el.offsetParent).map(el => el.dataset.do));
const clueButton = page => page.getByRole('button', { name: /clue/i }).count();

const browser = await launch();
try {
  for (const hints of [false, true]) {
    const label = hints ? 'hints=on' : 'default';
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = trapErrors(page);

    await page.goto(url('games/start.html', hints));
    await page.locator('#sq-d5').waitFor();
    assert.equal((await shown(page)).includes('hint'), hints, `${label}: Start board 1 has Hint`);
    await page.click('#sq-d5');
    const pawn = (await shown(page)).filter(key => key.startsWith('square:') && key !== 'square:d5');
    for (const key of pawn) {
      if (!(await shown(page)).includes(key)) continue;
      await page.locator(`[data-do="${key}"]:visible`).first().click();
      await page.waitForTimeout(1500);
      const now = await shown(page);
      if (now.includes('retry')) break;
      if (now.includes('advance')) { await page.locator('[data-do="again"]:visible').first().click(); await page.waitForTimeout(800); }
      if (!(await shown(page)).includes(pawn[0])) { await page.click('#sq-d5'); await page.waitForTimeout(500); }
    }
    const miss = await shown(page);
    assert.ok(miss.includes('retry'), `${label}: a wrong move offers Try again`);
    assert.match(await page.locator('body').innerText(), /Another way\?/, `${label}: the wrong-move nudge shows`);
    assert.equal(miss.includes('hint'), hints, `${label}: Hint beside Try again`);

    await page.goto(url('games/week-one.html', hints));
    await page.locator('#tools').waitFor();
    assert.equal(await clueButton(page), hints ? 1 : 0, `${label}: Week one Get a clue`);

    await page.goto(url('index.html', hints));
    assert.equal(/two clues per day/.test(await page.locator('body').innerText()), hints, `${label}: the study list names clues`);

    await page.goto(url('games/week-two.html', hints));
    await page.locator('#tools').waitFor();
    assert.equal(/Ask for a clue/.test(await page.evaluate(() => document.body.textContent)), hints, `${label}: Week two help names clues`);
    assert.equal(await clueButton(page), 0, `${label}: Week two has no clue before a miss`);

    assertNoErrors(errors);
    await page.close();
    console.log(`${label}: Start, Week one, Week two and the study list pass.`);
  }
} finally { await browser.close(); }
