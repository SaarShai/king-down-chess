// The Daily Puzzles in the built game page (src/interface/daily-puzzles/ and its seams in main.ts).
// It starts its own `vite preview` of dist/ on a free loopback port and stops it at the end. The page clock is fixed,
// so the next-day rules run in seconds.
//   1. The default page (/) at 375x667 and 1280x800: no puzzle node, chunk or storage key, no error.
//   2. 375x667: ?daily=1, Begin, the strip with no overlap on the opponent strip, puzzle 1 (Black to move: the board
//      turns) solved by real clicks, and three days later the new set opens with the earlier seals preserved.
//   3. 1280x800: the Start folio, a wrong move (Rule C: the message, the start position again, one heart less), the
//      three puzzles of Season 1 set 1 solved by real clicks (a Black mate, the only save by the 50-move draw, and the
//      Crown in two turns: the Bot replies and the narrator counts down), the Chronicle, the 1200x630 share PNG, the
//      Chronicle again on the same day, and the next local date opens set 2. ?puzzles=1 opens the same run.
//   4. 390x844 (a phone): the Start folio, the planted trap (its own reason, not the general line) and a solve. No part
//      of the strip, the sheets or the message overlaps another, every action is 44 px or more to a finger, the page
//      does not scroll sideways. The browser Back button on a puzzle board goes to Home. Forward opens the saved run
//      for either link.
//   5. The phone's text at 150%: at 390x844 the strip title stays in its row and the Start folio fits; at 375x667 the
//      Chronicle fits with both actions in view.
//   6. WebKit at 390x844: the strip, the Chronicle, and a 1200x630 share PNG (download and copy) with the status line.
//   7. Leave while the board code loads (held by the check): Home, and no normal game opens or saves.
//   8. 375x667 with the phone's text at 150% by text-size-adjust only (mobile Chromium): each prompt is whole in the
//      narrator box; the cheer of a solve shows in the narrator of the solved board, and no message goes over the next
//      board. The puzzle menu has no Resign (step 3).
//   9. 390x844, set 7: the Crown in three turns with Black and its King's power: the narrator counts down after each
//      Bot reply ("Checkmate in 2", "Checkmate in 1"), Death Touch finishes it, and the Chronicle shows the cheer.
//  10. 390x844, ?daily=1&set=2: a preview of set 2 in memory: no write of the stored run, and Leave drops the value.
//  11. 390x844: a Black puzzle with cards (set 2, Seal II): the board turns and the Black hand shows.
//  12. 1280x800: the Crown of set 24 (a Hall of Fame board).
//      WebKit is optional: when it is not installed, the check says so and the other steps still count.
//   No write of kingdown.save or the game settings at any step. No console or page error.
// Usage: npm run check:browser daily-puzzles, or npm run build && node tools/verify-daily-puzzles.mjs [--out <folder>]
// (default: $TMPDIR/kingdown-daily-puzzles-shots)
// DAILY_PUZZLES_PORT=<port> sets the preview port (default: a free loopback port).
// PLAYABLE_BROWSER=webkit runs steps 1 to 5 in WebKit; the clipboard text is then read in Chromium only.
// PLAYABLE_SOFTWARE_GL=1 makes Chromium draw WebGL in software, as on the CI runner.
// Every browser is silent (lib/silent.mjs).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { assertSilent, muteArgs, silence } from './lib/silent.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out');
const out = resolve(outAt > 0 ? process.argv[outAt + 1] : process.env.PLAYABLE_OUT || join(tmpdir(), 'kingdown-daily-puzzles-shots'));
mkdirSync(out, { recursive: true });
if (!existsSync(join(repo, 'dist/index.html'))) throw new Error('dist/index.html is missing: run npm run build first');

const DAY = Date.UTC(2026, 10, 30, 10, 0);
const at = days => new Date(DAY + days * 86_400_000);
const KEY = 'kingdown.dailyPuzzles.v1';
const WRONG = 'Not the winning move — try again';
const SAVE_KEYS = ['kingdown.save', 'kingdown.arrange', 'kingdown.side', 'kingdown.game-options', 'kingdown.game-type'];
// Set 1 of Season 1 (src/puzzles/season-1.json): the clicks of each solution, and the prompt of each puzzle. `end`:
// End turn; `now`: the Bot replies and the narrator shows this countdown.
const SET_ONE = [
  { steps: ['e2', 'f3', 'end'], prompt: 'Checkmate in 1', explanation: 'The Archer checks h1 from f3.' }, // Black to move
  { steps: ['b1', 'a2', 'end'], prompt: 'Find the only move that holds the draw.' }, // the 50-move draw
  { steps: ['f6', 'g6', 'end', { now: 'Checkmate in 1' }, 'g6', 'h7', 'end'], prompt: 'Checkmate in 2' },
];
// Puzzle 1 of set 1: the planted trap and another move that misses check.
const TRAP = { steps: ['e2', 'f2', 'end'], why: 'The white Archer captures on f2 from h2.' };
const PLAIN_WRONG = { steps: ['e2', 'd2', 'end'], why: 'Their king is not in check.' };

const freePort = () => new Promise((done, fail) => {
  const probe = createServer().once('error', fail);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
});
const port = Number(process.env.DAILY_PUZZLES_PORT) || await freePort();
const origin = `http://127.0.0.1:${port}`;
const server = spawn(join(repo, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });

const errors = [];
const results = [];
/** The stored run of the desktop pass when it completes: steps 5 and 6 open the Chronicle from it. */
let completed = null;
const note = line => { results.push(line); console.log(`ok  ${line}`); };
let browser, resizeNotes = 0, cancelNotes = 0;
/** The open network loads of each page. */
const loads = new WeakMap();
/** The engine of a browser: 'chromium' or 'webkit'. */
const engine = use => use.browserType().name();
// PLAYABLE_BROWSER=webkit runs steps 1 to 5 in WebKit too; the default is Chromium.
const MAIN = process.env.PLAYABLE_BROWSER === 'webkit' ? webkit : chromium;

/** A context with a fixed clock that records each storage write (key only) and keeps every console and page error. */
async function open(viewport, time, { noShare = false, use = browser, timezoneId = 'UTC', phone = false, text = 1, seed = null, adjustOnly = false } = {}) {
  const chromeOnly = engine(use) === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'], isMobile: phone } : {};
  const context = await use.newContext({ viewport, timezoneId, deviceScaleFactor: 1, reducedMotion: 'reduce', acceptDownloads: true, hasTouch: phone, ...chromeOnly });
  await silence(context);
  await context.addInitScript(({ noShare, text, seed, key, adjustOnly }) => {
    localStorage.setItem('kingdown.solo-launch-seen', '1');
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem(key, seed); sessionStorage.setItem('seeded', '1'); }
    // A phone that shows its text at 150%: the root size and the text size adjust (Chromium with isMobile).
    if (text !== 1) document.addEventListener('DOMContentLoaded', () => {
      for (const name of ['-webkit-text-size-adjust', 'text-size-adjust']) document.documentElement.style.setProperty(name, `${text * 100}%`);
      if (!adjustOnly) document.documentElement.style.fontSize = `${text * 100}%`;
    });
    window.__writes = [];
    const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, value) { window.__writes.push({ key, local: this === localStorage, size: String(value).length }); return set.call(this, key, value); };
    Storage.prototype.removeItem = function (key) { window.__writes.push({ key, local: this === localStorage, removed: true }); return remove.call(this, key); };
    if (noShare) { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true }); }
  }, { noShare, text, seed, key: KEY, adjustOnly });
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  const name = `${engine(use)} ${viewport.width}`;
  let pending = 0;
  page.on('request', () => pending++);
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => pending--);
  loads.set(page, () => pending);
  page.on('console', message => { if (message.type() === 'error') errors.push(`${name}: console: ${message.text()}`); });
  page.on('pageerror', error => {
    // PLAYABLE_BROWSER=webkit: WebKit reports a ResizeObserver callback that resizes again in the same frame (the
    // shared game layout; ?gauntlet=1 shows it too). The next frame delivers the size, so it is counted, not failed.
    if (process.env.PLAYABLE_BROWSER === 'webkit' && /^ResizeObserver loop completed with undelivered notifications\.?$/.test(error.message)) { resizeNotes++; return; }
    // PLAYABLE_BROWSER=webkit: WebKit also reports a sound file load that a navigation cancels, although the game
    // catches the failed load (src/render/sfx.ts). Only a game sound file under /audio/ counts as a note.
    if (process.env.PLAYABLE_BROWSER === 'webkit' && /\/audio\/[\w/.-]+\.(?:mp3|wav) due to access control checks\.$/.test(error.message)) { cancelNotes++; return; }
    errors.push(`${name}: page: ${error.message}`);
  });
  return { context, page };
}
/**
 * WebKit reports each sound file load that a reload cancels as a page error ("due to access control checks"),
 * although the game catches it (src/render/sfx.ts). So in WebKit the page loads all its files before a reload.
 */
async function settle(page) {
  if (engine(page.context().browser()) !== 'webkit') return;
  const pending = loads.get(page);
  // Quiet for 500 ms, or 15 s at most.
  for (let quiet = 0, tries = 0; quiet < 5 && tries < 150; tries++) { await page.waitForTimeout(100); quiet = pending() > 0 ? 0 : quiet + 1; }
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
const nextPuzzle = page => page.getByRole('button', { name: 'Next puzzle', exact: true });
/** The strip seals, puzzle 1 first. */
const seals = page => page.$$eval('.kd-daily-hud .kd-gauntlet-seal', nodes => nodes.map(n => n.dataset.status));
/** Wait until puzzle `index` (0-based) is on the board with its prompt in the Daily strip. */
async function puzzleOn(page, index, prompt = SET_ONE[index].prompt) {
  await page.waitForFunction(i => document.querySelectorAll('.kd-daily-hud .kd-gauntlet-seal')[i]?.dataset.status === 'current', index, { timeout: 15_000 });
  await gameReady(page);
  const goal = page.locator('.play-daily-goal', { hasText: prompt });
  await goal.waitFor({ timeout: 10_000 });
  assert.match(await goal.innerText(), /^(White|Black): \S/, 'the goal names the side to move');
}
/** The clicks of a line: a square, `end` (End turn), `{ use }` (a card or the King's power), `{ now }` (the countdown after the Bot's reply). */
async function play(page, steps) {
  for (const s of steps) {
    if (s === 'end') await page.getByRole('button', { name: 'End turn' }).click();
    else if (typeof s === 'string') await square(page, s).click();
    else if (s.use) await page.locator('.play-card, .play-power').filter({ hasText: s.use }).first().click();
    else if (s.now) { await page.locator('.play-daily-goal', { hasText: s.now }).waitFor({ timeout: 15_000 }); await gameReady(page); }
  }
}
/** The board shows Black at the bottom: rank 1 is above rank 8. */
const flipped = async page => { const [a1, a8] = await Promise.all(['a1', 'a8'].map(name => square(page, name).boundingBox())); return a1.y < a8.y; };
async function leaveToHome(page) {
  await page.locator('.kd-daily-hud .kd-gauntlet-leave').click();
  await page.locator('.play-home').waitFor();
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'home');
  assert.equal(await page.locator('[class*="kd-daily"]').count(), 0);
  assert.ok(!/[?&](?:daily|puzzles)=/.test(page.url()), `the link loses its Daily value: ${page.url()}`);
}
async function move(page, from, to) {
  await square(page, from).click();
  await square(page, to).click();
  await page.getByRole('button', { name: 'End turn' }).click();
}

/** One header: the seals, the goal and Menu fit in it, and it covers no square and no power of the opponent. */
async function noHudOverlap(page, set = 1) {
  const [hud, seals, goal, menu, squares] = await Promise.all(['.kd-daily-hud', '.kd-daily-hud .kd-gauntlet-seals', '.play-daily-goal', '.kd-daily-hud .play-menu-button', '.play-grid'].map(selector => page.locator(selector).boundingBox()));
  assert.ok(hud && seals && goal && menu && squares, 'the strip shows the seals, the goal and Menu');
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  assert.equal(overlap(hud, squares), 0, `the strip (${JSON.stringify(hud)}) covers the board (${JSON.stringify(squares)})`);
  const rival = page.locator('.play-opponent-group');
  if (await rival.isVisible()) assert.equal(overlap(hud, await rival.boundingBox()), 0, 'the strip covers the opponent strip');
  assert.equal(await page.locator('.play-opp .play-menu-button').count(), 0, 'no second header holds Menu');
  assert.equal(overlap(goal, menu), 0, 'the goal stays clear of Menu');
  assert.equal(overlap(goal, seals), 0, 'the goal stays clear of the seals');
  assert.ok(goal.y >= hud.y - .5 && goal.y + goal.height <= hud.y + hud.height + .5, 'the goal fits in the strip');
  const text = await page.locator('.kd-daily-hud').innerText();
  assert.match(text.replace(/\s+/g, ' '), new RegExp(`DAILY #${set}\\b`, 'i'));
  assert.match(text.replace(/\s+/g, ' '), /HOME/i);
  const scroll = await page.evaluate(() => { const bar = document.querySelector('.kd-daily-hud'); return bar.scrollWidth - bar.clientWidth; });
  assert.ok(scroll <= 0, `the strip fits its width (${scroll} px over)`);
}

/**
 * The layout faults on the screen now: parts of the strip that overlap, a goal or count cut at its edge, a
 * sheet under the strip or above the screen, sheet parts that overlap, a message under the strip, a button off
 * the screen, a hit area under 44 x 44 px on a phone (the ::before of Leave counts; the part above the screen does
 * not), and a page that scrolls sideways. `fit`: both sheet actions are in the screen with no scroll.
 */
async function layoutFaults(page, { fit = false } = {}) {
  return page.evaluate(fit => {
    const faults = [], W = innerWidth, H = innerHeight;
    const shown = n => { const r = n.getBoundingClientRect(), cs = getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const name = n => `${n.className || n.tagName} "${n.textContent.trim().slice(0, 24)}"`;
    if (document.documentElement.scrollWidth > W + 1) faults.push(`the page scrolls sideways (${document.documentElement.scrollWidth} px)`);
    const hud = document.querySelector('.kd-daily-hud');
    if (hud && shown(hud)) {
      const parts = [...hud.children].filter(shown);
      parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (overlap(a.getBoundingClientRect(), b.getBoundingClientRect()) > 0) faults.push(`strip parts overlap: ${name(a)} / ${name(b)}`); }));
      for (const seal of hud.querySelectorAll('.kd-gauntlet-seal')) {
        if (seal.scrollHeight > seal.clientHeight + 1) faults.push(`number outside seal: ${seal.textContent}`);
      }
      for (const button of document.querySelectorAll('.play-turn-buttons button')) {
        const label = button.querySelector('[data-button-label]');
        if (!label || !shown(label)) continue;
        const b = button.getBoundingClientRect(), r = label.getBoundingClientRect();
        if (button.matches('.play-game[data-tray] .play-book')) {
          // In the tray the Guide is a disc with its word below: in the screen, and clear of the power, the cards and the other buttons.
          const near = [...document.querySelectorAll('.play-own .play-power, .play-hand .play-card, .play-turn-buttons button:not(.play-book)')].filter(shown);
          if (r.top < b.bottom - 1 || r.left < 0 || r.right > W || near.some(n => overlap(r, n.getBoundingClientRect()) > 0)) faults.push('the word of the Guide disc is not free');
          continue;
        }
        if (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1) {
          faults.push(`label outside button: ${label.textContent}`);
        }
      }
      const box = hud.getBoundingClientRect(), menu = hud.querySelector('.play-menu-button')?.getBoundingClientRect();
      for (const words of hud.querySelectorAll('.kd-daily-task > p')) {
        if (!shown(words)) continue;
        const range = document.createRange(); range.selectNodeContents(words);
        for (const r of range.getClientRects()) {
          if (r.bottom > box.bottom + .5 || r.right > box.right + .5) faults.push(`strip words cut: ${words.textContent}`);
          if (menu && overlap(r, menu) > 0) faults.push(`strip words under Menu: ${words.textContent}`);
        }
      }
      const toast = document.querySelector('.play-toast');
      if (toast && shown(toast) && overlap(toast.getBoundingClientRect(), hud.getBoundingClientRect()) > 0) faults.push('the message is under the strip');
    }
    const sheet = document.querySelector('.kd-daily-scrim .kd-gauntlet-folio');
    if (sheet) {
      const r = sheet.getBoundingClientRect();
      if (r.top < -.5) faults.push(`the sheet starts above the screen (${Math.round(r.top)} px)`);
      if (hud && shown(hud) && r.top < hud.getBoundingClientRect().bottom - .5) faults.push('the sheet is under the strip');
      const parts = [...sheet.querySelectorAll('.kd-gauntlet-actions > *, .kd-gauntlet-stat, .kd-daily-big-seal, .kd-gauntlet-trail-stop, .kd-gauntlet-title, .kd-daily-cheer')].filter(shown);
      parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (overlap(a.getBoundingClientRect(), b.getBoundingClientRect()) > 1) faults.push(`sheet parts overlap: ${name(a)} / ${name(b)}`); }));
      if (fit) for (const action of sheet.querySelectorAll('.kd-gauntlet-actions > .kd-button')) { const b = action.getBoundingClientRect(); if (b.bottom > H + .5 || b.top < 0) faults.push(`${name(action)} is not in the screen`); }
      if (document.querySelector('.play-toast')) faults.push('a message stays under the sheet');
    }
    for (const button of document.querySelectorAll('.kd-daily-hud button, .kd-daily-scrim button')) {
      if (!shown(button)) continue;
      const r = button.getBoundingClientRect(), before = getComputedStyle(button, '::before');
      let w = r.width, h = r.height;
      if (before.content !== 'none' && before.position === 'absolute') {
        const [t, ri, bo, l] = ['top', 'right', 'bottom', 'left'].map(side => parseFloat(before[side]) || 0);
        w = Math.max(w, r.width - l - ri); h = Math.max(h, r.height - t - bo) + Math.min(0, r.top + t);
      }
      if (W < 700 && (w < 43.5 || h < 43.5)) faults.push(`${name(button)}: a ${Math.round(w)}x${Math.round(h)} px hit area`);
      if (r.left < -.5 || r.right > W + .5) faults.push(`${name(button)} is off the screen`);
    }
    return faults;
  }, fit);
}
const noFaults = async (page, step, options) => assert.deepEqual(await layoutFaults(page, options), [], `layout at ${step}`);
/** The cheer and the bottom of the narrator box that clips it. */
const narratorFit = page => page.evaluate(() => {
  const line = document.querySelector('.play-reader .play-instruction'), clip = line?.closest('.play-detail');
  if (!line || !clip) return null;
  return { text: line.textContent, bottom: line.getBoundingClientRect().bottom, clip: clip.getBoundingClientRect().bottom };
});
const narratorText = page => page.evaluate(() => document.querySelector('.play-reader')?.innerText.replace(/\s+/g, ' ') ?? '');

/** The width and height in a PNG header. */
function pngSize(path) {
  const b = readFileSync(path);
  assert.equal(b.toString('ascii', 1, 4), 'PNG', 'the share file is a PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

try {
  // PLAYABLE_SOFTWARE_GL=1: Chromium draws WebGL with SwiftShader, as on the CI runner (the same flags as lib/checks.mjs).
  const softwareGl = MAIN === chromium && process.env.PLAYABLE_SOFTWARE_GL === '1' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
  browser = await MAIN.launch({ args: [...muteArgs(MAIN.name()), ...softwareGl] });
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
    const daily = page.getByRole('button', { name: 'Daily Puzzles', exact: true });
    await daily.waitFor();
    await page.waitForTimeout(2500);
    assert.equal(await daily.locator('.home-daily-progress').count(), 0, 'Home shows no progress badge on a fresh visit');
    const facts = await page.evaluate(key => ({
      nodes: document.querySelectorAll('[class*="kd-daily"], [class*="kd-gauntlet"]').length,
      attribute: document.documentElement.dataset.gauntlet ?? null,
      chunk: performance.getEntriesByType('resource').filter(entry => /\/(?:controller|daily)-[^/]*\.(js|css)$/.test(entry.name)).length,
      key: localStorage.getItem(key),
    }), KEY);
    const puzzleWrites = (await writes(page)).filter(w => w.key.startsWith('kingdown.dailyPuzzles') || w.key.startsWith('kingdown.gauntlet'));
    assert.deepEqual({ ...facts, writes: puzzleWrites.length }, { nodes: 0, attribute: null, chunk: 0, key: null, writes: 0 }, `default page at ${viewport.width}`);
    note(`default / at ${viewport.width}x${viewport.height}: 0 puzzle nodes, 0 puzzle chunk loads, 0 ${KEY} writes`);
    await context.close();
  }
  assert.deepEqual(errors, [], 'the default page has no console or page error');

  // Local dates on either side of the date line agree, even though these instants are 24 hours apart.
  for (const [timezoneId, midnight] of [['Pacific/Honolulu', '2026-12-23T10:00:00Z'], ['Pacific/Kiritimati', '2026-12-22T10:00:00Z']]) {
    const { context, page } = await open({ width: 320, height: 568 }, new Date(midnight), { timezoneId, phone: true });
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.results]), [24, []]);
    await noFaults(page, 'Daily #24 at local midnight in ' + timezoneId, { fit: true });
    note(timezoneId + ': 23 December at local midnight opens Daily #24');
    await context.close();
  }

  // 2. The phone: puzzle 1 by real clicks, then a three-day gap and a return to the original date.
  {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await noHudOverlap(page);
    note('375x667: the strip shows DAILY #1, the seals and HOME above the goal, with no overlap on the opponent strip');
    assert.equal(await flipped(page), true, 'a Black puzzle turns the board: Black at the bottom');
    assert.match(await labelOf(page, 'e2'), /Archer/i, 'the Black Archer is on e2');
    await shot(page, '02-puzzle1-phone-375.png');
    await play(page, SET_ONE[0].steps);
    await page.waitForFunction(() => document.querySelector('.kd-daily-hud .kd-gauntlet-seal')?.dataset.status === 'won-clean', null, { timeout: 10_000 });
    await nextPuzzle(page).waitFor();
    await page.waitForTimeout(2500);
    assert.deepEqual(await seals(page), ['won-clean', 'locked', 'locked'], 'the next puzzle stays locked until Next puzzle is clicked');
    assert.match(await labelOf(page, 'f3'), /Archer/i, 'the solved board stays in view');
    assert.equal(await nextPuzzle(page).evaluate(button => button === document.activeElement), true, 'Next puzzle has focus');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results]), [1, 1, ['clean']]);
    assert.equal(await flipped(page), false, 'a White puzzle shows White at the bottom');
    note('375x667: puzzle 1, Black to move, on a turned board: solved by real clicks (Black Archer e2 to f3, End turn): a clean gold seal; puzzle 2 (White) opens unturned');
    await assertSilent(page, 'step 2, 375x667');
    await page.clock.setFixedTime(at(3));
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 4/i);
    await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex]), [4, 0]);
    const earlier = page.getByRole('button', { name: 'Earlier sets', exact: true });
    await earlier.click();
    assert.deepEqual(await page.locator('.kd-daily-date').evaluateAll(rows => rows.map(row => row.dataset.number)), ['3', '2', '1']);
    const first = page.getByRole('button', { name: 'Daily #1, 30 Nov 2026, continue puzzle 2' });
    assert.equal(await first.locator('[data-status=clean]').count(), 1, 'the list shows the first seal');
    await noFaults(page, 'the list of earlier sets at 375', { fit: true });
    const colours = seals => seals.evaluateAll(items => items.slice(0, 2).map(item => {
      const style = getComputedStyle(item);
      // The Pixel look draws the small seal and the large one, so the picture differs and the colours do not.
      return [style.color, document.documentElement.dataset.gui === 'pixel' ? '' : style.backgroundImage, style.backgroundColor];
    }));
    const miniature = await colours(first.locator('.kd-daily-small-seal'));
    await first.click();
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).waitFor();
    assert.deepEqual(await colours(page.locator('.kd-daily-trail-seal')), miniature, 'the seals keep their colours on Start');
    await page.keyboard.press('Escape');
    assert.equal(await first.evaluate(button => button === document.activeElement), true, 'Escape returns focus to the earlier set');
    await page.getByRole('button', { name: 'Back to Daily', exact: true }).click();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 4/i);
    note('Earlier sets lists three dates in order, restores the saved seal and returns to Daily #4');
    await page.clock.setFixedTime(at(0));
    await page.reload();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 1/i);
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex]), [1, 1]);
    note('A three-day break opens Daily #4. Returning to the first date restores the saved seal in Daily #1.');
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).click();
    await puzzleOn(page, 1);
    await page.goBack();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Back removes Daily');
    const badge = page.getByRole('button', { name: 'Daily Puzzles', exact: true }).getByText('1/3', { exact: true });
    await badge.waitFor();
    await page.goForward();
    assert.equal(new URL(page.url()).searchParams.get('daily'), '1');
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).click();
    await puzzleOn(page, 1);
    note('375x667: Back opens Home and Forward restores the run at ?daily=1 with puzzle 2 ready to resume');
    await leaveToHome(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null);
    note('375x667: Home opens and clears the Daily link with no local save');
    assert.deepEqual(await saveWrites(page), [], 'the phone run writes no saved game');
    await context.close();
  }

  // 3. The desktop: the whole set, the Chronicle, the share PNG, and the next date.
  {
    const { context, page } = await open({ width: 1280, height: 800 }, at(0), { noShare: true });
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await shot(page, '01-start-folio-1280.png');
    await noFaults(page, 'the Start folio at 1280');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await noHudOverlap(page);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('.game-menu').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Resign' }).count(), 0, 'the puzzle menu has no Resign');
    await page.keyboard.press('Escape');
    await page.locator('.game-menu').waitFor({ state: 'detached' });
    note('1280x800: the game menu of a Daily Puzzle has no Resign');
    // Rule C: a wrong move gives the message and the start position again, and costs one heart.
    const before = await labelOf(page, 'e2');
    await play(page, PLAIN_WRONG.steps);
    // The reason stays in the narrator until the next touch.
    await page.locator('.play-reader .trap-why', { hasText: PLAIN_WRONG.why }).waitFor({ timeout: 10_000 });
    await puzzleOn(page, 0);
    assert.equal(await labelOf(page, 'e2'), before, 'the Archer is back on e2');
    assert.doesNotMatch(await labelOf(page, 'd2'), /Archer/i, 'd2 is empty again');
    assert.deepEqual(await stored(page).then(s => [s.puzzleIndex, s.missed, s.heartsLeft]), [0, true, 1]);
    note(`Rule C in the page: e2 to d2 shows "${PLAIN_WRONG.why}", the start position comes back, 1 of 2 hearts left`);
    await assertSilent(page, 'step 3, 1280x800');
    await play(page, SET_ONE[0].steps);
    // The cheer shows in the narrator of the solved board, not as a message over the next board.
    await page.waitForFunction(() => /Seal I · Warm-up: solved\./.test(document.querySelector('.play-daily-goal')?.textContent ?? ''), null, { timeout: 10_000 });
    assert.ok((await narratorText(page)).includes(SET_ONE[0].explanation), 'the narrator shows the explanation of puzzle 1');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message over puzzle 2');
    note('1280x800: the cheer of puzzle 1 shows in the narrator of the solved board; puzzle 2 opens with no message on it');
    assert.deepEqual(await seals(page), ['won-retry', 'current', 'locked']);
    note('1280x800: puzzle 1 solved after the retry: a teal seal');
    await shot(page, '03-puzzle2-desktop-1280.png');
    await play(page, SET_ONE[1].steps);
    // The only save: the Guard blocks at the hundredth half-move, and the 50-move draw solves the puzzle.
    await page.locator('.play-daily-goal', { hasText: 'Seal II · Tactic: solved clean.' }).waitFor({ timeout: 10_000 });
    assert.deepEqual(await stored(page).then(s => [s.puzzleIndex, s.results]), [2, ['retry', 'clean']]);
    await shot(page, 'review-06-daily-only-save-1280.png');
    await nextPuzzle(page).click();
    await puzzleOn(page, 2);
    note('1280x800: puzzle 2, the only save, solved (Guard b1 to a2: the 50-move draw): a clean seal');
    await shot(page, '04-puzzle3-crown-1280.png');
    await play(page, SET_ONE[2].steps);
    await page.locator('.kd-daily-chronicle').waitFor({ timeout: 15_000 });
    const done = await stored(page);
    assert.deepEqual([done.results, done.completedSetNumber, done.completedOnDate, done.streak], [['retry', 'clean', 'clean'], 1, '2026-11-30', 1]);
    assert.match(await page.locator('.kd-daily-chronicle').innerText(), /Three new puzzles tomorrow/);
    note('1280x800: the Crown in two turns: Beast f6 to g6, the Bot replies, the narrator shows "Checkmate in 1", Beast g6 to h7 mates; the Chronicle shows 3/3 and "Three new puzzles tomorrow"');
    assert.match(await page.locator('.kd-daily-chronicle .kd-daily-cheer').innerText(), /^Seal III · Crown: solved clean\. /);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message stays under the Chronicle');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Share result', 'the focus is on Share result');
    await noFaults(page, 'the Chronicle at 1280');
    note('1280x800: the Chronicle shows the cheer of the last puzzle, no message stays under it, the focus is on Share result');
    completed = JSON.stringify(done);
    await shot(page, '05-chronicle-complete-1280.png');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Share result' }).click();
    const file = await download;
    const png = join(out, '06-share-card-1200x630.png');
    await file.saveAs(png);
    assert.deepEqual(pngSize(png), { width: 1200, height: 630 });
    if (engine(browser) === 'chromium') {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(text.split('\n')[0], '⚔️ King Down Daily #1 · 3/3 · 🥈🥇🥇');
      assert.equal(text.split('\n')[1], '30 Nov 2026 · 1-day streak');
      assert.ok(!/today/i.test(text), 'the share text has no parked word');
      note(`share: a 1200x630 PNG and the text "${text.split('\n').join(' / ')}"`);
      assert.equal(await page.locator('.kd-daily-share-status').innerText(), 'Picture saved. Result copied.');
      note('share with no share sheet: the status line says "Picture saved. Result copied."');
    } else {
      // WebKit gives a test page no clipboard permission: the copy and its words are checked in Chromium only.
      assert.match(await page.locator('.kd-daily-share-status').innerText(), /^Picture saved\./);
      console.log(`--  ${engine(browser)}: the clipboard text is not read (no clipboard permission); the PNG and "Picture saved." are checked`);
    }
    // The same local date shows the Chronicle again. The next date opens set 2.
    await page.clock.setFixedTime(at(0.5));
    await settle(page);
    await page.reload();
    await page.locator('.kd-daily-chronicle').waitFor();
    assert.equal(await page.locator('.kd-daily-start').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Start', exact: true }).count(), 0);
    note('A reload later on the same local date shows the Chronicle again, with no new set');
    await page.clock.setFixedTime(new Date(Date.UTC(2026, 11, 1, 0, 5)));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 2/i);
    assert.equal(await page.locator('.kd-daily-hud').count(), 0, 'the old strip goes with the result');
    note('Returning to the same open tab after midnight offers Daily #2 without a reload');
    await settle(page);
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 2/i);
    await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results, s.completedSetNumber]), [2, 0, [], 1]);
    note('At 00:05 on the next day, Daily #2 opens with Start');
    await settle(page);
    await page.goto(`${origin}/?puzzles=1`);
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 2/i);
    note('?puzzles=1 opens the same run');
    await page.getByRole('button', { name: 'Home' }).click();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Home removes the puzzle screens');
    assert.ok(!/[?&](daily|puzzles)=/.test(page.url()), `the link loses its puzzle value: ${page.url()}`);
    assert.deepEqual(await saveWrites(page), [], 'the desktop run writes no saved game');
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null);
    note('0 writes to kingdown.save and the game settings at each size');
    await context.close();
  }

  // An upgrade can open Home before the worker takes control. Its reader must survive an offline reload.
  if (engine(browser) === 'chromium') {
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { seed: completed, phone: true });
    const readers = [];
    page.on('request', request => { if (/\/daily-save-[^/]+\.js$/.test(request.url())) readers.push(request.url()); });
    await page.goto(`${origin}/`);
    await page.locator('.home-daily-tick').waitFor({ state: 'attached' });
    // A first install waits for a board, or for 30 s with no board (at-rest.ts): this Home has none.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 45_000 });
    const missing = await page.evaluate(async urls =>
      (await Promise.all(urls.map(async url => await caches.match(url) ? '' : url))).filter(Boolean), readers);
    assert.deepEqual(missing, [], 'Home keeps the Daily save reader offline after a v1 upgrade');
    assert.equal(await page.locator('.kd-daily-scrim').count(), 0);
    note('Home shows the v1 tick and keeps the save reader offline before the first visit to Daily');
    await context.close();
  }

  // 4. A 390x844 phone: the Start folio, a wrong move and a solve, with the layout checks at each step.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { phone: true });
    await page.goto(`${origin}/`);
    await page.locator('.home-hero-new').click();
    // Play opens New Game; Start game there starts the solo game.
    await page.locator('dialog.new-game-panel[open]').getByRole('button', { name: 'Start game', exact: true }).click();
    await gameReady(page);
    await move(page, 'e2', 'e4');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.moves?.length > 0);
    await settle(page);
    await page.goto(`${origin}/?puzzles=1`);
    const localSave = await page.evaluate(() => localStorage.getItem('kingdown.save'));
    assert.ok(localSave, 'the device has a local game to preserve');
    await page.locator('.kd-daily-start').waitFor();
    await noFaults(page, 'the Start folio at 390');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Start', 'the focus is on Start');
    assert.match(await page.locator('.kd-daily-start').innerText(), /A wrong move costs a heart\. You can keep trying at zero hearts\./);
    await shot(page, 'review-01-daily-set1-folio-390.png');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await noHudOverlap(page);
    await noFaults(page, 'puzzle 1 at 390');
    assert.equal(await flipped(page), true, 'the Black puzzle turns the board at 390');
    await shot(page, 'review-02-daily-set1-hook-390.png');
    // The planted trap: the board tells its own reason, not the general line.
    await play(page, TRAP.steps);
    await page.locator('.play-toast', { hasText: TRAP.why }).waitFor({ timeout: 10_000 });
    await page.locator('[aria-live]', { hasText: TRAP.why }).first().waitFor({ state: 'attached', timeout: 5_000 }); // the message is announced
    assert.equal(await page.locator('.play-toast', { hasText: WRONG }).count(), 0, 'the trap does not show the general line');
    await noFaults(page, 'the trap message at 390');
    await shot(page, 'review-03-daily-trap-feedback-390.png');
    note(`390x844: the planted trap (Black Archer e2 to f2) shows its reason "${TRAP.why}", not the general line`);
    // With reduced motion the message still closes by itself (4 s), so it never stays over the board.
    await page.locator('.play-toast').waitFor({ state: 'detached', timeout: 8_000 });
    await puzzleOn(page, 0);
    await play(page, SET_ONE[0].steps);
    await page.waitForFunction(() => document.querySelector('.kd-daily-hud .kd-gauntlet-seal')?.dataset.status === 'won-retry', null, { timeout: 10_000 });
    await noFaults(page, 'the pause after a solve at 390');
    await page.waitForFunction(() => /Seal I · Warm-up: solved\./.test(document.querySelector('.play-daily-goal')?.textContent ?? ''), null, { timeout: 10_000 });
    await noFaults(page, 'the cheer in the narrator at 390');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message over puzzle 2 at 390');
    await noFaults(page, 'puzzle 2 at 390');
    note('390x844: the Start folio, the strip, the trap message (in a live region), the solve and the cheer in the narrator: no overlap, every hit area 44 px or more, no sideways scroll');
    await assertSilent(page, 'step 4, 390x844');
    // The browser Back button on a puzzle board goes to Home and removes the puzzle screens.
    await page.goBack();
    await page.locator('.play-home').waitFor();
    await page.waitForFunction(() => !document.querySelector('[class*="kd-daily"]') && !document.documentElement.dataset.gauntlet, null, { timeout: 10_000 });
    await page.goForward();
    assert.equal(new URL(page.url()).searchParams.get('puzzles'), '1');
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).click();
    await puzzleOn(page, 1);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), localSave, 'Back and Forward preserve the local save');
    assert.deepEqual(await saveWrites(page), [], 'the Daily document does not write the local game');
    note('390x844: Back opens Home and removes the Daily screens. Forward restores ?puzzles=1 at puzzle 2 and preserves the local save');
    await leaveToHome(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), localSave);
    note('390x844: Home opens and keeps the saved local match intact');
    await context.close();
  }

  // 5. A 390x844 phone with its text at 150%.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { phone: true, text: 1.5 });
    await page.goto(`${origin}/?daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await noFaults(page, 'the Start folio at 390, text 150%', { fit: true });
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await noFaults(page, 'puzzle 1 at 390, text 150%');
    await assertSilent(page, 'step 5, 390x844 at 150%');
    await shot(page, '08-puzzle1-phone-390-text150.png');
    await page.setViewportSize({ width: 375, height: 667 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await noFaults(page, 'puzzle 1 at 375, text 150%');
    await shot(page, '08-puzzle1-phone-375-text150.png');
    await context.close();
    // The smallest phone: 375x667 with the text at 150% (Home went off this screen before the fix).
    const seeded = await open({ width: 375, height: 667 }, at(0), { phone: true, text: 1.5, seed: completed });
    await seeded.page.goto(`${origin}/?daily=1`);
    await seeded.page.locator('.kd-daily-chronicle').waitFor();
    await noFaults(seeded.page, 'the Chronicle at 375x667, text 150%', { fit: true });
    await shot(seeded.page, '09-chronicle-phone-375-text150.png');
    note('text at 150%: the strip title stays centred in its row at 390x844; the Start folio (390x844) and the Chronicle (375x667) fit with both actions in view');
    await seeded.context.close();
  }

  // On the smallest screen, system text enlargement must leave the number, seals and way back visible.
  {
    const saved = JSON.stringify({ ...JSON.parse(completed), activeSetNumber: 23, puzzleIndex: 2, results: ['retry', 'clean'] });
    const { context, page } = await open({ width: 320, height: 568 }, at(23), { phone: true, text: 1.5, seed: saved });
    await page.goto(`${origin}/?daily=1`);
    const folio = page.locator('.kd-daily-scrim .kd-gauntlet-folio');
    const fits = async screen => {
      await page.evaluate(() => document.fonts.ready);
      await noFaults(page, screen, { fit: true });
      assert.equal(await folio.evaluate(el => el.scrollHeight - el.clientHeight), 0, screen + ' fits without scrolling the whole sheet');
    };
    await page.locator('.kd-daily-start').waitFor();
    await fits('Daily #24, 320x568 at 150%');
    await page.getByRole('button', { name: 'Earlier sets' }).click();
    await fits('Earlier sets, 320x568 at 150%');
    await page.getByRole('button', { name: 'Daily #23, 22 Dec 2026, continue puzzle 3' }).click();
    await fits('Daily #23, 320x568 at 150%');
    await page.getByRole('button', { name: 'Continue · Puzzle 3' }).waitFor();
    await context.close();
    note('320x568 at 150%: Start, Earlier sets and a resumed set keep their title and actions in view');
  }

  // 6. WebKit at 390x844: the strip, the Chronicle and the share PNG.
  let safari = null;
  try { safari = await webkit.launch(); } catch (error) { console.log(`--  WebKit is not installed here (${error.message.split('\n')[0]}): step 6 does not run`); }
  if (safari) {
    try {
      const fresh = await open({ width: 390, height: 844 }, at(0), { use: safari, noShare: true });
      await fresh.page.goto(`${origin}/?daily=1`);
      await fresh.page.locator('.kd-daily-start').waitFor();
      await noFaults(fresh.page, 'the Start folio in WebKit');
      await fresh.page.getByRole('button', { name: 'Start', exact: true }).click();
      await puzzleOn(fresh.page, 0);
      await noHudOverlap(fresh.page);
      await noFaults(fresh.page, 'puzzle 1 in WebKit');
      await assertSilent(fresh.page, 'step 6, WebKit puzzle 1');
      await fresh.context.close();
      const { context, page } = await open({ width: 390, height: 844 }, at(0), { use: safari, noShare: true, seed: completed });
      await page.goto(`${origin}/?daily=1`);
      await page.locator('.kd-daily-chronicle').waitFor();
      await noFaults(page, 'the Chronicle in WebKit', { fit: true });
      await shot(page, '10-chronicle-webkit-390.png');
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Share result' }).click();
      const png = join(out, '11-share-card-webkit-1200x630.png');
      await (await download).saveAs(png);
      assert.deepEqual(pngSize(png), { width: 1200, height: 630 });
      assert.ok(readFileSync(png).length > 50_000, 'the WebKit share PNG has the drawn card');
      assert.match(await page.locator('.kd-daily-share-status').innerText(), /^Picture saved\./);
      assert.equal(await page.evaluate(() => document.activeElement?.closest('.kd-daily-chronicle') != null), true, 'the focus stays on the Chronicle after the share');
      await assertSilent(page, 'step 6, WebKit share');
      await page.keyboard.press('Escape');
      await page.locator('.play-home').waitFor();
      assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Escape closes the Chronicle');
      note('WebKit 390x844: the strip and the sheets with no overlap, a 1200x630 share PNG, the status line, the focus back on the Chronicle, Escape to Home');
      await context.close();
    } finally { await safari.close(); }
  }

  // 7. Leave while the board code loads: the check holds the board chunks until Leave is pressed.
  {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    let release, held = 0;
    const gate = new Promise(done => { release = done; });
    // The board code is the board-api chunk (loadBoardCode in main.ts); the Learn and Daily code does not need it.
    await page.route(/\/assets\/board-api-[^/]*\.js$/, async route => { held++; await gate; await route.continue(); });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.locator('.kd-daily-hud').waitFor();
    assert.ok(held > 0, 'the check holds at least one board chunk');
    assert.notEqual(await page.evaluate(() => document.body.dataset.page), 'game', 'the board waits for its code');
    await page.locator('.kd-daily-hud .kd-gauntlet-leave').click();
    const loaded = page.waitForResponse(/\/assets\/board-api-[^/]*\.js$/, { timeout: 15_000 });
    release();
    await page.locator('.play-home').waitFor();
    await loaded;
    await page.waitForTimeout(2500);
    const after = await page.evaluate(() => ({ page: document.body.dataset.page, hud: !!document.querySelector('.kd-gauntlet-hud'), search: location.search }));
    assert.deepEqual(after, { page: 'home', hud: false, search: '' }, `Leave in the board load: ${JSON.stringify(after)}`);
    const stray = (await writes(page)).filter(w => ['kingdown.save', 'kingdown.sync'].includes(w.key));
    assert.deepEqual(stray, [], 'Leave in the board load writes no kingdown.save and no kingdown.sync');
    note(`375x667: Leave while the board code loads (the board code held) goes Home; no normal game opens, no kingdown.save or kingdown.sync write`);
    await context.close();
  }

  // 8. At 150% text on mobile Chromium, the goals fit in the strip and the cheers fit in the narrator.
  if (engine(browser) === 'chromium') {
    const { context, page } = await open({ width: 375, height: 667 }, at(0), { phone: true, text: 1.5, adjustOnly: true });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    for (const index of [0, 1, 2]) {
      await puzzleOn(page, index);
      assert.equal(await page.locator('.play-toast').count(), 0, `no message over puzzle ${index + 1}`);
      await noHudOverlap(page);
      assert.ok(await page.locator('.play-daily-goal').evaluate(goal => goal.scrollHeight <= goal.clientHeight + 1), `375x667 text 150%: the prompt of puzzle ${index + 1} fits in the strip`);
      if (index === 2) break;
      await play(page, SET_ONE[index].steps);
      await page.waitForFunction(i => new RegExp(`Seal ${['I', 'II'][i]} · [^:]+: solved`).test(document.querySelector('.play-daily-goal')?.textContent ?? ''), index, { timeout: 10_000 });
      await noFaults(page, `the cheer of puzzle ${index + 1} at 375, text 150%`);
      const cheer = await narratorFit(page);
      assert.ok(cheer && cheer.bottom <= cheer.clip + .5, `375x667 text 150%: the cheer of puzzle ${index + 1} ${JSON.stringify(cheer)} is whole in the narrator`);
      const next = await nextPuzzle(page).boundingBox();
      assert.ok(next && cheer.bottom <= next.y, 'the explanation ends above Next puzzle');
      const own = await page.evaluate(() => { const r = document.querySelector('.play-reader').getBoundingClientRect(), o = document.querySelector('.play-own'); return { reader: r.bottom, own: o && getComputedStyle(o).visibility !== 'hidden' ? o.getBoundingClientRect().top : null }; });
      assert.ok(own.own === null || own.reader <= own.own + .5, `the grown narrator (bottom ${own.reader}) stays above the own seat (${own.own})`);
      await nextPuzzle(page).click();
    }
    await shot(page, '12-puzzle3-phone-375-adjust150.png');
    await assertSilent(page, 'step 8, 375x667 at text-size-adjust 150%');
    assert.deepEqual(await saveWrites(page), []);
    note('375x667 with text-size-adjust 150%: each prompt fits in the strip, each cheer fits in the narrator, and no message goes over the next board');
    await context.close();
  } else console.log(`--  ${engine(browser)}: the text-size-adjust cell runs in Chromium only (no mobile context)`);

  /** A stored run at set `set`, puzzle `index` (0-based), with the earlier puzzles of the set solved clean. */
  const seedAt = (set, index) => JSON.stringify({ ...JSON.parse(completed), activeSetNumber: set, puzzleIndex: index, results: Array(index).fill('clean'), missed: false, heartsLeft: 2 });

  // A short phone has room for a match board and the complete power and turn labels.
  {
    const { context, page } = await open({ width: 375, height: 553 }, at(23), { phone: true });
    await page.goto(`${origin}/?daily=1&set=24&puzzle=1`);
    await puzzleOn(page, 0);
    await noHudOverlap(page, 24);
    await noFaults(page, '375x553 with Freeze');
    assert.ok((await page.locator('.play-grid').boundingBox()).width >= 264, // 8 squares of 33 whole pixels in the Pixel look
      'the power leaves a match-sized board');
    const power = await page.locator('.play-own .play-power-copy').boundingBox();
    assert.ok(power && power.width > 1, 'the power has its name beside the coin');
    await shot(page, 'daily-short-phone.png');
    await context.close();
  }

  // 9. Set 7, the Crown in three turns: Black, the Shadow King's Death Touch, and the countdown after each Bot reply.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(6), { phone: true, seed: seedAt(7, 2) });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Continue · Puzzle 3', exact: true }).click();
    await puzzleOn(page, 2, 'Checkmate in 3');
    assert.equal(await flipped(page), true, 'the Black Crown turns the board');
    assert.ok(await page.locator('.play-power').count() > 0, 'the Black King shows its power');
    await play(page, ['f5', 'g4', 'end', { now: 'Checkmate in 2' }]);
    assert.match(await labelOf(page, 'g2'), /Archer/i, 'the Bot replies with its longest defence: the Archer to g2');
    assert.equal(await flipped(page), true, 'the board stays turned after the Bot reply');
    await noFaults(page, 'the Crown after the Bot reply at 390');
    // The tray shows no log. The Menu keeps it, and the stud of the match beam stands clear of Death Touch and the Guide.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Move history', exact: true }).click();
    const log = page.locator('.history-dialog[open]');
    await log.waitFor();
    assert.match(await log.innerText(), /Spirit King\s+[^\n]*Archer/, 'the log names the king who replied');
    await page.keyboard.press('Escape');
    await log.waitFor({ state: 'detached' });
    const stud = await page.locator('.play-beam .beam-stud').boundingBox();
    for (const name of ['.play-own .play-power', '.play-turn .play-book']) {
      const disc = await page.locator(name).boundingBox();
      assert.ok(stud && disc && (stud.y + stud.height <= disc.y + 1 || stud.x >= disc.x + disc.width), `the stud clears ${name}`);
    }
    await shot(page, 'review-05-daily-multiturn-crown-390.png');
    await play(page, ['g4', 'h3', 'end', { now: 'Checkmate in 1' }]);
    assert.match(await labelOf(page, 'h2'), /Archer/i, 'the Archer blocks on h2');
    await play(page, ['h3', 'h2', 'end']);
    await page.locator('.kd-daily-chronicle').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.kd-daily-chronicle .kd-daily-cheer').innerText(), /^Seal III · Crown: solved clean\. Approach first\./);
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.results, s.completedSetNumber]), [7, ['clean', 'clean', 'clean'], 7]);
    await noFaults(page, 'the Chronicle at 390', { fit: true });
    await shot(page, 'review-07-daily-chronicle-390.png');
    assert.deepEqual(await saveWrites(page), []);
    note('390x844, Daily #7: the Black Crown in three turns: King f5 to g4, the Bot replies, "Checkmate in 2"; King g4 to h3, "Checkmate in 1"; Death Touch on h2 mates; the Chronicle shows three seals and the cheer');
    await assertSilent(page, 'step 9, Daily #7');
    await context.close();
  }

  // 10. ?daily=1&set=2: a preview in memory. The stored run stays as it is, and Leave drops the preview value.
  {
    const seed = seedAt(1, 1);
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { phone: true, seed });
    await page.goto(`${origin}/?daily=1&set=2`);
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-gauntlet-tag').innerText(), /Set 2/i);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0, 'Checkmate in 1');
    await noHudOverlap(page, 2);
    assert.equal(await flipped(page), true, 'set 2, puzzle 1 is Black to move');
    await play(page, ['h3', 'h2', 'end']);
    await page.locator('.play-toast', { hasText: 'The black rook lands beside the white King.' }).waitFor({ timeout: 10_000 });
    assert.deepEqual((await writes(page)).filter(w => w.key === KEY), [], 'the preview writes no stored run');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), seed, 'the stored run stays as it is');
    await leaveToHome(page);
    assert.ok(!/[?&]set=/.test(page.url()), `Leave drops the preview value: ${page.url()}`);
    assert.deepEqual(await saveWrites(page), []);
    note('390x844, ?daily=1&set=2: the preview opens Daily #2 in memory; a wrong move writes no stored run; Leave drops daily and set');
    await context.close();
  }

  // 11. A Black puzzle with cards (set 2, Seal II): the board turns and the Black hand shows its cards.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(1), { phone: true, seed: seedAt(2, 1) });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Continue · Puzzle 2', exact: true }).click();
    await puzzleOn(page, 1, 'Checkmate in 1');
    assert.equal(await flipped(page), true, 'the Black card puzzle turns the board');
    for (const card of ['Salvation', 'Strike']) assert.ok(await page.locator('.play-card').filter({ hasText: card }).count() > 0, `the Black hand shows ${card}`);
    const rule = page.getByText('Tap a card to read its rule.', { exact: true });
    assert.ok(await rule.isVisible(), 'the tip names neither card before the choice');
    await noFaults(page, 'the Black card puzzle at 390');
    await shot(page, 'review-04-daily-black-to-move-390.png');
    note('390x844, Daily #2 Seal II: Black to move on a turned board, with the Black hand (Salvation, Strike)');
    await context.close();
  }

  // A check and a card rule share the same short space on a phone.
  for (const [width, height] of [[320, 568], [390, 844]]) {
    const { context, page } = await open({ width, height }, at(5), { phone: true, text: 1.5 });
    await page.goto(`${origin}/?daily=1&set=6&puzzle=1`);
    await puzzleOn(page, 0, 'Find the only move that holds the draw.');
    const reader = page.locator('.play-game .play-narr-copy');
    assert.match(await reader.innerText(), /Check[\s\S]*Burn .*capture/i);
    const bottom = await reader.evaluate(node => node.getBoundingClientRect().bottom);
    const hand = await page.locator('.play-card:visible').first().boundingBox();
    assert.ok(bottom <= hand.y, 'the first card stays below the check and the whole rule');
    note(`${width}x${height} with larger text: a check and the opening card rule stay above the hand`);
    await context.close();
  }

  // 12. The desktop Crown of set 24 (a Hall of Fame board).
  {
    const { context, page } = await open({ width: 1280, height: 800 }, at(23), { seed: seedAt(24, 2) });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Continue · Puzzle 3', exact: true }).click();
    await puzzleOn(page, 2, 'Checkmate in 2');
    await noHudOverlap(page, 24);
    await noFaults(page, 'the Crown of set 24 at 1280');
    await shot(page, 'review-08-daily-desktop-crown-1280.png');
    note('1280x800, Daily #24: the Crown opens with its prompt and hand');
    await context.close();
  }

  assert.deepEqual(errors, [], 'no console or page error');
  note('silent: in each step with a click, sound went only through the gain of 0, and no connection reached the speakers');
  note(`0 console errors, 0 page errors${resizeNotes || cancelNotes ? ` (WebKit: ${resizeNotes} ResizeObserver loop notes and ${cancelNotes} cancelled sound loads, not errors)` : ''}`);
  console.log(`\nverify-daily-puzzles: ${results.length} checks passed. Pictures in ${out}`);
} catch (error) {
  console.error(error);
  if (errors.length) console.error(`errors:\n${errors.join('\n')}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
