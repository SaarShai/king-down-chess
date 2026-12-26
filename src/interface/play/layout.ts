// The viewport and setup set the board position. A turn never changes it.
export type Setup = 'pieces' | 'powers' | 'cards' | 'both';
export type Form = 'tall' | 'compact' | 'wide';
export interface GameLayout {
  kind: 'stack' | 'rail';
  form: Form;
  W: number; H: number;
  board: number; gap: number; col: number;
  opp: number; reader: number; own: number; fin: number;
  railTop: number; railH: number;
  boardX: number; boardY: number;
  readerY: number; handY: number; actionY: number;
  /** The table of a match: a place for each part. A puzzle has none. */
  table?: Table;
}
export interface Box { x: number; y: number; w: number; h: number }
/** The two sides of a match (the owner's choice, 25 December): the rival's things above the board, yours below it or beside it.
 *  Above: face, name, cards (his hand), medal (his power), menu, and under them foe (his scroll).
 *  Below: bust (your king on the edge of the wood), clock, power, log (your scroll), hand, and the foot that says what to do: wait,
 *  or undo and end when a move waits. A press on a scroll opens the moves in `list`, over your scroll and your cards.
 *  `top`: where the wood begins. `shut`: the height of your scroll. `open`: the height of the list. `row`: one line of it.
 *  `first`: the place of a longer text without cards, your scroll and the foot. `paper`: the goal of a puzzle.
 *  `pile`: your folded cards, at the left end of `hand` while a piece is chosen. Nothing else moves.
 *  After the end `verdict` hangs over the board, where the rival's things were: who won, and why. `after`: what you can do with this match, on the paper of your scroll, or at the place of your cards.
 *  `stands` (the moves are always in view) and `guide` (a round button for the Guide) have no place in this table any more. */
export interface Table { top: number; open: number; stands: boolean; shut: number; row: number;
  menu: Box; name: Box; medal: Box; cards: Box; face: Box; foe: Box; bust: Box; clock: Box; power: Box; guide: Box; log: Box; hand: Box; wait: Box; undo: Box; end: Box; first: Box; list: Box; paper: Box; pile: Box; verdict: Box; after: Box }

/** The page gutter round a phone board (W <= 500) in the papercraft slim-lip build (BoardFit.ts 2); build 1 keeps 16 / 8. */
const PHONE_EDGE = 4;

const hasCards = (setup: Setup) => setup === 'cards' || setup === 'both';
const hasPowers = (setup: Setup) => setup === 'powers' || setup === 'both';
const box = (x: number, y: number, w: number, h: number): Box => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
const none = box(0, 0, 0, 0);
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** What a look draws in the box of the board, as parts of the box: the first row of squares, the last one, its letters, and the inner
 *  edge of the frame below. `whole`: the width with the frame. Paper and Pixel draw a board that lies in perspective, Painted a flat one. */
const SLIM = { top: .063, squares: .872, letters: .911, edge: .9, whole: 1 }, FULL = { top: .0985, squares: .851, letters: .887, edge: .8945, whole: 1.034 }, FLAT = { top: 0, squares: 1, letters: 1, edge: 1, whole: 1 };

/** The board of 25 December (fb0ded6b3). The owner's fixed rule: nothing may ever make it smaller (board-floor.test.ts). */
function floorStack(W: number, H: number, cards: boolean, fit: number): number {
  const broad = W >= 576, low = H < 760 && !broad || H < 700, full = Math.min(868, W - (W > 500 ? Math.round(W * (1 - .933)) : fit === 2 ? PHONE_EDGE : low && W <= 375 ? 8 : 16));
  return Math.max(8, Math.min(full, H - (broad ? (low ? 243 : 319) - Math.round(full * .078) : (low ? 199 : 358) + (cards ? low ? 83 : 104 : 0))));
}
const floorRail = (W: number, H: number) => H < 640 ? Math.max(8, Math.min(704, H - 16, W - 278)) : Math.min(868, H - 72, W - (W >= 1130 ? 60 : 40) - clamp(Math.round(W * .3), 320, 420) - 64);

/** Heights in px, from the top: his row, his scroll, the air over the board, the wood before your scroll, your scroll, the cards, the foot, each gap, the edge of the window. */
type Bands = [head: number, last: number, crown: number, lead: number, plate: number, hand: number, act: number, gap: number, foot: number];
const BROAD: Bands[] = [[38, 32, 20, 4, 54, 60, 44, 3, 4], [38, 32, 22, 4, 56, 66, 44, 3, 4], [44, 40, 33, 5, 76, 100, 50, 6, 8], [58, 50, 38, 8, 88, 128, 58, 10, 14]];
const PHONE: Bands[] = [[38, 32, 14, 6, 56, 56, 44, 3, 3], [44, 38, 17, 38, 70, 76, 48, 5, 6], [62, 48, 22, 64, 84, 112, 56, 8, 12]];
const height = (bands: Bands) => 2 + bands.reduce((a, b) => a + b) + bands[7]; // two gaps: before the cards and after them
/** The largest bands that fit into `room`. */
function bandsFor(steps: Bands[], room: number): Bands {
  const above = steps.findIndex(step => height(step) > room);
  if (above <= 0) return above ? steps.at(-1)! : steps[0];
  const low = steps[above - 1], high = steps[above], part = (room - height(low)) / (height(high) - height(low));
  return low.map((n, i) => n + (high[i] - n) * part) as Bands;
}

interface Row { x: number; w: number; /** The top of the row and its height. */ y: number; h: number }
/** His row: his king, his name, his cards, his power and Menu at the right end. Beside the board the cards and the power stand under the name. In a narrow low row the name counts more than the king. */
function rivalRow({ x, w, y, h }: Row, nameX: number, setup: Setup, faceH: number) {
  const power = hasPowers(setup), cards = hasCards(setup), top = Math.max(0, y + (h - 44) / 2), menuX = x + w - 44, end = menuX - (cards && power ? 100 : cards || power ? 50 : 0);
  const row = { menu: box(menuX, top, 44, 44), medal: power ? box(menuX - 50, top, 44, 44) : none, cards: cards ? box(end, top, 44, 44) : none, name: box(nameX, top, end - nameX - 8, 44), face: box(x, y, 112, faceH) };
  if (h >= 76 && (cards || power)) return { ...row, name: box(nameX, y, menuX - nameX - 8, 32), medal: power ? box(nameX, y + h - 44, 44, 44) : none, cards: cards ? box(nameX + (power ? 50 : 0), y + h - 44, 44, 44) : none };
  return row.name.w < 66 ? { ...row, name: box(x, top, end - x - 8, 44), face: none } : row;
}
/** The foot: words over its whole width, or Undo beside End turn. `line` more height at its top, for one more line of words. */
function finishBoxes({ x, w, y, h }: Row, line: number) {
  const side = Math.min(136, w * .34);
  return { wait: box(x, y, w, h + line), undo: box(x, y + line, side, h), end: box(x + side + 8, y + line, w - side - 8, h) };
}
const pileBox = (hand: Box): Box => ({ ...hand, w: Math.min(160, hand.w) });
/** The plates of the result: the place of your cards, or your scroll when you have none. */
function afterBox({ log, hand, wait }: { log: Box; hand: Box; wait: Box }): Box {
  const h = Math.min(84, hand.h || log.h);
  return hand.h ? box(wait.x, hand.y + Math.floor((hand.h - h) / 2), wait.w, h) : box(log.x, log.y, wait.x + wait.w - log.x, h);
}
/** The goal of a puzzle has your scroll, and without cards the wood down to the foot. */
function paperBox(log: Box, hand: Box, power: Box, top: number, bottom: number, x: number, w: number): Box {
  if (hand.h) return log;
  const y = Math.max(top + 6, power.y + power.h + 4, bottom - 172);
  return bottom - y > log.h ? box(x, y, w, bottom - y) : log;
}

/** A match in an upright window. The board takes the width, and both sides share what is left. */
function matchStack(W: number, H: number, setup: Setup, fit: number, more: number, timed: boolean, theirs: Setup): GameLayout {
  const cards = hasCards(setup), power = hasPowers(setup), broad = W >= 576, steps = broad ? BROAD : PHONE, drawn = fit === 1 ? FLAT : W <= 500 ? SLIM : FULL, span = drawn.edge - drawn.top;
  const board = Math.max(floorStack(W, H, cards, fit), Math.min(W <= 500 ? W - (fit === 2 ? PHONE_EDGE : 8) : W * .967, 940, (H - height(steps[0])) / span));
  const least = height(steps[0]) - (cards ? 0 : steps[0][3] + steps[0][5] + steps[0][7]), line = clamp(H - span * board - least, 0, more), room = H - span * board - line;
  // In a very low window even the smallest bands are too high: then all but the foot shrink, never the board.
  const bands = room < least ? steps[0].map((n, i) => i === 6 ? n : n * Math.max(0, room - 46) / (least - 46)) as Bands : bandsFor(steps, room);
  let [head, last, crown, lead, plate, hand, act, gap] = bands, spare = room - height(bands);
  if (!cards) { // The place of the cards goes to your scroll, the foot and your king. The sky takes what is left.
    const free = Math.max(0, spare + lead + hand + gap), grow = Math.min(12, free * .1);
    plate += grow; act += grow / 2; hand = 0; lead = Math.min(free - grow * 1.5, broad ? 84 : 66); spare = free - grow * 1.5 - lead;
  }
  const air = spare * .55, sky = 2 + air * .35, boardY = 2 + air + head + last + crown - drawn.top * board, squares = boardY + drawn.squares * board, top = boardY + drawn.edge * board + spare - air;
  const width = Math.min(W, 760), pad = broad ? 12 : lead < 30 ? 6 : 10, x = (W - width) / 2 + pad, w = width - 2 * pad;
  const logY = top + lead, handY = logY + plate + gap, waitY = handY + (hand ? hand + gap : 0);
  // Little wood over your scroll: on a tablet your king, clock and power stand beside it. On a phone your king goes and the power has only its disc.
  const beside = broad && lead < 60, tight = !beside && logY - squares < 48, left = beside ? 116 : 0;
  // The disc of the power never lies on the letters of the board: without the room it stands at the end of your scroll.
  const aside = power && !beside && logY - 48 < boardY + drawn.letters * board, disc = aside ? 52 : 0;
  // No wood for the clock over your scroll: it stands at its right end.
  const inline = tight && timed && logY - 25 < squares + 2, right = beside && (power || timed) ? 146 : disc + (inline ? 92 : 0);
  const bustY = Math.max(boardY + drawn.letters * board, beside ? logY + plate - 108 : logY - 104), bustH = logY + (beside ? plate : 8) - bustY, listY = Math.min(logY, Math.max(squares + Math.max(6, (drawn.letters - drawn.squares) * board + 2), waitY - gap - 230));
  const log = box(x + left, logY, w - left - right, plate), end = finishBoxes({ x, w, y: waitY, h: act }, line), round = aside || tight || beside && timed && plate < 78;
  // The power is as high as a finger needs. In the lowest windows it gives up height, so it lies neither on the squares nor on the cards.
  const powerY = Math.max(squares + 2, round || beside && !timed ? logY + (plate - 46) / 2 : beside ? logY + plate - 46 : logY - 48), powerH = Math.min(46, (hand ? handY : waitY) - powerY);
  const mine = { log, hand: hand ? box(x, handY, w, hand) : none, ...end, bust: bustH < 38 ? none : box(x, bustY, 112, bustH),
    power: !power ? none : round ? box(x + w - 46, powerY, 46, powerH) : box(x + w - 140, powerY, 140, powerH),
    clock: beside ? box(x + w - 140, logY + (power && !round ? 0 : (plate - 28) / 2), 84, 28)
      : tight ? box(x + w - disc - 88, inline ? logY + (plate - 23) / 2 : logY - 25, 84, 23) : box(Math.min(x + 118, x + w - (power ? 230 : 0)), logY - 38, 84, 28) };
  // His row is as high as a finger needs. His scroll begins under it, and without room for both it shares the row with his name.
  const rival = rivalRow({ x, w, y: sky, h: head }, x + (broad ? 116 : head > 54 ? 90 : 86), theirs, head + (broad ? last : 0) + 2), low = Math.max(sky + head, rival.menu.y + 43), rest = sky + head + last - low, half = Math.round(rival.name.w * .4);
  const line2 = broad && rest < 20 ? { name: { ...rival.name, w: half - 8 }, foe: { ...rival.name, x: rival.name.x + half, w: rival.name.w - half } } : { foe: box(broad ? x + 112 : x, low, broad ? w - 112 : w, rest) };
  const table: Table = { top: Math.round(Math.max(top, boardY + drawn.letters * board + 1)), stands: false, guide: none, row: broad ? 30 : 28, shut: log.h, open: Math.round(waitY - gap - listY),
    ...rival, ...line2, ...mine, after: afterBox(mine), verdict: box(x, 4, w, air + head + last - 4), pile: pileBox(mine.hand), list: box(x, listY, w, waitY - gap - listY), first: box(log.x + 6, log.y, log.w - 12, waitY + line + act - log.y), paper: paperBox(log, mine.hand, mine.power, top, waitY - gap, x, w) };
  return { kind: 'stack', form: tight || H < 760 && !broad || H < 700 ? 'compact' : 'tall', W, H, board, col: w, gap: 0, opp: head, reader: end.wait.h, own: hand || 44, fin: act, railTop: sky, railH: H,
    boardX: (W - board) / 2, boardY, readerY: waitY, handY: hand ? handY : waitY, actionY: end.end.y, table };
}

/** The same two sides beside the board, which has the whole height of the window. */
function matchRail(W: number, H: number, setup: Setup, fit: number, line: number, timed: boolean, theirs: Setup): GameLayout {
  const cards = hasCards(setup), power = hasPowers(setup), tall = H >= 640, drawn = fit === 1 ? FLAT : FULL, edge = tall ? 44 : 10;
  const board = Math.max(floorRail(W, H), Math.min(tall ? 940 : 700, fit === 1 ? (H - 4) / 1.035 : H * (tall ? .97 : 1.07), (W - (tall ? 320 : 244) - edge) / drawn.whole));
  const side = Math.min(420, W - drawn.whole * board - edge), start = (W - drawn.whole * board - edge / 2 - side) / 2, pad = tall ? 18 : 4, x = start + drawn.whole * board + edge / 2 + pad, w = side - 2 * pad;
  const boardX = start + (drawn.whole - 1) / 2 * board, boardY = fit === 1 ? Math.min(H - board - 4, (H - .965 * board) / 2) /* heads rise over a flat board */ : Math.max(tall ? H * .016 : 4 - .0625 * board, (H - .94 * board) / 2);
  const sky = tall ? 18 : 4, head = tall ? 78 : 42, last = tall ? 58 : 38, foot = tall ? 38 : 8, gap = tall ? 10 : 6, act = tall ? 60 : clamp(H * .12, 44, 58), hand = !cards ? 0 : tall ? 124 : clamp(H * .21, 74, 122);
  const under = sky + head + last, waitY = H - foot - act - line, below = waitY - gap - (hand ? hand + gap : 0), plate = Math.min(tall ? 92 : clamp(H * .17, 62, 88), below - under - 4), logY = below - plate;
  const tight = logY - 48 < under + 2, right = tight && power ? 52 : 0, top = tall ? logY - 74 : 0, bustY = Math.max(logY - 104, under + 2), bustH = logY + 8 - bustY;
  // The moves open between his scroll and your king, or in a lower window over your scroll and your cards.
  const over = logY - 112 - under < 190, listY = over ? Math.min(logY, Math.max(waitY - gap - 250, under + 6)) : under + 8, listEnd = over ? waitY - gap : logY - 112;
  const log = box(x, logY, w - right, plate), end = finishBoxes({ x, w, y: waitY, h: act }, line);
  const mine = { log, hand: hand ? box(x, logY + plate + gap, w, hand) : none, ...end, bust: bustH < 38 ? none : box(x, bustY, 112, bustH),
    power: !power ? none : tight ? box(x + w - 46, logY + (plate - 46) / 2, 46, 46) : box(x + w - 140, logY - 48, 140, 46), clock: tight ? box(x + w - right - 88, logY - 12, 84, 23) : box(Math.min(x + 118, x + w - (power ? 230 : 0)), logY - 38, 84, 28) };
  const table: Table = { top: Math.round(top), stands: false, guide: none, row: tall ? 32 : 27, shut: log.h, open: Math.round(listEnd - listY),
    ...rivalRow({ x, w, y: sky, h: head }, x + (tall && w >= 330 ? 100 : tall ? 94 : 86), theirs, head + 2), foe: box(x, sky + head, w, last),
    ...mine, after: afterBox(mine), verdict: box(x, sky, w, Math.min(180, logY - (tall ? 112 : 6) - sky)), pile: pileBox(mine.hand), list: box(x, listY, w, listEnd - listY), first: box(log.x + 6, log.y, log.w - 12, waitY + line + act - log.y), paper: paperBox(log, mine.hand, mine.power, Math.max(top, under), waitY - gap, x, w) };
  return { kind: 'rail', form: tall ? 'wide' : 'compact', W, H, board, col: w, gap: x - boardX - board, opp: head, reader: end.wait.h, own: hand || 44, fin: act, railTop: 0, railH: H,
    boardX, boardY, readerY: waitY, handY: hand ? logY + plate + gap : waitY, actionY: end.end.y, table };
}

/** `line`: one more row at the top of the reader (the guest keep line, docs/specs/guest-friend-links). The spare space pays first.
 *  `timed`: you have a clock. `theirs`: what the rival has, when a puzzle gives you less. */
export function gameLayout(W: number, H: number, setup: Setup, fit = 1, line = 0, hasHistory = true, puzzle = false, timed = false, theirs = setup): GameLayout {
  if (!puzzle) return (W < H * 1.25 ? matchStack : matchRail)(W, H, setup, fit, line, timed, theirs);
  if (W < H * 1.25) {
    const compact = H < 760, form = compact ? 'compact' : 'tall';
    const tight = W <= 340 && H <= 600;
    const scale = compact ? 1 : Math.min(1.2, Math.max(1, Math.min(W / 390, H / 844)));
    const opp = compact ? 48 : 60, reader = (compact ? 60 : 76) + line, fin = compact ? 48 : 56;
    const { own: handSpace, bottom, toBoard, toActions } = tight
      ? { own: 84, bottom: 4, toBoard: 3, toActions: 6 }
      : compact ? { own: 90, bottom: 6, toBoard: 17, toActions: 8 }
      : { own: Math.round(110 * scale), bottom: 16, toBoard: 20, toActions: 14 };
    // In a short puzzle without cards, the player's name is the only thing in this row.
    // The turn summary still has its full 44px. No move changes the board's position.
    const own = puzzle && compact && setup === 'pieces' ? 44 : handSpace;
    const top = compact ? 2 : 6, toReader = compact ? 6 : 12, toHand = compact ? 3 : 18;
    const fixed = top + opp + toBoard + toReader + reader + toHand + own + toActions + fin + bottom;
    const edge = W <= 500 && fit === 2 ? PHONE_EDGE : compact && W <= 375 ? 8 : 16;
    const board = Math.max(8, Math.min(W - edge, 868, H - fixed));
    const spare = Math.max(0, H - fixed - board);
    const railTop = top + Math.round(spare / 2), boardY = railTop + opp + toBoard;
    const actionY = H - bottom - fin;
    const col = W <= 340 ? W - 16 : Math.min(W - 24, 688, Math.max(0, board - 16));
    return { kind: 'stack', form, W, H, board, col, gap: 0, opp, reader, own, fin, railTop, railH: H,
      boardX: (W - board) / 2, boardY, readerY: boardY + board + toReader + (W <= 500 && (compact || hasHistory) ? Math.floor(spare / 2) : 0),
      handY: actionY - toActions - own, actionY };
  }
  // A wide board and its controls share a vertical centre. Keep every control fixed as the history grows.
  if (H >= 640) {
    const gap = W >= 1130 ? 60 : 40, opp = 64, reader = 82 + line, own = 126, fin = 58;
    const space = Math.min(420, Math.max(320, Math.round(W * .30)));
    const board = Math.min(868, H - 72, W - gap - space - 64);
    const col = Math.min(420, W - board - gap - 64);
    const railH = Math.max(452 + line, Math.min(526, Math.round(board * .67)));
    const boardX = Math.round((W - board - gap - col) / 2), boardY = (H - board) / 2;
    const railTop = Math.round((H - railH) / 2);
    const readerY = railTop + opp + 28;
    const actionY = railTop + railH - fin - 44;
    return { kind: 'rail', form: 'wide', W, H, board, col, gap, opp, reader, own, fin,
      railTop, railH, boardX, boardY, readerY, handY: actionY - own - 16, actionY };
  }
  const opp = 48, reader = 60 + line, own = 90, fin = 48, gap = 22;
  const board = Math.max(8, Math.min(704, H - 16, W - gap - 256));
  const edge = W < 640 ? 8 : 16;
  const col = Math.min(380, W - board - gap - edge * 2);
  const free = W - board - gap - col, boardX = Math.max(edge, Math.round(free / 2));
  const boardY = Math.max(12, Math.floor((H - board) / 2));
  const readerY = boardY + opp + 10;
  const handY = boardY + board - fin - 10 - own;
  const actionY = boardY + board - fin;
  return { kind: 'rail', form: 'compact', W, H, board, col, gap, opp, reader, own, fin,
    railTop: boardY, railH: board, boardX, boardY, readerY, handY, actionY };
}

/** A panel's top and height in the game box: below its control when 220 px fit above the floor, else above it. */
export function panelBox(floor: number, top: number, bottom: number) {
  const below = floor - bottom >= 220, at = below ? Math.max(4, bottom) : Math.max(4, top - 380);
  return { top: at, height: Math.max(88, (below ? floor - 8 : top) - at) };
}
