import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';
import { GAME_KEY } from '../saved';

test('a first visit can leave setup for guided Play or start with powers and cards immediately', async () => {
  const server = await createServer({
    envFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    const url = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?place=hall`;
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const tab = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block' });
      tab.setDefaultTimeout(30_000);
      await tab.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
      await tab.addInitScript(() => {
        localStorage.setItem('kingdown.board-style', 'pixel');
        localStorage.setItem('kingdown.solo-launch-seen', '1');
      });
      const match = tab.getByRole('button', { name: 'New match', exact: true });
      const setup = tab.locator('dialog.look-page[open]');
      const savedChoice = () => tab.evaluate(key => localStorage.getItem(key), GAME_KEY);
      await tab.goto(url);
      await match.waitFor();
      const hall = tab.locator('.play-home[data-hall]');
      await tab.setViewportSize({ width: 390, height: 844 });
      await tab.locator('.play-home[data-phone]').waitFor();
      await tab.setViewportSize({ width: 718, height: 937 });
      await tab.locator('.play-home[data-hall]:not([data-phone])').waitFor();
      expect(await hall.evaluate(node => [node.clientWidth, node.clientHeight])).toEqual([718, 937]);
      // Model a request arriving while the opening covers it. Use a local button with no account action.
      const covered = await hall.evaluate(home => {
        const row = document.createElement('div'), action = document.createElement('button');
        row.className = 'hall-request';
        row.append(action); home.append(row);
        const root = document.documentElement;
        root.setAttribute('data-gold-first', '');
        action.focus();
        const before = [getComputedStyle(action).visibility, document.activeElement === action];
        root.removeAttribute('data-gold-first');
        const after = getComputedStyle(action).visibility;
        row.remove();
        return [...before, after];
      });
      expect(covered).toEqual(['hidden', false, 'visible']);
      await match.click();
      await setup.locator('[data-key=cards]').waitFor();
      await tab.keyboard.press('Escape');
      await match.waitFor();
      expect(await savedChoice()).toBeNull();
      await tab.locator('.home-quick').click();
      await tab.locator('.play-game[data-puzzle=learn]').waitFor();

      await tab.goto(url);
      await match.click();
      for (const feature of ['powers', 'cards']) {
        const control = setup.locator(`[data-key="${feature}"]`);
        if (!await control.isChecked()) await control.click();
        await setup.locator(`[data-key="${feature}"][aria-checked=true]`).waitFor();
      }
      await setup.locator('[data-key=play]').click();
      await tab.locator('.play-game:not([data-battle]):not([data-puzzle])').waitFor();
      expect(await savedChoice()).toBe('both');
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 120_000);
