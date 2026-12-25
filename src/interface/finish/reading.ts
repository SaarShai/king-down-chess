import { A, G, K, N, NAMES, P, PLAIN_KINGS, R, sqName, typeOf, type PieceType } from '../../rules/engine';
import { pieces } from '../play/texts';
import { pieceArt } from '../play/piece-art';
import type { DraftTurn } from '../play/turn';
import { SCENES, type TryPiece } from './scenes';

/** The rock giant is a Rook. Pair the nouns in the prompt with the figures on this board.
 * No square or move in the key. The Beast has its three capture slots instead. */
export const actors: Record<Exclude<TryPiece, 'beast'>, readonly (readonly [PieceType, 0 | 1])[]> = {
  archer: [[R, 1], [K, 1]],
  ogre: [[G, 1], [R, 0]],
  paladin: [[N, 1]],
  knight: [[P, 1], [K, 1]],
  maester: [[R, 0]],
  guard: [[K, 0]],
};

export function showActors(screen: HTMLElement, piece: keyof typeof actors) {
  const list = document.createElement('div');
  list.className = 'first-chain finish-cast';
  list.setAttribute('aria-hidden', 'true');
  for (const [type, side] of [[SCENES[piece].type, 0] as const, ...actors[piece]]) {
    const figure = document.createElement('div'), image = document.createElement('img');
    const name = type === K ? 'king-' + PLAIN_KINGS[side].toLowerCase() : NAMES[type];
    image.src = pieceArt(name + (side ? '-b' : '-w'));
    image.alt = '';
    figure.dataset.army = side ? 'black' : 'white';
    figure.append(image, pieces[type].name);
    list.append(figure);
  }
  screen.append(list);
  return () => list.remove();
}

/** Read the staged action, including a miss. Only End turn can reveal the result. */
export function actionLine(turn: DraftTurn) {
  const step = turn.steps[0];
  if (!step) return;
  const { before, move } = step;
  const name = (sq: number) => pieces[typeOf(before.board[sq])].name;
  const actor = name(move.from), type = typeOf(before.board[move.from]);
  if (move.shove) return actor + ' shoves the ' + name(move.shove.from) + '.';
  if (move.swap) return actor + ' swaps with the ' + name(move.to) + '.';
  if (move.captures.length) {
    const victim = name(move.captures[0]);
    if (move.selfRemove) return actor + ' and ' + victim + ' both fall.';
    return actor + (type === A ? ' shoots the ' : ' captures the ') + victim + '.';
  }
  if (type === G && turn.game.inCheck) return 'Guard blocks the check.';
  return actor + (type === N ? ' jumps to ' : ' steps to ') + sqName(move.to) + '.';
}
