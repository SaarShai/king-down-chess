import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

const HEADINGS = (tab: Tab) => tab.evaluate(() => [...document.querySelectorAll('.look-page:not([data-leaving]) :is(h1, h2)')].map(head => head.textContent));
/** Every block of 2 x 2 screen pixels has one colour. */
const UNEVEN = async (tab: Tab) => { const shot = (await tab.screenshot()).toString('base64'); return tab.evaluate(async data => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); const dots = new Uint32Array(pen.getImageData(0, 0, canvas.width, canvas.height).data.buffer); let uneven = 0; for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < canvas.width; x += 2) { const n = y * canvas.width + x, one = dots[n]; if (dots[n + 1] !== one || dots[n + canvas.width] !== one || dots[n + canvas.width + 1] !== one) uneven++; } return uneven; }, shot); };

test('Learn, the Daily, the Guide and Settings stand painted beside the hall: one step out by Escape, Back and their own key, and plain without the switch', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html`, browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const tab = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }); tab.setDefaultTimeout(60_000); const faults: string[] = []; tab.on('pageerror', error => faults.push(error.message));
      await tab.addInitScript(() => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.three-seals.v1', '2']]) localStorage.setItem(key, value); });
      await tab.goto(`${at}?home=hall`);
      // Choosing a king adds a row. A second tap must still hit the same switch.
      await tab.locator('[data-stone=friend]').click();
      const friend = tab.locator('.friend-page'), powers = friend.locator('[data-key=powers]');
      await powers.waitFor();
      const switchRows = () => friend.locator('[role=switch]').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().y));
      const initial = await switchRows(), on = await powers.getAttribute('aria-checked');
      expect(initial).toHaveLength(2);
      for (const next of [on !== 'true', on === 'true']) {
        await powers.click();
        await friend.locator(`[data-key=powers][aria-checked=${next}]`).waitFor();
        expect(await friend.locator('[data-key=king]').count()).toBe(Number(next));
        expect(await switchRows()).toEqual(initial);
      }
      await friend.locator('[data-key=close]').click();
      const key = (name: string) => tab.locator('.look-page').getByRole('button', { name, exact: true }), title = (text: string) => tab.waitForFunction(text => document.querySelector('.look-page:not([data-leaving]) h1')?.textContent === text, text), home = (stone: string) => tab.waitForFunction(stone => !document.querySelector('dialog') && (document.activeElement as HTMLElement | null)?.dataset.stone === stone, stone);
      for (const [stone, name, own] of [['learn', 'Learn', 'Home'], ['daily', 'Daily Puzzles', 'Close']]) for (const out of [() => tab.keyboard.press('Escape'), () => tab.goBack(), () => key(own).click()]) {
        await tab.locator(`[data-stone=${stone}]`).click(); await title(name); expect(await UNEVEN(tab), name).toBe(0); await out(); await home(stone);
      }
      // Learn: the leaf turns to a lesson that is open, by its number, by the page and by the arrow keys. A lesson that is not open yet does nothing.
      await tab.locator('[data-stone=learn]').click(); await title('Learn'); const lesson = (name: string) => tab.waitForFunction(name => document.querySelectorAll('.look-page h2')[1]?.textContent === name, name);
      await lesson('Trap the King'); await tab.getByRole('button', { name: 'Capture the Queen, solved' }).first().click(); await lesson('Capture the Queen'); await tab.keyboard.press('ArrowRight'); await lesson('Checkmate in 1'); await tab.mouse.click(470, 480); await lesson('Trap the King');
      expect(await tab.locator('.look-page [data-key=seal-4]').getAttribute('aria-disabled')).toBe('true');
      // Its foot opens the Guide. Each subject is one page, and the way out goes Home.
      await key('Kings').click(); await title('Guide'); expect(await HEADINGS(tab)).toEqual(['Guide', 'Spirit King']); await key('Frost King').click(); await tab.waitForFunction(() => document.querySelector('.look-page h2')?.textContent === 'Frost King'); expect(await UNEVEN(tab)).toBe(0);
      const chosen = (name: string) => tab.waitForFunction(name => document.querySelector('.look-page [aria-pressed=true]')?.textContent === name, name);
      // A king and his first power are two keys: from the second power his first one comes back.
      await key('Shadow King').click(); await chosen('Death Touch'); await key('Darkness').click(); await chosen('Darkness'); await key('Death Touch').click(); await chosen('Death Touch');
      // The arrow keys go along the rail, and the focus goes with them.
      await key('Shadow King').focus(); await tab.keyboard.press('ArrowRight'); await tab.waitForFunction(() => document.activeElement?.textContent === 'Flame King' && document.querySelector('.look-page h2')?.textContent === 'Flame King');
      await key('Pieces').click(); await tab.waitForFunction(() => document.querySelector('.look-page h2')?.textContent === 'Archer'); await key('Watch demo').click(); await key('Stop demo').click(); await key('Watch demo').waitFor(); await tab.keyboard.press('Escape'); await tab.waitForFunction(() => !document.querySelector('dialog') && !!document.querySelector('[data-stone=learn]'));
      // Ice Wall is painted too.
      await tab.goto(`${at}?home=hall#guide`); await title('Guide'); expect(await UNEVEN(tab)).toBe(0); await key('Kings').click(); await key('Frost King').click(); await key('Ice Wall').click(); await chosen('Ice Wall'); expect(await tab.locator('.field-guide').count()).toBe(0);
      // Settings: a switch keeps what the player chose, and each way out goes back to the hall. (Its cross stands where the gear was: a press as quick as a double tap is held back by double-hit.ts, so the test uses the key.)
      await tab.goto(`${at}?home=hall`); for (const out of [() => tab.keyboard.press('Escape'), () => tab.goBack(), () => key('Close settings').press('Enter')]) { await tab.getByRole('button', { name: 'Settings', exact: true }).click(); await title('Settings'); expect(await UNEVEN(tab)).toBe(0); await out(); await tab.waitForFunction(() => !document.querySelector('dialog') && document.activeElement?.ariaLabel === 'Settings'); }
      await tab.getByRole('button', { name: 'Settings', exact: true }).click(); await title('Settings'); const coordinates = tab.getByRole('switch', { name: 'Coordinates' }), was = await coordinates.getAttribute('aria-checked'); await coordinates.click(); await tab.waitForFunction(was => { const now = [...document.querySelectorAll('.look-page [role=switch]')].find(one => one.textContent === 'Coordinates'); return !!now && now.getAttribute('aria-checked') !== was; }, was); await tab.keyboard.press('Escape'); await tab.waitForFunction(() => !document.querySelector('dialog'));
      // The texts open one step further, in the same letters, and a link to another of them goes there too.
      await tab.getByRole('button', { name: 'Settings', exact: true }).click(); await title('Settings'); await tab.locator('.look-page').getByRole('link', { name: 'Terms', exact: true }).press('Enter'); await title('Terms of service'); expect(await UNEVEN(tab)).toBe(0); await tab.locator('.look-text a[href*=privacy]').first().press('Enter'); await title('Privacy policy');
      for (const name of ['Terms of service', 'Settings']) { await tab.keyboard.press('Escape'); await title(name); } await tab.keyboard.press('Escape'); await tab.waitForFunction(() => !document.querySelector('dialog'));
      // The player's own page, with a stand-in for the account: its numbers, the statues of the badges he has, one of them near, and each step back.
      await tab.addScriptTag({ type: 'module', content: "import { rooms } from '/src/interface/play/hall/rooms.ts'; window.rooms = rooms;" }); await tab.waitForFunction(() => 'rooms' in window);
      await tab.evaluate(async () => {
        const { rooms } = window as unknown as { rooms(own: object): { settings(source: Element | null): Promise<boolean>; player(): Promise<void> } }, ways: (() => void)[] = [], set = () => {}, own = { name: 'brave-knight', record: async () => ({ totals: { played: 4, won: 1, drawn: 0, lost: 3 }, badges: [{ badge: 'first_win', earned_at: '2026-12-26T12:00:00Z' }] }), account: { signOut: async () => {}, blocked: set, remove: set, icon: 'pawn', picture: set } };
        const trial: ReturnType<typeof rooms> = rooms({ layers: { open: set, view(show: () => void) { ways.push(show); show(); }, back() { ways.pop(); const show = ways.at(-1); show?.(); return !!show; }, close: async () => {} }, settings: () => ({ sound: true, music: true, voices: true, thinkPause: false, coords: true, danger: true, pieceView: 'figures' }), account: () => ({ name: own.name, word: 'Account', press: () => void trial.player() }), host: async () => undefined, player: () => own, plainAccount: set, plainSignIn: set, signedIn: set, left: set });
        await trial.settings(document.querySelector('.home-settings-btn'));
      });
      await title('Settings'); await key('Account').press('Enter'); await title('brave-knight'); await key('Badges').waitFor(); expect(await tab.evaluate(() => [...document.querySelectorAll('.look-page p')].map(line => line.textContent))).toEqual(['Online matches', '1 win', '0 draws', '3 losses']);
      await key('Badges').press('Enter'); await title('Badges'); expect(await UNEVEN(tab)).toBe(0); expect(await tab.evaluate(() => [...document.querySelectorAll('.look-page button')].map(one => one.textContent))).toEqual(['Back', 'First Win']);
      await key('First Win').press('Enter'); await title('First Win'); expect(await UNEVEN(tab)).toBe(0); for (const name of ['Badges', 'brave-knight', 'Settings']) { await tab.keyboard.press('Escape'); await title(name); } await tab.keyboard.press('Escape'); await tab.waitForFunction(() => !document.querySelector('dialog'));
      // Another window, and the game without the switch, have the plain pages.
      await tab.goto(`${at}?home=plain#learn`); await tab.locator('.kd-learn-scrim').waitFor(); expect(await tab.locator('.look-page').count()).toBe(0);
      await tab.locator('.kd-learn-scrim').getByRole('button', { name: 'Pieces', exact: true }).click(); await tab.locator('.field-guide').waitFor(); const subject = tab.locator('.fg-tabs button', { hasText: 'Kings' }); await subject.click(); await tab.waitForFunction(() => document.querySelector('.fg-tabs [aria-current]')?.textContent?.includes('Kings')); expect(await tab.locator('.look-page').count()).toBe(0); await tab.goBack(); await tab.locator('.play-home').waitFor(); expect(await tab.locator('.look-page').count()).toBe(0); expect(faults).toEqual([]);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 240_000);
