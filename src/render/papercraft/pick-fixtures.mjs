// Forced boards for the pick checks: the unit tests (PaperPicker.test.ts) and the browser check (tools/verify-ui-sweep.mjs)
// use the same data. Plain JavaScript with no import, so that Node can load it with no build.

/** The squares (0 = a1 .. 63 = h8) of the stone Rook cards in front of a Dark pawn, as the case of each pawn. */
export const DARK_ROOK_CASES = [{ pawn: 51, front: 59 }, { pawn: 48, front: 56 }];
/**
 * The person plays Dark, so the board turns: Dark stands at the bottom, and its back row is nearest to the camera. The
 * stone Rook is the widest and tallest card of the start rows: here it stands on d8 and on a8, directly in front of the
 * pawns on d7 and a7. Both Rooks have no move, so their selection shows no mark. The Bot (Light) played e2-e4: the
 * turn is the person's. The save has the shape of `kingdown.save` (src/screen/save.ts); Continue on Home opens it.
 */
export const DARK_ROOK_SAVE = {
  back: '', fen: 'rnbrkbnq/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', moves: ['e2-e4'],
  white: 'ai', black: 'human', skill: 'beginner', coords: true, resigned: null, sound: false, pace: 'normal',
  rules: { kings: [null, null], hands: [[], []] },
};
