import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type Page as Tab } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { setPuzzles } from '../../../puzzles/daily';
import { solutionTurns } from '../../../puzzles/play';

/** The clip shows the painted board of the match, so the whole trial of the new look is on. */
const TRIAL = 'land=on&pixels=one&boards=lower&bar=sword&painted=1';
/** The third puzzle of a set: two turns of the player, with one reply. */
const SET = 27, TURNS = solutionTurns(setPuzzles(SET)[2]), squares = (lan: string) => [...lan.matchAll(/[a-h][1-8]/g)].map(([name]) => name.charCodeAt(0) - 97 + 8 * (Number(name[1]) - 1));

// All five journeys share one local server and browser. Each gets its own page and time budget.
let server: ViteDevServer, browser: Browser, at: string;
beforeAll(async () => {
  server = await createServer({ envDir: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  await server.listen();
  at = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/next.html`;
  browser = await chromium.launch({ args: ['--mute-audio'] });
}, 60_000);
afterAll(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
}, 60_000);

const solve = async (query: string, video = true, wide = 718, tall = 937, dots = 2) => {
  const tab = await browser.newPage({ viewport: { width: wide, height: tall }, deviceScaleFactor: dots, reducedMotion: 'reduce' }), faults: string[] = []; tab.setDefaultTimeout(60_000); tab.on('pageerror', error => faults.push(error.message));
  await tab.addInitScript(video => {
    for (const [key, value] of [['kingdown.board-style', 'pixel'], ['kingdown.solo-launch-seen', '1'], ['kingdown.three-seals.v1', '2']]) localStorage.setItem(key, value);
    if (!video) Reflect.deleteProperty(window, 'VideoEncoder'); Object.defineProperty(navigator, 'share', { value: undefined });
    const files: Blob[] = [], own = URL.createObjectURL; Object.assign(window, { files }); URL.createObjectURL = (blob: Blob) => { files.push(blob); return own.call(URL, blob); };
  }, video);
  await tab.goto(`${at}?${query}&daily=1&set=${SET}&puzzle=3`);
  const needsLand = query === TRIAL && (wide === 718 || dots === 3);
  for (const { solver, lans } of TURNS) {
    if (!solver) continue;
    // Daily rebuilds the grid after the reply. It ignores taps while the board is dark.
    await tab.waitForFunction(needsLand => {
      const game = document.querySelector<HTMLElement>('.play-game');
      return game?.dataset.puzzle === 'daily' && game.dataset.state === 'ready' && (!needsLand || game.dataset.land)
        && game.querySelector('.play-grid:not([inert])')?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    }, needsLand);
    for (const square of lans.flatMap(squares)) await tab.locator(`.play-grid [data-square="${square}"]`).click({ force: true });
    await tab.locator('.play-game[data-state=draft]').waitFor();
    await tab.getByRole('button', { name: /^(End turn|Checkmate)/ }).click();
  }
  return { tab, faults };
};
const clips = (tab: Tab) => tab.locator('.shelf-clip').count(), focus = (tab: Tab) => tab.evaluate(() => (document.activeElement as HTMLElement).dataset.key);
/** The films among the files that the page made, by their first bytes. */
const files = (tab: Tab) => tab.evaluate(() => Promise.all((window as unknown as { files: Blob[] }).files.map(async file => { const head = new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()).slice(0, 8)); return head.endsWith('ftyp') ? 'mp4' : head.slice(0, 6); })).then(kinds => kinds.filter(kind => kind === 'mp4' || kind.startsWith('GIF'))));

test.each([true, false])('Share makes one Daily clip and each exit restores focus (video support %s)', async video => {
  const { tab, faults } = await solve(TRIAL, video), key = tab.locator('.look-page [data-key=share]'), share = tab.locator('.shelf-clip-share'); await key.waitFor(); expect(await clips(tab)).toBe(0);
  await tab.waitForTimeout(600); await key.press('Enter'); await tab.locator('.shelf-clip').waitFor(); expect(await tab.locator('.shelf-clip').textContent()).not.toMatch(/answer/i); // it shows a wrong move, and no word
  expect(await tab.getByRole('dialog', { name: 'Daily puzzle' }).getByRole('heading').textContent()).toBe('Daily puzzle');
  expect(await share.getAttribute('aria-disabled')).toBe('true');
  await tab.waitForFunction(() => document.querySelector('.shelf-clip-share')?.ariaDisabled !== 'true'); expect(await share.textContent()).toBe('Save'); await share.press('Enter'); await tab.waitForFunction(() => document.querySelector('.shelf-clip-share')?.textContent === 'Saved');
  const made = await files(tab); expect(made).toHaveLength(1); expect(video ? ['mp4', 'GIF89a'] : ['GIF89a']).toContain(made[0]);
  await tab.keyboard.press('Escape'); await tab.locator('.shelf-clip').waitFor({ state: 'detached' }); expect(await focus(tab)).toBe('share');
  if (video) for (const out of [() => tab.goBack(), () => tab.locator('.shelf-clip-shut').click()]) { await tab.waitForTimeout(600); await key.click(); await tab.locator('.shelf-clip').waitFor(); await tab.waitForTimeout(600); await out(); await tab.locator('.shelf-clip').waitFor({ state: 'detached' }); expect(await focus(tab)).toBe('share'); }
  expect(faults).toEqual([]); await tab.close();
}, 150_000);

test('The phone clip fits the screen and closes to Share', async () => {
  const small = await solve(TRIAL, true, 390, 844, 3), press = small.tab.locator('.look-page [data-key=share]'); await press.waitFor(); await small.tab.waitForTimeout(600); await press.click(); await small.tab.locator('.shelf-clip').waitFor(); await small.tab.waitForFunction(() => document.querySelector('.shelf-clip-share')?.ariaDisabled !== 'true');
  expect(await small.tab.evaluate(() => { const art = document.querySelector<HTMLCanvasElement>('.shelf-clip-art')!, { width, height } = art.getBoundingClientRect(); return [art.width, art.height, width, height]; })).toEqual([585, 1266, 390, 844]);
  expect(await small.tab.evaluate(() => [...document.querySelectorAll('.shelf-clip > button')].every(one => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= 390 && bottom <= 844 && right - left >= 44 && bottom - top >= 44; }))).toBe(true);
  await small.tab.locator('.shelf-clip-shut').click(); await small.tab.locator('.shelf-clip').waitFor({ state: 'detached' }); expect(await focus(small.tab)).toBe('share'); expect(small.faults).toEqual([]); await small.tab.close();
}, 120_000);

test.each([[718, 937], [390, 844]])('The plain Daily shares the picture without a clip at %i by %i', async (wide, tall) => {
  const query = 'look=before&bar=plain';
  const { tab, faults } = await solve(query, true, wide, tall);
  const plain = tab.getByRole('button', { name: 'Share result' });
  await plain.waitFor({ timeout: 15_000 }).catch(error => {
    throw new Error(`Plain Daily ${wide}x${tall}: ${faults.join(', ')}. ${error.message}`);
  });
  await tab.waitForTimeout(600); await plain.click(); await tab.waitForTimeout(1500);
  expect([await clips(tab), await files(tab)]).toEqual([0, []]);
  expect(faults).toEqual([]); await tab.close();
}, 90_000);
