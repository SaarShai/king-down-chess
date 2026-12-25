// The UI sweep regressions on the live page (next.html), with motion on: at 1280x800 with a mouse and at 390x844 with touch.
// 1. Resign: the confirm dialog takes a press on its final action from its first frame. Presses go to the final place of
//    the button at 0, 16, 50, 100 and 200 ms after the dialog opens; each one must end the game.
// 2. Board: each visible point of a figure picks the piece of that figure. The check tints one piece at a time, takes
//    the changed pixels as the visible figure, and asks the picker at a grid of those points, as Light and as Dark. So a
//    tall card in front takes no press of the pawn that shows above it. Real presses on each own pawn follow (by the
//    cell's label: the Bot can take a pawn of the own row on its first move). With the piece in front of a pawn
//    selected, the press goes to the pawn's point that each picture shows during one idle loop of the selected card (its
//    bank's length, at least 2 s, + 200 ms; 6 pictures or more), farthest from the card: a selected card lifts and plays
//    its idle, so it can cover a part of the pawn that showed at rest, and its idle frames reach different heights. With
//    less room than 6 px (mouse) or 4 px (touch), the check logs a skip and tries the next pawn; at least one such
//    press must run. Each FAULT line of a press gives the picker's hit and the cards under the ray.
//    A forced board always runs too (src/render/papercraft/pick-fixtures.mjs): Dark at the bottom, the wide, tall stone
//    Rook directly in front of a pawn. The moving art is held, so the selected Rook stays on its lifted rest still. The
//    check reads the picker's hit of each press: a. with nothing selected, a press on the pawn selects it ('piece');
//    b. with the Rook selected, a press where the lifted Rook now covers a part of the pawn that showed at rest
//    deselects the Rook ('selected': its own figure). At 1280x800 the lift must cover such a part; with touch it can
//    cover none. c. A press on the part of the pawn that still shows selects the pawn ('piece').
// 3. Result card after a loss: "Next puzzle" opens an opening puzzle while the first act of Learn has one left. Escape clears
//    the selected Archer. Map and browser Back go to Learn without reopening the puzzle. With the
//    act solved, "Try king powers" starts a game with powers, and its result offers "Try cards", with no stop at the New Game panel.
// 4. Flows, in a game with powers and cards: the Bot's cards button closes its panel on the second press and no tile
//    edge is cut. History fits above End turn on desktop and below it on phones. Check the hand with History open
//    on phones and after it closes on desktop. In the Field Guide each row of the card list has the height of its content, and no point of a row
//    belongs to another row.
// 5. Sheets: the People sheet of Home, the Menu sheet, the promotion sheet and the king and card choice sheets of New Game take a
//    press on a control at its final place from the first frame. Presses go to that place 0, 16, 50 and 100 ms after the
//    sheet opens; the click must land on the control, and the control must stand at its final place at the press. The
//    People sheet also starts no CSS animation that moves it (paper skin only; a unit test guards the classic rule).
//    Then the sign-in ways (or a failed request) come about 60 ms after the People sheet opens. Close and "Not now" move
//    1 px or less from the first frame until rest. A press at the first-frame place of Close, 100 ms after the answer,
//    lands on Close. Escape closes the promotion sheet: its close copy plays no CSS animation, and its opacity only falls.
// 6. Coordinates: the Coordinates switch of the Menu hides and shows a-h and 1-8 on the papercraft board (by pixels), and
//    a new game after a page load with the switch off shows a board with no labels.
// 7. First open: the card choice sheet of New Game, opened for the first time in a new context (no cache), holds each
//    control at its final place from its first frame. The card pictures that the table did not load wait at a gate that
//    the check opens after the first frames: no edge of a control or of its picture moves more than 1 px from the first
//    frame until all pictures are complete, and at the end each one stands at its place in the loaded sheet. A press at
//    the final place of a card in or under a row of held pictures, while they are held, lands on that card and opens it.
//    Both cases run again with one picture lost. A case with no row of held pictures at its first frame or press, or with
//    pictures that do not finish, proves nothing and faults.
// 8. Clock: in a Speed Play game (Fast 3+3), the paused clock shows its caption and digits at 4.5:1 or more: before the
//    first move, in the Bot's turn, in the "+3" flash while the clock is paused, and paused after End turn when the flash
//    is over. Each read waits for its state and for the end of every animation on the clock (no fixed sleep). The ratio
//    is the computed text colour composed with each opacity of the text and its ancestors, over their ground. The paused
//    digits stay quieter than the running digits. Then low time, on the real clock: the save of that game opens with
//    21 s left. The running clock goes down by the elapsed time and turns low; after a move and End turn at 14 s or
//    less, the clock is paused and low in the Bot's turn, its face stays still, its text keeps 4.5:1, and its digits
//    differ from the running low digits by colour and weight. Not covered: the classic skin, states under a modal scrim.
// 9. History, in a game with powers and cards, also on the small phone. Keep all 64 squares visible.
//    The list replaces the portraits on desktop. On phones the power and hand stay clear (5 points of each).
//    A scroll of the screen, Collapse and a second open give the state of the first open: the same boxes, place and
//    scroll, and no cover. Then, from a new open, a scroll and a resize keep the list in its place.
//    Each scroll must move the screen where the screen can scroll. Where it cannot (desktop, phone 390x844), the scroll
//    cases prove nothing, and their ok lines say so; on the small phone that is a fault.
// UI_SWEEP_PARTS (resign, pick, offer, flows, sheets, coords, firstopen, clock, history, actions; default all) and UI_SWEEP_SIZES (desktop,
// phone, small-phone; default all) select parts. The small phone (320x568, touch) runs only the parts that name it.
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { assertNoErrors, env, launch, shot, trapErrors } from './lib/checks.mjs';
import { DARK_ROOK_CASES, DARK_ROOK_SAVE } from '../src/render/papercraft/pick-fixtures.mjs';

const SIZES = [{ name: 'desktop', width: 1280, height: 800, touch: false }, { name: 'phone', width: 390, height: 844, touch: true }, { name: 'small-phone', width: 320, height: 568, touch: true, only: ['history', 'sheets', 'actions'] }];
const only = (name, all) => (process.env[name] ? process.env[name].split(',') : all);
const parts = only('UI_SWEEP_PARTS', ['resign', 'pick', 'offer', 'flows', 'sheets', 'coords', 'firstopen', 'clock', 'history', 'actions']), sizes = SIZES.filter(s => only('UI_SWEEP_SIZES', SIZES.map(s => s.name)).includes(s.name));
const DELAYS = [0, 16, 50, 100, 200];
const faults = [], say = line => console.log(line);
const fault = line => { faults.push(line); say(`FAULT ${line}`); };

const browser = await launch();
const press = (page, size, x, y) => size.touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
/** The board stands, the pop-up is over, and the turn is the player's. */
const ready = page => page.waitForFunction(() => {
  const board = globalThis.__kdPaperBoard, screen = document.querySelector('.play-game');
  return board && !board.intro.running() && !board.busy() && screen?.dataset.state === 'ready' && !document.querySelector('.play-grid')?.inert && !document.querySelector('dialog[open], .play-versus, .home-reveal-still');
}, null, { timeout: 120000 });
/** A new page with a started game against the Bot: pieces only, or with powers and cards; `speed` picks a Speed Play choice (fast). */
async function open(size, both = false, speed, saved = {}) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  await context.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value); }, saved);
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.getByRole('button', { name: /^New game\b/ }).click();
  const panel = page.locator('dialog.new-game-panel[open]');
  if (both) {
    await panel.getByRole('button', { name: 'Add powers & cards', exact: true }).click();
    for (const key of ['powers', 'cards']) assert.equal(await panel.locator(`[data-focus="${key}-switch"]`).getAttribute('aria-checked'), 'true');
  }
  if (speed) {
    await panel.locator('.setup-speed:not([open]) summary').click();
    const choice = panel.locator(`[data-focus="speed-${speed}"]`); await choice.click();
    await panel.locator(`[data-focus="speed-${speed}"][aria-checked="true"]`).waitFor();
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
  return gridIn(changed, w, h, clip, step, margin);
}
/** Grid points (client px) well inside a mask of the board picture. */
function gridIn(changed, w, h, clip, step = 4, margin = 3) {
  const points = [];
  for (let y = margin; y < h - margin; y += step) for (let x = margin; x < w - margin; x += step) {
    let all = true;
    for (let dy = -margin; all && dy <= margin; dy++) for (let dx = -margin; dx <= margin; dx++) if (!changed[(y + dy) * w + x + dx]) { all = false; break; }
    if (all) points.push([clip.x + x + 0.5, clip.y + y + 0.5]);
  }
  return points;
}
const name = square => 'abcdefgh'[square % 8] + (1 + (square >> 3));
// The canvas extends into the moving scenery. Compare the playing surface including the coordinate rails.
// The outer files on the near rank are furthest apart. The far pieces stand a little above their squares.
const boardClip = page => page.evaluate(() => {
  const board = globalThis.__kdPaperBoard;
  const corners = [0, 7, 56, 63].map(s => board.screenOf(s)).sort((a, b) => a.y - b.y);
  const [far, , a, b] = corners;
  const tile = Math.abs(b.x - a.x) / 7, margin = tile * .8;
  const x = Math.max(0, Math.floor(Math.min(a.x, b.x) - margin)), y = Math.max(0, Math.floor(far.y - margin));
  return { x, y, width: Math.min(innerWidth, Math.ceil(Math.max(a.x, b.x) + margin)) - x, height: Math.min(innerHeight, Math.ceil(a.y + tile * .9)) - y };
});
/** A full tint on one piece (magenta, or `color`), or off: the piece gets back the tint that it had (a state can tint a piece). */
const tintPiece = (page, square, on, color = '#ff00ff') => page.evaluate(([square, on, color]) => new Promise(done => {
  const piece = globalThis.__kdPaperBoard.scene.getPiece(square), U = piece.U;
  if (on) { piece.kdSweepTint = [U.uTint.value.clone(), U.uTintAmount.value]; piece.setTint(color, 1); }
  else { U.uTint.value.copy(piece.kdSweepTint[0]); U.uTintAmount.value = piece.kdSweepTint[1]; piece.requestRender(); }
  requestAnimationFrame(() => requestAnimationFrame(done));
}), [square, on, color]);
/** A pixel of the magenta tint, and of the cyan tint. */
const isMagenta = (d, j) => d[j * 4] > 120 && d[j * 4 + 2] > 120 && d[j * 4 + 1] < 0.55 * Math.min(d[j * 4], d[j * 4 + 2]);
const isCyan = (d, j) => d[j * 4 + 1] > 120 && d[j * 4 + 2] > 120 && d[j * 4] < 0.55 * Math.min(d[j * 4 + 1], d[j * 4 + 2]);
/**
 * The visible points of one piece now, also while a card moves (a selected card lifts and plays its idle): the tinted
 * piece is magenta in each of `shots` pictures 150 ms apart, and a point counts when each picture shows it.
 */
async function seenNow(page, square, shots = 3, step = 4, margin = 3) {
  const clip = await boardClip(page);
  await tintPiece(page, square, true);
  let common = null, w = 0, h = 0;
  for (let i = 0; i < shots; i++) {
    if (i) await page.waitForTimeout(150);
    const shot = await pixels(page, clip), d = shot.data; w = shot.w; h = shot.h;
    const magenta = new Uint8Array(w * h);
    for (let j = 0; j < w * h; j++) magenta[j] = isMagenta(d, j) ? 1 : 0;
    common = common ? common.map((v, j) => v & magenta[j]) : magenta;
  }
  await tintPiece(page, square, false);
  return gridIn(common, w, h, clip, step, margin);
}
const ROOM = { mouse: 6, touch: 4 };
/**
 * The press point on a piece that shows past a moving card (a selected card lifts and plays its idle, and its idle
 * frames reach different heights): the piece is magenta and the card is cyan in pictures 150 ms apart, for one idle
 * loop of the card (its bank's length + 200 ms, at least 2200 ms: a card can show its still while the idle art loads)
 * and at least 6 pictures. A change of the card's bank starts a new window (at most 3 windows). Of the piece's points
 * that each picture shows, the point farthest from each pixel where a picture shows the card. No point (`why` says
 * why) when no point of the piece shows in each picture, or when that point is nearer to the card than ROOM px.
 */
async function clearPoint(page, size, square, card) {
  const clip = await boardClip(page), bankOf = () => page.evaluate(sq => { const b = globalThis.__kdPaperBoard.scene.getPiece(sq).bank; return [b?.id ?? '?', b?.durationMs ?? 0]; }, card);
  await tintPiece(page, square, true); await tintPiece(page, card, true, '#00ffff');
  let common = null, cover = null, w = 0, h = 0, shots = 0, [bank, loop] = await bankOf(), t0 = Date.now(), windows = 1;
  const banks = new Set([bank]), start = t0;
  for (;;) {
    if (shots) await page.waitForTimeout(150);
    const shot = await pixels(page, clip), d = shot.data; w = shot.w; h = shot.h; shots++;
    common ??= new Uint8Array(w * h).fill(1); cover ??= new Uint8Array(w * h);
    for (let j = 0; j < w * h; j++) { common[j] &= isMagenta(d, j) ? 1 : 0; cover[j] |= isCyan(d, j) ? 1 : 0; }
    const [now, length] = await bankOf();
    if (now !== bank && windows < 3) { bank = now; loop = length; banks.add(now); t0 = Date.now(); windows++; continue; }
    if (shots >= 6 && Date.now() - t0 >= Math.max(loop, 2000) + 200) break;
  }
  await tintPiece(page, card, false); await tintPiece(page, square, false);
  const points = gridIn(common, w, h, clip, 2, 1), cardPixels = [], seen = `${shots} pictures in ${Date.now() - start} ms, ${[...banks].join(' > ')}`;
  for (let j = 0; j < w * h; j++) if (cover[j]) cardPixels.push([clip.x + (j % w) + 0.5, clip.y + Math.floor(j / w) + 0.5]);
  let best = null, room = -1;
  for (const [x, y] of points) { let near = Infinity; for (const [cx, cy] of cardPixels) near = Math.min(near, Math.hypot(x - cx, y - cy)); if (near > room) { room = near; best = [x, y]; } }
  const min = size.touch ? ROOM.touch : ROOM.mouse;
  if (!best) return { why: `no point of the pawn shows in each of ${seen}`, seen };
  if (room < min) return { why: `the clearest point of the pawn at ${best.map(Math.round)} is ${Math.round(room)} px from the card, below ${min} px (${seen})`, seen };
  return { point: best, room: Math.round(room), seen };
}
async function scanBoard(page, size, side) {
  const clip = await boardClip(page);
  const squares = await page.evaluate(() => [...globalThis.__kdPaperBoard.scene.allPieces()].map(p => p.square).filter(s => s >= 0 && s < 64).sort((a, b) => a - b));
  const visible = new Map();
  let total = 0, wrong = 0;
  for (const square of squares) {
    const tint = on => tintPiece(page, square, on);
    // The picture before the tint and the picture after its removal are equal, so only the tint changed pixels: another
    // piece can move in between (the Bot's last piece settles for a while), and then the piece is measured again.
    let before, after;
    for (let turn = 0; ; turn++) {
      before = await pixels(page, clip); await tint(true); after = await pixels(page, clip); await tint(false);
      if (before.data.equals((await pixels(page, clip)).data)) break;
      assert.ok(turn < 20, `${size.name} pick as ${side}: the board comes to rest for the piece on ${name(square)}`);
      await page.waitForTimeout(250);
    }
    const points = inside(before, after, clip, size.touch ? 2 : 4);
    visible.set(square, points); total += points.length;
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
/**
 * Record the board pick during a real pointer release, including the selection and each card under the ray.
 * Hover and drag preparation also call pickClient. Only the release supplies evidence for a tap.
 */
const watchTaps = page => page.evaluate(() => {
  const pk = globalThis.__kdPaperBoard.picker;
  if (pk.kdSweepTap) return;
  let release;
  document.addEventListener('pointerup', event => { release = event; }, true);
  const pick = pk.pickClient.bind(pk), sq = s => s == null ? null : 'abcdefgh'[s % 8] + (1 + (s >> 3));
  pk.kdSweepTap = pk.pickClient = (x, y, ctx, rect) => {
    const hit = pick(x, y, ctx, rect);
    if (!release?.eventPhase || release.clientX !== x || release.clientY !== y) return hit;
    const last = { at: [x, y], sel: sq(ctx?.selected ?? null), hit: { square: sq(hit.square), via: hit.via } };
    try {
      const pieces = [...globalThis.__kdPaperBoard.scene.allPieces()].filter(p => p.square >= 0 && p.square < 64), seen = new Set();
      last.cards = [];
      if (hit) for (const h of pk.ray.intersectObjects(pieces.map(p => p.cardMesh), true)) {
        const p = pieces.find(q => { let on = false; q.cardMesh.traverse(o => { on ||= o === h.object; }); return on; });
        if (!p || seen.has(p)) continue; seen.add(p);
        const gap = h.uv && p.figureGap ? p.figureGap(h.uv, 2.6 * 0.3) : 0;
        last.cards.push({ sq: sq(p.square), uv: h.uv && [+h.uv.x.toFixed(3), +h.uv.y.toFixed(3)], gap: Number.isFinite(gap) ? +gap.toFixed(3) : 'far', bank: p.bank?.id, lift: +Number(p.lift?.x ?? NaN).toFixed(2) });
      }
    } catch (error) { last.cards = String(error); }
    globalThis.__kdSweepTap = last;
    return hit;
  };
});
/** A real press, then the selection and the picker's tap of that press (null: the press reached no tap). */
async function tapAt(page, size, [x, y]) {
  await page.evaluate(() => { globalThis.__kdSweepTap = null; });
  await press(page, size, x, y);
  await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(120);
  return { now: await selected(page), tap: await page.evaluate(() => globalThis.__kdSweepTap) };
}
const hitIs = (tap, square, via) => tap?.hit?.square === name(square) && tap.hit.via === via;
const tapText = tap => `tap ${JSON.stringify(tap)}`;
async function pressPawns(page, size, side, visible) {
  await watchTaps(page);
  const flipped = await page.evaluate(() => globalThis.__kdPaperBoard.scene.flipped), rank = flipped ? 6 : 1;
  // Only the own pawns, by the cell's label ("a7 Black Pawn"): the Bot's first move can take a pawn of that row (a Paladin
  // that ends on a7), and a press on the Bot's piece correctly selects nothing.
  const labels = await page.locator('.play-square').evaluateAll(nodes => Object.fromEntries(nodes.map(n => [n.dataset.square, n.getAttribute('aria-label')])));
  const pawns = [...visible.keys()].filter(square => square >> 3 === rank && visible.get(square).length && labels[square] === `${name(square)} ${side} Pawn`);
  // A deal always shows a part of some pawns: with no pawn to press, this part tests nothing.
  assert.ok(pawns.length >= 2, `${size.name} press as ${side}: the board shows pawns to press (${pawns.length})`);
  let good = 0;
  for (const pawn of pawns) {
    const at = middle(visible.get(pawn)), { now, tap } = await tapAt(page, size, at);
    // A FAULT line gives the picker's hit and the cards under the ray: the cause data of "a plain press selects nothing".
    if (now.length === 1 && now[0] === pawn) good++; else fault(`${size.name} press as ${side}: a press on the visible pawn of ${name(pawn)} at ${at.map(Math.round)} selects ${now.map(name).join() || 'nothing'}; ${tapText(tap)}`);
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.play-square[aria-selected="true"]'));
  }
  say(`${good === pawns.length ? 'ok' : 'FAULT'} ${size.name} press as ${side}: ${good} of ${pawns.length} real presses on a visible pawn select that pawn`);
  // With the piece in front of a pawn selected, a press on the pawn takes the pawn, not the selected card's clear frame.
  // The selected card lifts and plays its idle: the press goes to the pawn's point that shows during one idle loop,
  // farthest from the card. With no such point, or too little room, the next pawn is tried.
  for (const pawn of pawns) {
    const front = flipped ? pawn + 8 : pawn - 8;
    const figure = visible.get(front);
    if (!figure?.length) continue;
    await press(page, size, ...middle(figure));
    await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(120);
    const marks = await page.evaluate(() => globalThis.__kdPaperBoard.marks.markedSquares.size);
    if ((await selected(page))[0] !== front || marks) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); continue; }
    const clear = await clearPoint(page, size, pawn, front);
    if (!clear.point) { say(`skip ${size.name} press as ${side}: with ${name(front)} selected, the pawn of ${name(pawn)}: ${clear.why}; the next pawn follows`); await page.keyboard.press('Escape'); await page.waitForTimeout(80); continue; }
    const at = clear.point, pose = `${await poseOf(page, front)}, ${clear.room} px from it in ${clear.seen}`, { now, tap } = await tapAt(page, size, at);
    if (now.length === 1 && now[0] === pawn) say(`ok ${size.name} press as ${side}: with ${name(front)} selected (${pose}), a press on the pawn of ${name(pawn)} at ${at.map(Math.round)} selects the pawn`);
    else fault(`${size.name} press as ${side}: with ${name(front)} selected (${pose}), a press on the visible pawn of ${name(pawn)} at ${at.map(Math.round)} selects ${now.map(name).join() || 'nothing'}; ${tapText(tap)}`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
    return 1;
  }
  say(`-- ${size.name} press as ${side}: no pawn shows a point behind a selected piece that has no move (the other side must run this case)`);
  return 0;
}
/** The frame and the lift of a card: what a selected card shows when the check presses. */
const poseOf = (page, square) => page.evaluate(square => { const p = globalThis.__kdPaperBoard.scene.getPiece(square); return `${p.bank?.id ?? '?'}, lift ${Number(p.lift?.x ?? NaN).toFixed(2)}`; }, square);
/**
 * The forced board: Dark at the bottom, the stone Rook directly in front of a pawn (DARK_ROOK_SAVE). The page opens the
 * save with Continue on Home. The moving art is held for the whole case, so the selected Rook stays on its lifted rest
 * still: the state of the gate faults, where the lifted Rook covers a part of the pawn that showed at rest (at
 * 1280x800; at 390x844 the lift is smaller on the screen). Each step asserts the picker's hit, not only the selection.
 */
async function forcedPick(size) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  await context.addInitScript(save => {
    if (!localStorage.getItem('kd-sweep-fixture')) { localStorage.setItem('kingdown.save', JSON.stringify(save)); localStorage.setItem('kingdown.solo-launch-seen', '1'); localStorage.setItem('kd-sweep-fixture', '1');
      localStorage.setItem('kingdown.board-style', 'paper'); } // the lifted stone Rook is a figure of Paper; Pixel, the look of a new player, has no such file
    sessionStorage.setItem('kingdown.title-seen', '1');
  }, DARK_ROOK_SAVE);
  let release; const held = new Promise(done => { release = done; });
  await context.route(/\/character-runtime\//, async route => { await held; await route.continue().catch(() => {}); });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  try {
    await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
    await page.locator('.home-resume[data-saved="computer"]').click();
    await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
    const fronts = await page.evaluate(squares => squares.map(s => String(globalThis.__kdPaperBoard.scene.getPiece(s)?.frameUrl ?? '')), DARK_ROOK_CASES.map(c => c.front));
    assert.equal(await page.evaluate(() => globalThis.__kdPaperBoard.scene.flipped), true, `${size.name} forced: the board shows Dark at the bottom`);
    assert.ok(fronts.every(url => /rook-b\./.test(url)), `${size.name} forced: the stone Rook stands in front of each pawn (${fronts})`);
    await watchTaps(page);
    for (const { pawn, front } of DARK_ROOK_CASES) {
      const rookPixels = await seenNow(page, front, 1, 1, 1);
      assert.ok(rookPixels.length, `${size.name} forced: the Rook at ${name(front)} has a visible point to press`);
      const rookPoint = middle(rookPixels);
      const choose = async () => { await press(page, size, ...rookPoint); await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(600); return selected(page); };
      const clear = async () => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.play-square[aria-selected="true"]')); };
      // The points of the pawn on a 1 px grid (3x3 inside the figure), so that a cover of a few px shows.
      const rest = await seenNow(page, pawn, 1, 1, 1);
      if (!rest.length) { fault(`${size.name} forced: the pawn of ${name(pawn)} shows no point behind the Rook at rest`); continue; }
      // a. A plain press on the middle of the pawn that shows at rest selects the pawn, by its figure.
      const old = middle(rest);
      let { now, tap } = await tapAt(page, size, old);
      if (now.length === 1 && now[0] === pawn && hitIs(tap, pawn, 'piece')) say(`ok ${size.name} forced: a press on the pawn of ${name(pawn)} behind the Rook at ${old.map(Math.round)} selects the pawn (hit ${tap.hit.square}/${tap.hit.via})`);
      else fault(`${size.name} forced: a press on the visible pawn of ${name(pawn)} behind the Rook at ${old.map(Math.round)} selects ${now.map(name).join() || 'nothing'}; ${tapText(tap)}`);
      if (now.length) await clear();
      // b. The Rook selected: it lifts over a part of the pawn that showed at rest. A press on that part is on the
      //    Rook's own figure (picker rule 2, 'selected'), so it deselects the Rook. At 1280x800 the lift covers such a
      //    part; with touch (390x844) the lift is smaller on the screen and can cover none.
      assert.deepEqual(await choose(), [front], `${size.name} forced: a press on the figure at ${name(front)} selects the Rook`);
      const pose = await poseOf(page, front), key = ([x, y]) => `${x},${y}`;
      const rook = new Set((await seenNow(page, front, 3, 1, 1)).map(key)), shows = await seenNow(page, pawn, 3, 1, 1), still = new Set(shows.map(key));
      const covered = rest.filter(point => rook.has(key(point)) && !still.has(key(point)));
      if (!covered.length && size.touch) say(`ok ${size.name} forced: with ${name(front)} selected (${pose}), the lifted Rook covers no point of the pawn of ${name(pawn)} that showed at rest`);
      else if (!covered.length) fault(`${size.name} forced: with ${name(front)} selected (${pose}), the lifted Rook covers no point of the pawn of ${name(pawn)} that showed at rest (${rest.length} points at rest, ${shows.length} now): the case of the gate fault does not happen`);
      else {
        const under = middle(covered);
        ({ now, tap } = await tapAt(page, size, under));
        if (!now.length && hitIs(tap, front, 'selected')) say(`ok ${size.name} forced: with ${name(front)} selected (${pose}), a press on its lifted figure over the pawn of ${name(pawn)} at ${under.map(Math.round)} (${covered.length} covered points) deselects it (hit ${tap.hit.square}/${tap.hit.via})`);
        else fault(`${size.name} forced: with ${name(front)} selected (${pose}), a press on its lifted figure over the pawn of ${name(pawn)} at ${under.map(Math.round)} (${covered.length} covered points) selects ${now.map(name).join() || 'nothing'}; ${tapText(tap)}`);
        if (now.length) await clear();
        assert.deepEqual(await choose(), [front], `${size.name} forced: a press on the figure at ${name(front)} selects the Rook again`);
      }
      // c. A press on the part of the pawn that still shows selects the pawn, by its figure.
      if (!shows.length) { fault(`${size.name} forced: with ${name(front)} selected (${pose}), the pawn of ${name(pawn)} shows no point`); await clear(); continue; }
      const at = middle(shows);
      ({ now, tap } = await tapAt(page, size, at));
      if (now.length === 1 && now[0] === pawn && hitIs(tap, pawn, 'piece')) say(`ok ${size.name} forced: with ${name(front)} selected (${pose}), a press on the pawn of ${name(pawn)} that shows at ${at.map(Math.round)} selects the pawn (hit ${tap.hit.square}/${tap.hit.via})`);
      else fault(`${size.name} forced: with ${name(front)} selected (${pose}), a press on the visible pawn of ${name(pawn)} at ${at.map(Math.round)} selects ${now.map(name).join() || 'nothing'}; ${tapText(tap)}`);
      if (now.length) await clear();
    }
    await shot(page, `${size.name}-board-dark-forced`);
    assertNoErrors(errors);
  } finally { release(); await context.close(); }
}
async function pickPart(size) {
  await forcedPick(size);
  const { context, page, errors } = await open(size);
  let withFront = await pressPawns(page, size, 'White', await scanBoard(page, size, 'White'));
  await shot(page, `${size.name}-board-light`);
  // Rematch gives the other side: the board turns, and the Bot moves first.
  await openResign(page); await confirmDialog(page).evaluate(node => Promise.all(node.getAnimations().map(a => a.finished)));
  await confirmDialog(page).locator('.kd-row button').click(); await page.locator('.play-result').waitFor(); await rematch(page);
  assert.equal(await page.evaluate(() => globalThis.__kdPaperBoard.scene.flipped), true, `${size.name}: the rematch plays Dark`);
  withFront += await pressPawns(page, size, 'Black', await scanBoard(page, size, 'Black'));
  // A piece in front of a pawn that has no move (so no mark) is there in a start position of some side.
  assert.ok(withFront > 0, `${size.name} press: the case "a press on a pawn with the piece in front selected" ran`);
  await shot(page, `${size.name}-board-dark`);
  assertNoErrors(errors); await context.close();
}

// ----- 3. The offer on the result card -------------------------------------------------------------------------------
const FIRST_ACT = ['tc-a1-archer-arrow-over-the-wall', 'tc-a2-beast-three-in-a-row', 'tc-a3-ogre-the-push', 'tc-a4-paladin-the-last-ride', 'tc-a5-guard-the-shield-that-stays', 'tc-a6-maester-trade-places'];
// The welcome-back notice of a returning player is already read.
const FIRST_ACT_SOLVED = { 'kingdown.solo-launch-seen': '1', 'kingdown.three-seals.v1': '3', 'kingdown.learn.v1': JSON.stringify({ version: 1, solved: FIRST_ACT, current: 0, misses: {}, hintsUsed: {}, completedAt: null }) };
const resignGame = async page => { await openResign(page); await confirmDialog(page).evaluate(node => Promise.all(node.getAnimations().map(a => a.finished))); await confirmDialog(page).locator('.kd-row button').click(); await page.locator('.play-result').waitFor(); };
async function offerPart(size) {
  for (const leave of ['Map', 'Escape then Map', 'browser Back']) await puzzleOfferPart(size, leave);
  const { context, page, errors } = await open(size, false, undefined, FIRST_ACT_SOLVED);
  assert.equal(await page.locator('.play-power-coin, .play-hand').count(), 0, `${size.name}: the first game has no powers and no cards`);
  await resignGame(page);
  // One new thing for each result: king powers, then cards. After that the offer does not come back.
  for (const step of [{ name: 'Try king powers', shot: 'offer', type: 'powers' }, { name: 'Try cards', shot: 'cards', type: 'both' }]) {
    const offer = page.locator('.play-result').getByRole('button', { name: step.name, exact: true });
    await offer.waitFor(); await page.evaluate(() => document.fonts.ready); await shot(page, `${size.name}-result-${step.shot}`);
    const box = await offer.boundingBox();
    await press(page, size, box.x + box.width / 2, box.y + box.height / 2);
    const started = await page.locator('.play-result').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
    const panel = await page.locator('dialog.new-game-panel[open]').count();
    if (!started || panel) { fault(`${size.name} offer: "${step.name}" starts no game (result card gone = ${started}, New Game panel open = ${!!panel})`); break; }
    await ready(page);
    const state = await page.evaluate(() => ({ coin: document.querySelectorAll('.play-game .play-power-coin').length, hand: document.querySelectorAll('.play-game .play-hand').length, type: localStorage.getItem('kingdown.game-type'), place: location.hash, flipped: globalThis.__kdPaperBoard.scene.flipped }));
    if (!state.coin || !!state.hand !== (step.type === 'both') || state.type !== step.type || state.place !== '#game' || state.flipped) fault(`${size.name} offer: "${step.name}" started another game: ${JSON.stringify(state)}`);
    else say(`ok ${size.name} offer: one press on "${step.name}" starts its game (${JSON.stringify(state)})`);
    await shot(page, `${size.name}-${step.shot}-game`);
    await resignGame(page);
  }
  if (await page.locator('.play-result .play-result-try').count()) fault(`${size.name} offer: an offer shows again after the game with cards`);
  assertNoErrors(errors); await context.close();
}
/** A new player who loses goes to the opening puzzle. The card has one wide Rematch and three plates; New game is on Home. Each way back goes to the Learn map, not to the puzzle again. */
async function puzzleOfferPart(size, leave = 'Map') {
  const { context, page, errors } = await open(size);
  await resignGame(page);
  const card = page.locator('.play-result'), next = card.getByRole('button', { name: 'Next puzzle', exact: true });
  await next.waitFor(); await page.evaluate(() => document.fonts.ready); await shot(page, `${size.name}-result-puzzle`);
  if (!await card.getByRole('button', { name: 'Home', exact: true }).isVisible() || await card.locator('.play-result-try').count()) fault(`${size.name} offer: beside "Next puzzle" Home is missing, or the powers offer shows too`);
  const box = await next.boundingBox();
  await press(page, size, box.x + box.width / 2, box.y + box.height / 2);
  const exercise = page.locator('.play-game[data-seal="shot"][data-state="ready"]');
  if (await exercise.waitFor({ timeout: 10000 }).then(() => true, () => false)) say(`ok ${size.name} offer: after a loss "Next puzzle" opens the opening puzzle`);
  else fault(`${size.name} offer: "Next puzzle" opens no opening puzzle`);
  await ready(page);
  await shot(page, `${size.name}-offer-puzzle`);
  if (leave === 'browser Back') await page.goBack();
  else {
    if (leave === 'Escape then Map') {
      const archer = exercise.locator('.play-square[data-archer]');
      await archer.click();
      assert.equal(await archer.getAttribute('aria-selected'), 'true', 'the Archer is selected');
      await page.keyboard.press('Escape');
      assert.equal(await archer.getAttribute('aria-selected'), 'false', 'Escape clears the selection on the board');
    }
    await exercise.getByRole('button', { name: 'Map', exact: true }).click();
  }
  const map = await page.locator('.kd-learn-map').waitFor({ timeout: 5000 }).then(() => true, () => false);
  await page.waitForTimeout(600); // a second opening of the puzzle would show by now
  if (!map || await exercise.count()) fault(`${size.name} offer: ${leave} from the opening puzzle does not stay on the Learn map`);
  else say(`ok ${size.name} offer: ${leave} from the opening puzzle goes to the Learn map and stays there`);
  assertNoErrors(errors); await context.close();
}

// ----- 4. Flows in a game with powers and cards ------------------------------------------------------------------------
/** All finite motions end, and the fade of the History list (its inline opacity) is over. */
const settle = async page => {
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))));
  await page.waitForFunction(() => { const list = document.querySelector('.play-scroll-panel'); return !list || list.hidden || list.style.opacity === ''; }, null, { polling: 'raf' });
};
/** A pawn move and End turn, the Bot's reply, then History open. */
async function oneTurnThenHistory(page, size) {
  // The first step of the e-pawn is free in every first turn.
  for (const square of [12, 20]) { await page.locator(`.play-square[data-square="${square}"]`).click(); await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(150); }
  await page.locator('.play-turn').getByRole('button', { name: /End turn/ }).click();
  await page.locator('.play-history-toggle').waitFor(); await ready(page);
  await page.locator('.play-history-toggle').click(); await page.locator('.play-scroll-panel[data-kind="history"]').waitFor(); await settle(page);
}
/** The open History list and its neighbours: boxes (top, bottom), the place, the scroll of the screen and if it can scroll,
 *  and each of 5 points of the exposed controls where the list or another node takes the press.
 *  `missing` names a control that is not there: with no control the cover test proves nothing. */
const historyView = page => page.evaluate(() => {
  const box = node => { const r = node.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }, seen = node => !!node?.getBoundingClientRect().height;
  const list = document.querySelector('.play-scroll-panel[data-kind="history"]'), screen = document.querySelector('.play-game');
  const end = [...document.querySelectorAll('.play-turn button')].find(b => /End turn/i.test(b.textContent)), cards = [...document.querySelectorAll('.play-own .play-card')].filter(seen);
  const controls = [['End turn', end], ['the power', document.querySelector('.play-own .play-power')], ...cards.map((card, k) => [`card ${k + 1}`, card])];
  const missing = [[!seen(list), 'the History list'], [!seen(screen), 'the screen'], [!cards.length, 'hand card'], ...controls.map(([name, node]) => [!seen(node), name])].filter(([gone]) => gone).map(([, name]) => name);
  if (missing.length) return { missing };
  const rail = screen.dataset.layout === 'wide';
  const active = rail ? controls.slice(0, 1) : controls;
  const covered = active.flatMap(([name, node]) => {
    const r = node.getBoundingClientRect();
    const under = [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.85], [0.85, 0.85]].map(([fx, fy]) => document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy))
      .filter(hit => !hit || (hit !== node && !node.contains(hit))).map(hit => hit ? (hit.closest('.play-scroll-panel') ? 'the History list' : hit.className || hit.tagName) : 'nothing');
    return [...new Set(under)].map(what => `${name} under ${what} at ${under.filter(u => u === what).length} of 5 points`);
  });
  const turn = box(document.querySelector('.play-turn')), r = list.getBoundingClientRect();
  const squares = [...screen.querySelectorAll('.play-square')];
  const boardInView = squares.length === 64 && squares.every(cell => {
    const b = cell.getBoundingClientRect();
    return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight;
  });
  const fits = boardInView && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && (rail
    ? r.left >= document.querySelector('.play-board').getBoundingClientRect().right && r.bottom <= turn[0] && !screen.scrollTop
      && ['.play-opp', '.play-own'].every(s => getComputedStyle(screen.querySelector(s)).visibility === 'hidden')
      && getComputedStyle(list.querySelector('.play-panel-body')).overflowY === 'auto'
    : r.top >= turn[1]);
  return { turn, rail, fits, boardInView, own: box(document.querySelector('.play-own')), list: box(list), collapse: box(list.querySelector('.play-scroll-collapse')),
    place: list.style.getPropertyValue('--panel-top'), height: innerHeight, scroll: screen.scrollTop,
    overflow: ['scroll', 'auto'].includes(getComputedStyle(screen).overflowY) && screen.scrollHeight > screen.clientHeight, controls: active.length, covered };
});
/** The keys of two History views that differ: the boxes, the place and the scroll. */
const historyMoved = (first, view) => view.missing ? ['missing'] : ['turn', 'own', 'list', 'place', 'scroll'].filter(key => JSON.stringify(view[key]) !== JSON.stringify(first[key]));
/** A wheel of 400 px on the top strip of the open list, so the screen scrolls and not the list body. The wait goes on
 *  (each frame, 15 s at most) until the scroll is above 0 and stands still for 3 frames; it gives the scroll. A screen that
 *  can scroll and does not move is a fault; so is a screen that cannot scroll where `need` says it must. After a fault it
 *  gives null, and the case writes no ok line. */
async function scrollScreen(page, size, step, need) {
  const { overflow } = await historyView(page);
  if (!overflow) { if (!need) return 0; fault(`${size.name} history: ${step}: the screen does not scroll here, though it scrolls at the first open, so the case proves nothing`); return null; }
  // Opening the list may already have scrolled to the bottom. Prove the wheel itself can move the page.
  await page.evaluate(() => { delete globalThis.__kdStill; document.querySelector('.play-game').scrollTop = 0; });
  const list = await page.locator('.play-scroll-panel[data-kind="history"]').boundingBox();
  await page.mouse.move(list.x + list.width / 2, Math.min(size.height - 4, list.y + 6)); await page.mouse.wheel(0, 400);
  const scrolled = await page.waitForFunction(() => {
    const top = document.querySelector('.play-game').scrollTop, w = globalThis.__kdStill ??= { top: -1, n: 0 };
    w.n = top > 0 && top === w.top ? w.n + 1 : 0; w.top = top;
    if (w.n < 3) return false; delete globalThis.__kdStill; return top;
  }, null, { polling: 'raf', timeout: 15000 }).then(h => h.jsonValue()).catch(() => 0);
  if (!scrolled) { fault(`${size.name} history: ${step}: the screen can scroll but does not move, so the case proves nothing`); return null; }
  return scrolled;
}
/** Collapse by a press (a tap on touch), then History open again, at rest. */
async function collapseAndOpen(page, size) {
  const collapse = await page.locator('.play-scroll-panel[data-kind="history"] .play-scroll-collapse').boundingBox();
  assert.ok(collapse, `${size.name} history: the open list shows its Collapse`);
  await press(page, size, collapse.x + collapse.width / 2, collapse.y + collapse.height / 2);
  await page.locator('.play-scroll-panel').waitFor({ state: 'hidden' });
  await page.locator('.play-history-toggle').click(); await page.locator('.play-scroll-panel[data-kind="history"]').waitFor(); await settle(page);
}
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
  // b. The phone keeps the hand in view. Check the desktop hand as soon as History gives back the rail.
  await oneTurnThenHistory(page, size);
  const view = await historyView(page);
  if (view.missing) fault(`${size.name} flows: missing ${view.missing.join(', ')}`);
  else if (!view.fits || view.collapse[1] > view.height || view.list[1] - view.list[0] < (size.touch ? 176 : 132) || view.covered.length) fault(`${size.name} flows: History or turn controls clipped: ${JSON.stringify(view)}`);
  else say(`ok ${size.name} flows: History fits ${view.rail ? 'in the rail' : 'below End turn'}`);
  await shot(page, `${size.name}-history-open`);
  const closeHistory = async () => { await page.keyboard.press('Escape'); await page.locator('.play-scroll-panel[data-kind="history"]').waitFor({ state: 'hidden' }); };
  if (view.rail) await closeHistory();
  const covered = await page.evaluate(() => [...document.querySelectorAll('.play-own button')].filter(b => b.getBoundingClientRect().height).flatMap(b => {
    const r = b.getBoundingClientRect();
    return [[0.5, 0.5], [0.5, 0.94], [0.2, 0.94], [0.8, 0.94]].map(([fx, fy]) => document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy))
      .filter(hit => !hit?.closest('.play-own')).map(hit => `${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 16)} under ${hit ? hit.className || hit.tagName : 'nothing'}`);
  }));
  const buttons = await page.locator('.play-own button').count();
  if (covered.length || buttons < 5) fault(`${size.name} flows: a control covers the own row (${buttons} buttons): ${covered.join('; ')}`);
  else say(`ok ${size.name} flows: no control covers the power or a card of the own row`);
  if (!view.rail) await closeHistory();
  // c. The card list of the Field Guide.
  await page.locator('.play-game').getByRole('button', { name: 'Guide', exact: true }).click();
  await page.locator('dialog.guide-dialog[open]').getByRole('button', { name: 'All topics', exact: true }).click();
  await page.locator('dialog.guide-dialog[open] .fg-tabs').getByRole('button', { name: 'Cards', exact: true }).click();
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
  // Each CSS animation start, and whether its keyframes move the box (transform, translate, rotate, scale). A sample at
  // the press can come after a short slide on a busy machine; the start event does not.
  globalThis.__kdSweepMoves = animation => !!animation?.effect?.getKeyframes().some(frame => ['transform', 'translate', 'rotate', 'scale'].some(p => frame[p] && frame[p] !== 'none'));
  globalThis.__kdSweepStarts = [];
  document.addEventListener('animationstart', event => {
    const animation = event.target.getAnimations?.().find(a => a.animationName === event.animationName);
    globalThis.__kdSweepStarts.push({ node: event.target, name: event.animationName, moves: globalThis.__kdSweepMoves(animation) });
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
 * again and presses that place. With `still` (a selector of boxes in the sheet), the sheet box and those boxes must start
 * no CSS animation that moves them between the open and the press. With `steady` (a selector in the sheet), the sheet
 * must show that view at the rest measure and at each press: a view that changed makes the press prove nothing.
 */
async function sheetCase(page, size, spec) {
  // A missed press can leave the game (a press on Home): the case stops there, as a fault.
  try { await sheetPresses(page, size, spec); } catch (error) { fault(`${size.name} sheets: ${spec.name}: the case stopped: ${String(error.message).split('\n')[0]}`); }
}
async function sheetPresses(page, size, { name, sheet, key, open, reset, took, prime, still, steady }) {
  const inView = () => page.evaluate(([sheet, steady]) => !steady || !!document.querySelector(`${sheet} ${steady}`), [sheet, steady]);
  // A control that changes the sheet when it takes a press (a chosen king) gets one press at rest first: each case then starts from the same sheet.
  if (prime) { await open(); const first = await atRest(page, sheet, key); assert.ok(first, `${size.name} sheets: the ${name} sheet shows its control (${key}) at rest`); await press(page, size, first.x, first.y); await page.waitForTimeout(300); await reset(); }
  await open();
  const place = await atRest(page, sheet, key);
  assert.ok(place, `${size.name} sheets: the ${name} sheet shows its control (${key}) at rest`);
  assert.ok(await inView(), `${size.name} sheets: the ${name} sheet shows its view (${steady}) when its control comes to rest`);
  await shot(page, `${size.name}-sheet-${name}`);
  await reset();
  for (const delay of SHEET_DELAYS) {
    if (still) await page.evaluate(() => { globalThis.__kdSweepStarts.length = 0; });
    await open();
    // The sheet is open when the page shows its box: the time of that frame starts the delay.
    await page.waitForFunction(sheet => { const node = document.querySelector(sheet); if (!node || node.hidden || !node.getClientRects().length) return false; globalThis.__kdSweepOpen = performance.now(); return true; }, sheet, { polling: 'raf' });
    if (delay) await page.waitForTimeout(delay);
    const before = await page.evaluate(([sheet, key, x, y, still, steady]) => {
      const node = globalThis.__kdSweepFind(sheet, key), box = node?.getBoundingClientRect(), under = document.elementFromPoint(x, y);
      const boxes = globalThis.__kdSweepBoxes = still ? [...document.querySelectorAll(sheet)].flatMap(root => [root, ...root.querySelectorAll(still)]) : [];
      // The animations on those boxes at the press too: a start event can come after a press at 0 ms, or never when the press closes the sheet.
      const now = boxes.flatMap(box => box.getAnimations()).map(a => ({ name: a.animationName ?? a.id, moves: globalThis.__kdSweepMoves(a) }));
      return { clicks: globalThis.__kdSweepClicks.length, off: box ? Math.round(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y) * 10) / 10 : null, under: !!node && !!under && node.contains(under),
        boxes: boxes.length, now, steady: !steady || !!document.querySelector(`${sheet} ${steady}`) };
    }, [sheet, key, place.x, place.y, still ?? '', steady ?? '']);
    // A changed view can hold another control at the point (Play the computer leaves Home): no press then.
    if (!before.steady) { fault(`${size.name} sheets: ${name}, a press ${delay} ms after the sheet opens: the sheet no longer shows its view (${steady}), so the case does not press`); await reset(); continue; }
    await press(page, size, place.x, place.y);
    await page.waitForFunction(count => globalThis.__kdSweepClicks.length > count, before.clicks, { timeout: 1500 }).catch(() => {});
    const click = await page.evaluate(count => { const c = globalThis.__kdSweepClicks[count]; return c ? { ...c, ms: Math.round(c.at - globalThis.__kdSweepOpen) } : null; }, before.clicks);
    // The animations that started on the sheet from the open to now, and those on it at the press. The open always starts
    // one (a fade or a slide): none seen means the check cannot see a move, so it proves nothing.
    const starts = still ? [...before.now, ...await page.evaluate(() => globalThis.__kdSweepStarts.filter(start => globalThis.__kdSweepBoxes.includes(start.node)).map(({ name, moves }) => ({ name, moves })))] : [];
    const moving = [...new Set(starts.filter(start => start.moves).map(start => start.name))];
    const hit = !!click && (click.focus === key || new RegExp(key).test(click.name)), effect = hit && took ? await took() : hit;
    const at = `${size.name} sheets: ${name}, a press ${delay} ms after the sheet opens${click ? ` (click at ${click.ms} ms)` : ''}`;
    if (still && (before.boxes < 2 || !starts.length)) fault(`${at}: the check finds no ${still} box or no animation start on the sheet (${before.boxes} boxes, ${starts.length} starts), so it cannot see a move`);
    else if (!hit || !effect || !before.under || before.off > 1 || moving.length) fault(`${at}: the click went to ${click ? `"${click.name}"` : 'nothing'}, the control was ${before.off ?? '?'} px from its final place, under the point = ${before.under}${took ? `, effect = ${effect}` : ''}${moving.length ? `, a transform animation ran: ${moving.join(', ')}` : ''}`);
    else say(`ok ${at} lands on "${click.name}" at its final place${still ? `, with no move (${[...new Set(starts.map(start => start.name))].join(', ')})` : ''}`);
    await reset();
  }
  // The control comes to rest at the same place again: the presses went to its final place.
  await open();
  const again = await atRest(page, sheet, key);
  if (!await inView()) fault(`${size.name} sheets: ${name}: the sheet no longer shows its view (${steady}) at the second rest measure`);
  else if (!again || Math.hypot(again.x - place.x, again.y - place.y) > 1) fault(`${size.name} sheets: ${name}: the control rests at ${again ? [again.x, again.y].map(Math.round) : 'no place'} now, and at ${[place.x, place.y].map(Math.round)} before`);
  await reset();
}
const PEOPLE = 'dialog.people-sheet[open]', WAYS = '**/auth/v1/settings', DOWN = 'Sign-in does not work now';
const LATE_ANSWER = 60, LATE_PRESS = 100;
/**
 * f. The People sheet of Home when the sign-in ways come while it is open. The case runs on its own page. Where Close
 * moves, a press at its old place can start a sign-in or a game. Each round holds the ways request until about 60 ms after
 * the sheet shows. The "ways" round answers Google and Email: all ways of this build, so the frame is full. The "fail"
 * round aborts the request and its second try, so the view "Sign-in does not work now" comes. Open A follows Close in each
 * frame from the first frame that shows the sheet until rest, and "Not now" in the ways round. A move of more than 1 px
 * faults. Open B presses the first-frame place of Close 100 ms after the answer. Close must take the click, because a press
 * on the scrim closes the sheet too. A round proves nothing and faults when it does not see the answer come while the
 * sheet is open, or when it shows no way button (or no fail view) at rest.
 */
async function lateWays(size) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page), held = [];
  let mode = 'hold';
  const answer = route => (mode === 'fail' ? route.abort() : route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ external: mode === 'fewer' ? { email: true } : { google: true, email: true } }) })).catch(() => {});
  const handle = route => { if (mode === 'hold') held.push(route); else answer(route); };
  await watchClicks(page);
  await page.route(WAYS, handle);
  const SIGN_IN = '.play-home:not(.shell-departing) .home-signin:not([hidden])';
  /** Home with no open dialog: Escape closes a sheet; a press that left Home (a game, a sign-in) loads the page again. */
  const home = async () => {
    for (let i = 0; i < 3 && await page.locator('dialog[open]').count().catch(() => 0); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    if (!await page.locator(SIGN_IN).waitFor({ timeout: 3000 }).then(() => true, () => false)) { await page.goto(new URL('next.html', env('PLAYABLE_URL')).href); await page.locator(SIGN_IN).waitFor(); }
    await page.evaluate(() => document.fonts.ready);
  };
  /** Opens the sheet with the request held, and records Close, "Not now" and the view in each frame that shows the sheet. */
  const openHeld = async () => {
    await home(); mode = 'hold';
    await page.evaluate(([sheet, down]) => {
      const frames = globalThis.__kdSweepFrames = [], mid = node => { const r = node?.getBoundingClientRect(); return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; };
      const step = () => {
        const root = document.querySelector(sheet);
        if (root?.getClientRects().length) {
          const notNow = [...root.querySelectorAll('button')].find(node => node.textContent.trim() === 'Not now' && !node.closest('[inert]'));
          frames.push({ t: performance.now(), close: mid(root.querySelector('.people-sheet-close')), notNow: mid(notNow), ways: root.querySelectorAll('.people-ways button').length, down: root.querySelector('h2')?.textContent.trim() === down });
        }
        if (frames === globalThis.__kdSweepFrames) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, [PEOPLE, DOWN]);
    await page.locator(SIGN_IN).click();
    return page.waitForFunction(() => globalThis.__kdSweepFrames[0] ?? false, null, { polling: 'raf' }).then(h => h.jsonValue());
  };
  /** Answers the held request about 60 ms after the first frame; returns the time of the answer from that frame, or null when no request was held. */
  const answerLate = async (round, first) => {
    await page.waitForTimeout(Math.max(0, LATE_ANSWER - (await page.evaluate(() => performance.now()) - first.t)));
    for (let i = 0; i < 60 && !held.length; i++) await page.waitForTimeout(50);
    const at = Math.round(await page.evaluate(() => performance.now()) - first.t);
    if (!held.length) return null;
    mode = round; for (const route of held.splice(0)) await answer(route);
    return at;
  };
  const changed = frame => frame.ways > 0 || frame.down;
  const rounds = [];
  try {
    await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
    // "fewer": the answer has one way, and the sheet keeps a place for two. The frame must keep its height.
    for (const round of ['ways', 'fewer', 'fail']) {
      const name = `${size.name} sheets: People, ${round === 'ways' ? 'the ways come' : round === 'fewer' ? 'one way of two comes' : 'the ways request fails'} while the sheet is open`, mark = errors.length;
      // Open A: the place of Close (and "Not now") in each frame until rest.
      const first = await openHeld(), at = await answerLate(round, first);
      const shown = at !== null && await page.waitForFunction(() => globalThis.__kdSweepFrames.some(f => f.ways > 0 || f.down), null, { polling: 'raf', timeout: 8000 }).then(() => true, () => false);
      const rest = shown && await atRest(page, PEOPLE, '^Close ');
      const frames = await page.evaluate(() => { const frames = globalThis.__kdSweepFrames; globalThis.__kdSweepFrames = null; return frames; });
      const end = await page.evaluate(([sheet, down]) => { const root = document.querySelector(sheet); return { ways: [...root?.querySelectorAll('.people-ways button') ?? []].filter(node => node.getClientRects().length).map(node => node.textContent.trim()), down: root?.querySelector('h2')?.textContent.trim() === down }; }, [PEOPLE, DOWN]);
      const late = frames.find(changed), off = (a, b) => (a && b ? Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 100) / 100 : null);
      const moved = key => Math.max(0, ...frames.map(f => off(f[key], first[key]) ?? 0));
      // The guard: the first frame shows the held view, the answer comes in a later frame of the open sheet, and the rest shows the answer.
      const proof = at === null ? 'no ways request was held' : changed(first) ? 'the first frame already shows the answer' : !late ? 'no frame of the open sheet shows the answer'
        : !rest ? 'Close does not come to rest' : round === 'ways' ? (end.ways.length ? '' : 'no way button shows at rest') : round === 'fewer' ? (end.ways.length === 1 ? '' : `${end.ways.length} way buttons show at rest, not 1`) : (end.down ? '' : `the view "${DOWN}" does not show at rest`);
      const close = moved('close'), notNow = round !== 'fail' ? (first.notNow ? `"Not now" moves ${moved('notNow')} px` : `"Not now" is not in the first frame (it shows in frame ${frames.findIndex(f => f.notNow) + 1} of ${frames.length})`) : '';
      const seen = `answer at ${at} ms, new view at ${late ? Math.round(late.t - first.t) : '?'} ms, ${frames.length} frames${round !== 'fail' ? `, ways at rest: ${end.ways.join(' | ')}` : ''}`;
      if (proof) fault(`${name}: the case proves nothing: ${proof} (${seen})`);
      else if (close > 1 || (round !== 'fail' && (!first.notNow || moved('notNow') > 1))) fault(`${name}: Close moves ${close} px from the first frame${notNow ? `, ${notNow}` : ''} (${seen})`);
      else say(`ok ${name}: Close moves ${close} px from the first frame${notNow ? `, ${notNow}` : ''} (${seen})`);
      // Open B: a press at the first-frame place of Close, 100 ms after the answer. The "fewer" round has open A only.
      if (round === 'fewer') { await home(); rounds.push(round); continue; }
      const firstB = await openHeld(), atB = await answerLate(round, firstB);
      await page.evaluate(() => { globalThis.__kdSweepFrames = null; });
      if (atB === null) { fault(`${name}: the press case proves nothing: no ways request was held`); continue; }
      await page.waitForTimeout(LATE_PRESS);
      const before = await page.evaluate(([sheet, down, x, y]) => {
        const root = document.querySelector(sheet), hit = document.elementFromPoint(x, y), control = hit?.closest('button, a');
        return { clicks: globalThis.__kdSweepClicks.length, at: performance.now(), changed: !!root && (root.querySelectorAll('.people-ways button').length > 0 || root.querySelector('h2')?.textContent.trim() === down),
          under: control ? (control.getAttribute('aria-label') || control.textContent).trim().slice(0, 40) : hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ').slice(0, 2).join('.')}` : 'nothing' };
      }, [PEOPLE, DOWN, firstB.close.x, firstB.close.y]);
      await press(page, size, firstB.close.x, firstB.close.y);
      await page.waitForFunction(count => globalThis.__kdSweepClicks.length > count, before.clicks, { timeout: 1500 }).catch(() => {});
      // A press on a way button or on "Play Bot Brain" can leave the page: a click read that fails says so.
      const click = await page.evaluate(([count, t]) => { const c = globalThis.__kdSweepClicks[count]; return c ? { ...c, ms: Math.round(c.at - t) } : null; }, [before.clicks, firstB.t]).catch(() => ({ name: 'a control that left the page', ms: '?' }));
      const at2 = `${name}: a press at the first-frame place of Close ${Math.round(before.at - firstB.t - atB)} ms after the answer (answer at ${atB} ms${click ? `, click at ${click.ms} ms` : ''})`;
      if (!before.changed) fault(`${at2} proves nothing: the sheet does not show the answer at the press`);
      else if (!click || !/^Close /.test(click.name)) fault(`${at2}: the click went to ${click ? `"${click.name}"` : 'nothing'}, under the point: "${before.under}"`);
      else say(`ok ${at2} lands on "${click.name}"`);
      // The fail round aborts the request, its second try and the request of a "Try again" that a missed press takes.
      // Chromium logs each failed load. Other errors stay.
      await home();
      const own = errors.splice(mark).filter(line => !(round === 'fail' && /^console\.error: Failed to load resource: net::ERR_FAILED$/.test(line)));
      errors.push(...own);
      rounds.push(round);
    }
    await home();
    assertNoErrors(errors);
  } catch (error) { fault(`${size.name} sheets: People, the late ways case stopped after ${rounds.length} rounds: ${String(error.message).split('\n').slice(0, 3).join(' ')}`); }
  // Answer each held request, so no request goes to the network after the unroute.
  mode = 'ways'; for (const route of held.splice(0)) await answer(route);
  await page.unroute(WAYS, handle).catch(() => {});
  await context.close();
}
async function sheetsPart(size) {
  if (size.only) return lateWays(size);                      // the small phone runs the late ways case only
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  await watchClicks(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.evaluate(() => document.fonts.ready);
  // e. The People sheet of Home: Sign in opens it, with no sign-in. Its first view ("One moment...": alone, or in the
  //    place of the ways in the frame of the ways) waits for the sign-in ways of the account host. This case holds that
  //    request, so the sheet keeps its first view; case f answers it while the sheet is open. The page stops a held
  //    request after 5 s and tries once more, so the first view lasts about 10 s from each open; `steady` faults a press
  //    or a measure after that view went. A press on the scrim closes the sheet too, so only the click target counts.
  //    The case runs on the paper skin (next.html).
  const held = [], hold = route => { held.push(route); };
  const shutPeople = async () => { for (let i = 0; i < 3 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); } };
  const closePeople = async () => { await shutPeople(); assert.equal(await page.locator('dialog.people-sheet').count(), 0, `${size.name} sheets: the People sheet closes`); };
  await page.route(WAYS, hold);
  await sheetCase(page, size, { name: 'People', sheet: PEOPLE, key: '^Close ', still: '.people-sheet-panel', steady: ':is(.people-sheet-body, .people-ways) > p[role="status"]:only-child', reset: closePeople,
    open: () => page.locator('.play-home:not(.shell-departing) .home-signin:not([hidden])').click() });
  // A stopped case can leave the sheet open: close it with no assert, so the Play press below finds no modal dialog.
  await shutPeople();
  // Answer the held requests before the unroute: an unroute sends them to the network, and a failed name lookup logs console errors.
  for (const route of held.splice(0)) await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ external: { google: true, github: true } }) }).catch(() => {});
  await page.unroute(WAYS, hold);
  await page.getByRole('button', { name: /^New game\b/ }).click();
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
  // d. The pawn rule now appears inline. Promotion still uses the help sheet and its close animation.
  await page.locator('.play-square[data-square="12"]').click();
  await page.locator('.play-square[data-square="12"][aria-selected="true"]').waitFor();
  await page.getByText('Pawn', { exact: true }).first().waitFor();
  await shot(page, `${size.name}-pawn-rule`);
  await page.keyboard.press('Escape');
  assert.deepEqual(await selected(page), [], 'Escape clears the selected pawn');

  await page.addInitScript(() => {
    localStorage.setItem('kingdown.save', JSON.stringify({
      back: '', fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1', moves: [], white: 'human', black: 'ai', sound: false,
      rules: { kings: [null, null], hands: [[], []] },
    }));
  });
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.locator('.home-resume[data-saved="computer"]').click();
  const sheet = '.daylight-help-sheet';
  const closePromotion = async () => {
    if (await page.locator(`${sheet}:not([aria-hidden="true"])`).count()) await page.keyboard.press('Escape');
    await page.locator(sheet).waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
  };
  const openPromotion = async () => {
    await ready(page);
    await page.locator('.play-square[data-square="48"]').click();
    await page.locator('.play-square[data-square="56"]').click();
  };
  await sheetCase(page, size, { name: 'Promotion', sheet, key: '^Close ', open: openPromotion, reset: closePromotion });
  await promotionGhost(page, size, openPromotion);
  assertNoErrors(errors); await context.close();
  await lateWays(size);
}

/**
 * g. Escape closes the promotion sheet: the close ghost (a copy of the sheet) slides down and fades out. It plays no CSS
 * animation (the paper open fade would run again on the copy), and its opacity only falls on each frame until removal.
 */
async function promotionGhost(page, size, openPromotion) {
  // The recorder starts before the open, so a copy that comes early is seen too. Its first read is in the observer, at
  // insertion: a slow renderer can give the 180 ms close only one frame.
  await page.evaluate(() => {
    const rec = globalThis.__kdRuleGhost = { frames: [], born: null, gone: false, at: [] };
    let ghost = null;
    const seen = new MutationObserver(records => { for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement && n.matches('.daylight-help-sheet[aria-hidden="true"]') && !ghost) { ghost = n; rec.born = getComputedStyle(n).animationName; rec.at.push(performance.now()); } });
    seen.observe(document.body, { childList: true });
    const step = () => {
      if (ghost && !ghost.isConnected) { rec.gone = true; seen.disconnect(); return; }
      if (ghost) { const css = getComputedStyle(ghost); rec.frames.push({ animation: css.animationName, opacity: Number(css.opacity) }); }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await openPromotion(); await page.locator('.daylight-help-sheet').waitFor();
  await page.locator('.daylight-help-sheet').evaluate(sheet => Promise.all(sheet.getAnimations().map(a => a.finished.catch(() => {}))));
  const before = await page.evaluate(() => ({ open: !!document.querySelector('.daylight-help-sheet:not([aria-hidden="true"])'), born: globalThis.__kdRuleGhost.born, at: performance.now() }));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => globalThis.__kdRuleGhost.gone, null, { timeout: 3000 }).catch(() => {});
  const { frames, born, gone } = await page.evaluate(() => globalThis.__kdRuleGhost), name = `${size.name} sheets: the promotion close ghost`;
  const rises = frames.filter((f, i) => i && f.opacity > frames[i - 1].opacity + .01).length, played = frames.filter(f => f.animation !== 'none').length;
  if (!before.open || before.born !== null) fault(`${name}: the sheet is not open at the Escape press (open ${before.open}, copy before ${before.born !== null}), so the case proves nothing`);
  else if (born === null || !gone) fault(`${name} gives no read (${born === null ? 'no copy seen' : 'not removed in 3 s'}, ${frames.length} frames)`);
  else if (born !== 'none' || played || rises) fault(`${name} plays a CSS animation (${born} at insertion, on ${played} of ${frames.length} frames), or its opacity rises on ${rises} frames: ${JSON.stringify(frames)}`);
  else say(`ok ${name}: no CSS animation at insertion or on ${frames.length} frames${frames.length > 1 ? `, and the opacity falls (${frames[0].opacity.toFixed(2)} to ${frames.at(-1).opacity.toFixed(2)})` : ''}`);
  await page.waitForTimeout(400);
}

// ----- 6. The Coordinates switch -------------------------------------------------------------------------------------------
async function coordsPart(size) {
  const { context, page, errors } = await open(size);
  const clip = await boardClip(page);
  /** The board at rest: two pictures in a row are equal. */
  const still = async () => { let last = await pixels(page, clip); for (let turn = 0; turn < 30; turn++) { await page.waitForTimeout(200); const now = await pixels(page, clip); if (now.data.equals(last.data)) return now; last = now; } assert.fail(`${size.name} coords: the board comes to rest`); };
  /** How many pixels differ between two pictures, and the box of those pixels. */
  const differ = (a, b) => { let count = 0, x0 = a.w, y0 = a.h, x1 = -1, y1 = -1; for (let i = 0; i < a.w * a.h; i++) if (Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]) > 30) { count++; const x = i % a.w, y = (i - x) / a.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { count, box: count ? [x0, y0, x1, y1] : [] }; };
  /** Menu, the Coordinates switch, Close: the switch has the wanted value after it. */
  const setCoords = async on => {
    await ready(page);
    await page.locator('.play-game').getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.locator('dialog.game-menu-dialog[open]'), toggle = menu.getByRole('switch', { name: 'Coordinates' });
    await menu.locator('.menu-preferences > summary').click();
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
  await page.getByRole('button', { name: /^New game\b/ }).click();
  await page.locator('dialog.new-game-panel[open]').getByRole('button', { name: 'Start game', exact: true }).click();
  await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
  const meshLoad = await labels(), loaded = await still(); await shot(page, `${size.name}-coords-off-after-load`);
  await setCoords(true);
  const shown = differ(loaded, await still());
  if (meshLoad.some(Boolean) || !meshLoad.length || shown.count < 150) fault(`${size.name} coords: after a page load with the switch off the board shows its labels: label mesh visible = ${JSON.stringify(meshLoad)}, ${shown.count} pixels change when the switch goes on`);
  else say(`ok ${size.name} coords: a page load with the switch off shows no label; the switch shows them (${shown.count} pixels change)`);
  assertNoErrors(errors); await context.close();
}

// ----- 7. First open of the card choice sheet --------------------------------------------------------------------------
const CARDS_SHEET = 'dialog.new-game-panel[open] .setup-sheet[data-choice="cards"]';
/**
 * A new context (no cache) at the New Game panel with Powers and Cards on; all pictures of the panel are complete. The
 * files in `fail` do not load. After arm(), each card picture waits at a gate until release(): so the pictures of the
 * sheet that the table did not load stay pending for as long as the case needs, on a fast or a slow machine.
 */
async function cardsTable(size, fail = []) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page, fail.length ? [{ pattern: 'Failed to load resource', reason: 'the case makes a card picture fail on purpose' }] : []);
  await watchClicks(page);
  // Each control of a sheet and each picture in a control with its box, and each card tile with its middle, whether that
  // middle shows the tile, and whether its picture has loaded. A lost picture leaves its tile the same size, so the picture
  // box counts too. `rows` holds the tiles row by row (the grid has two columns on the phone and three on desktop); `held`
  // counts the rows with no loaded picture: only such a row can be short.
  await page.addInitScript(() => { globalThis.__kdSweepSheet = sheet => {
    const node = document.querySelector(sheet); if (!node || node.hidden || !node.getClientRects().length) return null;
    const images = [...node.querySelectorAll('img')], edges = item => { const box = item.getBoundingClientRect(); return [box.left, box.top, box.right, box.bottom]; };
    const tiles = [...node.querySelectorAll('.panel-card')].map(tile => {
      const box = tile.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2, img = tile.querySelector('img');
      return { key: tile.dataset.focus, x, y, edges: edges(tile), shows: tile.contains(document.elementFromPoint(x, y)), loaded: !!img?.complete && img.naturalWidth > 0 };
    });
    const grid = node.querySelector('.panel-card-grid'), columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1, rows = [];
    for (let i = 0; i < tiles.length; i += columns) rows.push(tiles.slice(i, i + columns));
    return { complete: images.filter(img => img.complete).length, images: images.length, tiles, rows,
      held: rows.filter(row => row.every(tile => !tile.loaded)).length,
      controls: [...node.querySelectorAll('button, [role="switch"], [role="radio"]')].flatMap(control => {
        const key = control.dataset.focus || control.getAttribute('aria-label') || control.textContent.trim(), img = control.querySelector('img');
        return [{ key, edges: edges(control) }, ...img ? [{ key: `${key} picture`, edges: edges(img) }] : []];
      }) };
  }; });
  let armed = false, release; const gate = new Promise(done => { release = done; });
  await page.route(/\/ui\/card-faces\/[^/?]+\.webp(\?.*)?$/, async route => {
    if (fail.some(file => route.request().url().includes(`/ui/card-faces/${file}.webp`))) { await route.abort(); return; }
    if (!armed) { await route.continue(); return; }
    const response = await route.fetch(); await gate; await route.fulfill({ response });
  });
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.getByRole('button', { name: /^New game\b/ }).click();
  const panel = page.locator('dialog.new-game-panel[open]');
  await panel.locator('.setup-more').click();
  for (const key of ['powers', 'cards']) { const toggle = panel.locator(`[data-focus="${key}-switch"]`); await toggle.scrollIntoViewIfNeeded(); if (await toggle.getAttribute('aria-checked') !== 'true') await toggle.click(); await panel.locator(`[data-focus="${key}-switch"][aria-checked="true"]`).waitFor(); }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.querySelectorAll('dialog.new-game-panel[open] img')].every(img => img.complete), null, { timeout: 30000 });
  const opener = panel.locator('.setup-table > :not(.setup-overlay) [data-focus="cards"]'); await opener.scrollIntoViewIfNeeded();
  // The gate opens first, and unrouteAll ends the routes that still wait: a closed context then throws in no route.
  const close = async () => { release(); await page.unrouteAll({ behavior: 'ignoreErrors' }); await context.close(); };
  return { page, errors, close, arm: () => { armed = true; }, release,
    // Enter opens the sheet. On desktop the mouse rests in a corner: the paper hover lifts the tile under the pointer by 1 px, and that is no fault.
    open: async () => { if (!size.touch) await page.mouse.move(1, 1); await opener.focus(); await page.keyboard.press('Enter'); } };
}
/** Resolves two frames after the first frame that shows the sheet; the time of that first frame is __kdSweepOpen. */
const sheetShown = page => page.waitForFunction(sheet => { if (!globalThis.__kdSweepSheet(sheet)) return false; globalThis.__kdSweepOpen = performance.now(); return true; }, CARDS_SHEET, { polling: 'raf' })
  .then(() => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
/** Records the controls of the sheet in each frame, from the first frame that shows the sheet until all its pictures are complete and ten frames more, or for 20 s. */
const recordFrames = page => page.evaluate(sheet => new Promise(done => {
  const frames = []; let from = 0, after = -1;
  const tick = () => {
    const now = performance.now(), frame = globalThis.__kdSweepSheet(sheet);
    if (frame) {
      from ||= now; frames.push({ t: Math.round(now - from), complete: frame.complete, images: frame.images, held: frame.held, controls: frame.controls });
      if (after < 0 && frame.complete === frame.images) after = 0;
      if ((after >= 0 && ++after > 10) || now - from > 20000) { done(frames); return; }
    }
    requestAnimationFrame(tick);
  };
  tick();
}), CARDS_SHEET);
/** The largest move of one control edge in `frames` against the same control (by its key) in `end`. A control that `end` lacks counts as a move of Infinity. */
function worstMove(frames, end) {
  const ends = new Map(end.controls.map(c => [c.key, c.edges])); let worst = { move: 0, key: '', t: 0 };
  for (const frame of frames) for (const c of frame.controls) {
    const e = ends.get(c.key), move = e ? Math.max(...c.edges.map((edge, k) => Math.abs(edge - e[k]))) : Infinity;
    if (move > worst.move) worst = { move: Math.round(move * 10) / 10, key: c.key, t: frame.t ?? 0 };
  }
  return worst;
}
async function firstOpenPart(size) {
  // The loaded sheet: a context with no gate; all pictures of the sheet are loaded and decoded, and the sheet is at rest.
  const rest = await cardsTable(size);
  await rest.open();
  await rest.page.waitForFunction(sheet => { const images = [...document.querySelectorAll(`${sheet} img`)]; return images.length && images.every(img => img.complete && img.naturalWidth); }, CARDS_SHEET, { timeout: 30000 });
  await rest.page.evaluate(sheet => Promise.all([...document.querySelectorAll(`${sheet} img`)].map(img => img.decode().catch(() => 0))), CARDS_SHEET);
  assert.ok(await atRest(rest.page, CARDS_SHEET, '^Done$'), `${size.name} firstopen: the card choice sheet comes to rest`);
  const loaded = await rest.page.evaluate(sheet => globalThis.__kdSweepSheet(sheet), CARDS_SHEET);
  assert.ok(loaded.tiles.length >= 4 && loaded.tiles.every(tile => tile.loaded), `${size.name} firstopen: the loaded sheet shows its card tiles`);
  await shot(rest.page, `${size.name}-firstopen-rest`);
  assertNoErrors(rest.errors); await rest.close();
  const places = Object.fromEntries(loaded.tiles.map(tile => [tile.key, tile]));
  for (const fail of [[], ['vault']]) {
    const label = fail.length ? 'with the Hop picture lost' : 'with held pictures';
    // a. Frames: the gate holds the pictures until two frames after the first frame that shows the sheet.
    const table = await cardsTable(size, fail);
    table.arm();
    const frames = recordFrames(table.page);
    frames.catch(() => {});                                    // a throw before the await must show its own cause
    await table.open(); await sheetShown(table.page); table.release();
    const seen = await frames, first = seen[0], last = seen.at(-1), moved = worstMove(seen, last), off = worstMove([last], loaded), lines = [];
    if (!first.held) lines.push(`no row of the sheet waits for all its pictures at the first frame, so the case proves nothing`);
    if (last.complete !== last.images) lines.push(`${last.complete}/${last.images} pictures are complete after ${last.t} ms: the pictures do not finish within the recording, so the case proves nothing`);
    if (moved.move > 1) lines.push(`"${moved.key}" moves ${moved.move} px at ${moved.t} ms after the first frame`);
    if (off.move > 1) lines.push(`at the end "${off.key}" stands ${off.move} px from its place in the loaded sheet`);
    for (const line of lines) fault(`${size.name} firstopen ${label}: ${line} (${seen.length} frames, pictures at the first frame: ${first.complete}/${first.images}, rows with no picture: ${first.held})`);
    if (!lines.length) say(`ok ${size.name} firstopen ${label}: no control or picture moves more than 1 px from the first frame to the loaded sheet (largest ${moved.move} px), and each one ends at its loaded place (largest ${off.move} px; ${seen.length} frames in ${last.t} ms, pictures at the first frame: ${first.complete}/${first.images}, rows with no picture: ${first.held})`);
    assertNoErrors(table.errors); await table.close();
    // b. A press while the gate holds the pictures. The target is a card in or under the first row whose pictures all wait,
    // that shows at its final place: of these, the card with an edge farthest from its final box now (the last one when all
    // stand there). An edge, not the middle: in a short last row on desktop the middle of a tile can stay while its top and
    // bottom move. On the phone only four rows show; the table loads at most three pictures, so one of those rows waits.
    const next = await cardsTable(size, fail);
    next.arm();
    await next.open(); await sheetShown(next.page);
    const before = await next.page.evaluate(([sheet, places]) => {
      const now = globalThis.__kdSweepSheet(sheet), rows = now.rows;
      const short = rows.findIndex(row => row.every(tile => !tile.loaded)), away = tile => Math.max(...tile.edges.map((edge, k) => Math.abs(edge - places[tile.key].edges[k])));
      const target = short < 0 ? null : rows.slice(short).flat().filter(tile => places[tile.key]?.shows).reduce((best, tile) => !best || away(tile) >= away(best) ? tile : best, null);
      const key = target?.key ?? null, node = key && document.querySelector(`${sheet} [data-focus="${key}"]`), under = key && document.elementFromPoint(places[key].x, places[key].y);
      return { key, off: target ? Math.round(away(target) * 10) / 10 : null, clicks: globalThis.__kdSweepClicks.length, under: !!node && !!under && node.contains(under), complete: now.complete, images: now.images };
    }, [CARDS_SHEET, places]);
    const held = `pictures ${before.complete}/${before.images}`;
    if (!before.key || before.complete === before.images) {
      fault(`${size.name} firstopen ${label}: ${before.key ? 'no picture is held at the press' : 'no card that shows stands in or under a row that waits for all its pictures'} (${held}), so the press proves nothing`);
      assertNoErrors(next.errors); await next.close(); continue;
    }
    const place = places[before.key];
    await press(next.page, size, place.x, place.y);
    await next.page.waitForFunction(count => globalThis.__kdSweepClicks.length > count, before.clicks, { timeout: 1500 }).catch(() => {});
    const click = await next.page.evaluate(count => { const c = globalThis.__kdSweepClicks[count]; return c ? { ...c, ms: Math.round(c.at - globalThis.__kdSweepOpen) } : null; }, before.clicks);
    const hit = click?.focus === before.key, opened = hit && await next.page.locator(`${CARDS_SHEET} [data-focus="${before.key}"][aria-expanded="true"]`).waitFor({ timeout: 1500 }).then(() => true, () => false);
    next.release();
    // A tap can snap to a near control, so the control must also stand at its final place under the point at the press.
    if (!hit || !opened || !before.under || before.off > 1) fault(`${size.name} firstopen ${label}: a press at the final place of ${before.key} (click at ${click?.ms ?? '?'} ms, ${held}) went to ${click ? `"${click.name}"` : 'nothing'}, an edge of the card was ${before.off} px from its final box, under the point = ${before.under}, opened = ${opened}`);
    else say(`ok ${size.name} firstopen ${label}: a press at the final place of ${before.key} (click at ${click.ms} ms, ${held}) lands on it and opens it`);
    assertNoErrors(next.errors); await next.close();
  }
}

// ----- 8. The paused clock of Speed Play ------------------------------------------------------------------------------------
/**
 * Waits until the clock state `want` holds and no animation or transition runs on the clock, its text or an ancestor, then
 * reads the contrast of the caption and the digits: the computed text colour composed with each opacity of the text and
 * its ancestors, over their background colours. The read waits for the end of the fade, not for a fixed time. want:
 * 'first' (paused, before the first move), 'bot' (paused, the Bot's turn), 'running', 'gain' (the "+3" flash while the
 * clock is paused), 'after' (paused after End turn, when the flash is over and the Bot still plays). A watcher catches
 * the flash: a poll can come late. A read that cannot prove its point (no opaque ground, no visible text) rejects.
 */
const clockAt = (page, want) => page.evaluate(want => new Promise((resolve, reject) => {
  const clock = document.querySelector('.play-clock'), started = performance.now();
  if (!clock) return reject(new Error('the page shows no clock'));
  let seen = clock.dataset.gain === 'true';
  const watch = new MutationObserver(() => { if (clock.dataset.gain === 'true') seen = true; });
  watch.observe(clock, { attributes: true, attributeFilter: ['data-gain'] });
  const holds = () => {
    const { running, gain } = clock.dataset, state = document.querySelector('.play-game')?.dataset.state;
    if (document.querySelector('dialog[open]')) return false;
    if (want === 'gain') return running === 'false' && gain === 'true';
    if (want === 'running') return running === 'true' && !gain;
    if (want === 'after') return seen && running === 'false' && !gain && state === 'thinking';
    if (want === 'low-running') return running === 'true' && clock.dataset.low === 'true' && !gain;
    if (want === 'low-paused') return running === 'false' && clock.dataset.low === 'true' && state === 'thinking';
    return running === 'false' && !gain && (want === 'bot' ? state === 'thinking' : state === 'ready');
  };
  const rgba = value => { const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number); return [r, g, b, a]; };
  const lin = c => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  const light = ([r, g, b]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
  const mix = (under, over, alpha) => under.map((u, i) => u * (1 - alpha) + over[i] * alpha);
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const contrast = node => {
    const chain = []; for (let e = node; e; e = e.parentElement) chain.unshift(e);
    const style = getComputedStyle(node), box = node.getBoundingClientRect(), ink = rgba(style.color);
    if (style.visibility !== 'visible' || !box.width || !box.height || !node.textContent.trim()) throw new Error(`the clock text "${node.textContent}" does not show`);
    // The white start is no guess only when an ancestor paints an opaque ground.
    if (!chain.some(e => rgba(getComputedStyle(e).backgroundColor)[3] === 1)) throw new Error('no ancestor of the clock paints an opaque ground');
    // A normal-blend opacity group over a backdrop is mix(backdrop, its content painted on the backdrop, opacity).
    const paint = (i, under, text) => {
      if (i === chain.length) return text ? mix(under, ink, ink[3]) : under;
      const css = getComputedStyle(chain[i]), bg = rgba(css.backgroundColor);
      return mix(under, paint(i + 1, mix(under, bg, bg[3]), text), Number(css.opacity));
    };
    const a = paint(0, [255, 255, 255], true), b = paint(0, [255, 255, 255], false);
    return { text: node.textContent, ink: hex(a), ground: hex(b), ratio: Math.round((Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05) * 100) / 100 };
  };
  const ancestors = []; for (let e = clock.parentElement; e; e = e.parentElement) ancestors.push(e);
  const fades = () => [...clock.getAnimations({ subtree: true }), ...ancestors.flatMap(e => e.getAnimations())].filter(a => a.playState === 'running');
  const step = () => {
    if (performance.now() - started > 30000) { watch.disconnect(); return reject(new Error(`the clock state "${want}" does not come (${JSON.stringify({ ...clock.dataset, state: document.querySelector('.play-game')?.dataset.state, fades: fades().length })})`)); }
    if (!holds() || fades().length) return setTimeout(step, 16);
    watch.disconnect();
    const faceNode = clock.querySelector('.play-clock-time'), digits = getComputedStyle(faceNode);
    try { resolve({ ...clock.dataset, face: faceNode.textContent, waitedMs: Math.round(performance.now() - started), color: digits.color, weight: Number(digits.fontWeight), cap: contrast(clock.querySelector('.play-clock-cap')), time: contrast(faceNode) }); } catch (error) { reject(error); }
  };
  step();
}), want);
/** Move a fresh pawn one square on each turn, including after the low clock reload. */
async function clockMove(page, from) {
  for (const square of [from, from + 8]) { await page.locator(`.play-square[data-square="${square}"]`).click(); await page.waitForFunction(() => !globalThis.__kdPaperBoard.busy()); await page.waitForTimeout(150); }
}
async function clockPart(size) {
  const { context, page, errors } = await open(size, false, 'fast');
  const states = {};
  /** A read that does not come or cannot prove its point is a FAULT, never an ok. */
  const read = async (name, pending) => { try { states[name] = await pending; } catch (error) { fault(`${size.name} clock: the ${name} state gives no read: ${error.message.split('\n')[0]}`); } };
  /** End turn. The watches start before the press: the flash is short. */
  const endTurn = async (...wants) => {
    const reads = wants.map(want => clockAt(page, want)); reads.forEach(r => r.catch(() => {}));
    await page.locator('.play-turn').getByRole('button', { name: /End turn/ }).click();
    return reads;
  };
  await read('first', clockAt(page, 'first')); await shot(page, `${size.name}-clock-paused`);
  await clockMove(page, 12); const [bot] = await endTurn('bot'); await read('bot', bot); await ready(page);
  await read('running', clockAt(page, 'running')); await shot(page, `${size.name}-clock-running`);
  await clockMove(page, 11); const [gain, after] = await endTurn('gain', 'after'); await read('gain', gain); await read('after', after); await ready(page);
  const paused = ['first', 'bot', 'gain', 'after'].filter(name => states[name]);
  for (const name of paused) for (const part of ['cap', 'time']) {
    const { text, ratio, ink, ground } = states[name][part];
    if (ratio < 4.5) fault(`${size.name} clock: the paused clock (${name}) shows "${text}" at ${ratio}:1 (${ink} on ${ground}, running ${states[name].running}, gain ${states[name].gain ?? 'none'}, read after ${states[name].waitedMs} ms), under 4.5:1`);
    else say(`ok ${size.name} clock: the paused clock (${name}) shows "${text}" at ${ratio}:1 (read after ${states[name].waitedMs} ms)`);
  }
  // A paused clock stays quieter than the running clock: its digits never have more contrast.
  if (!states.running) fault(`${size.name} clock: no running read, so the paused digits have no reference`);
  else for (const name of paused) {
    const quiet = states[name].time.ratio, loud = states.running.time.ratio;
    if (quiet >= loud) fault(`${size.name} clock: the paused digits (${name}, ${quiet}:1) are not quieter than the running digits (${loud}:1)`);
    else say(`ok ${size.name} clock: the paused digits (${name}, ${quiet}:1) are quieter than the running digits (${loud}:1, read after ${states.running.waitedMs} ms)`);
  }
  const save = JSON.parse(await page.evaluate(() => localStorage.getItem('kingdown.save')) ?? 'null');
  assertNoErrors(errors); await context.close();
  if (!save?.clock?.started) fault(`${size.name} clock: the save after two turns has no started clock, so the low-time case cannot start: ${JSON.stringify(save?.clock)}`);
  else await lowClockPart(size, save);
}

/** The time of a clock face in ms: m:ss, or 0:ss.t under 10 s. */
const faceMs = face => { const [m, s] = face.split(':'); return Math.round((Number(m) * 60 + Number(s)) * 1000); };
const clockNow = page => page.evaluate(() => { const c = document.querySelector('.play-clock'); return { face: c.querySelector('.play-clock-time').textContent, running: c.dataset.running, low: c.dataset.low, at: performance.now() }; });
/** Fast 3+3: low time starts at 18 s. The seed gives about 3 s of play before it (a slow first read still sees the
 *  clock not low), and 10 s or more after it. */
const LOW_SEED_MS = 21_000, LOW_AT_END_TURN = 14_000;
/**
 * 8b. Low time, on the real clock: the save of part 8, with 21 s left, opens with Continue. On the player's turn the
 * clock runs down by the elapsed time and turns low. A move, then End turn at 14 s or less (so the +3 keeps it low): in
 * the Bot's turn the clock is paused and low, its digits keep 4.5:1, and they differ from the running low digits by
 * colour and weight. The paused face does not move for 1 s (a read under 300 ms, when the Bot ends first, faults). Each wait is for a state, never a fixed time.
 */
async function lowClockPart(size, save) {
  const name = `${size.name} low clock`;
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' });
  await context.addInitScript(save => {
    if (!localStorage.getItem('kd-sweep-low')) { localStorage.setItem('kingdown.save', save); localStorage.setItem('kingdown.solo-launch-seen', '1'); localStorage.setItem('kd-sweep-low', '1'); }
    sessionStorage.setItem('kingdown.title-seen', '1');
  }, JSON.stringify({ ...save, clock: { ...save.clock, leftMs: LOW_SEED_MS } }));
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const errors = trapErrors(page);
  await page.goto(new URL('next.html', env('PLAYABLE_URL')).href);
  await page.locator('.home-resume[data-saved="computer"]').click();
  await page.locator('.play-game').waitFor({ timeout: 120000 }); await ready(page);
  await page.waitForFunction(() => document.querySelector('.play-clock')?.dataset.running === 'true', null, { timeout: 10000 });
  const start = await clockNow(page);
  if (start.low === 'true') fault(`${name}: the clock is low at the first read (${start.face}), so the case cannot show the change`);
  await page.waitForFunction(() => document.querySelector('.play-clock')?.dataset.low === 'true', null, { timeout: 15000 });
  const low = await clockNow(page), elapsed = low.at - start.at, drop = faceMs(start.face) - faceMs(low.face);
  // A face rounds up to the second: it can trail the true time by up to 1 s at each read.
  if (drop < 1000 || drop > elapsed + 1100) fault(`${name}: in ${Math.round(elapsed)} ms of play the face goes ${start.face} to ${low.face} (${drop} ms)`);
  else say(`ok ${name}: the running clock goes ${start.face} to ${low.face} in ${Math.round(elapsed)} ms of real time and turns low`);
  const running = await clockAt(page, 'low-running').catch(error => { fault(`${name}: the running low state gives no read: ${error.message.split('\n')[0]}`); });
  await shot(page, `${size.name}-clock-low-running`);
  await clockMove(page, 10);
  await page.waitForFunction(at => { const c = document.querySelector('.play-clock'), [m, s] = c.querySelector('.play-clock-time').textContent.split(':'); return (Number(m) * 60 + Number(s)) * 1000 <= at; }, LOW_AT_END_TURN, { timeout: 15000 });
  const reads = [clockAt(page, 'low-paused')]; reads[0].catch(() => {});
  await page.locator('.play-turn').getByRole('button', { name: /End turn/ }).click();
  const paused = await reads[0].catch(error => { fault(`${name}: the paused low state gives no read: ${error.message.split('\n')[0]}`); });
  await shot(page, `${size.name}-clock-low-paused`);
  const still = await page.evaluate(seed => new Promise(resolve => {
    const c = document.querySelector('.play-clock'), face = () => c.querySelector('.play-clock-time').textContent, first = seed ?? face(), at = performance.now();
    const step = () => { const ms = performance.now() - at; if (c.dataset.running !== 'false' || ms >= 1000) return resolve({ first, last: face(), ms: Math.round(ms) }); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), paused?.face ?? null);
  if (still.ms < 300) fault(`${name}: the Bot's turn ended ${still.ms} ms after the paused read, so the still face proves nothing`);
  else if (still.first !== still.last) fault(`${name}: the paused face moves from ${still.first} to ${still.last} in ${still.ms} ms`);
  else say(`ok ${name}: the paused face stays at ${still.first} for ${still.ms} ms`);
  if (running && paused) {
    for (const part of ['cap', 'time']) {
      const { text, ratio, ink, ground } = paused[part];
      if (ratio < 4.5) fault(`${name}: the paused low clock shows "${text}" at ${ratio}:1 (${ink} on ${ground}), under 4.5:1`);
      else say(`ok ${name}: the paused low clock shows "${text}" at ${ratio}:1`);
    }
    if (paused.color === running.color || paused.weight >= running.weight) fault(`${name}: the paused low digits (${paused.color}, ${paused.weight}) do not differ from the running low digits (${running.color}, ${running.weight}) by colour and weight`);
    else say(`ok ${name}: the paused low digits (${paused.color}, weight ${paused.weight}) differ from the running low digits (${running.color}, weight ${running.weight})`);
  }
  await ready(page);
  assertNoErrors(errors); await context.close();
}

// ----- 9. History after Collapse and a second open --------------------------------------------------------------------------
/** Backlog fault: an open History makes the screen a scroll container. A kept scroll moved the list up over End turn and
 *  the hand at the second open, and so did a resize while the screen was scrolled. The fault needs a screen that scrolls,
 *  so only the small phone (320x568) can show it; at desktop and phone 390x844 the scroll cases prove nothing. */
async function historyPart(size) {
  const { context, page, errors } = await open(size, true), name = `${size.name} history`;
  await oneTurnThenHistory(page, size);
  const first = await historyView(page);
  await shot(page, `${size.name}-history-first`);
  if (first.missing) { fault(`${name}: at the first open there is no ${first.missing.join(', ')}, so the part proves nothing`); await context.close(); return; }
  if (!first.fits || first.list[1] - first.list[0] < 132 || first.covered.length) fault(`${name}: History or turn controls clipped: ${JSON.stringify(first)}`);
  else say(`ok ${name}: the list fits ${first.rail ? 'in the rail' : 'below End turn'} (${first.list.join(' to ')} of ${first.height}, scroll ${first.scroll} px). Clear controls: ${first.controls}, 5 points each.`);
  if (size.only && !first.overflow) fault(`${name}: the screen does not scroll at the first open, so this size proves nothing`);
  if (first.rail && first.overflow) fault(`${name}: the page scrolls behind the side panel`);
  const vacuous = first.overflow ? '' : '; this proves nothing at this size: the screen does not scroll';
  // a. A scroll, Collapse and a second open give the first open again.
  const scrolled = await scrollScreen(page, size, 'before Collapse', first.overflow);
  await collapseAndOpen(page, size);
  const again = await historyView(page), moved = historyMoved(first, again);
  await shot(page, `${size.name}-history-again`);
  if (moved.length || again.covered.length || !again.fits) fault(`${name}: after a scroll of ${scrolled} px, Collapse and a second open the list is not as at the first open (${moved.join(', ') || 'same boxes'}${again.covered?.length ? `; ${again.covered.join('; ')}` : ''}): ${JSON.stringify({ first, again })}`);
  else if (scrolled !== null) say(`ok ${name}: after a scroll of ${scrolled} px, Collapse and a second open the list stands as at the first open, clear of the turn controls${vacuous}`);
  // b. From a new open with no scroll: a scroll, then a resize (a rotation, a browser bar). The list keeps its place.
  await collapseAndOpen(page, size);
  const start = await historyView(page), off = historyMoved(first, start);
  if (off.length) fault(`${name}: a new open is not as the first open (${off.join(', ')}), so the resize case cannot start: ${JSON.stringify(start)}`);
  else {
    const before = await scrollScreen(page, size, 'before the resize', first.overflow);
    await page.evaluate(() => window.dispatchEvent(new Event('resize'))); await settle(page);
    const resized = await historyView(page);
    await shot(page, `${size.name}-history-resize`);
    if (resized.missing || resized.place !== first.place || !resized.fits || resized.covered.length) fault(`${name}: after a scroll of ${before} px and a resize the list leaves its place (${first.place} to ${resized.place}) or clips a control: ${JSON.stringify(resized)}`);
    else if (before !== null) say(`ok ${name}: after a scroll of ${before} px and a resize the list keeps its place (${resized.place}) clear of the turn controls${vacuous}`);
  }
  if (size.touch) {
    await page.setViewportSize({ width: size.height, height: size.width });
    await page.locator('.play-game[data-layout="wide"]').waitFor(); await settle(page);
    const landscape = await historyView(page);
    if (!landscape.rail || !landscape.fits || landscape.covered.length) fault(`${name}: landscape clips History: ${JSON.stringify(landscape)}`);
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.locator('.play-game[data-layout="portrait"]').waitFor(); await settle(page);
    const back = await historyView(page);
    if (!back.fits || back.covered.length || historyMoved(first, back).length) fault(`${name}: returning to portrait clips History: ${JSON.stringify(back)}`);
  }
  assertNoErrors(errors); await context.close();
}

// A narrow rail used to give Guide two full buttons and wrap the primary action.
async function actionsPart(size, speed) {
  const { context, page, errors } = await open(size, false, speed);
  for (const [width, height] of size.touch ? [[size.width, size.height]] : [[1211, 908], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(() => {
      const end = document.querySelector('.play-turn-buttons [data-turn-state]');
      const lines = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map(rect => rect.top)).size;
      };
      return { end: end.offsetWidth, guide: document.querySelector('.play-book').offsetWidth,
        label: lines(end.querySelector('[data-button-label]')), king: lines(document.querySelector('.play-opponent-name')) };
    });
    if (result.end < result.guide || result.label !== 1 || result.king !== 1) fault(`${width}×${height} turn controls (${speed ?? 'no clock'}): ${JSON.stringify(result)}`);
  }
  if (size.touch && !speed) {
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    for (const [width, height] of [[size.width, size.height], [size.height, size.width]]) {
      await page.setViewportSize({ width, height });
      await page.locator(`.play-game[data-layout="${width > height ? 'wide' : 'portrait'}"]`).waitFor();
      const fits = await page.locator('.piece-finder button span').evaluateAll(labels => labels.length >= 2 && labels.every(label => {
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect(), target = label.closest('button').getBoundingClientRect();
        return text.width > 0 && text.left >= target.left - 1 && text.right <= target.right + 1;
      }));
      if (!fits) fault(`${width}×${height}: at 150% the first army's names must fit inside their own buttons`);
      const clear = await page.locator('.play-opponent-name').evaluate(name => {
        const range = document.createRange(); range.selectNodeContents(name);
        const seat = document.querySelector('.rival-seat'); // Its clear border holds only smoke.
        return range.getBoundingClientRect().right <= seat.getBoundingClientRect().left + seat.clientLeft;
      });
      if (!clear) fault(`${width}×${height}: at 150% the king's name crosses his portrait`);
    }
  }
  assertNoErrors(errors); await context.close();
}

let ran = 0;
try {
  for (const size of sizes) {
    const runs = part => { const yes = parts.includes(part) && (size.only ? size.only.includes(part) : true); if (yes) ran += 1; return yes; };
    if (runs('resign')) await resignPart(size);
    if (runs('pick')) await pickPart(size);
    if (runs('offer')) await offerPart(size);
    if (runs('flows')) await flowsPart(size);
    if (runs('sheets')) await sheetsPart(size);
    if (runs('coords')) await coordsPart(size);
    if (runs('firstopen')) await firstOpenPart(size);
    if (runs('clock')) await clockPart(size);
    if (runs('history')) await historyPart(size);
    if (runs('actions')) for (const speed of [undefined, 'fast']) await actionsPart(size, speed);
  }
} finally { await browser.close(); }
assert.equal(faults.length, 0, `${faults.length} fault(s):\n  ${faults.join('\n  ')}`);
// A selection that runs no part proves nothing: small-phone runs only History, the late ways case and the turn controls.
assert.ok(ran > 0, `no part ran for UI_SWEEP_PARTS=${parts} at UI_SWEEP_SIZES=${sizes.map(s => s.name)}`);
if (process.env.UI_SWEEP_PARTS || process.env.UI_SWEEP_SIZES) say(`ok ui-sweep: the selected parts hold (${ran} runs: ${parts} at ${sizes.map(s => s.name)})`);
else say('ok ui-sweep: the Resign confirm, the board picks, the result-card offer, the repaired flows, the sheet presses, the Coordinates switch, the first open of the card choice, the paused clock, the low clock and the History list hold');
