import { P, colorOf, typeOf, type Position } from '../../rules/engine';
import { pastTap } from '../../render/tap';
import { pulse } from './fx';

/** `under`: a piece stands in front of this one, so a name below it would cover that piece. */
export interface Label { first: number; last: number; side: number; text: string; under?: boolean }

/** A rank of identical pawns needs only one name. Stop at a gap, another army or the edge. */
export function pieceLabels(board: Position['board'], nameOf: (code: number) => string): Label[] {
  const labels: Label[] = [];
  for (let i = 0; i < 64; i++) {
    const code = board[i];
    if (!code) continue;
    const first = i;
    if (typeOf(code) === P) while ((i & 7) !== 7 && board[i + 1] === code) i++;
    labels.push({ first, last: i, side: colorOf(code), text: i === first ? nameOf(code) : 'Pawns' });
  }
  return labels;
}

/** The menu pins labels for one selection. Holding Guide gives a quick look. */
export function namesControl(guide: HTMLButtonElement, available: () => boolean, draw: () => void) {
  let visible = false, held = false, suppress = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let press: PointerEvent | undefined;
  function set(on: boolean, paint = true) {
    if (visible === on) return;
    visible = on;
    guide.dataset.labels = String(on);
    if (paint) draw();
  }
  function release() {
    press = undefined;
    clearTimeout(timer);
    if (held) { held = false; set(false); }
  }
  guide.addEventListener('contextmenu', event => event.preventDefault());
  guide.addEventListener('pointerdown', event => {
    if (event.button || !event.isPrimary || held) return;
    suppress = false;
    if (!available() || visible) return;
    press = event;
    guide.setPointerCapture(event.pointerId);
    timer = setTimeout(() => {
      if (!guide.isConnected || !available()) return;
      held = suppress = true;
      set(true);
      pulse('tick');
    }, 380);
  });
  guide.addEventListener('pointermove', event => {
    if (!held && press && press.pointerId === event.pointerId && pastTap(press, event)) {
      suppress = true;
      release();
    }
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) guide.addEventListener(event, release);
  guide.addEventListener('click', event => {
    if (!suppress || !event.detail) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppress = false;
  }, true);
  return {
    get active() { return visible; },
    show() { if (available()) set(true); },
    hide(paint = true) { press = undefined; clearTimeout(timer); held = false; set(false, paint); },
  };
}

/** Named squares are direct targets only until a piece is selected. A drag or second finger cancels. */
export function bindNameSquares(host: HTMLElement, choose: (sq: number) => void) {
  let press: PointerEvent | undefined;
  const cancel = () => { press = undefined; };
  host.addEventListener('pointerdown', event => {
    if (press) cancel();
    if (!(event.target instanceof SVGPolygonElement) || !event.target.hasAttribute('data-name-square')) return;
    event.stopPropagation();
    if (!event.isPrimary || event.button) return;
    press = event;
    event.target.setPointerCapture(event.pointerId);
  }, true);
  host.addEventListener('pointermove', event => {
    if (press && event.pointerId === press.pointerId && pastTap(press, event)) cancel();
  }, true);
  host.addEventListener('pointerup', event => {
    if (!press || press.pointerId !== event.pointerId) return;
    const start = press;
    cancel();
    const tile = start.target;
    if (tile instanceof SVGPolygonElement && tile.isConnected && event.target === tile && !pastTap(start, event)) {
      event.stopPropagation();
      choose(Number(tile.dataset.nameSquare));
    }
  }, true);
  for (const name of ['lostpointercapture', 'pointercancel']) host.addEventListener(name, cancel, true);
}
