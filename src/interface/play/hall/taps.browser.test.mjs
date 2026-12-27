import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('phone Home leaves at least 44 CSS pixels for Sign in and the lineup stone without moving their words', async () => {
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 } });
    await page.setContent('<main class="play-home" data-hall="a" data-phone><button data-stone="sign" style="--x:21px;--y:84px;--w:150px;--h:63px"><span class="hall-word"></span></button><button data-stone="line" style="--x:108px;--y:1035px;--w:369px;--h:72px"><span class="hall-word"></span></button></main>');
    await page.addStyleTag({ content: readFileSync(new URL('./hall.css', import.meta.url), 'utf8') });
    for (const height of [667, 812]) {
      const k = height === 667 ? 667 / 1174 : 812 / 1266;
      await page.setViewportSize({ width: 375, height });
      await page.evaluate(k => {
        document.documentElement.dataset.hallFit = '';
        document.documentElement.style.cssText = `--hall-k:${k};--hall-x:0px;--hall-y:0px`;
      }, k);
      for (const [key, top] of [['sign', 84], ['line', 1035]]) {
        const button = page.locator('[data-stone=' + key + ']'), box = await button.boundingBox();
        assert.ok(box.height >= 44, key + ' at ' + height + ' is ' + box.height);
        assert.ok(Math.abs((await button.locator('.hall-word').boundingBox()).y - top * k) < .1);
      }
    }
  } finally { await browser.close(); }
});
