import type { MatchSetup } from '../../src/match';

/** Synthetic match recordings. Each row of turns is one command, including an explicit pass. */
export interface Recording {
  name: string;
  setup: MatchSetup;
  turns: string[][];
  final: string;
  engine?: string;
  reverseLift?: boolean;
  mate?: boolean;
  /** A seat without a reader number gets this recording instead. */
  legacy?: Recording;
}

const wall = { fen: '4k3/3n3p/2P5/8/8/8/8/R2QK3 w - - 0 1', kings: 'frost:icewall,spirit:mercy' };
const firstWall = [['!W:a1', 'Ke1-e2'], ['h7-h6']];
const knight = '7k/7p/8/8/8/8/7P/KN6 w - - 0 1';
const lift: Recording = {
  name: 'Lift from b1', setup: { fen: '4k3/8/5N2/8/8/8/8/1R2K3 w - - 0 1', hand: ['SkyLift', 'MirrorB'] },
  turns: [['!K:b1<>f6']], final: '4k3/8/5R2/8/8/8/8/1N2K3',
};
const race = [['a2-a4'], ['b7-b5'], ['a4xb5'], ['a7-a6'], ['b5xa6'], ['c7-c6'], ['a6-a7'], ['d7-d6']];
const promotion = 'rsmgkola/pppppppp/8/8/8/8/PPPPPPPP/ALOGKMSR w - - 0 1';
const standard: Recording = { name: 'Standard promotion', setup: { fen: promotion }, turns: [...race, ['a7xb8=Q']],
  final: 'rQmgkola/4pppp/2pp4/8/8/8/1PPPPPPP/ALOGKMSR' };
export const records: Recording[] = [
  { name: 'One Ice Wall', setup: wall, turns: [...firstWall, ['c6xd7']], final: '4k3/3P4/7p/8/8/8/4K3/R2Q4' },
  { name: 'Two Ice Walls', setup: wall, engine: 'sha256:e5b4924aac1cb1a1cf3251f4a206bc1c77f89e5a5261816e69f5a81f1465cfe4',
    turns: [...firstWall, ['!W:d1', 'c6xd7']], final: '4k3/3P4/7p/8/8/8/4K3/R2Q4' },
  { name: 'Three Beast captures', setup: { fen: '7k/pppp4/S7/8/8/8/8/7K w - - 0 1' },
    turns: [['Sa6xa7xb7xc7']], final: '7k/2Sp4/8/8/8/8/8/7K' },
  { name: 'Haste twice', setup: { fen: knight, kings: 'flame:haste,none' },
    turns: [['Nb1-c3!H', 'Nc3-d5']], final: '7k/7p/8/3N4/8/8/7P/K7' },
  { name: 'Haste card then pass', setup: { fen: knight, hand: ['Haste'] },
    turns: [['Nb1-c3!H', '--']], final: '7k/7p/8/8/8/2N5/7P/K7' },
  lift, { ...lift, name: 'Lift from f6', reverseLift: true },
  { ...lift, name: 'Mirror copies Lift', turns: [['!K:b1<>f6!Z']] },
  { name: 'Freeze card then pawn', setup: { hand: ['Freeze', 'Haste', 'Leap', 'March'] },
    turns: [['!F:e7', 'e2-e4']], final: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR' },
  standard,
  { name: 'Lineup promotion', setup: { fen: promotion, promotion: 'lineup' }, turns: [...race, ['a7xb8=O']], legacy: standard,
    final: 'rOmgkola/4pppp/2pp4/8/8/8/1PPPPPPP/ALOGKMSR' },
  { name: 'Checkmate', setup: { fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1' }, turns: [['Qg6-g7']],
    final: '7k/6Q1/5K2/8/8/8/8/8', mate: true },
];
