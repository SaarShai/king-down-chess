import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

test('Earlier sets in the hall: a drawer opens, its puzzles open, and Escape, Back and the cross each go one step', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html`, browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const open = async (query: string) => {
        const tab = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }), faults: string[] = []; tab.setDefaultTimeout(60_000); tab.on('pageerror', error => faults.push(error.message)); await tab.clock.setFixedTime(new Date('2026-12-26T12:00:00'));
        await tab.addInitScript(() => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.three-seals.v1', '2'], ['kingdown.dailyPuzzles.v2.25', JSON.stringify({ version: 1, activeSetNumber: 25, puzzleIndex: 1, results: ['clean'], missed: false, heartsLeft: 2, completedSetNumber: null, completedOnDate: null, streak: 0 })]]) localStorage.setItem(key, value); });
        await tab.goto(`${at}${query}#daily`); return { tab, faults };
      };
      const title = (tab: Tab, text: string) => tab.waitForFunction(text => document.querySelector('.look-page:not([data-leaving]) h1')?.textContent === text, text), keys = (tab: Tab) => tab.evaluate(() => [...document.querySelectorAll<HTMLElement>('.look-page button')].map(one => `${one.dataset.key} ${one.textContent}`));
      /** The game takes no second press within half a second on a page that has just come: a double tap must not press what lies below. */
      const hand = (tab: Tab) => tab.waitForTimeout(600);
      const { tab, faults } = await open('?home=hall'); await title(tab, 'Daily Puzzles'); await tab.locator('[data-key=earlier]').click(); await title(tab, 'Earlier sets');
      expect(await keys(tab)).toEqual(['day-27 Start', 'day-26 Daily #26', 'day-25 Daily #25', 'day-24 Daily #24', 'day-23 Daily #23', 'more Show more', 'close Back to Daily']);
      await tab.locator('[data-key=day-25]').press('Enter'); await tab.waitForFunction(() => document.querySelector('[data-key=day-25]')?.textContent === 'Continue'); expect(await tab.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Daily #25, Thursday 24 December, Continue');
      await tab.keyboard.press('Enter'); await title(tab, 'Daily #25');
      // Back in the chest the same drawer is open. The next leaf is one step, and each way out takes one step.
      await tab.keyboard.press('Escape'); await title(tab, 'Earlier sets'); expect((await keys(tab))[2]).toBe('day-25 Continue');
      await hand(tab); await tab.locator('[data-key=day-25]').click(); await title(tab, 'Daily #25'); await tab.goBack(); await title(tab, 'Earlier sets'); expect(await tab.locator('.play-home[data-night]').count()).toBe(0);
      for (const out of [() => tab.keyboard.press('Escape'), () => tab.goBack(), () => tab.locator('[data-key=close]').click()]) { await hand(tab); await tab.locator('[data-key=more]').click(); await tab.locator('[data-key=day-22]').waitFor(); await hand(tab); await out(); await tab.locator('[data-key=day-27]').waitFor(); }
      await tab.goBack(); await title(tab, 'Daily Puzzles'); expect(faults).toEqual([]); await tab.close();
      const plain = await open('?home=plain'); await plain.tab.getByRole('button', { name: 'Earlier sets' }).click(); await plain.tab.locator('.kd-daily-earlier').waitFor(); expect(await plain.tab.locator('.look-page').count()).toBe(0);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 240_000);
