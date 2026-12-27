import { glide, pixel, poses, still, unit, whole } from '../motion/play';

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
      held.style.left = whole(spot ? spot.left + spot.width / 2 : event.clientX) + 'px';
      // Standing: the feet near the foot of the square. Floating: well above the finger.
      held.style.top = whole(spot ? spot.top + spot.height * .9 - held.offsetHeight : Math.max(3, event.clientY - 96)) + 'px';
    },
    remove() { held.remove(); },
    /** Let go on its new square: it stands there until the board has drawn the piece, so no frame is without it. */
    land() { if (still()) held.remove(); else requestAnimationFrame(() => requestAnimationFrame(() => held.remove())); },
    /** Let go where it cannot stand: it goes back to its own square, so nobody thinks that it was played. */
    back(home: DOMRect) {
      const box = held.getBoundingClientRect(), done = () => held.remove();
      const x = home.left + home.width / 2 - box.left - box.width / 2, y = home.top + home.height * .9 - box.bottom;
      if (still()) { done(); return; }
      if (pixel()) { const u = unit(); poses(held, [.5, .9].map(k => ({ x: Math.round(x * k / u), y: Math.round(y * k / u) })), { done }); return; }
      glide(held, 'drop', [{ transform: 'none' }, { transform: `translate(${x}px, ${y}px)` }], { done });
    },
  };
}
