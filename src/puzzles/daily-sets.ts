/**
 * The Daily Sets: 23 runs of three puzzles, each puzzle in one set only. Seal I is a warm-up with a new piece,
 * Seal II a tactic with a card or a king power, Seal III the Crown: a checkmate in one with a new piece.
 * The difficulty grows through the list. src/puzzles/daily.test.ts checks each rule of the table.
 */
export const DAILY_SETS: readonly (readonly [string, string, string])[] = [
  ['ar-queen-snipe', 'tc-k1-spirit-safe-by-the-king', 'tc-a4-paladin-the-last-ride'],
  ['ar-back-shot', 'cd-hop', 'bs-chain-mate'],
  ['bs-two-bite', 'cd-sky-lift', 'ar-smother'],
  ['bs-fork-eater', 'tc-k2-shadow-the-king-hunts', 'ar-discover-shot'],
  ['bs-pawn-chain', 'tc-k5-earth-the-long-march', 'ar-two-archers'],
  ['pl-jump-wall', 'cd-burn', 'og-knight-throw'],
  ['ar-corner', 'cd-mimic', 'og-queen-bait'],
  ['og-crush', 'cd-salvation', 'pl-heroic'],
  ['ms-swap-rook', 'kg-flame-strike', 'og-pawn-throw'],
  ['tc-a1-archer-arrow-over-the-wall', 'kg-shadow-touch', 'pl-shield'],
  ['tc-a2-beast-three-in-a-row', 'tc-k3-flame-two-jumps', 'gd-block-strike'],
  ['tc-a3-ogre-the-push', 'tc-k4-frost-wall-of-ice', 'ms-swap-knight'],
  ['tc-a5-guard-the-shield-that-stays', 'tc-k6-sky-from-the-sky', 'ms-bite-cover'],
  ['tc-a6-maester-trade-places', 'tc-c1-burn-fire-in-the-centre', 'ar-backward-mate'],
  ['ar-diagonal-snipe', 'tc-c2-sky-lift-trade-in-the-air', 'bs-fortress'],
  ['ar-defended-rook', 'tc-c3-hop-one-hop', 'bs-triple-mate'],
  ['bs-three-bite', 'tc-c4-control-borrowed-move', 'ar-step-block'],
  ['bs-guard-wall', 'tc-c5-mimic-the-archer-flies', 'og-guard-discover'],
  ['bs-bite-check', 'cd-control', 'og-shield-push'],
  ['og-rook-throw', 'kg-sky-flight', 'pl-vanish'],
  ['pl-cheap-lance', 'kg-sky-sacrifice', 'gd-king-captures'],
  ['bs-stop-in-time', 'tc-c6-salvation-sacrifice-return-and-rise', 'pl-heroic-block'],
  ['og-shove-fork', 'tc-c7-strike-freeze-strike-then-freeze', 'ms-double-swap'],
];
