/** Two hits inside this time and this distance are one finger that shook, or an old habit of the mouse. */
const TIME = 500, NEAR = 24;
const sheetOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>('dialog, .setup-overlay') ?? null;

/**
 * Keep a double tap from closing a menu it just opened or pressing the page behind a closed sheet.
 * Within the same sheet or page, each hit counts.
 */
export function doubleHits(page: Pick<Document, 'addEventListener'>, now: () => number = () => performance.now()) {
  let last: { at: number; x: number; y: number; sheet: Element | null } | undefined, stray = false;
  page.addEventListener('pointerdown', event => {
    const at = now(), { clientX: x, clientY: y } = event, sheet = sheetOf(event.target);
    // Piece choices already require a fresh press. A second tap on the very same spot can choose a piece.
    stray = !!last && at - last.at < TIME && Math.hypot(x - last.x, y - last.y) < NEAR && sheet !== last.sheet && sheet?.dataset?.helpSheet !== 'promotion';
    last = { at, x, y, sheet: stray ? last!.sheet : sheet };
  }, true);
  page.addEventListener('click', event => {
    if (stray && event.detail > 0) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  /** Was the last press such a second hit? Escape after it still counts as itself: it comes later. */
  return () => stray && now() - last!.at < TIME;
}
export const strayHit = typeof document !== 'undefined' && 'addEventListener' in document ? doubleHits(document) : () => false;
