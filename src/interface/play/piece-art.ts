/**
 * The still pictures of the pieces. Each figure has a painted picture (public/ui/pieces) and a pixel picture
 * (public/ui/pixel) with the same file name. The Pixel board style shows the pixel pictures, so a piece looks the same on
 * the board and beside it. main.ts sets the choice with the board style.
 */
let pixel = false;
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
    image.src = pieceArt(name);
  }
}
export const pixelArt = (): boolean => pixel;
/** The picture of a piece, for example 'knight-w' or 'king-frost-b'. */
export const pieceArt = (file: string): string => `/ui/${pixel ? 'pixel' : 'pieces'}/${file}.webp`;
