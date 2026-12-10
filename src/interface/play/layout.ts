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
}

/** The page gutter round a phone board (W <= 500) in the papercraft slim-lip build (BoardFit.ts 2); build 1 keeps 16 / 8. */
const PHONE_EDGE = 4;

/** `line`: one more row at the top of the reader (the guest keep line, docs/specs/guest-friend-links). The spare space pays first. */
export function gameLayout(W: number, H: number, _setup: Setup, fit = 1, line = 0, hasHistory = true): GameLayout {
  if (W < H * 1.25) {
    const compact = H < 760, form = compact ? 'compact' : 'tall';
    const tight = W <= 340 && H <= 600;
    const scale = compact ? 1 : Math.min(1.2, Math.max(1, Math.min(W / 390, H / 844)));
    const opp = compact ? 48 : 60, reader = (compact ? 60 : 76) + line, fin = compact ? 48 : 56;
    const { own, bottom, toBoard, toActions } = tight
      ? { own: 84, bottom: 4, toBoard: 3, toActions: 6 }
      : compact ? { own: 90, bottom: 6, toBoard: 17, toActions: 8 }
      : { own: Math.round(110 * scale), bottom: 16, toBoard: 20, toActions: 14 };
    const top = compact ? 2 : 6, toReader = compact ? 6 : 12, toHand = compact ? 3 : 18;
    const fixed = top + opp + toBoard + toReader + reader + toHand + own + toActions + fin + bottom;
    const edge = W <= 500 && fit === 2 ? PHONE_EDGE : compact && W <= 375 ? 8 : 16;
    const board = Math.max(8, Math.min(W - edge, 640, H - fixed));
    const spare = Math.max(0, H - fixed - board);
    const railTop = top + Math.round(spare / 2), boardY = railTop + opp + toBoard;
    const actionY = H - bottom - fin;
    const col = W <= 340 ? W - 16 : Math.min(W - 24, Math.max(0, board - 16));
    return { kind: 'stack', form, W, H, board, col, gap: 0, opp, reader, own, fin, railTop, railH: H,
      boardX: (W - board) / 2, boardY, readerY: boardY + board + toReader + (W <= 500 && (compact || hasHistory) ? Math.floor(spare / 2) : 0),
      handY: actionY - toActions - own, actionY };
  }
  const compact = H < 640;
  const opp = compact ? 48 : 60, reader = (compact ? 60 : 76) + line, own = compact ? 90 : 124, fin = compact ? 48 : 56;
  const gap = compact ? 22 : 56;
  const board = Math.max(8, Math.min(704, H - (compact ? 16 : 112), W - gap - (compact ? 256 : 370)));
  const col = Math.min(380, W - board - gap - 32);
  const free = W - board - gap - col, boardX = Math.max(16, Math.round(free / 2));
  const boardY = compact ? Math.max(12, Math.floor((H - board) / 2)) : (H - board) / 2;
  const readerY = compact ? boardY + opp + 10 : boardY + opp + 26;
  // The reader already holds two lines. The last record and its arrow need one more line of room.
  const historyRoom = 32, openingHand = readerY + reader + 18;
  const bottomHand = boardY + board - fin - (compact ? 10 : 18) - own;
  const handY = compact ? bottomHand : Math.min(bottomHand, openingHand + (hasHistory ? historyRoom : 0));
  const actionY = compact ? boardY + board - fin : Math.min(boardY + board - fin, openingHand + historyRoom + own + 16);
  return { kind: 'rail', form: compact ? 'compact' : 'wide', W, H, board, col, gap, opp, reader, own, fin,
    railTop: boardY, railH: board, boardX, boardY, readerY, handY, actionY };
}

/** The phone History list below the turn row, in the coordinates of the game box content. `turnBottom` is the bottom of
 *  the turn row on the screen, relative to the top of the game box; `scrollTop` is the scroll of the game box. The list
 *  keeps its place at any scroll: a scrolled box does not move it up over the turn row. */
export function historyPanelBox(boxHeight: number, turnBottom: number, scrollTop: number) {
  const top = Math.round(turnBottom + scrollTop + 8);
  return { top, height: Math.max(132, Math.round(boxHeight - top - 10)) };
}

/** A panel's top and height in the game box: below its control when 220 px fit above the floor, else above it. */
export function panelBox(floor: number, top: number, bottom: number) {
  const below = floor - bottom >= 220, at = below ? Math.max(4, bottom) : Math.max(4, top - 380);
  return { top: at, height: Math.max(88, (below ? floor - 8 : top) - at) };
}
