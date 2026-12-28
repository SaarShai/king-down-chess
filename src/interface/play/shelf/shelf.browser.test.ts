import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';
import { Game } from '../../../game';
import { rulesOf, snapshot } from '../saved';
import { DraftTurn } from '../turn';

/** Six short matches that are over, the newest one first. */
const KINGS = [['Flame', 'Strike'], ['Frost', 'Freeze'], ['Shadow', 'Darkness'], ['Mud', 'March'], ['Stratus', 'Flight'], ['Frost', 'IceWall']] as const;
const matches = KINGS.map(([king, power], i) => {
  const game = new Game('QKARBGSO', rulesOf('powers', [{ king: 'Spirit', power: 'HolyLight' }, { king, power }], [[], []])); game.playLan(['b2-b4', 'b7-b6', 'c2-c3', 'c7-c6', 'd2-d3', 'd7-d6', 'e2-e3', 'e7-e6']);
  const at = Date.UTC(2026, 11, 26 - i, 12); return { at, end: i % 2 ? 'lost' : 'won', king, save: { ...snapshot(new DraftTurn(game), i % 2 ? 0 : 1, 0, 60_000), gameAt: at } };
});
/** Every block of 2 x 2 screen pixels has one colour. */
const UNEVEN = async (tab: Tab) => { const shot = (await tab.screenshot()).toString('base64'); return tab.evaluate(async data => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); const dots = new Uint32Array(pen.getImageData(0, 0, canvas.width, canvas.height).data.buffer), w = canvas.width; let odd = 0; for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < w; x += 2) { const i = y * w + x; if (dots[i] !== dots[i + 1] || dots[i] !== dots[i + w] || dots[i] !== dots[i + w + 1]) odd++; } return odd; }, shot); };

test('Past matches: a scroll opens its match with the slider, every way out goes one step back, and the saved match stays', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?bar=sword`, browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const open = async (list: unknown[], wide = 718, tall = 937, dots = 2) => {
        const tab = await browser.newPage({ viewport: { width: wide, height: tall }, deviceScaleFactor: dots, reducedMotion: 'reduce' }), faults: string[] = []; tab.setDefaultTimeout(60_000); tab.on('pageerror', error => faults.push(error.message));
        await tab.addInitScript(matches => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.three-seals.v1', '2'], ['kingdown.matches', JSON.stringify({ matches })]]) if (!localStorage.getItem(key)) localStorage.setItem(key, value); }, list);
        await tab.goto(at); return { tab, faults };
      };
      const title = (tab: Tab, text: string) => tab.waitForFunction(text => document.querySelector('.look-page:not([data-leaving]) h1')?.textContent === text, text), key = (tab: Tab, name: string) => tab.locator('.look-page').getByRole('button', { name, exact: true });
      const shelf = async (tab: Tab) => { await tab.getByRole('button', { name: 'Settings', exact: true }).click(); await title(tab, 'Settings'); await tab.locator('[data-key=own]').click(); await title(tab, 'You'); await key(tab, 'Past matches').click(); await title(tab, 'Past matches'); };
      const names = (tab: Tab) => tab.evaluate(() => [...document.querySelectorAll('.look-page button')].map(one => one.textContent));

      const empty = await open([]); await shelf(empty.tab); expect(await names(empty.tab)).toEqual(['Play', 'Close']); expect(await UNEVEN(empty.tab)).toBe(0); await empty.tab.keyboard.press('Escape'); await title(empty.tab, 'You');
      // The player's numbers: a kind first page, and then what the device counted.
      await key(empty.tab, 'Your numbers').press('Enter'); await title(empty.tab, 'No matches yet'); expect(await names(empty.tab)).toEqual(['Play', 'Close']); expect(await UNEVEN(empty.tab)).toBe(0); await empty.tab.goBack(); await title(empty.tab, 'You');
      await empty.tab.evaluate(() => { localStorage.setItem('kingdown.rivals', JSON.stringify({ scores: { 'Flame King': { you: 5, king: 2, draws: 0 }, 'Earth King': { you: 1, king: 0, draws: 1 } } })); localStorage.setItem('kingdown.matches', JSON.stringify({ matches: [], moves: { 2: 118, 5: 83, 1: 67, 4: 3 } })); });
      await key(empty.tab, 'Your numbers').click(); await title(empty.tab, '6 wins in 9 matches'); expect(await UNEVEN(empty.tab)).toBe(0);
      expect(await empty.tab.evaluate(() => [...document.querySelectorAll('.look-page p')].map(one => one.textContent))).toEqual(['Bot matches on this device', 'Earth King: 1 win', 'Frost King: 0 wins', 'Flame King: 5 wins', 'Spirit King: 0 wins', 'Sky King: 0 wins', 'Shadow King: 0 wins', 'Knight: 118 moves', 'Queen: 83 moves', 'Pawn: 67 moves']);
      await key(empty.tab, 'Done').click(); await title(empty.tab, 'You'); await empty.tab.close();

      const { tab, faults } = await open(matches); await shelf(tab); expect(await UNEVEN(tab)).toBe(0);
      expect(await names(tab)).toEqual(['Flame King, 26 December, You won', 'Frost King, 25 December, You lost', 'Shadow King, 24 December, You won', 'Earth King, 23 December, You lost', 'Older matches', 'Close']);
      const slide = tab.locator('.after-look-past .after-look-slide'), before = await tab.evaluate(() => localStorage.getItem('kingdown.save'));
      for (const out of [() => tab.keyboard.press('Escape'), () => tab.goBack(), () => tab.mouse.click(680, 40)]) {
        await tab.locator('[data-key=match-1]').click(); await slide.waitFor(); expect(await tab.locator('.play-result').isVisible()).toBe(false); expect(await slide.inputValue()).toBe('4');
        await out(); await title(tab, 'Past matches'); expect(await tab.evaluate(() => [document.body.dataset.page, document.querySelectorAll('.shelf-film').length])).toEqual(['home', 0]);
      }
      // From an older leaf the way out is that leaf, and then the newest one.
      await key(tab, 'Older matches').click(); await tab.locator('[data-key=match-5]').click(); await slide.waitFor(); await tab.goBack(); await tab.locator('[data-key=match-5]').waitFor(); await tab.keyboard.press('Escape'); await tab.locator('[data-key=match-0]').waitFor();
      expect(await tab.evaluate(() => localStorage.getItem('kingdown.save'))).toBe(before);
      // After a match the shelf still lies behind Settings and You.
      await tab.goBack(); await title(tab, 'You'); await tab.goBack(); await title(tab, 'Settings'); await tab.locator('[data-key=own]').click(); await title(tab, 'You'); await key(tab, 'Past matches').click(); await title(tab, 'Past matches');
      // The match goes on from the moment that the slider shows. The next time the saved match is asked for first, and stays when the player keeps it.
      await tab.locator('[data-key=match-0]').press('Enter'); await slide.waitFor(); await tab.locator('.after-look-play').click(); await tab.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save') ?? 'null')?.moves.length >= 4); expect(await tab.locator('.after-look').count()).toBe(0);
      // New badges come home with the player. Each statue lands once, every press goes on, and the next time nothing comes.
      await tab.evaluate(() => { const kept = JSON.parse(localStorage.getItem('kingdown.matches')!); localStorage.setItem('kingdown.matches', JSON.stringify({ ...kept, badges: { crowned: Date.now() - 1000, first_win: Date.now() - 2000 } })); location.hash = '#play'; });
      await title(tab, 'First Win'); await tab.waitForTimeout(600); expect(await UNEVEN(tab)).toBe(0); await tab.keyboard.press('Enter'); await title(tab, 'Crowned'); await tab.waitForTimeout(600); await tab.mouse.click(120, 700); await tab.waitForFunction(() => document.body.dataset.page === 'home' && !document.querySelector('.play-game, .look-page'));
      expect(await tab.evaluate(() => JSON.parse(localStorage.getItem('kingdown.matches')!).met)).toEqual(['first_win', 'crowned']); await shelf(tab); const saved = await tab.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')!).moves.length);
      await tab.locator('[data-key=match-1]').click(); await slide.waitFor(); await tab.locator('.after-look-play').click(); await tab.getByRole('button', { name: 'Keep my match' }).click(); expect(await slide.isVisible()).toBe(true); expect(await tab.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')!).moves.length)).toBe(saved);
      expect(faults).toEqual([]); await tab.close();

      // On the phone each page stands in its own picture, no more than three presses from Home: the account, its word, the page.
      const small = await open(matches, 390, 844, 3), words = ['Past matches', 'Badges', 'Your numbers'];
      await small.tab.getByRole('button', { name: 'Settings', exact: true }).click(); await title(small.tab, 'Settings'); await small.tab.locator('[data-key=own]').click(); await title(small.tab, 'You'); expect(await names(small.tab)).toEqual([...words, 'Sign in', 'Done']);
      for (const [word, heading] of [['Badges', 'Badges'], ['Your numbers', 'No matches yet'], ['Past matches', 'Past matches']] as const) {
        await key(small.tab, word).click(); await title(small.tab, heading); expect(await small.tab.evaluate(() => { const { width, height } = document.querySelector<HTMLCanvasElement>('.look-page canvas')!; return [width, height]; })).toEqual([585, 1266]);
        if (word !== 'Past matches') { await small.tab.goBack(); await title(small.tab, 'You'); }
      }
      await small.tab.locator('[data-key=match-1]').click(); const slider = small.tab.locator('.after-look-past .after-look-slide'); await slider.waitFor(); expect(await slider.inputValue()).toBe('4');
      expect(await small.tab.evaluate(() => [...document.querySelectorAll('.after-look > :is(button, input):not([hidden])')].every(one => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= 390 && bottom <= 844 && right - left >= 44 && bottom - top >= 44; }))).toBe(true);
      await small.tab.locator('.after-look-shut').click(); await title(small.tab, 'Past matches'); expect(small.faults).toEqual([]); await small.tab.close();

      // On every phone the paper has the name and the page has the bar, so nothing of the match's own sword stands behind them.
      for (const [wide, tall] of [[360, 640], [412, 915]] as const) {
        const phone = await open(matches, wide, tall, 2); await shelf(phone.tab); await phone.tab.locator('[data-key=match-1]').click(); await phone.tab.locator('.after-look-past .after-look-slide').waitFor();
        expect(await phone.tab.locator('.play-game > .kd-sword').first().isVisible(), `${wide}x${tall}`).toBe(false); expect(phone.faults).toEqual([]);
        await phone.tab.locator('.after-look-shut').click(); await title(phone.tab, 'Past matches'); await phone.tab.close();
      }

      // The laptop uses the same slider as the phone. Both ways out lead back to the shelf.
      const laptop = await open(matches, 1280, 800), sheet = laptop.tab.locator('.after-look-past[open]');
      const step = sheet.locator('.after-look-slide');
      await shelf(laptop.tab);
      for (const out of [() => sheet.locator('.after-look-shut').click(), () => laptop.tab.goBack()]) {
        await laptop.tab.locator('[data-key=match-1]').click(); await step.waitFor();
        expect(await step.inputValue()).toBe('4');
        await step.press('ArrowLeft'); expect(await step.inputValue()).toBe('3');
        expect(await step.getAttribute('aria-valuetext')).toMatch(/^Move 2 of 4\./);
        expect(await sheet.evaluate(dialog => {
          const box = dialog.getBoundingClientRect();
          return [...dialog.querySelectorAll('button, input')].filter(one => one.getClientRects().length).every(one => {
            const { top, bottom } = one.getBoundingClientRect();
            return top >= box.top && bottom <= box.bottom;
          });
        })).toBe(true);
        await out(); await title(laptop.tab, 'Past matches'); await laptop.tab.waitForTimeout(600);
      }
      expect(laptop.faults).toEqual([]); await laptop.tab.close();

      // A phone on its side has the plain pages.
      const phone = await open(matches, 844, 390); await phone.tab.getByRole('button', { name: 'Settings', exact: true }).click(); await phone.tab.locator('.settings-account').waitFor(); expect(await phone.tab.locator('.look-page').count()).toBe(0); expect(phone.faults).toEqual([]);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 300_000);
