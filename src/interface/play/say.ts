/**
 * What your scroll says in each state of a match, and the few words in the foot under it. No page: main.ts gives the state and
 * draws the answer. Your scroll (scroll.ts) and the old reader (reader.ts) share one box and one paper; say() is null when the
 * scroll shows your last move, which it writes itself.
 */
import { GameRules } from '../../game-rules';
import { K, M, P, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { armKey } from './turn';

export type Moment = 'first' | 'rest' | 'piece' | 'thing' | 'staged' | 'thinking' | 'past' | 'theirs' | 'offer' | 'choice' | 'result';
export interface SayState {
  moment: Moment;
  /** The name of the rival, as his plate shows it. */
  rival: string;
  /** The piece, card or power that is chosen, or the pressed chip of his cards: its name and its short rule. */
  name?: string; rule?: string;
  /** Your turn so far, in the words of the scrolls: "Freeze f5, then Pawn e2 to e4". */
  turn?: string;
  /** You would lose a piece: "Their Knight can capture it here." Silent when nothing is lost. */
  loss?: string;
}
export interface Say { title: string; line?: string; /** Red: a real loss. */ warn?: boolean; /** A play sign: a press opens the page of the Guide that begins with the clip. */ clip?: boolean }

export function say({ moment, name = '', rule, turn = '', loss }: SayState): Say | null {
  if (moment === 'first') return { title: 'Checkmate their king to win', line: 'Tap a piece to see its moves.' };
  if (moment === 'piece' || moment === 'thing') return { title: name, line: rule, clip: true };
  if (moment === 'theirs') return { title: name || 'Their cards', line: rule };
  if (moment === 'staged') return loss ? { title: turn, line: loss, warn: true } : { title: turn };
  return null;
}
/** The words in the foot. Empty: buttons take the whole foot. */
export function foot({ moment, rival }: SayState): string {
  if (moment === 'thinking') return `${rival}’s turn`;
  if (moment === 'thing') return 'Choose a piece';
  return ['first', 'rest', 'piece', 'theirs'].includes(moment) ? 'Your turn' : '';
}

/** The rule of a chosen piece in a match. The Maester's line in the Guide leaves out how far he goes and who changes places with him. */
export const matchRule = (type: number, own: boolean, short: string): string =>
  type === M ? `Steps, captures, or swaps with a friend beside it or ${own ? 'your' : 'its'} King along ${own ? 'your' : 'its'} first row.` : short;

/** What an always-on power lets a piece do that no other army can. */
const ALWAYS: Partial<Record<string, (type: number, move: Move) => string | false>> = {
  Mercy: type => type === K && 'Mercy: he can move two squares.',
  Darkness: (type, move) => type === K ? 'Darkness: he can move two squares.' : type === P && (move.captures.length ? 'Darkness: pawns capture straight ahead.' : 'Darkness: pawns can step diagonally.'),
  DeathTouch: type => type === K && 'Death Touch: he captures from his place.',
  March: type => type === P && 'March: pawns can always move two squares.',
};
const bare = new WeakMap<GameRules, GameRules[]>(), known = new WeakMap<Move, string>();
/** The rules of this match without the king's power of one side. */
function without(rules: GameRules, side: Color): GameRules {
  const list = bare.get(rules) ?? []; bare.set(rules, list);
  return list[side] ??= new GameRules({ ...rules.rules, kings: side ? [rules.rules.kings[0], null] : [null, rules.rules.kings[1]] });
}
/** One short sentence for a move that only an always-on power allows, else nothing. The engine decides: without the power the move is not legal. */
export function whyMove(rules: GameRules, pos: Position, move: Move): string {
  const kept = known.get(move); if (kept !== undefined) return kept;
  const side = pos.turn as Color, power = rules.rules.kings[side]?.power, line = power && !move.pass && !armKey(move) && ALWAYS[power]?.(typeOf(pos.board[move.from]), move);
  const same = (other: Move) => other.from === move.from && other.to === move.to && other.captures.join() === move.captures.join();
  const why = line && !without(rules, side).legalMoves(pos).some(same) ? line : '';
  known.set(move, why);
  return why;
}
