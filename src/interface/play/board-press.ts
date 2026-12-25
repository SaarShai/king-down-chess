/** The papercraft board takes a tap at pointerup, and the browser then sends a click for the same tap. This says which
 * clicks are that second report. Safari on iPhone sends the click only after the page has answered the release: 5 ms later
 * on an idle page, 180 to 320 ms on a busy one (measured on iOS 27), so a short limit made one tap choose a piece and drop
 * it at once. On a page that stood still the click came 7 s later, but with the time of the release (measured in Chrome on
 * a loaded Mac), so that time counts too. A click that no release came before (assistive technology) still counts, and so
 * does `detail` 0 (keyboard). */
export function boardPress(box: Pick<HTMLElement, 'addEventListener'>, now = () => performance.now()) {
  let released = -Infinity, stamp = -Infinity;
  box.addEventListener('pointerup', event => { released = now(); stamp = event.timeStamp; }, true);
  return (event: Pick<MouseEvent, 'detail' | 'timeStamp'>) =>
    event.detail > 0 && (now() - released < 3000 || event.timeStamp - stamp < 3000);
}
