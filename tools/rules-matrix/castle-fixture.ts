/** The original one-ply G2 witness, used to check regression emission and classification. */
import type { ShrunkCase } from './shrink';

const shrunk: ShrunkCase = {
  kind: 'one-move', invariant: 'state.lan-unique', message: 'LAN O-O twice (tags none, haste)',
  rules: { classicChess: true, kings: [{ king:'Flame', power:'Haste' }, null] },
  fen: '4k3/p7/8/8/8/8/8/4K2R b K - 0 1', move: { captures:[], from:48, to:40 }, lan: 'a7-a6', plies: 1,
  removed: { pieces:0, cards:0, ruleKeys:0, statusFields:0 }, size: { before:5, after:5 }, evaluations:4,
};
export const CASTLE_FIXTURE = {
  id: 'G2-castle', title: 'a power-tagged castle prints the same LAN as the plain castle', where: ['src/rules/setup.ts'], shrunk,
};
export const castleEmission = { name: 'fixed-G2-castle', engine: 'clean-must-pass' as const,
  applies: [{ lan: 'O-O', power: null, count: 1 }, { lan: 'O-O!H', power: 'haste', count: 1 }] };
