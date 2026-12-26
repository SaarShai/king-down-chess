import { pastTap } from '../../render/tap';

const HOLD = 500; // ms

/** Read a piece on release. Leave taps, drags and keyboard activation to the board.
 * `answer` runs while the finger is still down, when the press becomes a hold: the piece reacts then.
 * The picker acts on pointerup. The flat grid acts on the following click. */
export function watchPieceHold(board: HTMLElement, inspect: (target: HTMLElement) => ((picked?: number) => void) | undefined, answer?: () => void) {
  let down: PointerEvent | undefined;
  let held: { square?: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined, answered = false;
  const reset = () => { clearTimeout(timer); answered = false; down = held = undefined; };
  board.addEventListener('pointerdown', event => {
    reset();
    if (!event.isPrimary || event.button !== 0) return;
    down = event;
    if (answer) timer = setTimeout(() => { answered = true; answer(); }, HOLD);
  }, true);
  board.addEventListener('pointermove', event => {
    if (down && (event.pointerId !== down.pointerId || pastTap(down, event))) reset();
  }, true);
  board.addEventListener('pointercancel', reset, true);
  board.addEventListener('pointerup', event => {
    const press = down, long = answered; // the answer and the Guide always go together
    reset();
    if (!press || press.pointerId !== event.pointerId || pastTap(press, event)
      || !long && event.timeStamp - press.timeStamp < HOLD || !(press.target instanceof HTMLElement)) return;
    const target = press.target, show = inspect(target);
    if (!show) return;
    // The painted board uses the grid. The 3D picker can hit a taller figure in front of
    // that cell. Use the exact square a short tap would have picked at the same point.
    const gesture: { square?: number } = {};
    held = gesture;
    // Opening a light-dismiss dialog on pointerup lets this same release close it.
    requestAnimationFrame(() => { if (target.isConnected && board.contains(target)) show(gesture.square); });
  }, true);
  board.addEventListener('contextmenu', event => {
    if (down && down.pointerType !== 'mouse') event.preventDefault();
  });
  // A long touch can omit click entirely. Open on release and swallow only its own follow-up.
  board.addEventListener('click', event => {
    if (held && event.detail > 0) { event.preventDefault(); event.stopImmediatePropagation(); }
    reset();
  }, true);
  return (square: number) => {
    if (!held) return false;
    held.square = square;
    return true;
  };
}
