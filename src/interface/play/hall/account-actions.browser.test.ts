import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

test('Account opens the blocked list and shows the picture chosen on phone and laptop', async () => {
  const server = await createServer({ envDir: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, reducedMotion: 'reduce' });
      // Only the account service is a stand-in. Use the real Settings, history and dialogs.
      await tab.route(url => url.pathname === '/src/interface/people/host/index.ts', route => route.fulfill({ contentType: 'text/javascript', body: `
        export function onlineHost({ changed }) {
          const me = { handle: null, icon: 'pawn' };
          const record = async () => ({ blocks: [], next_blocks_after: null, record: { totals: { won: 0, drawn: 0, lost: 0 }, badges: [] } });
          return { signedIn: true, async init() { document.body.dataset.fixtureReady = ''; return { status: 'none' }; }, takeClaim() {}, refresh() {}, stopGame() {},
            views: [], friendRequests: [], incomingInvites: [], inviteUpdates: [], unkept: [],
            host: { me: () => me, async saveFigure(icon) { me.icon = icon; changed(); } }, api: { record }, safety: { record, onAccountChange: () => () => {} } };
        }` }));
      await tab.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?bar=sword`);
      await tab.locator('body[data-fixture-ready]').waitFor({ timeout: 15000 });
      const button = (name: string) => tab.getByRole('button', { name, exact: true });
      const player = async () => {
        await button('Settings').tap();
        await tab.locator('[data-key=account]', { hasText: 'Account' }).tap();
        await button('Your numbers').waitFor();
      };
      const title = () => tab.locator('dialog[open] h2').allTextContents();
      await player();
      await button('Your account').tap();
      await button('Blocked players').tap();
      await expect.poll(title).toEqual(['Blocked players']);
      await button('Done').tap();
      // Compare the figure above the name, independently of the selection in the chooser.
      const portrait = () => tab.locator('canvas.look-art').evaluate((canvas: HTMLCanvasElement) =>
        [...canvas.getContext('2d')!.getImageData(Math.floor(canvas.width / 2) - 8, 360, 16, 16).data]);
      for (const phone of [true, false]) {
        if (!phone) await tab.setViewportSize({ width: 1440, height: 900 });
        await player();
        const before = await portrait();
        if (phone) await button('Your account').tap();
        await button('Change your picture').tap();
        await expect.poll(title).toEqual(['Your picture']);
        await button(phone ? 'Archer' : 'Pawn').press('Enter');
        await player();
        expect(await portrait()).not.toEqual(before);
        await tab.keyboard.press('Escape');
        await button('Close settings').waitFor();
        await tab.keyboard.press('Escape');
        await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      }
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 90_000);
