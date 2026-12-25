import { sqName, type Color } from '../../rules/engine';
import { isDirect, type DraftTurn } from './turn';

/** The most squares that one sentence names. A Queen in the open would take half a minute to hear. */
const MOST = 8;
const list = (squares: number[]) => {
  const named = squares.slice(0, MOST).map(sqName), more = squares.length - named.length;
  return more > 0 ? `${named.join(', ')} and ${more} more` : named.length > 1 ? `${named.slice(0, -1).join(', ')} or ${named.at(-1)}` : named[0];
};

/**
 * The marks on the board, in words for a screen reader. Without them a player who does not see the marks must try 64 squares.
 * With a piece: where it can go now. With a power or a card and no piece yet: the squares that it accepts first.
 */
export function whereLine(draft: DraftTurn, source: number | null): string {
  if (source == null) {
    const actors = [...new Set(draft.armedMoves.map(m => m.from))];
    if (!actors.length) return '';
    return `${draft.armedMoves.every(isDirect) ? 'Choose' : 'Choose the piece on'} ${list(actors)}.`;
  }
  const captures: number[] = [], pushes: number[] = [], moves: number[] = [];
  for (const square of draft.targets(source)) {
    const [move] = draft.at(source, square);
    (move.captures.includes(square) ? captures : move.shove ? pushes : moves).push(square);
  }
  return [captures.length && `It can capture on ${list(captures)}.`, pushes.length && `It can push the piece on ${list(pushes)}.`,
    moves.length && `It can go to ${list(moves)}.`].filter(Boolean).join(' ');
}

/** What a puzzle asks and which side you have. On the screen both stand above the board; a screen reader meets them after 64 squares. */
export const taskLine = (player: Color, prompt: string) => `You play ${player ? 'Black' : 'White'}. ${prompt}`;
