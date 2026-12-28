// The keyboard cursor on the papercraft board (WCAG 2.4.7). The flat grid of square buttons does not match the
// tilted 3D squares, so the skin removes its outline (paper-skin-hud.css). This layer draws the focused square at
// its projected corners instead. It shows only for keyboard focus (:focus-visible): a tap or a click shows nothing.
export type Point = { x: number; y: number };
export type ScreenOf = (square: number) => Point;

/** Frames with the same corners before the cursor stops following: the board is then at rest (0 frames). */
export const STILL_FRAMES = 10;
export const CURSOR_SQUARE = ".play-board-host[data-engine='papercraft'] + .play-grid .play-square:focus-visible";
const SVG = 'http://www.w3.org/2000/svg';

/** The four corners of `square` on the screen, half a step towards each neighbour square in file and rank.
 *  At the board edge the step mirrors the one on the inner side. */
export function squareQuad(square: number, screenOf: ScreenOf): Point[] {
  const c = screenOf(square), file = square & 7;
  const half = (to: Point | null, away: Point | null): Point => {
    const n = to ?? { x: 2 * c.x - away!.x, y: 2 * c.y - away!.y };
    return { x: (n.x - c.x) / 2, y: (n.y - c.y) / 2 };
  };
  const at = (s: number, ok: boolean) => ok ? screenOf(s) : null;
  const right = at(square + 1, file < 7), left = at(square - 1, file > 0);
  const up = at(square + 8, square < 56), down = at(square - 8, square >= 8);
  const r = half(right, left), l = half(left, right), u = half(up, down), d = half(down, up);
  return [[l, d], [r, d], [r, u], [l, u]].map(([a, b]) => ({ x: c.x + a.x + b.x, y: c.y + a.y + b.y }));
}

/** The live papercraft board's projection. PapercraftView publishes it with its diagnostics handle and removes it
 *  when the board goes; read it at each use. The owner of main.ts can pass `board.screenOf` instead.
 *  `still` gives the places at rest, for marks that do not move with the camera of a capture. */
export function paperProjection(canvas?: DOMRect, still = false): ScreenOf | undefined {
  const handle = (globalThis as { __kdPaperBoard?: { screenOf?: (square: number, up?: number, canvas?: DOMRect, still?: boolean) => Point } }).__kdPaperBoard;
  return handle?.screenOf ? square => handle.screenOf!(square, 0, canvas, still) : undefined;
}

/** The side of one block of the pixel board in CSS pixels; 0 on every other board. */
export const paperBlock = (): number =>
  (globalThis as { __kdPaperBoard?: { block?: () => number } }).__kdPaperBoard?.block?.() ?? 0;

/** The close-up of an ending moves and scales the whole `.play-board` in CSS (crown/camera.ts). */
function closeUp(board: Element | null | undefined): DOMMatrix | null {
  const transform = board && typeof getComputedStyle === 'function' ? getComputedStyle(board).transform : 'none';
  return transform && transform !== 'none' ? new DOMMatrix(transform) : null;
}

/** The place of an element of the board at rest, also during the close-up. A mark is drawn inside the board and moves
 *  with it, so a place read from the moving board would count the camera twice, and stay wrong after it. */
export function stillRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect(), board = element.closest?.('.play-board'), shot = closeUp(board);
  if (!board || !shot) return rect;
  const live = board.getBoundingClientRect(), [x, y] = getComputedStyle(board).transformOrigin.split(' ').map(parseFloat);
  return new DOMRect(live.left - shot.e - x * (1 - shot.a) + (rect.left - live.left) / shot.a,
    live.top - shot.f - y * (1 - shot.d) + (rect.top - live.top) / shot.d, rect.width / shot.a, rect.height / shot.d);
}

// Read these together when the board fits or resizes. Keep the board at rest: its marks use them after the close-up. A capture only needs their
// relative offset. The camera still projects every point at the current zoom.
export const guideBounds = new WeakMap<Element, { grid: DOMRect; canvas: DOMRect }>();

// The keyboard, pointer and screen reader must agree about every square. In perspective
// each rank spans a different width. Use the live projection, including after a rotation.
export function placePaperGrid(grid: HTMLElement) {
  if (!paperProjection() || !grid.isConnected || (grid.previousElementSibling as HTMLElement)?.dataset.engine !== 'papercraft') return;
  const box = stillRect(grid);
  if (!box.width || !box.height) return;
  const canvas = grid.previousElementSibling?.querySelector?.('canvas');
  const view = canvas ? stillRect(canvas) : undefined, project = paperProjection(view, true)!;
  if (canvas) guideBounds.set(canvas, { grid: box, canvas: view! });
  const ranks = [...grid.querySelectorAll<HTMLElement>('.play-grid-row')].map(row => {
    const first = project(Number((row.firstElementChild as HTMLElement).dataset.square));
    const last = project(Number((row.lastElementChild as HTMLElement).dataset.square));
    return { row, y: (first.y + last.y) / 2, width: (last.x - first.x) * 8 / 7, x: (first.x + last.x) / 2 };
  });
  if (ranks.length !== 8 || ranks.some(r => !(r.width > 0))) return;
  for (const [i, { row, x, y, width }] of ranks.entries()) {
    const height = ((ranks[i+1]?.y ?? 2 * y - ranks[i-1].y) - (ranks[i-1]?.y ?? 2 * y - ranks[i+1].y)) / 2;
    const rect = [100 * (x - width / 2 - box.left) / box.width, 100 * (y - height / 2 - box.top) / box.height,
      100 * width / box.width, 100 * height / box.height];
    row.style.setProperty('--rank-x', rect[0] + '%');
    row.style.setProperty('--rank-y', rect[1] + '%');
    row.style.setProperty('--rank-w', rect[2] + '%');
    row.style.setProperty('--rank-h', rect[3] + '%');
  }
  grid.setAttribute('data-projected', '');
}

/** Follows focus on the board squares and draws the cursor. Returns a function that removes it. */
export function installBoardCursor(doc: Document, project: () => ScreenOf | undefined = paperProjection): () => void {
  let shown: HTMLElement | null = null, frame = 0, still = 0;
  const layerOf = (board: Element) => {
    let layer = board.querySelector<SVGSVGElement>(':scope > svg.play-key-cursor');
    if (!layer) {
      layer = doc.createElementNS(SVG, 'svg') as SVGSVGElement;
      layer.setAttribute('class', 'play-key-cursor'); layer.setAttribute('aria-hidden', 'true'); layer.setAttribute('focusable', 'false');
      layer.append(doc.createElementNS(SVG, 'polygon'), doc.createElementNS(SVG, 'polygon'));
      board.append(layer);
    }
    return layer;
  };
  const view = doc.defaultView;
  // The painting can change the board's size after the window has settled.
  // Only watch while a keyboard square actually has the cursor.
  let fit: ResizeObserver | undefined;
  const hide = () => { fit?.disconnect(); shown?.closest('.play-board')?.querySelector(':scope > svg.play-key-cursor')?.setAttribute('hidden', ''); shown = null; };
  const draw = (cell: HTMLElement, followed = false) => {
    const board = cell.closest('.play-board'), screenOf = project(), square = Number(cell.dataset.square);
    if (!board || !screenOf || !Number.isInteger(square)) { hide(); return; }
    if (!followed && view?.ResizeObserver) {
      fit ??= new view.ResizeObserver(wake);
      fit.disconnect();
      fit.observe(board);
      const canvas = board.querySelector('.play-board-host canvas');
      if (canvas) fit.observe(canvas);
    }
    const box = board.getBoundingClientRect(), { a: scale } = closeUp(board) ?? { a: 1 };
    const points = squareQuad(square, screenOf).map(p => `${((p.x - box.left) / scale).toFixed(1)},${((p.y - box.top) / scale).toFixed(1)}`).join(' ');
    const layer = layerOf(board);
    if (layer.firstElementChild?.getAttribute('points') !== points) { layer.querySelectorAll('polygon').forEach(polygon => polygon.setAttribute('points', points)); still = 0; }
    else if (followed) still++;
    layer.removeAttribute('hidden'); shown = cell;
    // The camera can move (the opening pop-up, a resize, a new fit): follow it each frame while the corners change,
    // and stop when they stay the same for STILL_FRAMES frames. A key press or a resize follows again.
    if (!frame && still < STILL_FRAMES && view?.requestAnimationFrame) frame = view.requestAnimationFrame(follow);
  };
  const follow = () => { frame = 0; if (shown?.isConnected && shown.matches(CURSOR_SQUARE)) draw(shown, true); else if (shown) hide(); };
  const wake = () => { still = 0; if (shown && !frame) follow(); };
  const onFocusIn = (event: Event) => {
    const target = event.target as Element | null;
    still = 0;
    if (target && typeof target.matches === 'function' && target.matches(CURSOR_SQUARE)) draw(target as HTMLElement); else hide();
  };
  const onFocusOut = () => hide();
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  doc.addEventListener('keydown', wake);
  view?.addEventListener?.('resize', wake);
  return () => {
    hide(); if (frame) view?.cancelAnimationFrame(frame); frame = 0;
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.removeEventListener('keydown', wake);
    view?.removeEventListener?.('resize', wake);
  };
}
