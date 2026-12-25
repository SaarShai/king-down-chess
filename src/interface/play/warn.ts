/**
 * `?warn=1`: before End turn the game says whether the piece that you have just moved can be captured. Off without the option.
 * The engine answers: every legal capture of the other side counts, with a plain move first and a card or a power after it.
 */
import './warn.css';
import type { GameRules } from '../../game-rules';
import { colorOf, typeOf, type Color, type Move } from '../../rules/engine';
import { pieces, spentName } from './texts';
import { armKey, isDirect, type DraftTurn } from './turn';

export const warnOn = new URLSearchParams(globalThis.location?.search ?? '').get('warn') === '1';

export interface Warning {
  /** The square of the piece that you have just moved. */
  at: number;
  /** The pieces that can capture it now. None: it is safe. */
  from: readonly number[];
  /** At most five words. */
  line: string;
}
/** The board that shows a warning (turn-guides.ts draws its marks). */
export const warnings = new WeakMap<HTMLElement, Warning>();

/** The squares where the piece of this step can stand now: a shot and a touch leave it on its own square. A mark moves nothing. */
const places = (move: Move) => isDirect(move) && move.drop == null && move.promo == null || move.pass ? [] : [move.to, move.from];

/** The answer for a turn that can end now. Null: no piece has moved, it has left the board, or the other side has no move. */
export function turnWarning(rules: GameRules, draft: Pick<DraftTurn, 'steps' | 'previewMove' | 'position'>, side: Color): Warning | null {
  const pos = draft.position, moves = [...draft.steps.map(step => step.move), ...(draft.previewMove ? [draft.previewMove] : [])];
  const last = moves.reverse().find(move => places(move).length);
  const at = last && places(last).find(sq => pos.board[sq] && colorOf(pos.board[sq]) === side);
  if (at == null) return null;
  // A turn that could go on ends with a pass, as End turn does.
  const pass = pos.turn === side ? rules.legalMoves(pos).find(move => move.pass) : undefined;
  const theirs = pass ? rules.makeMove(pos, pass) : pos;
  if (theirs.turn === side) return null;
  const replies = rules.legalMoves(theirs);
  if (!replies.length) return null;
  const takes = replies.filter(move => move.captures.includes(at)), plain = takes.filter(move => !armKey(move));
  const from = [...new Set((plain.length ? plain : takes).map(move => move.from))];
  const who = !from.length ? '' : !plain.length ? spentName(takes[0]) : from.length > 1 ? `${from.length} pieces` : pieces[typeOf(theirs.board[from[0]])].name;
  return { at, from, line: who ? `${who} can capture it.` : 'Safe here.' };
}

/** The line stands inside End turn, below its name: the button keeps its size, so nothing moves. */
export function showWarning(board: HTMLElement, finish: HTMLElement, warning: Warning | null) {
  if (warning) warnings.set(board, warning); else warnings.delete(board);
  let line = finish.querySelector<HTMLElement>('.turn-warn');
  if (!warning) { line?.remove(); return; }
  if (!line) { line = document.createElement('small'); line.className = 'turn-warn'; finish.append(line); }
  line.dataset.danger = String(!!warning.from.length);
  if (line.textContent !== warning.line) line.textContent = warning.line;
}
