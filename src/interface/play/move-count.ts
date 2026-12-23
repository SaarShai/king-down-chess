/**
 * The one number for how far a match has gone, as chess players count: a move is one action of White and one of Black.
 * "Move 5" is the fifth pair, whichever side acts in it. A card and the move after it, both moves of Haste and a whole
 * Beast chain stay inside one move. A match from a position starts at move 1. If Black starts, that turn alone is move 1.
 * The result, Review, the turns log and the shared picture all read this. "Turn" stays the word for one side's go.
 */
import { moveNumbers } from '../../move-text';
import { moveNumber, type Color, type Position } from '../../rules/engine';

type Steps = readonly { pos: Pick<Position, 'turn'> }[];

/** The move that recorded step `step` belongs to. */
export const moveOf = (history: Steps, step: number): number => movesPlayed(history.slice(0, step + 1));
/** The number of the last move, or zero before the first. */
export const movesPlayed = (history: Steps): number => moveNumbers(history.map(({ pos }): Color => pos.turn)).at(-1) ?? 0;
/** The move that is now to be played. A position with no record (a newer engine's game) keeps its own number. */
export const moveNow = ({ history, pos }: { history: Steps; pos: Position }): number =>
  history.length ? movesPlayed([...history, { pos }]) : moveNumber(pos);
export const movesWord = (n: number): string => `${n} ${n === 1 ? 'move' : 'moves'}`;
