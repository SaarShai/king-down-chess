/**
 * The press that ends an entrance is also the player's first press: it goes on to what stands under it, as if the
 * entrance were over. The board gets a full touch, so its own picker still finds a tall figure.
 */
export function passOn({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>): void {
  const under = document.elementFromPoint(clientX, clientY);
  if (!under) return;
  if (!under.closest('.play-board')) {
    under.closest<HTMLElement>('button, a')?.click();
    return;
  }
  const at = { clientX, clientY, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true };
  under.dispatchEvent(new PointerEvent('pointerdown', at));
  under.dispatchEvent(new PointerEvent('pointerup', at));
}
