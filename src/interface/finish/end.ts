import { mark } from '../play/insignia';
import { pieceArt } from '../play/piece-art';
import { sceneURL } from './route';
import { SCENES, TRY_PIECES, type TryPiece } from './scenes';
import { sendScene } from './send';

export function face(piece: TryPiece) { return pieceArt(piece + '-w'); }

export function action(text: string, run: () => void, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'table-primary' : 'table-secondary';
  button.textContent = text;
  button.addEventListener('click', run);
  return button;
}

/** Keep the board and its last move visible. A portrait always opens a fresh position. */
export function finishScreen(screen: HTMLElement, piece: TryPiece, played: ReadonlySet<TryPiece>, play: () => void, open: (piece: TryPiece) => void) {
  const panel = document.createElement('section');
  panel.className = 'finish-panel';
  panel.setAttribute('aria-label', 'Checkmate');
  const line = document.createElement('strong');
  line.role = 'status';
  line.textContent = SCENES[piece].cheer;
  const gallery = document.createElement('div');
  gallery.className = 'finish-gallery';
  const title = document.createElement('span');
  title.textContent = played.size < TRY_PIECES.length ? 'Try another piece' : 'All seven Kings down';
  const list = document.createElement('div');
  list.className = 'finish-faces';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Play another piece');
  for (const [i, id] of TRY_PIECES.entries()) {
    const name = SCENES[id].name;
    const button = action('', () => open(id));
    button.className = 'finish-face';
    button.title = name;
    button.setAttribute('aria-label', played.has(id) ? 'Replay ' + name : 'Try ' + name);
    const portrait = document.createElement('i');
    portrait.style.setProperty('--face', (100 * i / (TRY_PIECES.length - 1)) + '%');
    button.append(portrait);
    if (id === piece) button.setAttribute('aria-current', 'true');
    if (played.has(id)) button.append(mark('tick'));
    list.append(button);
  }
  const actions = document.createElement('div');
  actions.className = 'first-actions';
  const again = action('Play', play, true);
  const send = action('Send', async () => {
    const result = await sendScene(piece);
    if (!panel.isConnected) return;
    if (result === 'copied') line.textContent = 'Link copied.';
    if (result === 'manual') {
      const input = document.createElement('input');
      input.type = 'url'; input.readOnly = true;
      input.setAttribute('aria-label', 'Copy link');
      input.value = sceneURL(piece);
      line.replaceChildren(input); input.focus(); input.select();
    }
  });
  send.prepend(mark('share'));
  again.prepend(mark('play'));
  actions.append(send, again);
  gallery.append(title, list);
  panel.append(line, gallery);
  screen.append(panel, actions);
  screen.setAttribute('data-finished', '');
  if (!screen.hasAttribute('data-finale')) again.focus({ preventScroll: true });
  return () => {
    screen.removeAttribute('data-finished');
    panel.remove(); actions.remove();
  };
}
