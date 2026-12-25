import type { Game } from '../../game';
import { GameRules } from '../../game-rules';
import { checkersOf } from '../../move-text';
import { cardLender } from '../../render/effects/card-action';
import { boardStates } from '../../render/effects/states';
import { G, K, colorOf, sqName, typeOf, type Move, type Position } from '../../rules/engine';
import { reachLine } from './attacks';
import { pieces } from './texts';

/** Name the own piece whose move Control (a neighbour) copied, or the type that Mimic copied, from the position before
 *  the move. Mimic copies a type, not one piece: several pieces can fit, so its line names no square. */
export function controlReason(rules: GameRules, before: Position, move: Move, compact = false) {
  if (move.power !== 'control' && move.power !== 'mimic') return '';
  const source = cardLender(rules, before, move);
  if (source == null) return '';
  const name = (sq: number) => pieces[typeOf(before.board[sq])].name;
  if (compact) return `The ${name(move.from)} copied the ${name(source)}.`;
  const like = name(source);
  if (move.power === 'mimic') return `The ${name(move.from)} moved like ${/^[AEIOU]/.test(like) ? 'an' : 'a'} ${like}.`;
  return `The ${name(move.from)} ${move.from === move.to ? 'shot' : 'moved'} like the ${name(source)} on ${sqName(source)}.`;
}

/** Use the position under the finger, including the last bite in an unfinished Beast chain. */
const SHELTER = { mercy: 'Mercy', 'holy-light': 'Holy Light', firewall: 'Firewall', ward: 'Ice Wall' };
export function enemyRule(rules: GameRules, pos: Position, square: number, short: string) {
  const code = pos.board[square];
  if (typeOf(code) === K && rules.inCheck({ ...pos, turn: colorOf(code) })) return 'You never capture the King. Trap him.';
  // A sheltered Guard is the one Guard that a king cannot capture, so its own line would be false here.
  const shelter = typeOf(code) === G && boardStates(rules, pos).find(state => state.sq === square && state.kind !== 'freeze' && !state.exception);
  if (shelter) return `${SHELTER[shelter.kind as keyof typeof SHELTER]} protects it from capture, even by a king. Step one square, never capture.`;
  const wall = typeOf(code) !== K && boardStates(rules, pos).find(state => state.sq === square && (state.kind === 'firewall' || state.kind === 'ward'));
  if (wall) return `${SHELTER[wall.kind as keyof typeof SHELTER]} protects it from capture. ${short}`.trim();
  const protection = mercyShield(rules, pos, square);
  // The count of a chain says more than the general rule, and the panel of a phone has room for one of them.
  return [protection, reachLine(rules, pos, square) || short].filter(Boolean).join(' ');
}

export function mercyShield(rules: GameRules, pos: Position, square: number) {
  const code = pos.board[square];
  if (rules.rules.kings[colorOf(code)]?.power !== 'Mercy') return '';
  const protection = boardStates(rules, pos).find(state => state.kind === 'mercy' && state.sq === square);
  if (!protection) return '';
  return protection.exception === 'pawn' ? 'Mercy lets only pawns capture it.' : 'Mercy protects it from capture.';
}

/** Verify the missed escape in an isolated rules context. A defended attacker is still unsafe. */
export function mercyMate(game: Game) {
  const { pos, context } = game;
  if (game.status !== 'checkmate' || context.rules.kings[pos.turn]?.power !== 'Mercy' || context.rules.mercyCaptures) return '';
  const checkers = checkersOf(context, pos);
  if (checkers.length !== 1) return '';
  const { king, sq } = checkers[0];
  const probe = new GameRules({ ...context.rules, mercyCaptures: true });
  if (!probe.legalMoves(pos).some(m => !m.power && m.from === king && m.captures.includes(sq))) return '';
  const name = pieces[typeOf(pos.board[sq])].name;
  return `A Mercy King cannot capture ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}.`;
}
