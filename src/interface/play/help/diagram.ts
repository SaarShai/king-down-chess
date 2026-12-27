import { K, type Color, type PieceType } from '../../../rules/engine';
import { pieces } from '../texts';
import { pieceArt } from '../piece-art';

export function figure(type: PieceType, side: Color, king = side ? 'shadow' : 'spirit'): HTMLImageElement {
  const image = document.createElement('img');
  image.src = pieceArt(`${type === K ? `king-${king}` : pieces[type].name.toLowerCase()}-${side ? 'b' : 'w'}`);
  image.alt = '';
  return image;
}
