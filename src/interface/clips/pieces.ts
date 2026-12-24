/** The clips of the chess pieces, the Guard, the Maester with his king, and the rules of a match. */
import type { Clip } from './script';

export const PIECE_CLIPS: readonly Clip[] = [
  { id: 'pawn', name: 'Pawn', hero: 'c2', crop: 'b1', ranks: 5, ms: 7800,
    fen: '7k/8/8/5r2/8/8/1PPP4/7K w - - 0 1',
    beats: [[800, 'c2'], [1700, 'c4'], [2700, 'end'], [3200, 'foe', 'Rf5-d5'], [4300, 'c4'], [5400, 'd5'], [7000, 'end']], stills: [1680, 5380, 6980] },
  { id: 'knight', name: 'Knight', hero: 'd2', crop: 'b1', ms: 5400,
    fen: '7k/8/8/8/4r3/2PPP3/3N4/7K w - - 0 1',
    beats: [[800, 'd2'], [2300, 'e4'], [4300, 'end']] },
  { id: 'bishop', name: 'Bishop', hero: 'd2', crop: 'b1', ms: 5400,
    fen: '7k/8/8/8/5r2/2Pp4/3B4/7K w - - 0 1',
    beats: [[800, 'd2'], [2300, 'f4'], [4300, 'end']] },
  { id: 'rook', name: 'Rook', hero: 'c2', crop: 'b1', ms: 5600,
    fen: '7k/8/8/8/4p3/2P5/2R2b2/7K w - - 0 1',
    beats: [[800, 'c2'], [2300, 'f2'], [4500, 'end']] },
  { id: 'queen', name: 'Queen', hero: 'c2', crop: 'b1', ms: 5600,
    fen: '7k/8/8/8/1p2r3/2N5/2Q2b2/K7 w - - 0 1',
    beats: [[800, 'c2'], [2400, 'e4'], [4500, 'end']] },
  { id: 'king', name: 'King', hero: 'd2', crop: 'b1', ms: 7000,
    fen: '7k/8/8/8/4r3/8/2nK4/8 w - - 0 1',
    beats: [[800, 'd2'], [2000, 'e2', 'no'], [3700, 'c2'], [5900, 'end']], stills: [1500, 2500, 5880] },
  { id: 'guard', name: 'Guard', hero: 'd3', crop: 'b1', ms: 7600,
    fen: '7k/8/8/8/3b4/3g4/4K3/3R4 w - - 0 1',
    beats: [[800, 'd1'], [1900, 'd3', 'no'], [3500, 'e2'], [4700, 'd3'], [6700, 'end']], stills: [1880, 2500, 4680] },
  { id: 'kingswap', name: 'Maester and king', hero: 'b1', crop: 'b1', ms: 5800,
    fen: '7k/8/8/8/8/4rb2/1PP5/1MBN1K2 w - - 0 1',
    beats: [[900, 'b1'], [2400, 'f1'], [4600, 'end']] },
  // The rules of a match.
  { id: 'check', name: 'Check', hero: 'd1', crop: 'a1', ms: 8000,
    fen: '7k/8/8/8/1q1r4/8/N7/3K4 w - - 0 1',
    beats: [[1700, 'a2', 'no'], [3400, 'd1'], [4800, 'c2'], [6300, 'end']], stills: [1200, 2200, 4780] },
];
