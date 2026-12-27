// The released cards (src/content/cards.ts) as paper, as data: each card is a skin of a King base
// (paper-king-powers.ts) or of paper-burst, so it keeps their clock (cast 0, impact 260, no lead) and needs only the
// 'target' / 'impact' / 'victimFoot' / 'above' anchors. Every card adds a 'deal' track: torn cardstock bits that rise
// off the target as the card is played, so a card reads apart from the same King power.
//
// resolveActionVfxId() maps any card, power tag, King design or capturing piece to its timeline id, deterministically.
import { CARD_CATALOG, type ReleasedCardId } from '../../../content/cards';
import { TAG_POWER } from '../../../rules/engine';
import type { PaperTimelineSpec, PaperTrack } from './PaperVfx';
import { KING_DESIGN_TIMELINE, KING_POWER_TIMELINE, PIECE_CAPTURE_TIMELINE, POWER_MOMENT_TIMELINE } from './paper-king-powers';
import { FEEL_PORT } from '../feel-mix';

/** The dealt card tears into a few cardstock bits in the card's accent ink. */
const deal = (accent: string): PaperTrack => ({
  id: 'deal', type: 'bits', beat: 'cast', anchor: 'target', cut: 'confetti', count: 6, speed: [0.2, 0.45], upBoost: 1.6,
  life: [0.4, 0.7], size: [0.14, 0.2], gravity: 1.2, colours: ['#f6efe3', accent, '#fffaf0'],
});

/** Each released card to its timeline id. A new card without an entry fails the type check. */
export const CARD_PAPER_TIMELINE = {
  Freeze: 'card-freeze', IceWall: 'card-icewall', Strike: 'card-strike', Haste: 'card-haste', Flight: 'card-flight',
  Sacrifice: 'card-sacrifice', March: 'card-march', Leap: 'card-leap', Salvation: 'card-salvation', MirrorB: 'card-mirrorb',
  Firewall: 'card-firewall', EarthQuake: 'card-earthquake', Burn: 'card-burn', FireStarter: 'card-firestarter',
  Control: 'card-control', Rally: 'card-rally', MorphP: 'card-morphp', Mimic: 'card-mimic', Vault: 'card-vault',
  Curse: 'card-curse', SkyLift: 'card-skylift', GiftRing: 'card-giftring', CrashLanding: 'card-crashlanding',
} as const satisfies Record<ReleasedCardId, string>;

const SPECS: Record<ReleasedCardId, PaperTimelineSpec> = {
  CrashLanding: { id: CARD_PAPER_TIMELINE.CrashLanding, extends: 'paper-burst', tracks: [deal('#d9cdf6')] },
  GiftRing: { id: CARD_PAPER_TIMELINE.GiftRing, extends: 'king-frost', tracks: [deal('#9fc7d9')] },
  // ---- Frost
  Freeze: {
    id: CARD_PAPER_TIMELINE.Freeze, extends: 'king-frost',
    beats: { impact: FEEL_PORT.cardPlay.sealToHitMs },
    tracks: [
      deal('#9fc7d9'),
      { id: 'gather', fromMs: -FEEL_PORT.cardPlay.sealToHitMs },
      { id: 'shards', count: FEEL_PORT.cardPlay.shards },
      { id: 'hitflash', flash: FEEL_PORT.cardPlay.flash },
    ],
  },
  IceWall: {
    id: CARD_PAPER_TIMELINE.IceWall, extends: 'king-frost',
    tracks: [
      deal('#9fc7d9'),
      { id: 'ring', toMs: 600, radius: [0.6, 1.6] },
      { id: 'wall', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 120, toMs: 640, radius: [1.0, 1.9], colours: { face: '#bfdce8' } },
      { id: 'hitflash', flash: 0.45 },   // an own piece: a calm glaze, no hit
    ],
  },
  // ---- Flame
  Strike: {
    id: CARD_PAPER_TIMELINE.Strike, extends: 'king-flame',
    tracks: [deal('#e8501c'), { id: 'cut', type: 'slash', beat: 'impact', anchor: 'impact', fromMs: -60, toMs: 280, radius: 2.2, sweep: 2.4, width: 0.55, lift: 0.4, colours: { face: '#ffe2a8', edge: '#8c2a10', core: '#e8501c' } }],
  },
  Haste: {
    id: CARD_PAPER_TIMELINE.Haste, extends: 'king-flame',
    tracks: [
      deal('#f0803a'),
      { id: 'tongues', scale: 1.1 },
      { id: 'scorch', radius: [0.3, 1.5] },
      { id: 'dash', type: 'bits', beat: 'impact', anchor: 'victimFoot', cut: 'streak', count: 12, speed: [0.9, 1.5], upBoost: 0.3, life: [0.3, 0.55], size: [0.22, 0.36], gravity: 0.6, drag: 1.2, colours: ['#ffcf6a', '#ff7a2a'] },
      { id: 'hitflash', flash: 0.4 },
      { id: 'recoil', kick: 0.08 },
    ],
  },
  Burn: { id: CARD_PAPER_TIMELINE.Burn, extends: 'king-flame', tracks: [deal('#c8441a'), { id: 'tongues', scale: 1.7 }, { id: 'embers', count: 16 }, { id: 'recoil', kick: 0.3 }] },
  FireStarter: {
    id: CARD_PAPER_TIMELINE.FireStarter, extends: 'king-flame',
    tracks: [
      deal('#e8501c'),
      { id: 'embers', count: 18, life: [1.0, 1.5] },
      { id: 'kindling', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 140, toMs: 560, radius: [0.3, 1.3], colours: { face: '#c8441a' } },
    ],
  },
  Firewall: {
    id: CARD_PAPER_TIMELINE.Firewall, extends: 'king-flame',
    tracks: [
      deal('#e8501c'),
      { id: 'scorch', toMs: 620, radius: [0.8, 1.8], colours: { face: '#e8803a' } },
      { id: 'embers', count: 16 },
      { id: 'hitflash', flash: 0.45 },   // a ward on an own piece
      { id: 'recoil', kick: 0.06 },
    ],
  },
  // ---- Stratus
  Flight: { id: CARD_PAPER_TIMELINE.Flight, extends: 'king-stratus', tracks: [deal('#9fb3bf')] },
  Sacrifice: {
    id: CARD_PAPER_TIMELINE.Sacrifice, extends: 'king-stratus',
    tracks: [
      deal('#8d897c'),
      { id: 'feathers', count: 12, gravity: 0.4, colours: ['#e6e2d8', '#c2bdb0', '#a9a496'] },
      { id: 'ash', type: 'puffs', beat: 'impact', anchor: 'victimFoot', fromMs: 120, count: 8, speed: [0.2, 0.4], upBoost: 0.6, life: [0.8, 1.2], size: [0.2, 0.32], gravity: -0.08, drag: 3.0, colours: ['#c2bdb0', '#a9a496'] },
      { id: 'hitflash', flash: 0.8, colour: '#efece4' },
    ],
  },
  Vault: {
    id: CARD_PAPER_TIMELINE.Vault, extends: 'king-stratus',
    tracks: [deal('#6a7480'), { id: 'clouds', colours: ['#c9cdd0', '#b0b6bc', '#9aa2a8'] }, { id: 'ring', colours: { face: '#c9cdd0' } }, { id: 'recoil', type: 'recoil', beat: 'impact', kick: 0.18, axis: 'y' }],
  },
  SkyLift: {
    id: CARD_PAPER_TIMELINE.SkyLift, extends: 'king-stratus',
    tracks: [deal('#9a8ab8'), { id: 'clouds', count: 16, colours: ['#ece6f2', '#d8cfe6', '#c4b8d8'] }, { id: 'ribbon', colours: { face: '#e4dcef', edge: '#7a6a9a' } }],
  },
  // ---- Mud
  March: { id: CARD_PAPER_TIMELINE.March, extends: 'king-mud', tracks: [deal('#a8865a'), { id: 'recoil', kick: 0.3 }] },
  Leap: {
    id: CARD_PAPER_TIMELINE.Leap, extends: 'king-mud',
    tracks: [deal('#a8865a'), { id: 'dust', count: 16, upBoost: 0.6 }, { id: 'crack', radius: [0.3, 1.0] }, { id: 'recoil', kick: FEEL_PORT.powers.earth.kick }],
  },
  EarthQuake: {
    id: CARD_PAPER_TIMELINE.EarthQuake, extends: 'king-mud',
    tracks: [
      deal('#8a6430'),
      { id: 'wedges', count: 16 },
      { id: 'ring', toMs: 560, radius: [0.6, 3.2] },
      { id: 'crack', radius: [0.4, 2.2] },
      { id: 'aftershock', type: 'shock', beat: 'impact', anchor: 'victimFoot', fromMs: 200, toMs: 640, radius: [0.5, 2.6], colours: { face: '#a8762e' } },
      { id: 'recoil', kick: 0.75 },
    ],
  },
  // ---- Spirit
  Salvation: {
    id: CARD_PAPER_TIMELINE.Salvation, extends: 'king-spirit',
    tracks: [deal('#f0cf6a'), { id: 'streaks', count: 16, upBoost: 2.6 }, { id: 'halo', toMs: 640, radius: [0.4, 2.6] }, { id: 'hitflash', flash: 0.5 }],
  },
  Rally: {
    id: CARD_PAPER_TIMELINE.Rally, extends: 'king-spirit',
    tracks: [
      deal('#c8382a'),
      { id: 'gather', points: 5, colours: { face: '#c8382a', core: '#fff3d8', deep: '#7a1f18' } },
      { id: 'burst', colours: ['#fff3d8', '#c8382a', '#e2ae45'] },
      { id: 'banners', type: 'bits', beat: 'impact', anchor: 'target', cut: 'confetti', count: 14, speed: [0.5, 1.0], upBoost: 1.3, life: [0.5, 0.9], size: [0.12, 0.2], gravity: 1.8, colours: ['#c8382a', '#e2ae45', '#fff3d8'] },
      { id: 'hitflash', flash: 0.45 },
    ],
  },
  // ---- Shadow
  Curse: {
    id: CARD_PAPER_TIMELINE.Curse, extends: 'king-shadow',
    tracks: [
      deal('#6a7a4a'),
      { id: 'gather', colours: { face: '#5a6a48', core: '#c8d4a8', deep: '#2e3424' } },
      { id: 'rift', colours: { face: '#5a4a6e', edge: '#2e2440', core: '#8a9a5a' } },
      { id: 'curls', count: 9, colours: ['#4a5a3a', '#5a4a6e', '#3a3048'] },
    ],
  },
  // ---- cards no King has: paper-burst in their own ink
  MirrorB: {
    id: CARD_PAPER_TIMELINE.MirrorB, extends: 'paper-burst',
    tracks: [
      deal('#9aa8b8'),
      { id: 'gather', points: 4, spin: 8, colours: { face: '#c9d2dc', core: '#f4f6f8', deep: '#6a7a8a' } },
      { id: 'burst', points: 4, colours: ['#f4f6f8', '#c9d2dc', '#e4e8ec'] },
      { id: 'bits', cut: 'shard', colours: ['#f4f6f8', '#c9d2dc', '#9aa8b8'] },
      { id: 'glints', type: 'bits', beat: 'impact', anchor: 'target', fromMs: 60, cut: 'streak', count: 8, speed: [0.3, 0.6], upBoost: 1.4, life: [0.4, 0.7], size: [0.2, 0.3], gravity: 0.4, glow: 1.1, colours: ['#f4f6f8', '#e4e8ec'] },
      { id: 'ring', colours: { face: '#e4e8ec' } },
      { id: 'hitflash', flash: 0.5, colour: '#f4f6f8' },
    ],
  },
  Control: {
    id: CARD_PAPER_TIMELINE.Control, extends: 'paper-burst',
    tracks: [
      deal('#3e5a8a'),
      { id: 'gather', points: 6, colours: { face: '#3e5a8a', core: '#e4ecf6', deep: '#1f2e48' } },
      { id: 'burst', colours: ['#e4ecf6', '#3e5a8a', '#c9d6ea'] },
      { id: 'bits', cut: 'streak', upBoost: 1.8, gravity: 0.6, colours: ['#c9d6ea', '#3e5a8a', '#e4ecf6'] },
      { id: 'ring', colours: { face: '#c9d6ea' } },
      { id: 'hitflash', flash: 0.45, colour: '#e4ecf6' },
    ],
  },
  MorphP: {
    id: CARD_PAPER_TIMELINE.MorphP, extends: 'paper-burst',
    tracks: [
      deal('#4a8a5a'),
      { id: 'gather', points: 7, spin: -8, colours: { face: '#4a8a5a', core: '#e4f2e0', deep: '#24482c' } },
      { id: 'burst', points: 7, colours: ['#e4f2e0', '#4a8a5a', '#f2f8ee'] },
      { id: 'bits', cut: 'leaf', count: 16, colours: ['#7ab07a', '#4a8a5a', '#c8e0b8'] },
      { id: 'ring', colours: { face: '#c8e0b8' } },
      { id: 'hitflash', flash: 0.5, colour: '#eef8ea' },
    ],
  },
  Mimic: {
    id: CARD_PAPER_TIMELINE.Mimic, extends: 'paper-burst',
    tracks: [
      deal('#3a8a8a'),
      { id: 'gather', points: 4, spin: 6, colours: { face: '#3a8a8a', core: '#e0f2f0', deep: '#1f4a4a' } },
      { id: 'burst', colours: ['#e0f2f0', '#3a8a8a', '#f0faf8'] },
      { id: 'bits', cut: 'curl', count: 10, gravity: 0.8, colours: ['#3a8a8a', '#7ab8b4', '#e0f2f0'] },
      { id: 'ring', colours: { face: '#c4e2de' } },
      { id: 'hitflash', flash: 0.45, colour: '#e8f6f4' },
    ],
  },
};

/** The card timelines, in the released deal order. */
export const PAPER_CARD_TIMELINES: readonly PaperTimelineSpec[] = CARD_CATALOG.map((c) => SPECS[c.id]);

const has = <T extends object>(o: T, k: string): k is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(o, k);

export interface ActionVfxQuery {
  /** A released card being played. */
  cardId?: ReleasedCardId | null;
  /** An engine PowerTag ('freeze', 'quake', ...), a card or power name ('IceWall', 'HolyLight'), or a power moment ('DarkSink', 'MercyHop', 'DarkGrip'). */
  powerTag?: string | null;
  /** The side's King design (flame, frost, mud, shadow, spirit, stratus): the fallback for a power with no own timeline. */
  kingDesign?: string;
  /** A capture from range (the Archer's shot). */
  isRanged?: boolean;
  /** The capturing piece's art name (king, queen, ogre, ...). */
  pieceKind?: string;
}

/**
 * The timeline id for a move, card or power. Order: card, then power tag (moment, card, King power, else the King
 * design's own), then a plain capture (ranged: the shot; melee: the piece's skin, else the lunge). Pure.
 */
export function resolveActionVfxId(o: ActionVfxQuery): string {
  if (o.cardId && has(CARD_PAPER_TIMELINE, o.cardId)) return CARD_PAPER_TIMELINE[o.cardId];
  const tag = o.powerTag;
  if (tag) {
    if (has(POWER_MOMENT_TIMELINE, tag)) return POWER_MOMENT_TIMELINE[tag];
    const name: string = has(TAG_POWER, tag) ? TAG_POWER[tag] : tag;
    if (has(CARD_PAPER_TIMELINE, name)) return CARD_PAPER_TIMELINE[name];
    if (has(KING_POWER_TIMELINE, name)) return KING_POWER_TIMELINE[name];
    return o.kingDesign && has(KING_DESIGN_TIMELINE, o.kingDesign) ? KING_DESIGN_TIMELINE[o.kingDesign] : 'paper-burst';
  }
  if (o.isRanged) return 'paper-shot';
  return o.pieceKind && has(PIECE_CAPTURE_TIMELINE, o.pieceKind) ? PIECE_CAPTURE_TIMELINE[o.pieceKind] : 'paper-lunge';
}
