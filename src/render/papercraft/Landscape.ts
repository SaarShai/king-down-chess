import './Landscape.css';
import { landAsked } from '../lands/pick';
import { paintingFailed } from '../lands/fit';

// Every plane moves for the same interval. Track one, without reading computed
// styles or changing the DOM on ordinary taps (the picker needs a clean layout).
const shifting = new WeakSet<Element>();
const gust = new Set(['kd-pennant', 'kd-wave', 'kd-coal', 'kd-brazier', 'kd-sky']);

/** A change of turn catches the banner and carries sparks up from the steps.
 * Let one gust finish if turns come quickly. Only water and mist keep moving. */
export function stir(animations: Animation[]) {
  for (const animation of animations) {
    if (animation.playState === 'finished' && gust.has((animation as CSSAnimation).animationName)) animation.play();
  }
}

function trackShift(event: TransitionEvent) {
  if (event.target !== event.currentTarget || event.propertyName !== 'translate') return;
  const cliff = event.currentTarget as Element;
  if (event.type === 'transitionrun') {
    shifting.add(cliff);
    stir(cliff.parentElement?.getAnimations?.({ subtree: true }) ?? []);
  } else shifting.delete(cliff);
}

// Touches on the grid suppress :active. A rematch can move this host into a new
// board, so listen on the document and keep no reference past the gesture.
export function steadyOnPress(event: PointerEvent): void {
  if (!event.isPrimary) return;
  const target = event.target as Element | null;
  const board = target?.closest?.('.play-board');
  const cliff = board?.querySelector('.play-board-host[data-calm=false] > .kd-cliff');
  if (!board || !cliff) return;
  // A turn can also come back to us while the finger is already down.
  if (!shifting.has(cliff) && !board.closest('.play-game:is([data-state=thinking], [data-watching])')) return;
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
  cliff.addEventListener('transitionrun', trackShift);
  cliff.addEventListener('transitionend', trackShift);
  cliff.addEventListener('transitioncancel', trackShift);
  for (const side of ['west', 'east']) {
    layer(cliff, 'kd-coals ' + side);
    layer(host, 'kd-river ' + side);
    layer(layer(host, 'kd-water ' + side), 'kd-spray');
  }
  layer(cliff, 'kd-tread');
  layer(cliff, 'kd-mist');
  layer(host, 'kd-cloud');
  const pole = layer(host, 'kd-standard');
  // Each length of silk pivots on the end of the previous one, keeping the hoist pinned.
  const silk = layer(pole, 'kd-silk');
  layer(layer(silk, 'kd-fold'), 'kd-tail');
}

/** Match-only scenery. Keep the play surface and its input independent of the download. The result takes it back. */
export function pave(canvas: HTMLCanvasElement, ready: (image: HTMLImageElement) => void, draw = () => {}): () => void {
  if (typeof Image === 'undefined') return () => {};
  dressLanding(canvas);
  // One listener for each board: a fallback board can open before this one goes.
  const doc = canvas.ownerDocument, steady = (event: PointerEvent) => steadyOnPress(event);
  doc.addEventListener('pointerdown', steady, { passive: true });
  const image = new Image();
  image.onload = () => ready(image);
  image.src = '/ui/papercraft/landing.webp';
  let closeLand: (() => void) | undefined, over = false; // the rival's own land (../lands), only when it is asked for
  if (landAsked()) void (land ?? import('../lands/Land')).then(m => {
    if (!over) closeLand = m.openLand(canvas, draw);
  }).catch(() => { if (!over) paintingFailed(canvas); });
  return () => { over = true; closeLand?.(); doc.removeEventListener('pointerdown', steady); image.onload = null; };
}
/** Asks for a painted land before its match stands (../lands/early.ts). */
let land: Promise<typeof import('../lands/Land')> | undefined;
export function readyLand(): void {
  land = import('../lands/Land');
  void land.catch(() => { land = undefined; });
  void import('../lands/early').then(m => m.early()).catch(() => {});
}
