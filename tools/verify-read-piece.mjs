import assert from 'node:assert/strict';
import { contextText, focusBoard, leaveBoard, openPieceRules, lanMoves, pressMenu } from './app-ui.mjs';
import { oldBoard, insideViewport, trapErrors, assertNoErrors } from './lib/checks.mjs';
import { fixture } from './read-verb-fixture.mjs';
const { page, seed, tap, marks, close } = await fixture(oldBoard());
const errors = trapErrors(page);
try {
  await seed('7k/8/n7/8/4P3/8/8/K7 w - - 0 1');
  await tap(40);
  assert.equal(await page.evaluate(() => window.view.marks.read.step.has(57)), true, 'enemy read shows its real reach');
  assert.match(await contextText(page), /Black knight/);
  await tap(28);
  assert.equal((await marks()).selected, 28);
  assert.equal((await marks()).read, undefined, 'own selection shows only legal move marks');
  assert.ok((await marks()).moves.includes(36));
  await tap(40);
  assert.equal((await marks()).selected, 28, 'a read keeps selection');
  assert.match(await contextText(page), /cannot capture the knight/);
  await openPieceRules(page);
  assert.equal(await page.locator('#rules').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-piece]')?.dataset.piece), 'knight');
  await page.keyboard.press('Escape');
  await tap(40);
  assert.equal((await marks()).read, undefined, 'same piece closes the read');
  await focusBoard(page);
  await page.keyboard.press('i');
  assert.match(await contextText(page), /White pawn/);
  assert.equal((await marks()).selected, 28, 'I keeps the move role');
  await leaveBoard(page);
  await page.keyboard.press('i');
  assert.equal(await page.evaluate(() => window.view.marks.read.step.has(36)), true, 'I outside the board leaves the read in place');
  assert.deepEqual(await lanMoves(page), []);
  await seed('7k/8/2a5/8/2P5/8/8/K7 w - - 0 1');
  await tap(42);
  assert.match(await contextText(page), /Shoots 2 squares straight or diagonally forward\./);
  await openPieceRules(page);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.piece-card')?.dataset.piece), 'archer', 'All rules focuses the rule card when the piece also has a lesson');
  await insideViewport(page, '#rules-rows .piece-card[data-piece="archer"]');
  // From the parked lessons check (ecfdfb3c1): the Guide frame is live on the old board.
  assert.equal(await page.evaluate(() => {
    const sheet = document.getElementById('rules').getBoundingClientRect();
    const head = document.querySelector('.lesson-guide-head').getBoundingClientRect();
    const focus = document.activeElement;
    return head.top >= sheet.top && head.bottom <= sheet.bottom && focus.matches('.piece-card')
      && getComputedStyle(focus).outlineStyle === 'solid';
  }), true, 'All rules keeps the full Guide head and outlines the card');
  const rulesTop = await page.locator('.lesson-guide-body').evaluate(el => el.scrollTop);
  assert.ok(rulesTop > 0, `All rules scrolls the Guide body to the card (scrollTop ${rulesTop})`);
  await page.keyboard.press('Escape'); await pressMenu(page, 'Guide');
  assert.equal(await page.locator('.lesson-guide-body').evaluate(el => el.scrollTop), 0, 'Menu Guide opens at the top after All rules');
  console.log('read-piece: 3 cases pass; I, toggle and All rules pass');
} finally { try { assertNoErrors(errors); } finally { await close(); } }
