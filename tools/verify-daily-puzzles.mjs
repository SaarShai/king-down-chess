// The Daily Puzzles in the built game page (src/interface/daily-puzzles/ and its seams in main.ts).
// It starts its own `vite preview` of dist/ on a free loopback port and stops it at the end. The page clock is fixed,
// so the next-day rules run in seconds.
//   1. The default page (/) at 375x667 and 1280x800: no puzzle node, chunk or storage key, no error.
//   A puzzle has the screen of a match: the goal and one line lie on the paper (.task-paper), the seals
//   stand on the rival's side (.task-run), and the round Menu has the one way out.
//   2. 375x667: ?daily=1, Start, puzzle 1 (Black to move: the board turns) solved by real clicks, and three days later
//      the new set opens with the earlier seals preserved. Home in the Menu leaves the puzzle.
//   3. 1280x800: the Start folio, a wrong move (Rule C: three words, the move goes back, no count of tries), the
//      three puzzles of Season 1 set 1 solved by real clicks (a Black mate, the only save by the 50-move draw, and the
//      Crown in two turns: the Bot replies and the goal counts down), the Chronicle, the 1200x630 share PNG, the
//      Chronicle again on the same day, and the next local date opens set 2. ?puzzles=1 opens the same run.
//   4. 390x844 (a phone): the Start folio, the planted trap (the same words, no reason) and a solve. The goal
//      keeps its place from the turn over the wrong move to the solution. No part of the screen overlaps another, no
//      word is cut, every action is 44 px or more to a finger, the page does not scroll sideways. The browser Back
//      button on a puzzle board goes to Home. Forward opens the saved run for either link.
//   5. The phone's text at 150%: at 390x844 and 375x667 the paper shows its whole goal, and the Start folio fits; at 375x667 the
//      Chronicle fits with both actions in view.
//   6. WebKit at 390x844: puzzle 1, the Chronicle, and a 1200x630 share PNG (download and copy) with the status line.
//   7. The board code loads (held by the check): Home stays in view under the strip. Back, or the Friend door of this Home,
//      leaves the puzzle: no puzzle and no normal game opens or saves later.
//   8. 375x667 with the phone's text at 150% by text-size-adjust only (mobile Chromium): each prompt, the words after a wrong move and each solution
//      is whole on the paper, and no message goes over the next board. The puzzle menu has no Resign (step 3).
//   9. 390x844, set 7: the Crown in three turns with Black and its King's power: the goal counts down after each
//      Bot reply ("Checkmate in 2", "Checkmate in 1"), Death Touch finishes it, and the Chronicle shows the cheer.
//  10. 390x844, ?daily=1&set=2: a preview of set 2 in memory: no write of the stored run, and Home drops the value.
//  11. 390x844: a Black puzzle with cards (set 2, Seal II): the board turns and the Black hand shows.
//  12. 1280x800: the Crown of set 24 (a Hall of Fame board).
//      WebKit is optional: when it is not installed, the check says so and the other steps still count.
//   No write of kingdown.save or the game settings at any step. No console or page error.
//   A layout fault does not stop the run: the check prints it with "!!" and fails at the end with all of them.
// Usage: npm run check:browser daily-puzzles, or npm run build && node tools/verify-daily-puzzles.mjs [--out <folder>]
// (default: $TMPDIR/kingdown-daily-puzzles-shots)
// DAILY_PUZZLES_PORT=<port> sets the preview port (default: a free loopback port).
// PLAYABLE_BROWSER=webkit runs steps 1 to 5 in WebKit; the clipboard text is then read in Chromium only.
// PLAYABLE_SOFTWARE_GL=1 makes Chromium draw WebGL in software, as on the CI runner.
// Every browser is silent (lib/silent.mjs).
import { startBotMatch } from './lib/screen-names.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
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
const SAVE_KEYS = ['kingdown.save', 'kingdown.arrange', 'kingdown.side', 'kingdown.game-options', 'kingdown.game-type'];
// Set 1 of Season 1 (src/puzzles/season-1.json): the clicks of each solution, and the goal of each puzzle, and how
// the paper says the solution (`done` and `explanation`). `end`: End turn; `now`: the Bot replies and the goal counts down.
const SET_ONE = [
  { steps: ['e2', 'f3', 'end'], prompt: 'Checkmate in 1', done: 'Checkmate', explanation: 'The Archer checks h1 from f3.' }, // Black to move
  { steps: ['b1', 'a2', 'end'], prompt: 'Get a draw this turn', done: 'Solved', explanation: 'The Guard blocks the check at halfmove one hundred.' }, // the 50-move draw
  { steps: ['f6', 'g6', 'end', { now: 'Checkmate in 1' }, 'g6', 'h7', 'end'], prompt: 'Checkmate in 2' },
];
// Puzzle 1 of set 1: the planted trap and another move that misses check.
const TRAP = { steps: ['e2', 'f2', 'end'] };
const PLAIN_WRONG = { steps: ['e2', 'd2', 'end'] };
const WRONG = 'Not this move.';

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
    Storage.prototype.setItem = function (key, value) {
      // On Back, Home reapplies the same setup. Count every changed option and every match write, even a repeated one.
      if (key !== 'kingdown.game-options' || this !== localStorage || this.getItem(key) !== String(value))
        window.__writes.push({ key, local: this === localStorage, size: String(value).length });
      return set.call(this, key, value);
    };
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
/** Wait until puzzle `index` (0-based) is on the board, with its goal on the paper and your side in view. */
async function puzzleOn(page, index, prompt = SET_ONE[index].prompt) {
  await page.waitForFunction(i => document.querySelectorAll('.kd-daily-hud .kd-gauntlet-seal')[i]?.dataset.status === 'current', index, { timeout: 15_000 });
  await gameReady(page);
  // A wait that starts in the moment of a browser Back or Forward can sleep for good, although the goal is there: ask again.
  // After a wrong move the goal waits under "Not this move." until the next press.
  for (let tries = 1; ; tries++) try { await page.locator('.task-paper .task-goal', { hasText: prompt }).waitFor({ state: await page.locator('.trap-why').count() ? 'attached' : 'visible', timeout: 4_000 }); break; } catch (error) { if (tries === 4) throw error; }
  assert.equal(await page.locator('.task-goal').textContent(), prompt, 'the paper has the whole goal and nothing more');
  // Why a move was wrong takes the place of this line until the next press.
  if (!await page.locator('.trap-why').count()) assert.equal(await page.locator('.task-line').innerText(), `You play ${await flipped(page) ? 'Black' : 'White'}`, 'the paper names your side');
}
/** Puzzle `index` of set 1 is solved: the paper says the result and how, and Next puzzle has the place of End turn. */
async function solvedOn(page, index) {
  const { done, explanation } = SET_ONE[index];
  await page.locator('.play-game[data-state=result] .task-line', { hasText: explanation }).waitFor({ timeout: 10_000 });
  assert.equal(await page.locator('.task-goal').innerText(), done, `the paper says ${done}`);
  await nextPuzzle(page).waitFor();
  assert.equal(await page.locator('.play-turn-buttons button:visible').count(), 0, 'End turn and Undo leave their place to Next puzzle');
}
/** After a wrong move: three words on the paper, in the place of the goal, until the next press. */
async function wrongOn(page) {
  await page.locator('.task-paper .task-words > .trap-why').waitFor({ timeout: 10_000 });
  assert.deepEqual(await page.locator('.trap-why').allInnerTexts(), [WRONG], 'the paper says only that');
  assert.equal(await page.locator('.task-goal:visible, .task-line:visible').count(), 0, 'no goal and no reason beside it');
}
/** The clicks of a line: a square, `end` (End turn), `{ use }` (a card or the King's power), `{ now }` (the goal after the Bot's reply). */
async function play(page, steps) {
  for (const s of steps) {
    if (s === 'end') await page.getByRole('button', { name: 'End turn' }).click();
    else if (typeof s === 'string') await square(page, s).click();
    else if (s.use) await page.locator('.play-card, .play-power').filter({ hasText: s.use }).first().click();
    else if (s.now) { await page.locator('.task-goal', { hasText: s.now }).waitFor({ timeout: 15_000 }); await gameReady(page); }
  }
}
/** The board shows Black at the bottom: rank 1 is above rank 8. */
const flipped = async page => { const [a1, a8] = await Promise.all(['a1', 'a8'].map(name => square(page, name).boundingBox())); return a1.y < a8.y; };
/** The one way out of a puzzle: Home in the round Menu of the match. */
async function leaveToHome(page) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const way = page.locator('.game-menu').getByRole('button', { name: 'Home', exact: true });
  await way.waitFor();
  const { width, height } = await way.boundingBox();
  assert.ok(width >= 43.5 && height >= 43.5, `Home in the Menu has a ${width}x${height} px hit area`);
  await way.click();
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

/** One screen: the goal on the paper, the steps of the run on the rival's side, and one way out, the Menu of the match. */
async function matchScreen(page, set = 1) {
  for (const [selector, what] of [['.task-run > .kd-daily-hud', 'the steps of the run stand on the rival\'s side'], ['.task-run .kd-gauntlet-seals', 'the seals'],
    ['.task-paper .task-goal', 'the goal lies on the paper'], ['.play-menu-button', 'one Menu']]) {
    assert.equal(await page.locator(selector).count(), 1, `${what}: one time`);
    assert.ok(await page.locator(selector).isVisible(), `${what}: in view`);
  }
  assert.equal(await page.locator('.kd-gauntlet-heart, .kd-gauntlet-hearts').count(), 0, 'a puzzle has no hearts');
  assert.equal(await page.locator('.kd-daily-hud button, .kd-gauntlet-leave').count(), 0, 'the strip has no second way out');
  assert.match((await page.locator('.kd-daily-hud').innerText()).replace(/\s+/g, ' '), new RegExp(`^DAILY #${set}\\b`, 'i'));
  await noFaults(page, `Daily #${set} at ${page.viewportSize().width}x${page.viewportSize().height}`);
}

/**
 * The layout faults on the screen now: parts of the puzzle screen that overlap, words cut at the edge of the paper, of
 * the place of the words or of the screen, a strip wider than its place, a sheet above the screen, sheet parts that
 * overlap, a message under the strip, a button off the screen, a hit area under 44 x 44 px on a phone (a ::before
 * counts; the part above the screen does not), and a page that scrolls sideways. `fit`: both sheet actions are in the
 * screen with no scroll.
 */
async function layoutFaults(page, { fit = false } = {}) {
  return page.evaluate(async fit => {
    await document.fonts.ready;
    const faults = [], W = innerWidth, H = innerHeight;
    const shown = n => n.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      && n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0;
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const name = n => `${n.className || n.tagName} "${n.textContent.trim().slice(0, 24)}"`;
    if (document.documentElement.scrollWidth > W + 1) faults.push(`the page scrolls sideways (${document.documentElement.scrollWidth} px)`);
    const hud = document.querySelector('.play-game .kd-daily-hud');
    // The painted board hides the DOM strip. Continue checking all visible controls on that board.
    if (hud && (shown(hud) || hud.closest('[data-sword][data-tasked]'))) {
      // The board leans back: its grid is a flat box and higher than the squares that are drawn. Only the round face of Menu can be hit, not the corners of its box.
      const area = n => {
        if (n.matches('.play-menu-button')) { const { left, top, right, bottom } = n.getBoundingClientRect(), corner = (right - left) * .15; return { left: left + corner, top: top + corner, right: right - corner, bottom: bottom - corner }; }
        if (!n.matches('.play-grid')) return n.getBoundingClientRect();
        const boxes = [...n.querySelectorAll('.play-square')].map(cell => cell.getBoundingClientRect());
        return { left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)), right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom)) };
      };
      const pairs = (parts, what) => parts.forEach((a, i) => parts.slice(i + 1).forEach(b => {
        // A single painted scroll holds the reader and goal. Check both against every other control.
        const scroll = '.play-game[data-sword][data-tasked] > :is(.task-paper, .play-reader:not([data-floating=true]))';
        if (a.parentElement === b.parentElement && a.matches(scroll) && b.matches(scroll)) return;
        if (overlap(area(a), area(b)) > .5) faults.push(`${what} overlap: ${name(a)} / ${name(b)}`);
      }));
      pairs([...hud.children].filter(shown), 'strip parts');
      // The two kings stand behind the strip and the paper, so they are not in this list.
      pairs([...document.querySelectorAll('.play-menu-button, .play-opponent-name, .kd-daily-hud, .play-grid, .task-paper, .play-reader, .play-own :is(.play-power, .play-book, .play-card), .play-turn-buttons button, .kd-daily-next-puzzle')].filter(shown), 'parts of the screen');
      const box = hud.getBoundingClientRect(), place = hud.parentElement.getBoundingClientRect();
      if (box.left < place.left - .5 || box.right > place.right + .5) faults.push(`the strip (${Math.round(box.width)} px) is wider than its place (${Math.round(place.width)} px)`);
      for (const seal of hud.querySelectorAll('.kd-gauntlet-seal')) {
        if (seal.scrollHeight > seal.clientHeight + 1) faults.push(`number outside seal: ${seal.textContent}`);
      }
      for (const button of document.querySelectorAll('.play-turn-buttons button, .kd-daily-next-puzzle')) {
        const label = button.querySelector('[data-button-label]');
        if (!label || !shown(button) || !shown(label)) continue;
        const b = button.getBoundingClientRect(), r = label.getBoundingClientRect();
        if (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1) {
          faults.push(`label outside button: ${label.textContent}`);
        }
      }
      // Each block with words on the paper and in the place of the words, against each box that clips it and the screen.
      const blocks = new Set();
      for (const n of document.querySelectorAll(':is(.task-words, .play-reader) *')) {
        if (!shown(n) || ![...n.childNodes].some(c => c.nodeType === 3 && c.data.trim())) continue;
        let block = n;
        while (getComputedStyle(block).display === 'inline') block = block.parentElement;
        if (shown(block) && block.getBoundingClientRect().width > 1) blocks.add(block);
      }
      for (const words of blocks) {
        const r = words.getBoundingClientRect(), edge = { top: 0, left: 0, right: W, bottom: H };
        for (let p = words.parentElement; p; p = p.parentElement) {
          if (getComputedStyle(p).overflowY === 'visible') continue;
          const b = p.getBoundingClientRect(), top = b.top + p.clientTop, left = b.left + p.clientLeft;
          edge.top = Math.max(edge.top, top); edge.left = Math.max(edge.left, left);
          edge.bottom = Math.min(edge.bottom, top + p.clientHeight); edge.right = Math.min(edge.right, left + p.clientWidth);
        }
        const over = Math.max(edge.top - r.top, r.bottom - edge.bottom, edge.left - r.left, r.right - edge.right, words.matches('.task-replay') ? 0 : words.scrollWidth - words.clientWidth - .5); // Replay has a hit area wider than its word
        if (over > .5) faults.push(`words cut by ${Math.round(over)} px ${words.closest('.task-paper') ? 'on the paper' : 'under the board'}: ${name(words)}`);
      }
      const toast = document.querySelector('.play-toast');
      if (toast && shown(toast) && overlap(toast.getBoundingClientRect(), box) > 0) faults.push('the message is under the strip');
    }
    const sheet = document.querySelector('.kd-daily-scrim .kd-gauntlet-folio');
    if (sheet) {
      const r = sheet.getBoundingClientRect();
      if (r.top < -.5) faults.push(`the sheet starts above the screen (${Math.round(r.top)} px)`);
      const parts = [...sheet.querySelectorAll('.kd-gauntlet-actions > *, .kd-daily-big-seal, .kd-gauntlet-trail-stop, .kd-gauntlet-title, .kd-daily-cheer')].filter(shown);
      parts.forEach((a, i) => parts.slice(i + 1).forEach(b => { if (overlap(a.getBoundingClientRect(), b.getBoundingClientRect()) > 1) faults.push(`sheet parts overlap: ${name(a)} / ${name(b)}`); }));
      if (fit) for (const action of sheet.querySelectorAll('.kd-gauntlet-actions > .kd-button')) { const b = action.getBoundingClientRect(); if (b.bottom > H + .5 || b.top < 0) faults.push(`${name(action)} is not in the screen`); }
      if (document.querySelector('.play-toast')) faults.push('a message stays under the sheet');
    }
    for (const button of document.querySelectorAll('.play-menu-button, .play-own :is(.play-power, .play-book, .play-card), .play-turn-buttons button, .kd-daily-next-puzzle, .kd-daily-scrim button')) {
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
/** The layout faults of the whole run. One fault does not hide the next: the check fails at its end with all of them. */
const unfit = [];
const noFaults = async (page, step, options) => { for (const fault of await layoutFaults(page, options)) { unfit.push(`${step}: ${fault}`); console.log(`!!  ${step}: ${fault}`); } };
/** The goal keeps its place, so the eye finds it again after a wrong move and after the solution. The words of a wrong move stand in that place. */
const goalBox = async page => {
  await page.evaluate(() => document.fonts.ready);
  // On the painted board the visible goal is drawn on this scroll. Its transparent text nodes reflow independently.
  const scroll = page.locator('.play-game[data-sword][data-tasked] > .task-paper');
  if (await scroll.isVisible()) return scroll.boundingBox();
  return page.locator('.task-words > :is(.task-goal, .trap-why):visible').boundingBox();
};
function goalStays(first, now, when, sides = ['x', 'y', 'width', 'height']) {
  for (const side of sides) assert.ok(Math.abs(first[side] - now[side]) <= 1, `the goal keeps its place ${when}: ${JSON.stringify(first)}, then ${JSON.stringify(now)}`);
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

  // The painted Daily sheet on a phone starts the same first puzzle as the plain page.
  {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    await page.goto(`${origin}/?daily=1`);
    const sheet = page.getByRole('dialog', { name: 'Daily', exact: true });
    await sheet.getByRole('heading', { name: 'Daily Puzzles', exact: true }).waitFor();
    await sheet.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await matchScreen(page);
    assert.equal(await flipped(page), true, 'Black starts at the bottom in the hall');
    await context.close();
  }

  // Fixtures measuring the plain Start page and Chronicle request that Home explicitly.
  // 2. The phone: puzzle 1 by real clicks, then a three-day gap and a return to the original date.
  {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    await page.goto(`${origin}/?home=plain&daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await matchScreen(page);
    note('375x667: DAILY #1 and the seals stand on the rival\'s side, the goal lies on the paper, and Menu is the one way out');
    assert.equal(await flipped(page), true, 'a Black puzzle turns the board: Black at the bottom');
    assert.match(await labelOf(page, 'e2'), /Archer/i, 'the Black Archer is on e2');
    await shot(page, '02-puzzle1-phone-375.png');
    await play(page, SET_ONE[0].steps);
    await page.waitForFunction(() => document.querySelector('.kd-daily-hud .kd-gauntlet-seal')?.dataset.status === 'won-clean', null, { timeout: 10_000 });
    await solvedOn(page, 0);
    await page.waitForTimeout(2500);
    await noFaults(page, 'the solution of puzzle 1 at 375x667');
    assert.deepEqual(await seals(page), ['won-clean', 'locked', 'locked'], 'the next puzzle stays locked until Next puzzle is clicked');
    assert.match(await labelOf(page, 'f3'), /Archer/i, 'the solved board stays in view');
    assert.equal(await nextPuzzle(page).evaluate(button => button === document.activeElement), true, 'Next puzzle has focus');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results]), [1, 1, ['clean']]);
    assert.equal(await flipped(page), false, 'a White puzzle shows White at the bottom');
    note('375x667: puzzle 1, Black to move, on a turned board: solved by real clicks (Black Archer e2 to f3, End turn): a gold seal; puzzle 2 (White) opens unturned');
    await assertSilent(page, 'step 2, 375x667');
    await page.clock.setFixedTime(at(3));
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b3 Dec/);
    await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex]), [4, 0]);
    const earlier = page.getByRole('button', { name: 'Earlier sets', exact: true });
    await earlier.click();
    assert.deepEqual(await page.locator('.kd-daily-date').evaluateAll(rows => rows.map(row => row.dataset.number)), ['3', '2', '1']);
    const first = page.getByRole('button', { name: 'Daily #1, 30 Nov 2026, continue puzzle 2' });
    assert.equal(await first.locator('[data-status=solved]').count(), 1, 'the list shows the first seal');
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
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b3 Dec/);
    note('Earlier sets lists three dates in order, restores the saved seal and returns to Daily #4');
    await page.clock.setFixedTime(at(0));
    await page.reload();
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b30 Nov/);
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
    note('375x667: Home in the Menu opens Home and clears the Daily link with no local save');
    assert.deepEqual(await saveWrites(page), [], 'the phone run writes no saved game');
    await context.close();
  }

  // 3. The desktop: the whole set, the Chronicle, the share PNG, and the next date.
  {
    const { context, page } = await open({ width: 1280, height: 800 }, at(0), { noShare: true });
    await page.goto(`${origin}/?home=plain&daily=1`);
    await page.locator('.kd-daily-start').waitFor();
    await shot(page, '01-start-folio-1280.png');
    await noFaults(page, 'the Start folio at 1280');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await matchScreen(page);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('.game-menu').waitFor();
    assert.equal(await page.locator('.game-menu').getByRole('button', { name: 'Home', exact: true }).count(), 1, 'the puzzle menu has one Home');
    assert.equal(await page.getByRole('button', { name: 'Resign' }).count(), 0, 'the puzzle menu has no Resign');
    await page.keyboard.press('Escape');
    await page.locator('.game-menu').waitFor({ state: 'detached' });
    note('1280x800: the game menu of a Daily Puzzle has one Home and no Resign');
    // Rule C: a wrong move goes back with three words, and the strip does not count it.
    const before = await labelOf(page, 'e2'), strip = await page.locator('.kd-daily-hud').innerHTML();
    await play(page, PLAIN_WRONG.steps);
    // The words stay on the paper until the next touch.
    await wrongOn(page);
    await puzzleOn(page, 0);
    await noFaults(page, 'the words after a wrong move at 1280');
    assert.equal(await labelOf(page, 'e2'), before, 'the Archer is back on e2');
    assert.doesNotMatch(await labelOf(page, 'd2'), /Archer/i, 'd2 is empty again');
    assert.deepEqual(await stored(page).then(s => [s.puzzleIndex, s.missed, s.heartsLeft]), [0, true, 2]);
    assert.equal(await page.locator('.kd-daily-hud').innerHTML(), strip, 'the strip shows no wrong move');
    note(`Rule C in the page: e2 to d2 shows "${WRONG}", the move goes back, and the strip stays as it was`);
    await assertSilent(page, 'step 3, 1280x800');
    await play(page, SET_ONE[0].steps);
    // The solution stands on the paper of the solved board, not as a message over the next board. The seal by name is spoken.
    await page.locator('[aria-live]', { hasText: 'Seal I · Warm-up: solved.' }).first().waitFor({ state: 'attached', timeout: 10_000 });
    await solvedOn(page, 0);
    await noFaults(page, 'the solution of puzzle 1 at 1280');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message over puzzle 2');
    note('1280x800: the solution of puzzle 1 stands on the paper of the solved board; puzzle 2 opens with no message on it');
    assert.deepEqual(await seals(page), ['won-clean', 'current', 'locked']);
    note('1280x800: puzzle 1 solved after a wrong move: the same gold seal');
    await shot(page, '03-puzzle2-desktop-1280.png');
    await play(page, SET_ONE[1].steps);
    // The only save: the Guard blocks at the hundredth half-move, and the 50-move draw solves the puzzle.
    await solvedOn(page, 1);
    assert.equal((await seals(page))[1], 'won-clean', 'the strip shows the gold seal');
    await noFaults(page, 'the solution of puzzle 2 at 1280');
    assert.deepEqual(await stored(page).then(s => [s.puzzleIndex, s.results]), [2, ['retry', 'clean']]);
    await shot(page, 'review-06-daily-only-save-1280.png');
    await nextPuzzle(page).click();
    await puzzleOn(page, 2);
    note('1280x800: puzzle 2, the only save, solved (Guard b1 to a2: the 50-move draw): a gold seal');
    await shot(page, '04-puzzle3-crown-1280.png');
    await play(page, SET_ONE[2].steps);
    await page.locator('.kd-daily-chronicle').waitFor({ timeout: 15_000 });
    const done = await stored(page);
    assert.deepEqual([done.results, done.completedSetNumber, done.completedOnDate, done.streak], [['retry', 'clean', 'clean'], 1, '2026-11-30', 1]);
    assert.match(await page.locator('.kd-daily-chronicle').innerText(), /3 new puzzles tomorrow/);
    assert.deepEqual(await page.$$eval('.kd-daily-big-seal', nodes => nodes.map(n => `${n.firstElementChild.dataset.status} ${n.querySelector('.kd-daily-big-seal-words').lastElementChild.textContent}`)), ['won-clean Solved', 'won-clean First try', 'won-clean First try'], 'three equal seals, and the words praise each first try');
    note('1280x800: the Crown in two turns: Beast f6 to g6, the Bot replies, the goal says "Checkmate in 1", Beast g6 to h7 mates; the Chronicle shows three gold seals and "3 new puzzles tomorrow"');
    assert.match(await page.locator('.kd-daily-chronicle .kd-daily-cheer').innerText(), /^Seal III · Crown: solved\. /);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message stays under the Chronicle');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Share result', 'the focus is on Share result');
    await noFaults(page, 'the Chronicle at 1280');
    note('1280x800: the Chronicle shows the cheer of the last puzzle, no message stays under it, the focus is on Share result');
    completed = JSON.stringify(done);
    await shot(page, '05-chronicle-complete-1280.png');
    // The text with its link goes alone: the drawn sheet has the look of Paper (owner, 26 December).
    let downloads = 0; page.on('download', () => downloads++);
    await page.getByRole('button', { name: 'Share result' }).click();
    await page.waitForFunction(() => document.querySelector('.kd-daily-share-status')?.textContent.trim());
    assert.equal(downloads, 0, 'the share saves no picture');
    if (engine(browser) === 'chromium') {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(text.split('\n')[0], '⚔️ King Down Daily #1');
      assert.equal(text.split('\n')[1], 'All 3 solved, 2 on the first try ✅⭐⭐');
      assert.equal(text.split('\n')[2], '30 Nov 2026 · 1-day streak');
      assert.ok(!/today/i.test(text), 'the share text has no parked word');
      assert.match(text, /https:\/\/\S+/, 'the share text has its link');
      note(`share: the text "${text.split('\n').join(' / ')}"`);
      assert.equal(await page.locator('.kd-daily-share-status').innerText(), 'Result copied.');
      note('share with no share sheet: the status line says "Result copied."');
    } else {
      // WebKit gives a test page no clipboard permission: the words of the copy are checked in Chromium only.
      assert.equal(await page.locator('.kd-daily-share-status').innerText(), 'Result copied.');
      console.log(`--  ${engine(browser)}: the clipboard text is not read (no clipboard permission); "Result copied." is checked`);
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
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b1 Dec/);
    assert.equal(await page.locator('.kd-daily-hud').count(), 0, 'the old strip goes with the result');
    note('Returning to the same open tab after midnight offers Daily #2 without a reload');
    await settle(page);
    await page.reload();
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b1 Dec/);
    await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.puzzleIndex, s.results, s.completedSetNumber]), [2, 0, [], 1]);
    note('At 00:05 on the next day, Daily #2 opens with Start');
    await settle(page);
    await page.goto(`${origin}/?home=plain&puzzles=1`);
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b1 Dec/);
    note('?puzzles=1 opens the same run');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Close removes the puzzle screens');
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
    await page.goto(`${origin}/?home=plain`);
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
    await page.goto(`${origin}/?home=plain`);
    await startBotMatch(page);
    await gameReady(page);
    await move(page, 'e2', 'e4');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.moves?.length > 0);
    await settle(page);
    await page.goto(`${origin}/?home=plain&puzzles=1`);
    const localSave = await page.evaluate(() => localStorage.getItem('kingdown.save'));
    assert.ok(localSave, 'the device has a local game to preserve');
    await page.locator('.kd-daily-start').waitFor();
    await noFaults(page, 'the Start folio at 390');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Start', 'the focus is on Start');
    assert.doesNotMatch(await page.locator('.kd-daily-start').innerText(), /heart|wrong|left/i, 'the start page speaks of no penalty');
    await shot(page, 'review-01-daily-set1-folio-390.png');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0);
    await matchScreen(page);
    assert.equal(await flipped(page), true, 'the Black puzzle turns the board at 390');
    await shot(page, 'review-02-daily-set1-hook-390.png');
    const goal = await goalBox(page);
    // The planted trap: the paper gives no reason.
    await play(page, TRAP.steps);
    await wrongOn(page);
    await page.locator('[aria-live]', { hasText: WRONG }).first().waitFor({ state: 'attached', timeout: 5_000 }); // the words are announced
    await noFaults(page, 'the trap at 390');
    goalStays(goal, await goalBox(page), 'in the trap', ['x']);
    await shot(page, 'review-03-daily-trap-feedback-390.png');
    note(`390x844: the planted trap (Black Archer e2 to f2) shows "${WRONG}" and no reason`);
    // The move goes back by itself. The words wait on the paper, never over the board, and go with the next press.
    await page.locator('.play-game[data-trap=retry]').waitFor({ timeout: 8_000 });
    await wrongOn(page);
    assert.equal(await page.locator('.play-toast').count(), 0, 'the words are no message over the board');
    await puzzleOn(page, 0);
    assert.match(await labelOf(page, 'e2'), /Archer/i, 'the Archer is back on e2 after the trap');
    await noFaults(page, 'the words after the trap at 390');
    const [first, ...rest] = SET_ONE[0].steps;
    await square(page, first).click();
    assert.equal(await page.locator('.trap-why').count(), 0, 'the next press takes the words away');
    assert.equal(await page.locator('.task-line').innerText(), 'You play Black', 'your side comes back to the paper');
    goalStays(goal, await goalBox(page), 'after a wrong move');
    await play(page, rest);
    await page.waitForFunction(() => document.querySelector('.kd-daily-hud .kd-gauntlet-seal')?.dataset.status === 'won-clean', null, { timeout: 10_000 });
    await solvedOn(page, 0);
    goalStays(goal, await goalBox(page), 'after the solution');
    await noFaults(page, 'the solution of puzzle 1 at 390');
    await nextPuzzle(page).click();
    await puzzleOn(page, 1);
    assert.equal(await page.locator('.play-toast').count(), 0, 'no message over puzzle 2 at 390');
    await noFaults(page, 'puzzle 2 at 390');
    note('390x844: the goal keeps its place (1 px or less) at the turn, after the wrong move and after the solution; the words are announced, wait on the paper in the place of the goal and go with the next press');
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
    // The longest solution of the set, and the way out of a solved board.
    await play(page, SET_ONE[1].steps);
    await solvedOn(page, 1);
    await noFaults(page, 'the solution of puzzle 2 at 390');
    await leaveToHome(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), localSave);
    note('390x844: Home in the Menu of a solved board opens Home and keeps the saved local match intact');
    await context.close();
  }

  // 5. A 390x844 phone with its text at 150%.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { phone: true, text: 1.5 });
    await page.goto(`${origin}/?home=plain&daily=1`);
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
    await seeded.page.goto(`${origin}/?home=plain&daily=1`);
    await seeded.page.locator('.kd-daily-chronicle').waitFor();
    await noFaults(seeded.page, 'the Chronicle at 375x667, text 150%', { fit: true });
    await shot(seeded.page, '09-chronicle-phone-375-text150.png');
    note('text at 150%: puzzle 1 at 390x844 and 375x667, the Start folio (390x844) and the Chronicle (375x667) are measured');
    await seeded.context.close();
  }

  // On the smallest screen, system text enlargement must leave the number, seals and way back visible.
  {
    const saved = JSON.stringify({ ...JSON.parse(completed), activeSetNumber: 23, puzzleIndex: 2, results: ['retry', 'clean'] });
    const { context, page } = await open({ width: 320, height: 568 }, at(23), { phone: true, text: 1.5, seed: saved });
    await page.goto(`${origin}/?home=plain&daily=1`);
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

  // 6. WebKit at 390x844: the strip, the Chronicle and the share.
  let safari = null;
  try { safari = await webkit.launch(); } catch (error) { console.log(`--  WebKit is not installed here (${error.message.split('\n')[0]}): step 6 does not run`); }
  if (safari) {
    try {
      const fresh = await open({ width: 390, height: 844 }, at(0), { use: safari, noShare: true });
      await fresh.page.goto(`${origin}/?home=plain&daily=1`);
      await fresh.page.locator('.kd-daily-start').waitFor();
      await noFaults(fresh.page, 'the Start folio in WebKit');
      await fresh.page.getByRole('button', { name: 'Start', exact: true }).click();
      await puzzleOn(fresh.page, 0);
      await matchScreen(fresh.page);
      await assertSilent(fresh.page, 'step 6, WebKit puzzle 1');
      await fresh.context.close();
      const { context, page } = await open({ width: 390, height: 844 }, at(0), { use: safari, noShare: true, seed: completed });
      await page.goto(`${origin}/?home=plain&daily=1`);
      await page.locator('.kd-daily-chronicle').waitFor();
      await noFaults(page, 'the Chronicle in WebKit', { fit: true });
      await shot(page, '10-chronicle-webkit-390.png');
      await page.getByRole('button', { name: 'Share result' }).click();
      await page.waitForFunction(() => document.querySelector('.kd-daily-share-status')?.textContent.trim());
      assert.equal(await page.locator('.kd-daily-share-status').innerText(), 'Result copied.');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('.kd-daily-chronicle') != null), true, 'the focus stays on the Chronicle after the share');
      await assertSilent(page, 'step 6, WebKit share');
      await page.keyboard.press('Escape');
      await page.locator('.play-home').waitFor();
      assert.equal(await page.locator('[class*="kd-daily"]').count(), 0, 'Escape closes the Chronicle');
      note('WebKit 390x844: puzzle 1 on the screen of the match, the status line of the share, the focus back on the Chronicle, Escape to Home');
      await context.close();
    } finally { await safari.close(); }
  }

  // 7. The board code loads: the check holds the board chunks. Home stays in view under the strip, which has no button, so
  // the player goes on with Back or with a button of Home. Neither may open the puzzle or a normal game later.
  for (const [way, link, leave] of [
    ['Back', '/', page => page.goBack()],
    ['Play a friend', '/?daily=1', page => page.getByRole('button', { name: 'Play a friend', exact: true }).click()],
  ]) {
    const { context, page } = await open({ width: 375, height: 667 }, at(0));
    let release, held = 0;
    const gate = new Promise(done => { release = done; });
    // The board code is the board-api chunk (loadBoardCode in main.ts); the Learn and Daily code does not need it.
    await page.route(/\/assets\/board-api-[^/]*\.js$/, async route => { held++; await gate; await route.continue(); });
    await page.goto(`${origin}${link}`);
    if (link === '/') await page.getByRole('button', { name: 'Daily Puzzles', exact: true }).click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.locator('.kd-daily-hud').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.kd-daily-hud').isVisible(), false, 'the strip does not lie over Home while the board loads');
    assert.ok(held > 0, 'the check holds at least one board chunk');
    assert.notEqual(await page.evaluate(() => document.body.dataset.page), 'game', 'the board waits for its code');
    assert.equal(await page.locator('.kd-daily-hud button, .kd-gauntlet-leave').count(), 0, 'the strip has no way out of its own in the load');
    await leave(page);
    await page.locator('.kd-daily-hud').waitFor({ state: 'detached' });
    const loaded = page.waitForResponse(/\/assets\/board-api-[^/]*\.js$/, { timeout: 15_000 });
    release();
    await page.locator('.play-home').waitFor();
    await loaded;
    await page.waitForTimeout(2500);
    const after = await page.evaluate(() => ({ page: document.body.dataset.page, hud: !!document.querySelector('.kd-gauntlet-hud'), board: !!document.querySelector('.play-game'), search: location.search }));
    assert.deepEqual(after, { page: 'home', hud: false, board: false, search: '' }, `${way} in the board load: ${JSON.stringify(after)}`);
    if (way === 'Play a friend') await page.locator('dialog.new-game-panel[open]').waitFor();
    const stray = (await writes(page)).filter(w => ['kingdown.save', 'kingdown.sync'].includes(w.key));
    assert.deepEqual(stray, [], `${way} in the board load writes no kingdown.save and no kingdown.sync`);
    note(`375x667: ${way} while the board code loads (the board code held) leaves the puzzle; no puzzle and no normal game opens later, no kingdown.save or kingdown.sync write`);
    await context.close();
  }

  // 8. At 150% text on mobile Chromium, each goal and each solution is whole on the paper.
  if (engine(browser) === 'chromium') {
    const { context, page } = await open({ width: 375, height: 667 }, at(0), { phone: true, text: 1.5, adjustOnly: true });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    for (const index of [0, 1, 2]) {
      await puzzleOn(page, index);
      assert.equal(await page.locator('.play-toast').count(), 0, `no message over puzzle ${index + 1}`);
      await matchScreen(page);
      if (index === 2) break;
      if (index === 0) {
        await play(page, PLAIN_WRONG.steps);
        await wrongOn(page);
        await noFaults(page, 'the words after a wrong move at 375x667, text 150%');
      }
      await play(page, SET_ONE[index].steps);
      await solvedOn(page, index);
      await noFaults(page, `the solution of puzzle ${index + 1} at 375x667, text 150%`);
      await nextPuzzle(page).click();
    }
    await shot(page, '12-puzzle3-phone-375-adjust150.png');
    await assertSilent(page, 'step 8, 375x667 at text-size-adjust 150%');
    assert.deepEqual(await saveWrites(page), []);
    note('375x667 with text-size-adjust 150%: three goals, the words after a wrong move and two solutions are measured, and no message goes over the next board');
    await context.close();
  } else console.log(`--  ${engine(browser)}: the text-size-adjust cell runs in Chromium only (no mobile context)`);

  /** A stored run at set `set`, puzzle `index` (0-based), with the earlier puzzles of the set solved clean. */
  const seedAt = (set, index) => JSON.stringify({ ...JSON.parse(completed), activeSetNumber: set, puzzleIndex: index, results: Array(index).fill('clean'), missed: false, heartsLeft: 2 });

  // A short phone has room for a match board and the whole power. There, as in a match, the power is its round coin.
  {
    const { context, page } = await open({ width: 375, height: 553 }, at(23), { phone: true });
    await page.goto(`${origin}/?daily=1&set=24&puzzle=1`);
    await puzzleOn(page, 0);
    await matchScreen(page, 24);
    assert.ok((await page.locator('.play-grid').boundingBox()).width >= 264, // 8 squares of 33 whole pixels in the Pixel look
      'the power leaves a match-sized board');
    const power = page.locator('.play-own').getByRole('button', { name: /Freeze/ }), coin = await power.locator('.play-power-coin').boundingBox();
    assert.ok(coin && coin.width >= 43.5 && coin.height >= 43.5, 'the power shows its whole coin');
    await power.click();
    await page.locator('.play-reader:visible', { hasText: 'misses its next turn' }).waitFor({ timeout: 5_000 }); // the words say what the coin does
    await noFaults(page, '375x553 with Freeze chosen');
    await power.click();
    await shot(page, 'daily-short-phone.png');
    await context.close();
  }

  // 9. Set 7, the Crown in three turns: Black, the Shadow King's Death Touch, and the countdown after each Bot reply.
  {
    const { context, page } = await open({ width: 390, height: 844 }, at(6), { phone: true, seed: seedAt(7, 2) });
    await page.goto(`${origin}/?home=plain&daily=1`);
    await page.getByRole('button', { name: 'Continue · Puzzle 3', exact: true }).click();
    await puzzleOn(page, 2, 'Checkmate in 3');
    assert.equal(await flipped(page), true, 'the Black Crown turns the board');
    assert.ok(await page.locator('.play-power').count() > 0, 'the Black King shows its power');
    await play(page, ['f5', 'g4', 'end', { now: 'Checkmate in 2' }]);
    assert.match(await labelOf(page, 'g2'), /Archer/i, 'the Bot replies with its longest defence: the Archer to g2');
    assert.equal(await page.locator('.task-line').innerText(), 'Spirit King: Archer f3 to g2.', 'the paper says the last answer of the rival');
    assert.match(await page.locator('.play-reader').innerText(), /Your King is in check/, 'the place of the words names the check');
    assert.equal(await flipped(page), true, 'the board stays turned after the Bot reply');
    await noFaults(page, 'the Crown after the Bot reply at 390');
    // A puzzle shows no log on the table. The Menu keeps it.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Move history', exact: true }).click();
    const log = page.locator('.history-dialog[open]');
    await log.waitFor();
    assert.match(await log.innerText(), /Spirit King\s+[^\n]*Archer/, 'the log names the king who replied');
    await page.keyboard.press('Escape');
    await log.waitFor({ state: 'detached' });
    await shot(page, 'review-05-daily-multiturn-crown-390.png');
    await play(page, ['g4', 'h3', 'end', { now: 'Checkmate in 1' }]);
    assert.match(await labelOf(page, 'h2'), /Archer/i, 'the Archer blocks on h2');
    await play(page, ['h3', 'h2', 'end']);
    await page.locator('.kd-daily-chronicle').waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.kd-daily-chronicle .kd-daily-cheer').innerText(), /^Seal III · Crown: solved\. Approach first\./);
    assert.deepEqual(await stored(page).then(s => [s.activeSetNumber, s.results, s.completedSetNumber]), [7, ['clean', 'clean', 'clean'], 7]);
    await noFaults(page, 'the Chronicle at 390', { fit: true });
    await shot(page, 'review-07-daily-chronicle-390.png');
    assert.deepEqual(await saveWrites(page), []);
    note('390x844, Daily #7: the Black Crown in three turns: King f5 to g4, the Bot replies, "Checkmate in 2"; King g4 to h3, "Checkmate in 1"; Death Touch on h2 mates; the Chronicle shows three seals and the cheer');
    await assertSilent(page, 'step 9, Daily #7');
    await context.close();
  }

  // 10. ?daily=1&set=2: a preview in memory. The stored run stays as it is, and Home drops the preview value.
  {
    const seed = seedAt(1, 1);
    const { context, page } = await open({ width: 390, height: 844 }, at(0), { phone: true, seed });
    await page.goto(`${origin}/?home=plain&daily=1&set=2`);
    await page.locator('.kd-daily-start').waitFor();
    assert.match(await page.locator('.kd-daily-start .kd-daily-day').textContent(), /\b1 Dec/);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await puzzleOn(page, 0, 'Checkmate in 1');
    await matchScreen(page, 2);
    assert.equal(await flipped(page), true, 'set 2, puzzle 1 is Black to move');
    await play(page, ['h3', 'h2', 'end']);
    await wrongOn(page);
    assert.deepEqual((await writes(page)).filter(w => w.key === KEY), [], 'the preview writes no stored run');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), seed, 'the stored run stays as it is');
    await leaveToHome(page);
    assert.ok(!/[?&]set=/.test(page.url()), `Home drops the preview value: ${page.url()}`);
    assert.deepEqual(await saveWrites(page), []);
    note('390x844, ?daily=1&set=2: the preview opens Daily #2 in memory; a wrong move writes no stored run; Home drops daily and set');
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

  // A check and a card rule share the same short space on a phone, below the hand.
  for (const [width, height] of [[320, 568], [390, 844]]) {
    const { context, page } = await open({ width, height }, at(5), { phone: true, text: 1.5 });
    await page.goto(`${origin}/?daily=1&set=6&puzzle=1`);
    await puzzleOn(page, 0, SET_ONE[1].prompt);
    await matchScreen(page, 6);
    const reader = page.locator('.play-game .play-reader'), rule = reader.locator('.play-daily-rule');
    assert.match(await reader.innerText(), /Check[\s\S]*Burn .*capture/i);
    const words = await rule.boundingBox(), hand = await page.locator('.play-card:visible').first().boundingBox();
    assert.ok(words.y >= hand.y + hand.height && words.y + words.height <= height, 'the check and the whole rule stand between the hand and the end of the screen');
    await shot(page, `daily-card-rule-${width}.png`);
    note(`${width}x${height} with larger text: a check and the opening card rule stand whole below the hand`);
    await context.close();
  }

  // 12. The desktop Crown of set 24 (a Hall of Fame board).
  {
    const { context, page } = await open({ width: 1280, height: 800 }, at(23), { seed: seedAt(24, 2) });
    await page.goto(`${origin}/?daily=1`);
    await page.getByRole('button', { name: 'Continue · Puzzle 3', exact: true }).click();
    await puzzleOn(page, 2, 'Checkmate in 2');
    await matchScreen(page, 24);
    await shot(page, 'review-08-daily-desktop-crown-1280.png');
    note('1280x800, Daily #24: the Crown opens with its prompt and hand');
    await context.close();
  }

  assert.deepEqual(errors, [], 'no console or page error');
  assert.deepEqual(unfit, [], `${unfit.length} layout faults`);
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
