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
export function gameLayout(W: number, H: number, setup: Setup, fit = 1, line = 0, hasHistory = true, puzzle = false): GameLayout {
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

/** In the rail, History replaces the portraits above the controls. A phone keeps the list below the controls
 *  at any scroll offset, with room for the heading and one move of three lines. */
export function historyPanelBox(boxHeight: number, turnBottom: number, scrollTop: number, rail?: { top: number; turnTop: number }) {
  if (rail) return { top: rail.top, height: Math.max(0, Math.min(boxHeight, rail.turnTop) - rail.top - 8) };
  const top = Math.round(turnBottom + scrollTop + 8);
  return { top, height: Math.max(176, Math.round(boxHeight - top - 10)) };
}

/** A panel's top and height in the game box: below its control when 220 px fit above the floor, else above it. */
export function panelBox(floor: number, top: number, bottom: number) {
  const below = floor - bottom >= 220, at = below ? Math.max(4, bottom) : Math.max(4, top - 380);
  return { top: at, height: Math.max(88, (below ? floor - 8 : top) - at) };
}
