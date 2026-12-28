/** Additional examples for ordinary chess and the custom deck. The compiler plays both lines. */
import { newPromotionText } from '../../src/promotion-text';

export interface Example {
  id: string;
  headline: string;
  facts: { label: string; text: string }[];
  watchOut: string;
  origin: string;
  tap: string;
  start: string;
  moves: string[];
  captions: string[];
  blocked: string;
  cross: string;
}

const piece = (key: string, headline: string, detail: string, watchOut: string, origin: string, tap: string,
  start: string, move: string, result: string, blocked: string, cross: string): Example => ({
  id: 'piece/' + key, headline, facts: [{ label: 'Play', text: detail }], watchOut,
  origin, tap, start, moves: [move], captions: [result], blocked, cross,
});

const card = (key: string, headline: string, detail: string, watchOut: string, origin: string, tap: string,
  start: string, moves: string[], captions: string[], blocked: string, cross: string): Example => ({
  id: 'card/' + key, headline, facts: [{ label: 'Play', text: detail }], watchOut,
  origin, tap, start, moves, captions, blocked, cross,
});

export const nearTouch: Example = {
  id: 'power/DeathTouch', headline: 'Your King captures an enemy piece next to him without moving.',
  facts: [
    { label: 'Reach', text: 'All 8 squares around your King count, also the diagonals.' },
    { label: 'Moves', text: 'Your King can also move 1 square. He must stay out of check.' },
  ],
  watchOut: 'Your King cannot reach across an empty square.',
  origin: 'b2', tap: 'd3', start: '7k/6p1/8/4p3/3b4/3K4/8/8', moves: ['Kd3*d4'],
  captions: ['The King captures the Bishop and stays out of reach of the pawn.'],
  blocked: '7k/6p1/8/3bp3/8/3K4/8/8', cross: 'd5',
};

export const examples = [
  piece('P', 'Step 1 ahead or 2 from the start row. Capture diagonally ahead.',
    'From its starting row a pawn can move two squares on a clear path. ' + newPromotionText,
    'A pawn captures straight ahead only with Darkness.', 'b2', 'd3',
    '7k/8/8/8/4p3/3P4/8/K7', 'd3xe4', 'The pawn captures on e4.',
    '7k/8/8/8/3p4/3P4/8/K7', 'd4'),
  piece('N', 'Move two squares, then one to the side. You can jump over pieces.',
    'A Knight always lands on the other colour. It captures only on its landing square, but not a Guard.',
    'Jump over a friendly piece. Never land on it.', 'b2', 'd3',
    '7k/8/8/4p3/3P4/3N4/8/K7', 'Nd3xe5', 'The Knight jumps over the pawn and captures on e5.',
    '7k/8/8/4P3/3P4/3N4/8/K7', 'e5'),
  piece('B', 'Move any distance along a clear diagonal.',
    'Normal moves stay on one colour. Capture the first enemy on a diagonal, but not a Guard.',
    'Even a friendly pawn blocks the diagonal.', 'b2', 'c3',
    'k7/8/5r2/8/8/2B5/8/K7', 'Bc3xf6', 'The Bishop captures on f6.',
    'k7/8/5r2/8/3P4/2B5/8/K7', 'd4'),
  piece('R', 'Move in a straight line up, down or sideways.',
    'Capture the first enemy in your path, but not a Guard. No diagonals.',
    'A normal move cannot jump pieces.', 'b2', 'b4',
    '7k/8/8/8/1R3n2/8/8/K7', 'Rb4xf4', 'The Rook crosses the row and captures on f4.',
    '7k/8/8/8/1R1P1n2/8/8/K7', 'd4'),
  piece('Q', 'Move any distance in a straight line or diagonally.',
    'A Queen combines the moves of a Rook and a Bishop. It cannot capture a Guard.',
    'A normal move cannot pass another piece.', 'b2', 'c5',
    '7k/8/8/2Q5/8/8/5n2/K7', 'Qc5xf2', 'The Queen captures along a diagonal.',
    '7k/8/8/2Q5/3P4/8/5n2/K7', 'd4'),
  piece('K', 'Move one safe square in any direction. Only a king can capture a Guard.',
    'Only a King can capture a Guard. When your King is in check, your move must remove the threat.',
    'After a capture, the King must be safe.', 'b2', 'c3',
    '7k/8/8/8/3p4/2K5/8/8', 'Kc3xd4', 'The King captures the undefended pawn.',
    '7k/8/3r4/8/3p4/2K5/8/8', 'd4'),

  card('IceWall', 'Shield your piece from capture and Curse next turn. You can still move.',
    'Choose a piece other than your King. It can still move. You can make a move or end your turn.',
    'You cannot use Ice Wall to get out of check.', 'a1', 'a4',
    '4k3/8/8/8/R7/8/2b5/4K3', ['!W:a4', '--'], ['The Rook is protected. White can still move.', 'The Bishop cannot capture the Rook this turn.'],
    '4k3/8/8/8/R7/8/2b1r3/4K3', 'e1'),
  card('Haste', 'Move one piece once or twice, without captures.',
    'After the first move, move the same piece again or end your turn.',
    'You cannot capture on the first move either.', 'a1', 'a1',
    '7k/8/8/r3r3/8/8/8/R5K1', ['Ra1-a4!H', 'Ra4-d4'], ['The Rook may move again.', 'Two moves let the Rook turn a corner.'],
    '7k/8/8/r3r3/n7/8/8/R5K1', 'a4'),
  card('March', 'Move a pawn two empty squares ahead. It must have left its starting row.',
    'Both squares must be empty. A pawn can promote on the second square.',
    'March cannot jump over a piece.', 'c2', 'e3',
    '7k/8/8/8/8/4P3/8/K7', ['e3-e5!M'], ['The pawn moves two squares from e3.'],
    '7k/8/8/8/4n3/4P3/8/K7', 'e4'),
  card('Leap', 'Move a Rook, Bishop or Queen past friendly pawns.',
    'Follow its line past friendly pawns. You can capture the first enemy.',
    'Never capture a King or Guard.', 'a1', 'a1',
    '7k/8/8/p7/8/8/P7/R6K', ['Ra1-a3!L'], ['A Rook jumps a friendly pawn.'],
    '7k/8/8/p7/8/8/p7/R6K', 'a2'),
  card('MirrorB', 'Use Mirror as another card in your hand. You keep that card.',
    'The copied card sets the cost. Copying a free card still leaves a move.',
    'The copied rule still applies. Freeze cannot target the King.', 'b4', 'd6',
    '4k3/8/3n4/8/8/8/P7/4K3', ['!F:d6!Z', '--'], ['Mirror copies Freeze. You keep Freeze.', 'The Knight cannot move this turn.'],
    '8/8/3k4/8/8/8/P7/4K3', 'd6'),
  card('EarthQuake', 'Choose a centre. Each nearby piece moves one square away if it can.',
    'Kings stay put. An occupied landing square stops a push. A pawn never moves onto rank 1 or 8.',
    'If no piece can move, the quake has no effect to play.', 'b2', 'd4',
    '4k3/8/8/3p4/2N5/4B3/5P2/4K3', ['!Q:d4'], ['The Knight and pawn move. The blocked Bishop stays.'],
    '4k3/8/8/8/8/4B3/5P2/4K3', 'f2'),
  card('FireStarter', 'Capture like a Queen on their first row.',
    'No pawns, Guards or kings. If the piece can already capture there, save the card.',
    'The usual blockers still stop the capture.', 'a4', 'a4',
    '4r2k/8/8/8/R7/8/8/6K1', ['Ra4xe8!T'], ['The Rook captures on the enemy’s first row.'],
    '4r2k/8/2p5/8/R7/8/8/6K1', 'c6'),
  card('Rally', 'Move one piece, then another if you like, without captures.',
    'After the first move, move a different piece or end your turn.',
    'You cannot capture on the first move either.', 'a1', 'a1',
    '4k3/8/p7/8/8/2p5/8/RN2K3', ['Ra1-a5!J', 'Nb1-d2'], ['Now White can move another piece.', 'The Knight joins the Rook.'],
    '4k3/8/p7/n7/8/2p5/8/RN2K3', 'a5'),
  card('MorphP', 'Turn one of your pawns into a Knight or Bishop in place.',
    'Choose your pawn, then choose the new piece. It stays on the board.',
    'Morph needs a friendly pawn.', 'a1', 'b2',
    '4k3/8/8/8/8/8/PP6/R3K3', ['!IP:b2=N'], ['The pawn becomes a Knight on b2.'],
    '4k3/8/8/8/8/8/Pp6/R3K3', 'b2'),
  card('GiftRing', 'Give a piece to freeze it and nearby enemies.',
    'All eight squares around the gift count. Kings stay free. You can still move or end your turn.',
    'You cannot give a piece while your King is in check.', 'b1', 'c3',
    '7k/8/8/8/1r6/2Pn4/8/1R5K', ['!GR:c3', 'Rb1xb4'],
    ['The pawn changes sides. It, the Rook and the Knight freeze.', 'White captures the Rook. The other two stay frozen.'],
    '7k/8/8/8/1r6/2Pn4/8/1R2K3', 'e1'),
  card('Curse', 'Move an enemy piece one square onto empty ground.',
    'No King. No pawn on row 1 or 8. Shields stop Curse.',
    'You cannot move a piece onto an occupied square.', 'b3', 'd5',
    '4k3/8/8/3n4/8/8/P7/4K3', ['!C:d5-e5'], ['White moves the enemy Knight to e5.'],
    '4k3/8/8/3np3/8/8/P7/4K3', 'e5'),
];
