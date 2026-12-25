/** The papercraft board takes a tap at pointerup, and the browser then sends a click for the same tap. This says which
 * clicks are that second report. Safari on iPhone sends the click only after the page has answered the release: 5 ms later
 * on an idle page, 180 to 320 ms on a busy one (measured on iOS 27), so a short limit made one tap choose a piece and drop
 * it at once. A click that no release came before (assistive technology) still counts, and so does `detail` 0 (keyboard). */
export function boardPress(box: Pick<HTMLElement, 'addEventListener'>, now = () => performance.now()) {
  let released = -Infinity;
  box.addEventListener('pointerup', () => { released = now(); }, true);
  return (event: Pick<MouseEvent, 'detail'>) => event.detail > 0 && now() - released < 3000;
}
