// Learn the pieces (?learn=1) in the built game page: src/interface/learn/ and its seams in main.ts.
// It starts its own `vite preview` of dist/ on a free loopback port and stops it at the end.
//   1. Home loads no campaign. For a new player Learn opens the map, and Practice opens the first shot on the match
//      board. A shot that the player takes back and leaves writes no progress and no match.
//      A puzzle stands on the screen of a match: the goal on the paper, the steps of the run on the rival's side, and one
//      way out in the Menu (Learn map or Home).
//   Hints are parked (KD-2026-12-13-HINTS). Only the hint checks opt in.
//   2. 375x667. Check the map, the three opening puzzles on the match board, reload, Undo and earned progress.
//      Check both stages of an Archer hint, a trap, a second wrong move and the trip Home.
//   3. 390x844, and 375x667 at 150% text size: the strip fits, has no Hint and covers nothing on the rival's side.
//   4. 1280x800: all 22 puzzles by real clicks (the King's powers, the cards, a new piece and the three two-turn
//      puzzles), the end screen, Play Bot Brain, Review puzzles, Home. Hints on the way: a King's power and three cards pulse,
//      a hint in the middle of a turn (Ice Wall, the Beast chain) and in the second turn of a two-turn puzzle.
//   5. 1280x800 with full motion: the board's own win moment with no error.
//   6. After the three opening puzzles, Learn on Home opens the next puzzle, also after a local move. Learn map in the Menu
//      opens the map. Back goes Home and Forward opens Learn again without a save write. The Menu and Back return to the map, then Home,
//      with or without a local save. Back from a direct link needs no board input.
//      The online menu gate is checked in controller.test.ts.
//   7. Back while the board code loads (held by the check): the page goes to the map, then Home, and no game opens or saves.
//   8. Each goal at 375x667 is whole on the paper, and clear of the Guide. Where the paper is thin, its sentence is whole in the
//      place of the words. The same with the phone's text at 150% (text-size-adjust, a mobile Chromium context) at 375x667
//      and 390x844. The check lists each goal that is cut, and fails after step 10. Step 5: no Resign and no
//      "Learn the pieces" row in the menu of a Learn puzzle.
//   9. A normal game message with reduced motion (the "cannot save" line: a Coordinates change in the game menu, with a
//      storage that refuses kingdown.save once the game shows):
//      it is still in view after 3 s and closes by itself between 3.5 s and 6.5 s (4 s for each game message; owner,
//      2026-12-01; a software-WebGL run measured 4.3 s). Home shows the warning. Continue opens the move in memory.
//   10. A slow pointer-up and its queued click select the Archer once per tap, including sequential taps (the second one after the time of a double hit).
//   At each step: no write of kingdown.save or the game settings, and no console or page error.
// Usage: npm run check:browser learn, or npm run build && node tools/verify-learn.mjs [--out <folder>] (default: $TMPDIR/kingdown-learn-shots)
// PLAYABLE_BROWSER=webkit runs it in WebKit; the default is Playwright's Chromium. The browser is silent (lib/silent.mjs).
import { guideFromMenu, startBotMatch } from './lib/screen-names.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './lib/checks.mjs';
import { assertSilent, muteArgs, silence } from './lib/silent.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out');
const out = resolve(outAt > 0 ? process.argv[outAt + 1] : process.env.PLAYABLE_OUT || join(tmpdir(), 'kingdown-learn-shots'));
mkdirSync(out, { recursive: true });
if (!existsSync(join(repo, 'dist/index.html'))) throw new Error('dist/index.html is missing: run npm run build first');

const KEY = 'kingdown.learn.v1';
const WRONG = 'Not this move.';
// The campaign trap of puzzle 2 (src/puzzles/campaign.ts): the Beast stops one capture early.
const TRAP_WHY = WRONG;
const SAVE_KEYS = ['kingdown.save', 'kingdown.arrange', 'kingdown.side', 'kingdown.game-options', 'kingdown.game-type'];
// The paper of a puzzle says "Checkmate in 1" (in 2 for a puzzle with a reply of the Bot) and then `goal`, its sentence.
// The written line of each puzzle (src/puzzles/teaching-pack.ts) as the clicks of a player. `use`: a card or the
// King's power to press first; `pick`: a button of the choice box; `end`: End turn; `bot`: the square where the
// Bot's King stands after its written reply.
const P = (goal, ...steps) => ({ goal, steps });
const PUZZLES = [
  P(['Shoot 2 diagonally forward', 'Your Archer shoots two squares diagonally forward'], 'f4', 'h6', 'end'),
  P(['A Beast can capture up to 3 times', 'Your Beast can capture up to three times'], 'd4', 'e5', 'f6', 'g7', 'end'),
  P(['Push a Guard and follow', 'Your Ogre can push a Guard and follow'], 'f7', 'g7', 'end'),
  P(['Paladins jump friendly pieces', 'Your Paladin jumps over your rook, captures and disappears'], 'a8', 'e8', 'end'),
  P(['Block the check with your Guard', 'Block the check with your Guard'], 'e7', 'f6', 'end'),
  P(['Maesters swap with friendly neighbours', 'Swap the Maester with your piece next to it'], 'a1', 'b1', 'end'),
  P(['Your King protects the piece ahead', 'The piece in front of your king cannot be captured'], 'a4', 'e8', 'end'),
  P(['Death Touch checks 2 ahead', 'Your king also attacks two squares ahead'], 'e5', 'e6', 'end'),
  P(['Haste lets a piece move twice', 'Haste moves one piece twice. No captures'], { use: 'Haste' }, 'e4', 'g5', 'f7', 'end'),
  P(['Ice Wall first, then move', 'Use Ice Wall to stop a capture, then move'], { use: 'Ice Wall' }, 'h5', 'h5', 'f7', 'end'),
  P(['March a pawn 2 empty squares ahead', 'March moves a pawn two empty squares ahead'], 'e6', 'e8', { pick: 'Queen' }, 'end'),
  P(['Fly to an empty square in your half', 'Fly a piece to an empty square in your half'], { use: 'Flight' }, 'h7', 'a4', 'end'),
  P(['Burn captures in the 4 centre squares', 'With Burn, capture in the centre like a queen'], { use: 'Burn' }, 'd1', 'd5', 'end'),
  P(['Lift swaps two different types', 'Lift swaps two of your pieces, near or far'], { use: 'Lift' }, 'e1', 'h5', 'end'),
  P(['Hop lets your Queen jump 1 piece', 'Hop lets your queen jump over one piece'], { use: 'Hop' }, 'h1', 'h8', 'end'),
  P(['Copy the adjacent Bishop', 'With Control, your rook captures like the bishop next to it'], { use: 'Control' }, 'd3', 'h7', 'end'),
  P(['Mimic your Bishop', 'Mimic moves your Archer like your bishop. No captures'], { use: 'Mimic' }, 'c1', 'h6', 'end'),
  P(['Return one lost piece each turn', 'Use each card to bring back a lost piece'], { use: 'Salvation' }, 'g1', { pick: 'Rook' }, 'end', { bot: 'h8' }, { use: 'Sacrifice' }, 'f6', 'end'),
  P(['Strike, then Freeze', 'Turn 1: Strike. Turn 2: Freeze, then move'], { use: 'Strike' }, 'b4', 'e7', 'end', { bot: 'h8' }, { use: 'Freeze' }, 'b7', 'a1', 'h1', 'end'),
  P(['Flight, then Firewall', 'Turn 1: Flight. Turn 2: Firewall, then move'], { use: 'Flight' }, 'b1', 'h4', 'end', { bot: 'e8' }, { use: 'Firewall' }, 'g1', 'f1', 'f8', 'end'),
];

const freePort = () => new Promise((done, fail) => {
  const probe = createServer().once('error', fail);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
});
// LEARN_PORT=<port> sets the preview port (default: a free loopback port).
const port = Number(process.env.LEARN_PORT) || await freePort();
const origin = `http://127.0.0.1:${port}`;
const server = spawn(join(repo, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });

const errors = [];
/** The texts of a puzzle that their edge cuts, and a strip that leaves its place. The run goes on, lists them all at the end, and fails. */
const unfit = [];
const results = [];
let resizeNotes = 0, cancelNotes = 0;
const note = line => { results.push(line); console.log(`ok  ${line}`); };
let browser;
const engineName = process.env.PLAYABLE_BROWSER || 'chromium';
/** The open network loads of each page. */
const loads = new WeakMap();

/** A context that records each storage write (key only) and keeps every console and page error. */
async function open(viewport, { textScale = 100, seed = null, motion = 'reduce', adjust = 100 } = {}) {
  // adjust: the phone's text size by text-size-adjust only, in a mobile Chromium context (WebKit has no isMobile).
  const mobile = adjust !== 100 ? { isMobile: true, hasTouch: true } : {};
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: motion, ...mobile });
  await silence(context);
  await context.addInitScript(({ textScale, seed, key, adjust }) => {
    if (adjust !== 100) document.addEventListener('DOMContentLoaded', () => {
      for (const name of ['-webkit-text-size-adjust', 'text-size-adjust']) document.documentElement.style.setProperty(name, `${adjust}%`);
    });
    localStorage.setItem('kingdown.solo-launch-seen', '1');
    if (seed && !sessionStorage.getItem('seeded')) { localStorage.setItem(key, seed); localStorage.setItem('kingdown.three-seals.v1', '3'); sessionStorage.setItem('seeded', '1'); }
    window.__writes = [];
    const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (k, value) { window.__writes.push({ key: k, local: this === localStorage, size: String(value).length }); return set.call(this, k, value); };
    Storage.prototype.removeItem = function (k) { window.__writes.push({ key: k, local: this === localStorage, removed: true }); return remove.call(this, k); };
    if (textScale !== 100) new MutationObserver((_, watch) => {
      if (document.documentElement) { document.documentElement.style.fontSize = `${textScale}%`; watch.disconnect(); }
    }).observe(document, { childList: true });
  }, { textScale, seed, key: KEY, adjust });
  const page = await context.newPage();
  const tag = `${viewport.width}x${viewport.height}${textScale !== 100 ? `@${textScale}%` : ''}${adjust !== 100 ? ` adjust ${adjust}%` : ''}${motion === 'reduce' ? '' : ' full motion'}`;
  let pending = 0;
  page.on('request', () => pending++);
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => pending--);
  loads.set(page, () => pending);
  page.on('console', message => { if (message.type() === 'error') errors.push(`${tag}: console: ${message.text()}`); });
  page.on('pageerror', error => {
    // WebKit reports a ResizeObserver callback that resizes again in the same frame. The Gauntlet page (?gauntlet=1)
    // shows the same note in WebKit; the next frame delivers the size, so it is counted, not failed.
    if (process.env.PLAYABLE_BROWSER === 'webkit' && /^ResizeObserver loop completed with undelivered notifications\.?$/.test(error.message)) { resizeNotes++; return; }
    // PLAYABLE_BROWSER=webkit: WebKit also reports a sound file load that a navigation cancels, although the game
    // catches the failed load (src/render/sfx.ts). Only a game sound file under /audio/ counts as a note.
    if (process.env.PLAYABLE_BROWSER === 'webkit' && /\/audio\/[\w/.-]+\.(?:mp3|wav) due to access control checks\.$/.test(error.message)) { cancelNotes++; return; }
    errors.push(`${tag}: page: ${error.message}`);
  });
  return { context, page };
}
/**
 * WebKit reports each sound file load that a navigation cancels as a page error ("due to access control checks"),
 * although the game catches it (src/render/sfx.ts). So in WebKit the page loads all its files before it navigates.
 */
async function settle(page) {
  if (process.env.PLAYABLE_BROWSER !== 'webkit') return;
  const pending = loads.get(page);
  // Quiet for 500 ms, or 15 s at most.
  for (let quiet = 0, tries = 0; quiet < 5 && tries < 150; tries++) { await page.waitForTimeout(100); quiet = pending() > 0 ? 0 : quiet + 1; }
}
const writes = page => page.evaluate(() => window.__writes);
const saveWrites = async page => (await writes(page)).filter(w => SAVE_KEYS.includes(w.key));
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY);
// With reduced motion the king who points at his piece (src/interface/play/rival/order.ts) gets no file, and stays
// transparent. An image without a file passes only while nobody can see it; each other image must have its picture.
const shot = async (page, name) => {
  await page.waitForFunction(() => {
    const unseen = img => !img.getAttribute('src') && !img.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    return document.fonts.status === 'loaded' && [...document.querySelectorAll('[class*="kd-"] img, .play-game img')].every(img => !img.getClientRects().length || unseen(img) || (img.complete && img.naturalWidth > 0));
  }, null, { timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, name) }); note(`shot ${name}`);
};
const gameReady = page => page.waitForFunction(() => document.body.dataset.page === 'game' && document.querySelector('.play-game')?.dataset.state === 'ready'
  && document.querySelector('.play-board-host')?.style.visibility !== 'hidden', null, { timeout: 30_000 });
const square = (page, name) => page.locator(`.play-square[aria-label^="${name} "]`);
const labelOf = (page, name) => square(page, name).getAttribute('aria-label');
const box = (page, selector) => page.locator(selector).first().boundingBox();
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
/**
 * The tap area of each shown, enabled button of `selector` in px, as a finger gets it: from the centre, the
 * distance in each direction that elementFromPoint still finds the button (its ::before counts; a part off the
 * screen or under another element does not).
 */
const tapAreas = (page, selector) => page.$$eval(selector, nodes => nodes.filter(n => n.getBoundingClientRect().width > 0 && !n.disabled).map(n => {
  const r = n.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const reach = (dx, dy) => { let d = 0; while (d < 40 && n.contains(document.elementFromPoint(cx + dx * (d + 1), cy + dy * (d + 1)))) d++; return d; };
  return { name: n.getAttribute('aria-label') || n.textContent.trim(), w: reach(-1, 0) + reach(1, 0) + 1, h: reach(0, -1) + reach(0, 1) + 1 };
}));
const hit44 = async (page, selector, at) => {
  const areas = await tapAreas(page, selector);
  assert.ok(areas.length > 0, `${at}: ${selector} shows`);
  for (const a of areas) assert.ok(a.w >= 44 && a.h >= 44, `${at}: ${a.name} has a ${a.w}x${a.h} px tap area (44 px or more)`);
  return areas.length;
};
/**
 * The task of a puzzle on the screen: each shown text with its number of lines, and by how many px it passes the edge that
 * cuts it. The goal and its sentence, or the words after a wrong move, stand on the paper. A thin paper has room for the goal, so the
 * sentence stands in the reader. A long text is one paragraph (fitPaper in task.ts): then the box of the words is measured.
 */
const taskFit = page => page.evaluate(() => {
  const paper = document.querySelector('.task-paper'), shown = node => !!node?.textContent && node.checkVisibility({ visibilityProperty: true });
  if (!paper) return null;
  const read = node => {
    const inline = getComputedStyle(node).display === 'inline', whole = inline ? node.parentElement : node, css = getComputedStyle(whole);
    // The edge that cuts: the nearest box that hides or scrolls its content, else the screen. The room above and below the letters of a line can pass it.
    let cut = whole.parentElement;
    while (cut && getComputedStyle(cut).overflowY === 'visible') cut = cut.parentElement;
    const screen = !cut || cut === document.body || cut === document.documentElement, e = screen ? { top: 0, left: 0 } : cut.getBoundingClientRect();
    const top = e.top + (screen ? 0 : cut.clientTop), left = e.left + (screen ? 0 : cut.clientLeft), high = screen ? innerHeight : cut.clientHeight, wide = screen ? innerWidth : cut.clientWidth;
    const r = whole.getBoundingClientRect(), lead = Math.max(0, parseFloat(css.lineHeight) - parseFloat(css.fontSize)) / 2;
    return { text: inline ? [...whole.children].filter(shown).map(part => part.textContent).join(' ') : node.textContent, lines: inline ? new Set([...node.getClientRects()].map(line => Math.round(line.top))).size : Math.round(r.height / parseFloat(css.lineHeight)),
      over: Math.round(Math.max(top - r.top - lead, r.bottom - lead - top - high, left - r.left, r.right - left - wide, whole.scrollWidth - whole.clientWidth) * 10) / 10 };
  };
  const [goal, line, why] = ['.task-goal', '.task-line', '.task-words > .trap-why'].map(at => paper.querySelector(at)), ask = document.querySelector('.play-reader .play-instruction');
  const guide = document.querySelector('.play-game .play-book')?.getBoundingClientRect(), p = paper.getBoundingClientRect();
  return { thin: !!document.querySelector('.play-game[data-thin]'), goal: shown(goal) ? read(goal) : null, line: shown(line) ? read(line) : null, why: shown(why) ? read(why) : null,
    ask: shown(ask) ? read(ask) : null, clear: !guide || p.right <= guide.left || p.left >= guide.right || p.bottom <= guide.top || p.top >= guide.bottom };
});
/** Note each text of the task that its edge cuts. */
async function taskWhole(page, at) {
  const fit = await taskFit(page), size = page.viewportSize();
  const cut = [fit?.goal, fit?.line, fit?.why, fit?.ask].filter(part => part?.over > .5).map(part => `${size.width}x${size.height} ${at}: "${part.text}" is cut by ${part.over} px`);
  unfit.push(...new Set(cut)); // a goal and its sentence can be one paragraph
  return fit;
}
/** Open the Menu of a puzzle. It holds the one way out, `label`: no control on the screen itself leads away. */
async function puzzleMenu(page, label) {
  assert.equal(await page.getByRole('button', { name: /^(?:Home|Map|Learn map)$/ }).count(), 0, 'the screen of a puzzle has no way out beside the Menu');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const menu = page.locator('dialog.game-menu-dialog[open]');
  await menu.waitFor();
  assert.deepEqual((await menu.getByRole('button', { name: /^(?:Home|Map|Learn map)$/ }).allInnerTexts()).map(name => name.trim()), [label], `the Menu has one way out: ${label}`);
  return menu;
}
/** Leave a puzzle by its one way out. */
async function leaveBy(page, label) {
  const menu = await puzzleMenu(page, label);
  await menu.evaluate(dialog => Promise.all(dialog.getAnimations().map(a => a.finished)));
  await menu.getByRole('button', { name: label, exact: true }).click();
  await menu.waitFor({ state: 'detached' });
}
/** The game menu of a puzzle has no Resign (a resign ended in a normal result card with no retry) and no Learn row. */
async function noResign(page, at) {
  await puzzleMenu(page, 'Learn map');
  assert.equal(await page.getByRole('button', { name: 'Resign' }).count(), 0, `${at}: the puzzle menu has no Resign`);
  assert.equal(await page.locator('dialog.game-menu-dialog[open]').getByRole('button', { name: 'Learn the pieces', exact: true }).count(), 0, `${at}: the puzzle menu has no "Learn the pieces" row`);
  await page.keyboard.press('Escape');
  await page.locator('dialog.game-menu-dialog[open]').waitFor({ state: 'detached' });
}

/**
 * Wait until puzzle `index` (0-based) is on the board, with its step on the rival's side and its goal on the paper. The sentence of the
 * goal stands below it, or in the reader where the paper is thin. `why`: the words after a wrong move stand in the
 * place of the goal and its sentence.
 */
async function puzzleOn(page, index, { why = '' } = {}) {
  const bar = page.locator(`.play-opp .task-run > .kd-learn-hud[data-puzzle="${index + 1}"]`);
  await bar.waitFor({ timeout: 15_000 });
  assert.match(await bar.locator('.kd-learn-hud-step').getAttribute('aria-label'), /^\d+\/22 solved\. Act [IV]+\./);
  await gameReady(page);
  const { goal, steps } = PUZZLES[index];
  await page.locator('.task-paper .task-goal', { hasText: new RegExp(`^Checkmate in ${steps.some(s => s.bot) ? 2 : 1}$`) }).waitFor({ state: why ? 'attached' : 'visible', timeout: 10_000 });
  await (why ? page.locator('.task-paper .task-words > .trap-why', { hasText: why })
    : page.locator('.task-paper .task-line:visible, .play-game[data-thin] .play-reader .play-instruction:visible').filter({ hasText: goal[page.viewportSize().width <= 375 ? 0 : 1] })).first().waitFor({ timeout: 10_000 });
  if (why) assert.equal(await page.locator('.task-words > .trap-why').evaluate(el => getComputedStyle(el, '::before').content), 'none', 'no extra words before the retry');
  if (why) assert.equal(await page.locator('.play-reader .play-instruction:visible').count(), 0, 'no prompt on the thin table');
  if (why) await taskWhole(page, `puzzle ${index + 1}, a wrong move`);
}

/** One click step of a written line. */
async function step(page, s) {
  if (s === 'end') { await page.getByRole('button', { name: 'End turn' }).click(); return; }
  if (typeof s === 'string') { await square(page, s).click(); return; }
  if (s.use) { await page.locator('.play-card, .play-power').filter({ hasText: s.use }).first().click(); return; }
  if (s.pick) { await page.getByRole('button', { name: s.pick, exact: true }).click(); return; }
  if (s.bot) {
    // The Bot's written reply is on the board, and the player's turn is open again.
    await page.waitForFunction(at => /King/.test(document.querySelector(`.play-square[aria-label^="${at} "]`)?.getAttribute('aria-label') ?? ''), s.bot, { timeout: 15_000 });
    await gameReady(page);
  }
}
// The hints that the desktop run asks for, before step `at` of a line: the card or the King's power that pulses
// (`control`), and the piece and target squares. Puzzle 10 asks in the middle of its turn (after the Ice Wall mark),
// puzzle 20 asks in its second turn, and puzzle 2 asks in the middle of the Beast's capture chain.
const HINTS = {
  1: { at: 2, piece: 'd4', target: 'g7' },
  8: { at: 0, control: 'Haste', piece: 'e4', target: 'g5' },
  9: { at: 2, piece: 'h5', target: 'f7' },
  12: { at: 0, control: 'Burn', piece: 'd1', target: 'd5' },
  14: { at: 0, control: 'Hop', piece: 'h1', target: 'h8' },
  19: { at: 5, control: 'Firewall', piece: 'g1' },
};
const hintSquare = async (page, kind) => {
  const cell = page.locator(`.play-square[data-hint="${kind}"]`);
  await cell.first().waitFor({ timeout: 5_000 });
  assert.equal(await cell.count(), 1, `one ${kind} square`);
  return (await cell.getAttribute('aria-label')).split(' ')[0];
};
/** Hint once (the piece, and the card or power), and twice when the line has a target. */
async function hintCheck(page, index, h) {
  const ask = page.getByRole('button', { name: 'Show a hint' });
  await ask.click();
  assert.equal(await hintSquare(page, 'piece'), h.piece, `puzzle ${index + 1}: the hint piece`);
  if (h.control) {
    const on = page.locator('[data-learn-hint="true"]');
    await on.first().waitFor({ timeout: 5_000 });
    assert.equal(await on.count(), 1, `puzzle ${index + 1}: one control pulses`);
    assert.match(`${await on.textContent()} ${await on.getAttribute('aria-label') ?? ''}`, new RegExp(h.control, 'i'), `puzzle ${index + 1}: ${h.control} pulses`);
  } else assert.equal(await page.locator('[data-learn-hint="true"]').count(), 0, `puzzle ${index + 1}: no control pulses`);
  if (h.target) {
    await ask.click();
    assert.equal(await hintSquare(page, 'target'), h.target, `puzzle ${index + 1}: the hint target`);
  }
  note(`1280x800: puzzle ${index + 1}, hint before step ${h.at + 1}: ${[h.control, h.piece, h.target].filter(Boolean).join(', ')}`);
}
async function solve(page, index, { hints = false } = {}) {
  const h = hints ? HINTS[index] : undefined;
  for (const [n, s] of PUZZLES[index].steps.entries()) {
    if (h && h.at === n) await hintCheck(page, index, h);
    await step(page, s);
  }
  await page.locator('.kd-learn-cheer').waitFor({ timeout: 15_000 });
}

/** The number of pixels that `board` draws in `clip`, below `cover`: the picture without the cover changes there when the board goes too. */
async function drawnBy(page, board, cover, clip) {
  const hide = async selector => page.addStyleTag({ content: `:is(${selector}), :is(${selector}) * { visibility: hidden !important; }` });
  const picture = async () => { await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); return (await page.screenshot({ clip })).toString('base64'); };
  const tags = [await hide(cover)], withBoard = await picture();
  tags.push(await hide(board)); const without = await picture();
  for (const tag of tags) await tag.evaluate(node => node.remove());
  return page.evaluate(async pictures => {
    const [a, b] = await Promise.all(pictures.map(async code => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(code), c => c.charCodeAt(0))])), ink = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ink.drawImage(image, 0, 0); return ink.getImageData(0, 0, image.width, image.height).data;
    }));
    let count = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) count++;
    return count;
  }, [withBoard, without]);
}

/** The strip stands on the rival's side, in the place of his last move: it covers nothing there, fits its width and has no way out. */
async function stripFits(page, step, { hints = true } = {}) {
  const hud = await box(page, '.play-opp .task-run > .kd-learn-hud');
  assert.ok(hud, 'the strip shows on the side of the rival');
  const side = await page.locator('.play-opp').evaluate(opp => [...opp.querySelectorAll('.play-opponent-name, .opponent-clock, button')]
    .filter(node => !node.closest('.kd-learn-hud') && node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && node.getBoundingClientRect().width)
    .map(node => { const r = node.getBoundingClientRect(); return { name: node.className || node.textContent, x: r.x, y: r.y, width: r.width, height: r.height }; }));
  assert.ok(side.some(part => /play-opponent-name/.test(part.name)) && side.some(part => /play-menu-button/.test(part.name)), "the rival's name and the Menu show");
  for (const part of side) assert.equal(overlap(hud, part), 0, `the strip (${JSON.stringify(hud)}) covers ${JSON.stringify(part)}`);
  assert.equal(await page.locator('.kd-learn-trail [data-status="current"]').count(), 1);
  const text = (await page.locator('.kd-learn-hud').innerText()).replace(/\s+/g, ' ');
  for (const word of ['/22 solved', step, ...(hints ? ['HINT'] : [])]) assert.match(text, new RegExp(word, 'i'), `the strip shows ${word}`);
  assert.equal(await page.locator('.kd-learn-hud').getByRole('button').count(), hints ? 1 : 0, 'the strip has no control but Hint: the way out is in the Menu');
  if (!hints) assert.equal(await page.getByRole('button', { name: 'Show a hint' }).count(), 0, 'hints are parked: the strip has no Hint');
  // The rods of the paper stand out 4 px at both ends, so the words count, not the scroll width of the strip.
  const past = await page.evaluate(() => { const bar = document.querySelector('.kd-learn-hud'), end = bar.getBoundingClientRect(); return Math.max(...[...bar.children].filter(node => node.checkVisibility()).map(node => { const r = node.getBoundingClientRect(); return Math.max(r.right - end.right, end.left - r.left); })); });
  assert.ok(past <= 0, `the words of the strip stand inside it (${past} px past its edge)`);
  // Its place (.task-run) ends beside the figure of the rival (layout.ts). Only Hint, which is parked, may make the strip wider.
  const place = await box(page, '.play-opp .task-run'), over = Math.round((hud.x + hud.width - place.x - place.width) * 10) / 10;
  if (!hints && over > .5) unfit.push(`${page.viewportSize().width}x${page.viewportSize().height}: the strip passes its place by ${over} px, over the figure of the rival`);
  // The strip covers no square of the board, and on a wide screen it stands beside it. Above the board it has the place of the
  // rival's scroll in a match. The figures on rank 8 rise over the edge of the board there: the strip covers no part of one.
  const { top, right, from, to } = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.play-square')], r = cells.map(cell => cell.getBoundingClientRect());
    const last = cells.filter(cell => /^[a-h]8 /.test(cell.getAttribute('aria-label') ?? '')).map(cell => cell.getBoundingClientRect());
    return { top: Math.min(...r.map(b => b.top)), right: Math.max(...r.map(b => b.right)), from: Math.min(...last.map(b => b.left)), to: Math.max(...last.map(b => b.right)) };
  });
  if (hud.x >= right) return;
  assert.ok(hud.y + hud.height <= top, `the strip (bottom ${hud.y + hud.height}) covers no square (from ${top})`);
  const x = Math.max(from, hud.x), covered = await drawnBy(page, '.play-board-host', '.play-opp .kd-learn-hud', { x, y: hud.y, width: Math.min(to, hud.x + hud.width) - x, height: hud.height });
  assert.equal(covered, 0, `the strip covers no part of a figure on rank 8 (${covered} px)`);
}

/** After a solve the paper says how, and the buttons stand below the board: neither covers a square of rank 1 or rank 8. The main action has the focus. */
async function cheerClear(page, line) {
  await page.locator('.task-paper .task-goal', { hasText: /^Checkmate$/ }).waitFor();
  await page.locator('.task-paper .task-line', { hasText: line }).waitFor();
  const edges = await page.evaluate(() => [...document.querySelectorAll('.play-square')].filter(cell => /^[a-h][18] /.test(cell.getAttribute('aria-label') ?? '')).map(cell => { const r = cell.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, name: cell.getAttribute('aria-label') }; }));
  assert.equal(edges.length, 16, 'the 16 squares of rank 1 and rank 8');
  const parts = page.locator('.task-paper, .play-game > .kd-learn-cheer .kd-button');
  assert.equal(await parts.count(), 3, 'the paper, Next and Map');
  for (const part of await parts.all()) {
    const at = await part.boundingBox(), name = (await part.innerText()).trim();
    assert.ok(at, `${name} shows after the solve`);
    for (const cell of edges) assert.equal(overlap(at, cell), 0, `${name} (${JSON.stringify(at)}) covers ${cell.name}`);
  }
  await taskWhole(page, 'solved');
  assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ''), /^Next (?:puzzle|· )|See the result/i, 'the focus is on the main action');
}

/** The first three map stops are exercises on the match board (src/interface/play/first/practice.ts): 'shot', 'chain' and 'trap'. */
const exerciseOn = (page, seal) => page.waitForFunction(seal => {
  const game = document.querySelector('.play-game[data-puzzle]');
  return document.body.dataset.page === 'game' && game?.dataset.seal === seal && game.dataset.state === 'ready' && document.querySelector('.play-board-host')?.style.visibility !== 'hidden';
}, seal, { timeout: 30_000 });
const undo = page => page.getByRole('button', { name: 'Undo', exact: true }).click();
const sealsStored = page => page.evaluate(() => localStorage.getItem('kingdown.three-seals.v1'));

/** The Beast belongs to both the opening and the campaign. `title`: the words of the solved exercise. */
const opening = [
  { seal: 'shot', title: 'Queen captured', steps: ['d5', 'd7', 'undo', 'd5', 'd7', 'end'] },
  { seal: 'chain', title: '3 in a row', steps: ['d4', 'e5', 'f6', 'g7', 'end'] },
  { seal: 'trap', title: '3 puzzles solved', steps: ['c8', 'b8', 'end', { bot: 'a6' }, 'b8', 'b7', 'b6', 'end'] },
];
async function playOpening(page, reload = false) {
  for (const [i, { seal, title, steps }] of opening.entries()) {
    await exerciseOn(page, seal);
    for (const s of steps) {
      if (s !== 'undo') { await step(page, s); continue; }
      await undo(page);
      assert.match(await labelOf(page, 'd7'), /Queen/, 'Undo brings the Queen back');
      assert.equal(await sealsStored(page), null, 'a shot that is not confirmed earns nothing');
    }
    // The first exercise says on its paper what happened for two seconds, then the next board comes by itself.
    await page.waitForFunction(([title, earned]) => document.querySelector('.task-paper .task-goal')?.textContent === title
      && Number(localStorage.getItem('kingdown.three-seals.v1')) === earned, [title, i + 1], { timeout: 15_000 });
    if (i) { await page.locator('.first-actions').getByRole('button', { name: 'Next puzzle', exact: true }).click(); continue; }
    if (!reload) continue;
    await exerciseOn(page, 'chain');
    await leaveBy(page, 'Learn map');
    await page.locator('.kd-learn-map').waitFor();
    await page.reload();
    const map = page.locator('.kd-learn-map');
    await map.waitFor();
    assert.match(await map.locator('.kd-gauntlet-tag').innerText(), /1\/22/);
    assert.deepEqual(await map.locator('.kd-learn-seal').evaluateAll(nodes => nodes.slice(0, 3).map(n => n.dataset.status)), ['won-clean', 'current', 'locked']);
    await hit44(page, '.kd-learn-map .kd-learn-seal[data-status="current"]', '375x667 map after a solve');
    await map.getByRole('button', { name: 'Continue', exact: true }).click();
  }
  await puzzleOn(page, 2);
  assert.equal(await page.locator('.kd-learn-trail [data-status=solved]').count(), 3);
  assert.deepEqual((await stored(page)).solved, ['tc-a2-beast-three-in-a-row']);
  note('Three opening puzzles solved on the match board. The campaign credits the Beast once.');
}

try {
  // A saved first act lets later screen checks revisit the original Archer puzzle.
  let archerSave;
  const channel = engineName;
  browser = await launch({ channel, args: muteArgs(channel) });
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${origin}/`)).ok) break; } catch { /* not yet */ }
    if (i > 100) throw new Error(`vite preview does not answer:\n${serverLog}`);
    await new Promise(done => setTimeout(done, 150));
  }

  // 1. The default page only loads the full course on demand.
  for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
    const { context, page } = await open(viewport);
    await page.goto(`${origin}/`, { waitUntil: 'load' });
    await page.locator('.play-home').waitFor();
    await page.waitForTimeout(2500);
    const facts = await page.evaluate(key => ({
      nodes: document.querySelectorAll('[class*="kd-learn"], [class*="kd-gauntlet"]').length,
      attribute: document.documentElement.dataset.gauntlet ?? null,
      chunk: performance.getEntriesByType('resource').filter(entry => /\/controller-[^/]*\.(js|css)$/.test(entry.name)).length,
      key: localStorage.getItem(key),
    }), KEY);
    const learnWrites = (await writes(page)).filter(w => w.key.startsWith('kingdown.learn'));
    assert.deepEqual({ ...facts, writes: learnWrites.length }, { nodes: 0, attribute: null, chunk: 0, key: null, writes: 0 }, `default page at ${viewport.width}`);
    note(`default / at ${viewport.width}x${viewport.height}: 0 Learn nodes, 0 controller chunk loads, 0 ${KEY} writes`);
    if (viewport.width === 1280) {
      await hit44(page, '.home-learn', 'Home Learn');
      await hit44(page, '.home-quick', 'Play the Archer exercise');
      assert.equal(await page.locator('.home-practice, .home-guide').count(), 0, 'Learn is the one door to the exercises and the Guide');
      // Learn opens the map while an opening puzzle is still to do.
      await page.locator('.home-learn').click();
      const map = page.getByRole('dialog', { name: 'Learn', exact: true });
      await map.locator('[data-key="seal-1"]').waitFor({ timeout: 15_000 });
      assert.match(await map.locator('[data-key="seal-1"]').getAttribute('aria-label'), /Capture the Queen, next/);
      assert.match(await map.locator('[data-key="seal-2"]').getAttribute('aria-label'), /locked/);
      assert.equal(new URL(page.url()).hash, '#learn');
      await page.goBack();
      await map.waitFor({ state: 'hidden' });
      await page.locator('.home-quick').waitFor();
      // PLAY opens the first shot on the match board for a new player. The player takes it back and leaves.
      await page.locator('.home-quick').click();
      await exerciseOn(page, 'shot');
      await step(page, 'd5');
      await step(page, 'd7');
      assert.doesNotMatch(await labelOf(page, 'd7'), /Queen/, 'the shot is on the board');
      await undo(page);
      assert.match(await labelOf(page, 'd7'), /Queen/, 'Undo brings the Queen back');
      // The first shot has Skip. Its one way out is Home in the Menu.
      assert.equal(await page.getByRole('button', { name: 'Skip to the battle', exact: true }).count(), 1, 'the first shot has Skip');
      await leaveBy(page, 'Home');
      await page.waitForFunction(() => document.body.dataset.page === 'home' && !document.querySelector('.play-game'));
      assert.equal((await saveWrites(page)).length, 0, 'an unfinished shot does not write a match');
      assert.equal(await page.evaluate(k => localStorage.getItem(k), KEY), null, 'no unearned progress');
      assert.equal(await sealsStored(page), null, 'no unearned opening puzzle');
      await startBotMatch(page);
      await page.waitForSelector('.play-grid:not([inert])');
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.locator('dialog.game-menu-dialog[open]').waitFor();
      const menu = page.locator('dialog.game-menu-dialog[open]');
      assert.equal(await menu.getByRole('button', { name: 'Resign' }).count(), 1);
      await menu.getByText('More settings', { exact: true }).click();
      assert.equal(await menu.getByRole('button', { name: 'Piece names' }).count(), 1);
      await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
      await guideFromMenu(page);
      await page.getByRole('dialog', { name: 'Guide' }).waitFor();
      note('Home has PLAY and Learn. Menu has Guide, Piece names and Resign.');
    }
    await context.close();
  }
  assert.deepEqual(errors, [], 'the default page has no console or page error');

  // The strip and its opt-in Hint belong to the plain board. On the painted board the strip is transparent.
  // Keep the default route above on the website look.
  // 2. The phone.
  {
    const { context, page } = await open({ width: 375, height: 667 });
    await page.goto(`${origin}/?home=plain&bar=plain&learn=1&hints=on`);
    await page.locator('.kd-learn-map').waitFor();
    const map = await page.evaluate(() => {
      const r = document.querySelector('.kd-learn-map').getBoundingClientRect(), scrim = document.querySelector('.kd-learn-scrim');
      const home = [...document.querySelectorAll('.kd-learn-map .kd-gauntlet-actions button')].at(-1).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, home: home.bottom, page: document.scrollingElement.scrollHeight - innerHeight, scrim: scrim.scrollHeight - scrim.clientHeight,
        acts: document.querySelectorAll('.kd-learn-map .kd-learn-act:not(.kd-learn-guide)').length, shelf: [...document.querySelectorAll('.kd-learn-map .kd-learn-tile')].map(tile => tile.textContent),
        seals: document.querySelectorAll('.kd-learn-map .kd-learn-seal').length, locked: document.querySelectorAll('.kd-learn-map .kd-learn-seal:disabled').length };
    });
    assert.ok(map.top >= 0 && map.bottom <= 667 && map.home <= map.bottom, `the map and its Home button fit the screen (${JSON.stringify(map)})`);
    // A locked act is not on the map. The shelf shows the pieces, kings and cards in its place.
    assert.deepEqual([map.page <= 0, map.scrim <= 0, map.acts, map.seals, map.locked, map.shelf], [true, true, 1, 8, 7, ['Pieces', 'Kings', 'Cards']], `the map: ${JSON.stringify(map)}`);
    assert.match(await page.locator('.kd-learn-map .kd-gauntlet-tag').innerText(), /0\/22/);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Start', 'the focus is on Start');
    note('375x667: the map shows Act I with 8 seals (1 open, 7 locked), the shelf with Pieces, Kings and Cards, and Home, with no scroll; the focus is on Start');
    await hit44(page, '.kd-learn-map .kd-learn-seal', '375x667 map');
    note('375x667: the open map seal has a tap area of 44 px or more (elementFromPoint); a locked seal takes no tap');
    await shot(page, '01-map-375.png');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await playOpening(page, true);
    for (const index of [2, 3, 4, 5]) {
      await puzzleOn(page, index);
      await solve(page, index);
      await page.locator('.kd-learn-cheer .kd-gauntlet-primary').click();
    }
    archerSave = await page.evaluate(key => localStorage.getItem(key), KEY);
    assert.equal(JSON.parse(archerSave).solved.length, 5);
    await puzzleOn(page, 0);
    await stripFits(page, 'Act I');
    note("375x667: the strip shows the score, Act I and Hint, and covers nothing on the rival's side or the board");
    await hit44(page, '.kd-learn-hud .kd-button', '375x667 strip');
    note('375x667: Hint in the strip has a tap area of 44 px or more in the screen (elementFromPoint)');
    // The hint: first the piece, then also the target.
    await page.getByRole('button', { name: 'Show a hint' }).click();
    await page.locator('.play-square[data-hint="piece"]').waitFor();
    assert.match(await page.locator('.play-square[data-hint="piece"]').getAttribute('aria-label'), /^f4 /);
    assert.equal(await page.locator('.play-square[data-hint="target"]').count(), 0);
    await page.getByRole('button', { name: 'Show a hint' }).click();
    await page.locator('.play-square[data-hint="target"]').waitFor();
    assert.match(await page.locator('.play-square[data-hint="target"]').getAttribute('aria-label'), /^h6 /);
    assert.deepEqual((await stored(page)).hintsUsed, { 'tc-a1-archer-arrow-over-the-wall': 2 });
    note('375x667: Hint marks the Archer on f4, then also the target h6; 2 hints recorded');
    await assertSilent(page, 'step 2, 375x667');
    await shot(page, '02-hint-375.png');
    await solve(page, 0);
    await cheerClear(page, 'The shot went over the pawn!');
    assert.deepEqual((await stored(page)).solved, [...JSON.parse(archerSave).solved, 'tc-a1-archer-arrow-over-the-wall']);
    note('375x667: puzzle 1 solved by real clicks (f4, h6, End turn): the cheer line on the paper and Next puzzle, with no square of rank 1 or 8 under them');
    await shot(page, '03-solved-375.png');
    await page.keyboard.press('Enter');
    await puzzleOn(page, 6);
    note('375x667: Enter after the Archer opens the first lesson of Act II');
    assert.deepEqual(await saveWrites(page), []);
    await context.close();
  }

  {
    // A direct link still opens the original campaign board for hints and wrong moves.
    const { context, page } = await open({ width: 375, height: 667 });
    await page.goto(`${origin}/?home=plain&bar=plain&learn=2&hints=on`);
    await puzzleOn(page, 1);
    // The natural wrong try (the campaign trap): the Beast stops one capture early, and the board gives no clue.
    for (const s of ['d4', 'e5', 'f6', 'end']) await step(page, s);
    await puzzleOn(page, 1, { why: WRONG });
    assert.match(await labelOf(page, 'd4'), /Beast/i, 'the Beast is on d4 again');
    assert.match(await labelOf(page, 'e5'), /Pawn/i, 'the pawn is on e5 again');
    assert.deepEqual((await stored(page)).misses, { 'tc-a2-beast-three-in-a-row': 1 });
    note(`375x667: the trap (the Beast stops on f6) shows the retry message "${TRAP_WHY}", the start position comes back, 1 miss recorded`);
    await shot(page, '04-wrong-move-375.png');
    // Any other wrong move gets the same words.
    // They stay until the next press: they outlive the time of an ordinary message, and the press on g1 closes them.
    await page.waitForTimeout(5_000);
    assert.equal(await page.locator('.task-words > .trap-why:visible', { hasText: WRONG }).count(), 1, 'the words wait for the player');
    await step(page, 'g1');
    await page.locator('.trap-why').waitFor({ state: 'detached', timeout: 8_000 });
    for (const s of ['f1', 'end']) await step(page, s);
    await puzzleOn(page, 1, { why: WRONG });
    assert.equal(await page.locator('.play-toast').count(), 0, 'the words stand on the paper only: no message lies over the board');
    assert.deepEqual((await stored(page)).misses, { 'tc-a2-beast-three-in-a-row': 2 });
    note(`375x667: a wrong move that is not the trap (King g1 to f1) shows "${WRONG}", 2 misses recorded`);
    await solve(page, 1, { hints: true });
    assert.deepEqual((await stored(page)).solved, ['tc-a2-beast-three-in-a-row']);
    await page.locator('.kd-learn-cheer').getByRole('button', { name: 'Map' }).click();
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Home' }).click();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-learn"]').count(), 0, 'Home removes the Learn screens');
    assert.ok(!/[?&]learn=/.test(page.url()), `the link loses its Learn value: ${page.url()}`);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null);
    note('375x667: Home clears the Learn link and screens with no local save');
    assert.deepEqual(await saveWrites(page), [], 'the phone run writes no saved game');
    await context.close();
  }

  // 3. The strip at 390x844, and at 375x667 with 150% text.
  for (const [viewport, textScale] of [[{ width: 390, height: 844 }, 100], [{ width: 375, height: 667 }, 150]]) {
    const { context, page } = await open(viewport, { textScale, seed: archerSave });
    await page.goto(`${origin}/?home=plain&bar=plain&learn=1`);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    await stripFits(page, 'Act I', { hints: false });
    await solve(page, 0);
    await cheerClear(page, 'The shot went over the pawn!');
    note(`${viewport.width}x${viewport.height} at ${textScale}% text: the strip fits with no overlap and has no Hint (hints parked); the paper and the buttons of the solve cover no square of rank 1 or 8`);
    await shot(page, `05-solved-${viewport.width}-${textScale}.png`);
    await assertSilent(page, `step 3, ${viewport.width}x${viewport.height}`);
    assert.deepEqual(await saveWrites(page), []);
    await context.close();
  }

  // 4. The desktop: all 22 puzzles to the end screen.
  {
    const { context, page } = await open({ width: 1280, height: 800 });
    await page.goto(`${origin}/?home=plain&bar=plain&learn=1&hints=on`);
    await page.locator('.kd-learn-map').waitFor();
    await shot(page, '06-map-1280.png');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await playOpening(page);
    const remaining = [2, 3, 4, 5, 0, ...[...PUZZLES.keys()].slice(6)];
    for (const [n, index] of remaining.entries()) {
      await puzzleOn(page, index);
      if (index === 0) await stripFits(page, 'Act I');
      if ([0, 1, 8, 13, 18, 19].includes(index)) await shot(page, `07-puzzle${index + 1}-1280.png`);
      await solve(page, index, { hints: true });
      assert.equal((await stored(page)).solved.length, n + 2, `puzzle ${index + 1} is stored as solved`);
      note(`1280x800: puzzle ${index + 1} solved by real clicks (${PUZZLES[index].steps.map(s => typeof s === 'string' ? s : s.use ?? s.pick ?? `Bot to ${s.bot}`).join(', ')})`);
      if (index === 19) await shot(page, '08-solved22-1280.png');
      await page.locator('.kd-learn-cheer .kd-gauntlet-primary').click();
    }
    await page.locator('.kd-learn-complete').waitFor({ timeout: 10_000 });
    const done = await stored(page);
    assert.equal(done.solved.length, 20);
    assert.ok(done.completedAt, 'completedAt is set');
    assert.match(await page.locator('.kd-learn-complete').innerText(), /All 22 solved!/i);
    for (const name of ['Play Bot', 'Review puzzles', 'Daily Puzzles', 'Home']) await page.getByRole('button', { name, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Play Bot', 'the focus is on Play Bot');
    note('1280x800: the end screen shows "All 22 solved!", the three acts, Play Bot, Review puzzles, Daily Puzzles and Home');
    await shot(page, '09-complete-1280.png');
    await page.getByRole('button', { name: 'Review puzzles', exact: true }).click();
    await exerciseOn(page, 'shot');
    assert.match(await labelOf(page, 'd5'), /Archer/, 'the first Archer shot is on the board again');
    note('1280x800: Review puzzles opens the first Archer shot and keeps the progress');
    await assertSilent(page, 'step 4, 1280x800');
    await leaveBy(page, 'Learn map');
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Home' }).click();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-learn"]').count(), 0);
    assert.ok(!/[?&]learn=/.test(page.url()), `the link loses its Learn value: ${page.url()}`);
    assert.equal((await stored(page)).solved.length, 20);
    assert.deepEqual(await saveWrites(page), [], 'the desktop run writes no saved game');
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), null);
    note('0 writes to kingdown.save and the game settings in each Learn run');
    await context.close();
  }

  // 5. Full motion: the board's own win moment (the King falls, the shake and the sparks) with no error.
  {
    const { context, page } = await open({ width: 1280, height: 800 }, { motion: 'no-preference', seed: archerSave });
    await page.goto(`${origin}/?learn=1`);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    await noResign(page, '1280x800 puzzle 1');
    note('1280x800: the game menu of a Learn puzzle has one way out (Learn map), no Resign and no "Learn the pieces" row');
    await solve(page, 0);
    await page.waitForTimeout(1500);
    assert.deepEqual(await saveWrites(page), []);
    note('1280x800 with full motion: puzzle 1 solved, the win moment and the solved card with no error');
    await assertSilent(page, 'step 5, full motion');
    await context.close();
  }

  // 6. Home, browser history and the saved local game.
  {
    const { context, page } = await open({ width: 390, height: 844 }, { seed: archerSave });
    await page.goto(`${origin}/?home=plain`);
    await startBotMatch(page);
    await gameReady(page);
    for (const action of ['e2', 'e4', 'end']) await step(page, action);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('kingdown.save'))?.moves?.length >= 2);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Resign', exact: true }).waitFor(); // the moves of a match stand on its scroll, not in the Menu
    await shot(page, '10-menu-after-move-390.png');
    await assertSilent(page, 'step 6, the game menu');
    await settle(page);
    const beforeLearn = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    // Learn opens its map also when the opening puzzles are done: the Guide is two presses from Home, and so is the next puzzle.
    await page.locator('.home-learn').click();
    await page.locator('.kd-learn-map').waitFor();
    assert.equal(new URL(page.url()).hash, '#learn');
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Pieces', exact: true }).click();
    await page.locator('.field-guide').waitFor();
    // The Guide came from Learn. Back returns to that map (shell.ts). Leave it for Home before reopening Learn.
    await page.goBack();
    await page.locator('.kd-learn-map').waitFor();
    assert.equal(new URL(page.url()).hash, '#learn');
    assert.equal(await page.locator('.kd-learn-scrim').count(), 1, 'Back from the Guide returns to one Learn map');
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForFunction(() => document.body.dataset.page === 'home' && !document.querySelector('.field-guide') && !document.querySelector('[class*="kd-learn"]'));
    await page.locator('.home-learn').click();
    await page.locator('.kd-learn-map').waitFor();
    assert.equal(await page.locator('.kd-learn-scrim').count(), 1, 'Learn opens one map after the Guide');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    const priorWrites = await saveWrites(page);
    const saved = await page.evaluate(() => localStorage.getItem('kingdown.save'));
    const afterLearn = JSON.parse(saved);
    assert.equal(afterLearn.moves[0], 'e2-e4');
    assert.deepEqual(afterLearn.moves, beforeLearn.moves, 'opening Learn preserves the local moves');
    assert.ok(afterLearn.summary.playedMs > beforeLearn.summary.playedMs, 'opening Learn flushes the game clock');
    await leaveBy(page, 'Learn map');
    await page.locator('.kd-learn-map').waitFor();
    assert.deepEqual([await page.locator('.kd-learn-scrim').count(), await page.locator('.kd-learn-hud').count()], [1, 0], 'Learn map opens one map and closes the puzzle');
    await shot(page, '11-map-390.png');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    await page.goBack();
    await page.locator('.kd-learn-map').waitFor();
    assert.equal(await page.locator('.kd-learn-hud').count(), 0, 'Back from a puzzle opens the map that it came from');
    // Forward returns to the map, as a reload of a puzzle does. It must not put a second map or a second run over the first.
    await page.goForward();
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.kd-learn-scrim').count(), 1, 'Forward from the map keeps one map');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    assert.deepEqual([await page.locator('.kd-learn-map').count(), await page.locator('.kd-learn-hud').count()], [0, 1],
      'Continue after Forward opens one puzzle with no map over it');
    await page.goBack();
    await page.locator('.kd-learn-map').waitFor();
    assert.equal(await page.locator('.kd-learn-scrim').count(), 1, 'Back after Forward opens one map');
    await page.goBack();
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-learn"]').count(), 0, 'Back from the map removes Learn');
    await page.goForward();
    assert.equal(new URL(page.url()).hash, '#learn');
    await page.locator('.kd-learn-map').waitFor();
    await page.waitForTimeout(520); // a second press in the same place on a new screen is a double tap until then (play/double-hit.ts)
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved, 'Back and Forward preserve the local save');
    assert.deepEqual(await saveWrites(page), priorWrites, 'practice does not write the local game');
    assert.equal(await page.locator('.kd-learn-hud').count(), 1, 'only one puzzle is active');
    note('390x844: Moves opens from Menu. Learn on Home opens the map, with the Guide and the next puzzle one press away. Learn map in the Menu opens the map. Back opens the map, then Home. Forward opens the Learn map and Start works. The local save is intact');

    await leaveBy(page, 'Learn map');
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[class*="kd-learn"]') && !document.querySelector('dialog[open]'));
    assert.equal(await page.evaluate(() => document.body.dataset.page), 'home');
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved);
    note('390x844: Learn map in the Menu opens the map; Home on the map opens Home and keeps the saved local match intact');

    await settle(page);
    const homeUrl = page.url();
    await page.goto(`${origin}/?home=plain&learn=19`);
    await puzzleOn(page, 18);
    await page.goBack();
    assert.equal(page.url(), homeUrl, 'Back from an untouched direct board reaches the previous page');
    await page.locator('.play-home').waitFor();
    assert.equal(await page.locator('[class*="kd-learn"]').count(), 0, 'Back removes the direct puzzle');
    await page.goForward();
    assert.equal(new URL(page.url()).searchParams.get('learn'), '19');
    await puzzleOn(page, 18);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved, 'the direct link preserves the local save');
    assert.deepEqual(await saveWrites(page), []);
    note('Before any board input, Back from ?learn=19 opens the previous page. Forward restores the Strike board and keeps the local save');
    await context.close();
  }

  // 7. Back while the board code loads: the check holds the board chunks until the player has left. The Menu comes with the board, so Back leaves here.
  {
    const { context, page } = await open({ width: 375, height: 667 }, { seed: archerSave });
    let release, held = 0;
    const gate = new Promise(done => { release = done; });
    // The board code is the board-api chunk (loadBoardCode in main.ts); the Learn and Daily code does not need it.
    await page.route(/\/assets\/board-api-[^/]*\.js$/, async route => { held++; await gate; await route.continue(); });
    await page.goto(`${origin}/?home=plain&learn=1`);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.locator('.kd-learn-hud').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.kd-learn-hud').isVisible(), false, 'the strip does not lie over Home while the board loads');
    await page.waitForFunction(() => performance.getEntriesByType('resource').length > 0);
    assert.ok(held > 0, 'the check holds at least one board chunk');
    assert.notEqual(await page.evaluate(() => document.body.dataset.page), 'game', 'the board waits for its code');
    await page.goBack();
    await page.locator('.kd-learn-map').waitFor();
    const loaded = page.waitForResponse(/\/assets\/board-api-[^/]*\.js$/, { timeout: 15_000 });
    release();
    // The board code comes in now; the old start must not open the puzzle over the map, nor as a normal game.
    await loaded;
    await page.waitForTimeout(2500);
    const left = () => page.evaluate(() => ({ page: document.body.dataset.page, hud: !!document.querySelector('.kd-gauntlet-hud'), game: !!document.querySelector('.play-game'), maps: document.querySelectorAll('.kd-learn-map').length }));
    let after = await left();
    assert.deepEqual(after, { page: 'home', hud: false, game: false, maps: 1 }, `Back in the board load: ${JSON.stringify(after)}`);
    await page.locator('.kd-learn-map').getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.kd-learn-map'));
    await page.locator('.play-home').waitFor();
    after = { ...await left(), search: await page.evaluate(() => location.search) };
    assert.deepEqual(after, { page: 'home', hud: false, game: false, maps: 0, search: '' }, `Home after the board load: ${JSON.stringify(after)}`);
    const stray = (await writes(page)).filter(w => ['kingdown.save', 'kingdown.sync'].includes(w.key));
    assert.deepEqual(stray, [], 'Back in the board load writes no kingdown.save and no kingdown.sync');
    note(`375x667: Back while the board code loads (the board code held) opens the map, then Home; no game opens, no kingdown.save or kingdown.sync write`);
    await context.close();
  }

  // 8. Each goal and its sentence are whole: on the paper, clear of the Guide, or in the reader where the paper is thin. Also with the phone's text at 150%.
  for (const [viewport, adjust] of [[{ width: 375, height: 667 }, 100], [{ width: 375, height: 667 }, 150], [{ width: 390, height: 844 }, 150]]) {
    if (adjust !== 100 && engineName !== 'chromium') { console.log(`--  ${engineName}: the text-size-adjust cells run in Chromium only (no mobile context)`); continue; }
    const { context, page } = await open(viewport, { adjust, seed: archerSave });
    const size = `${viewport.width}x${viewport.height}`, before = unfit.length;
    for (let index = 0; index < PUZZLES.length; index++) {
      if (index === 0) { await page.goto(`${origin}/?learn=1`); await page.getByRole('button', { name: 'Continue', exact: true }).click(); }
      else { await settle(page); await page.goto(`${origin}/?learn=${index + 1}`); }
      await puzzleOn(page, index);
      const at = `text ${adjust}%, puzzle ${index + 1}`, fit = await taskWhole(page, at);
      assert.ok(fit?.goal && (fit.thin ? fit.ask : fit.line), `${size} ${at}: the goal and its sentence show`);
      if (adjust === 100 && !(fit.goal.lines <= 2 && (fit.ask?.lines ?? 0) <= 2)) unfit.push(`${size} ${at}: the goal takes ${fit.goal.lines} lines, the reader ${fit.ask?.lines ?? 0}`);
      if (!fit.clear) unfit.push(`${size} ${at}: the paper lies on the Guide`);
    }
    if (unfit.length === before) note(`${size}, text ${adjust}%: each of the 20 goals and its sentence is whole on the paper or in the reader, clear of the Guide`);
    else console.log(`--  ${size}, text ${adjust}%: ${unfit.length - before} texts do not fit (the list stands at the end)`);
    await context.close();
  }

  // 9. A normal game message with reduced motion closes by itself after 4 s. The storage refuses kingdown.save only
  // after the game is on the screen (a slow board load builds the game screen again, and that removes a message).
  {
    const { context, page } = await open({ width: 375, height: 667 });
    await context.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, value) { if (k === 'kingdown.save' && window.__refuseSave) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return set.call(this, k, value); };
    });
    await page.goto(`${origin}/?home=plain`);
    await startBotMatch(page);
    await gameReady(page);
    await page.evaluate(() => { window.__refuseSave = true; });
    // A setting change writes the saved game; the write fails, and the game shows its "cannot save" message.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('dialog.game-menu-dialog[open]').waitFor();
    const toast = page.locator('.play-toast', { hasText: 'This device cannot save your match.' });
    await page.locator('dialog.game-menu-dialog[open] .menu-preferences summary').click();
    await page.getByRole('switch', { name: /Coordinates/ }).click();
    await toast.waitFor({ state: 'attached', timeout: 10_000 });
    const shown = Date.now();
    await page.keyboard.press('Escape');
    await page.locator('dialog.game-menu-dialog[open]').waitFor({ state: 'detached' });
    await page.waitForTimeout(Math.max(0, 3000 - (Date.now() - shown)));
    assert.equal(await toast.count(), 1, 'with reduced motion the game message is still in view after 3 s');
    await toast.waitFor({ state: 'detached', timeout: Math.max(1, 6500 - (Date.now() - shown)) });
    const gone = (Date.now() - shown) / 1000;
    assert.ok(gone >= 3.5 && gone <= 6.5, `with reduced motion the game message closes between 3.5 s and 6.5 s, not after ${gone.toFixed(1)} s`);
    note(`375x667, reduced motion: the normal game message "This device cannot save your match." closes by itself after ${gone.toFixed(1)} s`);
    const saved = await page.evaluate(() => localStorage.getItem('kingdown.save'));
    for (const action of ['e2', 'e4']) await step(page, action);
    assert.match(await labelOf(page, 'e4'), /Pawn/i, 'the unsaved pawn move is on the board');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.locator('dialog.game-menu-dialog[open]').waitFor({ state: 'detached' });
    const warning = page.locator('.home-note', { hasText: 'This device cannot save your match.' });
    await warning.waitFor();
    assert.ok(await warning.evaluate(node => node.getBoundingClientRect().bottom <= innerHeight), 'Home shows the save warning without a scroll');
    await shot(page, '12-unsaved-game-375.png');
    // Hold the fade open. Menu and Home work before the play clock starts.
    await page.evaluate(() => document.documentElement.style.setProperty('--dur-reduced-in', '3500ms'));
    await page.locator('.home-resume[data-saved="computer"]').click();
    await page.locator('.play-game[data-state="draft"][data-can-finish="true"]').waitFor();
    assert.match(await labelOf(page, 'e4'), /Pawn/i, 'Continue keeps the pawn on e4 from memory');
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved);
    await page.evaluate(() => { window.__refuseSave = false; });
    await page.evaluate(() => document.documentElement.style.removeProperty('--dur-reduced-in'));
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.locator('dialog.game-menu-dialog[open]').waitFor({ state: 'detached' });
    await page.locator('.play-home:not([hidden]) .home-resume[data-saved="computer"]').waitFor();
    assert.equal(await warning.count(), 0, 'The warning clears when storage works again');
    assert.notEqual(await page.evaluate(() => localStorage.getItem('kingdown.save')), saved);
    await page.reload();
    await page.locator('.home-resume[data-saved="computer"]').click();
    await page.locator('.play-game[data-state="draft"][data-can-finish="true"]').waitFor();
    assert.match(await labelOf(page, 'e4'), /Pawn/i, 'The pawn stays on e4 after storage recovers and the page reloads');
    note('375x667: with storage blocked, Home shows the save warning. Continue restores the unsaved pawn on e4 from memory.');
    await context.close();
  }

  // 10. The shared board handles two sequential taps with a queued click after each slow pointer-up.
  {
    const { context, page } = await open({ width: 390, height: 844 }, { seed: archerSave });
    await page.goto(`${origin}/?learn=1`);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await puzzleOn(page, 0);
    assert.equal(await page.locator('.play-board-host').getAttribute('data-engine'), 'papercraft');
    for (const selected of ['true', 'false']) {
      if (selected === 'false') await page.waitForTimeout(400); // a second hit inside 350 ms is the same finger (render/tap.ts)
      const tap = await square(page, 'f4').evaluate(cell => {
        const rect = cell.getBoundingClientRect();
        const init = { bubbles: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, pointerType: 'touch', isPrimary: true };
        cell.dispatchEvent(new PointerEvent('pointerdown', init));
        const up = new PointerEvent('pointerup', init);
        const click = new MouseEvent('click', { ...init, detail: 1 });
        cell.closest('.play-board').addEventListener('pointerup', () => {
          const ready = performance.now() + 150;
          while (performance.now() < ready) { /* Hold the handler while the click is queued. */ }
        }, { once: true });
        const started = performance.now();
        cell.dispatchEvent(up);
        const elapsed = performance.now() - started;
        const afterUp = cell.getAttribute('aria-selected');
        cell.dispatchEvent(click);
        return { elapsed, gap: click.timeStamp - up.timeStamp, afterUp, afterClick: cell.getAttribute('aria-selected') };
      });
      assert.ok(tap.elapsed >= 150 && tap.gap < 120, 'the handler takes more time than the gap between the events');
      assert.equal(tap.afterUp, selected, 'the pointer-up toggles selection');
      assert.equal(tap.afterClick, selected, 'the queued click does not toggle selection again');
    }
    note('papercraft: two sequential taps toggle the Archer once each, with a queued click and a slow pointer-up');
    await context.close();
  }

  assert.equal(unfit.length, 0, `each text of a puzzle is whole and in its place:\n  ${unfit.join('\n  ')}`);
  assert.deepEqual(errors, [], 'no console or page error');
  note('silent: in each step with a click, sound went only through the gain of 0, and no connection reached the speakers');
  note(`0 console errors, 0 page errors${resizeNotes || cancelNotes ? ` (WebKit: ${resizeNotes} ResizeObserver loop notes and ${cancelNotes} cancelled sound loads, not errors)` : ''}`);
  console.log(`\nverify-learn: ${results.length} checks passed. Pictures in ${out}`);
} catch (error) {
  console.error(error);
  if (errors.length) console.error(`errors:\n${errors.join('\n')}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
