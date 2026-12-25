/**
 * A card is a thing in the hand. Pull it up and it leaves the tray: the squares where it can act light, and the nearest one
 * takes it. Let go anywhere else and it comes back. Hold it still and its page opens, the same page a tap opens: one reader.
 */
import { onFrame, pulse, reducedMotion, sound, Spring, tween, type Effect } from './fx';
import { off, pixel, poses, unit, whole } from '../motion/play';
import './oak/lift.css';

export interface CardHost {
  /** False while the card cannot be played now. It can still be read. */
  ready(): boolean;
  /** Arm the card. The squares that can take it. */
  lift(): readonly number[];
  square(at: number): DOMRect;
  drop(square: number): void;
  /** Put the armed card down again. */
  back(): void;
  /** Open the card's page, as a tap does. */
  read(): void;
  name: string;
}
const PULL = 12, HOLD = 330;

export function liftCard(card: HTMLButtonElement, screen: HTMLElement, host: CardHost) {
  let down: { id: number; x: number; y: number } | undefined, hold = 0, stop: ((square?: number) => void) | undefined, move: ((x: number, y: number) => void) | undefined, quiet = false;

  function read() {
    if (!down || stop) return;
    host.read(); quiet = true; pulse('light');
  }
  const shut = () => {};

  function carry(x: number, y: number) {
    const targets = host.lift();
    if (!targets.length) return;
    quiet = true; pulse('light');
    const from = card.getBoundingClientRect(), bounds = screen.getBoundingClientRect(), ghost = document.createElement('div'), aim = document.createElement('i');
    const face = card.querySelector('img')!.cloneNode() as HTMLElement, name = document.createElement('span');
    name.textContent = host.name; face.removeAttribute('style');
    ghost.className = 'card-carried'; ghost.setAttribute('aria-hidden', 'true'); ghost.append(face, name);
    Object.assign(ghost.style, { left: `${from.left - bounds.left}px`, top: `${from.top - bounds.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    aim.className = 'card-aim'; aim.hidden = true;
    screen.append(aim, ghost); card.dataset.carried = ''; screen.dataset.carrying = '';
    const boxes = targets.map(square => ({ square, box: host.square(square) }));
    const cx = from.left + from.width / 2, foot = from.bottom, sx = new Spring(0, 700, 40), sy = new Spring(0, 700, 40), size = new Spring(1, 420, 30), lean = new Spring(0, 260, 17);
    let over: number | undefined, last = x;
    // Pixel: the card stays under the finger on whole art pixels, upright, at its full size or at exactly half.
    const drawn = pixel() && !off(), half = () => size.to < .8;
    const draw = () => { if (drawn) { ghost.style.transform = `translate(${whole(sx.to)}px, ${whole(sy.to)}px)${half() ? ' scale(.5)' : ''}`; return; } ghost.style.transform = `translate(${sx.x}px, ${sy.x}px) rotate(${lean.x}deg) scale(${size.x})`; };
    const frame: Effect = onFrame(dt => { sx.step(dt); sy.step(dt); size.step(dt); lean.to *= .86; lean.step(dt); draw(); });
    move = (px, py) => {
      // The foot of the card points at the square, above the finger.
      const tipY = py - 34;
      let best: (typeof boxes)[number] | undefined, least = Infinity;
      for (const item of boxes) {
        const { box } = item, d = Math.hypot(px - box.left - box.width / 2, tipY - box.top - box.height / 2) / box.width;
        if (d < least) { least = d; best = item; }
      }
      const next = least < .95 ? best : undefined;
      if (next?.square !== over) {
        over = next?.square; aim.hidden = !next;
        if (next) { const { box } = next; Object.assign(aim.style, { left: `${box.left - bounds.left}px`, top: `${box.top - bounds.top}px`, width: `${box.width}px`, height: `${box.height}px` }); pulse('tick'); sound('tick'); }
      }
      const away = Math.min(1, Math.max(0, (from.top - tipY) / 90));
      size.to = 1 - .42 * away;
      const tx = next ? next.box.left + next.box.width / 2 : px, ty = next ? next.box.top + next.box.height * .12 : tipY;
      sx.to = tx - cx; sy.to = ty - foot;
      lean.to = Math.max(-16, Math.min(16, (px - last) * 1.5)); last = px;
      if (reducedMotion()) { sx.snap(sx.to); sy.snap(sy.to); size.snap(size.to); lean.snap(0); draw(); }
    };
    stop = square => {
      frame.cancel(); aim.remove(); delete screen.dataset.carrying; move = stop = undefined;
      const done = () => { ghost.remove(); delete card.dataset.carried; };
      if (square === undefined) {
        host.back(); sound('pass');
        const { x: ax } = sx, { x: ay } = sy, s = size.x, a = lean.x;
        if (reducedMotion()) { done(); return; }
        if (drawn) { const u = unit(), at = (k: number) => ({ x: Math.round(sx.to * k / u), y: Math.round(sy.to * k / u) }); ghost.style.transform = 'none'; poses(ghost, [at(.6), at(.2)], { done }); return; }
        tween(220, t => { ghost.style.transform = `translate(${ax * (1 - t)}px, ${ay * (1 - t)}px) rotate(${a * (1 - t)}deg) scale(${s + (1 - s) * t})`; }, { done });
        return;
      }
      const box = boxes.find(item => item.square === square)!.box, tx = box.left + box.width / 2 - cx, ty = box.top + box.height / 2 - foot + from.height * .1;
      const { x: ax } = sx, { x: ay } = sy, s = size.x;
      host.drop(square); pulse('medium');
      if (reducedMotion() || card.dataset.carried === 'ended') { done(); return; }
      if (drawn) { ghost.style.transform = `translate(${whole(tx)}px, ${whole(ty)}px) scale(.5)`; poses(ghost, [{ y: -8 }, { y: 2 }], { done }); return; }
      tween(190, t => { ghost.style.transform = `translate(${ax + (tx - ax) * t}px, ${ay + (ty - ay) * t}px) scale(${s * (1 - .72 * t)})`; ghost.style.opacity = String(Math.min(1, (1 - t) * 2)); }, { done });
    };
    drop = () => { const square = over; stop?.(square); };
    move(x, y);
  }
  let drop: () => void = () => {};

  card.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button || card.dataset.spent === 'true') return;
    down = { id: event.pointerId, x: event.clientX, y: event.clientY }; quiet = false;
    hold = window.setTimeout(read, HOLD);
    if (event.pointerType === 'mouse') card.setPointerCapture(event.pointerId);
  });
  card.addEventListener('dragstart', event => event.preventDefault());
  card.addEventListener('pointermove', event => {
    if (event.pointerId !== down?.id) return;
    const dx = event.clientX - down.x, dy = event.clientY - down.y;
    if (move) { move(event.clientX, event.clientY); return; }
    if (Math.hypot(dx, dy) > 8) clearTimeout(hold);
    // A finger that sweeps along the hand only looks at each card. Up, or out of the hand, takes the card along.
    const hand = card.parentElement!.getBoundingClientRect(), out = event.clientX < hand.left - 6 || event.clientX > hand.right + 6;
    if ((dy < -PULL && -dy > Math.abs(dx) * .6 || out || event.pointerType === 'mouse' && Math.hypot(dx, dy) > PULL) && host.ready()) { shut(); card.setPointerCapture(event.pointerId); carry(event.clientX, event.clientY); }
  });
  const end = (event: PointerEvent, cancelled: boolean) => {
    if (event.pointerId !== down?.id) return;
    down = undefined; clearTimeout(hold); shut();
    if (stop) { if (cancelled) stop(); else drop(); }
  };
  card.addEventListener('pointerup', event => end(event, false));
  card.addEventListener('pointercancel', event => end(event, true));
  card.addEventListener('contextmenu', event => event.preventDefault());
  // A pull or a long look is not a press.
  card.addEventListener('click', event => { if (quiet) { quiet = false; event.preventDefault(); event.stopImmediatePropagation(); } }, true);
}
