import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { webkit } from 'playwright';

test('piece help uses the width of the paper when the clock is taller than the heading', async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.setContent(`<main class="play-game" data-says="words" data-time style="--t-log-h:96px;--t-log-w:370px">
      <div class="play-reader" data-fit="2"><div class="play-narr-copy" style="width:288px">
        <span class="turn-clock" style="height:22px;width:104px">2d 23h left</span>
        <div class="play-headline">Black Archer on b8</div>
        <p class="learn-short" style="overflow:hidden">Moves 1 square. Only shots capture, exactly 2 straight or diagonally ahead over pieces.</p>
      </div></div></main>`);
    await page.addStyleTag({ content: readFileSync(new URL('./say.css', import.meta.url), 'utf8') });
    const copy = page.locator('.play-narr-copy');
    assert.equal(await copy.locator('p').evaluate(el => el.clientWidth), 288);
    assert.ok(await copy.evaluate(el => el.scrollHeight <= 76));
  } finally { await browser.close(); }
});
