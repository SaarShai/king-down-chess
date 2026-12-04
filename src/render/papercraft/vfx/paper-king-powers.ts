// The six Kings' powers and the melee piece captures as paper, as data. Every track is a primitive of PaperVfx.ts.
//
// King powers: one full base per King design (king-flame, king-frost, king-mud, king-shadow, king-spirit,
// king-stratus), then skins for the named power moments (DarkSink, DarkGrip, DeathTouch, MercyHop, HolyLight).
// They keep paper-burst's clock (beats cast 0, impact 260, no lead), so the view's `contactMs - 260` delay still lands
// the burst on the hit, and they need only the 'target' / 'impact' / 'victimFoot' / 'above' anchors (a toSquare is
// enough).
//
// Piece captures: skins of paper-lunge. They keep its beats and its 300 ms wind-up lead (the view plays the lunge
// `contactMs - 550` early), and change the slash, dust, ring and board kick per piece.
import type { KingName, PowerName } from '../../../rules/rules';
import type { PaperTimelineSpec } from './PaperVfx';
import { FEEL_PORT } from '../feel-mix';

const PW = FEEL_PORT.powers;

/** The King designs, as the painted board names them (src/render/painted/king-effects.mjs PERIOD). */
export type KingDesign = Lowercase<KingName>;

// ---- King bases -----------------------------------------------------------------------------------------------------

/** Flame: layered flame-tongue petals, rising ember discs, a burnt-umber scorch ring, a warm board kick. */
export const kingFlame: PaperTimelineSpec = {
  id: 'king-flame',
  beats: { cast: 0, impact: PW.flame.impactMs },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -PW.flame.impactMs, toMs: 20, size: [0.15, 0.85], points: 5, spin: -6, colours: { face: '#e8501c', core: '#ffd27a', deep: '#8c2a10' } },
    { id: 'tongues', type: 'stack', beat: 'impact', anchor: 'target', fromMs: 0, toMs: PW.flame.burstMs, points: 7, scale: PW.flame.tonguesScale, colours: ['#ffe2a8', '#f0803a', '#c8441a'] },
    { id: 'petals', type: 'bits', beat: 'impact', anchor: 'target', cut: 'petal', count: PW.flame.petals, speed: [0.45, 0.95], upBoost: 1.6, life: [0.45, 0.8], size: [0.12, 0.2], gravity: 1.4, colours: ['#ffcf6a', '#e8501c', '#f0803a'] },
    { id: 'embers', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 40, cut: 'disc', count: 12, speed: [0.12, 0.3], upBoost: 2.4, life: [0.9, 1.4], size: [0.05, 0.09], gravity: -0.12, drag: 1.2, glow: 1.3, colours: ['#ffcf6a', '#ff7a2a', '#e8501c'] },
    { id: 'scorch', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: PW.flame.scorchMs, radius: [0.4, 2.1], colours: { face: '#7a4a2a' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 150, flash: PW.flame.flash, colour: '#ffe2b8' },
    { id: 'recoil', type: 'recoil', beat: 'impact', kick: PW.flame.kick, axis: 'y' },
  ],
};

/** Frost: a hexagonal star, crystalline ice-paper shards and flakes, a frosted ring, a cool vellum flash. */
export const kingFrost: PaperTimelineSpec = {
  id: 'king-frost',
  beats: { cast: 0, impact: PW.frost.impactMs },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -PW.frost.impactMs, toMs: 30, size: [0.15, 0.8], points: 6, spin: -3, colours: { face: '#9fc7d9', core: '#f2f8fa', deep: '#4f7f98' } },
    { id: 'crystal', type: 'stack', beat: 'impact', anchor: 'target', fromMs: 0, toMs: PW.frost.burstMs, points: 6, scale: PW.frost.crystalScale, colours: ['#eef6f8', '#9fc7d9', '#f7fbfc'] },
    { id: 'shards', type: 'bits', beat: 'impact', anchor: 'target', cut: 'shard', count: PW.frost.shards, speed: [0.5, 1.0], upBoost: 1.1, life: [0.55, 0.95], size: [0.14, 0.24], gravity: 1.3, drag: 2.0, colours: ['#f2f8fa', '#bfdce8', '#8fb8cc'] },
    { id: 'flakes', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 60, cut: 'flake', count: 14, speed: [0.2, 0.55], upBoost: 0.9, life: [0.9, 1.4], size: [0.08, 0.14], gravity: 0.35, drag: 2.6, colours: ['#f7fbfc', '#d7e8ee', '#bfdce8'] },
    { id: 'ring', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: 460, radius: [0.4, 1.9], colours: { face: '#d7e8ee' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 180, flash: PW.frost.flash, colour: '#eaf6fa' },
  ],
};

/** Mud: torn kraft earth wedges, stone-dust puffs, a cracked ochre double ring, a heavy vertical board slam. */
export const kingMud: PaperTimelineSpec = {
  id: 'king-mud',
  beats: { cast: 0, impact: PW.earth.impactMs },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -Math.min(220, PW.earth.impactMs), toMs: 10, size: [0.2, 0.7], points: 5, spin: 2, colours: { face: '#a8865a', core: '#e0caa0', deep: '#6e5236' } },
    { id: 'clod', type: 'stack', beat: 'impact', anchor: 'target', fromMs: 0, toMs: PW.earth.burstMs, points: 5, scale: PW.earth.clodScale, colours: ['#e0caa0', '#a8865a', '#c9a878'] },
    { id: 'wedges', type: 'bits', beat: 'impact', anchor: 'victimFoot', cut: 'wedge', count: PW.earth.wedges, speed: [0.5, 1.0], upBoost: 1.4, life: [0.5, 0.9], size: [0.14, 0.24], gravity: 2.6, drag: 1.4, colours: ['#8a6a44', '#a8865a', '#6e5236'] },
    { id: 'dust', type: 'puffs', beat: 'impact', anchor: 'victimFoot', fromMs: 40, count: 12, speed: [0.35, 0.7], upBoost: 0.35, life: [0.6, 1.0], size: [0.24, 0.4], gravity: 0.5, drag: 3.0, colours: ['#d6c8aa', '#bfa98a', '#a9977a'] },
    { id: 'ring', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: 440, radius: [0.5, 2.4], colours: { face: '#c8963c' } },
    { id: 'crack', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 90, toMs: PW.earth.crackMs, radius: [0.3, 1.4], colours: { face: '#8a6430' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 140, flash: PW.earth.flash, colour: '#f0e0c0' },
    { id: 'recoil', type: 'recoil', beat: 'impact', kick: PW.earth.kick, axis: 'y' },
  ],
};

/** Shadow: a violet-charcoal folded paper rift, dark discs that drift up, smoke curls, a sharp eclipse ring. */
export const kingShadow: PaperTimelineSpec = {
  id: 'king-shadow',
  beats: { cast: 0, impact: PW.shadow.impactMs },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -PW.shadow.impactMs, toMs: 20, size: [0.15, 0.8], points: 5, spin: 5, colours: { face: '#5a4a6e', core: '#b9a8cc', deep: '#2e2440' } },
    { id: 'rift', type: 'slash', beat: 'impact', anchor: 'target', fromMs: -40, toMs: PW.shadow.burstMs, radius: PW.shadow.riftRadius, sweep: 3.0, width: 0.55, lift: 0.2, colours: { face: '#5a4a6e', edge: '#2e2440', core: '#8a6aa8' } },
    { id: 'motes', type: 'bits', beat: 'impact', anchor: 'target', cut: 'disc', count: PW.shadow.motes, speed: [0.3, 0.7], upBoost: 0.8, life: [0.8, 1.3], size: [0.06, 0.12], gravity: -0.2, drag: 2.2, colours: ['#4a3c5e', '#6e5e84', '#2e2440'] },
    { id: 'curls', type: 'bits', beat: 'impact', anchor: 'victimFoot', fromMs: 60, cut: 'curl', count: 6, speed: [0.15, 0.35], upBoost: 1.2, life: [0.8, 1.2], size: [0.16, 0.26], gravity: -0.15, drag: 2.4, colours: ['#3a3048', '#5a4a6e'] },
    { id: 'eclipse', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: 300, radius: [0.3, 1.7], colours: { face: '#4a3c5e' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 140, flash: 0.7, colour: '#d6cce0' },
  ],
};

/** Spirit: sunlit ivory-gold 8-point starbursts, rising golden streaks, a warm sanctuary halo. */
export const kingSpirit: PaperTimelineSpec = {
  id: 'king-spirit',
  beats: { cast: 0, impact: PW.spirit.impactMs },
  tracks: [
    { id: 'gather', type: 'star', beat: 'impact', anchor: 'target', fromMs: -PW.spirit.impactMs, toMs: 40, size: [0.15, 0.9], points: 8, spin: -2, colours: { face: '#f0cf6a', core: '#fffaf0', deep: '#b8923a' } },
    { id: 'burst', type: 'stack', beat: 'impact', anchor: 'target', fromMs: 0, toMs: PW.spirit.burstMs, points: 12, scale: PW.spirit.burstScale, colours: ['#fffaf0', '#f0cf6a', '#fff3d8'] },
    { id: 'streaks', type: 'bits', beat: 'impact', anchor: 'victimFoot', cut: 'streak', count: PW.spirit.streaks, speed: [0.15, 0.45], upBoost: 2.2, life: [0.6, 1.0], size: [0.24, 0.38], gravity: 0.25, drag: 1.6, colours: ['#fffaf0', '#f0cf6a', '#f7e7b4'] },
    { id: 'motes', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 50, cut: 'disc', count: 10, speed: [0.2, 0.5], upBoost: 1.4, life: [0.8, 1.2], size: [0.05, 0.08], gravity: -0.1, drag: 1.8, glow: 1.2, colours: ['#fff3d8', '#f0cf6a'] },
    { id: 'halo', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: 520, radius: [0.6, 2.2], colours: { face: '#f5e6c2' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 180, flash: PW.spirit.flash, colour: '#fff8e6' },
  ],
};

/** Stratus: a folded wind dart swoops down from above with a ribbon trail, cream cloud puffs, a wind slash, feathers. */
export const kingStratus: PaperTimelineSpec = {
  id: 'king-stratus',
  beats: { cast: 0, impact: PW.sky.impactMs },
  arc: 0.35,
  tracks: [
    { id: 'gust', type: 'bolt', beat: 'cast', anchor: 'above', to: 'impact', fromMs: 0, toMs: PW.sky.impactMs, scale: 0.9, colours: { face: '#eef2f0', deep: '#9fb3bf', core: '#fbfaf5' } },
    { id: 'ribbon', type: 'ribbon', beat: 'cast', fromMs: 0, toMs: PW.sky.impactMs, fadeMs: 240, maxLength: 4, width: 0.4, colours: { face: '#e4ece8', edge: '#9fb3bf' } },
    { id: 'wind', type: 'slash', beat: 'impact', anchor: 'target', fromMs: -30, toMs: PW.sky.burstMs, radius: PW.sky.windRadius, sweep: 3.2, width: 0.35, lift: 0.6, colours: { face: '#eef2f0', edge: '#9fb3bf', core: '#cfdde4' } },
    { id: 'clouds', type: 'puffs', beat: 'impact', anchor: 'victimFoot', count: PW.sky.clouds, speed: [0.3, 0.6], upBoost: 0.8, life: [0.8, 1.3], size: [0.26, 0.44], gravity: -0.1, drag: 3.2, colours: ['#f6f1e6', '#ece4d2', '#e2d8c4'] },
    { id: 'feathers', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 40, cut: 'feather', count: 8, speed: [0.25, 0.55], upBoost: 1.0, life: [0.9, 1.4], size: [0.16, 0.26], gravity: 0.25, drag: 2.8, colours: ['#fbfaf5', '#e4ece8', '#cfdde4'] },
    { id: 'ring', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 0, toMs: PW.sky.ringMs, radius: [0.5, 2.2], colours: { face: '#e4ece8' } },
    { id: 'hitflash', type: 'victim', beat: 'impact', fromMs: 0, toMs: 140, flash: PW.sky.flash, colour: '#f4f8f6' },
  ],
};

// ---- power-moment skins ---------------------------------------------------------------------------------------------

/** Darkness, a quiet step: the piece goes through the floor. A slow dark pool opens on the arrival square. */
export const darkSink: PaperTimelineSpec = {
  id: 'dark-sink',
  extends: 'king-shadow',
  beats: { impact: 360 },
  tracks: [
    { id: 'gather', fromMs: -340, size: [0.1, 0.55] },
    { id: 'rift', sweep: 3.6, radius: 1.4, lift: 0, toMs: 460 },
    { id: 'motes', count: 16, speed: [0.15, 0.4], upBoost: 1.3 },
    { id: 'eclipse', toMs: 520, radius: [1.4, 0.4], colours: { face: '#2e2440' } },
    { id: 'pool', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 80, toMs: 560, radius: [0.2, 1.1], colours: { face: '#3a3048' } },
    { id: 'hitflash', flash: 0.3 },
  ],
};

/** Darkness, a capture: grasping violet claws close on the victim. */
export const darkGrip: PaperTimelineSpec = {
  id: 'dark-grip',
  extends: 'king-shadow',
  tracks: [
    { id: 'rift', radius: 2.1, sweep: 2.4, width: 0.7, colours: { face: '#6e5e84', edge: '#2e2440', core: '#a87ac8' } },
    { id: 'claw', type: 'slash', beat: 'impact', anchor: 'target', fromMs: 40, toMs: 380, radius: 1.3, sweep: 2.0, width: 0.45, lift: -0.1, colours: { face: '#5a4a6e', edge: '#2e2440', core: '#a87ac8' } },
    { id: 'hitflash', flash: 0.95 },
    { id: 'recoil', type: 'recoil', beat: 'impact', kick: 0.2, axis: 'y' },
  ],
};

/** Death Touch: a cold violet-bone flare, the eclipse closes hard. */
export const deathTouch: PaperTimelineSpec = {
  id: 'death-touch',
  extends: 'king-shadow',
  tracks: [
    { id: 'gather', points: 4, spin: 9, colours: { face: '#8a7a9e', core: '#e8e0ee', deep: '#2e2440' } },
    { id: 'rift', colours: { face: '#8a7a9e', edge: '#2e2440', core: '#e8e0ee' } },
    { id: 'eclipse', toMs: 220, radius: [2.0, 0.4] },
    { id: 'hitflash', flash: PW.shadow.flash, colour: '#e8e0ee' },
  ],
};

/** Mercy's hop over a piece: a soft gold puff where it lands. */
export const mercyHop: PaperTimelineSpec = {
  id: 'mercy-hop',
  extends: 'king-spirit',
  tracks: [
    { id: 'gather', size: [0.1, 0.55] },
    { id: 'burst', scale: 1.0, points: 8 },
    { id: 'streaks', count: 6 },
    { id: 'halo', radius: [0.4, 1.4] },
    { id: 'puffs', type: 'puffs', beat: 'impact', anchor: 'victimFoot', count: 8, speed: [0.25, 0.5], upBoost: 0.5, life: [0.6, 1.0], size: [0.2, 0.34], gravity: -0.05, drag: 3.2, colours: ['#fff3d8', '#f7e7b4', '#f0dca0'] },
    { id: 'hitflash', flash: 0.4 },
  ],
};

/** Holy Light: a beam of sun-paper comes down onto the target. */
export const holyLight: PaperTimelineSpec = {
  id: 'holy-light',
  extends: 'king-spirit',
  arc: 0,
  tracks: [
    { id: 'beam', type: 'bolt', beat: 'cast', anchor: 'above', to: 'impact', fromMs: 0, toMs: PW.spirit.impactMs, scale: 1.1, colours: { face: '#f0cf6a', deep: '#b8923a', core: '#fffaf0' } },
    { id: 'trail', type: 'ribbon', beat: 'cast', fromMs: 0, toMs: PW.spirit.impactMs, fadeMs: 200, maxLength: 4, width: 0.5, colours: { face: '#f7e7b4', edge: '#b8923a' } },
  ],
};

export const KING_BASES: readonly PaperTimelineSpec[] = [kingFlame, kingFrost, kingMud, kingShadow, kingSpirit, kingStratus];
export const KING_POWER_SKINS: readonly PaperTimelineSpec[] = [darkSink, darkGrip, deathTouch, mercyHop, holyLight];

/** The King design's own timeline. */
export const KING_DESIGN_TIMELINE = {
  flame: 'king-flame', frost: 'king-frost', mud: 'king-mud', shadow: 'king-shadow', spirit: 'king-spirit', stratus: 'king-stratus',
} as const satisfies Record<KingDesign, string>;

/** Each of the twelve King powers (rules.ts KINGS) to its timeline. The eight a card also deals go through paper-cards. */
export const KING_POWER_TIMELINE = {
  Freeze: 'card-freeze', IceWall: 'card-icewall',
  Strike: 'card-strike', Haste: 'card-haste',
  Flight: 'card-flight', Sacrifice: 'card-sacrifice',
  March: 'card-march', Leap: 'card-leap',
  HolyLight: 'holy-light', Mercy: 'king-spirit',
  DeathTouch: 'death-touch', Darkness: 'king-shadow',
} as const satisfies Record<PowerName, string>;

/** The painted board's named power moments (src/render/effects/card.ts) that are not a card or a power. */
export const POWER_MOMENT_TIMELINE: Readonly<Record<string, string>> = {
  DarkSink: 'dark-sink', DarkGrip: 'dark-grip', MercyHop: 'mercy-hop',
};

// ---- piece-capture skins (paper-lunge) ------------------------------------------------------------------------------

/** Ogre: a heavy kraft-and-red slash, earth chunks, a wide ring, the hardest board slam. */
export const ogreSlam: PaperTimelineSpec = {
  id: 'ogre-slam',
  extends: 'paper-lunge',
  beats: { contact: FEEL_PORT.ogre.contactMs, land: FEEL_PORT.ogre.landMs },
  tracks: [
    { id: 'windup', fromMs: -FEEL_PORT.ogre.windupMs },
    { id: 'hop', toMs: FEEL_PORT.ogre.landMs, height: 4.0 },
    { id: 'slash', radius: 2.6, sweep: 2.2, width: 0.85, colours: { face: '#e0caa0', edge: '#4e3815', core: '#a8322a' } },
    { id: 'dust', count: FEEL_PORT.ogre.dust, size: [0.28, 0.48] },
    { id: 'shock', radius: [0.6, 3.0] },
    { id: 'chunks', type: 'bits', beat: 'land', anchor: 'victimFoot', cut: 'wedge', count: 10, speed: [0.5, 0.95], upBoost: 1.2, life: [0.5, 0.85], size: [0.14, 0.22], gravity: 2.6, drag: 1.4, colours: ['#8a6a44', '#a8865a', '#6e5236'] },
    { id: 'recoil', kick: FEEL_PORT.ogre.recoil },
  ],
};

/** Paladin: a long narrow gold lance arc and a 4-point glint. */
export const paladinLance: PaperTimelineSpec = {
  id: 'paladin-lance',
  extends: 'paper-lunge',
  tracks: [
    { id: 'windup', fromMs: -FEEL_PORT.paladin.windupMs },
    { id: 'slash', radius: 2.8, sweep: 1.5, width: 0.4, colours: { face: '#f3deb0', edge: '#6a5420', core: '#e2ae45' } },
    { id: 'glint', type: 'star', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 260, size: [0.2, 0.9], points: 4, spin: 4, colours: { face: '#e2ae45', core: '#fff3d8', deep: '#a8741f' } },
    { id: 'hitflash', flash: FEEL_PORT.paladin.flash },
    { id: 'recoil', kick: 0.4, axis: 'shot' },
  ],
};

/** Queen: a wide royal violet-and-gold sweep, gold confetti. */
export const queenSweep: PaperTimelineSpec = {
  id: 'queen-sweep',
  extends: 'paper-lunge',
  tracks: [
    { id: 'slash', radius: 2.5, sweep: 3.4, width: 0.7, colours: { face: '#efe4f2', edge: '#3e2a52', core: '#7a4a9a' } },
    { id: 'petals', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'confetti', count: 14, speed: [0.5, 1.0], upBoost: 1.0, life: [0.5, 0.9], size: [0.1, 0.16], gravity: 2.0, colours: ['#e2ae45', '#7a4a9a', '#f5e6c2'] },
    { id: 'shock', colours: { face: '#e4d4ea' } },
  ],
};

/** Knight: the high jump, a steel-blue cut, more dust on the landing. */
export const knightImpact: PaperTimelineSpec = {
  id: 'knight-impact',
  extends: 'paper-lunge',
  tracks: [
    { id: 'hop', height: 7.5 },
    { id: 'slash', sweep: 2.0, colours: { face: '#e8eef2', edge: '#2e3e52', core: '#4f6f98' } },
    { id: 'dust', count: 20 },
    { id: 'recoil', kick: 0.5 },
  ],
};

/** Rook: a low ram, a broad stone-grey blow, a kick along the line of the charge. */
export const rookRam: PaperTimelineSpec = {
  id: 'rook-ram',
  extends: 'paper-lunge',
  tracks: [
    { id: 'windup', angle: 0.12 },
    { id: 'hop', height: 1.5 },
    { id: 'slash', radius: 2.0, sweep: 1.8, width: 0.95, colours: { face: '#e6e2d8', edge: '#4a4640', core: '#8d897c' } },
    { id: 'shock', radius: [0.6, 2.8] },
    { id: 'recoil', kick: 0.6, axis: 'shot' },
  ],
};

/** Bishop: a slender ivory-violet arc, rising streaks. */
export const bishopArc: PaperTimelineSpec = {
  id: 'bishop-arc',
  extends: 'paper-lunge',
  tracks: [
    { id: 'slash', sweep: 3.0, width: 0.45, colours: { face: '#fbf3df', edge: '#3e2a52', core: '#8a6aa8' } },
    { id: 'streaks', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'streak', count: 10, speed: [0.2, 0.5], upBoost: 1.8, life: [0.5, 0.85], size: [0.22, 0.34], gravity: 0.4, drag: 1.6, colours: ['#fbf3df', '#c8bcd6'] },
    { id: 'recoil', kick: 0.3 },
  ],
};

/** Guard: a short bronze shield bash. */
export const guardBash: PaperTimelineSpec = {
  id: 'guard-bash',
  extends: 'paper-lunge',
  tracks: [
    { id: 'hop', height: 3.0 },
    { id: 'slash', radius: 1.9, sweep: 1.6, width: 0.9, colours: { face: '#f0dcb0', edge: '#5a3e1a', core: '#b07a3a' } },
    { id: 'shock', radius: [0.5, 2.0] },
    { id: 'recoil', kick: 0.5, axis: 'shot' },
  ],
};

/** Maester: a thin teal-and-brass cut, a ringing 6-point chime star, glowing motes. */
export const maesterChime: PaperTimelineSpec = {
  id: 'maester-chime',
  extends: 'paper-lunge',
  tracks: [
    { id: 'slash', width: 0.4, colours: { face: '#e4f0ec', edge: '#2a4a48', core: '#c99436' } },
    { id: 'chime', type: 'star', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 320, size: [0.2, 0.85], points: 6, spin: 6, colours: { face: '#5a9a94', core: '#e4f0ec', deep: '#2a4a48' } },
    { id: 'motes', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'disc', count: 10, speed: [0.25, 0.55], upBoost: 1.3, life: [0.6, 1.0], size: [0.05, 0.08], gravity: -0.05, drag: 2.0, glow: 1.1, colours: ['#e4f0ec', '#c99436'] },
    { id: 'hitflash', flash: 0.9, colour: '#eaf4f0' },
    { id: 'recoil', kick: 0.25 },
  ],
};

/** King: a gold-and-crimson royal cut, a 5-point crown star, gold confetti. */
export const kingStrike: PaperTimelineSpec = {
  id: 'king-strike',
  extends: 'paper-lunge',
  tracks: [
    { id: 'slash', radius: 2.4, colours: { face: '#fff3d8', edge: '#6a4a10', core: '#c8382a' } },
    { id: 'crown', type: 'star', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 300, size: [0.2, 0.9], points: 5, spin: -3, colours: { face: '#e2ae45', core: '#fff3d8', deep: '#a8741f' } },
    { id: 'confetti', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'confetti', count: 12, speed: [0.5, 1.0], upBoost: 1.0, life: [0.5, 0.9], size: [0.1, 0.16], gravity: 2.2, colours: ['#e2ae45', '#fff3d8', '#c8382a'] },
    { id: 'recoil', kick: 0.5 },
  ],
};

export const PIECE_CAPTURE_SKINS: readonly PaperTimelineSpec[] = [ogreSlam, paladinLance, queenSweep, knightImpact, rookRam, bishopArc, guardBash, maesterChime, kingStrike];

/** A capturing piece's art name (PapercraftView ART) to its capture timeline. The Beast's maul ships in PaperVfx (PAPER_JUICE_TIMELINES). */
export const PIECE_CAPTURE_TIMELINE: Readonly<Record<string, string>> = {
  ogre: 'ogre-slam', paladin: 'paladin-lance', queen: 'queen-sweep', knight: 'knight-impact', rook: 'rook-ram',
  bishop: 'bishop-arc', guard: 'guard-bash', maester: 'maester-chime', king: 'king-strike',
  beast: 'beast-maul', pawn: 'paper-lunge', archer: 'paper-shot',
};

/** Every timeline this file ships, bases before their skins. */
export const PAPER_KING_POWERS: readonly PaperTimelineSpec[] = [...KING_BASES, ...KING_POWER_SKINS, ...PIECE_CAPTURE_SKINS];
