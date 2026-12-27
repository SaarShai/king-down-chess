/** Seed 83 of the draw in force. The first game keeps this army if the pool changes. */
export const FIRST_DEAL = 'QRNAKBBS';

// The four other first lineups have the same Bot in a pieces-only game. Home still deals FIRST_DEAL.
const firstLineups = new Set([FIRST_DEAL, 'QRNGKABS', 'QRLAKBBS', 'QROAKBBS', 'QRMAKBBS']);
export const isFirstDeal = (back: string): boolean => firstLineups.has(back);

/** Start-up stores an empty game before Start; only a move or the deal key ends the first visit. */
export const isFirstVisit = (dealt: boolean, moves: number): boolean => !dealt && moves === 0;
