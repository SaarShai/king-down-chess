/** Six one-move lessons, one per King Down piece: the piece's signature move in a tiny position (White to move). */
import { G, typeOf, type Move, type Position } from './rules/engine';

export interface Lesson {
  name: string;
  fen: string;
  /** What to do; shown again after a wrong move. */
  task: string;
  goal: (pre: Position, m: Move) => boolean;
  /** Shown after the goal move: the rule behind it. */
  done: string;
}

export const LESSONS: readonly Lesson[] = [
  {
    name: 'Archer',
    fen: '7k/8/5p2/8/3A4/8/8/K7 w - - 0 1',
    task: 'Tap your archer. Tap the marked enemy pawn. She shoots it without moving.',
    goal: (_, m) => m.to === m.from && m.captures.length > 0,
    done: 'An archer shoots without moving. The shot goes over pieces.',
  },
  {
    name: 'Beast',
    fen: '7k/8/3n4/3n4/3S4/8/8/K7 w - - 0 1',
    task: 'Tap your Beast, then d5, then d6. Capture both knights in one move.',
    goal: (_, m) => m.captures.length >= 2,
    done: 'The Beast can capture up to 3 pieces in one turn. Each capture starts from its new square. A chain never continues onto a king.',
  },
  {
    name: 'Maester',
    fen: '7k/8/8/8/3MN3/8/8/K7 w - - 0 1',
    task: 'Tap your maester, then your own knight. They trade places.',
    goal: (_, m) => !!m.swap,
    done: 'A maester swaps with a friendly neighbour, and takes an adjacent enemy.',
  },
  {
    name: 'Ogre',
    fen: '7k/8/8/3n4/3O4/8/8/K7 w - - 0 1',
    task: 'Tap your ogre, then the marked knight. Choose Shove.',
    goal: (_, m) => !!m.shove,
    done: 'The ogre shoves a neighbour one square away and steps into its place. A shove takes no piece. It cannot shove a king.',
  },
  {
    name: 'Guard',
    fen: 'k3r3/8/8/8/8/8/3G4/4K3 w - - 0 1',
    task: 'The rook gives check. Block it with your guard.',
    goal: (pre, m) => typeOf(pre.board[m.from]) === G,
    done: 'Only a king can take a guard. A guard cannot take.',
  },
  {
    name: 'Paladin',
    fen: '7k/8/3p4/8/8/3N4/3P4/K2L4 w - - 0 1',
    task: 'Your paladin takes the pawn on d6. Move like a queen; jump over your pieces.',
    goal: (_, m) => m.captures.length > 0,
    done: 'Taking a pawn is safe. Taking any other piece also removes the paladin.',
  },
];
