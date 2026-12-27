import { PLAIN_KINGS } from '../../rules/engine';
import type { TacticPuzzle } from '../../puzzles/types';
import { cardPicture } from '../play/card-picture';
import { pieceArt } from '../play/piece-art';

/**
 * The pictures of a Daily puzzle show the other side, so they never give the first move away. The subject of a puzzle
 * (`category`) is the piece that moves first in half of the puzzles. Only a task that names your own piece shows it.
 */
const other = (puzzle: TacticPuzzle): 0 | 1 => puzzle.fen.split(' ')[1] === 'b' ? 0 : 1;

/** The strongest first. The King comes before the pawn: he is the better picture. */
const PIECES = [['q', 'queen'], ['s', 'beast'], ['o', 'ogre'], ['l', 'paladin'], ['m', 'maester'], ['a', 'archer'], ['r', 'rook'], ['g', 'guard'], ['b', 'bishop'], ['n', 'knight'], ['k', 'king'], ['p', 'pawn']] as const;
type Figure = typeof PIECES[number][1];

/** The figures of the other side on the board, the strongest first. */
function theirs(puzzle: TacticPuzzle): Figure[] {
  const side = other(puzzle), board = puzzle.fen.split(' ')[0];
  return PIECES.filter(([letter]) => board.includes(side ? letter : letter.toUpperCase())).map(([, name]) => name);
}

function art(puzzle: TacticPuzzle, figure: Figure): string {
  const side = other(puzzle), king = puzzle.rules.kings?.[side]?.king ?? PLAIN_KINGS[side];
  return pieceArt(`${figure === 'king' ? 'king-' + king.toLowerCase() : figure}-${side ? 'b' : 'w'}`);
}

/** Beside the task: whom the goal is about, their King for a checkmate or a draw, the best piece to capture, or the piece to run from. */
export function goalPicture(puzzle: TacticPuzzle): string {
  const own = (figure: string) => pieceArt(`${figure}-${other(puzzle) ? 'w' : 'b'}`);
  switch (puzzle.goal) {
    case 'chain-win': case 'material-win': case 'stay-alive': return art(puzzle, theirs(puzzle)[0]);
    case 'capture-queen': return art(puzzle, 'queen');
    case 'save-queen': return own('queen');
    case 'crown-pawn': return own('pawn');
    case 'stuck': { const side = other(puzzle) ? 0 : 1; return own(`king-${(puzzle.rules.kings?.[side]?.king ?? PLAIN_KINGS[side]).toLowerCase()}`); }
    default: return art(puzzle, 'king');
  }
}

/** One figure for each row, all different if the rows allow it; an earlier figure of a row is the better one. */
const different = (rows: readonly Figure[][], shown: readonly Figure[] = []): Figure[] | undefined => {
  if (shown.length === rows.length) return [...shown];
  for (const figure of rows[shown.length]) {
    const all = shown.includes(figure) ? undefined : different(rows, [...shown, figure]);
    if (all) return all;
  }
  return undefined;
};

/** On the start page: whom you meet, each figure once. The goal would show the same King two or three times on most days. A card puzzle has its closed card. */
export function sealPictures(puzzles: readonly TacticPuzzle[]): string[] {
  const rows = puzzles.filter(puzzle => puzzle.category !== 'card').map(theirs), figures = different(rows) ?? rows.map(row => row[0]);
  return puzzles.map(puzzle => puzzle.category === 'card' ? cardPicture() : art(puzzle, figures.shift()!));
}
