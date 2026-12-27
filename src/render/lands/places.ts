import type { LandLight } from './light';
import type { LandName } from './pick';

/** What the match does to the land. Each fact is one that both players see on the board:
 * your king is in check, the other king is in check or offers his crown, and the end. */
export type Mood = 'calm' | 'check' | 'brink' | 'won' | 'lost';
type Ramp = readonly [dark: string, middle: string, light: string];
type Spot = readonly [x: number, y: number];

/** One painting, cut to true pixels when it is shown. All places in it are parts of its width and height.
 * `mark` is the middle of the landmark, `spot` the place of the hidden event, `drift` where the weather starts, `size` a smaller painting for a wide landmark, `chain` a part that breaks when its king falls. */
export interface Picture { file: string; shape: number; size?: number; mark: number; spot: Spot; disc?: readonly [x: number, y: number, radius: number]; /** A tower before the disc: its tip, and half its width for each step down. */ spire?: readonly [x: number, y: number, slope: number]; chain?: readonly [x0: number, y0: number, x1: number, y1: number]; drift: readonly [x0: number, y0: number, x1: number, y1: number] }

export interface Weather {
  /** Cells for each second, and a slow swing to the side. */
  x: readonly [number, number]; y: readonly [number, number]; sway: number;
  life: readonly [number, number]; count: number; size: readonly [number, number];
  /** From its first colour to its last. */
  inks: readonly string[];
  /** Drawn to the middle of the disc. */
  drawn?: boolean;
}

export interface Place {
  /** The dark ground around the painting. */
  night: string;
  strip: Picture; wide: Picture;
  /** The land's own small palette, dark to light. */
  inks: string;
  /** The part of the painting that a colour belongs to. A mood changes one part and leaves the rest. */
  group(r: number, g: number, b: number): string;
  moods: Partial<Record<Mood, Partial<Record<string, Ramp>>>>;
  weather: Weather;
  /** The change of the steps before the Paper board, as a CSS filter. */
  paper?: string;
  light?: LandLight;
}

export const PLACES: Record<LandName, Place> = {
  // A wave that froze in the moment before it broke, with a ship in its crest.
  frost: {
    night: '#010e28',
    strip: { file: 'frost', shape: 3, mark: .712, spot: [.7357, .221], drift: [0, -.05, 1.1, .75] },
    wide: { file: 'frost-wide', shape: 1.5, mark: .654, spot: [.681, .0488], drift: [0, -.05, 1.1, .8] },
    inks: '000104 010614 010d26 021733 04224b 142535 082e60 033743 313849 0f3e77 034b4a 4c442e 164e8e 3a516f 036453 2561a1 4e6c8d 06815e 3774b5 887525 4989c9 6a8caf 0da56b 5f9fdc bfa323 22c77a 77b0e2 99b7d0 deba16 90c3f0 b0d5f3 d4eafa',
    group: (r, g, b) => r > b && g > b ? 'lamp' : r + g + b < 40 ? 'night' : g > b || (r < 30 && g > r * 3 && b - g < 16) ? 'aurora' : r + g + b < 130 ? 'night' : 'ice',
    moods: {
      check: { aurora: ['#1c0a26', '#b01830', '#ff6a4a'], night: ['#0a0312', '#120a2a', '#241a44'] },
      brink: { aurora: ['#0d3448', '#4fc4c0', '#f2fff0'] },
      won: { night: ['#2b2350', '#3a2c5c', '#5c4076'], aurora: ['#5c3c6c', '#e8845e', '#ffe08a'], ice: ['#3c4a86', '#c98fa6', '#fff1d0'] },
      lost: { aurora: ['#04141c', '#08222c', '#0f3440'], ice: ['#04162e', '#1c4268', '#7a9cbc'] },
    },
    weather: { x: [-13, -5], y: [9, 17], sway: 3, life: [2.6, 5], count: 34, size: [1, 1], inks: ['#b0d4f2', '#d7eaf8', '#76aede'] },
    paper: 'grayscale(1) sepia(.9) hue-rotate(158deg) saturate(2.2)',
    light: {
      pale: [1.15, 1.62, 3.61], deep: [.24, 1.54, 1.95], calm: { pale: [1.06, 1.42, 2.60], deep: [.55, 1.02, 1.12] }, shade: [.66, .80, 1.0], key: [1.16, 1.20, 1.24], from: [.72, -.42, -1.0, 1.15],
      pool: [-.10, .20, .16], at: [.62, -1.05, 1.15, 1.5], cool: [.90, .97, 1.08], warm: [1.03, 1.05, 1.07], rim: [.12, .26, .28],
    },
  },
  // A dead city under the black sun.
  shadow: {
    night: '#0a0410',
    strip: { file: 'shadow', shape: 3, size: .88, mark: .723, spot: [.729, .583], disc: [.7232, .2417, .0532], spire: [.7222, .275, .47], drift: [.45, .7, 1, .9] },
    wide: { file: 'shadow-wide', shape: 1.5, mark: .659, spot: [.659, .137], disc: [.6593, .0646, .0306], spire: [.6585, .0667, .35], drift: [.3, .2, 1, .5] },
    inks: '040204 09020a 160518 120a13 210c23 2e1130 291e2a 3a193c 48204a 3b303c 4d2f4f 592b5a 69396a 594959 7a487a 716870 8d548c 875e88 9e649d 8a8389 a17ba2 ae73ad bc83ba a39fa2 b796b6 cb95c7 c6b1c5 ddafd8 e1cfdf f5eef3',
    group: (r, g, b) => r + g + b > 500 ? 'ring' : r + g + b < 60 ? 'black' : 'plum',
    moods: {
      check: { ring: ['#ff2a3c', '#ff8a6a', '#fff4dc'], plum: ['#3a0614', '#a01832', '#ff5a50'], black: ['#080104', '#14030a', '#2a0610'] },
      brink: { ring: ['#8ad0ff', '#d8f0ff', '#ffffff'], disc: ['#1a1030', '#1a1030', '#1a1030'] },
      won: { disc: ['#fff6c8', '#fff6c8', '#fff6c8'], ring: ['#ffd060', '#fff0b0', '#ffffff'], plum: ['#36214a', '#b0628a', '#ffd9a8'], black: ['#120818', '#22122c', '#321d44'] },
      lost: { ring: ['#5a3a66', '#8a6a96', '#b8a0c0'], plum: ['#0c040e', '#26102a', '#5a3a60'] },
    },
    weather: { x: [-3, 3], y: [-9, -3], sway: 2, life: [3, 5.4], count: 30, size: [1, 1], inks: ['#653c60', '#b376ab', '#f5eff4'], drawn: true },
    paper: 'grayscale(1) sepia(.9) hue-rotate(238deg) saturate(1.7)',
    light: {
      pale: [1.15, 1.74, 3.31], deep: [3.5, .70, 2.25], calm: { pale: [1.08, 1.50, 2.55], deep: [1.35, .86, 1.22] }, shade: [.62, .58, .70], key: [1.26, 1.22, 1.30], from: [.62, -.62, -1.0, 1.1],
      pool: [.40, .30, .48], at: [.60, -1.05, 1.0, 1.3], cool: [.96, .93, 1.05], warm: [1.05, 1.02, 1.07], rim: [.26, .20, .32],
    },
  },
  // An anvil as big as a mountain, and the hammer that has just struck. No upright bar with a crossbar in any land: it reads as a church cross.
  flame: {
    night: '#0c0203',
    strip: { file: 'flame', shape: 3, size: .84, mark: .712, spot: [.767, .404], drift: [.45, .6, 1, .92] },
    wide: { file: 'flame-wide', shape: 1.5, mark: .617, spot: [.6305, .110], drift: [.4, .12, 1, .6] },
    inks: '090101 120204 200304 2f0505 430706 570906 670a06 5b2d04 770c06 870c06 832802 970f06 7b4704 ab1005 9d3803 bf1804 a05705 d01603 c44205 e21a02 b96e0b d95809 f82a01 f74d02 d4800e f56d05 f38519 f4a017 fcba62 fcc025 fedc55 ffe59c',
    group: (r, g) => r > 200 && g > 78 ? 'hot' : r + g < 62 ? 'soot' : 'red',
    moods: {
      check: { hot: ['#ffc850', '#fff4b8', '#ffffff'], red: ['#8a2404', '#ff8a18', '#ffe890'], soot: ['#100203', '#2c0705', '#5a1206'] }, // white heat: a red sky cannot turn red
      brink: { red: ['#160812', '#54162e', '#b84660'] },
      won: { hot: ['#205a80', '#6ac0e0', '#f4ffff'], red: ['#101a2c', '#34506e', '#8cb0c8'], soot: ['#04070e', '#070b14', '#0c121e'] },
      lost: { hot: ['#a82a08', '#e05a10', '#ffb040'], red: ['#1a0204', '#4a0a08', '#901c10'] },
    },
    weather: { x: [-5, 5], y: [-27, -12], sway: 2, life: [1.6, 3.4], count: 32, size: [1, 1], inks: ['#fef8bf', '#fba419', '#f93401', '#871007'] },
    paper: 'sepia(.75) hue-rotate(-26deg) saturate(2.6) contrast(1.3)',
    light: {
      pale: [.83, .87, .90], deep: [.80, .98, 1.13], paper: { pale: [1.02, .82, .68], deep: [.95, .40, .26] }, shade: [.84, .83, .90], key: [1.18, 1.05, .93], from: [.20, -.95, -1.0, 1.1],
      pool: [.10, .02, -.01], at: [0, 1.30, 1.25, .75], cool: [1.04, 1.02, 1.06], warm: [1.12, 1.10, 1.07], rim: [.30, .14, .05],
    },
  },
  // A castle on a rock that floats on a chain. Win, and the chain breaks.
  sky: {
    night: '#12305e',
    strip: { file: 'sky', shape: 3, mark: .7125, chain: [.661, .70, .741, .925], spot: [.56, .78], drift: [.35, 0, 1.2, .78] },
    wide: { file: 'sky-wide', shape: 1.5, mark: .650, chain: [.627, .153, .658, .186], spot: [.575, .165], drift: [.2, 0, 1.15, .85] },
    inks: '112951 223c49 022e8a 183e76 043ea6 335347 355476 25579c 0751c2 57645c 4a7042 0b65d8 3271bc 557297 167dec 6e8c41 9c7b49 788681 3b86d6 6392bd 3794f0 93a838 54a4ef b79f5b 8ea7b5 78b5f0 b6c235 c2c1ad 9ec7f1 e5cb6d c5daf0 eeeeed',
    group: (r, g, b) => r > b + 20 ? 'gold' : g > b + 12 ? 'moss' : r + g + b > 510 ? 'cloud' : b - r < 120 ? 'rock' : 'blue',
    moods: {
      check: { blue: ['#0c1526', '#2c3e58', '#62788f'], cloud: ['#5a6a80', '#93a2b4', '#d8e0e8'] },
      brink: { cloud: ['#d89a62', '#ffd48a', '#fffbe8'] },
      won: { blue: ['#5a3a90', '#c0689c', '#ffb090'], cloud: ['#f09078', '#ffd08a', '#fff8dc'], rock: ['#14285a', '#2f5fa8', '#b8d8f4'] },
      lost: { blue: ['#0c1c38', '#28456a', '#6a86a4'], cloud: ['#6a7a94', '#98a8c0', '#c8d4e2'] },
    },
    weather: { x: [-46, -24], y: [-3, 3], sway: 1, life: [2.4, 4], count: 16, size: [1, 2], inks: ['#eeeeed', '#ffffff', '#c5daf0'] },
    paper: 'grayscale(1) sepia(.9) hue-rotate(174deg) saturate(1.8) brightness(1.4)',
    light: {
      pale: [1.12, 1.46, 2.65], deep: [.60, 1.33, 2.74], calm: { pale: [1.06, 1.36, 2.15], deep: [.62, 1.0, 1.35] }, shade: [.96, .98, 1.02], key: [1.18, 1.16, 1.12], from: [.50, -.60, -1.0, 1.1],
      pool: [.10, .10, .06], at: [.30, -.60, 1.5, 1], cool: [.96, .99, 1.05], warm: [1.06, 1.04, 1.0], rim: [.26, .24, .16],
    },
  },
  // A white tree that gives its own light. The water shows a dead one.
  spirit: {
    night: '#262250',
    strip: { file: 'spirit', shape: 3, mark: .722, spot: [.79, .603], drift: [.5, .5, 1, .9] },
    wide: { file: 'spirit-wide', shape: 1.5, mark: .632, spot: [.655, .10], drift: [.3, .15, 1, .8] },
    inks: '141134 1e1629 241c4b 302962 3e3372 4d3e7f 5d488f 714f66 70509e 6d5f8c 89539a 906570 9a60ad 827697 ab5d9e ae6d51 c069ac a58397 8c979d be897b d38547 dd75b0 c19fa8 a0b5a2 d8a182 eda151 debab2 bacda9 f5ba71 f2d2bd fdd687 fcecd4',
    group: (r, g, b) => r + g + b < 110 ? 'dead' : r > b + 60 && g > b ? 'gold' : r + g + b > 560 ? 'pearl' : r > g + 54 && r > 130 ? 'rose' : 'dusk',
    moods: {
      check: { dead: ['#c01838', '#e02c44', '#ff5a5a'], gold: ['#8a1c38', '#d84050', '#ffb0a0'], rose: ['#7c3a66', '#c04a68', '#ff7a74'] },
      brink: { dead: ['#54458a', '#5a4a90', '#625298'], gold: ['#ffb840', '#ffe07a', '#ffffff'], pearl: ['#e8d8d0', '#fff4e0', '#ffffff'] },
      won: { dead: ['#ffe08a', '#fff0b8', '#ffffff'], dusk: ['#6a4078', '#d88084', '#ffd8a0'], rose: ['#ff9a70', '#ffc080', '#fff0b8'], gold: ['#ffb040', '#ffdc70', '#ffffff'] },
      lost: { gold: ['#4a4060', '#6a6080', '#9a90a8'], pearl: ['#6a6488', '#9a94b0', '#c0bcd0'], rose: ['#624e80', '#765e8c', '#8c7098'] },
    },
    weather: { x: [-3, 3], y: [-12, -5], sway: 3, life: [3, 6], count: 20, size: [1, 2], inks: ['#efb972', '#fceed7', '#f7d295'] },
    paper: 'grayscale(1) sepia(.8) hue-rotate(216deg) saturate(1.3) brightness(1.25)',
    light: {
      pale: [1.16, 1.65, 2.73], deep: [1.85, .90, 2.44], calm: { pale: [1.10, 1.48, 2.30], deep: [.95, 1.0, 1.55] }, shade: [.82, .78, .92], key: [1.20, 1.12, 1.04], from: [.66, -.50, -1.0, 1.1],
      pool: [.24, .17, .02], at: [.60, -1.0, 1.2, 1.3], cool: [.97, .95, 1.04], warm: [1.07, 1.03, .99], rim: [.28, .20, .12],
    },
  },
  // The sunset that every match had, in a gate of rock. The evening light on the board stays as it was.
  earth: {
    night: '#02161c',
    strip: { file: 'earth', shape: 3, mark: .72, spot: [.653, .121], drift: [.3, -.05, 1.15, .6] },
    wide: { file: 'earth-wide', shape: 1.5, mark: .654, spot: [.606, .047], drift: [.2, -.05, 1.15, .6] },
    inks: '010d10 031e22 0e2d35 1a3843 4a333a 2c4129 1a4852 743334 544a3c 47582a 295a60 9b362f 5d625b 805934 656d2c 397176 c13c26 8a725d ab672f 887d2d 518d92 e6441b cf7528 af892c f66011 6da9b1 d49a24 f18c18 a6c4ba f3b21d dbdbc0 fddb43',
    group: (r, g, b) => r > 190 && g > 140 && b < 110 ? 'sun' : r > g * 1.7 ? 'fire' : 'rock',
    moods: {
      check: { fire: ['#260a18', '#8a1224', '#e0302a'], sun: ['#e84a2a', '#ff7a40', '#ffb070'] },
      brink: { sun: ['#ffd860', '#fff0a8', '#ffffff'] },
      won: { fire: ['#8a4468', '#f08a60', '#ffe0a0'], sun: ['#ffd870', '#fff4c0', '#ffffff'] },
      lost: { fire: ['#10121e', '#33202e', '#603038'], sun: ['#8a5a4a', '#b08060', '#d0b090'] },
    },
    weather: { x: [-24, -10], y: [2, 9], sway: 3, life: [2.6, 4.6], count: 18, size: [1, 2], inks: ['#f66815', '#ed9619', '#ad372d'] },
  },
};
