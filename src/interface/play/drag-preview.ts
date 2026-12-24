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

export function dragPreview(actor: HTMLImageElement, picture: (code: number) => HTMLImageElement) {
  const glass = document.createElement('div'), label = document.createElement('strong');
  const copy = document.createElement('span'), destination = document.createElement('span');
  glass.className = 'drag-preview';
  glass.setAttribute('aria-hidden', 'true');
  copy.append(label, destination);
  glass.append(actor, copy);
  document.body.append(glass);
  let last: number | null | undefined;
  return {
    move(event: PointerEvent, square: number | null, read: () => { moves: Move[]; occupant: number }) {
      const { clientX: x, clientY: y } = event;
      if (square !== last) {
        last = square;
        glass.toggleAttribute('data-legal', square != null);
        if (glass.lastElementChild !== copy) glass.lastElementChild?.remove();
        if (square != null) {
          const { moves, occupant } = read();
          const next = landing(moves, square, occupant);
          label.textContent = next.word + (next.target ? ' ' + next.target.toLowerCase() : '');
          destination.textContent = next.square;
          if (occupant) glass.append(picture(occupant));
        }
      }
      const centre = Math.max(97, Math.min(innerWidth - 97, x));
      glass.style.left = (square == null ? x : centre) + 'px';
      glass.style.top = Math.max(3, y - 113) + 'px';
      glass.style.setProperty('--point', Math.max(-75, Math.min(x - centre, 75)) + 'px');
    },
    remove() { glass.remove(); },
  };
}
