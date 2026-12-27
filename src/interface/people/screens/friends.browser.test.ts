// The page "Play a friend" in a browser (docs/specs/friends): the test page `people.html` with friends in memory
// (`fake-friends.ts`). What the page does for each answer is in ../friends.test.ts; here are its words, its places and the keyboard.
import { scopedPoll } from '../../../../tools/lib/test-poll';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000, maxConcurrency: 3 });
const it = test.concurrent;
const poll = scopedPoll();
let server: ViteDevServer, browser: Browser, origin = '';
beforeAll(async () => {
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../../../..', import.meta.url)), logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  await server.listen();
  origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => { await browser?.close(); await server?.close(); });

async function open(state: string, size = { width: 375, height: 812 }) {
  const page = await browser.newPage({ viewport: size }); page.setDefaultTimeout(10_000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/people.html?wait=30#${state}`);
  await page.locator('.friend-page').waitFor();
  return Object.assign(page, { errors });
}
const calls = (page: Page) => page.evaluate(() => (window as any).peopleDemo.calls as string[]);
const toasts = (page: Page) => page.evaluate(() => (window as any).peopleDemo.toasts as string[]);
const rows = (page: Page) => page.locator('.friend-box .friend-row').evaluateAll(all => all.map(row => row.querySelector('strong')?.textContent));
const press = (page: Page, name: string) => page.locator('.people-sheet').getByRole('button', { name, exact: true }).click();
const answer = (page: Page) => page.locator('.friend-answer').textContent();
const spoken = (page: Page) => page.locator('.friend-page [role=status]').textContent();
const search = async (page: Page, name: string) => { await page.locator('.friend-search input').fill(name); await press(page, 'Search'); };
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.focus ?? document.activeElement?.tagName);
/** The places of the parts that must not move: the heading, the box, the field, the answer and the link. */
const places = (page: Page) => page.locator('.friend-page').evaluate(root => ['.friend-head', '.friend-box', '.friend-search', '.friend-answer', '[data-focus=link]'].map(part => { const { top, height } = root.querySelector(part)!.getBoundingClientRect(); return [part, Math.round(top * 100) / 100, Math.round(height)]; }));
const gold = (page: Page) => page.locator('.friend-page [data-kind=main]:visible').allTextContents();

it('one press on a friend sends the invite, says so and closes the page', async () => {
  const page = await open('friends');
  try {
    expect(await rows(page)).toEqual(['noor-k', 'danny-k', 'dana-r']);
    expect(await gold(page)).toEqual([]);
    await page.locator('.friend-row').first().evaluate((row: HTMLElement) => { row.click(); row.click(); });
    await poll(() => toasts(page)).toEqual(['Invite sent. noor-k can accept on Home.']);
    expect((await calls(page)).filter(call => call.startsWith('invite'))).toEqual(['invite:id-noor-k:pieces']);
    expect(await page.locator('.people-sheet').count()).toBe(0);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});

it('with no friends it shows my own name in the place of the list, and the link is the next step', async () => {
  const page = await open('friends-none');
  try {
    expect(await page.locator('.friend-box').textContent()).toBe('Your player name is alex.');
    expect(await page.getByRole('heading', { name: 'Your friends' }).count()).toBe(0);
    expect(await gold(page)).toEqual(['Get invite link']);
  } finally { await page.close(); }
});

it('no answer moves a part of the page, at both sizes and with none, few or many friends', async () => {
  for (const size of [{ width: 375, height: 812 }, { width: 718, height: 937 }]) {
    const seen = new Set<string>();
    for (const state of ['friends-none', 'friends', 'friends-many', 'friends-failed']) {
      const page = await open(state, size);
      try {
        const tops = async () => JSON.stringify(await places(page));
        const start = await tops(); seen.add(start);
        for (const name of ['zed', 'alex', 'eli-stone', 'friend-3', 'no!']) { await search(page, name); await poll(() => spoken(page).then(text => page.locator('.friend-search [aria-busy=true]').count().then(busy => busy ? '' : `${text}.`))).not.toBe(''); expect(await tops()).toBe(start); }
        expect(await page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.friend-page *')].every(node => node.getBoundingClientRect().right <= innerWidth)])).toEqual([true, true]);
      } finally { await page.close(); }
    }
    expect([...seen]).toHaveLength(1);
  }
});

it('many friends scroll inside their box, and half a row shows that there is more', async () => {
  const page = await open('friends-many');
  try {
    const box = page.locator('.friend-box');
    expect(await box.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    expect(await page.locator('[data-focus=link]').evaluate(node => node.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
    await page.locator('.friend-search input').fill('friend-29'); expect(await rows(page)).toEqual(['friend-29']);
    expect(await box.evaluate(node => node.scrollHeight <= node.clientHeight)).toBe(true);
  } finally { await page.close(); }
});

it('a search shows one player with one gold button, and the words after the press take its place', async () => {
  const page = await open('friends');
  try {
    expect(await answer(page)).toBe('Filter friends and past opponents.');
    await page.locator('.friend-search input').fill('@Eli-Stone'); await page.keyboard.press('Enter');
    await poll(() => answer(page)).toBe('eli-stoneAdd friend'); expect(await gold(page)).toEqual(['Add friend']);
    await page.locator('[data-focus=add]').press('Enter');
    await poll(() => answer(page)).toBe('You asked eli-stone to be friends. They must accept first.'); expect(await spoken(page)).toBe('You asked eli-stone to be friends. They must accept first.');
    // The button is gone: the keyboard stays at the answer. The field is free, so all friends are there again.
    expect([await focused(page), await page.locator('.friend-search input').inputValue(), (await rows(page)).length]).toEqual(['answer', '', 3]);
    await search(page, 'zed'); await poll(() => answer(page)).toBe('No match here. Share an invite link.');
    expect(await page.locator('.friend-box').textContent()).toBe('');
    expect(await gold(page)).toEqual(['Get invite link']);
    expect((await calls(page)).filter(call => call.startsWith('friends:'))).toEqual([]); expect(await page.getByRole('button', { name: 'Edit' }).count()).toBe(0);
    await search(page, 'dana-r'); await poll(() => answer(page)).toBe('dana-r is your friend already.');
    // An empty field: the hint is spoken, and the field has the focus.
    await search(page, ''); expect([await answer(page), await spoken(page), await focused(page)]).toEqual(['Filter friends and past opponents.', 'Filter friends and past opponents.', 'name']);
  } finally { await page.close(); }
});

it('a fault stands beside the button, and the page asks for one more press', async () => {
  const page = await open('friends');
  try {
    await search(page, 'eli-stone'); await poll(() => answer(page)).toBe('eli-stoneAdd friend'); const start = await places(page);
    for (const _ of [1, 2]) {
      await page.evaluate(() => (window as any).peopleDemo.fail('ask:id-eli-stone', 'network')); await press(page, 'Add eli-stone as a friend');
      await poll(() => answer(page)).toBe('No answer yet. Try again.Add friend');
    }
    expect([await places(page), (await spoken(page))!.trim()]).toEqual([start, 'eli-stone: No answer yet. Try again.']);
    await press(page, 'Add eli-stone as a friend'); await poll(() => answer(page)).toContain('You asked eli-stone');
  } finally { await page.close(); }
});

it('a request: a second press on the same place answers nobody, and the next request has its own button', async () => {
  const page = await open('friends-asked');
  try {
    const asks = page.locator('.friend-asks'), start = await places(page);
    expect(await asks.locator('.people-row-copy').innerText()).toBe('noor-k\nwants to be friends');
    expect(await gold(page)).toEqual(['Accept']);
    const at = (await page.getByRole('button', { name: 'Not now' }).boundingBox())!, middle = [at.x + at.width / 2, at.y + at.height / 2] as const;
    await page.mouse.click(...middle); await poll(() => asks.textContent()).toBe('Next request');
    // Five more presses on the place of Not now.
    for (let n = 0; n < 5; n++) await page.mouse.click(...middle);
    expect([await places(page), await spoken(page), await asks.textContent()]).toEqual([start, '', 'Next request']);
    await page.getByRole('button', { name: 'Next request' }).focus(); await page.keyboard.press('Enter');
    expect([await asks.locator('strong').textContent(), await focused(page)]).toEqual(['eli-stone', 'request']); // not on Accept
    await page.getByRole('button', { name: 'Accept eli-stone as a friend' }).press('Enter'); await poll(() => asks.textContent()).toBe('eli-stone is your friend now.');
    expect([await rows(page), await places(page), await gold(page), await spoken(page), await focused(page)]).toEqual([['eli-stone', 'dana-r'], start, [], 'eli-stone is your friend now.', 'slot']);
    expect((await calls(page)).filter(call => /^(ask|decline|changed)/.test(call))).toEqual(['decline:id-noor-k', 'changed', 'ask:id-eli-stone', 'changed']);
  } finally { await page.close(); }
});

it('a request that comes later does not push the page down', async () => {
  const page = await open('friends-failed');
  try {
    const start = await places(page);
    await page.evaluate(() => (window as any).peopleDemo.book.relate('dana-r', { kind: 'follow', user_id: 'id-me' }));
    await press(page, 'Try again'); await poll(() => page.locator('.friend-box').textContent()).toBe('Your player name is alex.');
    expect([await places(page), await page.locator('.friend-asks').isVisible()]).toEqual([start, false]);
  } finally { await page.close(); }
});

it('Edit gives each friend Remove; the row keeps its place, so a second press removes nobody else', async () => {
  const page = await open('friends');
  try {
    await press(page, 'Edit');
    const at = (await page.getByRole('button', { name: 'Remove noor-k' }).boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await poll(() => page.locator('.friend-row').first().textContent()).toBe('noor-kRemoved');
    for (let n = 0; n < 5; n++) await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    expect([await rows(page), await spoken(page)]).toEqual([['noor-k', 'danny-k', 'dana-r'], 'noor-k: Removed']);
    expect((await calls(page)).filter(call => call.startsWith('end:'))).toHaveLength(1);
    await press(page, 'Done'); expect(await rows(page)).toEqual(['danny-k', 'dana-r']); expect(await page.locator('button.friend-row').count()).toBe(2);
  } finally { await page.close(); }
});

it('the list is one stop of the Tab key, and the arrow keys go through it', async () => {
  const page = await open('friends-many');
  try {
    const row = () => page.evaluate(() => document.activeElement?.querySelector('strong')?.textContent), all = await rows(page);
    await page.locator('.friend-row').first().focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); expect(await row()).toBe(all[2]);
    await page.keyboard.press('End'); expect(await row()).toBe(all.at(-1)); await page.keyboard.press('ArrowDown'); expect(await row()).toBe(all.at(-1));
    await page.keyboard.press('Tab'); expect(await focused(page)).toBe('name'); await page.keyboard.press('Shift+Tab'); expect(await row()).toBe(all.at(-1));
    await page.keyboard.press('Home'); expect(await row()).toBe(all[0]);
    await press(page, 'Edit'); await page.keyboard.press('Tab'); expect(await focused(page)).toMatch(/^remove-/); await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(`Remove ${all[1]}`);
  } finally { await page.close(); }
});

it('a list that does not load says so, never "no friends", and Try again brings it', async () => {
  const page = await open('friends-failed');
  try {
    expect(await page.locator('.friend-box').textContent()).toBe('Could not load your friends.Try again');
    // A friend made in the meantime does not hide the fault.
    await page.evaluate(() => (window as any).peopleDemo.book.relate('dana-r', { kind: 'follow', user_id: 'id-me' })); await search(page, 'dana-r'); await press(page, 'Accept dana-r as a friend');
    await poll(() => rows(page)).toEqual(['dana-r']); expect(await page.locator('.friend-box').textContent()).toContain('Could not load your friends.');
    await press(page, 'Try again'); await poll(() => page.locator('.friend-box').textContent()).toBe('dana-rSend invite');
  } finally { await page.close(); }
});

it('the link page comes back to the same search', async () => {
  const page = await open('friends');
  try {
    await search(page, 'eli-stone'); await poll(() => answer(page)).toBe('eli-stoneAdd friend');
    await page.evaluate(() => { const { host } = (window as any).peopleDemo; host.createLink = () => new Promise(() => {}); });
    await press(page, 'Get invite link'); await poll(() => page.locator('.people-sheet h2').textContent()).toBe('Invite link');
    await press(page, 'Back'); expect(await answer(page)).toBe('eli-stoneAdd friend');
    expect(await page.locator('.friend-search input').inputValue()).toBe('eli-stone');
  } finally { await page.close(); }
});

it('the switch of Settings shows the value of the server, says a failed read and reads again at a press', async () => {
  const page = await open('friends-none');
  try {
    const row = page.locator('.account-invites'), said = () => page.evaluate(() => (window as any).said as string[] ?? []);
    await page.addScriptTag({ type: 'module', content: `import { invitesSwitch } from '/src/interface/play/invites-switch.ts';
      const wait = () => new Promise(done => setTimeout(done, 30)); let on, tries = 0; window.said = [];
      document.querySelector('.people-sheet').append(invitesSwitch({ get takesInvites() { return on; },
        async readTakesInvites() { await wait(); if (!tries++) throw new Error('no answer'); on = true; }, async setTakesInvites(value) { await wait(); on = value; } }, line => window.said.push(line)));` });
    // No answer: no On, no Off and no switch, for the eye and for a screen reader.
    await poll(async () => (await said()).length).toBe(1);
    expect(await row.count()).toBe(1);
    expect(await row.getAttribute('role')).toBeNull();
    expect(await row.locator('strong').textContent()).toBe((await said())[0]);
    await row.focus(); await page.keyboard.press('Enter');
    await poll(() => row.getAttribute('aria-checked')).toBe('true');
    expect(await row.locator('strong').textContent()).toBe('Invites and friend requests');
    expect(await row.evaluate(node => node === document.activeElement)).toBe(true);
    await page.keyboard.press('Enter');
    await poll(() => row.getAttribute('aria-checked')).toBe('false');
    expect(await row.count()).toBe(1);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});

it('fits the request and the direct link at 320 wide, selects an accepted player and sends only on a press', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  try {
    await page.route('**/friend-test', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width"><main></main>' }));
    await page.goto(origin + '/friend-test');
    await page.addScriptTag({ type: 'module', content: "import { chooseFriend } from '/src/interface/play/hall/friend-choice.ts'; window.chooseFriend = chooseFriend;" });
    await page.waitForFunction(() => 'chooseFriend' in window);
    await page.evaluate(async () => {
      const { chooseFriend } = window as unknown as { chooseFriend(...args: unknown[]): Promise<void> };
      const bob = { handle: 'bob', user_id: 'b', icon: 'pawn', state: 'asks' };
      const host = { me: () => ({ handle: 'alice' }), friends: {
        api: { friends: async () => ({ friends: [], requests: [bob] }), askFriend: async () => ({ state: 'friend' }) },
        requests: () => [bob], changed() {},
      }, invite: async (player: typeof bob, rules: string) => { document.title += player.user_id + rules; } };
      await chooseFriend(document.querySelector('main'), host, 'pieces', { sent() {}, link: () => { document.title += 'link'; },
        change: (feature: string, on: boolean) => on ? feature : 'pieces' });
    });
    const key = (id: string) => page.locator(`[data-key="${id}"]`);
    for (const id of ['powers', 'cards', 'accept', 'later', 'safety', 'link', 'main']) {
      const box = await key(id).boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(568);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await key('link').tap();
    await page.getByRole('switch', { name: 'Powers' }).tap();
    expect(await key('powers').getAttribute('aria-checked')).toBe('true');
    expect(await key('cards').getAttribute('aria-checked')).toBe('false');
    await key('accept').tap();
    await page.getByRole('button', { name: 'Send invite to bob' }).waitFor();
    expect(await page.title()).toBe('link');
    await key('main').tap();
    expect(await page.title()).toBe('linkbpowers');
  } finally { await page.close(); }
});

it.each([0, 9])('selects the exact name at position %i among prefix matches and sends to its ID', async index => {
  const page = await browser.newPage({ viewport: { width: 718, height: 937 } });
  try {
    await page.route('**/friend-test', route => route.fulfill({ contentType: 'text/html', body: '<main></main>' }));
    await page.goto(origin + '/friend-test');
    await page.addScriptTag({ type: 'module', content: "import { chooseFriend } from '/src/interface/play/hall/friend-choice.ts'; window.chooseFriend = chooseFriend;" });
    await page.waitForFunction(() => 'chooseFriend' in window);
    await page.evaluate(async position => {
      const { chooseFriend } = window as unknown as { chooseFriend(...args: unknown[]): Promise<void> };
      const names = ['alexander', ...Array.from({ length: 17 }, (_, i) => 'alex-' + i)];
      names.splice(position, 0, 'alex');
      const friends = names.map(handle => ({ handle, user_id: 'id-' + handle, icon: 'pawn', state: 'friend' }));
      const host = { me: () => ({ handle: 'alice' }), friends: {
        api: { friends: async () => ({ friends, requests: [] }) }, requests: () => [], changed() {},
      }, invite: async (player: { user_id: string }) => { document.title = player.user_id; } };
      await chooseFriend(document.querySelector('main'), host, 'pieces', { sent() {} });
    }, index);
    const field = page.getByLabel('Player name');
    await field.fill(' @Alex ');
    await field.press('Enter');
    await page.getByRole('button', { name: 'Send invite to alex', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Send invite to alex', exact: true }).click();
    expect(await page.title()).toBe('id-alex');
    await field.fill('unknown-name'); await field.press('Enter');
    await page.getByRole('button', { name: 'Get invite link', exact: true }).waitFor();
    expect(await page.locator('.friend-terrace [role=status]').textContent()).toBe('No match here. Share an invite link.');
    expect(await page.getByRole('button', { name: /Send invite to|Add friend/ }).count()).toBe(0);
  } finally { await page.close(); }
});

it('reaches the 51st invitation in both directions on a short landscape screen', async () => {
  const page = await browser.newPage({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true });
  try {
    await page.route('**/friend-test', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width"><main></main>' }));
    await page.goto(origin + '/friend-test');
    await page.addScriptTag({ type: 'module', content: `
      import { gamesPage } from '/src/interface/play/hall/friend-games.ts';
      const invites = Array.from({ length: 51 }, (_, i) => ({ kind: 'incoming', name: 'ben-' + i, id: String(i), line: 'Powers' }));
      gamesPage(document.querySelector('main'), { invites, onInvitePlayer() {}, onDeclineInvite(id) { document.title = id; } }, {}, [], () => {}, { index: 0 });
    ` });
    await page.getByRole('button', { name: 'Previous page' }).tap();
    await page.getByRole('button', { name: /Accept ben-50/ }).waitFor();
    for (const button of await page.getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.y + box.height).toBeLessThanOrEqual(320.5);
    }
    await page.getByRole('button', { name: 'Next page' }).tap();
    await page.getByRole('button', { name: /Accept ben-0/ }).waitFor();
    await page.getByRole('button', { name: 'Previous page' }).tap();
    await page.getByRole('button', { name: 'Decline', exact: true }).tap();
    expect(await page.title()).toBe('50');
  } finally { await page.close(); }
});
