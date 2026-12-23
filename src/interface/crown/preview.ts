import { button } from '../ui/kit.js';
import { kingDisplayName } from '../../king-label';
import { resultShareEnvironment, sharePayload } from '../play/result-share';
import { shareAction } from '../play/result-share-control';
import { captionOf, type Picture } from './share';
import { drawPicture } from './postcard';
import { printPng } from './encode';
import { phonePicture, readyPicture } from './transfer';
import './preview.css';

/** Retain the PNG and a small copy for the button. The full-resolution backing
 * store can be released before the next game. */
export async function thumbnail(body: HTMLElement, card: Picture, announce: (line: string) => void) {
  // During a film the score is still under the painting. Let the board
  // settle before building the print. A skipped or still result starts now.
  if (body.closest('[data-finale=play]')) await new Promise(resolve => setTimeout(resolve, 320));
  if (!body.isConnected) return;
  const tall = phonePicture(innerWidth, innerHeight, matchMedia('(pointer: coarse)').matches);
  const source = document.createElement('canvas');
  const png = await drawPicture(source, card, tall, printPng);
  if (!png || !body.isConnected) return;
  const print = document.createElement('canvas');
  print.width = 144;
  print.height = 108;
  const brush = print.getContext('2d', { willReadFrequently: true });
  if (!brush) return;
  brush.imageSmoothingQuality = 'high';
  // Show the kneeling king against the sky. Lettering on a 48px print
  // would be unreadable. The sheet still receives the whole painting.
  const [y, w, h] = tall ? [325, 1000, 750] : [106, 640, 480];
  // Restore the crop from the actual file. The compositor can discard the
  // hidden canvas while the full-screen fall and the board are both alive.
  const crop = typeof createImageBitmap === 'function' ? await createImageBitmap(png, 0, y, w, h,
    { resizeWidth: 144, resizeHeight: 108, resizeQuality: 'high' }).catch(() => null) : null;
  if (crop) { brush.drawImage(crop, 0, 0, 144, 108); crop.close(); }
  else brush.drawImage(source, 0, y, w, h, 0, 0, 144, 108);
  source.width = 0;
  const still = new Image();
  still.alt = ''; still.draggable = false;
  still.src = print.toDataURL('image/webp', .94);
  const picture = await still.decode().then(() => still, () => print);
  if (!body.isConnected) return;
  picture.setAttribute('aria-hidden', 'true');

  const transfer = readyPicture(card.outcome, png);
  const share = button('Share', { onPress: async () => {
    if (share.getAttribute('aria-busy') === 'true') return;
    share.setAttribute('aria-busy', 'true');
    const status = await transfer.send();
    share.removeAttribute('aria-busy');
    if (!share.isConnected || status === 'cancelled') return;
    announce(status === 'failed' ? 'Could not share. Try Share result in Menu.'
      : status === 'shared' ? 'Result shared.' : 'Saving picture.');
  } });
  share.className = 'crown-print';
  share.dataset.shape = tall ? 'tall' : 'wide';
  share.title = transfer.native ? 'Share picture and game link' : 'Save picture';
  share.prepend(picture);
  body.append(share);
}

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
    const transfer = blob && readyPicture(card.outcome, blob, caption, env);
    const label = transfer ? transfer.native ? 'Share picture' : 'Save picture' : env.share ? 'Share text' : 'Copy text';
    const send = shareAction(label, transfer?.send ?? (() => sharePayload(card.outcome, caption, env)), caption, announce);
    send.dataset.kind = 'main';
    row.append(send);
  });
}
