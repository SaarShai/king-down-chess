/**
 * The clock of the match length on the result card. It stands still while the page is hidden: a match that stays open
 * in a tab for a night keeps the length that was played. The clock of Speed Play has its own rule (solo-clock.ts). No DOM.
 */
export function boardTime(page: Pick<Document, 'hidden' | 'addEventListener'> = document, now = () => performance.now()): () => number {
  let hidden = page.hidden ? now() : undefined, away = 0;
  const look = () => {
    if (page.hidden) hidden ??= now();
    else if (hidden !== undefined) { away += now() - hidden; hidden = undefined; }
  };
  page.addEventListener('visibilitychange', look);
  // A page that comes back with no event must not keep a clock that stands still.
  return () => { look(); return (hidden ?? now()) - away; };
}
