// The special moves through the real board, with a mouse and by touch: the Ogre's capture or push,
// the Guard push, the Beast's capture chain and the Maester's swaps.
// Run: npm run check:browser special-moves (screenshots and browser-checks.json go to PLAYABLE_OUT).
import assert from 'node:assert/strict';
import { checkTabletButtons, checkButtonContent } from './lib/plugin-tablet-check.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contextText, endTurn, lanMoves, readyBoard } from './app-ui.mjs';
import { assertNoErrors, env, launch, oldBoard, shot, trapErrors } from './lib/checks.mjs';
const out = env('PLAYABLE_OUT');
mkdirSync(out, { recursive: true });
const browser = await launch();
const checks = [];
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, hasTouch: mobile });
    await page.addInitScript(() => sessionStorage.setItem('kingdown.title-seen', '1')); // skip the title screen (main.ts)
    trapErrors(page);
    const url = oldBoard();
    await page.goto(url);
    // The fresh game saves itself once its board is up; seeding before that loses the seed.
    await readyBoard(page); await page.waitForFunction(() => localStorage.getItem('kingdown.save'));
    async function seed(fen, rules) {
      await page.evaluate(({ fen, rules }) => localStorage.setItem('kingdown.save', JSON.stringify({ fen, rules, back: '', moves: [], white: 'human', black: 'human', sound: false })), { fen, rules });
      await page.goto(url); await readyBoard(page);
      await page.waitForFunction(() => window.view.pos && !window.view.scene.animating);
    }
    async function tap(sq) {
      const p = await page.evaluate(s => window.view.screenOf(s), sq);
      if (mobile) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
    }
    async function button(id) {
      if (mobile) await page.locator(id).tap(); else await page.click(id);
    }
    const played = async n => {
      await page.waitForFunction(n => JSON.parse(localStorage.getItem('kingdown.save')).moves.length === n, n);
      await page.waitForFunction(() => !window.view.scene.animating); // a tap during a move or a rewind skips it
    };
    const ogre = '7k/8/8/2p5/2O5/8/P7/K7 w - - 0 1';
    await seed(ogre);
    const bounds = await page.locator('#board').boundingBox();
    await tap(26); assert.match(await contextText(page), /Can push a neighbour/);

    await tap(34); await page.locator('#move-choice').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#move-choice-title').innerText(), 'Capture or push?');
    assert.equal(await page.locator('#choose-capture').innerText(), 'Capture on c5');
    assert.equal(await page.locator('#choose-push').innerText(), 'Push to c6');
    assert.equal(await page.locator('#move-choice .primary').count(), 1);
    await checkTabletButtons(page, '#move-choice button');
    await checkButtonContent(page, '#move-choice button');
    assert.deepEqual(await lanMoves(page), []);
    assert.match(await page.locator('#move-choice-detail').innerText(), /c5.*c6/);
    await shot(page, `${mobile ? 'mobile' : 'desktop'}-choice`);
    await button('#cancel-choice'); await played(0);
    assert.equal(await page.locator('#move-choice').isVisible(), false);
    await tap(26); await tap(34); await button('#choose-push'); await played(1);
    assert.match((await lanMoves(page)).join(' '), /Oc4>c5-c6/);
    assert.ok(await page.evaluate(() => window.view.pos.board[42] > 0 && window.view.pos.board[34] > 0 && !window.view.pos.board[26]));
    await button('#undo'); await played(0);
    await tap(26); await tap(34); await button('#choose-capture'); await played(1);
    assert.match((await lanMoves(page)).join(' '), /Oc4xc5/);
    assert.equal(await page.evaluate(() => window.view.pos.board[42] > 0), false);
    assert.deepEqual(await page.locator('#board').boundingBox(), bounds);
    checks.push(`${mobile ? 'touch' : 'mouse'}: capture/push chooser, cancel, both outcomes, undo and stable board`);

    await seed('7k/8/8/2g5/2O5/8/P7/K7 w - - 0 1');
    await tap(26); await tap(34); await played(1);
    assert.equal(await page.locator('#move-choice').isVisible(), false);
    assert.match((await lanMoves(page)).join(' '), /Oc4>c5-c6/);
    checks.push(`${mobile ? 'touch' : 'mouse'}: Guard push needs no ambiguous choice`);

    const beast = '7k/8/5p2/3pp3/2nS4/8/8/K7 w - - 0 1';
    await seed(beast); await tap(27); await tap(26);
    assert.match(await contextText(page), /Capture again, or stop here/);
    assert.match(await contextText(page), /Each capture starts from the new square\./);
    assert.match(await page.locator('#stop-chain').innerText(), /1 bite/);
    assert.deepEqual(await lanMoves(page), []);
    await page.keyboard.press('Escape'); await played(0);
    await tap(27); await tap(26); await button('#stop-chain'); await played(1);
    assert.match((await lanMoves(page)).join(' '), /Sd4xc4/);
    await button('#undo'); await played(0);
    await tap(27); await tap(26); await tap(35); await button('#stop-chain'); await played(1);
    assert.match((await lanMoves(page)).join(' '), /Sd4xc4xd5/);
    checks.push(`${mobile ? 'touch' : 'mouse'}: Beast cancel, finish after one, and continue then finish`);

    await seed(beast, { beastChainMax: 3 }); await tap(27); await tap(26);
    assert.match(await contextText(page), /up to 3 times in one turn/);
    await tap(35); await tap(36); await played(1);
    assert.deepEqual(await lanMoves(page), ['Sd4xc4xd5xe5']);
    assert.ok(await page.evaluate(() => window.view.pos.board[45] > 0));
    checks.push(`${mobile ? 'touch' : 'mouse'}: the third capture ends the chain and leaves f6 on the board`);

    await seed('7k/8/8/8/8/8/P7/MN5K w - - 0 1');
    await tap(0); assert.match(await contextText(page), /Swaps places with a friendly piece/);
    await tap(1); await played(1); assert.match((await lanMoves(page)).join(' '), /Ma1<>b1/);
    await button('#undo'); await played(0);
    await tap(0); await tap(7); await played(1); assert.match((await lanMoves(page)).join(' '), /Ma1<>h1/);
    checks.push(`${mobile ? 'touch' : 'mouse'}: Maester friendly swap and home-rank king swap`);
    if (!mobile) {
      await seed(ogre); await tap(26); await tap(34); await page.keyboard.press('Escape');
      assert.equal(await page.locator('#move-choice').isVisible(), false); await played(0);
      await tap(26); await page.keyboard.down('Shift'); await tap(34); await page.keyboard.up('Shift'); await played(1);
      assert.match((await lanMoves(page)).join(' '), /Oc4>c5-c6/);
      checks.push('keyboard: Escape cancels and Shift-click remains a push shortcut');
      await seed('7k/8/3o4/2p5/2O5/8/P7/K7 w - - 0 1');
      await tap(26); await tap(34); await button('#choose-capture'); await played(1);
      await endTurn(page);
      await tap(43); await tap(34); await page.locator('#move-choice').waitFor({ state: 'visible' });
      await page.keyboard.press('z'); // no game key acts under a dialog
      assert.equal(await page.locator('#move-choice').isVisible(), true);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')).moves.length), 1);
      checks.push('Z under an open choice does nothing');
      await page.evaluate(() => document.getElementById('undo').onclick());
      assert.equal(await page.locator('#move-choice').isVisible(), true);
      assert.equal(await page.locator('#undo').getAttribute('aria-disabled'), 'true');
      await button('#cancel-choice');
      await tap(43); await tap(34); await button('#choose-capture'); await played(2);
      await button('#undo'); await played(1);
      assert.equal(await page.locator('#move-choice').isVisible(), false);
      assert.ok(await page.evaluate(() => window.view.pos.board[34] > 0 && window.view.pos.board[43] > 0));
      checks.push('Undo waits for the choice and keeps the turn that was handed over');
    }
    await page.close();
  }
  assertNoErrors();
  writeFileSync(join(out, 'browser-checks.json'), JSON.stringify({ checksPassed: checks.length, checks, errors: [] }, null, 2) + '\n');
  console.log(JSON.stringify({ checksPassed: checks.length, checks, errors: [] }, null, 2));
} finally { await browser.close(); }
