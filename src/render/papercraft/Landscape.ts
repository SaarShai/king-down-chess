import './Landscape.css';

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
  const image = new Image();
  image.onload = () => ready(image);
  image.src = '/ui/papercraft/landing.webp';
}
