import { isMarkTag, sqName, TAG_POWER, typeOf } from '../../rules/engine';
import { pieces, slipMove } from './texts';
import type { DraftTurn } from './turn';

export interface TurnMark { card?: string; piece?: string; text: string }

// The narrator keeps the full accessible sentence. Its own line carries
// the drawings, so a warning or a new turn cannot inherit a stale preview.
export const turnMarks = new WeakMap<Element, TurnMark[]>();

export function cardTurn(draft: DraftTurn): TurnMark[] | undefined {
  const [first, second] = draft.steps, tag = first?.move.power;
  if (!tag || tag === 'firewall' || (!isMarkTag(tag) && tag !== 'giftring') || draft.chain || draft.steps.length > 2) return;
  const card = first.move.via === 'mirror' ? 'Mirror' : first.move.via === 'mirrorb' ? 'MirrorB' : TAG_POWER[tag];
  if (!draft.game.rules.hands[first.before.turn].includes(card)) return;
  const marks: TurnMark[] = [{ card: card.toLowerCase(), text: sqName(first.move.from) }];
  if (second && !second.move.pass) {
    const { before, move } = second, piece = pieces[typeOf(before.board[move.from])]?.name;
    if (!piece || move.power) return;
    const text = slipMove(before, move).slice(piece.length + 1).replace(/ (→|↔) /g, '$1');
    marks.push({ piece: piece.toLowerCase(), text });
  }
  return marks;
}
