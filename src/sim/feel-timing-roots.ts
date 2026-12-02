import { POWERS_BALANCED, type CardName, type Rules } from '../rules/rules';

const positions = [
  'bqmnk1bm/1pp1pa2/p2p1p1p/6p1/P2PP1P1/1PN5/2PM1PBP/BQ2KMA1 w - - 2 9',
  'msak1nbn/pp1ppp2/1l5p/2p2L1N/8/P6P/KPPPPPP1/1SAM1NB1 b - - 2 9',
  'q1r1kbgm/nr2pppp/p1p5/1p1p4/1PP2P2/1N4P1/P2PP1BP/QR1RKGM1 w - - 0 10',
  '1kqrramb/2ppppp1/1p2g2p/p1P5/4P2P/1Q6/PPKPRPPA/G2R1M1B b - - 0 10',
  'k1bsao1a/1p1p2p1/1Pp2p1p/8/4P3/1P6/1BPP1P1P/MK1SQAOA w - - 0 11',
  '1mb1ar1g/ppap2kp/6p1/P1p2p1P/1P1pQ3/B1Pq2P1/4PP2/M2AARKG b - - 0 11',
  'm1bkg1mq/2ap2pp/2pn4/p3Bp1P/P1p5/1P1P4/2A1PPP1/M2MKGNQ w - - 2 12',
  'n1bkg3/Q1pp3r/1p3p2/6PR/2P1p3/l3P3/P2PGPP1/N1BK1A2 b - - 1 12',
  '2mbsark/p1pp2pp/np3p2/l3pPL1/P1P1P1PP/8/1P1PN3/M2BSARK w - - 1 13',
  'k1mbm1r1/prpppspl/5p2/1p5p/2PP4/2B2PPL/PP2P1RP/KMMR1S2 b - - 8 13',
  '1aqn1kbr/p2pp1p1/2pn1p1L/5l1p/PP5P/Q1P5/3PPPPR/1A1NNKB1 w - - 2 14',
  '2kmgo2/3ppp2/6pn/p6p/P3P1P1/3P4/1PPPON1P/MNBGK3 b - - 4 14',
];
const forcing = [
  '6rk/6pp/8/8/2N5/8/8/K7 w - - 0 20', '5r1k/6pp/8/8/2N5/8/8/K7 b - - 0 19',
  '5r1k/6pp/4n3/8/6Q1/8/1B6/6K1 w - - 0 20', '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20',
  '7k/8/6K1/8/8/8/8/6Q1 w - - 0 20', '7k/5K2/5N2/7A/8/8/8/8 w - - 0 20',
  '7k/6pp/3P4/3R4/8/8/8/6K1 w - - 0 20', '8/8/8/8/8/2k5/7r/K7 w - - 0 1',
  '8/8/8/8/8/8/2k4r/K7 b - - 0 1', '6rk/6pp/8/8/8/8/8/R4NK1 w - - 0 20',
  'N6k/6pp/8/8/8/8/8/R5K1 w - - 0 20', '7k/8/6K1/8/8/8/8/1Q6 w - - 0 20',
];
const endings = [
  '7k/8/8/8/4p3/8/3P4/6K1', '4k3/3p4/8/8/8/8/3Q4/4K3', '7k/4p3/8/8/8/8/P7/4K3',
  '7k/4p3/8/8/8/8/1P6/4K3', '7k/4p3/8/8/8/8/2P5/4K3', '7k/4p3/8/8/8/8/3P4/4K3',
  '7k/4p3/8/8/8/8/4P3/4K3', '7k/4p3/8/8/8/8/5P2/4K3', '7k/4p3/8/8/8/8/6P1/4K3',
  '7k/4p3/8/8/8/8/7P/4K3', '4k3/7p/8/8/8/8/P7/1C2K3', '4k3/7p/8/8/8/8/P7/O3K3',
];

const hand = ['Flight', 'Freeze', 'Strike', 'Vault'] as const satisfies readonly CardName[];
const balanced = { ...POWERS_BALANCED, kings: [null, null], hands: [[], []] } satisfies Partial<Rules>;

export const TIMING_ROOTS: readonly ({ fen: string; rules: Partial<Rules> } | { army: string; rules: Partial<Rules> })[] = [
  ...positions.map(fen => ({ fen, rules: balanced })),
  { army: 'RNBQKBNR', rules: { ...balanced, hands: [hand, hand] } as Partial<Rules> },
  ...positions.slice(1).map(fen => ({ fen, rules: { ...balanced, hands: [hand, hand] } as Partial<Rules> })),
  ...forcing.map((fen, i): { fen: string; rules: Partial<Rules> } => ({
    fen, rules: i < 2 ? { ...balanced, kings: [{ king: 'Flame', power: 'Haste' }, null] }
      : i === 2 ? { ...balanced, hands: [['Freeze'], []] }
        : i === 6 ? { ...balanced, hands: [['Strike'], []] }
          : i === 7 || i === 8 ? { ...balanced, secondPlayerDoubleFirstTurn: true } : balanced,
  })),
  ...endings.map((fen, i) => ({ fen: `${fen} ${i % 2 ? 'b' : 'w'} - - ${i === 3 ? 99 : 0} 20`, rules: balanced })),
];
