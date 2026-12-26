/**
 * The board can open a sheet on pointerup. A phone then sends the same tap's
 * click to the newly exposed surface. Wait for a fresh press on that surface.
 * Keyboard and assistive clicks have no pointer count.
 */
export function requireNewPress(surface: EventTarget) {
  let down = false;
  surface.addEventListener('pointerdown', () => { down = true; }, true);
  surface.addEventListener('pointercancel', () => { down = false; }, true);
  surface.addEventListener('click', event => {
    if (!down && (event as MouseEvent).detail > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    down = false;
  }, true);
}
