// The Daily Puzzles in the built game page (src/interface/daily-puzzles/ and its seams in main.ts).
// It starts its own `vite preview` of dist/ on a free loopback port and stops it at the end. The page clock is fixed,
// so the next-day rules run in seconds.
//   1. The default page (/) at 375x667 and 1280x800: no puzzle node, chunk or storage key, no error.
//   2. 375x667: ?daily=1, Begin, the strip with no overlap on the opponent strip, puzzle 1 solved by real clicks, and
//      Rule A: three days later the same set waits at puzzle 2.
//   3. 1280x800: the Start folio, a wrong move (Rule C: the message, the start position again, one heart less), the
//      three puzzles solved by real clicks, the Chronicle, the 1200x630 share PNG, the Chronicle again on the same day,
//      and Rule B: the next UTC day opens set 2. ?puzzles=1 opens the same run.
//   No write of kingdown.save or the game settings at any step.
// Usage: npm run check:browser daily-puzzles, or npm run build && node tools/verify-daily-puzzles.mjs [--out <folder>]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out');
const out = resolve(outAt > 0 ? process.argv[outAt + 1] : process.env.PLAYABLE_OUT || join(repo, 'dist-daily-puzzles-shots'));
mkdirSync(out, { recursive: true });
if (!existsSync(join(repo, 'dist/index.html'))) throw new Error('dist/index.html is missing: run npm run build first');

const DAY = Date.UTC(2026, 10, 30, 10, 0);
const at = days => new Date(DAY + days * 86_400_000);
const KEY = 'kingdown.dailyPuzzles.v1';
const WRONG = 'Not the winning move — try again';
const SAVE_KEYS = ['kingdown.save', 'kingdown.arrange', 'kingdown.side', 'kingdown.game-options', 'kingdown.game-type'];
// Set 1 (src/puzzles/daily-sets.ts): the from and to squares of each solution, and the prompt of each puzzle.
const SET_ONE = [
  { from: 'd5', to: 'd7', prompt: 'Win the queen. Your Archer does not move.' },
  { from: 'a4', to: 'e8', prompt: 'Mate in 1. Your King protects the piece in front of it.' },
  { from: 'a8', to: 'e8', prompt: 'Mate in 1. The Paladin jumps over its friends.' },
];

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

/** A context with a fixed clock that records each storage write (key only) and keeps every console and page error. */
async function open(viewport, time, { noShare = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript(({ noShare }) => {
    localStorage.setItem('kingdown.solo-launch-seen', '1');
    window.__writes = [];
    const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, value) { window.__writes.push({ key, local: this === localStorage, size: String(value).length }); return set.call(this, key, value); };
    Storage.prototype.removeItem = function (key) { window.__writes.push({ key, local: this === localStorage, removed: true }); return remove.call(this, key); };
    if (noShare) { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); }
  }, { noShare });
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  page.on('console', message => { if (message.type() === 'error') errors.push(`${viewport.width}: console: ${message.text()}`); });
  page.on('pageerror', error => errors.push(`${viewport.width}: page: ${error.message}`));
  return { context, page };
}
const writes = page => page.evaluate(() => window.__writes);
const saveWrites = async page => (await writes(page)).filter(w => SAVE_KEYS.includes(w.key));
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY);
const shot = async (page, name) => {
  await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.querySelectorAll('[class*="kd-gauntlet"] img, .play-game img')].every(img => img.complete), null, { timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, name) }); note(`shot ${name}`);
};
const gameReady = page => page.waitForFunction(() => document.body.dataset.page === 'game' && document.querySelector('.play-game')?.dataset.state === 'ready'
  && document.querySelector('.play-board-host')?.style.visibility !== 'hidden', null, { timeout: 30_000 });
const square = (page, name) => page.locator(`.play-square[aria-label^="${name} "]`);
const labelOf = (page, name) => square(page, name).getAttribute('aria-label');
/** The strip seals, puzzle 1 first. */
const seals = page => page.$$eval('.kd-daily-hud .kd-gauntlet-seal', nodes => nodes.map(n => n.dataset.status));
/** Wait until puzzle `index` (0-based) is on the board with its prompt in the narrator. */
async function puzzleOn(page, index) {
  await page.waitForFunction(i => document.querySelectorAll('.kd-daily-hud .kd-gauntlet-seal')[i]?.dataset.status === 'current', index, { timeout: 15_000 });
  await gameReady(page);
  await page.locator('.play-instruction', { hasText: SET_ONE[index].prompt }).first().waitFor({ timeout: 10_000 });
}
async function move(page, from, to) {
  await square(page, from).click();
  await square(page, to).click();
  await page.getByRole('button', { name: 'End turn' }).click();
}

/** The strip and the opponent strip share no pixel, and the strip is 32 px tall. */
async function noHudOverlap(page) {
  const [hud, opp] = await Promise.all(['.kd-daily-hud', '.play-opp'].map(selector => page.locator(selector).boundingBox()));
  assert.ok(hud && opp, 'the strip and the opponent strip show');
  const overlap = Math.max(0, Math.min(hud.x + hud.width, opp.x + opp.width) - Math.max(hud.x, opp.x)) * Math.max(0, Math.min(hud.y + hud.height, opp.y + opp.height) - Math.max(hud.y, opp.y));
  assert.equal(overlap, 0, `the strip (${JSON.stringify(hud)}) covers the opponent strip (${JSON.stringify(opp)})`);
  assert.equal(Math.round(hud.height), 32, 'the strip is 32 px tall');
  const text = await page.locator('.kd-daily-hud').innerText();
  assert.match(text.replace(/\s+/g, ' '), /DAILY #1/i);
  assert.match(text.replace(/\s+/g, ' '), /LEAVE/i);
  const scroll = await page.evaluate(() => { const bar = document.querySelector('.kd-daily-hud'); return bar.scrollWidth - bar.clientWidth; });
  assert.ok(scroll <= 0, `the strip fits its width (${scroll} px over)`);
}

/** The width and height in a PNG header. */
function pngSize(path) {
  const b = readFileSync(path);
  assert.equal(b.toString('ascii', 1, 4), 'PNG', 'the share file is a PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

try {
  browser = await chromium.launch();
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${origin}/`)).ok) break; } catch { /* not yet */ }
    if (i > 100) throw new Error(`vite preview does not answer:\n${serverLog}`);
    await new Promise(done => setTimeout(done, 150));
  }

  // 1. The default page has no Daily Puzzles.
  for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
    const { context, page } = await open(viewport, at(0));
    await page.goto(`${origin}/`, { waitUntil: 'load' });
    await page.locator('.play-home').waitFor();
    await page.waitForTimeout(2500);
    const facts = await page.evaluate(key => ({
      nodes: document.querySelectorAll('[class*="kd-daily"], [class*="kd-gauntlet"]').length,
      attribute: document.documentElement.dataset.gauntlet ?? null,
      chunk: performance.getEntriesByType('resource').filter(entry => /\/controller-[^/]*\.(js|css)$/.test(entry.name)).length,
      key: localStorage.getItem(key),
    }), KEY);
    const puzzleWrites = (await writes(page)).filter(w => w.key.startsWith('kingdown.dailyPuzzles') || w.key.startsWith('kingdown.gauntlet'));
    assert.deepEqual({ ...facts, writes: puzzleWrites.length }, { nodes: 0, attribute: null, chunk: 0, key: null, writes: 0 }, `default page at ${viewport.width}`);
    note(`default / at ${viewport.width}x${viewport.height}: 0 puzzle nodes, 0 puzzle chunk loads, 0 ${KEY} writes`);
    await context.close();
  }
  assert.deepEqual(errors, [], 'the default page has no console or page error');

  // 2. The phone: puzzle 1 by real clicks, then Rule A three days later.
  {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await page.getByRole('button', { name: 'Begin Puzzles', exact: true }).click();
    await puzzleOn(page, 0);
    await noHudOverlap(page);
    note('375x667: the strip shows DAILY #1, the seals and LEAVE in 32 px, with no overlap on the opponent strip');
    await shot(page, '02-puzzle1-phone-375.png');
    await move(page, SET_ONE[0].from, SET_ONE[0].to);
    await page.waitForFunction(() => document.querySelector('.kd-daily-hud .kd-gauntlet-seal')?.dataset.status === 'won-clean', null, { timeout: 10_000 });
    await puzzleOn(page, 1);
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results]), [1, 1, ['clean']]);
    note('375x667: puzzle 1 solved by real clicks (Archer shot d5 to d7, End turn): a clean gold seal, puzzle 2 opens');
    await page.clock.setFixedTime(at(3));
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Daily #1/i);
    await page.getByRole('button', { name: 'Resume Puzzle 2', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex]), [1, 1]);
    note('Rule A in the page: three days later the same set (Daily #1) waits at puzzle 2, with Resume Puzzle 2');
    assert.deepEqual(await saveWrites(page), [], 'the phone run writes no saved game');
    await context.close();
  }

  // 3. The desktop: the whole set, the Chronicle, the share PNG, and Rule B.
  {
    const { context, page } = await open({ width: 1280, height: 800 }, at(0), { noShare: true });
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await shot(page, '01-start-folio-1280.png');
    await page.getByRole('button', { name: 'Begin Puzzles', exact: true }).click();
    await puzzleOn(page, 0);
    await noHudOverlap(page);
    // Rule C: a wrong move gives the message and the start position again, and costs one heart.
    const before = await labelOf(page, 'g2');
    await move(page, 'g2', 'g3');
    await page.locator('.play-toast', { hasText: WRONG }).waitFor({ timeout: 10_000 });
    await puzzleOn(page, 0);
    assert.equal(await labelOf(page, 'g2'), before, 'the pawn is back on g2');
    assert.match(await labelOf(page, 'd5'), /Archer/i, 'the Archer is on d5');
    assert.deepEqual(await stored(page).then(s => [s.puzzleIndex, s.missed, s.heartsLeft]), [0, true, 1]);
    note(`Rule C in the page: a wrong move (g2 to g3) shows "${WRONG}", the start position comes back, 1 of 2 hearts left`);
    await move(page, SET_ONE[0].from, SET_ONE[0].to);
    await puzzleOn(page, 1);
    assert.deepEqual(await seals(page), ['won-retry', 'current', 'locked']);
    note('1280x800: puzzle 1 solved after the retry: a crimson retry seal');
    await shot(page, '03-puzzle2-desktop-1280.png');
    await move(page, SET_ONE[1].from, SET_ONE[1].to);
    await puzzleOn(page, 2);
    note('1280x800: puzzle 2 solved (Queen a4 to e8 with Holy Light): checkmate, a clean seal');
    await shot(page, '04-puzzle3-crown-1280.png');
    await move(page, SET_ONE[2].from, SET_ONE[2].to);
    await page.locator('.kd-daily-chronicle').waitFor({ timeout: 15_000 });
    const done = await stored(page);
    assert.deepEqual([done.results, done.completedSetNumber, done.completedOnDate, done.streak], [['retry', 'clean', 'clean'], 1, '2026-11-30', 1]);
    assert.match(await page.locator('.kd-daily-chronicle').innerText(), /Next 3-puzzle run opens tomorrow/);
    note('1280x800: puzzle 3 solved (Paladin a8 to e8): the Chronicle shows 3/3 and "Next 3-puzzle run opens tomorrow"');
    await shot(page, '05-chronicle-complete-1280.png');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Share Result' }).click();
    const file = await download;
    const png = join(out, '06-share-card-1200x630.png');
    await file.saveAs(png);
    assert.deepEqual(pngSize(png), { width: 1200, height: 630 });
    const text = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(text.split('\n')[0], '⚔️ King Down Daily #1 · 3/3 · 🥈🥇🥇');
    assert.ok(!/today/i.test(text), 'the share text has no parked word');
    note(`share: a 1200x630 PNG and the text "${text.split('\n').join(' / ')}"`);
    // Rule B: the same day shows the Chronicle again; the next UTC day opens set 2.
    await page.clock.setFixedTime(at(0.5));
    await page.reload();
    await page.locator('.kd-daily-chronicle').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Begin Puzzles' }).count(), 0);
    note('Rule B in the page: a reload later on the same UTC day shows the Chronicle again, with no new set');
    await page.clock.setFixedTime(new Date(Date.UTC(2026, 11, 1, 0, 5)));
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Daily #2/i);
    await page.getByRole('button', { name: 'Begin Puzzles', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results, s.completedSetNumber]), [2, 0, [], 1]);
    note('Rule B in the page: at 00:05 UTC on the next day, Daily #2 opens with Begin Puzzles');
    await page.goto(`${origin}/?puzzles=1`);
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Daily #2/i);
    note('?puzzles=1 opens the same run');
    await page.getByRole('button', { name: 'Back to Home' }).click();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Back to Home removes the puzzle screens');
    assert.ok(!/[?&](daily|puzzles)=/.test(page.url()), `the link loses its puzzle value: ${page.url()}`);
    assert.deepEqual(await saveWrites(page), [], 'the desktop run writes no saved game');
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null);
    note('0 writes to kingdown.save and the game settings at each size');
    await context.close();
  }

  assert.deepEqual(errors, [], 'no console or page error');
  note('0 console errors, 0 page errors');
  console.log(`\nverify-daily-puzzles: ${results.length} checks passed. Pictures in ${out}`);
} catch (error) {
  console.error(error);
  if (errors.length) console.error(`errors:\n${errors.join('\n')}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
