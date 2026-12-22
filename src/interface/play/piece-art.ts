/**
 * The still pictures of the pieces. Each figure has a painted picture (public/ui/pieces) and a pixel picture
 * (public/ui/pixel) with the same file name. The Pixel board style shows the pixel pictures, so a piece looks the same on
 * the board and beside it. main.ts sets the choice with the board style.
 */
let pixel = false;
export const setPixelArt = (on: boolean): void => { pixel = on; };
export const pixelArt = (): boolean => pixel;
/** The picture of a piece, for example 'knight-w' or 'king-frost-b'. */
export const pieceArt = (file: string): string => `/ui/${pixel ? 'pixel' : 'pieces'}/${file}.webp`;
