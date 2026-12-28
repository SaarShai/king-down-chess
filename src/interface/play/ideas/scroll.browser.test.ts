import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';
import { expect, it } from 'vitest';
import { createApiHandler, type ApiOptions } from '../../../api/http';
import type { IdeaWriter } from '../../../ideas/server';

async function viewport(tab: Page, height: number, offsetTop: number) {
  await tab.evaluate(([height, offsetTop]) => {
    Object.defineProperties(visualViewport!, { height: { configurable: true, value: height }, offsetTop: { configurable: true, value: offsetTop } });
    visualViewport!.dispatchEvent(new Event('resize'));
    visualViewport!.dispatchEvent(new Event('scroll'));
  }, [height, offsetTop]);
}

it('keeps the Guide and Settings forms private, usable above the keyboard and safe to retry', async () => {
  const received: Parameters<IdeaWriter>[0][] = [];
  let handler: ReturnType<typeof createApiHandler>, fail = false;
  const server = await createServer({
    envDir: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: 'idea-test', enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/src/ideas/feature.ts')) return code.replace('ideasEnabled = false', 'ideasEnabled = true');
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/api/ideas') void handler(req, res);
          else next();
        });
      },
    }],
  });
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + (server.httpServer!.address() as AddressInfo).port;
    const ideas: IdeaWriter = async item => { received.push(item); if (fail) throw Error(); return 'saved'; };
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      for (const [width, height, deviceScaleFactor] of [[390, 664, 3], [390, 844, 3], [1440, 789, 2]]) {
        // A separate instance per scenario. The three browsers share the same loopback address.
        handler = createApiHandler({ publicOrigin: origin, ideas } as ApiOptions);
        const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, isMobile: width === 390,
          hasTouch: width === 390, reducedMotion: 'reduce', serviceWorkers: 'block' });
        const errors: string[] = [];
        tab.on('pageerror', error => errors.push(error.name));
        await tab.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.origin !== origin || url.pathname.startsWith('/api/') && url.pathname !== '/api/ideas') return route.abort();
          return route.continue();
        });
        await tab.addInitScript(() => {
          localStorage.setItem('kingdown.solo-launch-seen', '1');
          localStorage.setItem('kingdown.three-seals.v1', '2');
        });
        const home = origin + '/next.html?home=hall';
        const key = (name: string) => tab.locator('.look-page').getByRole('button', { name, exact: true });
        const form = tab.locator('.idea-form'), field = form.getByRole('textbox');
        const keyboard = async () => {
          const start = (await field.boundingBox())!;
          await field.focus();
          const size = await field.evaluate(e => parseFloat(getComputedStyle(e).fontSize) * e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth);
          expect(size).toBeCloseTo(16, 1);
          if (width === 390) {
            for (const [high, offset] of [[height - 315, 0], [310, 49], [300, 0]]) {
              await viewport(tab, high, offset);
              const box = (await field.boundingBox())!, button = (await key('Send').boundingBox())!;
              expect(box.x).toBeCloseTo(start.x, 0);
              expect(box.y).toBeGreaterThanOrEqual(offset);
              expect(box.height).toBeGreaterThan(45);
              expect(button.height).toBeGreaterThanOrEqual(43.5);
              expect(button.y + button.height).toBeLessThanOrEqual(offset + high);
              expect(await field.evaluate(e => e === document.activeElement)).toBe(true);
            }
            await viewport(tab, height, 0);
            expect((await field.boundingBox())!.y).toBeCloseTo(start.y, 0);
          }
        };
        await tab.goto(home);
        await tab.locator('[data-stone=learn]').waitFor();
        expect(await tab.getByText('Ideas & feedback').count()).toBe(0);
        await tab.locator('[data-stone=learn]').click();
        await key('Pieces').click();
        for (const [section, kind] of [['Pieces', 'piece'], ['Kings', 'king'], ['Cards', 'card'], ['Rules', 'rule']]) {
          if (kind !== 'piece') await key(section).click();
          const plus = key('Your ' + kind);
          // The last place of the row. Its focus brings it into view, as the arrow keys and a swipe do.
          await plus.focus();
          await plus.click();
          await field.waitFor();
          expect(await plus.getAttribute('aria-current')).toBe('true');
          expect(await tab.locator('.look-page').locator('[data-key=watch], [data-key=next], [data-key=past]').count()).toBe(0);
          expect(await form.locator('label').textContent()).toBe('What does it do?');
          await keyboard();
          const long = kind === 'rule' && height === 664;
          const content = long ? '<b>Move</b> '.padEnd(500, 'a') : 'Move a Pawn.';
          await field.fill(content);
          await tab.keyboard.press('ArrowLeft');
          expect(await field.inputValue()).toBe(content);
          if (long) await viewport(tab, 300, 0);
          const sent = tab.waitForResponse(response => response.url() === origin + '/api/ideas');
          await key('Send').click();
          expect((await sent).status(), section).toBe(204);
          await form.getByText('Sent. Thank you.').waitFor();
          const message = form.locator('blockquote');
          expect(await message.textContent()).toBe(content);
          if (long) {
            await viewport(tab, height, 0);
            expect(await message.locator('b').count()).toBe(0);
            expect(await message.evaluate(e => e.scrollHeight > e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true);
            expect(await form.evaluate(e => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true);
          }
          expect(await form.locator('.idea-seal').isVisible()).toBe(true);
          expect(await form.locator('h2[data-cut]').count()).toBe(1);
          expect(received.at(-1)?.kind).toBe(kind);
        }
        await tab.goto(home + '&place=a');
        await tab.getByRole('button', { name: 'Settings', exact: true }).click();
        await key('Ideas & feedback').click();
        await field.waitFor();
        expect(await form.locator('label').textContent()).toContain('what went wrong');
        await keyboard();
        if (height === 664) {
          const before = received.length;
          for (const message of ['x'.repeat(501), 'me@example.com', '  ']) {
            await field.fill(message);
            await key('Send').click();
          }
          expect(received).toHaveLength(before);
          await tab.context().setOffline(true);
          await field.fill('The board went dark.');
          await key('Send').click();
          await form.getByText('Offline. Your draft is on this device.').waitFor();
          await tab.context().setOffline(false);
          await tab.goto(home + '&place=b');
          await tab.getByRole('button', { name: 'Settings', exact: true }).click();
          await key('Ideas & feedback').click();
          expect(await field.inputValue()).toBe('The board went dark.');
          expect(received).toHaveLength(before);
          fail = true;
          await key('Send').click();
          await form.getByText(/No reply/).waitFor();
          fail = false;
        } else await field.fill('Try a shorter mode.');
        await key('Send').click();
        await form.getByText('Sent. Thank you.').waitFor();
        if (height === 664) expect(received.at(-1)).toEqual(received.at(-2));
        expect(received.at(-1)?.kind).toBe('feedback');
        expect(await tab.evaluate(() => sessionStorage.getItem('kingdown.idea.draft.feedback'))).toBeNull();
        await key('Settings').click();
        await key('Ideas & feedback').waitFor();
        if (height === 664) {
          await tab.goto(origin + '/next.html?home=plain#guide');
          const guide = tab.locator('.field-guide');
          await guide.getByRole('button', { name: 'Kings', exact: true }).click();
          await guide.getByRole('button', { name: 'Your king' }).click();
          await field.waitFor();
          await guide.getByRole('button', { name: 'Back', exact: true }).click();
          await guide.getByRole('button', { name: 'Your king' }).waitFor();
          await tab.goto(origin + '/next.html?home=plain&place=b');
          await tab.getByRole('button', { name: 'Settings', exact: true }).click();
          await tab.getByRole('button', { name: 'Ideas & feedback', exact: true }).click();
          await field.waitFor();
        }
        expect(errors).toEqual([]);
        await tab.close();
      }
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 180000);
