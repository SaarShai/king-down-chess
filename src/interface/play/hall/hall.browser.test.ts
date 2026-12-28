import type { AddressInfo } from 'node:net';
import { chromium, type Page as Tab } from 'playwright';
import { createServer } from 'vite';
import { expect, test } from 'vitest';

/** A match that an earlier version kept: Home offers it on the page of the games. */
const KEPT = JSON.stringify({ back: '', fen: '7k/1R6/8/8/7p/6p1/1P4PP/R5K1 w - - 0 20', moves: [], white: 'human', black: 'ai', coords: true, link: null, daily: null, resigned: null, skill: 'beginner', sound: true, pace: 'normal', rules: { kings: [null, null], hands: [[], []] } });

const SEEN = () => { for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.game-type', 'powers']]) localStorage.setItem(key, value); };
/** The painted pages stand when their pictures come within 1.5 s (render/decoration.ts); later ones give the plain page, on purpose. So a test of the painted pages has their pictures first, through the page's own store, and how fast the machine is decides nothing. The second test has the late ones. */
const bringAll = (tab: Tab) => tab.evaluate(`import('/src/interface/play/page/frame.ts').then(async ({ bring }) => {
  const at = '/ui/lands/', match = at + 'match/';
  for (const king of ['earth', 'sky', 'flame', 'frost', 'spirit', 'shadow']) await bring({ scene: at + 'halls/' + king + '.webp', pictures: [at + 'halls/' + king + '-more.webp', ...['vs-' + king, 'you-' + king, 'you-' + king + '-box', 'pick-' + king, 'pick-' + king + '-second', 'arch', 'signs', 'parts'].map(name => match + name + '.webp')] });
})`);

test('there is one Home: the X, Escape and Back leave Before Play for the hall in one step, with the new name on the stone', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      const page = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(60_000);
      await page.addInitScript(SEEN);
      await page.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?home=hall&games=6&tried=1`);
      const home = page.locator('.play-home'), stone = home.locator('[data-stone=line]');
      const inHall = async (name: string) => { await stone.waitFor(); expect(await home.getAttribute('data-page')).toBeNull(); expect(await stone.textContent()).toBe(`Win the ${name}’s crown`); expect(await stone.evaluate(node => node === document.activeElement)).toBe(true); };
      // "Before Play" stands over the hall. The halls of the rivals are one step further, and every choice counts at once.
      const before = page.locator('dialog.look-page'), key = (name: string) => before.locator(`[data-key="${name}"]`), title = (name: string) => before.getByRole('heading', { name, level: 1 }).waitFor(), hub = () => key('play').waitFor();
      expect(await stone.textContent()).toBe('Win the Earth King’s crown'); await bringAll(page);
      const ways: [string, () => Promise<unknown>][] = [['Sky King', () => key('close').click()], ['Flame King', () => page.keyboard.press('Escape')], ['Frost King', () => page.goBack()]];
      for (const [king, out] of ways) {
        await stone.click(); await hub(); await key('rival').click(); await key('next').waitFor(); await key('next').click(); await title(king);
        await before.getByRole('button', { name: 'Done' }).click(); await hub(); expect(await key('rival').getAttribute('aria-label')).toContain(king); await out(); await before.waitFor({ state: 'detached' }); await inHall(king);
      }
      // Two steps in, Back and Escape each take one step out. A king is taken when he is chosen, also with the X; his power goes back at once.
      await stone.click(); await hub(); await key('own').click(); await key('king-Frost').click(); await title('Frost King'); await key('close').click(); await hub(); expect(await key('own').textContent()).toBe('Frost King');
      await key('own').click(); await title('Frost King'); await key('power-IceWall').click(); await hub(); expect(await key('own').textContent()).toBe('Frost King'); expect(await key('own-power').textContent()).toBe('Ice Wall');
      await key('cards').click(); await expect.poll(() => key('cards').getAttribute('aria-checked')).toBe('true'); expect(await key('powers').getAttribute('aria-checked')).toBe('true');
      // Both times may stand at once.
      await key('clock').click(); const turn = before.getByRole('slider', { name: 'Each turn' }), match = before.getByRole('slider', { name: 'Whole match' }); await turn.press('End'); await match.press('ArrowRight'); expect(await turn.getAttribute('aria-valuenow')).toBe('2'); expect(await match.getAttribute('aria-valuenow')).toBe('1');
      await page.goBack(); await hub(); expect(await page.evaluate(() => { const { speed, whole } = JSON.parse(localStorage.getItem('kingdown.game-options')!); return [speed, whole]; })).toEqual(['turn30', 'fast']); await page.keyboard.press('Escape'); await before.waitFor({ state: 'detached' }); await stone.waitFor();
      // The page of the games that wait: the X, Escape and Back go to the hall too, also from the next match that opens on it. Back never leaves the game.
      await page.evaluate(save => localStorage.setItem('kingdown.save.kept', save), KEPT); await page.reload(); await stone.waitFor(); expect(await stone.textContent()).toBe('Your games');
      const games = async () => { await stone.click(); await home.locator('.home-change').waitFor(); expect(await home.getAttribute('data-page')).toBe('games'); }, back = async () => { await stone.waitFor(); expect(await home.getAttribute('data-page')).toBeNull(); expect(await stone.textContent()).toBe('Your games'); };
      for (const out of [() => home.getByRole('button', { name: 'Back to Home' }).click(), () => page.keyboard.press('Escape'), () => page.goBack()]) { await games(); await out(); await back(); await games(); await home.locator('.home-change').click(); await home.locator('[data-foot]').waitFor(); await out(); await back(); }
      // The king whom you beat on an earlier day asks for a rematch. His stone puts him opposite, also when the next king stands there.
      await page.evaluate(() => {
        localStorage.removeItem('kingdown.save.kept');
        localStorage.setItem('kingdown.crowns', JSON.stringify({ won: [{ king: 'Shadow', power: 'DeathTouch', at: 1 }] }));
        localStorage.setItem('kingdown.rivals', JSON.stringify({ scores: { 'Shadow King': { you: 1, king: 0, draws: 0 } }, last: { at: 1, name: 'Shadow King', end: 'win' } }));
      });
      await page.reload(); await stone.waitFor(); expect(await stone.textContent()).toBe('The Shadow King wants a rematch.');
      await stone.click(); await hub(); expect(await key('rival').getAttribute('aria-label')).toContain('Shadow King');
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 180_000);

test('late pictures: a step taken before them keeps Before Play with its Play, and the plain page offers every rival', async () => {
  const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    await server.listen(); const at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html?home=hall&games=6&tried=1`, browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
      /** The hall, and a gate: from `hold` until `let` no picture of the pages arrives. */
      const open = async () => {
        const page = await browser.newPage({ viewport: { width: 718, height: 937 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }); page.setDefaultTimeout(60_000); await page.addInitScript(SEEN);
        const before = page.locator('dialog.look-page'), key = (name: string) => before.locator(`[data-key="${name}"]`), stone = page.locator('.play-home [data-stone=line]'); let free = () => {};
        const hold = async () => { const gate = new Promise<void>(done => { free = done; }); await page.route(/\/ui\/lands\/.*\.webp/, async route => { await gate; await route.continue(); }); };
        return { page, before, key, stone, hold, let: () => free() };
      };
      // The player asks for the next king and leaves at once. His pictures come after that: he is the rival now, and Before Play still stands. (The limit of 1.5 s is longer here, so that a slow machine meets the same case.)
      for (const own of [false, true]) {
        const one = await open(), { page, before, key } = one;
        await page.addInitScript(() => { const real = window.setTimeout; window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => real(run, ms === 1500 ? 50_000 : ms, ...rest)) as typeof window.setTimeout; });
        await page.goto(at); await one.stone.click(); await key('play').waitFor(); await key(own ? 'own' : 'rival').click(); await key(own ? 'king-Frost' : 'next').waitFor();
        const asked = page.waitForRequest(/\/match\/vs-|\/match\/you-/); await one.hold(); await key(own ? 'king-Frost' : 'next').click(); if (own) await key('close').click(); else await before.getByRole('button', { name: 'Done' }).click(); await key('play').waitFor();
        one.let(); await asked; await before.getByRole('button', { name: new RegExp(own ? 'Frost King' : 'Sky King') }).first().waitFor();
        expect(await key('play').count()).toBe(1); expect(await before.getByRole('heading', { level: 1 }).count()).toBe(0); expect(await key(own ? 'own' : 'rival').getAttribute('aria-label')).toContain(own ? 'Frost King' : 'Sky King'); await page.close();
      }
      // Pictures that do not come in time: the plain page has every rival and every level, and what is chosen there stands in the hall.
      const { page, key, stone, hold } = await open(); await page.goto(at); await stone.click(); await key('play').waitFor(); await hold(); await key('rival').click();
      const plain = page.locator('.play-home[data-page=match]'); await plain.waitFor();
      for (const name of ['Frost King', 'Flame King', 'Earth King', 'Spirit King', 'Shadow King', 'Friendly', 'Focused', 'Fierce', 'Sky King']) await plain.getByRole('button', { name, exact: true }).or(plain.getByRole('radio', { name, exact: true })).click();
      await plain.getByRole('button', { name: 'Done', exact: true }).click(); await stone.waitFor(); expect(await stone.textContent()).toBe('Win the Sky King’s crown'); await page.close();
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 180_000);
