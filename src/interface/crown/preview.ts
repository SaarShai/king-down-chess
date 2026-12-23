import { button } from '../ui/kit.js';
import { kingDisplayName } from '../../king-label';
import { resultShareEnvironment, sharePayload } from '../play/result-share';
import { shareAction } from '../play/result-share-control';
import { captionOf, type Picture } from './share';
import { drawPicture } from './postcard';
import './preview.css';

/** Show the very canvas that makes the file. Keep the original Menu and its focus targets intact. */
export function preview(open: HTMLButtonElement, card: Picture, announce: (s: string) => void) {
  const menu = open.closest<HTMLElement>('.game-menu');
  const heading = menu?.querySelector<HTMLElement>('.menu-head h3');
  if (!menu || !heading || menu.querySelector('.crown-preview')) return;
  const old = heading.textContent;
  const panel = document.createElement('section');
  panel.className = 'crown-preview';
  const caption = captionOf(card);
  const loading = document.createElement('p');
  loading.textContent = 'Preparing picture…';
  loading.setAttribute('role', 'status');
  const row = document.createElement('div');
  const back = button('Back to menu', { onPress: () => {
    panel.remove(); heading.textContent = old;
    (open.isConnected ? open : heading).focus({ preventScroll: true });
  } });
  row.append(back); panel.append(loading, row);
  menu.append(panel); heading.textContent = 'Share result'; heading.focus({ preventScroll: true });

  const image = document.createElement('canvas');
  image.setAttribute('role', 'img');
  const portrait = card.peer ? 'Both kings stand.' : 'The ' + (card.plain ? (card.dark ? 'black' : 'white') : kingDisplayName(card.king)) + ' king kneels.';
  image.setAttribute('aria-label', caption + ' ' + portrait);
  void drawPicture(image, card).catch(() => null).then(blob => {
    if (!panel.isConnected) return;
    if (blob) {
      loading.before(image);
      loading.textContent = 'Your moves stay private.';
    } else loading.textContent = caption;
    const env = resultShareEnvironment(blob);
    let canSend = false;
    try {
      canSend = !!env.share && (!blob || !!env.canShare?.({
        title: 'King Down', text: caption, files: [new File([blob], 'king-down-' + card.outcome + '.png', { type: 'image/png' })],
      }));
    } catch { /* A browser without file sharing can save the PNG. */ }
    if (!canSend) env.share = undefined;
    const label = blob ? canSend ? 'Share picture' : 'Save picture' : canSend ? 'Share text' : 'Copy text';
    const send = shareAction(label, () => sharePayload(card.outcome, caption, env), caption, announce);
    send.dataset.kind = 'main';
    row.append(send);
  });
}
