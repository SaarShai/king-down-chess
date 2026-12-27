import { cardArt } from './piece-art';
/** The hand, setup and chapter tiles show a small painting. Keep the full image for the reader. */
export const cardPicture = (art = 'ui/cards/back.webp') => cardArt('/' + art.replace('ui/cards/', 'ui/card-faces/'));
