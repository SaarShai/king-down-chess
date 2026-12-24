/**
 * Touch drags. Away from a legal square, the held piece floats just above the finger.
 * Over a legal square, it stands on that square, as a mouse drag shows it; the board marks the square.
 * No caption: it covered the rival's name and the Menu.
 */
export function dragPreview(actor: HTMLImageElement) {
  const held = document.createElement('div');
  held.className = 'drag-held';
  held.setAttribute('aria-hidden', 'true');
  held.append(actor);
  document.body.append(held);
  return {
    move(event: PointerEvent, spot: { left: number; width: number; top: number; height: number } | null) {
      held.dataset.standing = String(!!spot);
      held.style.left = (spot ? spot.left + spot.width / 2 : event.clientX) + 'px';
      // Standing: the feet near the foot of the square. Floating: well above the finger.
      held.style.top = (spot ? spot.top + spot.height * .9 - held.offsetHeight : Math.max(3, event.clientY - 96)) + 'px';
    },
    remove() { held.remove(); },
  };
}
