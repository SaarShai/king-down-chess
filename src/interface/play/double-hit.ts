/** Two hits inside this time and this distance are one finger that shook, or an old habit of the mouse. */
const TIME = 500, NEAR = 24;
const sheetOf = (target: EventTarget | null): Element | null => (target as Element | null)?.closest?.('dialog, .setup-overlay') ?? null;

/**
 * The second hit of a double tap belongs to what the first one pressed. It never acts on a sheet that the first hit
 * opened (Menu closed again at once, a double click on New game chose a king), nor on the page behind a sheet that it
 * closed. Inside one sheet, and on the page, each hit counts.
 */
export function doubleHits(page: Pick<Document, 'addEventListener'>, now: () => number = () => performance.now()) {
  let last: { at: number; x: number; y: number; sheet: Element | null } | undefined, stray = false;
  page.addEventListener('pointerdown', event => {
    const at = now(), { clientX: x, clientY: y } = event, sheet = sheetOf(event.target);
    stray = !!last && at - last.at < TIME && Math.hypot(x - last.x, y - last.y) < NEAR && sheet !== last.sheet;
    last = { at, x, y, sheet: stray ? last!.sheet : sheet };
  }, true);
  page.addEventListener('click', event => {
    if (stray && event.detail > 0) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  /** Was the last press such a second hit? Escape after it still counts as itself: it comes later. */
  return () => stray && now() - last!.at < TIME;
}
export const strayHit = typeof document !== 'undefined' && 'addEventListener' in document ? doubleHits(document) : () => false;
