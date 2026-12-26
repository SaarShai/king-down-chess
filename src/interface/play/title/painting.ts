import { pixelArt } from '../piece-art';

const phone = '(max-width: 640px)';

/** The painting of Home. The Pixel look has its own drawn sky (interface/pixel/home.css), so it never asks for the painting. */
export function dusk(small = matchMedia(phone).matches) {
  const image = new Image();
  if (!pixelArt()) image.src = small ? '/interface/dusk-phone.webp' : '/interface/dusk.webp';
  return image;
}

/** Keep the intact cover, both Kings and the landscape on one painting through rotation. */
export function homePainting(home: HTMLElement) {
  const width = matchMedia(phone);
  let small = width.matches, drawn = pixelArt(), current = dusk(small);
  let pending: HTMLImageElement | undefined;
  const paint = () => { if (current.src) home.style.setProperty('--vista', `url("${current.src}")`); };
  const fits = () => small === width.matches && drawn === pixelArt();
  function resize() {
    if (fits() || pending) return;
    const next = dusk(width.matches);
    if (!next.src) { small = width.matches; drawn = pixelArt(); return; }
    pending = next;
    void next.decode().then(() => {
      if (pending !== next) return;
      pending = undefined;
      if (fits()) return; // Rotated back during decode.
      small = width.matches; drawn = pixelArt();
      current = next;
      paint(); seen();
    }, () => { pending = undefined; }); // Retry on the next crossing or reconnect.
  }
  paint();
  // The opening may have left before its painting was complete, or never asked for it (a piece link).
  const seen = () => document.documentElement.setAttribute('data-dusk', '');
  if (current.complete && current.naturalWidth) seen(); else current.onload = seen;
  width.addEventListener('change', resize);
  window.addEventListener('online', resize);
  return {
    get image() { return current; },
    /** The board style changed: the other look has another picture. */
    refresh: resize,
    dispose() {
      pending = undefined;
      width.removeEventListener('change', resize);
      window.removeEventListener('online', resize);
    },
  };
}
