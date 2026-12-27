/** Additional examples for ordinary chess and the custom deck. The compiler plays both lines. */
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

export const examples = [
  piece('P', 'Move one square forward. Capture one square diagonally forward.',
    'From its starting rank a pawn can move two squares on a clear path. On the last rank choose a Queen, Rook, Bishop or Knight.',
    'A pawn captures straight ahead only with Darkness.', 'b2', 'd3',
    '7k/8/8/8/4p3/3P4/8/K7', 'd3xe4', 'The pawn captures on e4.',
    '7k/8/8/8/3p4/3P4/8/K7', 'd4'),
  piece('N', 'Jump two squares in one direction and one across. Pieces in between do not block you.',
    'A Knight always lands on the other colour. It captures only on its landing square, but not a Guard.',
    'You can jump over your own piece, but you cannot land on it.', 'b2', 'd3',
    '7k/8/8/4p3/3P4/3N4/8/K7', 'Nd3xe5', 'The Knight jumps over the pawn and captures on e5.',
    '7k/8/8/4P3/3P4/3N4/8/K7', 'e5'),
  piece('B', 'Move any distance along a clear diagonal.',
    'Its own moves stay on one colour. Capture the first enemy on a diagonal, but not a Guard.',
    'Even a friendly pawn blocks the diagonal.', 'b2', 'c3',
    'k7/8/5r2/8/8/2B5/8/K7', 'Bc3xf6', 'The Bishop captures on f6.',
    'k7/8/5r2/8/3P4/2B5/8/K7', 'd4'),
  piece('R', 'Move in a straight line up, down or sideways.',
    'Capture the first enemy in your path, but not a Guard. No diagonals.',
    'A Rook cannot jump over another piece.', 'b2', 'b4',
    '7k/8/8/8/1R3n2/8/8/K7', 'Rb4xf4', 'The Rook crosses the row and captures on f4.',
    '7k/8/8/8/1R1P1n2/8/8/K7', 'd4'),
  piece('Q', 'Move any distance in a straight line or diagonally.',
    'A Queen combines the moves of a Rook and a Bishop. It cannot capture a Guard.',
    'You must stop at the first piece on your line.', 'b2', 'c5',
    '7k/8/8/2Q5/8/8/5n2/K7', 'Qc5xf2', 'The Queen captures along a diagonal.',
    '7k/8/8/2Q5/3P4/8/5n2/K7', 'd4'),
  piece('K', 'Move one square in any direction. Your King must land on a safe square.',
    'Only a King can capture a Guard. When your King is in check, your move must remove the threat.',
    'After a capture, the King must be safe.', 'b2', 'c3',
    '7k/8/8/8/3p4/2K5/8/8', 'Kc3xd4', 'The King captures the undefended pawn.',
    '7k/8/3r4/8/3p4/2K5/8/8', 'd4'),

  card('IceWall', 'Protect one of your pieces until the end of the next enemy turn.',
    'Choose a piece other than your King. It can still move. You can make a move or end your turn.',
    'You cannot use Ice Wall to get out of check.', 'a1', 'a4',
    '4k3/8/8/8/R7/8/2b5/4K3', ['!W:a4', '--'], ['The Rook is protected. White can still move.', 'The Bishop cannot capture the Rook this turn.'],
    '4k3/8/8/8/R7/8/2b1r3/4K3', 'e1'),
  card('Haste', 'Move one piece twice. Neither move can capture.',
    'After the first move, move the same piece again or end your turn.',
    'You cannot capture on the first move either.', 'a1', 'a1',
    '7k/8/8/r3r3/8/8/8/R5K1', ['Ra1-a4!H', 'Ra4-d4'], ['The Rook may move again.', 'Two moves let the Rook turn a corner.'],
    '7k/8/8/r3r3/n7/8/8/R5K1', 'a4'),
  card('March', 'Move one pawn two squares straight ahead from beyond its starting rank.',
    'Both squares must be empty. A pawn can promote on the second square.',
    'March cannot jump over a piece.', 'c2', 'e3',
    '7k/8/8/8/8/4P3/8/K7', ['e3-e5!M'], ['The pawn moves two squares from e3.'],
    '7k/8/8/8/4n3/4P3/8/K7', 'e4'),
  card('Leap', 'Move a Rook, Bishop or Queen through your own pawns.',
    'Follow the usual line of movement. You can cross more than one friendly pawn.',
    'An enemy pawn blocks the path.', 'a1', 'a1',
    '7k/8/8/p7/8/8/P7/R6K', ['Ra1-a3!L'], ['The Rook crosses its own pawn.'],
    '7k/8/8/p7/8/8/p7/R6K', 'a2'),
  card('MirrorB', 'Use a different card in your hand. Spend Mirror and keep the other card.',
    'The copied card sets the cost. Copying a free card still leaves a move.',
    'The copied rule still applies. Freeze cannot target the King.', 'b4', 'd6',
    '4k3/8/3n4/8/8/8/P7/4K3', ['!F:d6!Z', '--'], ['Mirror copies Freeze. You keep Freeze.', 'The Knight cannot move this turn.'],
    '8/8/3k4/8/8/8/P7/4K3', 'd6'),
  card('EarthQuake', 'Choose a centre. Each nearby piece moves one square away if it can.',
    'Kings stay put. An occupied landing square stops a push. A pawn never moves onto rank 1 or 8.',
    'If no piece can move, the quake has no effect to play.', 'b2', 'd4',
    '4k3/8/8/3p4/2N5/4B3/5P2/4K3', ['!Q:d4'], ['The Knight and pawn move. The blocked Bishop stays.'],
    '4k3/8/8/8/8/4B3/5P2/4K3', 'f2'),
  card('FireStarter', 'Capture like a Queen on the enemy back rank.',
    'Any piece except a pawn, a Guard, the King, a Queen or a Paladin. Use a clear straight or diagonal line.',
    'The usual blockers still stop the capture.', 'a4', 'a4',
    '4r2k/8/8/8/R7/8/8/6K1', ['Ra4xe8!T'], ['The Rook captures diagonally on the back rank.'],
    '4r2k/8/2p5/8/R7/8/8/6K1', 'c6'),
  card('Rally', 'Move two different pieces in one turn. Neither move can capture.',
    'After the first move, move a different piece or end your turn.',
    'You cannot capture on the first move either.', 'a1', 'a1',
    '4k3/8/p7/8/8/2p5/8/RN2K3', ['Ra1-a5!J', 'Nb1-d2'], ['Now White can move another piece.', 'The Knight joins the Rook.'],
    '4k3/8/p7/n7/8/2p5/8/RN2K3', 'a5'),
  card('MorphP', 'Turn a pawn into a Knight or Bishop on its current square.',
    'Choose your pawn, then choose the new piece. It stays on the board.',
    'Morph works only on one of your own pawns.', 'a1', 'b2',
    '4k3/8/8/8/8/8/PP6/R3K3', ['!IP:b2=N'], ['The pawn becomes a Knight on b2.'],
    '4k3/8/8/8/8/8/Pp6/R3K3', 'b2'),
  card('Curse', 'Move an enemy piece one square onto empty ground.',
    'Never move a King. Never move a pawn onto rank 1 or 8.',
    'You cannot move a piece onto an occupied square.', 'b3', 'd5',
    '4k3/8/8/3n4/8/8/P7/4K3', ['!C:d5-e5'], ['White moves the enemy Knight to e5.'],
    '4k3/8/8/3np3/8/8/P7/4K3', 'e5'),
];
