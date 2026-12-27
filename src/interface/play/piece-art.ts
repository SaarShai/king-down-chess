/**
 * The still pictures of the pieces. Each figure has a painted picture (public/ui/pieces) and a pixel picture
 * (public/ui/pixel) with the same file name. The Pixel board style shows the pixel pictures, so a piece looks the same on
 * the board and beside it. The cards and the rival's portrait have pixel pictures too (public/ui/pixel-art). main.ts sets
 * the choice with the board style.
 */
let pixel = false;
const PAINTED_CARD = /\/ui\/(?:cards|card-faces|hand)\/([a-z]+)\.webp/, PIXEL_CARD = /\/ui\/pixel-art\/card-([a-z]+)\.webp/;
export function setPixelArt(on: boolean): void {
  if (on === pixel) return;
  pixel = on;
  if (typeof document === 'undefined') return;
  // Update existing portraits and the tray without rebuilding controls, the hand or an open draft.
  const from = on ? '/ui/pieces/' : '/ui/pixel/';
  for (const image of document.querySelectorAll<HTMLImageElement>(`img[src^="${from}"]`)) {
    const name = image.getAttribute('src')!.slice(from.length, -'.webp'.length);
    if (!/^[a-z-]+-[wb]$/.test(name)) continue;
    image.style.visibility = '';
    const part = /kd-paper-diorama-(win|lose|draw)/.exec(image.className)?.[1], art = pieceArt(name);
    image.src = part === 'lose' ? kneelArt(art) : part ? poseArt(part === 'win' ? 'cheer' : 'greet', art) : art;
  }
  if (!on) for (const image of document.querySelectorAll<HTMLImageElement>('img[class*=kd-paper-diorama]')) image.src = image.getAttribute('src')!.replace(/\/ui\/pixel-art\/(?:knee|cheer|greet)-/, '/ui/pieces/');
  for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/ui/card"], img[src^="/ui/hand/"], img[src^="/ui/pixel-art/card-"]')) {
    const file = cardArt(image.getAttribute('src')!);
    image.src = image.closest('.play-hand') ? file.replace('/card-faces/', '/hand/') : file; // the hand has its own crop
  }
  for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/interface/computer-king-"], img[src^="/ui/pixel-art/bot-"]')) image.src = botArt(image.getAttribute('src')!);
  for (const image of document.querySelectorAll<HTMLImageElement>(on ? 'img[src^="/ui/marks/"], img[src^="/ui/powers/"]' : 'img[src^="/ui/pixel-art/medal-"]')) {
    image.src = image.getAttribute('src')!.replace(/^\/ui\/(?:marks\/|powers\/|pixel-art\/medal-)/, on ? '/ui/pixel-art/medal-' : '/ui/marks/');
  }
  // The deal of the rival marks its faces as important; the other look keeps that, or the backs of the cards show.
  for (const { style } of document.querySelectorAll<HTMLElement>('.play-rival-mark')) style.setProperty('background-image', cardArt(style.backgroundImage), style.getPropertyPriority('background-image'));
}
/** The picture of a card in the current board style, from either file (or a CSS value that holds one). */
export const cardArt = (file: string): string => pixel
  ? file.replace(/\/ui\/(?:card-faces|hand)\/(giftring|crashlanding)\.webp/, '/ui/pixel-art/card-$1-small.webp').replace(PAINTED_CARD, '/ui/pixel-art/card-$1.webp')
  : file.replace(/card-(giftring|crashlanding)-small\.webp/, 'card-$1.webp').replace(PIXEL_CARD, '/ui/card-faces/$1.webp');
/** The winner with his arm up, or a king of a draw with his crown in his hand. Both files leave room above the head. */
export const poseArt = (pose: 'cheer' | 'greet', file: string): string => file.replace(/^\/ui\/pixel\/(?=king-[a-z]+-[wb]\.webp)/, `/ui/pixel-art/${pose}-`);
/** The small face of a Bot, from either file. */
export const botArt = (file: string): string => pixel ? file.replace(/^\/interface\/computer-king-(\d)-\d+/, '/ui/pixel-art/bot-$1') : file.replace(/^\/ui\/pixel-art\/bot-(\d)/, '/interface/computer-king-$1-96');
/** The beaten king of a result: the pixel king kneels beside his crown. */
export const kneelArt = (file: string): string => file.replace(/^\/ui\/pixel\/(?=king-[a-z]+-[wb]\.webp)/, '/ui/pixel-art/knee-');
/** A pixel king without his crown, or the crown alone, on the canvas of his standing picture. */
export const crownArt = (part: 'bare' | 'crown', file: string): string => file.replace('/ui/pixel/king-', `/ui/pixel-art/${part}-king-`);
export const pixelArt = (): boolean => pixel;
/** The picture of a piece, for example 'knight-w' or 'king-frost-b'. */
export const pieceArt = (file: string): string => `/ui/${pixel ? 'pixel' : 'pieces'}/${file}.webp`;
