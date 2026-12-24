import { sqName, typeOf, type Move } from '../../rules/engine';
import { pieces } from './texts';

// Only describe the step at the finger. A Beast can still have many legal continuations.
export function landing(moves: readonly Move[], square: number, occupant: number) {
  const name = occupant ? pieces[typeOf(occupant)].name : '';
  const action = new Set(moves.map(m => m.shove ? 'Push' : m.swap ? 'Swap' :
    m.captures.length ? m.to === m.from ? 'Shoot' : 'Capture' : m.castle ? 'Castle' : 'Move'));
  const verb = action.size === 1 ? [...action][0] : 'Choose';
  return { word: verb, square: sqName(square), target: name };
}

type Box = { top: number; left: number; right: number; bottom: number };

/**
 * Where the caption stands: above the board, outside it, so that it never hides a square.
 * Without room above, it goes beside the board; with no room there either, to the top of the screen.
 */
export function dock(board: Box, size: { width: number; height: number }, view: { width: number; height: number }, gap = 6) {
  const centre = Math.max(size.width / 2 + gap, Math.min(view.width - size.width / 2 - gap, (board.left + board.right) / 2));
  if (board.top - gap >= size.height + gap) return { x: centre, y: board.top - gap - size.height, side: 'above' as const };
  if (view.width - board.right >= size.width + 2 * gap) return { x: board.right + gap + size.width / 2, y: Math.max(gap, board.top), side: 'beside' as const };
  if (board.left >= size.width + 2 * gap) return { x: board.left - gap - size.width / 2, y: Math.max(gap, board.top), side: 'beside' as const };
  return { x: centre, y: gap, side: 'top' as const };
}

/**
 * Touch drags. Away from a legal square, the held piece floats just above the finger.
 * On a legal square, the board marks the target and a caption names it from above the board.
 */
export function dragPreview(actor: HTMLImageElement, picture: (code: number) => HTMLImageElement, board: () => Box) {
  const held = document.createElement('div'), glass = document.createElement('div'), label = document.createElement('strong');
  const copy = document.createElement('span'), destination = document.createElement('span');
  held.className = 'drag-held';
  glass.className = 'drag-preview';
  held.setAttribute('aria-hidden', 'true');
  glass.setAttribute('aria-hidden', 'true');
  held.append(actor);
  copy.append(label, destination);
  glass.append(actor.cloneNode(), copy);
  glass.hidden = true;
  document.body.append(held, glass);
  const frame = board();
  let last: number | null | undefined, veiled: HTMLElement[] = [];
  // The header words that the caption would cut through fade while it stands, so no half word shows beside it.
  const veil = (over: DOMRect | null) => {
    for (const part of veiled) { part.style.opacity = ''; }
    veiled = over ? [...document.querySelectorAll<HTMLElement>('.play-opp, .play-menu-button')].filter(part => {
      const r = part.getBoundingClientRect();
      return r.width && r.left < over.right && r.right > over.left && r.top < over.bottom && r.bottom > over.top;
    }) : [];
    for (const part of veiled) { part.style.transition = 'opacity .12s'; part.style.opacity = '0'; }
  };
  return {
    move(event: PointerEvent, square: number | null, read: () => { moves: Move[]; occupant: number }) {
      const { clientX: x, clientY: y } = event;
      held.hidden = square != null;
      held.style.left = x + 'px';
      held.style.top = Math.max(3, y - 96) + 'px';
      if (square === last) return;
      last = square;
      glass.hidden = square == null;
      if (glass.lastElementChild !== copy) glass.lastElementChild?.remove();
      if (square == null) { veil(null); return; }
      const { moves, occupant } = read();
      const next = landing(moves, square, occupant);
      label.textContent = next.word + (next.target ? ' ' + next.target.toLowerCase() : '');
      destination.textContent = next.square;
      if (occupant) glass.append(picture(occupant));
      // Above the board the caption spans it like a banner, so no word of the header peeks out beside it.
      const view = { width: innerWidth, height: innerHeight };
      glass.style.width = Math.min(frame.right - frame.left, view.width - 12, 440) + 'px';
      let place = dock(frame, { width: glass.offsetWidth, height: glass.offsetHeight }, view);
      if (place.side === 'beside') { glass.style.width = ''; place = dock(frame, { width: glass.offsetWidth, height: glass.offsetHeight }, view); }
      glass.style.left = place.x + 'px';
      glass.style.top = place.y + 'px';
      veil(glass.getBoundingClientRect());
    },
    remove() { held.remove(); glass.remove(); veil(null); },
  };
}
