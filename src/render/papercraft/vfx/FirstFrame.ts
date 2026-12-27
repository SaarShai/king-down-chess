/** Let the first board frame paint before rebuilding the turn panel. A second
 * gesture must see the staged controls even if it beats the next frame. */
export function afterStrikeFrame(board: HTMLElement, paint: () => void) {
  const page = board.ownerDocument;
  if (page.hidden) { paint(); return; }
  // Hide old destinations now. Removing the guide would restyle the entire board.
  const guide = board.querySelector<SVGSVGElement>(':scope > .turn-guides');
  if (guide) guide.style.opacity = '0';
  const task = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (task.signal.aborted) return;
    task.abort();
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (guide) guide.style.opacity = '';
    paint();
  };
  const frame = requestAnimationFrame(() => { timer = setTimeout(flush,0); });
  const options = { capture: true, passive: true, signal: task.signal };
  for (const event of ['pointerdown','keydown','visibilitychange']) page.addEventListener(event,flush,options);
}
