import type { GameRules } from '../../game-rules';
import { K, P, colorOf, typeOf, type Move, type Position } from '../../rules/engine';
import { cardAction, needsPower, walkAction } from '../effects/card-action';

/** The March of a king whose pawns always may: two squares, and not from their first rank. */
function marches(rules: GameRules, before: Position, move: Move): boolean {
  const code = before.board[move.from], { kings, marchUses } = rules.rules;
  return !!code && typeOf(code) === P && !move.power && !move.captures.length && kings[before.turn]?.power === 'March' && marchUses === 0 && Math.abs((move.to >> 3) - (move.from >> 3)) === 2 && (move.from >> 3) !== (colorOf(code) ? 6 : 1);
}

/** Which power or card a move shows on the Pixel boards. Null: an ordinary walk or attack. */
export function powerName(rules: GameRules, before: Position, move: Move): { id: string; mirror: boolean; index: number } | null {
  const action = cardAction(rules, before, move) ?? walkAction(rules, before, move);
  if (action) return action;
  if (marches(rules, before, move)) return { id: 'March', mirror: false, index: 0 };
  const code = before.board[move.from];
  if (move.pass || move.power || move.castle || !code) return null;
  const power = rules.rules.kings[colorOf(code)]?.power;
  if (power === 'Mercy' && typeOf(code) === K && needsPower(rules, before, move)) return { id: 'Mercy', mirror: false, index: 0 };
  if (power === 'Darkness' && (typeOf(code) === P || typeOf(code) === K) && needsPower(rules, before, move)) return { id: 'Darkness', mirror: false, index: 0 };
  return null;
}
