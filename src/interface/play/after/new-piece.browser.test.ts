import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';
import { rulesOf } from '../saved';

test('one tap on a Sacrifice Pawn opens the question and a second tap chooses the piece', async () => {
  const hand = ['Salvation', 'MorphP', 'Burn', 'Sacrifice'] as const;
  const save = JSON.stringify({
    back: '', fen: '7k/3p3p/s7/b7/8/8/8/R6K w - - 0 1', moves: ['Ra1xa5', 'h7-h6', 'Ra5xa6'],
    white: 'ai', black: 'human', sound: false, rules: rulesOf('cards', [null, null], [[...hand], [...hand]]),
  });
  const server = await createServer({ envFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await page.addInitScript(save => {
        localStorage.setItem('kingdown.solo-launch-seen', '1');
        localStorage.setItem('kingdown.save', save);
      }, save);
      await page.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html`);
      await page.locator('.home-resume').first().click();
      const card = page.locator('.play-own .play-card', { hasText: 'Sacrifice' });
      await card.tap();
      await expect.poll(() => card.getAttribute('aria-pressed')).toBe('true');
      const pawn = page.locator('.play-square[data-square="51"]'), box = (await pawn.boundingBox())!;
      const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * .6);
      await tap();
      const dialog = page.locator('dialog.new-piece[open]');
      // A touch browser may retarget the board's click to either button, without a new pointerdown.
      for (const name of ['Beast', 'Cancel']) {
        const button = dialog.getByRole('button', { name });
        await button.dispatchEvent('click', { detail: 1 });
        expect(await button.isEnabled()).toBe(true);
        expect(await dialog.isVisible()).toBe(true);
      }
      await tap();
      await page.locator('.play-game[data-state=draft]').waitFor();
      expect(await page.locator('.play-reader').innerText()).toContain('Beast back on d7');
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60_000);
