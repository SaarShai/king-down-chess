import './lineup-list.css';
import { LINEUPS_KEY, NAME_LIMIT } from './kept-lineups';
import { EMPTY, START, figureName, lineupSettings, type Action, type LineupChanged } from './lineup-settings';
import type { BotLineup } from './lineups';
import { pieceArt } from './piece-art';

interface PickLineup {
  order: string;
  load(order: string): void;
  show?(dialog: HTMLDialogElement): void;
  close?(): void;
}

/** The same scroll over the castle, the board and Settings. Only Settings selects a default. */
export function openLineupList(candidate: BotLineup | undefined, changed: LineupChanged, pick?: PickLineup) {
  const dialog = document.createElement('dialog'), head = document.createElement('header');
  const title = document.createElement('h1'), rows = document.createElement('div'), live = document.createElement('span');
  dialog.className = 'lineup-book';
  // Let the browser draw the serif at the device resolution, including while editing a name.
  dialog.dataset.pxt = 'no';
  dialog.setAttribute('aria-label', 'Lineups');
  dialog.toggleAttribute('data-choose', !!pick);
  title.textContent = 'Lineups'; title.tabIndex = -1;
  const close = () => { if (pick?.close) pick.close(); else dialog.close(); };
  head.append(title, button({ id: 'lineups-back', text: '', name: pick ? 'Close lineups' : 'Back to settings', press: close }));
  rows.className = 'lineup-rows';
  live.setAttribute('role', 'status');
  live.className = 'kd-sr';
  dialog.append(head, rows, live);
  const read = lineupSettings(candidate, changed, message => {
    if (dialog.open) { render(); live.textContent = message; }
  }, pick && { order: pick.order, load(order) { close(); pick.load(order); } });
  function button(action: Action, on?: boolean) {
    const key = document.createElement('button');
    key.type = 'button'; key.dataset.key = action.id;
    key.textContent = action.text; key.ariaLabel = action.name ?? action.text;
    if (on !== undefined) key.ariaPressed = String(on);
    key.addEventListener('click', action.press);
    return key;
  }
  function rename(key: HTMLButtonElement, old: string, save: (value: string) => void) {
    const field = document.createElement('input');
    field.type = 'text'; field.value = old; field.maxLength = NAME_LIMIT;
    field.autocomplete = 'off'; field.ariaLabel = 'Lineup name'; field.enterKeyHint = 'done';
    const commit = () => finish(false);
    const finish = (cancel: boolean) => {
      if (!field.isConnected) return;
      field.removeEventListener('blur', commit);
      const value = field.value.trim();
      field.replaceWith(key);
      if (!cancel && value && value !== old) save(value);
      else render();
    };
    field.addEventListener('keydown', event => {
      if (event.isComposing || !['Escape', 'Enter'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      finish(event.key === 'Escape'); key.focus({ preventScroll: true });
    });
    field.addEventListener('blur', commit, { once: true });
    key.replaceWith(field); field.focus(); field.select();
  }
  function render() {
    if (rows.querySelector('input')) return;
    const held = (document.activeElement as HTMLElement | null)?.dataset.key;
    const { items, last, start, error, presets } = read();
    const top = rows.scrollTop;
    rows.replaceChildren();
    const line = (text: string) => { const word = document.createElement('p'); word.textContent = text; rows.append(word); };
    if (!pick) {
      if (!items.length) line(EMPTY);
      if (last) { line(START); rows.append(button(last, !start)); }
    }
    const add = ({ title, choose, remove, order, on, rename: edit }: typeof items[number]) => {
      const row = document.createElement('div');
      if (choose && order) {
        const key = button(choose, on), figures = document.createElement('span'), label = document.createElement('b');
        key.className = 'load-row';
        label.textContent = title; key.replaceChildren(label);
        for (const letter of order) {
          const image = document.createElement('i');
          image.style.backgroundImage = `url("${pieceArt(figureName(letter) + '-w')}")`;
          figures.append(image);
        }
        key.append(figures); row.append(key);
        if (edit) {
          const pen = button({ id: 'pen-' + choose.id, text: '', name: 'Rename ' + title, press: () => rename(key, title, edit) });
          pen.className = 'lineup-pen'; row.append(pen);
        }
      } else row.append(title);
      if (remove) {
        const key = button(remove);
        if (choose) { key.className = 'lineup-ribbon'; key.textContent = ''; }
        row.append(key);
      }
      rows.append(row);
    };
    items.forEach(add);
    if (error) line(error);
    if (pick || last) { line('Set lineups'); presets.forEach(add); }
    rows.scrollTop = top;
    if (held) (rows.querySelector<HTMLElement>(`[data-key="${CSS.escape(held)}"]`) ?? title).focus({ preventScroll: true });
  }
  const sync = (event: StorageEvent) => { if (!event.key || event.key === LINEUPS_KEY) render(); };
  window.addEventListener('storage', sync);
  dialog.addEventListener('close', () => { window.removeEventListener('storage', sync); dialog.remove(); }, { once: true });
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  render();
  if (pick?.show) pick.show(dialog);
  else { document.body.append(dialog); dialog.showModal(); title.focus({ preventScroll: true }); }
}
