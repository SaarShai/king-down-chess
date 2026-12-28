import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';
import { rulesOf } from '../saved';
import { POWERS_BALANCED } from '../../../rules/rules';

test.each([
  { width: 390, height: 844, offer: true, symbols: false },
  { width: 718, height: 937, offer: false, symbols: false },
  { width: 1440, height: 900, offer: false, symbols: true },
])('Show my mistake keeps the review button and opens the named turn at $width', async ({ width, height, offer, symbols }) => {
  const server = await createServer({ envDir: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block' });
      const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
      await tab.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      // The Archer shoots the Queen on move 3. The search picks the Rook on move 5.
      const hand = ['Salvation', 'Freeze', 'Flight', 'Strike'] as const;
      const rules = rulesOf(offer ? 'pieces' : 'cards', [null, null], offer ? [[], []] : [[...hand], [...hand]]);
      await tab.addInitScript(({ symbols, rules }) => {
        if (symbols) localStorage.setItem('kingdown.piece-view', 'symbols');
        localStorage.setItem('kingdown.solo-launch-seen', '1');
        localStorage.setItem('kingdown.three-seals.v1', '2');
        localStorage.setItem('kingdown.save', JSON.stringify({ back: '', fen: '5rk1/5ppp/3a4/8/8/8/5PPP/R2Q2K1 w - - 0 1',
          moves: 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 Ra1-d1 Kg8-g7 Rd1-d4 Ad6*d4'.split(' '),
          white: 'human', black: 'ai', rules, pace: 'off', sound: false }));
      }, { symbols, rules });
      const line = 'You left your Rook open to capture on d4.';
      await tab.route(url => url.pathname === '/src/interface/play/turning-point/index.ts', route => route.fulfill({ contentType: 'text/javascript',
        body: `export async function costlyTurn(game) { await new Promise(done => window.answerReview = done);
          return { stop: 9, line: '${line}', moves: game.history.slice(0, 8).map(h => h.lan) }; }` }));
      await tab.goto(origin + '/next.html');
      const press = (name: string) => tab.getByRole('button', { name, exact: true }).click();
      await tab.locator('.home-resume[data-saved="computer"]').click();
      await tab.locator('.play-game[data-state=ready]').waitFor();
      await press('Menu');
      await press('Resign');
      await tab.getByRole('dialog', { name: /Resign/ }).getByRole('button', { name: 'Resign' }).press('Enter');
      await tab.waitForFunction('!!window.answerReview');
      const back = tab.locator('.play-result-review'), share = tab.locator('.crown-print');
      await share.waitFor();
      expect(await tab.locator('.play-result-puzzle').count()).toBe(Number(offer));
      const original = await back.elementHandle(), box = (await back.boundingBox())!, shareBox = await share.boundingBox();
      await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await tab.mouse.down();
      await tab.evaluate('window.answerReview()');
      await tab.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => done())));
      expect(await original.evaluate(node => node === document.activeElement && node.textContent === 'Look back')).toBe(true);
      await tab.mouse.up();
      await tab.locator('dialog[open]').waitFor();
      await tab.keyboard.press('Escape');
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      await tab.locator('.play-result-home').focus();
      await tab.getByRole('button', { name: 'Show my mistake' }).waitFor();
      expect(await original.evaluate(node => node.isConnected && node.textContent === 'Show my mistake')).toBe(true);
      await expect.poll(() => back.boundingBox()).toEqual(box);
      expect(await share.boundingBox()).toEqual(shareBox);
      const cause = await tab.locator('.play-result-cause').textContent();
      await press('Show my mistake');
      const review = await tab.getByRole('slider', { name: 'Look back' }).getAttribute('aria-valuetext');
      for (const text of [review, cause]) {
        expect(text).toMatch(/move 5\b/i);
        expect(text).toContain(line);
      }
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60_000);

test('Play from here also unwinds the power before the wrong move', async () => {
  const server = await createServer({ envDir: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, reducedMotion: 'reduce', serviceWorkers: 'block' });
      // The Archer shoots the Queen on move 3. The search marks Freeze, just before the Rook moves on turn 5.
      const opening = 'h2-h3 h7-h6 g2-g3 g7-g6 Qd1-d4 Ad6*d4 Ra1-d1 Kg8-g7'.split(' ');
      await tab.addInitScript(({ opening, powers }) => {
        localStorage.setItem('kingdown.solo-launch-seen', '1');
        localStorage.setItem('kingdown.three-seals.v1', '2');
        localStorage.setItem('kingdown.save', JSON.stringify({ back: '', fen: '5rk1/5ppp/3a4/8/8/8/5PPP/R2Q2K1 w - - 0 1',
          moves: [...opening, '!F:h6', 'Rd1-d4', 'Ad6*d4'],
          white: 'human', black: 'ai', rules: { ...powers, kings: [{ king: 'Frost', power: 'Freeze' }, null], hands: [[], []] }, pace: 'off', sound: false }));
      }, { opening, powers: POWERS_BALANCED });
      const line = 'You left your Rook open to capture on d4.';
      await tab.route(url => url.pathname === '/src/interface/play/turning-point/index.ts', route => route.fulfill({ contentType: 'text/javascript',
        body: `export async function costlyTurn(game) { return { stop: 9, line: '${line}', moves: game.history.slice(0, 8).map(h => h.lan) }; }` }));
      await tab.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?bar=sword`);
      const press = (name: string) => tab.getByRole('button', { name, exact: true }).click();
      await tab.locator('.home-resume[data-saved="computer"]').click();
      await tab.locator('.play-game[data-state=ready]').waitFor();
      await press('Menu');
      await press('Resign');
      await tab.getByRole('button', { name: 'Keep playing' }).waitFor();
      await press('Resign');
      await tab.getByRole('button', { name: 'Show my mistake' }).waitFor();
      const cause = await tab.locator('.play-result-cause').textContent();
      await press('Show my mistake');
      const review = await tab.getByRole('slider', { name: 'Look back' }).getAttribute('aria-valuetext');
      for (const text of [review, cause]) {
        expect(text).toMatch(/move 5\b/i);
        expect(text).toContain(line);
      }
      await press('Play from here');
      await tab.locator('.play-game[data-state=ready] .play-own .play-power[data-spent=false]').waitFor();
      expect(await tab.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')!).moves)).toEqual(opening);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60_000);
