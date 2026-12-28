// The new page's save wiring (src/interface/play/main.ts, interface-playable issue 01): the write after a step,
// Undo, End turn and the computer's reply; the stored game type; Continue of an old-page save with Strong, which
// plays and writes as Fierce; Coordinates and Sound stay; the kept line and copy of a save
// that this page cannot open. Unit tests cannot reach main.ts.
import assert from 'node:assert/strict';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';
import { releaseDriver, text } from './lib/release-browser.mjs';
import { isOn, pickKing, RETURNING, turn, UNDO_FIRST } from './lib/screen-names.mjs';
const browser = await launch();
// This round trip asserts the earlier Home's miniature board, saved rows and inline king plates.
const NEXT = new URL('next.html?look=before', env('PLAYABLE_URL')).href;
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function open(save, kept, marks = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  // Each write of the save, in order. The seed goes in before the record starts, so it is not a write of the page.
  await context.addInitScript(([save, kept, marks]) => {
    localStorage.setItem('kingdown.solo-launch-seen', '1');
    for (const [key, value] of Object.entries(marks)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    if (save) localStorage.setItem('kingdown.save', JSON.stringify(save));
    if (kept) localStorage.setItem('kingdown.save.kept', JSON.stringify(kept));
    window.writes = [];
    window.sawVersus = false;
    const versus = new MutationObserver(records => {
      for (const { addedNodes } of records) for (const node of addedNodes) {
        if (node instanceof Element && (node.matches('.play-versus') || node.querySelector('.play-versus'))) window.sawVersus = true;
      }
    });
    versus.observe(document, { childList: true, subtree: true });
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kingdown.save') { const s = JSON.parse(value); window.writes.push({ moves: s.moves.length, staged: s.staged ?? 0, skill: s.skill, pace: s.pace, coords: s.coords, sound: s.sound }); }
      return set.call(this, key, value);
    };
  }, [save ?? null, kept ?? null, marks]);
  const page = await context.newPage(); trapErrors(page);
  const driver = releaseDriver(page, NEXT);
  await driver.openHome();
  return { page, context, driver };
}
// The words under the board leave when the scroll says it all, so no words is an answer too.
const guidance = async page => (await page.locator('.play-narr-copy:visible').allInnerTexts()).join('\n');
// The first match with powers names the player's new power in place of the goal.
const news = /^New: your King has Holy Light\.\s+His light puts a ring on a piece, so nobody can capture it\.$/;
const goal = /^Checkmate wins\.(?:\n|$)/; // a second line can say how to begin
const writes = page => page.evaluate(() => window.writes);
// The match stays hidden until its board has loaded: on a busy machine that is seconds after the state is ready.
const ready = page => page.waitForFunction(lines => document.body.dataset.page === 'game' && document.querySelector('.play-game')?.checkVisibility({ visibilityProperty: true }) && lines.includes(document.querySelector('.play-state')?.textContent), [text.ready, text.first, text.check]);
// Tapping another piece must keep the staged move on the board and in the save.
async function tapAnotherPiece(page) {
  const game = page.locator('.play-game');
  await game.getByRole('gridcell', { name: /^d2 / }).click();
  await game.getByRole('gridcell', { name: /^e4 .*Pawn/ }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
  assert.deepEqual([saved.moves, saved.staged], [['e2-e4'], 1]);
  return saved.back;
}
try {
  {
    // The second visit of a player who chooses Powers on Home (launch decision 26): a step, Undo, a step, End turn and the reply.
    const { page, context, driver } = await open(null, null, RETURNING);
    await driver.openSoloSetup();
    const states = async () => [await isOn(page, 'powers'), await isOn(page, 'cards')];
    await turn(page, 'powers', true);
    assert.deepEqual(await states(), [true, false], 'Powers changes only itself');
    await pickKing(page, 'own', 'Spirit');
    assert.deepEqual(await states(), [true, false], 'a chosen king turns no switch');
    await turn(page, 'cards', true);
    assert.deepEqual(await states(), [true, true], 'Cards goes on with Powers');
    await turn(page, 'cards', false);
    assert.deepEqual(await states(), [true, false], 'Cards goes off alone');
    await driver.startGame(); await ready(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.game-type')), 'powers', 'the last game type is stored');
    assert.deepEqual((await writes(page)).map(w => [w.moves, w.staged]), [[0, 0]], 'the new game writes a save with no move');
    assert.match(await guidance(page), news, 'the first turn names the new power and says what it does');
    await driver.movePawn();
    assert.doesNotMatch(await guidance(page), /New:|Holy Light/, 'the staged move replaces the news');
    assert.deepEqual((await writes(page)).at(-1), { moves: 1, staged: 1, skill: 'beginner', pace: 'normal', coords: true, sound: true }, 'a step writes the staged turn; there is one motion speed; sound is on by default');
    await tapAnotherPiece(page);
    await button(page, text.undo).click();
    assert.deepEqual((await writes(page)).at(-1).moves, 0, 'Undo writes');
    assert.match(await guidance(page), news, 'Undo restores the news');
    await driver.movePawn(); await button(page, text.finish).click(); await ready(page);
    assert.doesNotMatch(await guidance(page), /New:|checkmate/i, 'the news gives way to the reply');
    const after = (await writes(page)).slice(-3).map(w => [w.moves > 1 ? 'more' : w.moves, w.staged]);
    assert.deepEqual(after, [[1, 1], [1, 0], ['more', 0]], 'End turn writes the handed-over turn, then the reply writes');
    await context.close();
  }
  // Deal both cases with danger marks on by default. A Paladin on e8 can take the pawn.
  for (const [back, threat] of [['NRAMKGOS', ''], ['SARKLBMM', 'Their Paladin can capture it here.']]) {
    const { page, context, driver } = await open(null, null, RETURNING);
    await page.evaluate(back => sessionStorage.setItem('kingdown.new-game-return', JSON.stringify({
      setup: 'pieces', level: 'casual', sideChoice: 'light', opponent: 'computer', options: {},
      deal: { back, player: 0, rules: { kings: [null, null], hands: [[], []] } },
    })), back);
    await button(page, 'Play against the Bot').click();
    await button(page, 'Start match').click();
    await ready(page);
    await driver.movePawn();
    const game = page.locator('.play-game'), warning = game.locator('.play-loss:visible');
    if (threat) await warning.filter({ hasText: threat }).waitFor({ timeout: 5000 });
    assert.equal(await tapAnotherPiece(page), back);
    if (!threat) await game.getByText(UNDO_FIRST).locator('visible=true').first().waitFor({ timeout: 5000 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.deepEqual(await warning.allTextContents(), threat ? [threat] : []);
    await context.close();
  }
  {
    // Black returns after White's opening move, before playing a turn.
    const { page, context, driver } = await open({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4'], white: 'ai', black: 'human', coords: true, link: null, daily: null, resigned: null, skill: 'beginner', sound: true, pace: 'off' });
    await driver.continueGame(); await ready(page);
    assert.match(await guidance(page), goal, 'the first turn as Black also explains how to win');
    await context.close();
  }
  {
    // An old-page save at Strong with the computer to move: Continue, no Versus, the reply writes Fierce and keeps the stored settings.
    const { page, context, driver } = await open({ back: 'RNBQKBNR', fen: '', moves: ['e2-e4'], white: 'human', black: 'ai', coords: false, link: null, daily: null, resigned: null, skill: 'strong', sound: true, pace: 'fast' });
    // The preview card is the one Continue control: a button with a name, and no separate Continue button.
    const card = page.locator('.home-start .home-card');
    assert.equal(await page.locator('.home-resume').count(), 1, 'the saved game has one Continue card');
    assert.deepEqual(await card.evaluate(n => [n.tagName, n.type, n.dataset.saved]), ['BUTTON', 'button', 'computer'], 'the card is a button of the saved game');
    assert.match(await card.getAttribute('aria-label'), new RegExp(`^${text.resume}: Shadow King · `), 'the card names the action and the opponent');
    assert.equal(await button(page, text.resume).count(), 0, 'no separate Continue button');
    assert.deepEqual(await card.locator('.home-game-copy').evaluate(copy => [...copy.children].map(node => node.textContent)), ['Shadow King', text.club]);
    assert.equal(await card.locator('.home-state strong').innerText(), 'Shadow King’s turn');
    const mini = card.locator('.mini-board');
    assert.equal(await mini.locator('.mini-cell').count(), 64);
    const signs = mini.locator('img.mini-glyph');
    assert.equal(await signs.count(), 32, 'the small board shows a sign for each piece');
    await signs.evaluateAll(images => Promise.all(images.map(image => image.decode())));
    assert.equal(await mini.locator('[data-square="12"] img').count(), 0, 'e2 is empty on the home preview');
    assert.equal(await mini.locator('[data-square="28"] img').count(), 1, 'e4 has a piece on the home preview');
    assert.equal(await mini.locator('[data-square="28"] img').getAttribute('data-code'), '1', 'the Light pawn is on e4');
    assert.deepEqual(await mini.locator('.mini-last').evaluateAll(cells => cells.map(cell => Number(cell.dataset.square)).sort((a, b) => a - b)), [12, 28], 'the home preview marks e2 and e4');
    await shot(page, 'saved-home');
    await driver.continueGame(); await ready(page);
    assert.equal(await page.evaluate(() => window.sawVersus), false, 'Continue shows no Versus');
    assert.deepEqual((await writes(page)).at(-1), { moves: 2, staged: 0, skill: 'club', pace: 'normal', coords: false, sound: true }, 'the reply writes Fierce and the stored settings');
    const resumed = await page.evaluate(() => JSON.parse(localStorage.getItem('kingdown.save')));
    assert.deepEqual(resumed.moves.slice(0, 1), ['e2-e4'], 'the saved first turn stays');
    assert.deepEqual(resumed.rules.kings, [null, null], 'Continue keeps Pieces only');
    assert.deepEqual(resumed.rules.hands, [[], []], 'Continue keeps no cards');
    // Use the centre of the visible move guide so this exercises the board picker on a small screen.
    await page.getByRole('gridcell', { name: /^e1 / }).click();
    const guide = page.locator('.turn-guides .guide-move[data-cell="12"]');
    await guide.waitFor({ state: 'attached' });
    // Pixel draws its dot on the stone, leaving an empty SVG group for that square.
    const dot = guide.locator('circle, .guide-px').first();
    const target = await dot.count() ? dot : page.getByRole('gridcell', { name: /^e2 / });
    await target.waitFor();
    const { x, y, width, height } = await target.boundingBox();
    assert.ok(width > 0 && height > 0, 'e2 has a move target on the board');
    await page.mouse.click(x + width / 2, y + height / 2);
    await page.waitForFunction(() => window.writes.at(-1).staged === 1, null, { timeout: 5000 }).catch(() => {});
    assert.deepEqual((await writes(page)).slice(-1).map(w => [w.moves, w.staged]), [[3, 1]], 'a tap on the drawn dot in front of the selected King makes the move');
    await context.close();
  }
  {
    // Saves that this page cannot open: a king power of an older engine, and a game of two people that the old page
    // played on after its copy (a Dark game opens since side choice). The home shows the kept line and no Continue; the copy holds the newest bytes.
    const old = { back: 'RNBQKBNR', fen: '', moves: ['e2-e4'], white: 'human', black: 'ai', coords: true, link: null, daily: null, resigned: null, rules: { kings: [{ king: 'Mud', power: 'OldPower' }, null], hands: [[], []] } };
    const pair = { ...old, white: 'human', black: 'human', rules: undefined };
    const branched = { ...pair, moves: ['e2-e4', 'd7-d6'], staged: 1 };
    const withDefaults = { ...pair, rules: { kings: [null, null], hands: [[], []] } };
    // Missing rules and explicit defaults name the same game; staged steps may change after Undo.
    const cases = [[old], [{ ...pair, moves: ['e2-e4', 'e7-e5', 'd2-d4'] }, pair],
      [{ ...pair, moves: ['e2-e4', 'e7-e6', 'f2-f3'] }, branched],
      [{ ...withDefaults, moves: ['e2-e4', 'e7-e6', 'f2-f3'] }, pair]];
    for (const side of [0, 1]) for (const king of [{ king: 'Frost', power: ['Freeze'] }, { king: ['Frost'], power: 'Freeze' }]) {
      const kings = [null, null]; kings[side] = king;
      cases.push([{ ...old, moves: ['e2-e4', 'e7-e5'], rules: { ...old.rules, kings } }]);
    }
    for (const [save, kept] of cases) {
      const { page, context, driver } = await open(save, kept);
      assert.equal(await button(page, text.resume).count(), 0, 'no Continue row');
      assert.equal(await button(page, text.playBot).count(), 1, 'the main action starts a new game');
      await page.getByText(text.kept, { exact: true }).waitFor();
      const stored = await page.evaluate(() => [localStorage.getItem('kingdown.save'), localStorage.getItem('kingdown.save.kept')]);
      assert.equal(stored[1], stored[0], 'the copy holds the newest bytes');
      assert.ok(await driver.startGame(), 'Play against the Bot opens the full board'); await ready(page);
      assert.equal(await page.evaluate(() => localStorage.getItem('kingdown.save.kept')), stored[0], 'a new game keeps the rejected bytes');
      await context.close();
    }
  }
  assertNoErrors();
  console.log('ok next-save: writes after a step, Undo, End turn and the reply; the game type; Continue of a Strong save as Fierce with its settings; a tap on the move dot under the card of the selected King makes the move; the kept line for an older engine and a game of two people played on');
} finally {
  await browser.close();
}
