import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

/** A match that an earlier version kept: Home offers it on the page of the games. */
const KEPT = JSON.stringify({ back: '', fen: '7k/1R6/8/8/7p/6p1/1P4PP/R5K1 w - - 0 20', moves: [], white: 'human', black: 'ai', coords: true, link: null, daily: null, resigned: null, skill: 'beginner', sound: true, pace: 'normal', rules: { kings: [null, null], hands: [[], []] } });

test('there is one Home: the X, Escape and Back leave Before Play for the hall in one step, with the new name on the stone', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const page = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(60_000);
      await page.addInitScript(() => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.game-type', 'powers']]) localStorage.setItem(key, value); });
      await page.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?home=hall&games=6&tried=1`);
      const home = page.locator('.play-home'), stone = home.locator('[data-stone=line]');
      const inHall = async (name: string) => { await stone.waitFor(); expect(await home.getAttribute('data-page')).toBeNull(); expect(await stone.textContent()).toBe(`Win the ${name}’s crown`); expect(await stone.evaluate(node => node === document.activeElement)).toBe(true); };
      // "Before Play" stands over the hall. The halls of the rivals are one step further, and every choice counts at once.
      const before = page.locator('dialog.look-page'), key = (name: string) => before.locator(`[data-key="${name}"]`), title = (name: string) => before.getByRole('heading', { name, level: 1 }).waitFor(), hub = () => key('play').waitFor();
      expect(await stone.textContent()).toBe('Win the Earth King’s crown');
      const ways: [string, () => Promise<unknown>][] = [['Sky King', () => key('close').click()], ['Flame King', () => page.keyboard.press('Escape')], ['Frost King', () => page.goBack()]];
      for (const [king, out] of ways) {
        await stone.click(); await hub(); await key('rival').click(); await key('next').waitFor(); await key('next').click(); await title(king);
        await before.getByRole('button', { name: 'Done' }).click(); await hub(); expect(await key('rival').getAttribute('aria-label')).toContain(king); await out(); await before.waitFor({ state: 'detached' }); await inHall(king);
      }
      // Two steps in, Back and Escape each take one step out. A king is taken when he is chosen, also with the X; his power goes back at once.
      await stone.click(); await hub(); await key('own').click(); await key('king-Frost').click(); await title('Frost King'); await key('close').click(); await hub(); expect(await key('own').textContent()).toBe('Frost King');
      await key('own').click(); await title('Frost King'); await key('power-IceWall').click(); await hub(); expect(await key('own').textContent()).toBe('Frost King'); expect(await key('own-power').textContent()).toBe('Ice Wall');
      await key('cards').click(); await expect.poll(() => key('cards').getAttribute('aria-checked')).toBe('true'); expect(await key('powers').getAttribute('aria-checked')).toBe('true');
      // Both times may stand at once.
      await key('clock').click(); const turn = before.getByRole('slider', { name: 'Each turn' }), match = before.getByRole('slider', { name: 'Whole match' }); await turn.press('End'); await match.press('ArrowRight'); expect(await turn.getAttribute('aria-valuenow')).toBe('2'); expect(await match.getAttribute('aria-valuenow')).toBe('1');
      await page.goBack(); await hub(); expect(await page.evaluate(() => { const { speed, whole } = JSON.parse(localStorage.getItem('kingdown.game-options')!); return [speed, whole]; })).toEqual(['turn30', 'fast']); await page.keyboard.press('Escape'); await before.waitFor({ state: 'detached' }); await stone.waitFor();
      // The page of the games that wait: the X, Escape and Back go to the hall too, also from the next match that opens on it. Back never leaves the game.
      await page.evaluate(save => localStorage.setItem('kingdown.save.kept', save), KEPT); await page.reload(); await stone.waitFor(); expect(await stone.textContent()).toBe('Your games');
      const games = async () => { await stone.click(); await home.locator('.home-change').waitFor(); expect(await home.getAttribute('data-page')).toBe('games'); }, back = async () => { await stone.waitFor(); expect(await home.getAttribute('data-page')).toBeNull(); expect(await stone.textContent()).toBe('Your games'); };
      for (const out of [() => home.getByRole('button', { name: 'Back to Home' }).click(), () => page.keyboard.press('Escape'), () => page.goBack()]) { await games(); await out(); await back(); await games(); await home.locator('.home-change').click(); await home.locator('[data-foot]').waitFor(); await out(); await back(); }
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 180_000);
