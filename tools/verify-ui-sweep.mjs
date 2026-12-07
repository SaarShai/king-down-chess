// The UI sweep regressions on the live page (next.html), with motion on: at 1280x800 with a mouse and at 390x844 with touch.
// 1. Resign: the confirm dialog takes a press on its final action from its first frame. Presses go to the final place of
//    the button at 0, 16, 50, 100 and 200 ms after the dialog opens; each one must end the game.
// 2. Board: each visible point of a figure picks the piece of that figure. The check tints one piece at a time, takes
//    the changed pixels as the visible figure, and asks the picker at a grid of those points, as Light and as Dark. So a
//    tall card in front takes no press of the pawn that shows above it. Real presses on each own pawn follow.
// 3. Result card: "Try Powers + Cards" starts a game with powers and cards, with no stop at the New Game panel.
// 4. Flows, in a game with powers and cards: the Bot's cards button closes its panel on the second press and no tile
//    edge is cut; with History open no control covers a card or the power of the own row, and the list stands whole on
//    the screen; in the Field Guide each row of the card list has the height of its content, and no point of a row
//    belongs to another row.
// 5. Sheets: the Menu sheet, the Rule sheet and the king and card choice sheets of New Game take a press on a control at its
//    final place from the first frame. Presses go to that place 0, 16, 50 and 100 ms after the sheet opens; the click must
//    land on the control, and the control must stand at its final place at the press.
// 6. Coordinates: the Coordinates switch of the Menu hides and shows a-h and 1-8 on the papercraft board (by pixels), and
//    a new game after a page load with the switch off shows a board with no labels.
// UI_SWEEP_PARTS (resign, pick, offer, flows, sheets, coords; default all) and UI_SWEEP_SIZES (desktop, phone; default both) select parts.
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';

const SIZES = [{ name: 'desktop', width: 1280, height: 800, touch: false }, { name: 'phone', width: 390, height: 844, touch: true }];
const only = (name, all) => (process.env[name] ? process.env[name].split(',') : all);
const parts = only('UI_SWEEP_PARTS', ['resign', 'pick', 'offer', 'flows', 'sheets', 'coords']), sizes = SIZES.filter(s => only('UI_SWEEP_SIZES', SIZES.map(s => s.name)).includes(s.name));
const DELAYS = [0, 16, 50, 100, 200];
const faults = [], say = line => console.log(line);
const fault = line => { faults.push(line); say(`FAULT ${line}`); };

const browser = await launch();
const press = (page, size, x, y) => size.touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
/** The board stands, the pop-up is over, and the turn is the player's. */
const ready = page => page.waitForFunction(() => {
  const board = globalThis.__kdPaperBoard, screen = document.querySelector('.play-game');
  return board && !board.intro.running() && !board.busy() && screen?.dataset.state === 'ready' && !document.querySelector('.play-grid')?.inert && !document.querySelector('dialog[open]');
}, null, { timeout: 120000 });
/** A new page with a started game against the Bot: pieces only, or with powers and cards. */
async function open(size, both = false) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const panel = page.locator('dialog.new-game-panel[open]');
  if (both) {
    await panel.locator('.setup-more').click();
    for (const key of ['powers', 'cards']) { const toggle = panel.locator(`[data-focus="${key}-switch"]`); await toggle.scrollIntoViewIfNeeded(); if (await toggle.getAttribute('aria-checked') !== 'true') await toggle.click(); await panel.locator(`[data-focus="${key}-switch"][aria-checked="true"]`).waitFor(); }
  }
  await panel.getByRole('button', { name: 'Start game', exact: true }).click();
  await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
  assert.equal(await page.locator('.play-board-host').getAttribute('data-engine'), 'papercraft', `${size.name}: the board is the papercraft board`);
  return { context, page, errors };
}
const confirmDialog = page => page.locator('dialog.kd-dialog[open]:not(.sheet-dialog)');
/** Menu, then Resign: resolves when the confirm dialog is open. */
async function openResign(page) {
  await page.locator('.play-game').getByRole('button', { name: 'Menu', exact: true }).click();
  const row = page.locator('dialog.game-menu-dialog[open]').getByRole('button', { name: 'Resign', exact: true });
  await row.waitFor();
  await page.locator('dialog.game-menu-dialog[open]').evaluate(dialog => Promise.all(dialog.getAnimations().map(a => a.finished)));
  await row.click();
  await page.waitForFunction(() => !!document.querySelector('dialog.kd-dialog[open]:not(.sheet-dialog)'), null, { polling: 'raf' });
}
const rematch = async page => { await page.locator('.play-result').getByRole('button', { name: /^Rematch/ }).click(); await page.locator('.play-result').waitFor({ state: 'detached' }); await ready(page); };

// ----- 1. Resign ---------------------------------------------------------------------------------------------------
async function resignPart(size) {
  const { context, page, errors } = await open(size);
  await openResign(page);
  const dialog = confirmDialog(page), action = dialog.locator('.kd-row button');
  await dialog.evaluate(node => Promise.all(node.getAnimations().map(a => a.finished)));
  const box = await action.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await shot(page, `${size.name}-resign-confirm`);
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }).catch(() => dialog.waitFor({ state: 'hidden' }));
  for (const delay of DELAYS) {
    await ready(page); await openResign(page);
    if (delay) await page.waitForTimeout(delay);
    const under = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('dialog[open] .kd-row button'), [x, y]);
    const moves = await confirmDialog(page).evaluate(node => node.getAnimations().some(a => a.effect.getKeyframes().some(k => k.transform && k.transform !== 'none')));
    await press(page, size, x, y);
    const resigned = await page.locator('.play-result').waitFor({ timeout: 3000 }).then(() => true, () => false);
    if (!under || !resigned || moves) fault(`${size.name} resign: a press ${delay} ms after the dialog opens: final action under the point = ${under}, game ended = ${resigned}, dialog moves = ${moves}`);
    else say(`ok ${size.name} resign: a press ${delay} ms after the dialog opens ends the game`);
    if (resigned) await rematch(page); else { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); }
  }
  assertNoErrors(errors); await context.close();
}

// ----- 2. Board picks ----------------------------------------------------------------------------------------------
const pixels = async (page, clip) => { const { data, info } = await sharp(await page.screenshot({ clip })).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
/** Grid points (client px) well inside the pixels that the tint of one piece changed: the visible figure. */
function inside(before, after, clip, step = 4, margin = 3) {
  const { w, h } = before, changed = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) changed[i] = Math.max(Math.abs(before.data[i * 4] - after.data[i * 4]), Math.abs(before.data[i * 4 + 1] - after.data[i * 4 + 1]), Math.abs(before.data[i * 4 + 2] - after.data[i * 4 + 2])) > 40 ? 1 : 0;
  const points = [];
  for (let y = margin; y < h - margin; y += step) for (let x = margin; x < w - margin; x += step) {
    let all = true;
    for (let dy = -margin; all && dy <= margin; dy++) for (let dx = -margin; dx <= margin; dx++) if (!changed[(y + dy) * w + x + dx]) { all = false; break; }
    if (all) points.push([clip.x + x + 0.5, clip.y + y + 0.5]);
  }
  return points;
}
const name = square => 'abcdefgh'[square % 8] + (1 + (square >> 3));
async function scanBoard(page, size, side) {
  const clip = await page.evaluate(() => { const r = globalThis.__kdPaperBoard.scene.canvas.getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)), width: Math.floor(Math.min(innerWidth, r.right) - Math.max(0, r.x)), height: Math.floor(Math.min(innerHeight, r.bottom) - Math.max(0, r.y)) }; });
  const squares = await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.allPieces()].map(p => p.square).filter(s => s >= 0 && s < 64).sort((a, b) => a - b));
  const visible = new Map();
  let total = 0, wrong = 0;
  for (const square of squares) {
    // The tint goes on, then the piece gets back the tint that it had (a state can tint a piece).
    const tint = on => page.evaluate(([square, on]) => new Promise(done => {
      const piece = globalThis.__kdPaperBoard.scene.getPiece(square), U = piece.U;
      if (on) { piece.kdSweepTint = [U.uTint.value.clone(), U.uTintAmount.value]; piece.setTint('#ff00ff', 1); }
      else { U.uTint.value.copy(piece.kdSweepTint[0]); U.uTintAmount.value = piece.kdSweepTint[1]; piece.requestRender(); }
      requestAnimationFrame(() => requestAnimationFrame(done));
    }), [square, on]);
    // The picture before the tint and the picture after its removal are equal, so only the tint changed pixels: another
    // piece can move in between (the Bot's last piece settles for a while), and then the piece is measured again.
    let before, after;
    for (let turn = 0; ; turn++) {
      before = await pixels(page, clip); await tint(true); after = await pixels(page, clip); await tint(false);
      if (before.data.equals((await pixels(page, clip)).data)) break;
      assert.ok(turn < 20, `${size.name} pick as ${side}: the board comes to rest for the piece on ${name(square)}`);
      await page.waitForTimeout(250);
    }
    const points = inside(before, after, clip); visible.set(square, points); total += points.length;
    const hits = await page.evaluate(points => points.map(([x, y]) => globalThis.__kdPaperBoard.picker.pickClient(x, y, { selected: null }).square), points);
    const stolen = hits.map((hit, i) => [hit, points[i]]).filter(([hit]) => hit !== square);
    wrong += stolen.length;
    if (stolen.length) fault(`${size.name} pick as ${side}: ${stolen.length} of ${points.length} visible points of the piece on ${name(square)} pick another square (first: ${stolen[0][0] == null ? 'none' : name(stolen[0][0])} at ${stolen[0][1].map(Math.round)})`);
  }
  // How many figures show a point depends on the deal (a wide figure hides its neighbours), so only the total is a guard.
  assert.ok(total > 300, `${size.name} pick as ${side}: the tint shows the figures (${total} points)`);
  say(`${wrong ? 'FAULT' : 'ok'} ${size.name} pick as ${side}: ${total - wrong} of ${total} visible points on ${squares.length} pieces pick their own piece`);
  return visible;
}
/** The middle point of the visible figure of a piece. */
const middle = points => { const cx = points.reduce((s, p) => s + p[0], 0) / points.length, cy = points.reduce((s, p) => s + p[1], 0) / points.length; return points.reduce((best, p) => Math.hypot(p[0] - cx, p[1] - cy) < Math.hypot(best[0] - cx, best[1] - cy) ? p : best); };
const selected = page => page.locator('.play-square[aria-selected="true"]').evaluateAll(nodes => nodes.map(n => Number(n.dataset.square)));
async function pressPawns(page, size, side, visible) {
  const flipped = await page.evaluate(() => globalThis.__kdPaperBoard.scene.flipped), rank = flipped ? 6 : 1;
  const pawns = [...visible.keys()].filter(square => square >> 3 === rank && visible.get(square).length);
  // A deal always shows a part of some pawns: with no pawn to press, this part tests nothing.
  assert.ok(pawns.length >= 2, `${size.name} press as ${side}: the board shows pawns to press (${pawns.length})`);
  let good = 0;
  for (const pawn of pawns) {
    const [x, y] = middle(visible.get(pawn));
    await press(page, size, x, y);
    await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(120);
    const now = await selected(page);
    if (now.length === 1 && now[0] === pawn) good++; else fault(`${size.name} press as ${side}: a press on the visible pawn of ${name(pawn)} at ${[x, y].map(Math.round)} selects ${now.map(name).join() || 'nothing'}`);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.play-square[aria-selected="true"]'));
  }
  say(`${good === pawns.length ? 'ok' : 'FAULT'} ${size.name} press as ${side}: ${good} of ${pawns.length} real presses on a visible pawn select that pawn`);
  // With the piece in front of a pawn selected, a press on the pawn takes the pawn, not the selected card's clear frame.
  for (const pawn of pawns) {
    const front = flipped ? pawn + 8 : pawn - 8;
    await page.locator(`.play-square[data-square="${front}"]`).click();
    await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(120);
    const marks = await page.evaluate(() => globalThis.__kdPaperBoard.marks.markedSquares.size);
    if ((await selected(page))[0] !== front || marks) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); continue; }
    const [x, y] = middle(visible.get(pawn));
    await press(page, size, x, y);
    await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(120);
    const now = await selected(page);
    if (now[0] === pawn) say(`ok ${size.name} press as ${side}: with ${name(front)} selected, a press on the pawn of ${name(pawn)} selects the pawn`);
    else fault(`${size.name} press as ${side}: with ${name(front)} selected, a press on the visible pawn of ${name(pawn)} selects ${now.map(name).join() || 'nothing'}`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
    return 1;
  }
  return 0;
}
async function pickPart(size) {
  const { context, page, errors } = await open(size);
  let withFront = await pressPawns(page, size, 'Light', await scanBoard(page, size, 'Light'));
  await shot(page, `${size.name}-board-light`);
  // Rematch gives the other side: the board turns, and the Bot moves first.
  await openResign(page); await confirmDialog(page).evaluate(node => Promise.all(node.getAnimations().map(a => a.finished)));
  await confirmDialog(page).locator('.kd-row button').click(); await page.locator('.play-result').waitFor(); await rematch(page);
  assert.equal(await page.evaluate(() => globalThis.__kdPaperBoard.scene.flipped), true, `${size.name}: the rematch plays Dark`);
  withFront += await pressPawns(page, size, 'Dark', await scanBoard(page, size, 'Dark'));
  // A piece in front of a pawn that has no move (so no mark) is there in a start position of some side.
  assert.ok(withFront > 0, `${size.name} press: the case "a press on a pawn with the piece in front selected" ran`);
  await shot(page, `${size.name}-board-dark`);
  assertNoErrors(errors); await context.close();
}

// ----- 3. The offer on the result card -------------------------------------------------------------------------------
async function offerPart(size) {
  const { context, page, errors } = await open(size);
  assert.equal(await page.locator('.play-power-coin, .play-hand').count(), 0, `${size.name}: the first game has no powers and no cards`);
  const resign = async () => { await openResign(page); await confirmDialog(page).evaluate(node => Promise.all(node.getAnimations().map(a => a.finished))); await confirmDialog(page).locator('.kd-row button').click(); await page.locator('.play-result').waitFor(); };
  await resign();
  const offer = page.locator('.play-result').getByRole('button', { name: 'Try Powers + Cards', exact: true });
  await offer.waitFor(); await page.evaluate(() => document.fonts.ready); await shot(page, `${size.name}-result-offer`);
  const box = await offer.boundingBox();
  await press(page, size, box.x + box.width / 2, box.y + box.height / 2);
  const started = await page.locator('.play-result').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
  const panel = await page.locator('dialog.new-game-panel[open]').count();
  if (!started || panel) fault(`${size.name} offer: "Try Powers + Cards" starts no game (result card gone = ${started}, New Game panel open = ${!!panel})`);
  else {
    await ready(page);
    const state = await page.evaluate(() => ({ coin: document.querySelectorAll('.play-game .play-power-coin').length, hand: document.querySelectorAll('.play-game .play-hand').length, type: localStorage.getItem('kingdown.game-type'), place: location.hash, flipped: globalThis.__kdPaperBoard.scene.flipped }));
    if (!state.coin || !state.hand || state.type !== 'both' || state.place !== '#game' || state.flipped) fault(`${size.name} offer: the started game is not a Powers + Cards game: ${JSON.stringify(state)}`);
    else say(`ok ${size.name} offer: one press starts a game with powers and cards (${JSON.stringify(state)})`);
    await shot(page, `${size.name}-offer-game`);
    // The offer does not come back after the game that it started.
    await resign();
    if (await page.locator('.play-result .play-result-try').count()) fault(`${size.name} offer: the offer shows again after its game`);
  }
  assertNoErrors(errors); await context.close();
}

// ----- 4. Flows in a game with powers and cards ------------------------------------------------------------------------
async function flowsPart(size) {
  const { context, page, errors } = await open(size, true);
  const rest = () => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))));
  // a. The Bot's cards button.
  const rival = page.locator('.play-rival-cards'), floating = () => page.locator('.play-reader').getAttribute('data-floating');
  await rival.click(); await page.waitForFunction(() => document.querySelector('.play-reader')?.dataset.floating === 'true'); await rest();
  const room = await page.evaluate(() => { const box = document.querySelector('.play-reader .play-detail').getBoundingClientRect(); return [...document.querySelectorAll('.play-rival-row')].map(row => { const r = row.getBoundingClientRect(); return [box.right - r.right, box.bottom - r.bottom]; }); });
  if (room.length !== 4 || room.some(([right, below]) => right < 2.5 || below < 3.5)) fault(`${size.name} flows: the Bot's card tiles have no room for their edge in the panel (right, below: ${JSON.stringify(room)})`);
  else say(`ok ${size.name} flows: the 4 tiles of the Bot's cards keep their edge in the panel`);
  await shot(page, `${size.name}-rival-cards`);
  await rival.click(); await page.waitForTimeout(300);
  const state = `${await rival.getAttribute('aria-expanded')}/${await floating()}`;
  if (state !== 'false/false') fault(`${size.name} flows: the second press on the Bot's cards button leaves the panel open (expanded/floating = ${state})`);
  else say(`ok ${size.name} flows: the second press on the Bot's cards button closes the panel`);
  if (await floating() === 'true') { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
  // b. One turn, then History open: the own row stays whole.
  let moved = false;
  for (const from of [12, 11, 13, 10]) {
    await page.locator(`.play-square[data-square="${from}"]`).click(); await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(150);
    const to = await page.evaluate(() => [...globalThis.__kdPaperBoard.marks.markedSquares][0] ?? null);
    if (to == null) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); continue; }
    await page.locator(`.play-square[data-square="${to}"]`).click(); await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); moved = true; break;
  }
  assert.ok(moved, `${size.name} flows: a pawn has a move`);
  await page.locator('.play-turn').getByRole('button', { name: /End turn/ }).click();
  await page.locator('.play-history-toggle').waitFor(); await ready(page);
  await page.locator('.play-history-toggle').click(); await page.locator('.play-scroll-panel[data-kind="history"]').waitFor(); await rest();
  const covered = await page.evaluate(() => [...document.querySelectorAll('.play-own button')].filter(b => b.getBoundingClientRect().height).flatMap(b => {
    const r = b.getBoundingClientRect();
    return [[0.5, 0.5], [0.5, 0.94], [0.2, 0.94], [0.8, 0.94]].map(([fx, fy]) => document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy))
      .filter(hit => !hit?.closest('.play-own')).map(hit => `${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 16)} under ${hit ? hit.className || hit.tagName : 'nothing'}`);
  }));
  const buttons = await page.locator('.play-own button').count();
  if (covered.length || buttons < 5) fault(`${size.name} flows: with History open a control covers the own row (${buttons} buttons): ${covered.join('; ')}`);
  else say(`ok ${size.name} flows: with History open no control covers the power or a card of the own row`);
  // The list is on the screen with its heading and Collapse: the own row takes no height from it.
  const view = await page.evaluate(() => { const box = node => { const r = node.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }, list = document.querySelector('.play-scroll-panel[data-kind="history"]'); return { turn: box(document.querySelector('.play-turn')), list: box(list), collapse: box(list.querySelector('.play-scroll-collapse')), height: innerHeight, scroll: document.querySelector('.play-game').scrollTop }; });
  if (view.list[0] < view.turn[1] || view.list[1] > view.height || view.collapse[1] > view.height || view.list[1] - view.list[0] < 132 || view.scroll) fault(`${size.name} flows: with History open the list is not whole on the screen below the turn row: ${JSON.stringify(view)}`);
  else say(`ok ${size.name} flows: with History open the list stands whole below the turn row (${view.list.join(' to ')} of ${view.height})`);
  await shot(page, `${size.name}-history-open`);
  await page.keyboard.press('Escape'); await page.locator('.play-scroll-panel[data-kind="history"]').waitFor({ state: 'hidden' });
  // c. The card list of the Field Guide.
  await page.locator('.play-game').getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('dialog.game-menu-dialog[open]').getByRole('button', { name: 'Guide', exact: true }).click();
  await page.locator('dialog.guide-dialog[open] .fg-tabs button[aria-label="Live cards"]').click();
  await page.waitForFunction(() => document.querySelectorAll('dialog.guide-dialog[open] .fg-rail[data-section="card"] > button').length > 0);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('dialog.guide-dialog img')].map(image => image.complete ? 0 : new Promise(done => { image.onload = image.onerror = done; setTimeout(done, 3000); })))); await rest();
  const list = await page.evaluate(() => {
    const rail = document.querySelector('dialog.guide-dialog[open] .fg-rail'), rows = [...rail.querySelectorAll(':scope > button')], box = rail.getBoundingClientRect();
    const short = rows.filter(row => Math.max(...[...row.children].map(part => part.getBoundingClientRect().bottom)) - row.getBoundingClientRect().bottom > 1).length;
    let taken = 0, points = 0;
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      for (let y = Math.max(r.top, box.top) + 3; y < Math.min(r.bottom, box.bottom) - 2; y += 4) for (let x = r.left + 6; x < r.right - 6; x += 8) { points++; const hit = document.elementFromPoint(x, y)?.closest('.fg-rail > button'); if (hit && hit !== row) taken++; }
    }
    return { rows: rows.length, short, taken, points };
  });
  if (list.rows < 11 || list.short || list.taken || list.points < 500) fault(`${size.name} flows: the card list of the Field Guide: ${list.rows} rows, ${list.short} shorter than their content, ${list.taken} of ${list.points} points belong to another row`);
  else say(`ok ${size.name} flows: the ${list.rows} rows of the Field Guide card list have their full height (${list.points} points, none in another row)`);
  await shot(page, `${size.name}-guide-cards`);
  // Where the list and the card show together, the row of the open card stays in view in the list.
  if (await page.locator('dialog.guide-dialog[open] .fg-folio').isVisible()) {
    for (let i = 0; i < 7; i++) await page.locator('dialog.guide-dialog[open]').getByRole('button', { name: 'Next card', exact: true }).click();
    const row = await page.evaluate(() => { const rail = document.querySelector('dialog.guide-dialog[open] .fg-rail'), row = rail.querySelector('[aria-current="true"]'), box = rail.getBoundingClientRect(), r = row.getBoundingClientRect(); return { name: row.getAttribute('aria-label'), inView: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 }; });
    if (!row.inView) fault(`${size.name} flows: the row of the open card (${row.name}) is out of view in the card list`);
    else say(`ok ${size.name} flows: the row of the open card (${row.name}) is in view in the card list`);
  }
  assertNoErrors(errors); await context.close();
}

// ----- 5. Sheets: a control takes a press at its final place from the first frame ---------------------------------------
const SHEET_DELAYS = [0, 16, 50, 100];
/** Records each click of each document of the page (a missed press can load a new one): its time and the control that took it. Also gives the page the finder of a control of a sheet, by its focus key or its label (a regular expression). */
const watchClicks = page => page.addInitScript(() => {
  globalThis.__kdSweepFind = (sheet, key) => { const root = document.querySelector(sheet); if (!root || root.hidden) return null; const test = new RegExp(key); return [...root.querySelectorAll('button, [role="switch"], [role="radio"]')].find(node => node.dataset.focus === key || test.test((node.getAttribute('aria-label') || node.textContent).trim())) ?? null; };
  globalThis.__kdSweepClicks = [];
  document.addEventListener('click', event => {
    const target = event.target, control = target.closest?.('button, [role="switch"], [role="radio"], a');
    const name = control ? control.getAttribute('aria-label') || control.textContent : `${target.tagName.toLowerCase()}.${String(target.className).split(' ').slice(0, 2).join('.')}`;
    globalThis.__kdSweepClicks.push({ at: event.timeStamp, focus: control?.dataset.focus ?? '', name: name.trim().slice(0, 40) });
  }, true);
});
/** The middle of a control at rest: no finite animation runs, and its box holds for eight frames (a spring moves a sheet with no animation object). */
const atRest = (page, sheet, key) => page.evaluate(async ([sheet, key]) => {
  await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0)));
  let last = '', same = 0, box = null;
  for (let i = 0; i < 400 && same < 8; i++) {
    await new Promise(done => requestAnimationFrame(done));
    const node = globalThis.__kdSweepFind(sheet, key); if (!node) { same = 0; last = ''; continue; }
    box = node.getBoundingClientRect(); const now = [box.x, box.y, box.width, box.height].join();
    same = now === last ? same + 1 : 0; last = now;
  }
  return same < 8 || !box?.height ? null : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}, [sheet, key]);
/**
 * One sheet: `open` presses its opener, `sheet` matches it while it is open, `key` names the control, `reset` closes all
 * that the press left open. The final place of the control comes from one open at rest; then each delay opens the sheet
 * again and presses that place.
 */
async function sheetCase(page, size, spec) {
  // A missed press can leave the game (a press on Home): the case stops there, as a fault.
  try { await sheetPresses(page, size, spec); } catch (error) { fault(`${size.name} sheets: ${spec.name}: the case stopped: ${String(error.message).split('\n')[0]}`); }
}
async function sheetPresses(page, size, { name, sheet, key, open, reset, took, prime }) {
  // A control that changes the sheet when it takes a press (a chosen king) gets one press at rest first: each case then starts from the same sheet.
  if (prime) { await open(); const first = await atRest(page, sheet, key); assert.ok(first, `${size.name} sheets: the ${name} sheet shows its control (${key}) at rest`); await press(page, size, first.x, first.y); await page.waitForTimeout(300); await reset(); }
  await open();
  const place = await atRest(page, sheet, key);
  assert.ok(place, `${size.name} sheets: the ${name} sheet shows its control (${key}) at rest`);
  await shot(page, `${size.name}-sheet-${name}`);
  await reset();
  for (const delay of SHEET_DELAYS) {
    await open();
    // The sheet is open when the page shows its box: the time of that frame starts the delay.
    await page.waitForFunction(sheet => { const node = document.querySelector(sheet); if (!node || node.hidden || !node.getClientRects().length) return false; globalThis.__kdSweepOpen = performance.now(); return true; }, sheet, { polling: 'raf' });
    if (delay) await page.waitForTimeout(delay);
    const before = await page.evaluate(([sheet, key, x, y]) => {
      const node = globalThis.__kdSweepFind(sheet, key), box = node?.getBoundingClientRect(), under = document.elementFromPoint(x, y);
      return { clicks: globalThis.__kdSweepClicks.length, off: box ? Math.round(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y) * 10) / 10 : null, under: !!node && !!under && node.contains(under) };
    }, [sheet, key, place.x, place.y]);
    await press(page, size, place.x, place.y);
    await page.waitForFunction(count => globalThis.__kdSweepClicks.length > count, before.clicks, { timeout: 1500 }).catch(() => {});
    const click = await page.evaluate(count => { const c = globalThis.__kdSweepClicks[count]; return c ? { ...c, ms: Math.round(c.at - globalThis.__kdSweepOpen) } : null; }, before.clicks);
    const hit = !!click && (click.focus === key || new RegExp(key).test(click.name)), effect = hit && took ? await took() : hit;
    if (!hit || !effect || !before.under || before.off > 1) fault(`${size.name} sheets: ${name}, a press ${delay} ms after the sheet opens${click ? ` (click at ${click.ms} ms)` : ''}: the click went to ${click ? `"${click.name}"` : 'nothing'}, the control was ${before.off ?? '?'} px from its final place, under the point = ${before.under}${took ? `, effect = ${effect}` : ''}`);
    else say(`ok ${size.name} sheets: ${name}, a press ${delay} ms after the sheet opens (click at ${click.ms} ms) lands on "${click.name}" at its final place`);
    await reset();
  }
  // The control comes to rest at the same place again: the presses went to its final place.
  await open();
  const again = await atRest(page, sheet, key);
  if (!again || Math.hypot(again.x - place.x, again.y - place.y) > 1) fault(`${size.name} sheets: ${name}: the control rests at ${again ? [again.x, again.y].map(Math.round) : 'no place'} now, and at ${[place.x, place.y].map(Math.round)} before`);
  await reset();
}
async function sheetsPart(size) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  await watchClicks(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const panel = page.locator('dialog.new-game-panel[open]'), CHOICE = 'dialog.new-game-panel[open] .setup-sheet';
  await panel.locator('.setup-more').click();
  for (const key of ['powers', 'cards']) { const toggle = panel.locator(`[data-focus="${key}-switch"]`); await toggle.scrollIntoViewIfNeeded(); if (await toggle.getAttribute('aria-checked') !== 'true') await toggle.click(); await panel.locator(`[data-focus="${key}-switch"][aria-checked="true"]`).waitFor(); }
  await page.evaluate(() => document.fonts.ready);
  // a, b. The king and card choice sheets of New Game. Escape closes a choice; with no choice open it would close the panel.
  const choiceOpen = () => page.evaluate(() => { const overlay = document.querySelector('dialog.new-game-panel[open] .setup-overlay'); return !!overlay && !overlay.hidden; });
  const closeChoice = async () => { for (let i = 0; i < 3 && await choiceOpen(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } assert.equal(await choiceOpen(), false, `${size.name} sheets: the choice sheet closes`); };
  const openChoice = key => async () => { const opener = panel.locator(`.setup-table > :not(.setup-overlay) [data-focus="${key}"]`); await opener.scrollIntoViewIfNeeded(); await opener.click(); };
  await sheetCase(page, size, { name: 'king choice', sheet: `${CHOICE}[data-choice="king"]`, key: 'Shadow', open: openChoice('king'), reset: closeChoice,
    prime: true, took: () => page.locator(`${CHOICE} [data-focus="Shadow"]`).getAttribute('aria-pressed').then(value => value === 'true') });
  await sheetCase(page, size, { name: 'card choice', sheet: `${CHOICE}[data-choice="cards"]`, key: 'Strike', open: openChoice('cards'), reset: closeChoice });
  // c. The Menu sheet of the game: Resign opens its confirm dialog.
  await panel.getByRole('button', { name: 'Start game', exact: true }).click();
  await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
  const closeDialogs = async () => { for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } await ready(page); await page.waitForTimeout(300); };
  await sheetCase(page, size, { name: 'Menu', sheet: 'dialog.game-menu-dialog[open]', key: '^Resign$', reset: closeDialogs,
    open: () => page.locator('.play-game').getByRole('button', { name: 'Menu', exact: true }).click(),
    took: () => confirmDialog(page).waitFor({ timeout: 3000 }).then(() => true, () => false) });
  // d. The Rule sheet of a pawn: its only control is Close. A missed press closes the sheet too (the shade takes it), so the click target counts.
  const RULE = '.daylight-help-sheet';
  const closeRule = async () => {
    // Escape closes the sheet. When a late press closed it first, Escape clears the selection, and the next open selects again.
    if (await page.locator(RULE).count()) { await page.keyboard.press('Escape'); await page.locator(RULE).waitFor({ state: 'detached' }); }
    await page.waitForTimeout(400);
  };
  const openRule = async () => {
    await ready(page);
    const selected = await page.locator('.play-square[aria-selected="true"]').evaluateAll(nodes => nodes.map(n => Number(n.dataset.square)));
    if (selected.length !== 1 || selected[0] !== 12) {
      if (selected.length) { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.play-square[aria-selected="true"]')); }
      await page.locator('.play-square[data-square="12"]').click(); await page.locator('.play-square[data-square="12"][aria-selected="true"]').waitFor();
    }
    await page.locator('.daylight-help-info').click();
  };
  await sheetCase(page, size, { name: 'Rule', sheet: RULE, key: '^Close ', open: openRule, reset: closeRule });
  assertNoErrors(errors); await context.close();
}

// ----- 6. The Coordinates switch -------------------------------------------------------------------------------------------
async function coordsPart(size) {
  const { context, page, errors } = await open(size);
  const clip = await page.evaluate(() => { const r = globalThis.__kdPaperBoard.scene.canvas.getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)), width: Math.floor(Math.min(innerWidth, r.right) - Math.max(0, r.x)), height: Math.floor(Math.min(innerHeight, r.bottom) - Math.max(0, r.y)) }; });
  /** The board at rest: two pictures in a row are equal. */
  const still = async () => { let last = await pixels(page, clip); for (let turn = 0; turn < 30; turn++) { await page.waitForTimeout(200); const now = await pixels(page, clip); if (now.data.equals(last.data)) return now; last = now; } assert.fail(`${size.name} coords: the board comes to rest`); };
  /** How many pixels differ between two pictures, and the box of those pixels. */
  const differ = (a, b) => { let count = 0, x0 = a.w, y0 = a.h, x1 = -1, y1 = -1; for (let i = 0; i < a.w * a.h; i++) if (Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]) > 30) { count++; const x = i % a.w, y = (i - x) / a.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { count, box: count ? [x0, y0, x1, y1] : [] }; };
  /** Menu, the Coordinates switch, Close: the switch has the wanted value after it. */
  const setCoords = async on => {
    await ready(page);
    await page.locator('.play-game').getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.locator('dialog.game-menu-dialog[open]'), toggle = menu.getByRole('switch', { name: 'Coordinates' });
    await toggle.waitFor(); await menu.evaluate(dialog => Promise.all(dialog.getAnimations().map(a => a.finished)));
    if (await toggle.getAttribute('aria-checked') !== String(on)) await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'), String(on), `${size.name} coords: the switch is ${on ? 'on' : 'off'}`);
    await menu.getByRole('button', { name: 'Close menu', exact: true }).click(); await ready(page); await page.waitForTimeout(500);
  };
  const labels = () => page.evaluate(() => { const scene = globalThis.__kdPaperBoard.scene; return ['kd-board-coords', 'kd-board-corner-coords'].map(name => scene.boardGroup.getObjectByName(name)).filter(Boolean).map(mesh => mesh.visible); });
  await setCoords(true);
  const on = await still(); await shot(page, `${size.name}-coords-on`);
  await setCoords(false);
  const off = await still(); await shot(page, `${size.name}-coords-off`);
  const hidden = differ(on, off), meshOff = await labels();
  // The labels are small: 16 glyphs. A board that keeps them changes no pixel.
  if (hidden.count < 150 || meshOff.some(Boolean) || !meshOff.length) fault(`${size.name} coords: the switch off hides no label: ${hidden.count} pixels of the board change (box ${hidden.box}), label mesh visible = ${JSON.stringify(meshOff)}`);
  else say(`ok ${size.name} coords: the switch off hides the labels (${hidden.count} pixels change, box ${hidden.box})`);
  await setCoords(true);
  const back = differ(on, await still());
  if (back.count > 20 || !(await labels()).every(Boolean)) fault(`${size.name} coords: the switch on does not bring the first board back: ${back.count} pixels differ (box ${back.box})`);
  else say(`ok ${size.name} coords: the switch on shows the labels again (${back.count} pixels differ from the first board)`);
  // A page load with the switch off: a new game shows a board with no labels, and the switch shows them.
  await setCoords(false);
  await page.reload();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('dialog.new-game-panel[open]').getByRole('button', { name: 'Start game', exact: true }).click();
  await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
  const meshLoad = await labels(), loaded = await still(); await shot(page, `${size.name}-coords-off-after-load`);
  await setCoords(true);
  const shown = differ(loaded, await still());
  if (meshLoad.some(Boolean) || !meshLoad.length || shown.count < 150) fault(`${size.name} coords: after a page load with the switch off the board shows its labels: label mesh visible = ${JSON.stringify(meshLoad)}, ${shown.count} pixels change when the switch goes on`);
  else say(`ok ${size.name} coords: a page load with the switch off shows no label; the switch shows them (${shown.count} pixels change)`);
  assertNoErrors(errors); await context.close();
}

try {
  for (const size of sizes) {
    if (parts.includes('resign')) await resignPart(size);
    if (parts.includes('pick')) await pickPart(size);
    if (parts.includes('offer')) await offerPart(size);
    if (parts.includes('flows')) await flowsPart(size);
    if (parts.includes('sheets')) await sheetsPart(size);
    if (parts.includes('coords')) await coordsPart(size);
  }
} finally { await browser.close(); }
assert.equal(faults.length, 0, `${faults.length} fault(s):\n  ${faults.join('\n  ')}`);
say('ok ui-sweep: the Resign confirm, the board picks, the result-card offer, the repaired flows, the sheet presses and the Coordinates switch hold at desktop and phone size');
