/**
 * After a capture the board paints first, and Undo and End turn come with the next frame. On a slow phone a quick player
 * presses before that frame. His press brings the buttons at once, but the browser gives the press to what stood there
 * before. This hands it to the button that he sees under his finger.
 * Call the result when the buttons are drawn: from the next task on, the browser finds them itself.
 */
export function earlyPress(screen: HTMLElement): () => void {
  const page = screen.ownerDocument, task = new AbortController(), { signal } = task;
  const at = (e: PointerEvent) => page.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('.play-turn-buttons > button') ?? undefined;
  // The page hears the press first and draws the buttons (afterStrikeFrame); the screen hears it after that.
  screen.addEventListener('pointerdown', down => {
    const button = at(down);
    if (!button || button.contains(down.target as Node)) return;
    const own = new AbortController(), end = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      own.abort();
      if (e.type !== 'pointerup' || at(e) !== button) return;
      // A finger can still get its own click on the button: then one is enough.
      let clicked = false;
      const heard = () => { clicked = true; };
      button.addEventListener('click', heard, { capture: true, once: true });
      setTimeout(() => { button.removeEventListener('click', heard, true); if (!clicked && button.isConnected) button.click(); }, 60);
    };
    for (const type of ['pointerup', 'pointercancel'] as const) page.addEventListener(type, end, { capture: true, signal: own.signal });
  }, { capture: true, signal });
  return () => { setTimeout(() => task.abort()); };
}
