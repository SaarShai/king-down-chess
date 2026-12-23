import { A, G, L, M, N, O, S, type PieceType } from '../../rules/engine';

export const TRY_PIECES = ['archer', 'beast', 'ogre', 'paladin', 'knight', 'maester', 'guard'] as const;
export type TryPiece = typeof TRY_PIECES[number];

interface Scene {
  type: PieceType;
  name: string;
  fen: string;
  move: string;
  prompt: string;
  cheer: string;
  title: string;
}

/** One position per link. The page generator and Send read the same titles as the game. */
export const SCENES: Readonly<Record<TryPiece, Scene>> = Object.freeze({
  archer: { type: A, name: 'Archer', fen: 'R4rk1/5ppp/3A1a2/8/8/8/5PPP/6K1 w - - 0 12', move: 'Ad6*f8',
    prompt: 'Shoot the Rook that shields the King.',
    cheer: 'Your Archer shoots. Your Rook gives mate.',
    title: 'One arrow. Two Rooks. King down.' },
  beast: { type: S, name: 'Beast', fen: '5r1k/6pp/5b2/4n3/3S4/8/1B3PPP/6K1 w - - 0 12', move: 'Sd4xe5xf6xg7',
    prompt: 'Start with the Knight. Make all 3 captures.',
    cheer: 'Knight, Bishop, Pawn. One turn.',
    title: 'Three captures. One turn. King down.' },
  ogre: { type: O, name: 'Ogre', fen: '3rkr2/3p1p2/8/8/3gO3/8/5PPP/4R1K1 w - - 0 12', move: 'Oe4>d4-c4',
    prompt: 'Shove the Guard aside to free your Rook.',
    cheer: 'One shove opens the file for your Rook.',
    title: 'One shove. No captures. King down.' },
  paladin: { type: L, name: 'Paladin', fen: '3rkr2/3pnp2/8/8/8/8/4LPPP/4R1K1 w - - 0 12', move: 'Le2xe7',
    prompt: 'Capture the Knight. Your Paladin falls too.',
    cheer: 'Your Paladin falls. Your Rook gives mate.',
    title: 'The Paladin falls. So does the King.' },
  knight: { type: N, name: 'Knight', fen: '6rk/6pp/8/4N3/8/8/5PPP/6K1 w - - 0 12', move: 'Ne5-f7',
    prompt: 'Jump past the pawns to trap the King.',
    cheer: 'Your Knight traps the King behind his pawns.',
    title: 'One jump. No escape. King down.' },
  maester: { type: M, name: 'Maester', fen: '3rkr2/3p1p2/8/8/8/4M3/4PRPP/6K1 w - - 0 12', move: 'Me3<>f2',
    prompt: 'Swap your Maester with your Rook.',
    cheer: 'Your Maester swaps the Rook into place.',
    title: 'Two pieces trade places. King down.' },
  guard: { type: G, name: 'Guard', fen: 'k1G4R/r1K5/q7/8/8/8/8/8 w - - 0 12', move: 'Gc8-b7',
    prompt: 'Block the check with your Guard.',
    cheer: 'Your Guard blocks. Your Rook gives mate.',
    title: 'In check. One block. King down.' },
});
