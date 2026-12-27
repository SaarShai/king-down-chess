import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';
import { HALL, PLACES, phoneHome } from '../../interface/play/hall/homes';
import type { HomeName } from '../../interface/play/hall/asked';

test('opening Resign never restarts the dark board entrance on the question', async () => {
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  try {
    const tab = await browser.newPage();
    await tab.setContent(`<html data-drawings style="--kd-dark: 7.5s"><body>
      <div class="play-game"><div class="play-board-host"></div><dialog class="kd-confirm">Resign?</dialog></div>
    </body></html>`);
    await tab.addStyleTag({ content: readFileSync(new URL('./lands.css', import.meta.url), 'utf8') });
    const opacity = await tab.evaluate(() => {
      const board = document.querySelector('.play-board-host')!, question = document.querySelector('dialog')!;
      const opening = getComputedStyle(board).opacity;
      for (const animation of board.getAnimations()) animation.finish();
      const ask = () => {
        question.showModal();
        const visible = getComputedStyle(question).opacity;
        question.close();
        return visible;
      };
      return [opening, getComputedStyle(board).opacity, ask(), ask()];
    });
    expect(opacity).toEqual(['0', '1', '1', '1']);
  } finally { await browser.close(); }
}, 30_000);

test('the ordinary website opens the hall on a phone and in a window, with a way back', async () => {
  const server = await createServer({
    envFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        for (const width of [390, 718]) {
          const phone = width === 390;
          const tab = await browser.newPage({ viewport: { width, height: phone ? 844 : 937 }, deviceScaleFactor: phone ? 3 : 2, reducedMotion: 'reduce', serviceWorkers: 'block' });
          await tab.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
          const faults: string[] = [];
          tab.on('pageerror', error => faults.push(error.message));
          let release = () => {};
          const paused = new Promise<void>(resolve => { release = resolve; });
          await tab.route('**/src/interface/entry.ts*', async route => { await paused; await route.continue(); }, { times: 1 });
          try {
            await tab.goto(origin + '/next.html', { waitUntil: 'commit' });
            const first = tab.locator('#opening .opening-play');
            await first.waitFor();
            const name = await tab.evaluate(() => document.documentElement.dataset.homePlace as HomeName);
            const [x, y, w, h] = (phone ? phoneHome(name).stones : name === 'hall' ? HALL : PLACES[name].stones).play.at;
            const k = phone ? 2 / 3 : 1, box = await first.boundingBox();
            expect(await first.locator('.play-gold').isVisible()).toBe(false);
            expect(Math.abs(box!.x + box!.width / 2 - k * (x + w / 2))).toBeLessThan(1);
            expect(Math.abs(box!.y + box!.height / 2 - k * (y + h / 2))).toBeLessThan(1);
          } finally { release(); }
          await tab.locator('.play-home, .platform-message, #boot-fault').first().waitFor();
          const home = await tab.evaluate(() => ({
            site: document.documentElement.hasAttribute('data-kingdown-site'),
            hall: document.querySelector('.play-home')?.hasAttribute('data-hall'),
            button: !!document.querySelector('.play-home [data-stone=play]'),
            notice: !!document.querySelector('.platform-message'),
          }));
          expect({ ...home, faults }, engine.name() + width).toEqual({ site: true, hall: true, button: true, notice: false, faults: [] });
          expect(await tab.locator('.play-home').evaluate(el => el.hasAttribute('data-phone')), engine.name() + width).toBe(phone);
          await tab.goto(origin + '/next.html?look=before');
          await tab.locator('.play-home .home-quick').waitFor();
          expect(await tab.locator('.play-home[data-hall]').count()).toBe(0);
          expect(faults).toEqual([]);
          await tab.close();
        }
      } finally { await browser.close(); }
    }
  } finally { await server.close(); }
}, 240_000);
