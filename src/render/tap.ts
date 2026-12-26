type Press = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType'>;

/** True when a press moved too far for a tap, so it is a drag: past 6 px for a mouse, past 12 px for a finger or a pen. */
export const pastTap = (down: Press, e: Press): boolean =>
  Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > (down.pointerType === 'mouse' ? 6 : 12);

/** A finger that shakes slides a little and still ends on the square where it began: that is a tap on it. */
const SLIP = 24;
const slipped = (down: Press, e: Press): boolean =>
  down.pointerType !== 'mouse' && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) <= SLIP;

/** The second hit of a shaking finger: the same square again in less time than a person needs to change his mind. A press on Undo between the two (-1) makes the second one a new tap. */
export function hitTwice(now: () => number = () => performance.now()): (square: number) => boolean {
  let last = -1, at = -Infinity;
  return square => {
    const twice = square === last && now() - at < 350;
    last = square; at = now();
    return twice;
  };
}

/** The game owns move legality. The renderer supplies the square below the pointer. */
export interface PieceDrag {
  start(): boolean;
  move(to: number | null, event: PointerEvent): void;
  finish(to: number | null): void;
}
export type PreparePieceDrag = (from: number) => PieceDrag | undefined;

/** One gesture for the Painted grid and the Papercraft picker. A drag never produces a tap. */
export function listenBoardPointer(element: HTMLElement, {
  prepare, pick, pickStart = pick, tap,
}: {
  prepare?: PreparePieceDrag;
  pick?: (event: PointerEvent) => number | null;
  pickStart?: (event: PointerEvent) => number | null;
  tap?: (up: PointerEvent, down: PointerEvent) => void;
}) {
  let down: PointerEvent | undefined, drag: PieceDrag | undefined, active = false, moved = false;
  let lastDragEnd = -Infinity;
  function clear(): PieceDrag | undefined {
    const running = active ? drag : undefined;
    const id = down?.pointerId;
    down = drag = undefined; active = moved = false;
    if (id !== undefined && element.hasPointerCapture?.(id)) element.releasePointerCapture(id);
    return running;
  }
  const cancel = () => clear()?.finish(null);
  const doc = element.ownerDocument;
  const onVisibility = () => { if (doc.hidden) cancel(); };
  const onDown = (event: PointerEvent) => {
    if (!event.isPrimary || (event.button ?? 0) !== 0) return;
    cancel();
    lastDragEnd = -Infinity;
    down = event;
    const square = prepare && pickStart?.(event);
    if (square != null) drag = prepare?.(square);
  };
  function tryStart(event: PointerEvent) {
    if (moved || !down || !pastTap(down, event)) return;
    moved = true;
    active = drag?.start() === true;
  }
  const onMove = (event: PointerEvent) => {
    if (!down || down.pointerId !== event.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) { cancel(); return; }
    const wasActive = active;
    tryStart(event);
    if (active) {
      if (!wasActive) element.setPointerCapture?.(event.pointerId);
      drag?.move(pick?.(event) ?? null, event);
    }
  };
  const onUp = (event: PointerEvent) => {
    const press = down;
    if (!press || press.pointerId !== event.pointerId || !event.isPrimary) return;
    tryStart(event);
    const dropped = active ? pick?.(event) ?? null : null;
    const start = moved && !active && slipped(press, event) ? pick?.(press) ?? null : null;
    const isTap = !moved || start != null && start === pick?.(event);
    if (!isTap) lastDragEnd = event.timeStamp;
    const running = clear();
    if (running) running.finish(dropped);
    else if (isTap) tap?.(event, press);
  };
  const onCancel = (event: PointerEvent) => { if (down && down.pointerId === event.pointerId) cancel(); };
  // Touch pointerdown implicitly captures on the pressed square button; moving capture to `element`
  // fires a bubbling `lostpointercapture` from that child, which must not cancel the active drag.
  const onLostCapture = (event: PointerEvent) => { if (event.target === element && down && down.pointerId === event.pointerId) cancel(); };
  // A mouse can still click its original cell when a long swipe ends there.
  const onClick = (event: MouseEvent) => {
    if (event.detail > 0 && event.timeStamp - lastDragEnd < 120) {
      event.preventDefault(); event.stopImmediatePropagation();
      lastDragEnd = -Infinity;
    }
  };
  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onCancel);
  element.addEventListener('lostpointercapture', onLostCapture);
  element.addEventListener('click', onClick, true);
  doc?.defaultView?.addEventListener('blur', cancel);
  doc?.addEventListener('visibilitychange', onVisibility);
  // A new position ends a running drag. A still press stays a tap on the new position; its prepared drag is dropped.
  const endDrag = () => { if (active) cancel(); else drag = undefined; };
  return { pressed: () => !!down, cancel, endDrag, dispose() {
    cancel();
    doc?.defaultView?.removeEventListener('blur', cancel);
    doc?.removeEventListener('visibilitychange', onVisibility);
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onCancel);
    element.removeEventListener('lostpointercapture', onLostCapture);
    element.removeEventListener('click', onClick, true);
  } };
}
