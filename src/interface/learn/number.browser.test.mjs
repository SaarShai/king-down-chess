import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webkit } from 'playwright';
import { createServer } from 'vite';

test('the wide Learn board leaves a full line for the puzzle number under the King', async () => {
  const server = await createServer({ envDir: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const browser = await webkit.launch();
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/next.html?learn=18');
    const number = page.locator('.play-game[data-puzzle=learn] .opponent-clock');
    await number.waitFor();
    assert.equal(await number.textContent(), 'Puzzle 20');
    assert.ok(await number.evaluate(el => el.clientHeight >= Math.floor(parseFloat(getComputedStyle(el).lineHeight))));
  } finally { await browser.close(); await server.close(); }
});
