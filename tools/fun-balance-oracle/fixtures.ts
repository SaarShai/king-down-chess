import { balance, pairedBalance, type Side, type Trial } from './balance';
import { discoveryAha, holderValue, skillLift, skillTrace, type AhaPosition, type HolderGame, type LadderGame } from './discovery';
import { funMetrics, type Decision, type ObservedGame } from './fun';

const a = { seed: 'fixture-a', startGroup: 'synthetic-a' };
const b = { seed: 'fixture-b', startGroup: 'synthetic-b' };

export const candidate: readonly Trial[] = [
  { ...a, leg: 0, seat: 0, reason: 'checkmate', winner: 0 },
  { ...a, leg: 1, seat: 1, reason: 'stalemate', winner: null },
  { ...b, leg: 0, seat: 0, reason: 'actionCap', winner: null },
  { ...b, leg: 1, seat: 1, reason: 'checkmate', winner: 0 },
];
export const control: readonly Trial[] = [
  { ...a, leg: 0, seat: 0, reason: 'stalemate', winner: null },
  { ...a, leg: 1, seat: 1, reason: 'checkmate', winner: 0 },
  { ...b, leg: 0, seat: 0, reason: 'adjudicatedResign', winner: 0 },
  { ...b, leg: 1, seat: 1, reason: 'adjudicatedDraw', winner: null },
];

export const decision = (side: Decision['side'], materialCp: number, scores: readonly number[]): Decision => ({
  side, materialCp, family: 'plain', grades: scores.map((cp, at) => ({ successor: `child-${at}`, cp })),
});
export const observed: readonly ObservedGame[] = [
  {
    reason: 'checkmate', winner: 0, startMaterialCp: 0,
    moves: [
      { ...decision(0, 0, [-300, -325, -440]), heldTurn: true, heldItems: ['token', 'boost'], offeredItems: ['token'] },
      { ...decision(0, 100, [120, 90, 10]), family: 'boost', heldItems: ['token', 'boost'], offeredItems: ['boost'],
        spentItems: ['boost'], offeredFeatures: ['boost'], playedFeatures: ['boost'] },
      { ...decision(1, 300, [-525]), heldItems: ['token'], offeredItems: ['token'], spentItems: ['token'] },
      decision(0, 300, [490, 486, 385]),
    ],
  },
  {
    reason: 'stalemate', winner: null, startMaterialCp: 100,
    moves: [
      { ...decision(1, 100, [0]), heldTurn: true, heldItems: ['token'], offeredItems: ['token'] },
      { ...decision(1, 100, [0]), heldItems: ['later'], offeredItems: ['later'] },
    ],
  },
  {
    reason: 'actionCap', winner: null, startMaterialCp: 0,
    moves: [{ ...decision(0, 0, [0]), heldItems: ['token'], offeredItems: ['token'] }],
  },
];

export const ahaPosition = (seed: string, deepJudge: number, deepByPiece = true): AhaPosition => ({
  seed, game: `mirror-${seed}`, legal: 3, pieceAlive: true,
  naive: { move: 'first', cp: 90, byPiece: true },
  mid: { move: 'middle', cp: 110, byPiece: false },
  deep: { move: 'last', cp: 130, byPiece: deepByPiece },
  judge: { first: 100, middle: 120, last: deepJudge },
});

export const ladderCandidate: readonly LadderGame[] = [a.seed, b.seed].flatMap(seed =>
  ([0, 1] as const).map((deepColor): LadderGame => ({ seed, lo: 1, hi: 2, deepColor, reason: 'checkmate', winner: deepColor })));
export const ladderControl: readonly LadderGame[] = ladderCandidate.map(g => ({ ...g, reason: 'stalemate', winner: null }));
const holderGame = (g: Trial, depth: number): HolderGame =>
  ({ seed: g.seed, depth, holderColor: g.seat, reason: g.reason, winner: g.winner });
const holderReturn = (games: readonly Trial[], winner: (seat: Side) => Side | null) => games.flatMap(g => {
  const wonBy = winner(g.seat);
  return [holderGame(g, 1), { ...holderGame(g, 2), reason: wonBy === null ? 'stalemate' : 'checkmate', winner: wonBy } as const];
});
export const holderCandidate: readonly HolderGame[] = holderReturn(candidate, seat => seat);
export const holderControl: readonly HolderGame[] = holderReturn(control, () => null);

export function measureFixtures() {
  const naive = holderValue(holderCandidate, holderControl, 1), deep = holderValue(holderCandidate, holderControl, 2);
  return {
    balance: balance(candidate), pairedBalance: pairedBalance(candidate, control), fun: funMetrics(observed),
    discovery: {
      skill: skillTrace(ladderCandidate), skillLift: skillLift(ladderCandidate, ladderControl),
      holder: { naive, deep, learningGapPp: naive.deltaPp === null || deep.deltaPp === null ? null : deep.deltaPp - naive.deltaPp },
      aha: discoveryAha([ahaPosition(a.seed, 140), ahaPosition(b.seed, 200)],
        [ahaPosition(a.seed, 110), ahaPosition(b.seed, 100, false)]),
    },
  };
}
