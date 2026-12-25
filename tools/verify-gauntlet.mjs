// The Solo Gauntlet in the built game page (src/interface/gauntlet/controller.ts and its seams in main.ts).
// It starts its own `vite preview` of dist/ on a free loopback port and stops it at the end.
//   1. The default page (/) at 375x667, 390x844 and 1280x800: no Gauntlet node, chunk or storage key, no error.
//   2. ?daily=<the current UTC day>&gauntletTest=1: the Start folio, the Boss Dossier, a real move on the board, the HUD with no
//      overlap on the opponent strip, no write of the saved game (also after a Settings change), a reload that restores
//      the battle, the Spoils Draft, five battles, the Chronicle and the 1200x630 share PNG.
// The QA hook exists only in a test-pages build. Usage: npm run check:browser gauntlet, or
// KINGDOWN_TEST_PAGES=1 npm run build && node tools/verify-gauntlet.mjs [--out <folder>] [--budget <seconds, default 60>]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out'), budgetAt = process.argv.indexOf('--budget');
// The time budget of the desktop run in seconds (a loaded machine is slower).
const budget = budgetAt > 0 ? Number(process.argv[budgetAt + 1]) : 60;
const out = resolve(outAt > 0 ? process.argv[outAt + 1] : process.env.PLAYABLE_OUT || join(repo, 'dist-gauntlet-shots'));
mkdirSync(out, { recursive: true });
if (!existsSync(join(repo, 'dist/next.html'))) throw new Error('dist/next.html is missing: run npm run build first');

// The current UTC day: a Daily begins only on its own day (an old day opens Practice).
const DAY = new Date().toISOString().slice(0, 10);
const LINK = `/?daily=${DAY}&gauntletTest=1`;
const VIEWPORTS = { phone375: { width: 375, height: 667 }, phone390: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const SAVE_KEYS = ['kingdown.save', 'kingdown.arrange', 'kingdown.side', 'kingdown.game-options', 'kingdown.game-type'];

const freePort = () => new Promise((done, fail) => {
  const probe = createServer().once('error', fail);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
});
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const server = spawn(join(repo, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });

const errors = [];
const results = [];
const note = line => { results.push(line); console.log(`ok  ${line}`); };
let browser;
const started = performance.now();

/** A context that records each storage write (key only) and keeps every console error and page error. */
async function open(viewport, { noShare = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript(({ noShare }) => {
    localStorage.setItem('kingdown.solo-launch-seen', '1');
    window.__writes = [];
    const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, value) { window.__writes.push({ key, local: this === localStorage, size: String(value).length }); return set.call(this, key, value); };
    Storage.prototype.removeItem = function (key) { window.__writes.push({ key, local: this === localStorage, removed: true }); return remove.call(this, key); };
    // A desktop with no system share sheet: the share downloads the PNG and copies the text.
    if (noShare) { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); }
  }, { noShare });
  const page = await context.newPage();
  page.on('console', message => { if (message.type() === 'error') errors.push(`${viewport.width}: console: ${message.text()}`); });
  page.on('pageerror', error => errors.push(`${viewport.width}: page: ${error.message}`));
  return { context, page };
}
const writes = page => page.evaluate(() => window.__writes);
/** A screenshot after the fonts and the images of the Gauntlet screens and the game screen have loaded. */
const shot = async (page, name) => {
  await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.querySelectorAll('[class*="kd-gauntlet"] img, .play-game img')].every(img => img.complete), null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, name) }); note(`shot ${name}`);
};
const gameReady = page => page.waitForFunction(() => document.body.dataset.page === 'game' && document.querySelector('.play-game')?.dataset.state === 'ready'
  && document.querySelector('.play-board-host')?.style.visibility !== 'hidden', null, { timeout: 30_000 });
const square = (page, name) => page.locator(`.play-square[aria-label^="${name} "]`);
const boardLabels = page => page.$$eval('.play-square', cells => cells.map(cell => cell.getAttribute('aria-label')));
const runState = page => page.evaluate(() => window.__kdGauntletTest?.state() ?? null);
const finishBattle = (page, outcome) => page.evaluate(outcome => window.__kdGauntletTest.finishBattle(outcome), outcome);

/** The strip and the opponent strip share no pixel. */
async function noHudOverlap(page) {
  const [hud, opp] = await Promise.all(['.kd-gauntlet-hud', '.play-opp'].map(selector => page.locator(selector).boundingBox()));
  assert.ok(hud && opp, 'the HUD and the opponent strip show');
  const overlap = Math.max(0, Math.min(hud.x + hud.width, opp.x + opp.width) - Math.max(hud.x, opp.x)) * Math.max(0, Math.min(hud.y + hud.height, opp.y + opp.height) - Math.max(hud.y, opp.y));
  assert.equal(overlap, 0, `the HUD (${JSON.stringify(hud)}) covers the opponent strip (${JSON.stringify(opp)})`);
  assert.equal(Math.round(hud.height), 32, 'the HUD is 32 px tall');
  return { hud, opp };
}
const saveWrites = async page => (await writes(page)).filter(w => SAVE_KEYS.includes(w.key));

/** Begin Daily, Fight, and one real pawn move with End turn; the bot replies. */
async function beginAndMove(page) {
  await page.getByRole('button', { name: 'Begin Daily', exact: true }).click();
  await page.locator('.kd-gauntlet-intro').waitFor();
  await page.getByRole('button', { name: 'Fight', exact: true }).click();
  await gameReady(page);
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await page.getByRole('button', { name: 'End turn' }).click();
  await gameReady(page);
  const state = await runState(page);
  assert.ok(state.activeMoves.length >= 2 && state.activeMoves[0] === 'e2-e4', `the run keeps the moves: ${state.activeMoves}`);
}

try {
  browser = await chromium.launch();
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${origin}/`)).ok) break; } catch { /* not yet */ }
    if (i > 100) throw new Error(`vite preview does not answer:\n${serverLog}`);
    await new Promise(done => setTimeout(done, 150));
  }

  // 1. The default page has no Gauntlet.
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    const { context, page } = await open(viewport);
    await page.goto(`${origin}/`, { waitUntil: 'load' });
    await page.locator('.play-home').waitFor();
    await page.waitForTimeout(2500);
    const facts = await page.evaluate(() => ({
      nodes: document.querySelectorAll('[class*="kd-gauntlet"]').length,
      attribute: document.documentElement.dataset.gauntlet ?? null,
      chunk: performance.getEntriesByType('resource').filter(entry => /\/controller-[^/]*\.(js|css)$/.test(entry.name)).length,
      preload: [...document.querySelectorAll('link[rel=modulepreload], link[rel=stylesheet]')].filter(link => /controller-/.test(link.href)).length,
      keys: Object.keys(localStorage).filter(key => key.startsWith('kingdown.gauntlet')).length,
      hook: typeof window.__kdGauntletTest,
    }));
    const gauntletWrites = (await writes(page)).filter(w => w.key.startsWith('kingdown.gauntlet'));
    assert.deepEqual({ ...facts, writes: gauntletWrites.length }, { nodes: 0, attribute: null, chunk: 0, preload: 0, keys: 0, hook: 'undefined', writes: 0 }, `default page at ${name}`);
    note(`default / at ${viewport.width}x${viewport.height}: 0 Gauntlet nodes, 0 chunk loads, 0 kingdown.gauntlet writes, no test hook`);
    await context.close();
  }
  assert.deepEqual(errors, [], 'the default page has no console or page error');
  note('default /: 0 console errors, 0 page errors');

  // 2a. The phones: the Start folio, the HUD with a real move, and the Spoils Draft at 390.
  for (const name of ['phone375', 'phone390']) {
    const viewport = VIEWPORTS[name];
    const { context, page } = await open(viewport);
    await page.goto(`${origin}${LINK}`);
    await page.locator('.kd-gauntlet-start').waitFor();
    if (name === 'phone390') await shot(page, '01-start-phone-390.png');
    await beginAndMove(page);
    const { hud, opp } = await noHudOverlap(page);
    note(`HUD at ${viewport.width}x${viewport.height}: bottom ${hud.y + hud.height} px, opponent strip top ${opp.y} px, 0 px overlap`);
    await shot(page, name === 'phone375' ? '04-hud-phone-375.png' : '05-hud-phone-390.png');
    assert.deepEqual(await saveWrites(page), [], `no saved-game write at ${name}`);
    if (name === 'phone375') {
      // A loss spends a heart and opens the same battle again, after the Boss Dossier marks the retry.
      assert.equal(await finishBattle(page, 'loss'), true);
      await page.locator('.kd-gauntlet-intro').getByText('Battle 1 of 5 · Retry').waitFor();
      await page.locator('.kd-gauntlet-intro').getByText('1 of 2 hearts left').waitFor();
      await page.getByRole('button', { name: 'Fight', exact: true }).click();
      await gameReady(page);
      const retry = await runState(page);
      assert.deepEqual([retry.battleIndex, retry.hearts, retry.activeMoves.length, retry.status], [0, 1, 0, 'playing'], 'the same battle starts again with 1 heart');
      note('loss: the Boss Dossier shows the retry and 1 of 2 hearts; Fight opens Battle 1 again with no moves');
    }
    if (name === 'phone390') {
      assert.equal(await finishBattle(page, 'win'), true);
      await page.locator('.kd-gauntlet-draft').waitFor();
      await shot(page, '08-spoils-draft-phone-390.png');
    }
    await context.close();
  }

  // 2b. A Daily link with no QA flag has no test hook.
  {
    const { context, page } = await open(VIEWPORTS.desktop);
    await page.goto(`${origin}/?daily=${DAY}`);
    await page.locator('.kd-gauntlet-start').waitFor();
    assert.equal(await page.evaluate(() => typeof window.__kdGauntletTest), 'undefined', 'no test hook without ?gauntletTest=1');
    note('?daily= with no gauntletTest=1: the Start folio shows and no test hook exists');
    await context.close();
  }

  // 2c. The desktop: the whole run.
  const { context, page } = await open(VIEWPORTS.desktop, { noShare: true });
  const runStart = performance.now();
  await page.goto(`${origin}${LINK}`);
  await page.locator('.kd-gauntlet-start').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.gauntlet ?? null), null, 'the page attribute waits for Begin');
  await shot(page, '02-start-desktop-1280.png');
  await page.getByRole('button', { name: 'Begin Daily', exact: true }).click();
  await page.locator('.kd-gauntlet-intro').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.gauntlet), 'on');
  await shot(page, '03-boss-intro-desktop.png');
  await page.getByRole('button', { name: 'Fight', exact: true }).click();
  await gameReady(page);
  const opponent = await page.locator('.play-opp .play-opponent-group > strong').innerText();
  assert.doesNotMatch(opponent, /Bot|Friendly|Focused|Fierce/, `the opponent strip names the boss: ${opponent}`);
  note(`opponent strip names the boss: ${opponent.replace(/\s+/g, ' ')}`);
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await page.getByRole('button', { name: 'End turn' }).click();
  await gameReady(page);
  // Settings is a fold in the game menu: one change, then the same change back.
  for (const shown of ['false', 'true']) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('dialog.game-menu-dialog[open] .menu-preferences summary').click();
    await page.getByRole('switch', { name: /Coordinates/ }).click();
    assert.equal(await page.locator('.play-game').getAttribute('data-coords'), shown, 'Coordinates changes the board of the battle');
    await page.keyboard.press('Escape');
    await page.locator('.game-menu-dialog').waitFor({ state: 'detached' });
  }
  await noHudOverlap(page);
  await shot(page, '06-hud-desktop-1280.png');
  const saved = await saveWrites(page);
  assert.deepEqual(saved, [], `no write of ${SAVE_KEYS.join(', ')}: ${JSON.stringify(saved)}`);
  assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null, 'kingdown.save stays empty');
  note('desktop battle 1: a real move and reply, two Settings changes, 0 bytes written to kingdown.save and the 4 other game keys');

  // Reload in the battle: Resume Run gives the same moves and the same board.
  const before = { state: await runState(page), board: await boardLabels(page), history: await page.locator('.play-history-toggle').getAttribute('aria-label') };
  await page.reload();
  await page.getByRole('button', { name: 'Resume Run', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Begin Daily', exact: true }).count(), 0, 'a Daily with a saved run has no Begin');
  await page.getByRole('button', { name: 'Resume Run', exact: true }).click();
  await gameReady(page);
  const after = { state: await runState(page), board: await boardLabels(page), history: await page.locator('.play-history-toggle').getAttribute('aria-label') };
  assert.deepEqual(after.state.activeMoves, before.state.activeMoves, 'the moves come back');
  assert.deepEqual(after.board, before.board, 'the 64 squares come back');
  assert.equal(after.history, before.history, 'the history comes back');
  note(`reload: Resume Run (no Begin Daily) restores ${before.state.activeMoves.length} moves (${before.state.activeMoves.join(' ')}), all 64 squares and the history line`);

  // Battles 1 to 4 end by the QA hook; each opens the draft, a spoil starts the next battle.
  for (let battle = 1; battle <= 5; battle++) {
    assert.equal(await finishBattle(page, 'win'), true, `battle ${battle} ends`);
    if (battle === 5) break;
    await page.locator('.kd-gauntlet-draft').waitFor();
    if (battle === 1) await shot(page, '07-spoils-draft-desktop.png');
    await page.locator('.kd-gauntlet-spoil').first().click();
    await page.getByRole('button', { name: 'Claim Spoil' }).click();
    await page.locator('.kd-gauntlet-intro').waitFor();
    await page.getByRole('button', { name: 'Fight', exact: true }).click();
    await gameReady(page);
    const state = await runState(page);
    assert.equal(state.battleIndex, battle, `battle ${battle + 1} is in play`);
    if (battle === 4) assert.equal(state.battles[4].skill, 'strong', 'battle 5 plays the strongest skill');
  }
  await page.locator('.kd-gauntlet-chronicle').waitFor();
  const final = await runState(page);
  assert.equal(final.status, 'won');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.gauntlet.stats.v1')));
  assert.equal(stats.dailyStreak, 1, 'the Daily streak counts the run');
  await shot(page, '09-chronicle-desktop.png');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share Result' }).click();
  const file = await download;
  const png = join(out, '10-gauntlet-share-card-1200x630.png');
  await file.saveAs(png);
  const bytes = readFileSync(png);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, 630], 'the share card is 1200x630');
  await page.getByText('The picture is saved.').waitFor();
  const shareText = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  note(`share: ${file.suggestedFilename()} is a 1200x630 PNG${shareText ? `; text: ${shareText.split('\n')[1] ?? ''}` : ''}`);
  const runSeconds = (performance.now() - runStart) / 1000;
  note(`desktop run: 5 battles, 4 drafts, a reload and the Chronicle in ${runSeconds.toFixed(1)} s`);
  assert.ok(runSeconds < budget, `the run takes less than ${budget} s`);
  assert.deepEqual(await saveWrites(page), [], 'no saved-game write in the whole run');

  // Back to Home: the screens and the page attribute go, and the link loses its Gauntlet values.
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await page.locator('.play-home').waitFor();
  const home = await page.evaluate(() => ({ nodes: document.querySelectorAll('[class*="kd-gauntlet"]').length, attribute: document.documentElement.dataset.gauntlet ?? null, search: location.search, hook: typeof window.__kdGauntletTest }));
  assert.deepEqual(home, { nodes: 0, attribute: null, search: '', hook: 'undefined' });
  note('Back to Home: 0 Gauntlet nodes, no page attribute, no Gauntlet value in the link');
  await context.close();
  assert.deepEqual(errors, [], 'no console or page error');
  note(`all checks pass in ${((performance.now() - started) / 1000).toFixed(1)} s; 0 console errors, 0 page errors`);
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
