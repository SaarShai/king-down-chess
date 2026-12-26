// The people screens in a browser (docs/specs/people-screens, issue 01): the test page `people.html` on a Vite dev
// server, with its fixture in place of the server and the sign-in service. Each test names the rules that it holds.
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

async function open(state: string, query = '', size = { width: 390, height: 844 }) {
  const page = await browser.newPage({ viewport: size }); page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.clock.install();
  await page.goto(`${origin}/people.html${query}#${state}`);
  return Object.assign(page, { errors });
}
const calls = (page: Page) => page.evaluate(() => (window as any).peopleDemo.calls as string[]);
const toasts = (page: Page) => page.evaluate(() => (window as any).peopleDemo.toasts as string[]);
const fail = (page: Page, name: string, fault: unknown) => page.evaluate(([name, fault]) => (window as any).peopleDemo.fail(name, fault), [name, fault] as const);
const sheet = (page: Page) => page.locator('dialog.people-sheet');
const title = (page: Page) => sheet(page).locator('h2');
const press = (page: Page, name: string | RegExp) => (name === 'Close' ? sheet(page).locator('.people-sheet-close') : sheet(page).getByRole('button', { name, exact: typeof name === 'string' })).click();
/** The shared New game panel owns the game choice; this fixture opens the invite view with that choice. */
async function gameChoice(page: Page, rules: string) {
  expect(await sheet(page).getByRole('radio').count()).toBe(0);
  await press(page, 'Close');
  await page.evaluate(value => (window as any).peopleDemo.host.setRules(value), rules);
  await page.getByRole('button', { name: 'Play a friend', exact: true }).click();
  await poll(() => title(page).textContent()).toBe('Play a friend');
}


it('Get invite link: one game for a fast second tap, busy while it is made, a copy on a bot, the toast, and the focus back on the row', async () => {
  const page = await open('person', '?make=0');
  try {
    await poll(() => title(page).textContent()).toBe('Play a friend');
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host, create = host.createLink;
      host.createLink = async (rules: string) => {
        await new Promise(resolve => { (window as any).releasePeople = resolve; });
        return create(rules);
      };
    });
    // Two taps in one task: the second comes before any answer.
    await sheet(page).getByRole('button', { name: 'Get invite link', exact: true }).evaluate((main: HTMLElement) => { main.click(); main.click(); });
    await poll(() => sheet(page).locator('[aria-busy="true"]').textContent()).toContain('Making your game…');
    await page.evaluate(() => (window as any).releasePeople());
    await poll(() => toasts(page)).toEqual(['Invite link copied. Send it to your friend.']);
    expect((await calls(page)).filter(c => c.startsWith('createLink'))).toEqual(['createLink:pieces']);
    expect(await page.evaluate(() => (window as any).peopleDemo.copied)).toEqual([`${origin}/j#${'k'.repeat(43)}`]);
    expect(await sheet(page).count()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-demo-open'))).toBe(true);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});

it('A touch device shares one link that works in text fields. Cancel keeps the same game', async () => {
  const page = await open('person', '?touch&share=cancel&make=50');
  try {
    await press(page, 'Get invite link');
    await poll(() => page.evaluate(() => (window as any).peopleDemo.shared.length)).toBe(1);
    await poll(() => sheet(page).getByRole('button', { name: 'Share link', exact: true }).isVisible()).toBe(true);
    await press(page, 'Share link');
    await poll(() => page.evaluate(() => (window as any).peopleDemo.shared.length)).toBe(2);
    expect((await calls(page)).filter(c => c.startsWith('createLink'))).toHaveLength(1);
    expect(await page.evaluate(() => (window as any).peopleDemo.shared[0])).toEqual({ text: `alex invites you to a game of King Down.\n${origin}/j#${'k'.repeat(43)}` });
    expect(await toasts(page)).toEqual([]);
  } finally { await page.close(); }
  const sent = await open('person', '?touch&make=50');
  try {
    await press(sent, 'Get invite link');
    await poll(() => toasts(sent)).toEqual(['You can return to this game from Home.']);
  } finally { await sent.close(); }
});

it('An invite ready after a redirect waits for a tap. Copy shares that link without a second game', async () => {
  const page = await open('person', '?touch&make=50');
  try {
    await page.evaluate(() => {
      (window as any).peopleDemo.host.share = async () => { throw new DOMException('Tap needed', 'NotAllowedError'); };
    });
    await press(page, 'Get invite link');
    await poll(() => sheet(page).getByRole('button', { name: 'Share link' }).isVisible()).toBe(true);
    expect(await sheet(page).getByLabel('Link', { exact: true }).isVisible()).toBe(false);
    expect(await page.evaluate(() => (window as any).peopleDemo.copied.length)).toBe(0);
    await press(page, 'Copy link');
    await poll(() => toasts(page)).toEqual(['Invite link copied. Send it to your friend.']);
    expect(await page.evaluate(() => (window as any).peopleDemo.copied)).toEqual([`${origin}/j#${'k'.repeat(43)}`]);
    expect((await calls(page)).filter(c => c.startsWith('createLink'))).toHaveLength(1);
  } finally { await page.close(); }
});

it('A player who sends the same invitation again shares a single link', async () => {
  const page = await open('landing-own', '?touch');
  try {
    await page.getByRole('button', { name: 'Send the link again', exact: true }).click();
    await poll(() => page.evaluate(() => (window as any).peopleDemo.shared.length)).toBe(1);
    const data = await page.evaluate(() => (window as any).peopleDemo.shared[0]);
    expect(data).toEqual({ text: `alex invites you to a game of King Down.\n${origin}/j#${'k'.repeat(43)}` });
  } finally { await page.close(); }
});

it('Play again: 3 rows at most, Invite with the chosen game, and the quiet name search; a new player gets "Invite by name"', async () => {
  const page = await open('person');
  try {
    await poll(() => sheet(page).locator('.people-again .people-row').count()).toBe(3);
    expect(await sheet(page).locator('.people-again').innerText()).toContain('You win, 2 days ago');
    await gameChoice(page, 'powers');
    await press(page, 'Send invite to dana-r');
    await poll(() => toasts(page)).toEqual(['Invite sent. dana-r can accept on Home.']);
    expect(await calls(page)).toContain('rules:powers');
    expect(await calls(page)).toContain('invite:dana-r:powers');
  } finally { await page.close(); }
  const fresh = await open('person-new');
  try {
    await poll(() => calls(fresh)).toContain('recent');
    await poll(() => sheet(fresh).getByRole('button', { name: 'Invite by name', exact: true }).count()).toBe(1);
    expect(await sheet(fresh).locator('.people-again').isHidden()).toBe(true);
  } finally { await fresh.close(); }
});

it('Invite by name: Players you know, a search only from 2 letters, "No player has this name.", the own name, and the line of a refused invite', async () => {
  const page = await open('person');
  try {
    await poll(() => sheet(page).getByRole('button', { name: 'Invite by name' }).count()).toBe(1);
    await press(page, 'Invite by name');
    await poll(() => title(page).textContent()).toBe('Invite by name');
    await poll(() => sheet(page).getByText('Players you know').isVisible()).toBe(true);
    const field = sheet(page).getByLabel('Friend’s name');
    await field.fill('d'); await page.clock.fastForward(600);
    expect((await calls(page)).filter(c => c.startsWith('find'))).toEqual([]);
    await field.fill('da');
    await poll(() => calls(page)).toContain('find:da');
    await poll(() => sheet(page).locator('.people-row').count()).toBe(2);
    await field.fill('zz');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('No player has this name.');
    await field.fill('Alex');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe("This is your name. Enter a friend's name.");
    await field.fill('');
    await fail(page, 'invite:noor-k:pieces', { code: 'FRIEND_INVITE_LIMIT', status: 409 });
    await press(page, 'Send invite to noor-k');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('You sent noor-k 2 invites. Cancel one, or wait.');
    await sheet(page).getByRole('button', { name: 'Back', exact: true }).click();
    await poll(() => title(page).textContent()).toBe('Play a friend');
  } finally { await page.close(); }
});

it('Invite by name: Enter sends the invite only when exactly one result row shows (ticket 16, point 5)', async () => {
  const page = await open('person');
  try {
    await press(page, 'Invite by name');
    await poll(() => title(page).textContent()).toBe('Invite by name');
    const field = sheet(page).getByLabel('Friend’s name');
    const invites = async () => (await calls(page)).filter(c => c.startsWith('invite:'));
    await field.fill('da');
    await poll(() => sheet(page).locator('.people-row').count()).toBe(2);
    await field.press('Enter'); await page.clock.fastForward(300);
    expect(await invites()).toEqual([]);
    await field.fill('noor');
    await poll(() => calls(page)).toContain('find:noor');
    await poll(() => sheet(page).locator('.people-row').count()).toBe(1);
    // A new search is not back yet: the one row is of the old text, so Enter does nothing.
    await field.fill('ez'); await field.press('Enter'); await page.clock.fastForward(300);
    expect(await invites()).toEqual([]);
    await poll(() => sheet(page).locator('.people-row strong').allTextContents()).toEqual(['ezra-m']);
    await field.fill('noor');
    await poll(() => sheet(page).locator('.people-row strong').allTextContents()).toEqual(['noor-k']);
    await field.press('Enter');
    await poll(invites).toEqual(['invite:noor-k:pieces']);
  } finally { await page.close(); }
});

it('A refused link: the line of the limit, and the line of a lost connection', async () => {
  const page = await open('person', '?make=50');
  try {
    await fail(page, 'createLink:pieces', { code: 'OPEN_INVITE_LIMIT', status: 409 });
    await press(page, 'Get invite link');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('You have 2 open links. Cancel one from Home first.');
    await fail(page, 'createLink:pieces', 'network');
    await press(page, 'Get invite link');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('The game service does not answer. Your games are safe. Try again in a few minutes.');
  } finally { await page.close(); }
});

it('Sign-in: only the ways that the service reports, in the fixed order; Not now, Escape and the scrim close with no change', async () => {
  const page = await open('sign-in', '?ways=email,github,google');
  try {
    await poll(() => sheet(page).locator('.people-ways .kd-button').allTextContents()).toEqual(['Continue with Google', 'Continue with GitHub', 'Continue with email']);
    expect(await title(page).textContent()).toBe('Sign in to play a friend');
    await press(page, 'Not now');
    expect(await sheet(page).count()).toBe(0);
    await page.getByRole('button', { name: 'Play a friend' }).click();
    await poll(() => sheet(page).count()).toBe(1);
    await page.keyboard.press('Escape');
    await poll(() => sheet(page).count()).toBe(0);
    await page.getByRole('button', { name: 'Play a friend' }).click();
    await page.mouse.click(195, 20);
    await poll(() => sheet(page).count()).toBe(0);
    expect((await calls(page)).filter(c => c !== 'ways')).toEqual([]);
  } finally { await page.close(); }
});

it('Play a friend when signed out: sign-in, then the ready name, then the sheet goes on by itself', async () => {
  const page = await open('person-signed-out');
  try {
    await press(page, 'Continue with Google');
    await poll(() => title(page).textContent()).toBe('You play as');
    // The first ready name is taken (the fixture): the sheet shows the next one.
    await poll(() => sheet(page).locator('.people-name').textContent()).not.toBe('quiet-flame-36');
    expect(await calls(page)).toContain('checkName:quiet-flame-36');
    const name = await sheet(page).locator('.people-name').textContent();
    await press(page, `Play as ${name}`);
    await poll(() => title(page).textContent()).toBe('Play a friend');
    expect(await calls(page)).toContain(`saveName:${name}`);
  } finally { await page.close(); }
});

it('The name sheet saves the next name with no message when the name is taken, and says a lost connection', async () => {
  const page = await open('name');
  try {
    await poll(() => sheet(page).getByRole('button', { name: /^Play as / }).getAttribute('aria-busy')).toBe('false');
    const name = (await sheet(page).locator('.people-name').textContent())!;
    await fail(page, `saveName:${name}`, { code: 'HANDLE_TAKEN', status: 409 });
    await press(page, `Play as ${name}`);
    await poll(() => toasts(page)).toHaveLength(1);
    const saves = (await calls(page)).filter(c => c.startsWith('saveName'));
    expect(saves).toHaveLength(2); expect(saves[0]).toBe(`saveName:${name}`);
    expect(await toasts(page)).toEqual([`Saved ${saves[1].slice('saveName:'.length)}.`]);
  } finally { await page.close(); }
  const lost = await open('name');
  try {
    await poll(() => sheet(lost).getByRole('button', { name: /^Play as / }).getAttribute('aria-busy')).toBe('false');
    const name = (await sheet(lost).locator('.people-name').textContent())!;
    await fail(lost, `saveName:${name}`, 'network');
    await press(lost, `Play as ${name}`);
    await poll(() => sheet(lost).getByRole('status').textContent()).toBe('Could not save your name. Check your connection and try again.');
    expect(await sheet(lost).getByRole('button', { name: `Play as ${name}` }).getAttribute('aria-disabled')).toBe('false');
  } finally { await lost.close(); }
});

it('The email code: the code step stays after a reload, a wrong code has its line, and the right code signs in', async () => {
  const page = await open('sign-in');
  try {
    await press(page, 'Continue with email');
    await poll(() => title(page).textContent()).toBe('Continue with email');
    const email = sheet(page).getByLabel('Email', { exact: true });
    expect(await email.getAttribute('enterkeyhint')).toBe('send');
    expect(await email.getAttribute('autocapitalize')).toBe('none');
    expect(await email.getAttribute('autocorrect')).toBe('off');
    expect(await email.evaluate(input => parseFloat(getComputedStyle(input).fontSize))).toBeGreaterThanOrEqual(16);
    await email.fill('jo@example.com');
    await page.keyboard.press('Enter');
    await poll(() => title(page).textContent()).toBe('Enter the code');
    expect(await sheet(page).innerText()).toContain('We sent a code to jo@example.com. The code works for 1 hour.');
    const code = sheet(page).getByLabel('Code', { exact: true });
    expect(await code.getAttribute('autocomplete')).toBe('one-time-code');
    expect(await code.getAttribute('enterkeyhint')).toBe('done');
    expect(await code.getAttribute('autocapitalize')).toBe('none');
    expect(await code.getAttribute('autocorrect')).toBe('off');
    expect(await code.evaluate(input => parseFloat(getComputedStyle(input).fontSize))).toBeGreaterThanOrEqual(16);
    await page.reload();
    await poll(() => title(page).textContent()).toBe('Enter the code');
    await sheet(page).getByLabel('Code', { exact: true }).fill('000000'); await press(page, 'Continue');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('That code is wrong or has expired. Try again, or ask for a new code.');
    await sheet(page).getByLabel('Code', { exact: true }).fill('123456'); await press(page, 'Continue');
    await poll(() => toasts(page)).toEqual(['Signed in.']);
    expect(await page.evaluate(() => sessionStorage.getItem('kingdown.email-code'))).toBeNull();
  } finally { await page.close(); }
});

it('Sign-in failure has one close button and can retry; a suspended account has its line', async () => {
  const page = await open('sign-in');
  try {
    await poll(() => sheet(page).locator('.people-ways .kd-button').count()).toBe(4);
    await fail(page, 'ways', 'network'); await fail(page, 'ways', 'network'); await press(page, 'Not now');
    await page.getByRole('button', { name: 'Play a friend' }).click();
    await poll(() => title(page).textContent()).toBe('Sign-in does not work now');
    expect((await calls(page)).filter(call => call === 'ways')).toHaveLength(3);
    expect(await sheet(page).locator('button.kd-x').count()).toBe(1);
    expect(await sheet(page).getByRole('button').allTextContents()).toEqual(['Close panel', 'Play Bot', 'Try again']);
    await press(page, 'Try again');
    await poll(() => title(page).textContent()).toBe('Sign in to play a friend');
    await fail(page, 'start:google', 'banned');
    await press(page, 'Continue with Google');
    await poll(() => sheet(page).getByRole('status').first().textContent()).toBe('This account is suspended. To ask for a review, write to hello@kingdown.dev.');
  } finally { await page.close(); }
});

it.each(['setup', 'play', 'home'])('Play Bot closes sign-in and calls the %s path', async path => {
  const page = await open('');
  try {
    await page.addScriptTag({ type: 'module', content: `
      import { onlineHost } from '/src/interface/people/host/index.ts';
      import { peopleSheet } from '/src/interface/people/screens/sheet.ts';
      import { signInSheet } from '/src/interface/people/screens/sign-in.ts';
      const path = ${JSON.stringify(path)};
      const { host } = onlineHost({
        rules: () => 'pieces', setRules() {}, changed() {}, open() {}, toast() {},
        home: () => mark('home'),
        ...(path !== 'home' && { playBot: () => mark('play') }),
        ...(path === 'setup' && { playBotBrain: () => mark('setup') }),
        auth: async () => ({ onSession() {}, providers: async () => [] }),
      });
      const dialog = peopleSheet();
      function mark(destination) {
        document.body.dataset.botRecovery = dialog.isOpen ? 'sign-in still open' : destination;
      }
      signInSheet(dialog, host, { kind: 'account' }, () => {});
    ` });
    // The page imports three source modules through the dev server first; a busy runner can take longer than 1 s.
    await poll(() => title(page).textContent(), { timeout: 10_000 }).toBe('Sign-in does not work now');
    expect(await sheet(page).locator('.people-sheet-body .kd-button[data-kind="main"]').allTextContents()).toEqual(['Try again']);
    expect(await sheet(page).getByRole('button', { name: 'Play Bot' }).getAttribute('data-kind')).toBe('quiet');
    await press(page, 'Play Bot');
    expect(await sheet(page).count()).toBe(0);
    expect(await page.locator('body').getAttribute('data-bot-recovery')).toBe(path);
  } finally { await page.close(); }
});

it('The link landing shows a loading line at once while the invite read is slow', async () => {
  const page = await open('landing-plain', '?wait=4000');
  try {
    await poll(() => page.locator('.people-landing .people-loading').textContent(), { timeout: 1500 }).toBe('Loading the invite…');
    await poll(() => page.locator('.people-landing h2').textContent(), { timeout: 10_000 }).toBe('A friend invites you to a game');
    expect(await page.locator('.people-landing .people-loading').count()).toBe(0);
  } finally { await page.close(); }
});

it('The link landing: signed out, Join signs in, takes the name and joins; an ended invite offers a new invite to the inviter', async () => {
  const page = await open('landing-plain');
  try {
    await poll(() => page.locator('.people-landing h2').textContent()).toBe('A friend invites you to a game');
    await page.getByRole('button', { name: 'Sign in to join' }).click();
    await poll(() => title(page).textContent()).toBe("Sign in to join your friend's game");
    await press(page, 'Continue with Google');
    await poll(() => title(page).textContent()).toBe('You play as');
    await poll(() => sheet(page).getByRole('button', { name: /^Play as / }).getAttribute('aria-busy')).toBe('false');
    await sheet(page).getByRole('button', { name: /^Play as / }).click();
    await poll(() => calls(page)).toContain('join');
    await poll(() => page.locator('h1').textContent()).toBe('Joined');
  } finally { await page.close(); }
  const ended = await open('landing-ended-known');
  try {
    await poll(() => ended.locator('.people-landing h2').textContent()).toBe('jo-m invites you to a game');
    expect(await ended.locator('.people-fact').allTextContents()).toEqual(['Pieces only', '3 days per move', 'You go second as Black']);
    await ended.getByRole('button', { name: 'Join game' }).click();
    await poll(() => ended.locator('.people-landing h2').textContent()).toBe('This invite has ended');
    expect(await ended.locator('.people-landing h2').evaluate(e => e === document.activeElement)).toBe(true);
    expect(await ended.locator('.people-landing').innerText()).toContain('It was used, cancelled or too old. Ask for a new one.');
    await ended.getByRole('button', { name: 'Invite jo-m to a new game' }).click();
    await poll(() => toasts(ended)).toEqual(['Invite sent to jo-m.']);
    expect(await calls(ended)).toContain('inviteBack:jo-m');
  } finally { await ended.close(); }
});

it('late recent rows keep the visible action in the same place', async () => {
  for (const size of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    const page = await open('', '', size);
    try {
      await page.evaluate(() => {
        const host = (window as any).peopleDemo.host, old = host.recent;
        host.recent = async () => { await new Promise(resolve => { (window as any).releasePeople = resolve; }); return old(); };
        location.hash = 'person';
      });
      const control = sheet(page).getByRole('button', { name: 'Get invite link', exact: true });
      await page.waitForFunction(() => !!(window as any).releasePeople); await page.clock.fastForward(400);
      const before = await control.isVisible() ? await control.boundingBox() : null;
      await page.evaluate(() => (window as any).releasePeople());
      await sheet(page).locator('.people-again .people-row').first().waitFor();
      const after = await control.boundingBox();
      if (before) expect(Math.abs(after!.y - before.y), `person ${size.width}x${size.height}`).toBeLessThan(1);
      expect(after).not.toBeNull();
      expect(page.errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// The demo host can offer email, GitHub, Google and Facebook. "subset" answers with two of them; "fail" rejects twice.
for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
  it(`provider responses keep the sign-in controls stable on success and on failure at ${size.width}x${size.height}`, async () => {
    for (const [name, query] of [['equal', ''], ['subset', '?ways=google,email'], ['fail', '']] as const) {
      const page = await open('', query, size), at = `${name} ${size.width}x${size.height}`;
      try {
        await page.evaluate(failed => {
          const host = (window as any).peopleDemo.host, old = host.ways;
          const held = new Promise(resolve => { (window as any).releasePeople = resolve; });
          host.ways = async () => { await held; if (failed) throw new TypeError('Failed to fetch'); return old(); };
          location.hash = 'sign-in';
        }, name === 'fail');
        const close = sheet(page).locator('.people-sheet-close'), notNow = sheet(page).getByRole('button', { name: 'Not now', exact: true });
        const box = async (control: typeof close) => await control.count() ? control.boundingBox() : null;
        const body = () => sheet(page).locator('.people-sheet-body').evaluate(element => element.scrollTop);
        await page.waitForFunction(() => !!(window as any).releasePeople); await page.clock.fastForward(400);
        // The frame of the ways shows before the answer: the player can see and press Not now at once.
        expect.soft(await notNow.count() && await notNow.isVisible(), `${at}: Not now shows before the answer`).toBe(true);
        expect.soft(await sheet(page).locator('.people-ways button').count(), `${at}: no way before the answer`).toBe(0);
        if (await notNow.count()) await notNow.focus();
        const panel = sheet(page).locator('.people-sheet-panel');
        const before = (await panel.boundingBox())!;
        const closeBefore = await box(close), notNowBefore = await box(notNow), scrollBefore = await body();
        await page.evaluate(() => (window as any).releasePeople());
        if (name === 'fail') await poll(() => title(page).textContent()).toBe('Sign-in does not work now');
        else await sheet(page).locator('.people-ways button').first().waitFor();
        await page.clock.fastForward(150);
        if (name === 'fail') {
          // The error keeps the frame of the ways, so a press on Close cannot land on another control.
          expect.soft(Math.abs((await panel.boundingBox())!.height - before.height), `${at}: error sheet height`).toBeLessThanOrEqual(1);
          expect.soft(Math.abs((await box(close))!.y - closeBefore!.y), `${at}: Close moves`).toBeLessThanOrEqual(1);
        } else {
          expect.soft(Math.abs((await box(close))!.y - closeBefore!.y), `${at}: Close moves`).toBeLessThanOrEqual(1);
          expect.soft(notNowBefore && Math.abs((await box(notNow))!.y - notNowBefore.y), `${at}: Not now moves`).toBeLessThanOrEqual(1);
          // The answer fills the frame in place: the focus and the scroll stay where the player put them.
          expect.soft(await notNow.evaluate(control => control === document.activeElement), `${at}: focus on Not now`).toBe(true);
          expect.soft(await body(), `${at}: scroll`).toBe(scrollBefore);
          // A way that the host can offer but the service does not report takes no focus and has no role.
          expect.soft(await sheet(page).locator('.people-ways button').count(), `${at}: ways`).toBe(name === 'subset' ? 2 : 4);
          expect.soft(await sheet(page).getByRole('button', { name: /^Continue with / }).count(), `${at}: way buttons`).toBe(name === 'subset' ? 2 : 4);
        }
        expect(page.errors).toEqual([]);
      } finally { await page.close(); }
    }
  });
}

it('a failed request keeps both actions reachable with 150% text', async () => {
  const page = await open('', '?bound=email&ways=email');
  try {
    await page.evaluate(async () => {
      document.documentElement.style.fontSize = '150%'; await document.fonts.ready;
      const host = (window as any).peopleDemo.host, held = new Promise(resolve => { (window as any).releasePeople = resolve; });
      host.ways = async () => { await held; throw new TypeError('Failed to fetch'); };
      location.hash = 'again';
    });
    await page.waitForFunction(() => !!(window as any).releasePeople); await page.clock.fastForward(400);
    await page.evaluate(() => (window as any).releasePeople());
    await poll(() => title(page).textContent()).toBe('Sign-in does not work now');
    await sheet(page).getByRole('button', { name: 'Play Bot', exact: true }).click({ trial: true });
    await sheet(page).getByRole('button', { name: 'Try again', exact: true }).click({ trial: true });
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});

it('a slow optional list times out without a late layout change', async () => {
  const page = await open('');
  try {
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host, old = host.recent;
      host.recent = async () => { await new Promise(r => { (window as any).releasePeople = r; }); return old(); };
      location.hash = 'person';
    });
    await poll(() => title(page).textContent(), { timeout: 4000 }).toBe('Play a friend');
    await sheet(page).evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    const before = await sheet(page).boundingBox();
    await page.evaluate(() => (window as any).releasePeople()); await page.clock.fastForward(350);
    expect(await sheet(page).boundingBox()).toEqual(before);
    expect(await sheet(page).locator('.people-again .people-row').count()).toBe(0);
  } finally { await page.close(); }
});

it('the opener stays busy while rows load, so a second tap cannot open another sheet', async () => {
  const page = await open('');
  try {
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host, old = host.recent;
      (window as any).recentCalls = 0;
      host.recent = async () => { (window as any).recentCalls++; await new Promise(resolve => { (window as any).releasePeople = resolve; }); return old(); };
      location.hash = 'person';
    });
    await page.waitForFunction(() => !!(window as any).releasePeople);
    const opener = page.locator('[data-demo-open]');
    expect(await opener.getAttribute('aria-busy')).toBe('true');
    await opener.evaluate((button: HTMLElement) => { button.click(); button.click(); });
    expect(await page.evaluate(() => (window as any).recentCalls)).toBe(1);
    await page.evaluate(() => (window as any).releasePeople());
    await sheet(page).waitFor();
    expect(await sheet(page).count()).toBe(1);
    expect(await opener.getAttribute('aria-busy')).toBe('false');
  } finally { await page.close(); }
});

it('the name field stays in place while known players and search results change', async () => {
  const page = await open('', '', { width: 1440, height: 900 });
  try {
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host, old = host.known;
      host.known = async () => { await new Promise(resolve => { (window as any).releasePeople = resolve; }); return old(); };
      location.hash = 'by-name';
    });
    const field = sheet(page).getByLabel('Friend’s name');
    await field.waitFor(); await page.clock.fastForward(400);
    const before = await field.boundingBox();
    await page.evaluate(() => (window as any).releasePeople());
    await poll(() => sheet(page).locator('.people-row').count()).toBe(3);
    expect(await field.boundingBox()).toEqual(before);
    await field.fill('da');
    await poll(() => sheet(page).locator('.people-row').count()).toBe(2);
    expect(await field.boundingBox()).toEqual(before);
    await field.fill('zz');
    await poll(() => sheet(page).getByRole('status').textContent()).toBe('No player has this name.');
    expect(await field.boundingBox()).toEqual(before);
  } finally { await page.close(); }
});

it('Close ends pending sign-in tasks, so they cannot reopen a sheet or join a game', async () => {
  for (const state of ['sign-in', 'code', 'landing-plain']) {
    const page = await open(state, '?wait=800');
    try {
      if (state === 'landing-plain') { await page.getByRole('button', { name: 'Sign in to join' }).click(); await press(page, 'Continue with email'); }
      else if (state === 'sign-in') await press(page, 'Continue with email');
      if (state === 'code') { await sheet(page).getByLabel('Code', { exact: true }).fill('123456'); await press(page, 'Continue'); }
      else { await sheet(page).getByLabel('Email', { exact: true }).fill('jo@example.com'); await press(page, 'Send code'); }
      await press(page, 'Close'); await page.clock.fastForward(1100);
      expect(await sheet(page).count(), state).toBe(0);
      expect(await toasts(page), state).toEqual([]);
      expect(await calls(page), state).not.toContain('join');
    } finally { await page.close(); }
  }
  const page = await open('sign-in');
  try {
    await press(page, 'Continue with email');
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host;
      host.ways = async () => { await new Promise(r => setTimeout(r, 800)); throw new Error('offline'); };
    });
    await press(page, 'Back'); await press(page, 'Close'); await page.clock.fastForward(1100);
    expect(await sheet(page).count()).toBe(0);
  } finally { await page.close(); }
});

it('email and code errors use product copy in a persistent status linked to the field; pasted digits keep the last digit', async () => {
  const page = await open('sign-in');
  try {
    await press(page, 'Continue with email');
    const email = sheet(page).getByLabel('Email', { exact: true }), status = sheet(page).getByRole('status');
    expect(await status.evaluate(e => e.hasAttribute('hidden') || getComputedStyle(e).display === 'none')).toBe(false);
    expect(await email.getAttribute('aria-describedby')).toBe(await status.getAttribute('id'));
    await email.fill('broken'); await press(page, 'Send code');
    await poll(() => status.textContent()).toBe('Could not send a code to that address. Check it and try again.');
    await email.fill('jo@example.com'); await press(page, 'Send code');
    await poll(() => title(page).textContent()).toBe('Enter the code');
    const code = sheet(page).getByLabel('Code', { exact: true });
    expect(await code.getAttribute('aria-describedby')).toBe(await status.getAttribute('id'));
    await code.fill('12'); await press(page, 'Continue');
    await poll(() => status.textContent()).toBe('That code is wrong or has expired. Try again, or ask for a new code.');
    // Supabase can send 6 to 10 digits (decision 109): an 8-digit code stays whole and valid, more than 10 is cut.
    await code.fill('1234 5678');
    expect([await code.inputValue(), await code.evaluate((input: HTMLInputElement) => input.validity.valid)]).toEqual(['12345678', true]);
    await code.fill('123456789012');
    expect(await code.inputValue()).toBe('1234567890');
    await code.fill(' 123 456 ');
    expect(await code.inputValue()).toBe('123456');
    await press(page, 'Continue'); await poll(() => toasts(page)).toEqual(['Signed in.']);
  } finally { await page.close(); }
});

it('a failed copy focuses the visible link and a new rule choice makes a new link', async () => {
  for (const size of [{ width: 360, height: 640 }, { width: 844, height: 390 }]) {
    const page = await open('person', '?copy=fail&make=50', size);
    try {
      await press(page, 'Get invite link');
      const link = sheet(page).getByLabel('Link', { exact: true });
      await poll(() => link.isVisible()).toBe(true);
      const facts = await link.evaluate(e => { const r = e.getBoundingClientRect(); return { focused: e === document.activeElement, visible: r.top >= 0 && r.bottom <= innerHeight }; });
      expect(facts).toEqual({ focused: true, visible: true });
      expect(await sheet(page).getByRole('status').textContent()).toBe('Copy this link and send it to your friend.');
      await gameChoice(page, 'powers');
      expect(await link.isVisible()).toBe(false);
      await press(page, 'Get invite link');
      await poll(() => calls(page)).toContain('createLink:powers');
    } finally { await page.close(); }
  }
});

it('the name and picture show only after the check ends', async () => {
  const page = await open('');
  try {
    await page.evaluate(() => {
      const host = (window as any).peopleDemo.host, old = host.checkName;
      host.checkName = async (handle: string) => { await new Promise(r => setTimeout(r, 700)); return old(handle); };
      location.hash = 'name';
    });
    await poll(() => title(page).textContent()).toBe('You play as');
    await page.clock.fastForward(300);
    const before = await sheet(page).locator('[data-kind="main"]').boundingBox();
    expect(await sheet(page).locator('.people-name:visible').count()).toBe(0);
    expect(await sheet(page).locator('.people-picture:visible').count()).toBe(0);
    expect(await sheet(page).getByRole('button', { name: /^Play as / }).count()).toBe(0);
    await poll(() => sheet(page).getByRole('button', { name: /^Play as / }).getAttribute('aria-busy'), { timeout: 4000 }).toBe('false');
    expect(Math.abs((await sheet(page).locator('[data-kind="main"]').boundingBox())!.y - before!.y)).toBeLessThan(1);
  } finally { await page.close(); }
});

const chosen = (page: Page) => sheet(page).locator('.people-figures [aria-pressed="true"]').evaluateAll(all => all.map(one => one.getAttribute('aria-label')));
it('Your picture: 17 figures and no words, one tap saves and closes, and the next opening shows the choice', async () => {
  const page = await open('figure');
  try {
    await poll(() => title(page).textContent()).toBe('Your picture');
    const tiles = sheet(page).locator('.people-figures > button');
    expect(await tiles.count()).toBe(17);
    expect((await sheet(page).locator('.people-sheet-body').innerText()).trim()).toBe('');
    expect(await chosen(page)).toEqual(['Frost King']);
    // Two quick taps are one choice.
    await sheet(page).getByRole('button', { name: 'Ogre', exact: true }).evaluate((one: HTMLElement) => { one.click(); one.click(); });
    await poll(() => sheet(page).count()).toBe(0);
    expect((await calls(page)).filter(call => call.startsWith('saveFigure'))).toEqual(['saveFigure:ogre']);
    await page.evaluate(() => { location.hash = ''; location.hash = 'figure'; });
    await poll(() => sheet(page).count()).toBe(1);
    expect(await chosen(page)).toEqual(['Ogre']);
    // The kings have the names that the rest of the game uses, and the keyboard's place shows on the chosen figure too.
    expect(await sheet(page).getByRole('button', { name: /^(Sky|Earth) King$/ }).count()).toBe(2);
    await sheet(page).getByRole('button', { name: 'Knight', exact: true }).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
    expect(await page.evaluate(() => { const at = document.activeElement!; return [at.getAttribute('aria-label'), at.getAttribute('aria-pressed'), getComputedStyle(at.querySelector('img')!).outlineStyle]; })).toEqual(['Ogre', 'true', 'solid']);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});
it('Your picture: a failed save keeps the old figure, says so, and moves nothing. A tap on the chosen figure only closes', async () => {
  const page = await open('figure');
  try {
    await poll(() => title(page).textContent()).toBe('Your picture');
    await fail(page, 'saveFigure:queen', 'network');
    const queen = sheet(page).getByRole('button', { name: 'Queen', exact: true }), before = await queen.boundingBox();
    await queen.click();
    await poll(() => sheet(page).locator('.people-status').textContent()).toBe('Not saved. Try again.');
    expect(await chosen(page)).toEqual(['Frost King']);
    expect(await queen.boundingBox()).toEqual(before);
    await sheet(page).getByRole('button', { name: 'Frost King', exact: true }).click();
    await poll(() => sheet(page).count()).toBe(0);
    expect((await calls(page)).filter(call => call.startsWith('saveFigure'))).toEqual(['saveFigure:queen']);
  } finally { await page.close(); }
});
it('Your picture on the smallest phone: each figure is a full touch target, nothing goes past the edge, and a player who never chose sees the figure of the name', async () => {
  const page = await open('figure-new', '', { width: 320, height: 568 });
  try {
    await poll(() => title(page).textContent()).toBe('Your picture');
    expect(await chosen(page)).toEqual(['Ogre']);
    const boxes = await sheet(page).locator('.people-figures > button').evaluateAll(all => all.map(one => { const box = one.getBoundingClientRect(); return [box.width, box.height, box.left, box.right, box.bottom]; }));
    for (const [width, height, left, right, bottom] of boxes) { expect(Math.min(width, height)).toBeGreaterThanOrEqual(44); expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(320); expect(bottom).toBeLessThanOrEqual(568); }
  } finally { await page.close(); }
});

it('the service landing retries its read', async () => {
  const page = await open('landing-service');
  try {
    await page.getByRole('button', { name: 'Try again' }).click();
    await poll(() => page.locator('.people-landing h2').textContent()).toBe('jo-m invites you to a game');
    expect((await calls(page)).filter(c => c === 'preview')).toHaveLength(2);
  } finally { await page.close(); }
});

it('a friend invite keeps its sign-in intent through an online service failure and retry', async () => {
  const page = await open('landing-plain');
  try {
    await fail(page, 'ways', 'network');
    await fail(page, 'ways', 'network');
    await page.getByRole('button', { name: 'Sign in to join' }).click();
    await poll(() => title(page).textContent()).toBe('Sign-in does not work now');
    const body = sheet(page).locator('.people-sheet-body');
    expect(await body.locator('p').textContent()).toBe('Try again in a few minutes.');
    expect(await body.locator('.kd-button').allTextContents()).toEqual(['Try again', 'Play Bot']);
    expect(await body.locator('.kd-button[data-kind="main"]').allTextContents()).toEqual(['Try again']);
    expect(await body.locator('.kd-button[data-kind="quiet"]').allTextContents()).toEqual(['Play Bot']);
    await press(page, 'Try again');
    await poll(() => title(page).textContent()).toBe("Sign in to join your friend's game");
    await press(page, 'Continue with Google');
    await poll(() => title(page).textContent()).toBe('You play as');
    await poll(() => sheet(page).getByRole('button', { name: /^Play as / }).getAttribute('aria-busy')).toBe('false');
    await sheet(page).getByRole('button', { name: /^Play as / }).click();
    await poll(() => page.locator('h1').textContent()).toBe('Joined');
    expect((await calls(page)).filter(call => call === 'join')).toHaveLength(1);
  } finally { await page.close(); }
});

it('waits for a provider return without opening a second sign-in sheet on the invite', async () => {
  const page = await open('landing-plain');
  try {
    // The browser can stay on this page while it opens the provider.
    await page.evaluate(() => { (window as any).peopleDemo.host.start = async () => 'redirecting'; });
    await page.getByRole('button', { name: 'Sign in to join' }).click();
    await press(page, 'Continue with Google');
    expect((await calls(page)).filter(call => call === 'ways')).toHaveLength(1);
    expect(await sheet(page).getByRole('button', { name: 'Opening Google…' }).getAttribute('aria-busy')).toBe('true');
    expect(await calls(page)).not.toContain('join');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    expect(await sheet(page).getByRole('button', { name: 'Continue with Google' }).getAttribute('aria-busy')).toBe('false');
    expect((await calls(page)).filter(call => call === 'ways')).toHaveLength(1);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
});

it.each(['host', 'browser'])('an offline friend invite (%s) puts Bot first', async source => {
  const page = await open('landing-plain');
  try {
    await page.evaluate(source => {
      const host = (window as any).peopleDemo.host;
      host.online = () => source !== 'host';
      if (source === 'browser') Object.defineProperty(navigator, 'onLine', { value: false });
      host.ways = async () => { throw new TypeError('Failed to fetch'); };
    }, source);
    await page.getByRole('button', { name: 'Sign in to join' }).click();
    await poll(() => title(page).textContent()).toBe('Sign-in does not work now');
    const body = sheet(page).locator('.people-sheet-body');
    expect(await body.locator('p').textContent()).toBe('No connection. Your games on this device still work.');
    expect(await body.locator('.kd-button').allTextContents()).toEqual(['Play Bot', 'Try again']);
    expect(await body.locator('.kd-button[data-kind="main"]').allTextContents()).toEqual(['Play Bot']);
    expect(await body.locator('.kd-button[data-kind="quiet"]').allTextContents()).toEqual(['Try again']);
  } finally { await page.close(); }
});

it('an older name search cannot replace a newer result', async () => {
  const page = await open('by-name');
  try {
    await page.evaluate(() => { (window as any).peopleDemo.host.find = async (text: string) => { await new Promise(r => setTimeout(r, text === 'da' ? 900 : 20)); return [{ handle: text, icon: null }]; }; });
    await sheet(page).getByLabel('Friend’s name').fill('da');
    await page.clock.fastForward(350);
    await sheet(page).getByLabel('Friend’s name').fill('no');
    await poll(() => sheet(page).locator('.people-row strong').allTextContents()).toEqual(['no']);
    await page.clock.fastForward(1000);
    expect(await sheet(page).locator('.people-row strong').allTextContents()).toEqual(['no']);
  } finally { await page.close(); }
});

it.each([['HANDLE_NEEDED', 409, 'You play as'], ['UNAUTHENTICATED', 401, "Sign in to join jo-m's game"], ['RATE_LIMITED', 429, '']])('Join handles %s', async (code, status, heading) => {
  const page = await open('landing-valid');
  try {
    await poll(() => page.locator('.people-landing h2').textContent()).toBe('jo-m invites you to a game');
    await fail(page, 'join', { code, status });
    await page.getByRole('button', { name: 'Join game' }).click();
    if (heading) await poll(() => title(page).textContent()).toBe(heading);
    else await poll(() => page.locator('.people-status').textContent()).toBe('Too many tries. Try again later.');
  } finally { await page.close(); }
});

it('The link landing states: your own link, a game limit, a refused invite, a broken link and no service', async () => {
  const cases: [string, string, string][] = [
    ['landing-own', 'This is your invite', 'Send the link again'],
    ['landing-blocked', 'This link does not open a game', 'Play Bot'],
    ['landing-bad', 'This link does not open a game', 'Play Bot'],
    ['landing-ended', 'This invite has ended', 'Play Bot'],
  ];
  for (const [state, heading, main] of cases) {
    const page = await open(state);
    try {
      await poll(() => page.locator('.people-landing h2').textContent(), { message: state }).toBe(heading);
      expect(await page.locator('.people-landing .kd-button[data-kind="main"]').allTextContents(), state).toEqual([main]);
    } finally { await page.close(); }
  }
  const limit = await open('landing-limit');
  try {
    await limit.getByRole('button', { name: 'Join game' }).click();
    await poll(() => limit.locator('.people-landing h2').textContent()).toBe('You have 5 games with jo-m');
    expect(await limit.locator('.people-landing .kd-button[data-kind="main"]').allTextContents()).toEqual(['Open your games']);
  } finally { await limit.close(); }
  const service = await open('landing-service');
  try {
    await poll(() => service.locator('.people-landing [role="status"]').textContent()).toBe('The game service does not answer. Your games are safe. Try again in a few minutes.');
  } finally { await service.close(); }
});

it('The guest landing: Join as guest with the switch on and no account; as on main with the switch off, signed in or with no guest path', async () => {
  const page = await open('landing-guest');
  try {
    await poll(() => page.locator('.people-landing').getAttribute('data-guest')).toBe('on');
    expect(await page.locator('.people-landing .kd-button[data-kind="main"]').allTextContents()).toEqual(['Join as guest']);
    expect(await page.locator('.people-landing .people-guest-line').textContent()).toBe('No account needed. Play in this browser.');
    expect(await page.locator('.people-landing').textContent()).not.toContain('Sign in to see who invited you');
    expect(await page.locator('.people-landing').textContent()).toContain('Chess with new pieces. Checkmate wins.');
    expect(await page.locator('.people-landing').textContent()).not.toContain('Sign in to see');
    expect(await page.locator('.people-landing [data-guest="sign-in"]').textContent()).toBe('Sign in instead');
    expect(await page.getByRole('button', { name: 'Join game' }).count()).toBe(0);
    await page.locator('[data-guest="play"]').click();
    await poll(() => page.locator('h1').textContent()).toBe('Joined as a guest');
    expect((await calls(page)).filter(name => name === 'guestJoin' || name === 'join')).toEqual(['guestJoin']);
    expect(page.errors).toEqual([]);
  } finally { await page.close(); }
  const signIn = await open('landing-guest');
  try {
    await signIn.locator('[data-guest="sign-in"]').click();
    await poll(() => title(signIn).textContent()).toBe("Sign in to join your friend's game");
  } finally { await signIn.close(); }
  // Switch off, signed in, or no guest path (the iOS app): the main page, with no switch read for an account.
  for (const [state, heading] of [['landing-guest-off', 'A friend invites you to a game'], ['landing-guest-signed-in', 'jo-m invites you to a game'], ['landing-plain', 'A friend invites you to a game']] as const) {
    const plain = await open(state);
    try {
      await poll(() => plain.locator('.people-landing h2').textContent(), { message: state }).toBe(heading);
      expect(await plain.locator('.people-landing .kd-button[data-kind="main"]').allTextContents(), state).toEqual([state === 'landing-guest-signed-in' ? 'Join game' : 'Sign in to join']);
      expect(await plain.locator('.people-landing').getAttribute('data-guest'), state).toBeNull();
      expect(await plain.locator('.people-guest-line').count(), state).toBe(0);
      if (state !== 'landing-guest-signed-in') expect(await plain.locator('.people-landing').textContent(), state).toContain('Chess with new pieces. Checkmate wins. Sign in to see who invites you.');
      if (state !== 'landing-guest-off') expect((await calls(plain)).includes('guestEnabled'), state).toBe(false);
    } finally { await plain.close(); }
  }
  // A dead link: the present ended line, with one button that starts a Bot game.
  const ended = await open('landing-guest-ended');
  try {
    await ended.locator('[data-guest="play"]').click();
    await poll(() => ended.locator('.people-landing h2').textContent()).toBe('This invite has ended');
    expect(await ended.locator('.people-landing').innerText()).toContain('It was used, cancelled or too old. Ask for a new one.');
    expect(await ended.locator('.people-landing .kd-button').allTextContents()).toEqual(['Play Bot', 'Home']);
    expect(await ended.locator('.people-landing').innerText()).toContain('Do you play this game already? Open the link in the browser where you joined.');
    await ended.getByRole('button', { name: 'Play Bot' }).click();
    expect(await calls(ended)).toContain('playBot');
  } finally { await ended.close(); }
});

it('The guest landing: a friend who finds guest seats closed reads why the page now asks for an account', async () => {
  // The operator closed guest seats while this page was open.
  for (const state of ['landing-guest-closed']) {
    const page = await open(state);
    try {
      await page.locator('[data-guest="play"]').click();
      await poll(() => page.locator('.people-landing .kd-button[data-kind="main"]').allTextContents(), { message: state }).toEqual(['Sign in to join']);
      expect(await page.locator('.people-landing [role="status"]').textContent(), state).toBe('This game needs an account. Sign in to join.');
      expect(await page.locator('.people-landing').innerText(), state).not.toContain('No account needed');
    } finally { await page.close(); }
  }
});

it('Recovery: another account asks one check before the sign-out; a gone game goes back to Play', async () => {
  const page = await open('account');
  try {
    expect(await page.locator('.people-recovery').innerText()).toContain('You are signed in as alex. Sign in with the account that plays this game.');
    await page.getByRole('button', { name: 'Switch account' }).click();
    const check = page.locator('dialog.kd-dialog[open]');
    expect(await check.innerText()).toContain('We sign out alex on this device. Then you sign in with the other account.');
    await check.getByRole('button', { name: 'Switch account', exact: true }).click();
    await poll(() => toasts(page)).toEqual(['Signed out. The sign-in sheet opens here.']);
  } finally { await page.close(); }
  const gone = await open('gone');
  try {
    await gone.getByRole('button', { name: 'Home' }).click();
    expect(await calls(gone)).toContain('toPlay');
  } finally { await gone.close(); }
});

it('Sign in again sends the kept turn; the sign-in sheet says why the last sign-in did not finish; "Try again" reads the game again', async () => {
  const again = await open('again');
  try {
    await poll(() => title(again).textContent()).toBe('Sign in again');
    await sheet(again).getByText('Sign in to open your game. An unsent turn stays on this device.').waitFor();
    await press(again, 'Continue with Google');
    await poll(() => toasts(again)).toEqual(['Signed in. Turn sent.']);
    expect(await sheet(again).count()).toBe(0);
    expect(await calls(again)).toContain('start:google');
    expect(again.errors).toEqual([]);
  } finally { await again.close(); }
  for (const [state, line] of [['sign-in-retry', 'Sign-in did not finish. Try again.'], ['sign-in-expired', 'Sign-in took too long. Try again.']]) {
    const page = await open(state);
    try {
      await poll(() => sheet(page).locator('.people-status').textContent()).toBe(line);
      await poll(() => sheet(page).locator('.people-ways .kd-button').count()).toBe(4);
    } finally { await page.close(); }
  }
  const down = await open('down');
  try {
    await poll(() => down.locator('.people-recovery p').textContent()).toBe('The game service does not answer. Your games are safe. Try again in a few minutes.');
    await down.getByRole('button', { name: 'Try again' }).click();
    await poll(() => toasts(down)).toEqual(['The game reads again.']);
    expect(down.errors).toEqual([]);
  } finally { await down.close(); }
});

it('fits a small phone: no side scroll, controls 44 px or more, no text below 14 px, the main action in view', async () => {
  for (const state of ['person', 'sign-in', 'name', 'landing-valid']) {
    const page = await open(state, '', { width: 320, height: 568 });
    try {
      await page.clock.fastForward(800);
      const facts = await page.evaluate(() => {
        const scope = document.querySelector('dialog.people-sheet') ?? document.querySelector('.people-landing')!;
        const controls = [...scope.querySelectorAll<HTMLElement>('button, input, a')].filter(e => e.offsetParent);
        const small = controls.map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44);
        const texts = [...scope.querySelectorAll<HTMLElement>('*')].filter(e => e.offsetParent && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14);
        // The main action is whole in the visible part of the sheet body (a long sheet scrolls under it), or of the page.
        const main = scope.querySelector('.kd-button[data-kind="main"]')?.getBoundingClientRect();
        const view = (scope.querySelector('.people-sheet-body') ?? document.documentElement).getBoundingClientRect();
        const mainInView = !main || main.top >= view.top - 1 && main.bottom <= Math.min(view.bottom, innerHeight) + 1;
        return { side: document.documentElement.scrollWidth > innerWidth, wide: scope.scrollWidth > scope.clientWidth + 1, small: small.length, texts: texts.map(e => e.textContent), mainInView };
      });
      expect(facts, state).toEqual({ side: false, wide: false, small: 0, texts: [], mainInView: true });
      expect(page.errors, state).toEqual([]);
    } finally { await page.close(); }
  }
});

it('keeps the content out of the safe areas; on a phone on the side the landing column keeps its 30rem', async () => {
  const upright = { top: 59, right: 0, bottom: 34, left: 0 }, side = { top: 0, right: 59, bottom: 21, left: 59 };
  for (const [state, size, safe] of [['person', { width: 390, height: 844 }, upright], ['account', { width: 390, height: 844 }, upright], ['gone', { width: 390, height: 844 }, upright], ['down', { width: 390, height: 844 }, upright], ['landing-valid', { width: 390, height: 844 }, upright], ['landing-valid', { width: 844, height: 390 }, side]] as const) {
    const page = await open(state, '', size);
    try {
      await page.clock.fastForward(800);
      const room = await page.evaluate(safe => {
        for (const [edge, px] of Object.entries(safe)) document.documentElement.style.setProperty(`--safe-${edge}`, `${px}px`);
        const element = document.querySelector<HTMLElement>('.people-sheet-panel, .people-landing, .people-recovery')!;
        // From each screen edge to the content box; a page that scrolls meets the screen's foot at its end.
        const s = getComputedStyle(element), r = element.getBoundingClientRect(), end = Math.max(innerHeight, document.scrollingElement!.scrollHeight) - scrollY;
        const left = r.left + parseFloat(s.paddingLeft), right = innerWidth - r.right + parseFloat(s.paddingRight);
        return { top: r.top + parseFloat(s.paddingTop), right, bottom: end - r.bottom + parseFloat(s.paddingBottom), left, width: innerWidth - left - right };
      }, safe);
      for (const edge of ['top', 'right', 'bottom', 'left'] as const) expect(room[edge], `${state} ${size.width}x${size.height} ${edge}`).toBeGreaterThanOrEqual(safe[edge]);
      if (size.width > size.height) expect(room.width, `${state} column`).toBeGreaterThanOrEqual(479);
      expect(page.errors, state).toEqual([]);
    } finally { await page.close(); }
  }
});
