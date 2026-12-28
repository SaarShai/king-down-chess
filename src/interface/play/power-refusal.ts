import { GameRules } from '../../game-rules';
import { boardStates } from '../../render/effects/states';
import { G, K, P, colorOf, file, rank, typeOf } from '../../rules/engine';
import type { DraftTurn } from './turn';

export const mercyLimit = 'With Mercy, your King captures only pawns and Guards.';
export const mercyCheck = 'With Mercy, your King cannot capture it.';
export const adjacent = (a: number, b: number) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b))) === 1;

/** Only after legal targets have had their turn. An armed card has its own capture rules. */
export function powerRefusal(draft: DraftTurn, from: number, to: number) {
  const { board, turn } = draft.now, context = draft.game.context, { rules } = context;
  if (draft.armed || draft.chain || !draft.open || draft.now.haste !== undefined || !board[from] || colorOf(board[from]) !== turn) return '';
  const actor = typeOf(board[from]), target = typeOf(board[to]), power = rules.kings[turn]?.power;
  const dx = Math.abs(file(to) - file(from)), dy = rank(to) - rank(from);
  const two = Math.max(dx, Math.abs(dy)) === 2 && (dx === 0 || dy === 0 || dx === Math.abs(dy));
  const enemy = board[to] && colorOf(board[to]) !== turn;
  if (actor === K && two && power === 'Darkness' && rules.darknessKingStep2 && !rules.darknessKingStepTakes
    && (board[(from + to) / 2] || enemy)) return 'To go 2 squares, your King needs both of them empty.';
  if (!enemy) return '';
  if (actor === K && power === 'Mercy' && !rules.mercyCaptures && adjacent(from, to) && target !== G && target !== P) return mercyLimit;
  if (actor === P && dy === (turn ? -1 : 1)) {
    if (power === 'Darkness' && rules.darknessMoves && dx === 1) return 'With Darkness, your pawns capture only straight ahead.';
    if (target === K && rules.kings[turn ^ 1]?.power === 'HolyLight' && dx === Number(power !== 'Darkness'))
      return 'Holy Light protects the enemy King from pawns.';
  }
  if (actor === K && power === 'DeathTouch' && !rules.deathTouchReach && !adjacent(from, to))
    return 'Death Touch reaches only the squares next to your King.';
  if (actor === K && power === 'DeathTouch' && two && rules.deathTouchReachForwardBack) {
    if (dx) return 'Death Touch reaches 2 squares only straight ahead or back.';
    if (board[(from + to) / 2]) return 'Death Touch needs an empty square between your King and the piece.';
  }
  const shelter = boardStates(context, draft.now).find(state => state.sq === to
    && (state.kind === 'holy-light' || state.kind === 'mercy' && !(actor === P && state.exception === 'pawn')));
  if (!shelter) return '';
  // The shelter is the cause only when this piece could capture there without it. A pawn cannot reach a far queen anyway.
  const open = new GameRules({ ...rules, kings: turn ? [null, rules.kings[1]] : [rules.kings[0], null] });
  if (!open.pseudoMoves(draft.now).some(m => m.from === from && m.captures[0] === to)) return '';
  if (shelter.kind === 'mercy' && shelter.exception === 'pawn') return 'With Mercy, only a pawn can capture it.';
  return `${shelter.kind === 'mercy' ? 'Mercy' : 'Holy Light'} protects that piece from capture.`;
}
