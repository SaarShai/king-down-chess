/**
 * Before End turn: would you really lose a piece? The engine answers with every legal capture of the other side, and counts the
 * exchange to its end. An even trade is silent, and so is a turn that has already won more than it can lose. It also sees another
 * piece of yours that would fall. Only against the Bot: a friend gets no help that the other player lacks.
 */
import type { GameRules } from '../../game-rules';
import { SHIPPED_VALUES } from '../../ai/piece-values';
import { K, colorOf, sqName, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { pieces, spentName } from './texts';
import { armKey, isDirect, type DraftTurn } from './turn';

export interface Warning {
  /** The square of the piece that you would lose. */
  at: number;
  /** The piece that can capture it. */
  from: number;
  /** One sentence for your scroll. */
  line: string;
}
/** The board that shows a warning (turn-guides.ts draws its marks). */
export const warnings = new WeakMap<HTMLElement, Warning>();
export function markWarning(board: HTMLElement, warning: Warning | null) { if (warning) warnings.set(board, warning); else warnings.delete(board); }
/** `marks`: the switch "Danger marks" in Settings, on from the start. */
export const warnsHere = ({ online, puzzle, marks = true }: { online: boolean; puzzle: boolean; marks?: boolean }) => marks && !online && !puzzle;

/** Less than this is an even trade: a Bishop for a Knight, a Rook for a Paladin. A pawn or a Guard is more. */
const EVEN = 60;
const worth = (code: number) => SHIPPED_VALUES[typeOf(code)] ?? 0;
const sum = (squares: readonly number[], pos: Position) => squares.reduce((n, sq) => n + (pos.board[sq] ? worth(pos.board[sq]) : 0), 0);

/** What a capture wins when both sides go on capturing there with their best choice, and stop when it does not pay. */
function gain(rules: GameRules, pos: Position, move: Move, deep = 0): number {
  const won = sum(move.captures, pos), after = rules.makeMove(pos, move);
  if (!after.board[move.to]) return won - (move.selfRemove ? worth(pos.board[move.from]) : 0); // a Paladin leaves too
  if (after.turn === pos.turn || deep > 6) return won;
  let back = 0;
  for (const reply of rules.legalMoves(after)) if (!armKey(reply) && reply.captures.includes(move.to)) back = Math.max(back, gain(rules, after, reply, deep + 1));
  return won - back;
}
/** What this turn has already won on the board. A piece that came back or was promoted counts nothing: you would lose it again. */
const taken = (steps: DraftTurn['steps']) => steps.reduce((n, { before, move }) => n + sum(move.captures, before) - (move.selfRemove ? worth(before.board[move.from]) : 0), 0);

type Turn = Pick<DraftTurn, 'steps' | 'previewMove' | 'position' | 'now'>;
const known = new WeakMap<Position, Warning | null>();
/** The answer for a turn that can end now. Null: nothing of yours falls, or the other side has no move. */
export function turnWarning(rules: GameRules, draft: Turn, side: Color): Warning | null {
  const pos = draft.position, kept = known.get(pos);
  if (kept !== undefined) return kept;
  const steps = draft.previewMove ? [...draft.steps, { before: draft.now, move: draft.previewMove }] : draft.steps;
  const found = look(rules, pos, steps, side);
  known.set(pos, found);
  return found;
}
/** A mark moves nothing. */
const acts = ({ move }: DraftTurn['steps'][number]) => !move.pass && !(isDirect(move) && move.drop == null && move.promo == null);
function look(rules: GameRules, pos: Position, steps: DraftTurn['steps'], side: Color): Warning | null {
  const last = [...steps].reverse().find(acts)?.move;
  if (!last) return null; // after a mark alone your move is still to come
  // A turn that could go on ends with a pass, as End turn does.
  const pass = pos.turn === side ? rules.legalMoves(pos).find(move => move.pass) : undefined, theirs = pass ? rules.makeMove(pos, pass) : pos;
  if (theirs.turn === side) return null;
  const won = taken(steps), mine = (sq: number) => !!theirs.board[sq] && colorOf(theirs.board[sq]) === side && typeOf(theirs.board[sq]) !== K;
  // The dearest capture first: a capture that wins less than the worst one so far needs no count. A plain move stands before a card or a power.
  const captures = rules.legalMoves(theirs).filter(move => move.captures.some(mine)).map(move => ({ move, most: sum(move.captures, theirs), armed: !!armKey(move) }))
    .sort((a, b) => b.most - a.most || +a.armed - +b.armed);
  const falls: { move: Move; armed: boolean; net: number }[] = [], least = won + EVEN; let most = least;
  for (const capture of captures) {
    if (capture.most <= Math.max(least, most - EVEN)) break;
    const net = gain(rules, theirs, capture.move);
    if (net > least) { falls.push({ ...capture, net }); most = Math.max(most, net); }
  }
  // Two captures that cost about the same: the words name the plain one, then the piece that has just moved.
  // `here`: the piece that the words of this turn name. A shot leaves it on its own square.
  const here = [last.to, last.from].find(mine), worst = falls.filter(fall => fall.net > most - EVEN).sort((a, b) => +a.armed - +b.armed || +b.move.captures.includes(here!) - +a.move.captures.includes(here!))[0]?.move;
  if (!worst) return null;
  const at = worst.captures.reduce((best, sq) => worth(theirs.board[sq]) > worth(theirs.board[best]) ? sq : best), by = armKey(worst) ? ` with ${spentName(worst)}` : '';
  // Two pieces of that kind: the words say which one. Only your own piece has a mark on the board.
  const code = theirs.board[worst.from], who = pieces[typeOf(code)].name + (theirs.board.filter(other => other === code).length > 1 ? ` on ${sqName(worst.from)}` : '');
  return { at, from: worst.from, line: `Their ${who} can capture ${at === here ? 'it here' : `your ${pieces[typeOf(theirs.board[at])].name} on ${sqName(at)}`}${by}.` };
}

/** Both go with the old line in main.ts. */
export const warnOn = true;
export const showWarning = (board: HTMLElement, _finish: HTMLElement, warning: Warning | null) => markWarning(board, warning);
