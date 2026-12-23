import { colorOf, sqName, typeOf, type Color, type PieceType, type Position } from '../../rules/engine';
import { newPieces } from './learning';
import { pulse } from './fx';

/** The nearest rank first, from left to right as the person sees it. */
export function armyGroups(board: Position['board'], side: Color, opening?: Position['board']) {
  const groups = new Map<PieceType, number[]>();
  for (let i = 0; i < 64; i++) {
    const square = side ? 63 - i : i, code = board[square], type = typeOf(code);
    if (!code || colorOf(code) !== side || !newPieces.has(type)) continue;
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type)!.push(square);
  }
  // A resume keeps the opening order. Only the squares change as pieces move.
  if (!opening || opening === board) return groups;
  const ordered = new Map<PieceType, number[]>();
  for (const type of armyGroups(opening, side).keys()) if (groups.has(type)) ordered.set(type, groups.get(type)!);
  for (const [type, squares] of groups) if (!ordered.has(type)) ordered.set(type, squares);
  return ordered;
}

/** A tap finds a piece. Touching its name never chooses a destination, even for a friendly push. */
export function nextOrigin(squares: number[], selected: number | null): number | null {
  if (!squares.length || squares.length === 1 && squares[0] === selected) return null;
  const index = selected === null ? -1 : squares.indexOf(selected);
  return squares[(index + 1) % squares.length];
}

interface Finder {
  opening: Position['board'];
  side: Color;
  image(type: PieceType): HTMLImageElement;
  label(type: PieceType): string;
  preview(square?: number): void;
  choose(square: number | null): void;
}

/** Hold a portrait and slide across the row. The preview is transient and never edits the draft. */
export function pieceFinder({ side, opening, image, label, preview, choose }: Finder) {
  const root = document.createElement('div');
  root.className = 'piece-finder';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Find your new pieces. Tap to select. Hold and slide to look.');
  const keys = new Map<PieceType, HTMLButtonElement>();
  let held: { id: number; at: number; key?: HTMLButtonElement; moved: boolean; listeners: AbortController } | undefined;
  let positions = new Map<PieceType, number[]>(), selected: number | null = null;
  function look(key?: HTMLButtonElement) {
    if (!held || held.key === key) return;
    if (held.key) { held.key.removeAttribute('data-looking'); held.moved = true; }
    held.key = key;
    if (!key) { preview(); return; }
    key.setAttribute('data-looking', '');
    const squares = positions.get(Number(key.dataset.piece) as PieceType)!;
    preview(nextOrigin(squares, selected) ?? squares[0]);
    pulse('tick');
  }
  function activate(key: HTMLButtonElement) {
    if (root.inert || !root.isConnected) return;
    const squares = positions.get(Number(key.dataset.piece) as PieceType);
    if (squares) choose(nextOrigin(squares, selected));
  }
  function atPoint(event: PointerEvent) {
    const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('.piece-finder button');
    return key && root.contains(key) ? key : undefined;
  }
  function clear() {
    held?.listeners.abort();
    held?.key?.removeAttribute('data-looking');
    held = undefined;
  }
  function cancel() { clear(); preview(); }
  function release(event: PointerEvent) {
    if (!held || held.id !== event.pointerId) return;
    const press = held, key = press.key;
    const tap = event.type === 'pointerup' && key && key === atPoint(event) && !press.moved && event.timeStamp - press.at < 330;
    clear();
    if (tap && key) activate(key);
    else preview();
  }
  root.oncontextmenu = event => event.preventDefault();
  root.onpointerdown = event => {
    if (held || event.button !== 0 || !event.isPrimary || root.inert) return;
    const key = atPoint(event);
    if (!key) return;
    const listeners = new AbortController(), { signal } = listeners;
    held = { id: event.pointerId, at: event.timeStamp, moved: false, listeners };
    // The first finger can lift before a second finger on the board. That is never a tap.
    document.addEventListener('pointerdown', cancel, { capture: true, signal });
    document.addEventListener('keydown', cancel, { capture: true, signal });
    window.addEventListener('blur', cancel, { signal });
    root.setPointerCapture(event.pointerId); look(key);
  };
  root.onpointermove = event => { if (held?.id === event.pointerId) look(atPoint(event)); };
  root.onpointerup = root.onpointercancel = root.onlostpointercapture = release;
  return {
    root,
    update(pos: Position, selection: number | null, canExplore: boolean) {
      root.inert = !canExplore;
      selected = selection;
      if (held && !canExplore) clear();
      positions = armyGroups(pos.board, side, opening);
      for (const [type, key] of keys) if (!positions.has(type)) { key.remove(); keys.delete(type); }
      for (const [type, squares] of positions) {
        let key = keys.get(type);
        if (!key) {
          key = document.createElement('button');
          key.type = 'button'; key.dataset.piece = String(type);
          key.dataset.origins = squares.join(' ');
          const figure = image(type), caption = document.createElement('span');
          figure.alt = ''; figure.draggable = false;
          caption.textContent = label(type);
          key.append(figure, caption);
          key.onclick = event => { if (!event.detail) activate(key!); };
          const order = [...positions.keys()];
          const next = order.slice(order.indexOf(type) + 1).find(t => keys.has(t));
          root.insertBefore(key, next == null ? null : keys.get(next)!);
          keys.set(type, key);
        }
        const active = selected != null && squares.includes(selected);
        const more = squares.length > 1 ? ' Tap again for the next one.' : '';
        key.setAttribute('aria-pressed', String(active));
        key.setAttribute('aria-label', `Find ${label(type)}. ${squares.map(sqName).join(', ')}.${more}`);
        key.title = `Select ${label(type)}.${more} Hold and slide to look.`;
        key.dataset.count = String(squares.length);
      }
      root.hidden = !positions.size;
      root.dataset.size = String(positions.size);
    },
  };
}
