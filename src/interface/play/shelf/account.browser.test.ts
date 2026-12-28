import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

/** The pages of a player with an account: the record of the server comes later than the page, and a match against a person can give a badge. */
test('A late record comes to the page that stands, and the badge of a match against a person lands at Home', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, define: { 'import.meta.env.VITE_SUPABASE_URL': '"https://project.supabase.co"', 'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '"sb_publishable_fixture"' } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`, browser = await chromium.launch({ args: ['--mute-audio'] });
    const open = async (path: string, wide: number, tall: number, dots: number) => {
      const tab = await browser.newPage({ viewport: { width: wide, height: tall }, deviceScaleFactor: dots, reducedMotion: 'reduce' }), faults: string[] = []; tab.setDefaultTimeout(60_000); tab.on('pageerror', error => faults.push(error.message));
      if (path.startsWith('/next')) await tab.addInitScript(() => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.three-seals.v1', '2']]) localStorage.setItem(key, value); });
      await tab.goto(at + path); return { tab, faults };
    };
    const title = (tab: Tab, text: string) => tab.waitForFunction(text => document.querySelector('.look-page:not([data-leaving]) h1')?.textContent === text, text), names = (tab: Tab) => tab.evaluate(() => [...document.querySelectorAll('.look-page button')].map(one => one.textContent));
    try {
      for (const [wide, tall, dots] of [[390, 844, 3], [718, 937, 2]] as const) {
        const { tab, faults } = await open('/next.html?bar=sword', wide, tall, dots); await tab.locator('.play-home').waitFor();
        // The page's own modules: a test cannot import them inside `evaluate`.
        await tab.addScriptTag({ type: 'module', content: `import { openPage, bring } from '/src/interface/play/page/frame.ts'; import { playerPage } from '/src/interface/play/hall/player-page.ts'; import { numbersPage } from '/src/interface/play/shelf/numbers-page.ts'; import { ready } from '/src/interface/play/page/letters.ts';
          const none = () => {}, numbers = numbersPage({ numbers: () => ({ matches: 7, wins: 4, kings: [0, 3, 1, 0, 0, 0], moved: [{ piece: 'pawn', moves: 9 }], daily: 0 }), play: none }); let give = none;
          window.stand = async () => {
            await ready(); const made = playerPage({ name: 'brave-knight', record: () => new Promise(done => { give = done; }), kept: [], past: none, numbers: () => page.go(numbers.first()), sheet: none, account: { signOut: async () => {}, blocked: none, remove: none, icon: 'pawn', picture: none } });
            const first = made.first(); await bring(first); const page = await openPage(first, { name: 'You', closed: none }); made.open(page); numbers.open(page);
          };
          window.give = () => give({ totals: { played: 5, won: 3, drawn: 1, lost: 1 }, badges: [{ badge: 'first_win', earned_at: '2026-12-01T12:00:00Z' }] });` });
        await tab.waitForFunction(() => 'give' in window);
        const call = (name: string) => tab.evaluate(name => (window as unknown as Record<string, () => unknown>)[name](), name), word = (name: string) => tab.locator('.look-page').getByRole('button', { name, exact: true });
        // The numbers stay when the answer comes, and "You" has the record on the way back.
        await call('stand'); await title(tab, 'brave-knight'); await word('Your numbers').click(); await title(tab, '4 wins in 7 matches'); await call('give'); await tab.waitForTimeout(600); await title(tab, '4 wins in 7 matches');
        expect(await tab.locator('.look-page').textContent()).toContain('Bot matches on this device');
        await tab.keyboard.press('Escape'); await title(tab, 'brave-knight'); await tab.waitForFunction(() => document.querySelector('.look-page')?.textContent?.includes('3 wins'));
        expect(await tab.locator('.look-page').textContent()).toContain('Online matches');
        await tab.keyboard.press('Escape'); await expect.poll(() => tab.locator('.look-page').count()).toBe(0);
        // The shelf that stands shows the badges of the account at once.
        await call('stand'); await title(tab, 'brave-knight'); await word('Badges').click(); await title(tab, 'Badges'); expect(await names(tab)).toEqual(['Back']); await call('give'); await expect.poll(() => names(tab)).toEqual(['Back', 'First Win']);
        await word('First Win').click(); await title(tab, 'First Win'); await tab.keyboard.press('Escape'); await title(tab, 'Badges'); expect(await names(tab)).toEqual(['Back', 'First Win']); expect(faults).toEqual([]); await tab.close();
      }
      // The scene is a finished match that gave a badge a moment ago.
      const { tab, faults } = await open('/play-scenes.html?bar=sword&scene=online-win-badge', 718, 937, 2); await tab.locator('.play-result').waitFor({ state: 'attached' }); await tab.waitForTimeout(1500);
      await tab.evaluate(() => { location.hash = '#play'; }); await title(tab, 'Stranger Match'); expect(faults).toEqual([]); await tab.close();
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 240_000);
