import type { GameRules } from '../../../game-rules';
import type { Position } from '../../../rules/engine';
import type { PlainMarks } from '../../../render/plain-marks';
import type { FilmMarks } from '../../../render/lands/stone';
import { stateMarks } from '../marks';

/** The clip and the board use the same check and escape squares. An unsolved Daily gives no hints. */
export function filmMarks(rules: GameRules, pos: Position, daily = false): FilmMarks & { board: PlainMarks } {
  const board = stateMarks(rules, pos, !daily);
  const gold = [...new Set(board.threats?.map(({ sq }) => sq))];
  const guard = daily ? [] : board.watch ?? board.guards ?? [];
  return { board, king: board.check, gold, guard };
}
