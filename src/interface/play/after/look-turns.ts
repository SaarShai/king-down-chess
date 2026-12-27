import type { Game } from '../../../game';
import { sqName, typeOf, type Move, type Position } from '../../../rules/engine';
import type { LookMarks } from '../../../render/lands/stone';
import type { LookTurn } from './look';
import { moveWords } from '../move-words';
import { pieces } from '../texts';
import { targetOf } from '../turn';

type Record = Pick<Game, 'history'>;
interface Act { pos: Position; move: Move }
/** Each turn of the match: all that one side did before the other could act. A card and the move after it have one seat. */
function turnsOf(game: Record): { end: number; side: 0 | 1; act: Act }[] {
  const out: { end: number; side: 0 | 1; act: Act }[] = []; let from = 0;
  game.history.forEach(({ pos }, i, all) => {
    if (all[i + 1]?.pos.turn === pos.turn) return;
    const acts = all.slice(from, i + 1), moved = acts.filter(({ move }) => !move.pass); from = i + 1;
    out.push({ end: i + 1, side: pos.turn as 0 | 1, act: moved.filter(({ move }) => move.captures.length || move.from !== move.to).at(-1) ?? moved.at(-1) ?? acts[0] });
  });
  return out;
}
const plain = (move: Move) => (move.captures.length || move.from !== move.to) && !move.shove && !move.drop && move.power !== 'firewall';
/** One move as the scroll writes it: `Queen e2→d3`, and `Archer d5×d3` for a capture. A power on a square keeps its name. */
export function rowText({ pos, move }: Act): string {
  if (move.pass) return '–'; const name = pieces[typeOf(pos.board[move.from])]?.name; if (!name || !plain(move)) return moveWords(pos, move);
  const last = move.captures.length > 1 ? move.captures.at(-1)! : targetOf(move);
  return `${name} ${sqName(move.from)}${move.captures.length ? '×' : move.swap ? '↔' : '→'}${sqName(last)}`;
}
/** The turns for the slider and the scroll. As the result does, a move counts one turn of White and one of Black. */
export function lookTurns(game: Record): LookTurn[] {
  let move = 0, before: 0 | 1 | undefined;
  return turnsOf(game).map(({ end, side, act }) => { if (side === 0 || before === undefined || before === side) move++; before = side; return { step: end, move, side, text: rowText(act) }; });
}
const marksOf = ({ move }: Act) => ({ from: move.from, to: move.shove?.to ?? (move.captures.length > 1 ? move.captures.at(-1)! : targetOf(move)) });
/** What the board marks at a step: the last move, and at the costly turn what the rival did next. */
export function lookMarks(game: Record, step: number, dear = false): LookMarks | undefined {
  const turns = turnsOf(game), at = turns.findIndex(turn => turn.end === step); if (at < 0 || turns[at].act.move.pass) return;
  const next = dear ? turns[at + 1]?.act.move : undefined;
  return { ...marksOf(turns[at].act), newest: step === game.history.length, blow: next?.captures.length ? { from: next.from, to: next.captures.at(-1)! } : undefined };
}
/** What was said in this turn: the action that the row names. */
export const lookAct = (game: Record, step: number): Act | undefined => turnsOf(game).find(turn => turn.end === step)?.act;
