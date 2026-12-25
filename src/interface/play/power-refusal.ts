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
    && (board[(from + to) / 2] || enemy)) return 'With Darkness, your King needs two empty squares to move two steps.';
  if (!enemy) return '';
  if (actor === K && power === 'Mercy' && !rules.mercyCaptures && adjacent(from, to) && target !== G && target !== P) return mercyLimit;
  if (actor === P && dy === (turn ? -1 : 1)) {
    if (power === 'Darkness' && rules.darknessMoves && dx === 1) return 'With Darkness, your pawns capture only straight ahead.';
    if (target === K && rules.kings[turn ^ 1]?.power === 'HolyLight' && dx === Number(power !== 'Darkness'))
      return 'Holy Light protects the enemy King from pawns.';
  }
  if (actor === K && power === 'DeathTouch' && two && rules.deathTouchReachForwardBack) {
    if (dx) return 'Death Touch reaches two squares only straight ahead or back.';
    if (board[(from + to) / 2]) return 'Death Touch needs an empty square between your King and its target.';
  }
  for (const state of boardStates(context, draft.now)) {
    if (state.sq !== to) continue;
    if (state.kind === 'holy-light') return 'Holy Light protects that piece from capture.';
    if (state.kind === 'mercy' && !(actor === P && state.exception === 'pawn')) return state.exception === 'pawn' ? 'With Mercy, only a pawn can capture it.' : 'Mercy protects that piece from capture.';
  }
  return '';
}
