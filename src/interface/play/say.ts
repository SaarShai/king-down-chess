/**
 * What your scroll says in each state of a match, and the few words in the foot under it. No page: main.ts gives the state and
 * draws the answer. Your scroll (scroll.ts) and the old reader (reader.ts) share one box and one paper; say() is null when the
 * scroll shows your last move, which it writes itself.
 */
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
