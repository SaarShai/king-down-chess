/**
 * The still pictures of the pieces. Each figure has a painted picture (public/ui/pieces) and a pixel picture
 * (public/ui/pixel) with the same file name. The Pixel board style shows the pixel pictures, so a piece looks the same on
 * the board and beside it. The cards and the rival's portrait have pixel pictures too (public/ui/pixel-art). main.ts sets
 * the choice with the board style.
 */
let pixel = false;
const PAINTED_CARD = /\/ui\/(?:cards|card-faces)\/([a-z]+)\.webp/, PIXEL_CARD = /\/ui\/pixel-art\/card-([a-z]+)\.webp/;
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
    image.src = image.classList.contains('kd-paper-diorama-lose') ? kneelArt(pieceArt(name)) : pieceArt(name);
  }
  if (!on) for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/ui/pixel-art/knee-"]')) image.src = image.getAttribute('src')!.replace('/ui/pixel-art/knee-', '/ui/pieces/');
  for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/ui/card"], img[src^="/ui/pixel-art/card-"]')) image.src = cardArt(image.getAttribute('src')!);
  for (const image of document.querySelectorAll<HTMLImageElement>('img[src^="/interface/computer-king-"], img[src^="/ui/pixel-art/bot-"]')) image.src = botArt(image.getAttribute('src')!);
  for (const mark of document.querySelectorAll<HTMLElement>('.play-rival-mark')) mark.style.backgroundImage = cardArt(mark.style.backgroundImage);
}
/** The picture of a card in the current board style, from either file (or a CSS value that holds one). */
export const cardArt = (file: string): string => pixel ? file.replace(PAINTED_CARD, '/ui/pixel-art/card-$1.webp') : file.replace(PIXEL_CARD, '/ui/cards/$1.webp');
/** The small face of a Bot, from either file. */
export const botArt = (file: string): string => pixel ? file.replace(/^\/interface\/computer-king-(\d)-\d+/, '/ui/pixel-art/bot-$1') : file.replace(/^\/ui\/pixel-art\/bot-(\d)/, '/interface/computer-king-$1-96');
/** The beaten king of a result: the pixel king kneels beside his crown. */
export const kneelArt = (file: string): string => file.replace(/^\/ui\/pixel\/(?=king-[a-z]+-[wb]\.webp)/, '/ui/pixel-art/knee-');
/** A pixel king without his crown, or the crown alone, on the canvas of his standing picture. */
export const crownArt = (part: 'bare' | 'crown', file: string): string => file.replace('/ui/pixel/king-', `/ui/pixel-art/${part}-king-`);
export const pixelArt = (): boolean => pixel;
/** The picture of a piece, for example 'knight-w' or 'king-frost-b'. */
export const pieceArt = (file: string): string => `/ui/${pixel ? 'pixel' : 'pieces'}/${file}.webp`;
