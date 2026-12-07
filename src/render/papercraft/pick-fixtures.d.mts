/** The squares of the stone Rook cards in front of a Dark pawn (pick-fixtures.mjs). */
export declare const DARK_ROOK_CASES: readonly { readonly pawn: number; readonly front: number }[];
/** A `kingdown.save` record: Dark at the bottom, the stone Rook on d8 and a8 (pick-fixtures.mjs). */
export declare const DARK_ROOK_SAVE: {
  readonly back: string; readonly fen: string; readonly moves: readonly string[];
  readonly white: 'ai'; readonly black: 'human'; readonly skill: string; readonly coords: boolean; readonly resigned: null;
  readonly sound: boolean; readonly pace: 'normal';
  readonly rules: { readonly kings: readonly [null, null]; readonly hands: readonly [readonly never[], readonly never[]] };
};
