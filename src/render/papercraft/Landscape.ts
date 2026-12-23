import './Landscape.css';

// Touches on the grid suppress :active. A rematch can move this host into a new
// board, so delegate once per document and keep no reference past the gesture.
export function steadyOnPress(event: PointerEvent): void {
  if (!event.isPrimary) return;
  const target = event.target as Element | null;
  const board = target?.closest?.('.play-board');
  if (!board?.querySelector('.play-board-host[data-calm=false] > .kd-river')) return;
  const doc = board.ownerDocument;
  const press = new AbortController();
  const options = { signal: press.signal, capture: true, passive: true };
  board.setAttribute('data-steady', '');
  const release = (end: Event) => {
    if ('pointerId' in end && end.pointerId !== event.pointerId) return;
    board.removeAttribute('data-steady');
    press.abort();
  };
  doc.addEventListener('pointerup', release, options);
  doc.addEventListener('pointercancel', release, options);
  doc.addEventListener('visibilitychange', release, options);
  // Focusing a square also blurs the previous button. Only a window blur ends the hold.
  doc.defaultView?.addEventListener('blur', release, { signal: press.signal });
}

function layer(parent: HTMLElement, name: string) {
  const part = parent.ownerDocument.createElement('div');
  part.className = name;
  part.ariaHidden = 'true';
  parent.append(part);
  return part;
}

/** Attach to this canvas's own landing. An old import can finish after another match opens. */
export function dressLanding(canvas: HTMLCanvasElement): void {
  const host = canvas.parentElement;
  const cliff = host?.querySelector<HTMLElement>(':scope > .kd-cliff');
  if (!host || !cliff || cliff.childElementCount) return;
  for (const side of ['west', 'east']) {
    layer(cliff, 'kd-coals ' + side);
    layer(host, 'kd-river ' + side);
    layer(layer(host, 'kd-water ' + side), 'kd-spray');
  }
  layer(cliff, 'kd-mist');
  layer(host, 'kd-cloud');
  const pole = layer(host, 'kd-standard');
  // Each length of silk pivots on the end of the previous one, keeping the hoist pinned.
  const silk = layer(pole, 'kd-silk');
  layer(layer(silk, 'kd-fold'), 'kd-tail');
}

/** Match-only scenery. Keep the play surface and its input independent of the download. */
export function pave(canvas: HTMLCanvasElement, ready: (image: HTMLImageElement) => void): void {
  if (typeof Image === 'undefined') return;
  dressLanding(canvas);
  canvas.ownerDocument.addEventListener('pointerdown', steadyOnPress, { capture: true, passive: true });
  const image = new Image();
  image.onload = () => ready(image);
  image.src = '/ui/papercraft/landing.webp';
}
