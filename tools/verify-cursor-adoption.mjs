/** Production UI acceptance checks for the adopted Cursor work. Uses an isolated browser profile. */
// Run: npm run check:browser cursor-adoption (it builds and serves the app; the settings are in tools/lib/checks.mjs).
// Output in PLAYABLE_OUT: touch-mobile.png and adoption-browser.json, or adoption-failure.png when a check fails.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { boardHelp, endTurn, lastMoveText, lanMoves, pressMenu, readyBoard, waitForUi } from './app-ui.mjs';
import { assertNoErrors, env, launch, oldBoard, shot, trapErrors } from './lib/checks.mjs';
import { startGame } from './new-game-ui.mjs';

const url = oldBoard();
const out = env('PLAYABLE_OUT');
mkdirSync(out, { recursive: true });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
await page.addInitScript(() => sessionStorage.setItem('kingdown.title-seen', '1')); // skip the title screen (main.ts)
const errors = trapErrors(page), checks = [];
await page.addInitScript(() => {
  window.audioContexts = 0;
  const Audio = window.AudioContext;
  window.AudioContext = class extends Audio { constructor(...args) { super(...args); window.audioContexts++; } };
  window.searchRequests = [];
  const WorkerClass = window.Worker;
  window.Worker = class extends WorkerClass {
    postMessage(message, ...rest) { window.searchRequests.push(message.opts); return super.postMessage(message, ...rest); }
  };
});
async function ready() {
  await readyBoard(page);
  await page.waitForFunction(() => window.view.pos);
}
async function seed(fen, settings = {}, query = '') {
  if (query) {
    await page.goto(`${url}${query}&fen=${encodeURIComponent(fen)}`); await ready();
    settings = { ...settings, rules: await page.evaluate(() => ({ ...window.view.context.rules })) };
  }
  await page.evaluate(({ fen, settings }) => localStorage.setItem('kingdown.save', JSON.stringify({
    back: '', fen, moves: [], white: 'human', black: 'human', think: 800,
    skill: 'club', coords: true, resigned: null, sound: false, queen: false, ...settings,
  })), { fen, settings });
  await page.goto(url + query); await ready();
}
const point = square => page.evaluate(square => window.view.screenOf(square), square);
async function click(square) { const p = await point(square); await page.mouse.click(p.x, p.y); }
async function played(count) {
  await page.waitForFunction(count => JSON.parse(localStorage.getItem('kingdown.save')).moves.length === count, count);
  await page.waitForFunction(() => !window.view.scene.animating); // a tap during a move or a rewind skips it
}
async function drag(from, to) {
  const a = await point(from), b = await point(to);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up();
}
try {
  await page.goto(url); await ready();
  const savedSkill = () => page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).skill);
  /** The level New game shows when it opens. */
  const dialogLevel = async () => {
    await pressMenu(page, 'New game');
    const level = await page.evaluate(() => ({Casual:'beginner',Clever:'casual',Club:'club',Strong:'strong'})[document.querySelector('#level-slider')?.getAttribute('aria-valuetext')]);
    await page.keyboard.press('Escape');
    return level;
  };
  assert.equal(await dialogLevel(), 'club', 'New game offers the Club computer first');
  assert.equal(await savedSkill(), 'club');
  assert.equal(await page.locator('#clock,#time-w,#time-b,#try-these').count(), 0);
  await startGame(page, { mode: 'two', army: 'classic' }); await ready();
  // A staged local turn stays staged over a reload (F-010), so White ends the turn before it.
  await click(12); await click(28); await played(1); await endTurn(page);

  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('kingdown.save'));
    delete s.skill; s.sound = false; s.style = 'voxel';
    localStorage.setItem('kingdown.save', JSON.stringify(s));
  });
  await page.reload(); await ready();
  assert.equal(await savedSkill(), 'strong', 'an old save keeps the Strong computer');
  assert.equal(await page.locator('#sound').isChecked(), false);
  await click(52); await click(36); await played(2);
  assert.equal(await page.evaluate(() => window.audioContexts), 0, 'muted reload must not create an audio context');
  await startGame(page, { mode: 'computer', level: 'casual', army: 'classic' }); await ready(); await boardHelp(page, () => page.check('#queen'));
  await page.reload(); await ready();
  assert.equal(await savedSkill(), 'casual');
  assert.equal(await dialogLevel(), 'casual', 'New game remembers the level');
  assert.equal(await page.locator('#queen').isChecked(), true);
  checks.push('old saves retain Strong; the computer level, auto-queen and effective mute survive reload');

  await startGame(page, { mode: 'two', army: 'classic' }); await ready();
  await page.waitForTimeout(650);
  assert.deepEqual(await page.evaluate(() => window.view.marks.hint ?? []), []);
  assert.deepEqual(await lanMoves(page), []);
  await drag(12, 28); await played(1);
  assert.match((await lanMoves(page)).join(' '), /e2-e4/);
  await page.click('#undo'); await played(0);
  checks.push('real piece dragging plays through the normal move path');

  await seed('7k/4p3/8/8/8/8/P7/K7 b - - 0 1', { white: 'ai', black: 'human' });
  await drag(52, 36);
  await waitForUi(page, ui => ui.lan.join(' ').includes('e7-e5'));
  await played(1);
  await endTurn(page);
  await page.waitForFunction(() => window.searchRequests.length === 1 && document.getElementById('status').textContent === 'thinking…');
  await startGame(page, { mode: 'two', army: 'classic' }); await ready();
  await page.waitForTimeout(700); // a stale computer reply would land here
  assert.deepEqual(await lanMoves(page), []);
  checks.push('dragging works from the flipped Black view and a new game cancels the pending computer move');

  const promotion = '7k/P7/8/8/8/8/8/K7 w - - 0 1';
  await seed(promotion); await click(48); await click(56);
  await page.locator('#promo').waitFor({ state: 'visible' });
  await page.click('#cancel-promo'); // Cancel keeps the pawn and frees the board
  await page.locator('#promo').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#promo').isVisible(), false);
  assert.ok(await page.evaluate(() => window.view.pos.board[48] === 1 && document.getElementById('end-turn').getAttribute('aria-disabled') === 'true'));
  await click(48); await click(56);
  await page.locator('#promo').waitFor({ state: 'visible' });
  await page.locator('#promo button').filter({ hasText: 'rook' }).click(); await played(1);
  assert.equal(await page.evaluate(() => window.view.pos.board[56]), 4);
  await seed(promotion, { queen: true }); await click(48); await click(56); await played(1);
  assert.equal(await page.locator('#promo').isVisible(), false);
  assert.equal(await page.evaluate(() => window.view.pos.board[56]), 5);
  await seed(promotion, { queen: true }, '?rules=2017'); await click(48); await click(56);
  await page.locator('#promo').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#promo button').filter({ hasText: 'paladin' }).count(), 1);
  await page.locator('#promo button').filter({ hasText: 'archer' }).click(); await played(1);
  await page.goto(url); await ready();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).rules.promotionSet), 'anyNonKing');
  await startGame(page, { army: 'classic' }); await ready();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).rules.promotionSet), 'lineup:RNBQKBNR:RNBQKBNR');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).rules.ogreMode), 'push');
  checks.push('promotion dialog cancels cleanly; underpromotion works; auto-queen respects promotion sets; old games retain their rules and new games use current defaults');

  for (const [query, archer, beast, promotionText] of [
    ['', /2 squares away on a forward diagonal/, /any square next to it/, /queen, rook, bishop or knight/],
    ['?rules=2017', /1 square orthogonally/, /straight ahead/, /any piece except a king or Ogre\./],
    ['?rules=2021', /ahead or back/, /either forward diagonal/, /any piece except a king or Ogre\./],
  ]) {
    await seed('7k/8/8/8/4A3/8/P7/K7 w - - 0 1', {}, query);
    await pressMenu(page, 'Guide');
    assert.match(await page.locator('#rules-rows .piece-card[data-piece="archer"]').innerText(), archer);
    assert.match(await page.locator('#rules-rows .piece-card[data-piece="beast"]').innerText(), beast);
    assert.match(await page.locator('#rules-lead').innerText(), promotionText);
    await page.locator('#rules form button').click();
  }
  checks.push('guide and promotion text follow current, 2017 and 2021 presets');

  await seed('7k/8/8/2p5/8/2A5/8/4K3 w - - 0 1');
  const rest = await lastMoveText(page); // the Moves line before the shot
  await click(18); await click(34); await played(1);
  assert.match(await lastMoveText(page), /archer.*captures.*without moving/);
  await page.click('#undo'); await played(0);
  assert.equal(await lastMoveText(page), rest, 'Undo takes back the words of the shot');
  await click(18); await click(34); await played(1);
  assert.match(await lastMoveText(page), /archer.*captures.*without moving/);
  checks.push('Moves shows the shot and clears after staged Undo');

  // The Catapult lab armies are parked in New game (docs/PARKED.md); a saved Catapult army still plays.
  await page.evaluate(() => localStorage.setItem('kingdown.save', JSON.stringify({ back: 'COAQNRBK', fen: '', moves: [], white: 'human', black: 'human', sound: false })));
  await page.goto(url); await ready();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).back), 'COAQNRBK');
  await pressMenu(page, 'Guide');
  assert.equal(await page.locator('#rules-rows .piece-card[data-piece="catapult"]').count(), 1);
  await page.locator('#rules form button').click();
  await seed('7k/8/8/8/8/8/7r/7K w - - 0 1');
  assert.ok(await page.evaluate(() => document.querySelector('#board').classList.contains('king-in-check')
    && window.view.marks.check === 7));
  checks.push('a saved Catapult army plays; current pieces enter the guide; check marks the king');

  await seed('7k/8/4p3/8/4p3/8/4C3/K7 w - - 0 1');
  await click(12); await click(44); await played(1);
  assert.ok(await page.evaluate(() => window.view.pos.board[12] > 0 && window.view.pos.board[28] > 0 && !window.view.pos.board[44]));
  assert.match(await lastMoveText(page), /catapult.*captures.*without moving/);
  await page.click('#undo'); await played(0);
  await click(12); await click(44);
  await waitForUi(page, ui => ui.lan.join(' ').includes('Ce2*e6'));
  // A pointer press skips the arc; the Undo key cancels it while it still runs.
  await page.keyboard.press('z'); await played(0); await page.waitForTimeout(700);
  assert.ok(await page.evaluate(() => window.view.pos.board[44] > 0 && window.view.pos.board[12] > 0));
  checks.push('Catapult lob keeps the shooter and screen; keyboard Undo during the arc preserves the restored victim');

  await seed('7k/8/4p3/8/3V4/8/P7/K7 w - - 0 1');
  await click(27); await click(44); await click(43); await played(1);
  assert.ok(await page.evaluate(() => window.view.pos.board[43] > 0 && !window.view.pos.board[27] && !window.view.pos.board[44]));
  assert.match((await lanMoves(page)).join(' '), /Vd4xe6-d6/);
  assert.match(await lastMoveText(page), /reaver.*captures.*then lands on d6/);
  await page.click('#undo'); await played(0);
  await click(27); await click(44); await click(43);
  await waitForUi(page, ui => ui.lan.join(' ').includes('Vd4xe6-d6'));
  await page.keyboard.press('z'); await played(0); await page.waitForTimeout(700);
  assert.ok(await page.evaluate(() => window.view.pos.board[27] > 0 && window.view.pos.board[44] > 0 && !window.view.pos.board[43]));
  checks.push('Reaver capture-then-step uses the real selection path and cancels cleanly on keyboard Undo');

  await startGame(page, { mode: 'two', army: 'classic' }); await ready();
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(250);
  const a = await point(12), b = await point(28);
  const boardBounds = await page.locator('#board').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x-a.x)*i/6, y: a.y + (b.y-a.y)*i/6 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await played(1);
  assert.match((await lanMoves(page)).join(' '), /e2-e4/);
  assert.deepEqual(await page.locator('#board').boundingBox(), boardBounds, 'piece guidance must not move the board under a touch gesture');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(page, 'touch-mobile');
  checks.push('real touch events drag a pawn on the mobile layout without horizontal overflow');
  assertNoErrors();
  writeFileSync(join(out, 'adoption-browser.json'), JSON.stringify({ url, checksPassed: checks.length, checks, errors }, null, 2) + '\n');
  console.log(JSON.stringify({ checksPassed: checks.length, checks, errors }, null, 2));
} catch (error) {
  await shot(page, 'adoption-failure');
  console.error({ completed: checks, errors }); throw error;
} finally { await browser.close(); }
