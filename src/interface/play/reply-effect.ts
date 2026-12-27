import { checkersOf } from '../../move-text';
import type { GameRules } from '../../game-rules';
import { cardLender } from '../../render/effects/card-action';
import { file, followSq, rank, sqName, typeOf, type Move, type Position } from '../../rules/engine';
import { pieces, spentName } from './texts';

type Step = { pos: Position; move: Move };
/** The piece's name; a designed piece has its own (`nameOf`). */
const name = (rules: GameRules, pos: Position, sq: number) => { const type = typeOf(pos.board[sq]); return pieces[type]?.name ?? rules.nameOf(type); };
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;

/** The blockers on the recorded Hop or Leap ray, before the capture. */
function jumped(rules: GameRules, { pos, move: { from, to } }: Step) {
  const dx = file(to) - file(from), dy = rank(to) - rank(from);
  const stride = Math.sign(dx) + 8 * Math.sign(dy);
  const blockers: string[] = [];
  for (let i = 1; i < Math.max(Math.abs(dx), Math.abs(dy)); i++) {
    const piece = name(rules, pos, from + i * stride);
    if (piece) blockers.push(piece.toLowerCase());
  }
  return blockers.length === 1 ? article(blockers[0]) : `${blockers.length} pawns`;
}

/** One committed opponent turn in play order. A free mark can move or disappear before handover. */
export function replyEffect(rules: GameRules, steps: readonly Step[]): string {
  const index = steps.findIndex(step => step.move.power);
  if (index < 0) return '';
  const step = steps[index], { pos, move } = step, { from, to, captures, promo } = move;
  const next = steps[index + 1]?.move;
  const follow = next && !next.pass ? next : undefined;
  const title = spentName(move), piece = name(rules, pos, from), end = sqName(to);
  const target = captures.length ? `your ${name(rules, pos, captures[0])} on ${sqName(captures[0])}` : '';
  switch (move.power) {
    case 'burn': case 'firestarter': return `${title} captured ${target}.`;
    case 'vault': case 'leap':
      return `${title}: the ${piece} jumped ${jumped(rules, step)} ${target ? 'and captured ' + target : 'to ' + end}.`;
    case 'crashlanding': return `${title}: the ${piece} landed between your pieces on ${end}.`;
    case 'giftring': {
      const sq = follow ? followSq(follow, to) : to;
      if (sq < 0) return `${title} gave you the ${piece} on ${end}. Your rival captured it.`;
      return `${title} gave you the ${piece} on ${sqName(sq)}. The pieces in ice cannot move this turn.`;
    }
    case 'freeze': case 'ward': {
      const sq = follow ? followSq(follow, to) : to;
      if (sq < 0) return `${title} marked the ${piece} on ${end}, which then left the board.`;
      const what = follow?.from === to && follow.promo ? pieces[follow.promo].name : piece;
      return move.power === 'freeze' ? `${title}: your ${what} on ${sqName(sq)} cannot move this turn.`
        : `${title}: you cannot capture the ${what} on ${sqName(sq)} now.`;
    }
    case 'firewall': return `${title}: you cannot capture this turn.`;
    case 'strike': return `${title}: the ${piece} moved like a Queen to ${end}.`;
    case 'flight': return `${title}: the ${piece} flew from ${sqName(from)} to ${end}.`;
    case 'march': return `${title}: a pawn moved 2 squares to ${end}${promo ? ' and became a ' + pieces[promo].name : ''}.`;
    case 'haste': return `${title}: the ${piece} moved to ${end}${follow ? ', then to ' + sqName(follow.to) : ''}.`;
    case 'rally': return `${title} moved the ${piece} to ${end}${follow ? ' and the ' + name(rules, steps[index + 1].pos, follow.from) + ' to ' + sqName(follow.to) : ''}.`;
    case 'sacrifice': return `${title}: the ${pieces[promo!].name} returned in place of a pawn on ${end}.`;
    case 'salvation': return `${title} brought back the ${pieces[move.drop!].name} on ${end}.`;
    case 'morphp': return `${title}: the pawn on ${end} became a ${pieces[promo!].name}.`;
    case 'curse': return `${title} moved your ${piece} from ${sqName(from)} to ${end}.`;
    case 'skylift': return `${title} swapped the ${piece} on ${sqName(from)} with the ${name(rules, pos, to)} on ${end}.`;
    case 'quake': {
      const count = move.pushes!.length;
      return `${title} pushed ${count} ${count === 1 ? 'piece' : 'pieces'} away from ${end}.`;
    }
    case 'mimic': case 'control': {
      // Several allies may match. Describe the movement without claiming which one was chosen.
      const lender = cardLender(rules, pos, move);
      const like = lender == null ? 'another piece' : article(name(rules, pos, lender));
      if (captures.length > 1) return `${title}: the ${piece} captured ${captures.length} pieces like a Beast.`;
      if (target) return `${title}: the ${piece} captured ${target} like ${like}.`;
      return `${title}: the ${piece} moved like ${like} to ${end}.`;
    }
    default: return '';
  }
}

/** The rival's last turn, in play order: nothing while the player's own step is the newest. */
export function rivalTurn<T extends Step>(history: readonly T[], player: number): T[] {
  let from = history.length;
  while (from > 0 && history[from - 1].pos.turn !== player) from--;
  return history.slice(from);
}
export const hasPowerReply = (history: readonly Step[], player: number) => rivalTurn(history, player).some(step => step.move.power);

export function replyCheck(rules: GameRules, pos: Position) {
  const attacks = checkersOf(rules, pos);
  if (!attacks.length) return 'Check!';
  const sources = attacks.map(({ sq }) => `the ${name(rules, pos, sq)} on ${sqName(sq)}`);
  return `${sources.length > 1 ? 'Double check' : 'Check'} from ${sources.join(' and ')}.`;
}
