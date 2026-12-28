import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer, type InlineConfig } from 'vite';
import { expect, test } from 'vitest';

/** A phone with a board of one button behind the page, which opens as the match opens it. */
const FIXTURE = `<!doctype html><meta charset="utf-8"><title>Look back</title><style>body { margin: 0 } #board { position: fixed; left: 0; top: 212px; width: 390px; height: 314px }</style><main class="play-game" data-land="frost"><button id="board">Board</button></main><script type="module">
import { reviewPhone } from '/src/interface/play/hall/asked.ts';
import { lookPage } from '/src/interface/play/after/look.ts';
import { dismissSheet } from '/src/interface/play/menus.ts';
import { ready } from '/src/interface/play/page/letters.ts';
await ready(); const log = window.log = [], game = document.querySelector('.play-game'), turns = [1, 2, 3, 4, 5, 6].map(step => ({ step, move: Math.ceil(step / 2), side: (step + 1) % 2, text: 'Pawn d2→d4' }));
document.querySelector('#board').onclick = () => log.push('board');
window.show = kind => { const close = () => { log.push('closed'); look.page.close(); look.page.remove(); look.close(); }, look = lookPage({ game, kind, phone: reviewPhone(), turns, words: { title: 'Look back', play: 'Play from here', hide: 'Hide match', sure: 'Hide for good?', again: 'Try again', moves: 'Moves', close: 'Back to the match' }, show: () => undefined, say: () => 'Your Pawn moves from d2 to d4.', play: step => log.push('from ' + step), close,
  past: kind === 'past' ? { name: 'Frost King', day: '26 December', result: 'You won', tone: '#ffffff', left() {}, asks: () => log.push('asks'), hide: async () => { log.push('hide'); if (window.down) throw new Error('offline'); } } : undefined }); document.body.append(look.page); dismissSheet(look.page, close); look.page.showModal(); look.open(); };
window.ready = true;
</script>`;
type Page = Window & { log: string[]; ready?: boolean; down?: boolean; show(kind: string): void };
const log = (tab: Tab) => tab.evaluate(() => (window as unknown as Page).log.splice(0)), show = (tab: Tab, kind: string) => tab.evaluate(kind => (window as unknown as Page).show(kind), kind), count = (tab: Tab) => tab.locator('dialog[open]').count();

const SERVER: InlineConfig = { configFile: false, envFile: false, optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, plugins: [{ name: 'look', configureServer(s) { s.middlewares.use((request, response, next) => { if (request.url?.split('?')[0] !== '/look.html') { next(); return; } response.setHeader('Content-Type', 'text/html'); response.end(FIXTURE); }); } }] };

test('Look back on a phone: a tap on the board keeps the page, the paper of the match and the cross after it close it, once', { timeout: 60_000 }, async () => {
  const server = await createServer(SERVER);
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    await server.listen(); const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, reducedMotion: 'reduce' }), tap = (x: number, y: number) => tab.touchscreen.tap(x, y);
    await tab.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/look.html?bar=sword`); await tab.waitForFunction(() => (window as unknown as Page).ready);
    for (const kind of ['match', 'after']) {
      await show(tab, kind);
      for (const box of await tab.locator('dialog button:not([hidden]), dialog i').evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON() as DOMRect))) expect(Math.min(box.width, box.height), kind).toBeGreaterThanOrEqual(43.9);
      // Every part of the board, and its rim: nothing closes and nothing reaches the board.
      for (const [x, y] of [[195, 400], [20, 230], [385, 520], [3, 540]]) await tap(x, y); expect(await count(tab)).toBe(1); expect(await log(tab)).toEqual([]);
      // One step back, and the match can go on from there.
      await tap(50, kind === 'match' ? 696 : 644); expect(await tab.locator('dialog input').inputValue()).toBe('5'); await tap(200, 750); expect(await log(tab)).toEqual(['from 5']);
      if (kind === 'match') await tap(60, 610); else {
        // The list of the moves closes first, and then the page.
        await tap(289, 90); await tap(340, 90); expect(await count(tab)).toBe(1); await tap(340, 90);
      }
      expect(await count(tab)).toBe(0); expect(await log(tab)).toEqual(['closed']);
      await tap(195, 400); expect(await log(tab)).toEqual(['board']);
    }
    await tab.setViewportSize({ width: 375, height: 812 }); await show(tab, 'after');
    await tab.setViewportSize({ width: 375, height: 667 });
    await tab.locator('.after-look-less').click(); await tab.locator('.after-look-play').click();
    expect(await log(tab)).toEqual(['from 5']); await tab.locator('.after-look-shut').click();
    expect(await count(tab)).toBe(0);
    expect(await log(tab)).toEqual(['closed']);

    // When the painting missed its deadline, the board keeps its size. The
    // review replaces the controls below it on a phone, beside it on a laptop.
    for (const [width, height, x, y, room] of [[375, 667, 10, 419, 355], [1440, 900, 990, 492, 384]]) {
      await tab.setViewportSize({ width, height });
      const game = tab.locator('.play-game');
      await game.evaluate((el, { x, y, room }) => {
        el.dataset.plain = el.dataset.log = '';
        el.style.cssText = `position:fixed;inset:0;--t-wait-x:${x}px;--t-wait-w:${room}px;--t-top:${y}px`;
        el.innerHTML = '<div class="play-foot">Your turn</div><button class="foe-scroll">Last capture</button>';
      }, { x, y, room });
      for (const kind of ['match', 'after']) {
        await show(tab, kind);
        expect(await game.innerText()).toBe('');
        const art = await tab.locator('.after-look-art').boundingBox();
        expect(art!.x).toBeGreaterThanOrEqual(x - 1);
        expect(art!.y).toBeGreaterThanOrEqual(y);
        expect(art!.x + art!.width).toBeLessThanOrEqual(x + room + 1);
        expect(art!.y + art!.height).toBeLessThanOrEqual(height);
        await tab.locator('.after-look-less').tap();
        await tab.locator('.after-look-play').tap();
        await tab.locator('.after-look-shut').tap();
        expect(await log(tab)).toEqual(['from 5', 'closed']);
        expect(await game.innerText()).toContain('Your turn');
      }
    }
  } finally { await browser.close(); await server.close(); }
});

test('Hide match asks first: a double tap or a look at another move hides nothing, and a failed try can go again', { timeout: 60_000 }, async () => {
  const server = await createServer(SERVER), browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    await server.listen(); const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, reducedMotion: 'reduce' });
    await tab.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/look.html?bar=sword`); await tab.waitForFunction(() => (window as unknown as Page).ready);
    const sword = tab.locator('.after-look-play'), word = () => sword.textContent();
    await show(tab, 'past'); expect(await word()).toBe('Hide match');
    await sword.dblclick(); expect(await word()).toBe('Hide for good?'); expect(await log(tab)).toEqual(['asks']);
    await tab.locator('.after-look-less').click(); expect(await word()).toBe('Play from here'); await tab.locator('.after-look-more').click(); expect(await word()).toBe('Hide match');
    await tab.evaluate(() => { (window as unknown as Page).down = true; }); await sword.click(); await tab.waitForTimeout(600); await sword.click(); await expect.poll(word).toBe('Try again'); expect(await log(tab)).toEqual(['asks', 'hide']); expect(await count(tab)).toBe(1);
    await tab.evaluate(() => { (window as unknown as Page).down = false; }); await sword.click(); await expect.poll(() => count(tab)).toBe(0); expect(await log(tab)).toEqual(['hide', 'closed']);
  } finally { await browser.close(); await server.close(); }
});
