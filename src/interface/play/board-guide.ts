import { button } from '../ui/kit.js';
import { mark } from './insignia';
import { sqName } from '../../rules/engine';

interface Item {
  control: HTMLElement;
  name: string;
  read(): void;
}
interface Index {
  screen: HTMLElement;
  board: HTMLElement;
  reader: HTMLElement;
  footer: HTMLElement;
  resources: Item[];
  label(square: number): string;
  read(square: number): void;
  all(): void;
  done(): void;
}

/** The actual board is the index. A modal keeps taps, drags and shortcuts out of the game. */
export function boardGuide(dialog: HTMLDialogElement, view: Index) {
  const { screen, board, reader, footer, resources } = view;
  const title = document.createElement('h2'), detail = document.createElement('span');
  title.append(mark('guide'), 'Guide');
  title.tabIndex = -1;
  const caption = document.createElement('div'), actions = document.createElement('div');
  caption.className = 'index-caption';
  actions.className = 'index-actions';
  const done = button('Done', { onPress: view.done });
  const all = button('All topics', { onPress: view.all });
  done.prepend(mark('tick'));
  all.append(mark('next'));
  actions.append(all, done);
  caption.append(title, detail);
  dialog.dataset.index = '';
  dialog.append(caption, actions);
  const targets = new Map<number, HTMLButtonElement>();
  function hit(name: string, read: () => void) {
    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'index-hit';
    key.setAttribute('aria-label', name);
    key.onclick = read;
    dialog.insertBefore(key, actions);
    return key;
  }
  const tools = resources.map(item => ({ target: item.control, key: hit(item.name, item.read) }));
  function place(node: HTMLElement, rect: DOMRect, dx = 0, dy = 0) {
    Object.assign(node.style, { left: rect.x + dx + 'px', top: rect.y + dy + 'px',
      width: rect.width - 2 * dx + 'px', height: rect.height - 2 * dy + 'px' });
  }
  function layout() {
    if (!dialog.hasAttribute('data-index') || !screen.isConnected) return;
    // A match gives each part its place (layout.ts): the caption on your scroll, the buttons where Undo and End turn stand.
    const table = screen.hasAttribute('data-log'), at = screen.getBoundingClientRect(), side = (name: string) => parseFloat(screen.style.getPropertyValue(`--t-${name}`)) || 0;
    const spot = (part: string) => new DOMRect(at.x + side(part + '-x'), at.y + side(part + '-y'), side(part + '-w'), side(part + '-h'));
    caption.toggleAttribute('data-paper', table);
    const box = footer.getBoundingClientRect(), clock = screen.querySelector('.play-clock')?.getBoundingClientRect();
    place(actions, box);
    const line = reader.getBoundingClientRect();
    const hand = screen.querySelector<HTMLElement>('.play-own')?.getBoundingClientRect();
    // In the tray the hand lies below the words: the caption stops above the cards (oak/tray.css). Sideways the cards stand higher than their row.
    const tops = screen.dataset.tray ? [...screen.querySelectorAll<HTMLElement>('.play-hand .play-card')].map(node => node.getBoundingClientRect()).filter(r => r.height).map(r => r.top) : [];
    const cards = tops.length ? Math.min(...tops) : undefined, portrait = screen.dataset.layout === 'portrait';
    const bottom = cards !== undefined ? Math.min(cards, box.top) : hand?.height && hand.top > line.y ? Math.min(hand.top, box.top) : box.top;
    const top = portrait ? Math.max(board.getBoundingClientRect().bottom, clock?.width ? clock.bottom + 2 : 0) : line.top;
    // The tray keeps the power and Guide discs at the right of the same band: the words stop before them.
    const discs = screen.dataset.tray ? [...screen.querySelectorAll<HTMLElement>('.play-own .play-power, .play-turn-buttons .play-book')]
      .map(node => node.getBoundingClientRect()).filter(r => r.width && r.top < bottom && r.bottom > top) : [];
    const right = Math.min(box.right, ...discs.map(r => r.left - 8));
    // In the tray, All topics and Done stand in the same band, so no button covers the names of the cards.
    const start = cards !== undefined && portrait && hand ? Math.max(top, hand.top + 10) : top; // below the beam of the tray
    const room = bottom - start, band = cards !== undefined && room >= 82; // one line and the buttons
    // A small phone has no room for both: the buttons take the place of the words, which a screen reader still has.
    const alone = cards !== undefined && !band && portrait && room >= 50;
    if (band || alone) place(actions, new DOMRect(box.x + (band ? 12 : 0), bottom - (band ? 54 : (room + 46) / 2), Math.max(0, right - box.x - (band ? 12 : 0)), 46));
    const end = band ? bottom - 58 : bottom;
    place(caption, new DOMRect(box.x, start, Math.max(0, right - box.x), Math.max(0, end - start)));
    caption.toggleAttribute('data-small', end - start < 68);
    caption.toggleAttribute('data-spoken', alone);
    if (table) {
      const wait = spot('wait'), log = spot('log');
      place(actions, wait);
      for (const [node, part] of [[all, 'undo'], [done, 'end']] as const) {
        const r = spot(part);
        place(node, new DOMRect(r.x - wait.x, r.y - wait.y, r.width, r.height));
        Object.assign(node.style, { position: 'absolute', gridColumn: 'auto' });
      }
      place(caption, new DOMRect(log.x, log.y, log.width, side('shut') - (screen.hasAttribute('data-stands') ? 10 : 0)));
      caption.toggleAttribute('data-small', true); caption.toggleAttribute('data-spoken', false);
    }
    const types = ['piece'];
    for (const { key, target } of tools) {
      // The name of a rival stands over the word of the power, so only the disc has a frame.
      const rect = (table && target.closest('.play-opp') && target.querySelector('.play-power-coin') || target).getBoundingClientRect();
      key.hidden = !rect.width || !rect.height;
      if (key.hidden) continue;
      if (target.classList.contains('play-power') && !types.includes('power')) types.push('power');
      if (target.classList.contains('play-card') && !types.includes('card')) types.push('card');
      // The frame of a power stands clear of its name. Below your own there is only the room above the cards.
      const under = cards !== undefined && target.closest('.play-own') ? Math.max(-6, Math.min(0, rect.bottom + 1 - cards)) : 0;
      if (target.classList.contains('play-power')) place(key, rect, table ? -2 : -8, under); else place(key, rect);
    }
    const last = types.pop();
    detail.textContent = 'Select a ' + (types.length ? types.join(', ') + ' or ' : '') + last + '.';
    const active = new Set<number>();
    for (const tile of board.querySelectorAll<SVGPolygonElement>('[data-name-square]')) {
      const sq = Number(tile.dataset.nameSquare);
      active.add(sq);
      let key = targets.get(sq);
      if (!key) {
        key = hit(view.label(sq) + ', ' + sqName(sq), () => view.read(sq));
        key.classList.add('index-tile');
        key.dataset.at = sqName(sq);
        targets.set(sq, key);
      }
      const rect = tile.getBoundingClientRect();
      place(key, rect);
      const matrix = tile.getScreenCTM();
      if (matrix && rect.width) {
        const points = Array.from(tile.points).map(p => p.matrixTransform(matrix));
        key.style.clipPath = 'polygon(' + points.map(p => (p.x - rect.left) + 'px ' + (p.y - rect.top) + 'px').join(',') + ')';
      }
    }
    for (const [sq, key] of targets) if (!active.has(sq)) { key.remove(); targets.delete(sq); }
  }
  const watch = new ResizeObserver(() => requestAnimationFrame(layout));
  for (const object of [screen, board, reader, footer]) watch.observe(object);
  const labels = new MutationObserver(layout);
  labels.observe(board, { subtree: true, childList: true });
  const stop = () => {
    watch.disconnect(); labels.disconnect();
    screen.removeAttribute('data-guide-index');
    dialog.removeAttribute('data-index');
  };
  screen.setAttribute('data-guide-index', '');
  dialog.addEventListener('close', stop, { once: true });
  layout();
  // A card that was just cancelled still springs back into the hand. Its frame follows until every card rests for 20 frames.
  const spot = () => tools.map(({ target }) => { const { x, y, width, height } = target.getBoundingClientRect(); return [x, y, width, height].join(); }).join(' ');
  let seen = spot(), still = 0;
  const follow = () => {
    if (!dialog.hasAttribute('data-index') || !screen.isConnected) return;
    const now = spot();
    if (now === seen) still++; else { seen = now; still = 0; layout(); }
    if (still < 20) requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  return stop;
}
