import type { Tone } from '../page/letters';
import type { HomeName } from './asked';

/** THE SEVEN HOMES that Saar approved on 26 December. The hall is one of them (hall.ts draws its words and its air), and here are the places of the other six.
 * Each one has three pictures in its folder: `hall`, the painting with Play, Friend, Daily and Learn; `words`, Continue on the place of Play, the same word pressed, and the stone for Sign in; `down`, every key pressed.
 * All places are in dots of the picture, one dot for one CSS pixel. */
export type Key = 'play' | 'line' | 'friend' | 'daily' | 'learn' | 'sign' | 'gear';
export interface Stone {
  /** The stone with its lower edge: all of it takes a press. */
  at: readonly [x: number, y: number, w: number, h: number];
  /** For a word that is set by the game: its middle line, the size of its letters, and the room between the edges of the stone. */
  word?: { y: number; high: number; room: number };
}
export const WIDE = 718, TALL = 937;
/** The second line of a place: its letters, their colour, and a line of light or shade below them. */
export interface Say { size: number; tone: Tone; edge?: string; under?: `#${string}`; /** ` >` stands after the word; a screen reader does not hear it. */ more?: boolean }
export interface Home { folder: string; stones: Readonly<Record<Key, Stone>>; /** Rows of `words`. */ sheet: number; /** Where the pressed Continue begins: this row of the window is row TALL of `words`. */ low: number; say?: Say; /** Rows of the painting: TALL, or those of a phone. */ tall?: number }
export const FOLDER = '/ui/lands/home/';

/** The hall has its own light for the gear and the stone for Sign in; in the other six they stand in the same place. */
const CORNERS = { sign: { at: [20, 14, 126, 48] }, gear: { at: [646, 12, 56, 56] } } as const satisfies Partial<Record<Key, Stone>>;
export const HALL: Readonly<Record<Key, Stone>> = {
  play: { at: [132, 626, 452, 96] },
  line: { at: [140, 744, 436, 72], word: { y: 774, high: 39, room: 372 } },
  friend: { at: [32, 842, 214, 68] },
  daily: { at: [260, 842, 202, 68] },
  learn: { at: [478, 842, 206, 68] },
  ...CORNERS,
};
type Box = Stone['at'];
const place = (letter: string, low: number, [play, line, friend, daily, learn]: readonly Box[], y: number, room: number, say: Say): Home =>
  ({ folder: `${FOLDER}${letter}/`, sheet: TALL + 96 + 48, low, say, stones: { play: { at: play }, line: { at: line, word: { y, high: say.size, room } }, friend: { at: friend }, daily: { at: daily }, learn: { at: learn }, ...CORNERS } });
export const PLACES: Readonly<Record<Exclude<HomeName, 'hall'>, Home>> = {
  a: place('a', 670, [[226, 672, 266, 90], [182, 768, 354, 50], [72, 834, 176, 84], [270, 834, 176, 84], [472, 834, 172, 84]], 792, 350, { size: 26, tone: ['#f1dfbe', '#e6d3b3'], edge: '#141423' }),
  b: place('b', 666, [[180, 668, 358, 90], [160, 760, 396, 50], [0, 826, 228, 100], [240, 824, 226, 104], [492, 826, 226, 100]], 780, 384, { size: 28, tone: '#e5f4f3', edge: '#172332' }),
  c: place('c', 624, [[196, 626, 326, 94], [168, 730, 382, 50], [4, 782, 188, 112], [272, 838, 174, 76], [548, 782, 170, 124]], 753, 378, { size: 28, tone: ['#fbf1d4', '#f6e7cb'], edge: '#413b56' }),
  d: place('d', 674, [[206, 676, 306, 86], [180, 764, 358, 48], [36, 818, 210, 94], [256, 818, 206, 94], [474, 818, 206, 94]], 776, 350, { size: 26, tone: ['#ccd3d4', '#bbc4c6'], edge: '#121720' }),
  e: place('e', 668, [[200, 670, 318, 86], [180, 758, 358, 48], [48, 834, 200, 92], [258, 834, 204, 92], [472, 834, 198, 92]], 781, 352, { size: 26, tone: '#261e3a', under: '#d6ccda' }),
  f: place('f', 650, [[180, 652, 358, 92], [100, 754, 518, 50], [36, 840, 206, 68], [256, 840, 206, 68], [478, 840, 206, 68]], 782, 500, { size: 30, tone: '#faf0d8', under: '#18244e' }),
};

export const PHONE_WIDE = 585, PHONE_TALL = 1266;
const PHONE_CORNERS = { sign: { at: [21, 84, 150, 63], word: { y: 115, high: 26, room: 140 } }, gear: { at: [492, 75, 78, 78] } } as const satisfies Partial<Record<Key, Stone>>;
export const phoneHome = (name: HomeName): Home => ({ folder: `${FOLDER}phone/${name}/`, sheet: PHONE_TALL + 116, low: 871, tall: PHONE_TALL, say: { size: 32, tone: ['#ffffff', '#d7e1f4'], edge: '#070c1a', more: true }, stones: {
  play: { at: [72, 873, 441, 108] }, line: { at: [90, 1002, 405, 84], word: { y: 1035, high: 32, room: 340 } }, friend: { at: [24, 1107, 171, 78] }, daily: { at: [207, 1107, 171, 78] }, learn: { at: [390, 1107, 171, 78] },
  ...PHONE_CORNERS,
} });

export const PHONE_LINEUP: Home = { folder: `${FOLDER}phone/lineup/`, sheet: PHONE_TALL + 116, low: 871, tall: PHONE_TALL, say: PLACES.e.say, stones: {
  play: { at: [129, 930, 327, 102] }, line: { at: [108, 1035, 369, 72], word: { y: 1062, high: 26, room: 352 } }, friend: { at: [39, 1122, 162, 78] }, daily: { at: [210, 1122, 165, 78] }, learn: { at: [384, 1122, 162, 78] },
  ...PHONE_CORNERS,
} };
