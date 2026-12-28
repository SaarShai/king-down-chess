import type { AddressInfo } from 'node:net';
import { chromium, type Locator } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

// Replace the host before the game loads. No account, transport or storage backs these replies.
const fixture = `
  import { checkFriends } from '/src/interface/people/friends.ts';
  export function onlineHost({ changed, toast }) {
    const me = () => ({ handle: 'Rook', icon: 'pawn' });
    const record = async () => ({ blocks: [], next_blocks_after: null, record: { totals: { won: 0, drawn: 0, lost: 0 }, badges: [] } });
    const pending = () => { host.leaving = '2031-02-20T12:00:00Z'; changed(); };
    const host = {
      signedIn: true, userId: 'local', async init() { return { status: 'none' }; }, takeClaim() {}, refresh() {}, stopGame() {},
      views: [], friendRequests: [], incomingInvites: [], inviteUpdates: [], unkept: [],
      host: { me, online: () => true, friends: { requests: () => [], api: { friends: async () => ({ friends: [], next_after: null }) } } },
      api: { record }, safety: { record, onAccountChange: () => () => {} },
      async keepAccount() {
        sample.keeps++;
        const ok = await new Promise(done => sample.reply = done);
        if (!ok) throw Error();
        host.leaving = undefined; toast('Your account stays.'); changed();
      },
      async answerFriend(player, yes) { sample.answers.push([player.request_id, yes]); },
    };
    const sample = window.sample = {
      keeps: 0, answers: [], pending, changed,
      async request(id) {
        await checkFriends(async () => ({ friends: true }));
        host.friendRequests = id ? [{ user_id: 'one', request_id: id, handle: 'Knight', icon: 'knight', state: 'asks' }] : [];
        changed();
      },
      invite(id) {
        host.incomingInvites.unshift({ invite_id: id, player: { handle: 'Scout' }, direction: 'incoming', options: null, expires_at: new Date(Date.now() + 7200000).toISOString() });
        changed();
      },
    };
    return host;
  }
`;

test('a pending account can be kept, and a Home refresh only keeps the original choice', async () => {
  const server = await createServer({
    envDir: false, logLevel: 'error', define: { 'import.meta.env.VITE_FRIENDS': JSON.stringify('1') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || url.pathname.startsWith('/api/') || route.request().method() !== 'GET') return route.abort();
        if (url.pathname === '/src/interface/people/host/index.ts') return route.fulfill({ contentType: 'text/javascript', body: fixture });
        return route.continue();
      });
      await page.goto(origin + '/next.html');
      await page.waitForFunction('window.sample && document.querySelector("[data-stone=gear]")');
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const open = async () => { await button('Settings').click(); await page.locator('[data-key=account]').click(); };
      const closed = () => page.locator('dialog[open]').waitFor({ state: 'detached' });
      const focused = (key: Locator) => key.evaluate(node => node === document.activeElement);
      const keep = button('Keep my account'), status = page.locator('.settings-account [role=status]');
      for (const [width, height] of [[1440, 900], [390, 664], [360, 640]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate('sample.pending()');
        await open();
        await keep.waitFor();
        expect(await button('Delete account').count()).toBe(0);
        expect(await status.textContent()).toContain('2031');
        const signOut = await button('Sign out').boundingBox(), count = await page.evaluate<number>('sample.keeps');
        await keep.click();
        await page.evaluate('sample.changed()');
        await button('Please wait.').dispatchEvent('click');
        expect(await page.evaluate('sample.keeps')).toBe(count + 1);
        await page.evaluate('sample.reply(false)');
        await keep.waitFor();
        expect(await status.textContent()).toContain('Try again');
        expect(await focused(keep)).toBe(true);
        await keep.press('Enter');
        await page.evaluate('sample.reply(true)');
        await keep.waitFor({ state: 'detached' });
        expect(await status.textContent()).toBe('Your account stays.');
        expect(await focused(status)).toBe(true);
        expect(await button('Please wait.').count()).toBe(0);
        expect(await button('Sign out').boundingBox()).toEqual(signOut);
        await page.keyboard.press('Escape'); await closed();
        expect(await focused(button('Settings'))).toBe(true);
        if (width > 600) continue;
        await open();
        const account = await button('Your account').boundingBox(), leave = await button('Sign out').boundingBox();
        expect(Math.min(account!.height, leave!.height)).toBeGreaterThanOrEqual(44);
        expect(account!.y + account!.height).toBeLessThanOrEqual(leave!.y);
        await button('Your account').tap(); await button('Blocked players').tap();
        // Done lies within the double-tap guard of the next mouse press on Home.
        await button('Done').press('Enter'); await closed();
      }

      const later = button('Not now'), friend = page.locator('[data-stone=friend]'), line = page.locator('[data-stone=line]');
      const hold = async (key: Locator) => { await key.hover(); await page.mouse.down(); };
      await page.evaluate('sample.request("first")');
      await later.focus();
      await page.evaluate('sample.invite(1)');
      expect(await focused(later)).toBe(true);
      await hold(later); await page.evaluate('sample.invite(2)'); await page.mouse.up();
      expect(await page.evaluate('sample.answers')).toEqual([['first', false]]);
      await line.focus(); await page.evaluate('sample.invite(3)');
      expect(await focused(line)).toBe(true);
      await hold(friend); await page.evaluate('sample.invite(4)'); await page.mouse.up();
      await page.locator('dialog.new-game-panel[open] .setup-table[data-opponent=person] .friend-terrace').waitFor();
      await page.keyboard.press('Escape'); await closed();
      expect(await focused(friend)).toBe(true);

      await page.evaluate('sample.request("second")');
      await later.focus(); await page.keyboard.down('Space');
      await page.evaluate('sample.invite(5)'); await page.keyboard.up('Space');
      expect(await page.evaluate('sample.answers')).toEqual([['first', false], ['second', false]]);
      // The same player asks again while a finger is down. A touch can click the new button on release.
      const touch = await page.context().newCDPSession(page), at = (await later.boundingBox())!;
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x + at.width / 2, y: at.y + at.height / 2 }] });
      await page.evaluate('sample.request("third")');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      expect(await page.evaluate('sample.answers')).toEqual([['first', false], ['second', false]]);
      expect(await focused(later)).toBe(false);
      await later.focus();
      await page.evaluate('sample.request(null)');
      expect(await later.count()).toBe(0);
      expect(await focused(friend)).toBe(false);
      await hold(line); await page.evaluate('sample.invite(6)'); await page.mouse.up();
      await page.locator('.play-home .friend-terrace [data-key=decline]').waitFor();
      await page.keyboard.press('Escape');
      await line.waitFor();
      expect(await focused(line)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 90_000);
