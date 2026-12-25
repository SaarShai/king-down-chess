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
/** The two sides of a match (the owner's choice, 25 December): the rival's things above the board, yours below it.
 *  Above: menu, name (his medal and his name), cards (his hand), face, foe (his last move).
 *  Below: bust, power, guide, log (your last move; `open` is its height when it is rolled out), hand, and the place that says
 *  what to do: wait, or undo and end when a move waits. `stands`: no hand needs the room, so the log stands open; `shut` is the
 *  height of the scroll with one line. */
export interface Table { top: number; open: number; stands: boolean; shut: number; row: number;
  menu: Box; name: Box; cards: Box; face: Box; foe: Box; bust: Box; power: Box; guide: Box; log: Box; hand: Box; wait: Box; undo: Box; end: Box; first: Box }

/** The page gutter round a phone board (W <= 500) in the papercraft slim-lip build (BoardFit.ts 2); build 1 keeps 16 / 8. */
const PHONE_EDGE = 4;

const hasCards = (setup: Setup) => setup === 'cards' || setup === 'both';
const box = (x: number, y: number, w: number, h: number): Box => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
const none = box(0, 0, 0, 0);
/** Undo beside End turn, or above it. */
function finishBoxes(x: number, y: number, w: number, h: number) {
  const wait = box(x, y, w, h);
  if (h >= 100) return { wait, undo: box(x, y, w, 44), end: box(x, y + 50, w, Math.min(60, h - 50)) };
  const side = Math.min(110, Math.max(88, w * .26));
  return { wait, undo: box(x, y, side, h), end: box(x + side + 8, y, w - side - 8, h) };
}

type Mine = Pick<Table, 'bust' | 'power' | 'guide' | 'log' | 'hand' | 'wait' | 'undo' | 'end'>;
/** The first words of a match without cards: over the empty log, and on a small screen under the discs of your power and the Guide. */
function firstWords({ log, wait, power }: Mine, small: boolean): { first: Box } {
  const y = small && power.h ? power.y + 44 : log.y;
  return { first: box(log.x + 6, y, wait.x + wait.w - log.x - 12, wait.y + wait.h - y) };
}

/** The part of a window's width that the squares may take: the drawn stone edge is wider than they are. */
const DRAWN = .933;
/** A match in an upright window. Both sides are as high as their parts, the board takes the rest, and the sky takes what the board cannot use. */
function matchStack(W: number, H: number, setup: Setup, fit: number, line: number): GameLayout {
  const cards = hasCards(setup), broad = W >= 576, compact = H < 760 && !broad || H < 700, foot = compact ? 6 : broad ? 14 : 8, x = compact ? 8 : broad ? 16 : 12, w = Math.min(W - 2 * x, 900), left = (W - w) / 2;
  const edge = W <= 500 && fit === 2 ? PHONE_EDGE : W <= 500 ? compact && W <= 375 ? 8 : 16 : Math.round(W * (1 - DRAWN));
  // above: his row, his scroll. below: your row, your scroll, the hand, the place that says what to do
  const shut = compact ? 38 : 52, head = compact ? 46 : broad ? 54 : 74, over = broad ? -12 : compact ? 14 : 34, drop = broad ? -Math.round(Math.min(W - edge, 868) * .078) : compact ? -9 : 12;
  // On a phone the wood takes at most a third of the height, so that the board keeps the whole width.
  const lead = compact ? 4 : broad ? 40 : 56, gap = compact ? 5 : 8;
  const handMin = compact ? 78 : broad ? 109 : 96, nextMin = compact ? 48 : 52;
  const beam = compact ? 9 : broad ? 2 : 10, table = lead + shut + gap + (broad ? 109 : (cards ? handMin + gap : 0) + nextMin) + foot + line;
  const above = head + shut + over, board = Math.max(8, Math.min(W - edge, 868, H - above - drop - beam - table));
  let spare = Math.max(0, H - above - board - drop - beam - table);
  // Without cards the log stands open where the hand would be: at least two rows. The sky takes the rest of the room.
  const row = compact ? 27 : broad ? 29 : 32, room = cards ? 0 : broad ? gap + 109 : Math.min(spare, handMin + gap), stands = room >= 2 * row, log = stands ? room : 0;
  if (!broad) spare -= log;
  const high = table + (broad ? 0 : log), top = H - high, sky = Math.round(spare * .6), boardY = sky + above, y = top + lead + line, below = y + shut + (broad ? 0 : log) + gap;
  // On a small phone the rival stands beside his scroll, so that his face is not behind it.
  const foeW = broad ? 284 : w - (compact ? 104 : 12), foeX = broad ? Math.round((W - foeW) / 2) + 1 : compact ? left + 4 : (W - foeW) / 2, nameX = compact ? left + 47 : broad ? foeX - 6 : left + 54;
  const seat = { menu: box(left, sky + (compact ? 1 : broad ? 8 : 14), 44, 44), name: box(nameX, sky + (compact ? 1 : broad ? 6 : 14), broad ? 300 : W - nameX - (compact ? cards ? 134 : 100 : 110), 44),
    cards: box(broad ? foeX + foeW + 14 : W - left - (compact ? 122 : 146), sky + (compact ? 0 : broad ? 58 : 28), 44, 44), face: compact ? box(W - left - 104, sky + 2, 112, head + shut) : box(W - left - 112 - (broad ? 0 : 8), sky + 2, 112, 112), foe: box(foeX, sky + head, foeW, shut) };
  let mine: Mine;
  if (broad) {
    const side = Math.min(300, w * .35), logW = w - side - 28;
    mine = { bust: box(left + 62, y - 78, 112, 112), power: box(left + w - side, y + 2, side - 52, 48), guide: box(left + w - 44, y - 4, 44, 44), log: box(left + 6, y, logW, shut + log),
      hand: cards ? box(left, below, logW + 12, 109) : none, ...finishBoxes(left + w - side, below, side, 109) };
  } else if (compact) {
    const power = setup === 'powers' || setup === 'both' ? 50 : 0, handH = cards ? handMin : 0;
    mine = { bust: none, power: power ? box(left + w - 94, y - 3, 44, 44) : none, guide: box(left + w - 44, y - 3, 44, 44), log: box(left + 4, y, w - 56 - power, shut + log),
      hand: cards ? box(left, below, w, handH) : none, ...finishBoxes(left, below + (cards ? handH + gap : 0), w, nextMin) };
  } else {
    const handH = cards ? handMin : 0;
    mine = { bust: box(left + 12, y - 70, 112, 112), power: box(W - left - 188, y - 52, 136, 48), guide: box(left + w - 44, y - 50, 44, 44), log: box(left + 6, y, w - 12, shut + log),
      hand: cards ? box(left, below, w, handH) : none, ...finishBoxes(left, below + (cards ? handH + gap : 0), w, nextMin) };
  }
  const t: Table = { top, open: stands ? 0 : Math.max(shut + 2 * row, (cards && !broad ? mine.wait.y - gap : H - foot) - mine.log.y), stands, shut, row, ...seat, ...mine, ...firstWords(mine, compact) };
  return { kind: 'stack', form: compact ? 'compact' : 'tall', W, H, board, col: w, gap: 0, opp: head, reader: t.wait.h, own: t.hand.h || 44, fin: t.end.h, railTop: sky, railH: H,
    boardX: (W - board) / 2, boardY, readerY: t.wait.y, handY: t.hand.h ? t.hand.y : t.wait.y, actionY: t.end.y, table: t };
}
/** The same two sides beside the board. With enough height the log stands open between them. */
function matchRail(x: number, w: number, H: number, setup: Setup, line: number): Table {
  const cards = hasCards(setup), tall = H >= 640;
  if (tall) {
    const handH = 109, lead = 78 + line, high = lead + (cards ? handH : 0) + 12 + 60 + 20, top = H - 16 - high, y = top + lead, seatY = 14;
    const mine = { bust: box(x + 6, y - 106, 112, 112), power: box(x + 126, top + 24, w - 180, 48), guide: box(x + w - 44, top + 24, 44, 44), log: box(x, 122, w, top - 40 - 122),
      hand: cards ? box(x, y, w, handH) : none, ...finishBoxes(x, H - 16 - 20 - 60, w, 60) };
    return { top, open: 0, stands: true, shut: 64, row: 38, menu: box(x, seatY + 6, 44, 44), name: box(x + 56, seatY + 6, w - 180, 44), cards: box(x + w - 164, seatY + 52, 44, 44), face: box(x + w - 120, seatY, 112, 112), foe: none, ...mine, ...firstWords(mine, false) };
  }
  const power = setup === 'powers' || setup === 'both' ? 50 : 0, seatY = 6, foeY = seatY + 46, y = foeY + 42, below = y + 43, end = H - 8 - 48;
  const handH = cards ? Math.min(118, end - 6 - below) : 0, free = cards ? end : Math.min(end, below), room = cards ? 48 : Math.min(110, H - 8 - free);
  const mine = { bust: none, power: power ? box(x + w - 94, y - 3, 44, 44) : none, guide: box(x + w - 44, y - 3, 44, 44), log: box(x + 4, y, w - 56 - power, 38), hand: cards ? box(x, end - 6 - handH, w, handH) : none, ...finishBoxes(x, free, w, room) };
  return { top: 0, open: H - 8 - y - (cards ? 54 : 0), stands: false, shut: 38, row: 27, menu: box(x, seatY, 44, 44), name: box(x + 50, seatY, w - (cards ? 176 : 160), 44), cards: box(x + w - 122, seatY, 44, 44), face: box(x + w - 104, seatY, 112, 84), foe: box(x + 4, foeY, w - 104, 38), ...mine, ...firstWords(mine, true) };
}

/** `line`: one more row at the top of the reader (the guest keep line, docs/specs/guest-friend-links). The spare space pays first. */
export function gameLayout(W: number, H: number, setup: Setup, fit = 1, line = 0, hasHistory = true, puzzle = false): GameLayout {
  if (W < H * 1.25 && !puzzle) return matchStack(W, H, setup, fit, line);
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
      railTop, railH, boardX, boardY, readerY, handY: actionY - own - 16, actionY,
      ...!puzzle && { table: matchRail(boardX + board + gap, col, H, setup, line) } };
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
    railTop: boardY, railH: board, boardX, boardY, readerY, handY, actionY,
    ...!puzzle && { table: matchRail(boardX + board + gap, col, H, setup, line) } };
}

/** The Daily header with a one-line goal takes this room above the game. */
const DAILY_BAR = 82;
/**
 * The room above a Daily puzzle. `full` is the header and its gap; W and H are the game box below all of it. In a stacked game the
 * header also covers the opponent's row, so a longer goal does not move the board. `rival`: the row holds a power or cards,
 * and keeps its 44px. A rail stands beside the board, so nothing is covered there.
 */
export function dailyBarRoom(full: number, W: number, H: number, rival = false): number {
  if (W >= H * 1.25) return full;
  // On short phones Home and Menu share a line. Put the goal in the empty
  // opponent row, keeping the full row below the header if it has controls.
  if (W <= 500 && H + full < 760) {
    const boardTop = W <= 340 && H + full <= 600 ? 53 : 67;
    return Math.max(0, full - (rival ? 6 : boardTop));
  }
  const room = (covered: number) => Math.max(DAILY_BAR, full - covered);
  const tall = room(rival ? 22 : 74);
  return H + full - tall >= 760 ? tall : room(rival ? 6 : 62);
}

/** A panel's top and height in the game box: below its control when 220 px fit above the floor, else above it. */
export function panelBox(floor: number, top: number, bottom: number) {
  const below = floor - bottom >= 220, at = below ? Math.max(4, bottom) : Math.max(4, top - 380);
  return { top: at, height: Math.max(88, (below ? floor - 8 : top) - at) };
}
