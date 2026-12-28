/**
 * The clips of the king powers, and the two starts of a script: a power starts at the king's medal, its card in the hand.
 * One script serves both. Where the card is not the same as the power (March), its start has its own taps.
 */
import { POWERS_BALANCED } from '../../rules/rules';
import type { CardName, KingName, PowerName } from '../../rules/engine';
import type { Beat, Clip } from './script';

const start = (clip: Clip, spot: string): readonly Beat[] => clip.beats.map(b => b[1] === 'power' || b[1] === clip.hand?.[0] ? [b[0], spot] : b);
/** The same script from the first card of `hand`. Its id ends in `-card`. */
const asCard = (clip: Clip, hand: readonly CardName[], more: Partial<Clip> = {}): Clip => ({ ...clip, id: `${clip.id}-card`, mode: 'cards', kings: undefined, hand, beats: start(clip, hand[0]), ...more });
/** The same script from the medal of a king. Its id ends in `-power`. */
const asPower = (clip: Clip, king: KingName, power: PowerName): Clip => ({ ...clip, id: `${clip.id}-power`, mode: 'powers', kings: [{ king, power }, null], hand: undefined, beats: start(clip, 'power') });

const HASTE: Clip = { id: 'haste', name: 'Haste', hero: 'b1', crop: 'b1', ms: 8600, mode: 'powers', kings: [{ king: 'Flame', power: 'Haste' }, null],
  fen: '7k/8/8/8/8/5p2/8/1R2b2K w - - 0 1',
  beats: [[900, 'power'], [1800, 'b1'], [2800, 'e1', 'no'], [4000, 'b3'], [5700, 'e3'], [7300, 'end']], stills: [2900, 5680, 7280] }; // no tap on f3: the match would let the rook go
const FLIGHT: Clip = { id: 'flight', name: 'Flight', hero: 'c2', crop: 'b2', ranks: 5, ms: 8000, mode: 'powers', kings: [{ king: 'Stratus', power: 'Flight' }, null],
  fen: '7k/8/8/4n3/4p3/2P5/1PRN1K2/8 w - - 0 1', // the king has no mark: he cannot fly
  beats: [[900, 'power'], [1900, 'c2'], [3200, 'e4', 'no'], [4500, 'd4'], [6500, 'end']], stills: [1880, 4480, 6480] };
const SACRIFICE: Clip = { id: 'sacrifice', name: 'Sacrifice', hero: 'c3', crop: 'b1', ms: 7800, mode: 'powers', kings: [{ king: 'Stratus', power: 'Sacrifice' }, null],
  fen: '7k/8/8/8/2n5/2P1R3/1P6/7K b - - 0 1',
  beats: [[500, 'foe', 'Nc4xe3'], [2600, 'power'], [3800, 'c3'], [6300, 'end']], stills: [1440, 3780, 6280] };
const MARCH: Clip = { id: 'march', name: 'March', hero: 'c3', crop: 'b1', ranks: 5, ms: 8800, mode: 'powers', kings: [{ king: 'Mud', power: 'March' }, null],
  fen: '7k/8/8/1p6/8/2P1P3/1P1P1P2/7K w - - 0 1',
  beats: [[900, 'c3'], [1900, 'c5'], [3400, 'end'], [3900, 'foe', 'b5-b4'], [4900, 'e3'], [5900, 'e5'], [7500, 'end']], stills: [1880, 5880, 7480] };
const LEAP: Clip = { id: 'leap', name: 'Leap', hero: 'c1', crop: 'b1', ranks: 5, ms: 7800, mode: 'powers', kings: [{ king: 'Mud', power: 'Leap' }, null],
  fen: '7k/8/8/2b5/8/2P5/2P5/2RN3K w - - 0 1',
  beats: [[900, 'c1'], [2000, 'power'], [3300, 'e1', 'no'], [4600, 'c5'], [6400, 'end']], stills: [1500, 4580, 6380] };

export function deathTouchClip(reach = POWERS_BALANCED.deathTouchReach): Clip {
  return { id: 'deathtouch', name: 'Death Touch', hero: 'd3', crop: 'b1', ranks: 5, ms: 9200, mode: 'powers',
    kings: [{ king: 'Shadow', power: 'DeathTouch' }, null], deathTouchReach: reach,
    fen: reach ? '7k/8/8/3n1p2/8/1n1K4/2p5/3n4 w - - 0 1' : '7k/8/8/3n1p2/2n5/3K4/2p5/8 w - - 0 1',
    beats: [[900, 'd3'], [2000, reach ? 'b3' : 'd5', 'no'], [3200, reach ? 'd5' : 'c4'], [4600, 'end'],
      [5100, 'foe', 'f5-f4'], [5900, 'd3'], [6700, 'c2'], [8100, 'end']], stills: [1900, 3500, 8080] };
}

export const POWER_CLIPS: readonly Clip[] = [
  deathTouchClip(),
  { id: 'nightking', name: 'Darkness: your King', hero: 'd2', crop: 'b1', ms: 6600, mode: 'powers', kings: [{ king: 'Shadow', power: 'Darkness' }, null],
    fen: '7k/8/8/8/8/3P4/3K4/8 w - - 0 1',
    beats: [[900, 'd2'], [2200, 'd4', 'no'], [3500, 'f4'], [5200, 'end']], stills: [2000, 3480, 5180] },
  { id: 'holylight', name: 'Holy Light', hero: 'e3', threat: ['b3', 'e3'], crop: 'b1', ms: 9700, mode: 'powers', kings: [{ king: 'Spirit', power: 'HolyLight' }, null],
    fen: '7k/8/8/8/3p4/1q2N3/8/3B1K2 w - - 0 1',
    beats: [[900, 'f1'], [1800, 'e2'], [3500, 'end'], [4000, 'foe', 'Qb3xd1', 'e3', 'b3 d4']], stills: [620, 4700, 8600] },
  LEAP, asCard(LEAP, ['Leap', 'Freeze', 'Mimic']),
  MARCH, asCard(MARCH, ['March', 'Burn', 'Control'], { ms: 9400, stills: [1880, 2880, 6400], // once, one pawn, and only a pawn that has left its first row
    beats: [[900, 'March'], [1900, 'c3'], [2900, 'c5'], [4400, 'end'], [4900, 'foe', 'b5-b4'], [5900, 'e3'], [6900, 'e4'], [8000, 'end']] }),
  HASTE, asCard(HASTE, ['Haste', 'Salvation', 'Vault']),
  FLIGHT, asCard(FLIGHT, ['Flight', 'Burn', 'Control']),
  SACRIFICE, asCard(SACRIFICE, ['Sacrifice', 'Burn']),
];

/** The other start of the clips that `clips.ts` has: Ice Wall and Freeze as cards, Strike as a power. */
export function otherStarts(clips: readonly Clip[]): Clip[] {
  const of = (id: string) => clips.find(c => c.id === id)!;
  return [asCard(of('icewall'), ['IceWall', 'Strike', 'Vault']), asCard(of('freeze'), ['Freeze', 'Strike', 'Vault']), asPower(of('strike'), 'Flame', 'Strike')];
}

/** For the Guide: the clips of each power, in the order of its page. */
export const CLIPS_OF_POWER: Readonly<Record<PowerName, readonly string[]>> = {
  Freeze: ['freeze'], IceWall: ['icewall'], Strike: ['strike-power'], Haste: ['haste'], Flight: ['flight'], Sacrifice: ['sacrifice'], March: ['march'], Leap: ['leap'],
  HolyLight: ['holylight'], Mercy: ['shelter', 'mercy'], DeathTouch: ['deathtouch'], Darkness: ['darkness', 'nightking', 'dusk'],
};
/** And the clip of each card that is a power too. */
export const CLIP_OF_POWER_CARD: Partial<Record<CardName, string>> = {
  Freeze: 'freeze-card', IceWall: 'icewall-card', Strike: 'strike', Haste: 'haste-card', Flight: 'flight-card', Sacrifice: 'sacrifice-card', March: 'march-card', Leap: 'leap-card',
};
