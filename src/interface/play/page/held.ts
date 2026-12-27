import { reducedMotion } from '../fx';

/** The page that a player leaves for a board stays in sight until the board is painted: no dark screen between them.
 * A copy of its picture stands over everything. It takes no press and no focus, and a screen reader does not hear it. */
const LONGEST = 12000, NOTHING = 2500, FADE = [.75, .5, .25, 0];
/** A match that hides nothing any more: its place is painted, or it has none (Symbols, a place that did not come, a result), as in render/lands/lands.css. A window without drawings never waits. */
export const BOARD = ':root:not([data-drawings]) .play-game, .play-game:is([data-board], [data-symbols], [data-plain], [data-state=result])';
export function holdPicture(page: HTMLElement): void {
  const from = page.querySelector('canvas'), copy = document.createElement('canvas'), pen = copy.getContext?.('2d'); if (!from?.width || !pen || !copy.showPopover) return;
  const { left, top, width, height } = from.getBoundingClientRect(); copy.width = from.width; copy.height = from.height; pen.drawImage(from, 0, 0);
  copy.popover = 'manual'; copy.ariaHidden = 'true'; copy.className = 'page-held';
  Object.assign(copy.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }); document.body.append(copy); copy.showPopover();
  const start = performance.now(), look = () => {
    const age = performance.now() - start, home = !!document.querySelector('.play-home'), ready = !home && !!document.querySelector(BOARD), other = !!document.querySelector('dialog[open]:not([inert])');
    if (!ready && !other && age < (home && document.body.dataset.page === 'home' ? NOTHING : LONGEST)) { requestAnimationFrame(look); return; }
    // The board has its first picture on the screen before the page goes.
    requestAnimationFrame(() => requestAnimationFrame(() => { const go = (n: number) => { if (reducedMotion() || n >= FADE.length) copy.remove(); else { copy.style.filter = `brightness(${FADE[n]})`; setTimeout(go, 45, n + 1); } }; go(0); }));
  };
  requestAnimationFrame(look);
}
