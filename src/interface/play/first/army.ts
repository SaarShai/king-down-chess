import type { Game } from '../../../game';
import { A, K, NAMES, PLAIN_KINGS, S, typeOf } from '../../../rules/engine';
import { pieceArt } from '../piece-art';

/** Read the actual first deal, including the selected King. This never draws another army. */
export function backRank(game: Game) {
  const king = (game.rules.kings[0]?.king ?? PLAIN_KINGS[0]).toLowerCase();
  return Array.from(game.pos.board.slice(0, 8), code => {
    const type = typeOf(code), name = NAMES[type];
    return { name, file: (type === K ? 'king-' + king : name) + '-w', familiar: type === A || type === S };
  });
}

export function ranks(game: Game) {
  const row = document.createElement('div');
  row.className = 'first-chain first-army';
  row.setAttribute('role', 'img');
  const order = backRank(game);
  row.setAttribute('aria-label', 'Your lineup, from left to right. ' + order.map(p => p.name).join(', '));
  const label = document.createElement('strong');
  label.textContent = 'Your lineup';
  row.append(label);
  for (const { file, familiar } of order) {
    const slot = document.createElement('div'), figure = document.createElement('img');
    figure.src = pieceArt(file);
    figure.alt = '';
    slot.toggleAttribute('data-familiar', familiar);
    slot.append(figure);
    row.append(slot);
  }
  return row;
}
