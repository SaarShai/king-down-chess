import { pixelArt } from '../piece-art';

const phone = '(max-width: 640px)';

/** The painting of Home. The Pixel look has a drawn picture instead (interface/pixel), so it never asks for the painting. */
export function dusk(small = matchMedia(phone).matches) {
  const image = new Image();
  image.src = pixelArt() ? `/ui/pixel-art/home-${matchMedia('(max-width: 464px)').matches ? 'tall' : 'wide'}.webp`
    : small ? '/interface/dusk-phone.webp' : '/interface/dusk.webp';
  return image;
}

/** Keep the intact cover, both Kings and the landscape on one painting through rotation. */
export function homePainting(home: HTMLElement) {
  const width = matchMedia(phone);
  let small = width.matches, drawn = pixelArt(), current = dusk(small);
  let pending: HTMLImageElement | undefined;
  const paint = () => home.style.setProperty('--vista', `url("${current.src}")`);
  const fits = () => small === width.matches && drawn === pixelArt();
  function resize() {
    if (fits() || pending) return;
    const next = dusk(width.matches);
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
