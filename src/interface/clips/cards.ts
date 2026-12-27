/** The clips of the cards that are no king's power, and of two rules of cards. */
import type { ReleasedCardId } from '../../content/cards';
import type { Clip } from './script';

export const CARD_CLIPS: readonly Clip[] = [
  { id: 'crashlanding', name: 'Crash Landing', hero: 'b1', crop: 'b1', ms: 7900, mode: 'cards', hand: ['CrashLanding', 'Strike', 'Flight'],
    fen: '7k/8/8/8/1a1a4/8/8/1N5K w - - 0 1',
    beats: [[900, 'CrashLanding'], [1900, 'b1'], [3600, 'c4'], [6200, 'end']], stills: [1400, 3200, 5800] },
  { id: 'giftring', name: 'Gift Ring', hero: 'c3', crop: 'b1', ms: 8000, mode: 'cards', hand: ['GiftRing', 'Strike', 'Flight'],
    fen: '7k/8/8/8/1r6/2Pn4/8/1R5K w - - 0 1',
    beats: [[900, 'GiftRing'], [1900, 'c3'], [4000, 'b1'], [5000, 'b4'], [6900, 'end']], stills: [1500, 3600, 6700] },
  { id: 'curse', name: 'Curse', hero: 'b3', threat: ['b3', 'e3'], crop: 'b1', ms: 7800, mode: 'cards', hand: ['Curse', 'Freeze', 'Vault'],
    fen: '7k/8/8/8/5p2/1q2R3/8/7K w - - 0 1',
    beats: [[1200, 'Curse'], [2300, 'b3'], [3600, 'c4'], [5300, 'end'], [5800, 'foe', 'f4-f3']], stills: [620, 3580, 6700] },
  { id: 'skylift', name: 'Lift', hero: 'b1', crop: 'b1', ms: 7600, mode: 'cards', hand: ['SkyLift', 'Freeze', 'Strike'],
    fen: '7k/8/8/8/8/4pN2/1P6/1R1R3K w - - 0 1',
    beats: [[900, 'SkyLift'], [1900, 'b1'], [3000, 'b2', 'no'], [4100, 'f3'], [6500, 'end']] },
  { id: 'firestarter', name: 'Fire Starter', hero: 'b5', crop: 'b5', ms: 8680, mode: 'cards', hand: ['FireStarter'],
    fen: '2b1r2k/1p6/8/1N6/8/8/8/7K w - - 0 1',
    beats: [[1000, 'FireStarter'], [2000, 'b5'], [3300, 'b7', 'no'], [4600, 'e8'], [7100, 'end']], say: ['Like a Queen,', 'far row only.'] },
  { id: 'rally', name: 'Rally', hero: 'b1', crop: 'b1', ms: 9600, mode: 'cards', hand: ['Rally', 'Freeze', 'Vault'],
    fen: '7k/8/8/8/8/8/3N4/1R2b2K w - - 0 1', // the start of Haste, with a knight
    beats: [[800, 'Rally'], [1700, 'b1'], [2700, 'e1', 'no'], [3800, 'b3'], [5200, 'b3', 'no'], [6200, 'd2'], [7100, 'f3'], [8700, 'end']], stills: [2300, 5000, 8680] },
  { id: 'quake', name: 'Earthquake', hero: 'd3', threat: ['c4', 'd3'], crop: 'b1', ranks: 5, ms: 7400, mode: 'cards', hand: ['EarthQuake', 'Freeze', 'Vault'],
    fen: '7k/8/8/8/2p1p3/3Nnp2/2R5/7K w - - 0 1',
    beats: [[1200, 'EarthQuake'], [2500, 'd3'], [4700, 'end'], [5300, 'foe', 'b5-b4']], stills: [620, 2480, 6200] },
  { id: 'salvation', name: 'Salvation', hero: 'e3', crop: 'b1', ms: 7800, mode: 'cards', hand: ['Salvation', 'Burn'],
    fen: '7k/8/8/8/2n5/2P1R3/1P6/7K b - - 0 1', // the start of Sacrifice
    beats: [[500, 'foe', 'Nc4xe3'], [2600, 'Salvation'], [3800, 'e1'], [6100, 'end']], stills: [480, 3780, 6080] },
  { id: 'mirror', name: 'Mirror', hero: 'b1', crop: 'b1', ms: 9900, mode: 'cards', hand: ['MirrorB', 'Strike'],
    fen: '7k/8/8/8/5p2/8/8/1N5K w - - 0 1',
    beats: [[800, 'MirrorB'], [1700, 'b1'], [2600, 'b4'], [4200, 'end'], [4700, 'foe', 'f4-f3'], [5600, 'Strike'], [6400, 'b4'], [7200, 'e1'], [8800, 'end']], stills: [780, 2580, 7180] },
  { id: 'morph', name: 'Morph', hero: 'c2', crop: 'b1', ms: 9800, mode: 'cards', hand: ['MorphP', 'Freeze', 'Strike'],
    fen: '7k/8/8/8/3p1p2/8/2P5/7K w - - 0 1',
    beats: [[800, 'MorphP'], [1700, 'c2'], [3000, '=N'], [4500, 'end'], [5000, 'foe', 'f4-f3'], [6000, 'c2'], [7000, 'd4'], [8900, 'end']], stills: [780, 2980, 6980] },
  // Two rules of cards.
  { id: 'free', name: 'Free cards', hero: 'c1', crop: 'b1', ms: 9900, mode: 'cards', hand: ['Strike', 'Freeze'],
    fen: '7k/8/8/8/3np3/8/8/1RN4K w - - 0 1', says: [[600, 'Free:', 'still', 'move.'], [5400, 'Uses', 'your', 'move.']],
    beats: [[600, 'Freeze'], [1400, 'd4'], [2700, 'b1'], [3400, 'b2'], [4300, 'end'], [4700, 'foe', 'e4-e3'], [5400, 'Strike'], [6100, 'c1'], [6800, 'c4'], [8300, 'b2', 'no'], [9000, 'end']], stills: [3380, 6780, 8980] },
  { id: 'rest', name: 'A card that rests', hero: 'b5', crop: 'b3', ms: 9900, mode: 'cards', hand: ['Freeze', 'Burn'],
    fen: '7k/8/3p4/1R6/8/8/8/7K w - - 0 1', says: [[0, 'No target', 'yet.'], [4520, 'Now a', 'target.']],
    beats: [[700, 'Burn', 'no'], [1700, 'b5'], [2500, 'b3'], [3600, 'end'], [4100, 'foe', 'd6-d5'], [5400, 'Burn'], [6100, 'b3'], [6800, 'd5'], [8900, 'end']] },
];

/** The clip of each released card, by its id in `CLIPS`. A card without a clip is not here. */
export const CLIP_OF_CARD: Partial<Record<ReleasedCardId, string>> = {
  Freeze: 'freeze', IceWall: 'icewall', Strike: 'strike', Firewall: 'firewall', Burn: 'burn', Control: 'control', Mimic: 'mimic', Vault: 'hop',
  Salvation: 'salvation', MirrorB: 'mirror', EarthQuake: 'quake', FireStarter: 'firestarter', Rally: 'rally', MorphP: 'morph', Curse: 'curse', SkyLift: 'skylift', GiftRing: 'giftring', CrashLanding: 'crashlanding',
};
