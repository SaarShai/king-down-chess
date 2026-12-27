/** Home controls that change nothing for a link that still loads its scene. */
export const STAYS = '.all-games, .home-strip-head button';
/** Home controls that open a sheet over Home. The scene of the link waits until the player has closed it. */
export const SHEETS = '.home-settings-btn, .home-signin, .home-film';

/** Run `ready` when no sheet is open. Settings can hand over to another sheet, with one Back between them, so look twice. */
export function afterSheets(settled: (run: () => void) => void, ready: () => void): () => void {
  let clear = 0;
  const timer = setInterval(() => settled(() => {
    clear = document.querySelector('dialog[open]') ? 0 : clear + 1;
    if (clear < 2) return;
    stop();
    ready();
  }), 250);
  const stop = () => { clearInterval(timer); clear = -Infinity; };
  return stop;
}
