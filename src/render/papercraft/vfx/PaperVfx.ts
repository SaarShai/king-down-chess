// The paper VFX runner: a timeline spec (paper-shot.ts, paper-flame.ts, paper-lunge.ts, paper-spells.ts,
// paper-king-powers.ts, paper-cards.ts) is a list of tracks; each track type is one paper primitive here. A skin { extends, tracks } merges by track id without touching
// its base. Port of the Phase 0B lab runner (labs/render-bakeoff/review/06-papercraft-anim/02-marks-vfx/scene/vfx).
//
// Times: ms from the track's beat. Beats: ms after the timeline starts. A beat the spec does not time is an event:
// fire it with handle.fire(beat); its tracks are skipped if it does not come within EVENT_GRACE_MS of the timed end.
// Sizes: lab units (1 square = 4); the runner multiplies every world length by UNIT = TILE_SIZE / 4.
// Anchors: named world-space points (bow, impact, foot, victimFoot, caster, target, above, or any name the caller passes).
// Pieces: hop / lean / victim act only through PaperPieceHandle methods. The scene owner reconciles a hopped piece's
// logical square after the timeline ends.
// Render on demand: update(dt) returns false at calm rest, so an idle board draws 0 frames.
import * as THREE from 'three';
import type { DrawnStrike } from '../PixelStage';
import { StrikeInk } from './StrikeInk';
import { impactPoint, releasePoint } from './FigurePoints';
import { Strike, drawCut, drawWave, drawDebris } from './Strike';
import { makeCard, extrudedLayerStack, paperMaterial } from '../lib/paperkit-3d.js';
import { createLife } from '../lib/paper-life.js';
import { BOARD_Y, TILE_SIZE, squareToWorld, type PaperPieceHandle, type PaperSceneHost } from '../types';
import { FEEL_PORT, feelEase, type FeelEasingName } from '../feel-mix';
import { CHECKMATE_DESIGNS, planCheckmateBow } from '../PaperCombat';
import { kingFallPlan } from '../PaperDefeat';
import paperShot from './paper-shot';
import paperFlame from './paper-flame';
import paperLunge from './paper-lunge';
import { DuelLens } from './Duel';
import { flightMs } from './Arrow';
import { skidMarks } from './Stone';
import { frostCast, frostTimeline } from './Ice';
import { castElement, elementInk, isPowerStep } from './Elements';
import { grace, ASCENT_MS } from './Grace';
import { PAPER_SPELLS } from './paper-spells';
import { PAPER_KING_POWERS } from './paper-king-powers';
import { PAPER_CARD_TIMELINES } from './paper-cards';

/** World units per lab unit: the Phase 0B specs were authored on a 4-unit square. */
export const UNIT = TILE_SIZE / 4;
/** An event beat that does not come this long after the timed tracks end is skipped. */
export const EVENT_GRACE_MS = 1500;
/** Board kick per unit of spring travel. The lab's 0.01 moved the board ~0.002 units (unseen); 0.25 gives ~1 % of a
 *  square for the shot. Tune with the board on screen. */
export const RECOIL_GAIN = 0.25;
/** Reduced motion drops victim flashes above this strength (and every board recoil). */
export const REDUCED_FLASH_MAX = 0.5;

export const PAPER_TRACK_TYPES = ['star', 'bolt', 'ribbon', 'stack', 'bits', 'puffs', 'slash', 'shock', 'victim', 'recoil', 'hop', 'lean'] as const;
export type PaperTrackType = (typeof PAPER_TRACK_TYPES)[number];

export interface PaperColours { face?: string; core?: string; deep?: string; edge?: string }

/** One track. A skin track gives only `id` and the fields it changes. */
export interface PaperTrack {
  id: string;
  type?: PaperTrackType;
  beat?: string;
  fromMs?: number;
  /** ms after the beat; 'flight' = beats.contact - beats.release. Omitted: an instant track. */
  toMs?: number | 'flight';
  anchor?: string;
  to?: string;
  colours?: PaperColours | readonly string[];
  // star
  size?: readonly [number, number];
  points?: number;
  spin?: number;
  // bolt / stack
  scale?: number;
  ease?: FeelEasingName;
  // ribbon
  fadeMs?: number;
  maxLength?: number;
  width?: number;
  // bits / puffs (paper-life bursts; sizes and speeds in hero heights, hero = one square)
  cut?: string;
  count?: number;
  speed?: readonly [number, number];
  upBoost?: number;
  life?: readonly [number, number];
  gravity?: number;
  drag?: number;
  glow?: number;
  // slash / shock
  radius?: number | readonly [number, number];
  sweep?: number;
  lift?: number;
  // victim
  flash?: number;
  colour?: string;
  // recoil
  kick?: number;
  axis?: 'shot' | 'y';
  // hop / lean
  height?: number;
  angle?: number;
  leanAxis?: 'x' | 'z';
}

export interface PaperTimelineSpec {
  id: string;
  extends?: string;
  beats?: Readonly<Record<string, number>>;
  /** Bolt arc height (lab units). */
  arc?: number;
  tracks: readonly PaperTrack[];
}

export type ResolvedPaperTrack = PaperTrack & { readonly type: PaperTrackType; readonly beat: string };
export interface ResolvedPaperTimeline {
  readonly id: string;
  readonly beats: Readonly<Record<string, number>>;
  readonly arc: number;
  readonly tracks: readonly ResolvedPaperTrack[];
}

export type PaperTimelineRegistry = ReadonlyMap<string, PaperTimelineSpec> | Readonly<Record<string, PaperTimelineSpec>>;

// The mated King's dust (fx-fallen.mjs DUST: on light stone, on dark wood) and his own flourish as he dies.
const KING_DUST: Readonly<Record<string, readonly string[]>> = {
  flame: ['#4d3a2f', '#8d7562', '#6a5a50'], frost: ['#9cc8ea', '#e6f4ff', '#c4def2'], stratus: ['#e4e9ef', '#ffffff', '#cfd8e2'],
  mud: ['#6b4d2e', '#a98a60', '#8a6a44'], spirit: ['#c9a24e', '#ffe9ae', '#e6c47a'], shadow: ['#2a2230', '#6d6078', '#4a3e56'],
};
const KING_FLOURISH_TRACKS: Readonly<Record<string, readonly PaperTrack[]>> = {
  // his glow leaves the fallen body and rises
  spirit: [{ id: 'glow', type: 'bits', beat: 'land', fromMs: 60, anchor: 'body', cut: 'disc', count: 16, speed: [0.08, 0.22], upBoost: 2.6, life: [0.9, 1.4], size: [0.06, 0.11], gravity: -0.35, drag: 1.4, glow: 1.4, colours: ['#fff4c8', '#ffe9ae', '#f2c14e'] }],
  // dark motes drift up from him
  shadow: [{ id: 'motes', type: 'bits', beat: 'land', fromMs: 40, anchor: 'body', cut: 'disc', count: 14, speed: [0.06, 0.2], upBoost: 2.0, life: [0.8, 1.2], size: [0.05, 0.09], gravity: -0.2, drag: 1.6, colours: ['#7a6d86', '#3b2a4a', '#c9b2e0'] }],
  // ice shards scatter along the floor
  frost: [{ id: 'shards', type: 'bits', beat: 'land', anchor: 'body', cut: 'shard', count: 14, speed: [0.35, 0.8], upBoost: 1.2, life: [0.7, 1.1], size: [0.12, 0.22], gravity: 0.9, drag: 1.6, colours: ['#e8f6ff', '#c9e6fb', '#9cc0da'] }],
  // embers rise from the scorch
  flame: [{ id: 'embers', type: 'bits', beat: 'land', fromMs: 30, anchor: 'body', cut: 'disc', count: 18, speed: [0.12, 0.32], upBoost: 2.4, life: [0.8, 1.3], size: [0.05, 0.09], gravity: -0.12, drag: 1.2, glow: 1.3, colours: ['#ffd27a', '#ff8a2a', '#e8501c'] }],
  // clods and leaves fall back and the heavy dust settles
  mud: [
    { id: 'clods', type: 'bits', beat: 'land', anchor: 'body', cut: 'wedge', count: 12, speed: [0.3, 0.7], upBoost: 1.4, life: [0.7, 1.0], size: [0.1, 0.18], gravity: 1.1, drag: 1.4, colours: ['#5a3c20', '#6f4d2a', '#8f6a3e'] },
    { id: 'leaves', type: 'bits', beat: 'land', fromMs: 40, anchor: 'body', cut: 'feather', count: 5, speed: [0.2, 0.45], upBoost: 1.6, life: [0.9, 1.3], size: [0.14, 0.2], gravity: 0.35, drag: 2.4, colours: ['#4e7a35', '#6b9440', '#3e6a30'] },
  ],
  // what held him up gives way: his cloud rolls out along the floor
  stratus: [{ id: 'cloud', type: 'puffs', beat: 'land', fromMs: 20, anchor: 'body', count: 14, speed: [0.7, 1.2], upBoost: 0.1, life: [0.6, 0.9], size: [0.3, 0.46], gravity: 0.3, drag: 3.0, colours: ['#ffffff', '#e4e9ef', '#f4f8fb'] }],
};

/**
 * The mated King's timeline on his fall's beats (PaperDefeat.kingFallPlan): bow at 0 (he rocks back), fall (he goes
 * over, his crown flies), land (the slam: the veil, the dust, the ring and his flourish). pace scales the beats, as the
 * view scales his fall (a fast pace). The veil is a thick mound of dust over his body from the slam to past the swap
 * of his figure (fx-fallen.mjs veilAt).
 */
export function checkmateTimeline(design: string, pace = 1): PaperTimelineSpec {
  const plan = kingFallPlan(design);
  const bow = planCheckmateBow(design);
  const tracks: PaperTrack[] = [];
  if (bow.crownFlutter) {
    const lifeMax = bow.crownFlutter.driftMs / 1000;
    tracks.push(
      { id: 'crown', type: 'bits', beat: 'fall', anchor: 'impact', cut: 'crown', count: bow.crownFlutter.pieces, speed: [0.3, 0.72], upBoost: 1.6, life: [lifeMax * 0.72, lifeMax], size: [0.22, 0.32], gravity: 0.45, drag: 2.4, colours: bow.crownFlutter.colors },
      { id: 'confetti', type: 'bits', beat: 'fall', fromMs: 40, anchor: 'impact', cut: 'confetti', count: 12, speed: [0.35, 0.85], upBoost: 1.65, life: [0.65, 1.05], size: [0.11, 0.18], gravity: 0.58, drag: 2.2, colours: bow.crownFlutter.colors },
    );
  }
  if (bow.dust) {
    const dust = KING_DUST[design] ?? ['#d6c8aa', '#c2b190', '#a9977a'];
    tracks.push(
      { id: 'veil', type: 'puffs', beat: 'land', anchor: 'body', count: 18, speed: [0.06, 0.22], upBoost: 0.3, life: [0.5, 0.75], size: [0.42, 0.62], gravity: -0.04, drag: 4.2, colours: dust },
      { id: 'dust', type: 'puffs', beat: 'land', anchor: 'victimFoot', count: 10, speed: [0.35, 0.7], upBoost: 0.35, life: [0.55, 0.9], size: [0.22, 0.36], gravity: 0.55, drag: 3.0, colours: dust },
      { id: 'ring', type: 'shock', beat: 'land', anchor: 'victimFoot', fromMs: 0, toMs: 380, radius: [0.35, 1.75], colours: { face: '#e6d4b0' } },
      { id: 'recoil', type: 'recoil', beat: 'land', kick: bow.crownFlutter ? 0.24 : 0.36, axis: 'y' },
      ...(KING_FLOURISH_TRACKS[design] ?? []),
    );
  }
  return { id: `checkmate-${design}`, beats: { bow: 0, fall: Math.round(plan.impactMs * 0.25 * pace), land: Math.round(plan.impactMs * pace) }, tracks };
}

/** Checkmate bow-and-crown timelines for each King design plus default fallback. */
export const PAPER_CHECKMATE_TIMELINES: readonly PaperTimelineSpec[] = [...CHECKMATE_DESIGNS, 'default'].map(d => checkmateTimeline(d));

// ---- signature-move juice: dead-matte cardstock in parchment, kraft, charcoal, crimson ink and muted gold (glow 0) ----
const KRAFT = ['#b89a72', '#a5865c', '#c8b08a'] as const;
const CRIMSON_KRAFT = ['#b89a72', '#a5865c', '#c8b08a', '#8e1f24', '#6e1a1c'] as const;
const CLAW_INK = { face: '#efe2c8', edge: '#2b2420', core: '#8e1f24' } as const;
const DUST = ['#d6c8aa', '#c2b190', '#a9977a'] as const;

/**
 * Beast tier 1: a crimson-ink claw arc, die-cut claw marks and 14 torn kraft shreds that follow 50 ms after the hit.
 * A lunge skin: it keeps the lunge clock (the view plays it contactMs - 550 early) and lands the Beast on the victim.
 */
export const beastMaul: PaperTimelineSpec = {
  id: 'beast-maul',
  extends: 'paper-lunge',
  tracks: [
    { id: 'windup', fromMs: -FEEL_PORT.beast.windupMs },
    { id: 'slash', radius: 2.4, sweep: 2.2, width: 0.7, colours: CLAW_INK },
    { id: 'claws', type: 'bits', beat: 'contact', anchor: 'impact', cut: 'claw', count: FEEL_PORT.beast.claws[0], speed: [0.25, 0.5], upBoost: 0.8, life: [0.45, 0.65], size: [0.3, 0.4], gravity: 1.8, drag: 2.4, colours: ['#8e1f24', '#2b2420', '#a8322a'] },
    { id: 'shreds', type: 'bits', beat: 'contact', fromMs: 50, anchor: 'impact', cut: 'shred', count: 14, speed: [0.55, 1.05], upBoost: 1.1, life: [0.5, 0.85], size: [0.14, 0.22], gravity: 2.2, drag: 1.6, colours: KRAFT },
    { id: 'recoil', kick: 0.5 },
  ],
};
/** Beast tier 2 (the second victim of a chain): a wider double claw arc, 22 shreds in crimson-stained kraft. */
export const beastMaul2: PaperTimelineSpec = {
  id: 'beast-maul-2',
  extends: 'beast-maul',
  tracks: [
    { id: 'slash', radius: 2.6, sweep: 2.9, width: 0.8 },
    { id: 'slash2', type: 'slash', beat: 'contact', anchor: 'impact', fromMs: -30, toMs: 300, radius: 2.0, sweep: 2.4, width: 0.5, lift: 0.8, colours: { face: '#efe2c8', edge: '#8e1f24', core: '#2b2420' } },
    { id: 'claws', count: FEEL_PORT.beast.claws[1] },
    { id: 'shreds', count: 22, speed: [0.6, 1.2], colours: CRIMSON_KRAFT },
    { id: 'recoil', kick: 0.6 },
  ],
};
/** Beast tier 3 and up (the third victim and on): a sweeping claw burst, 30 shreds thrown wide, a kraft ring. */
export const beastMaul3: PaperTimelineSpec = {
  id: 'beast-maul-3',
  extends: 'beast-maul-2',
  tracks: [
    { id: 'slash', radius: 2.9, sweep: 3.5, width: 0.95 },
    { id: 'slash2', radius: 2.3, sweep: 3.0 },
    { id: 'burst', type: 'star', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 260, points: 7, size: [0.25, 1.1], spin: -5, colours: { face: '#8e1f24', core: '#efe2c8', deep: '#2b2420' } },
    { id: 'claws', count: FEEL_PORT.beast.claws[2], speed: [0.4, 0.8] },
    { id: 'shreds', count: 30, speed: [0.75, 1.45], upBoost: 1.3, life: [0.55, 0.95] },
    { id: 'ring', type: 'shock', beat: 'contact', anchor: 'victimFoot', fromMs: 0, toMs: 380, radius: [0.5, 2.6], colours: { face: '#c8b08a' } },
    { id: 'recoil', kick: 0.75 },
  ],
};
/**
 * The Ogre's shove at contact (beats contact 0, slide 120): a heavy kraft wedge stack, earth chunks, wide dust and two
 * shock rings, skid dust as the victim slides, and a board kick along the shove line (bow to impact; with no actor, a
 * vertical slam). It does not move a piece: the view slides the victim.
 */
export const ogreShove: PaperTimelineSpec = {
  id: 'ogre-shove',
  beats: { contact: 0, slide: 120 },
  tracks: [
    { id: 'wedge', type: 'stack', beat: 'contact', anchor: 'impact', fromMs: 0, toMs: 300, points: 5, scale: FEEL_PORT.ogre.burst, colours: ['#c9a878', '#8a6a44', '#e0caa0'] },
    { id: 'chunks', type: 'bits', beat: 'contact', anchor: 'victimFoot', cut: 'wedge', count: 12, speed: [0.5, 1.0], upBoost: 1.2, life: [0.5, 0.85], size: [0.14, 0.24], gravity: 2.6, drag: 1.4, colours: ['#8a6a44', '#a8865a', '#6e5236'] },
    { id: 'dust', type: 'puffs', beat: 'contact', fromMs: 30, anchor: 'victimFoot', count: FEEL_PORT.ogre.dust, speed: [0.6, 1.2], upBoost: 0.25, life: [0.6, 1.0], size: [0.26, 0.44], gravity: 0.5, drag: 3.0, colours: DUST },
    { id: 'shock', type: 'shock', beat: 'contact', anchor: 'victimFoot', fromMs: 0, toMs: 460, radius: [0.6, 3.2], colours: { face: '#e6d4b0' } },
    { id: 'shock2', type: 'shock', beat: 'contact', anchor: 'victimFoot', fromMs: 80, toMs: 520, radius: [0.4, 2.0], colours: { face: '#c2b190' } },
    { id: 'skid', type: 'puffs', beat: 'slide', anchor: 'victimFoot', count: 10, speed: [0.3, 0.6], upBoost: 0.15, life: [0.5, 0.8], size: [0.2, 0.32], gravity: 0.5, drag: 3.2, colours: DUST },
    { id: 'hitflash', type: 'victim', beat: 'contact', fromMs: 0, toMs: 120, flash: 0.7, colour: '#f0e0c0' },
    { id: 'recoil', type: 'recoil', beat: 'contact', kick: FEEL_PORT.ogre.recoil, axis: 'shot' },
  ],
};
/**
 * The Paladin's sacrifice on its own square (beats flash 0, fold sacFlashMs, the view's sacrifice flash and fold): a matte
 * parchment-gold sunburst halo, a shield ring, a soft shield flash, then ivory and gold cardstock petals that rise as
 * the card folds away. Target-side anchors only (a toSquare is enough).
 */
export const paladinSacrifice: PaperTimelineSpec = {
  id: 'paladin-sacrifice',
  beats: { flash: 0, fold: FEEL_PORT.paladin.sacFlashMs },
  tracks: [
    { id: 'halo', type: 'star', beat: 'flash', anchor: 'impact', fromMs: 0, toMs: 520, points: 12, size: [0.3, 1.25], spin: 0.8, colours: { face: '#d9b45a', core: '#f6ecd2', deep: '#9c7a32' } },
    { id: 'sun', type: 'stack', beat: 'flash', anchor: 'impact', fromMs: 0, toMs: 480, points: 12, scale: 1.5, colours: ['#f6ecd2', '#d9b45a', '#fbf6e8'] },
    { id: 'ring', type: 'shock', beat: 'flash', anchor: 'victimFoot', fromMs: 0, toMs: 360, radius: [0.4, 2.2], colours: { face: '#e6c77a' } },
    { id: 'shield', type: 'victim', beat: 'flash', fromMs: 0, toMs: 220, flash: 0.45, colour: '#fff1cc' },
    { id: 'petals', type: 'bits', beat: 'fold', toMs: ASCENT_MS, anchor: 'impact', cut: 'petal', count: 14 },
    { id: 'recoil', type: 'recoil', beat: 'flash', kick: 0.2, axis: 'y' },
  ],
};
/** A heavy or leaping piece lands (beat land 0): a compact low ring of spiral-cut parchment puffs and a few kraft bits. */
export const landingDust: PaperTimelineSpec = {
  id: 'landing-dust',
  beats: { land: 0 },
  tracks: [
    { id: 'puffs', type: 'puffs', beat: 'land', anchor: 'victimFoot', count: FEEL_PORT.landingDust, speed: [0.25, 0.5], upBoost: 0.12, life: [0.4, 0.7], size: [0.16, 0.26], gravity: 0.4, drag: 3.4, colours: ['#e8dcc2', '#d6c8aa', '#b89a72'] },
    { id: 'ring', type: 'shock', beat: 'land', anchor: 'victimFoot', fromMs: 0, toMs: 300, radius: [0.3, 1.4], colours: { face: '#e6d4b0' } },
    { id: 'grit', type: 'bits', beat: 'land', anchor: 'victimFoot', cut: 'shred', count: 6, speed: [0.3, 0.6], upBoost: 0.6, life: [0.3, 0.5], size: [0.05, 0.08], gravity: 2.4, drag: 2.0, colours: KRAFT },
  ],
};
/** The six juice timelines, bases before their skins (paper-lunge comes earlier in the defaults). */
export const PAPER_JUICE_TIMELINES: readonly PaperTimelineSpec[] = [beastMaul, beastMaul2, beastMaul3, ogreShove, paladinSacrifice, landingDust];

/** The shipped timelines: the shot, its flame skin, the lunge, the elemental bursts, the six King powers and the piece
 *  captures, checkmate crown-flutter timelines, the 21 released cards and the signature-move juice. Bases come before
 *  their skins (register() resolves each one as it comes). */
export const DEFAULT_PAPER_TIMELINES: readonly PaperTimelineSpec[] = [paperShot, paperFlame, paperLunge, ...PAPER_SPELLS, ...PAPER_KING_POWERS, ...PAPER_CHECKMATE_TIMELINES, ...PAPER_CARD_TIMELINES, ...PAPER_JUICE_TIMELINES];

/** Three curved claw tines that taper to a point, joined by a band at the root: one die-cut comb, about 1 across. */
function clawCut(): [number, number][] {
  const top = 0.5, root = 0.4, len = 0.9, bend = 0.14, dx = -0.03;
  const at = (x0: number, t: number, side: 1 | -1): [number, number] => {
    const c = x0 + bend * t * t + dx, h = 0.07 * (1 - t) + 0.006;
    return [c + side * h, root - len * t];
  };
  const T = [0, 0.3, 0.55, 0.8], pts: [number, number][] = [[-0.3 - 0.076 + dx, top], [0.3 + 0.076 + dx, top]];
  for (const x0 of [0.3, 0, -0.3]) {
    for (const t of T) pts.push(at(x0, t, 1));
    pts.push([x0 + bend + dx, root - len]);                       // the tip
    for (const t of [...T].reverse()) pts.push(at(x0, t, -1));
  }
  return pts;
}

/** Cut outlines this runner adds to paper-life's named cuts (about 1 across, centred). A bits track's `cut` may name
 *  either set. */
export const PAPER_CUTS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  // a torn kraft earth wedge
  wedge: [[-0.5, -0.32], [0.46, -0.4], [0.3, -0.1], [0.14, 0.12], [0.02, 0.5], [-0.16, 0.2], [-0.34, 0.06]],
  // a long hexagonal ice shard
  shard: [[0, -0.5], [0.14, -0.3], [0.14, 0.3], [0, 0.5], [-0.14, 0.3], [-0.14, -0.3]],
  // a feather: a curved vane on a spine
  feather: [[0, -0.5], [0.12, -0.3], [0.2, 0], [0.16, 0.28], [0.04, 0.5], [-0.08, 0.3], [-0.14, 0], [-0.1, -0.28], [-0.02, -0.44]],
  // a 3-point die-cut paper crown
  crown: [[-0.46, -0.32], [0.46, -0.32], [0.5, 0.28], [0.24, 0.02], [0, 0.38], [-0.24, 0.02], [-0.5, 0.28]],
  // a jagged torn kraft-paper strip
  shred: [[-0.5, -0.08], [-0.32, -0.12], [-0.18, -0.06], [-0.02, -0.13], [0.14, -0.07], [0.3, -0.12], [0.5, -0.05], [0.44, 0.02], [0.5, 0.09],
    [0.3, 0.12], [0.16, 0.07], [0, 0.13], [-0.16, 0.08], [-0.3, 0.12], [-0.46, 0.07], [-0.42, 0]],
  // a beast's triple claw scratch: three curved tapering tines on one root band
  claw: clawCut(),
};

// ---- pure timeline resolution -------------------------------------------------------------------------------------

const lookup = (registry: PaperTimelineRegistry, id: string): PaperTimelineSpec | undefined =>
  registry instanceof Map ? registry.get(id) : (registry as Readonly<Record<string, PaperTimelineSpec>>)[id];

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};

function mergeChain(spec: PaperTimelineSpec, registry: PaperTimelineRegistry, chain: string[]): PaperTimelineSpec {
  if (chain.includes(spec.id)) throw new Error(`Paper timeline cycle: ${[...chain, spec.id].join(' -> ')}`);
  if (!spec.extends) return structuredClone(spec) as PaperTimelineSpec;
  const baseSpec = lookup(registry, spec.extends);
  if (!baseSpec) throw new Error(`Paper timeline "${spec.id}" extends unknown timeline "${spec.extends}"`);
  const base = mergeChain(baseSpec, registry, [...chain, spec.id]);
  const skin = structuredClone(spec) as PaperTimelineSpec;
  const tracks = base.tracks.map((t) => ({ ...t, ...(skin.tracks.find((s) => s.id === t.id) ?? {}) }));
  for (const s of skin.tracks) if (!base.tracks.some((t) => t.id === s.id)) tracks.push(s);
  return { ...base, ...skin, extends: undefined, tracks, beats: { ...base.beats, ...skin.beats } };
}

/**
 * Resolve a timeline name (or spec) against a registry: merge `extends` skins by track id, check every track.
 * Pure: the result is a new deep-frozen object; no registry spec changes. Throws on unknown or cyclic `extends`.
 */
export function resolvePaperTimeline(nameOrSpec: string | PaperTimelineSpec, registry: PaperTimelineRegistry): ResolvedPaperTimeline {
  const spec = typeof nameOrSpec === 'string' ? lookup(registry, nameOrSpec) : nameOrSpec;
  if (!spec) throw new Error(`Unknown paper timeline "${String(nameOrSpec)}"`);
  const m = mergeChain(spec, registry, []);
  const beats = { ...m.beats };
  const tracks = m.tracks.map((t): ResolvedPaperTrack => {
    if (!t.type || !(PAPER_TRACK_TYPES as readonly string[]).includes(t.type)) throw new Error(`Paper timeline "${m.id}" track "${t.id}" has no known type (got ${String(t.type)})`);
    if (!t.beat) throw new Error(`Paper timeline "${m.id}" track "${t.id}" has no beat`);
    if (t.toMs === 'flight' && (beats.release == null || beats.contact == null)) throw new Error(`Paper timeline "${m.id}" track "${t.id}" uses 'flight' without release and contact beats`);
    return t as ResolvedPaperTrack;
  });
  return deepFreeze({ id: m.id, beats, arc: m.arc ?? 0, tracks });
}

/** True for tracks that prefers-reduced-motion drops: board recoil and strong victim flashes. */
export const isReducedMotionTrack = (t: ResolvedPaperTrack): boolean =>
  t.type === 'recoil' || (t.type === 'victim' && (t.flash ?? 1) > REDUCED_FLASH_MAX);

/** The timeline without board kicks and strong flashes; projectiles and bursts stay. */
export function filterReducedMotion(tl: ResolvedPaperTimeline): ResolvedPaperTimeline {
  return deepFreeze({ ...tl, tracks: tl.tracks.filter((t) => !isReducedMotionTrack(t)) });
}

/** A track's window in ms relative to its beat. */
export function trackWindowMs(t: ResolvedPaperTrack, tl: ResolvedPaperTimeline): { fromMs: number; toMs: number } {
  const fromMs = t.fromMs ?? 0;
  const end = t.toMs === 'flight' ? tl.beats.contact - tl.beats.release : t.toMs;
  return { fromMs, toMs: end == null ? fromMs : Math.max(fromMs, end) };
}

/** ms a timeline reaches back before its 0 beat (wind-ups); play() starts that much earlier so none is cut. */
export function timelineLeadMs(tl: ResolvedPaperTimeline): number {
  let min = 0;
  for (const t of tl.tracks) { const b = tl.beats[t.beat]; if (b != null) min = Math.min(min, b + trackWindowMs(t, tl).fromMs); }
  return -min;
}

/** ms from play() to the last timed track's end, tails (ribbon fade, particle life) included. */
export function timelineDurationMs(tl: ResolvedPaperTimeline): number {
  let end = 0;
  for (const t of tl.tracks) {
    const b = tl.beats[t.beat]; if (b == null) continue;
    const tail = t.type === 'ribbon' ? (t.fadeMs ?? 0) : t.type === 'bits' || t.type === 'puffs' ? (t.life?.[1] ?? 0) * 1000 : 0;
    end = Math.max(end, b + trackWindowMs(t, tl).toMs + tail);
  }
  return timelineLeadMs(tl) + end;
}

// ---- primitives -----------------------------------------------------------------------------------------------------

/** One playing timeline, as its tracks see it. */
export interface PaperVfxInstance {
  readonly timeline: ResolvedPaperTimeline;
  /** Anchors in the effects layer's local space (they ride the board recoil). */
  readonly anchors: Readonly<Record<string, THREE.Vector3>>;
  /** The same anchors in world space (for PaperPieceHandle.setWorldPos). */
  readonly worldAnchors: Readonly<Record<string, THREE.Vector3>>;
  readonly actor?: PaperPieceHandle;
  readonly victim?: PaperPieceHandle;
  /** Shared per-instance scratch (e.g. the bolt head the ribbon follows). */
  readonly shared: Record<string, unknown>;
}

/** One track's frame. The runner reuses one object per run (no allocation per frame): read it inside update() only. */
export interface PaperFrame {
  readonly inst: PaperVfxInstance;
  /** Seconds since the runner started. */
  readonly time: number;
  /** 0..1 through the track window (1 for instant tracks). */
  readonly u: number;
  /** True on the track's first frame. */
  readonly first: boolean;
  /** True once the window has passed. */
  readonly done: boolean;
  /** Seconds since the window ended (0 before). */
  readonly since: number;
}

export interface PaperPrimitive {
  update(f: PaperFrame): void;
  /** Still moving after its window (ribbon fade, a settle wobble). */
  busy?(): boolean;
  /** Back to the pool: hide visuals, put pieces at rest. */
  release(cancelled: boolean): void;
  /** Hard stop (clear()): also kill spawned particles. */
  reset?(): void;
  dispose(): void;
}

/** What a primitive builder gets from the runner. */
export interface PaperVfxEnv {
  readonly ink: StrikeInk;
  readonly lens: DuelLens;
  readonly host: PaperSceneHost;
  /** The effects layer (a child of host.boardGroup). */
  readonly layer: THREE.Group;
  readonly camera: THREE.Camera;
  /** Camera-facing quaternion in the layer's local space. */
  billboard(o: THREE.Object3D): void;
  /** A pooled paper-life burst, made once per track. */
  bursts(opts: Record<string, unknown>, map?: THREE.Texture): { spawn(at: [number, number, number], opts: Record<string, unknown>): void; mesh: THREE.InstancedMesh };
  /** Add a board kick (lab units of velocity). */
  kick(dx: number, dz: number): void;
  /** The spiral-cut puff disc texture (made once). */
  puffTexture(): THREE.Texture;
}

export type PaperPrimitiveBuilder = (track: ResolvedPaperTrack, env: PaperVfxEnv) => PaperPrimitive;

const outBack = (u: number) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const smooth = (u: number) => { u = clamp(u); return u * u * (3 - 2 * u); };
// pop in, hold, shrink away (the only scale verbs paper-ui.md allows)
const popHold = (u: number, a = 0.22, b = 0.68) => (u < a ? outBack(u / a) : u > b ? Math.max(0.001, 1 - ((u - b) / (1 - b)) ** 2) : 1);
// a damped release: angle -> 0 with one or two paper quivers
const settle = (a: number, s: number, hz: number, k = 5) => a * Math.exp(-k * s) * Math.cos(2 * Math.PI * hz * s);
const SETTLE_S = 0.6;

const colourSet = (c: PaperTrack['colours']): PaperColours => (c && !Array.isArray(c) ? (c as PaperColours) : {});
const colourList = (c: PaperTrack['colours'], fallback: readonly string[]): string[] => (Array.isArray(c) ? [...c] : [...fallback]);
const anchorOf = (inst: PaperVfxInstance, name: string | undefined, trackId: string): THREE.Vector3 => {
  const a = name ? inst.anchors[name] : undefined;
  if (!a) throw new Error(`Paper VFX track "${trackId}" needs anchor "${String(name)}"`);
  return a;
};
const starPts = (n: number, r0: number, r1: number, rot = 0) =>
  Array.from({ length: n * 2 }, (_, i) => { const a = (i / (n * 2)) * Math.PI * 2 + rot, r = i % 2 ? r0 : r1; return [Math.cos(a) * r, Math.sin(a) * r]; });

/** Dispose every geometry, material and texture under obj, except textures in keep (the shared paper sheet). */
export function disposePaperObject(obj: THREE.Object3D, keep: ReadonlySet<THREE.Texture> = new Set()): void {
  obj.removeFromParent();
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !keep.has(v)) v.dispose();
      mat.dispose();
    }
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
}

// A visual primitive: one group, hidden at rest, disposed with the runner.
const visual = (env: PaperVfxEnv, g: THREE.Object3D, update: (f: PaperFrame) => void, extra: Partial<PaperPrimitive> = {}): PaperPrimitive => {
  g.visible = false; env.layer.add(g);
  return { update, release: () => { g.visible = false; }, dispose: () => disposePaperObject(g, new Set([env.host.paper.map, env.host.paper.normalMap])), ...extra };
};
const card = (env: PaperVfxEnv, pts: number[][], paint: (P: any) => void, o: Record<string, unknown> = {}) =>
  makeCard(pts, { paper: env.host.paper, thickness: 0.05, edgeWidth: 0.03, folds: [], contact: null, pxPerUnit: 96, back: 'mirror', rimLight: [-0.6, 0.8], paint, ...o });

/** The real Three.js builders, one per track type. Tests may replace any of them. */
export const PAPER_PRIMITIVES: Readonly<Record<PaperTrackType, PaperPrimitiveBuilder>> = {
  star(t, env) {
    const c = colourSet(t.colours), n = t.points ?? 4, g = new THREE.Group(), s0 = (t.size?.[0] ?? 0.2) * UNIT, s1 = (t.size?.[1] ?? 1) * UNIT;
    const back = card(env, starPts(n, 0.3, 1.0), (P) => P.fill(c.deep)); back.position.z = -0.03;
    const face = card(env, starPts(n, 0.26, 0.86), (P) => P.gradient(c.core, c.face, 0.5));
    g.add(back, face);
    return visual(env, g, ({ inst, u, done, time, first }) => {
      g.visible = !done; if (done) return;
      if (first) g.userData.t0 = time;
      g.position.copy(anchorOf(inst, t.anchor, t.id)); env.billboard(g); g.translateZ(0.4 * UNIT);
      const s = (s0 + (s1 - s0) * outBack(clamp(u / 0.7))) * (u > 0.8 ? Math.max(0.001, 1 - ((u - 0.8) / 0.2) ** 2) : 1);
      g.scale.setScalar(Math.max(0.001, s)); g.rotateZ((time - g.userData.t0) * (t.spin ?? 0));
    });
  },
  bolt(t, env) {
    const c = colourSet(t.colours), arc = 4 * UNIT;
    const o = [[-0.95, -0.06], [-1.25, -0.2], [-0.8, -0.2], [-0.62, -0.06], [0.5, -0.06], [0.5, -0.2], [1.05, 0], [0.5, 0.2], [0.5, 0.06], [-0.62, 0.06], [-0.8, 0.2], [-1.25, 0.2], [-0.95, 0.06]];
    const m = card(env, o, (P) => { P.gradient(c.face, c.deep, 0); P.layer([[-0.6, -0.022], [0.55, -0.022], [0.55, 0.022], [-0.6, 0.022]], c.core, { shadow: 0.5, lip: 0.6, depth: 0.5 }); }, { thickness: 0.06 });
    m.scale.setScalar((t.scale ?? 1.5) * UNIT);
    const g = new THREE.Group(), roll = new THREE.Group(); roll.add(m); g.add(roll); roll.rotation.x = -0.75;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
    const curve = t.ease ? feelEase(t.ease) : (x: number) => x;
    return visual(env, g, ({ inst, u, done, first }) => {
      g.visible = !done; if (done) { inst.shared.boltPos = undefined; return; }
      if (first) { a.copy(anchorOf(inst, t.anchor ?? 'bow', t.id)); b.copy(anchorOf(inst, t.to ?? 'impact', t.id)); }
      const h = inst.timeline.arc * arc, k = curve(u);
      p.copy(a).lerp(b, k); p.y += h * k * (1 - k);
      const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y + h * (1 - 2 * k);
      g.position.copy(p); g.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), 'YZX');
      inst.shared.boltPos = p;
    });
  },
  ribbon(t, env) {
    const N = 22, geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 1) * 2 * 3), uv = new Float32Array((N + 1) * 2 * 2), idx: number[] = [];
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    for (let i = 0; i <= N; i++) uv.set([i / N, 0, i / N, 1], i * 4);
    geo.setIndex(idx); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const c = colourSet(t.colours), cv = document.createElement('canvas'); cv.width = 8; cv.height = 32; const gg = cv.getContext('2d')!;
    gg.fillStyle = c.face ?? '#f3deb0'; gg.fillRect(0, 0, 8, 32); gg.fillStyle = c.edge ?? '#a8741f'; gg.fillRect(0, 0, 8, 4); gg.fillRect(0, 28, 8, 4);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(geo, paperMaterial({ map: tex, side: THREE.DoubleSide })); m.frustumCulled = false; m.castShadow = true;
    // the head's path: a fixed ring of HIST points, oldest at ring[h0] (no allocation per frame)
    const HIST = 64, ring = Array.from({ length: HIST }, () => new THREE.Vector3()), pts: THREE.Vector3[] = [];
    let h0 = 0, n = 0;
    const at = (i: number) => ring[(h0 + i) % HIST];
    const maxLen = (t.maxLength ?? 5) * UNIT, width = (t.width ?? 0.45) * UNIT, fade = (t.fadeMs ?? 170) / 1000;
    const side = new THREE.Vector3(), tan = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Vector3();
    let fading = false;
    return visual(env, m, ({ inst, first, done, since }) => {
      if (first) { h0 = 0; n = 0; fading = false; }
      const head = inst.shared.boltPos as THREE.Vector3 | undefined;
      if (!done && head) { ring[(h0 + n) % HIST].copy(head); if (n < HIST) n++; else h0 = (h0 + 1) % HIST; }
      if (done) {
        fading = since < fade;
        const keep = Math.max(0, Math.round(n * (1 - clamp(since / fade))));
        h0 = (h0 + n - keep) % HIST; n = keep;
        if (keep < 2) { m.visible = false; fading = false; return; }
      }
      if (n < 2) return;
      // resample the path behind the head into N+1 points, at most maxLength long; fold alternately
      pts.length = 0; pts.push(at(n - 1)); let len = 0;
      for (let i = n - 2; i >= 0 && len < maxLen; i--) { len += at(i).distanceTo(at(i + 1)); pts.push(at(i)); }
      for (let i = 0; i <= N; i++) {
        const f = (i / N) * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(f));
        q.copy(pts[j]).lerp(pts[j + 1], f - j);
        tan.subVectors(pts[j], pts[j + 1]).normalize(); side.crossVectors(tan, up).normalize().applyAxisAngle(tan, (i % 2 ? 1 : -1) * 0.5 + 0.9);
        const w = (width * (0.25 + 0.75 * (1 - i / N))) / 2, k = i * 6;
        pos[k] = q.x + side.x * w; pos[k + 1] = q.y + side.y * w; pos[k + 2] = q.z + side.z * w;
        pos[k + 3] = q.x - side.x * w; pos[k + 4] = q.y - side.y * w; pos[k + 5] = q.z - side.z * w;
      }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); m.visible = true;
    }, { busy: () => fading });
  },
  stack(t, env) {
    const n = t.points ?? 10, pts: number[][] = [];
    for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2 + 0.2, rr = i % 2 ? 0.52 + ((i * 7) % 3) * 0.05 : 1 - ((i * 5) % 4) * 0.07; pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
    const layers = colourList(t.colours, ['#fbf3df', '#e2ae45', '#fffaf0']).map((color, i) => ({ depth: 0.06, color, z: i * 0.1, scale: [1, 0.7, 0.4][i] ?? 0.3 }));
    const s = extrudedLayerStack(pts, { scale: (t.scale ?? 1.5) * UNIT, paper: env.host.paper, layers });
    const g = new THREE.Group(), spin = new THREE.Group(); spin.add(s); g.add(spin);
    return visual(env, g, ({ inst, u, done }) => {
      g.visible = !done; if (done) return;
      g.position.copy(anchorOf(inst, t.anchor, t.id)); env.billboard(g); g.translateZ(0.6 * UNIT);
      g.scale.setScalar(Math.max(0.001, popHold(u, 0.2, 0.7))); spin.rotation.z = 0.45 * u; s.userData.follow?.(clamp(u / 0.25));
    });
  },
  bits(t, env) { return burstPrimitive(t, env); },
  puffs(t, env) { return burstPrimitive({ ...t, cut: 'puff' }, env, env.puffTexture()); },
  slash: drawCut,
  shock(t, env) {
    const o: number[][] = [], h: number[][] = [];
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; o.push([Math.cos(a), Math.sin(a)]); h.unshift([Math.cos(a) * 0.82, Math.sin(a) * 0.82]); }
    const m = makeCard(o, { paper: env.host.paper, thickness: 0.04, edgeWidth: 0.025, folds: [], contact: null, back: false, holes: [h], pxPerUnit: 96, rimLight: [-0.8, -0.5], paint: (P: any) => P.fill(colourSet(t.colours).face) });
    m.rotation.x = -Math.PI / 2; const g = new THREE.Group(); g.add(m);
    const [r0, r1] = Array.isArray(t.radius) ? t.radius : [0.5, 2.4];
    return visual(env, g, ({ inst, u, done }) => {
      g.visible = !done; if (done) return;
      const a = anchorOf(inst, t.anchor, t.id), s = (r0 + (r1 - r0) * (1 - (1 - u) ** 3)) * UNIT;
      g.position.set(a.x, a.y + 0.03 * UNIT - 0.12 * UNIT * smooth((u - 0.7) / 0.3), a.z); g.scale.setScalar(s);
    });
  },
  victim(t) {
    let piece: PaperPieceHandle | undefined;
    return {
      update({ inst, u, done, first }) {
        if (first) piece = inst.victim;
        if (frostTimeline(inst.timeline.id)) {
          piece?.setFlash(done ? 0 : .22*(1-u)**2, '#89ebff');
          return;
        }
        if (inst.timeline.id === 'paladin-sacrifice') {
          const k = done ? 0 : (t.flash ?? .45)*(1-u)**2;
          piece?.setFlash(.16*k,'#ffad37',k);
          return;
        }
        if (elementInk(inst.timeline.id)) {
          const k = done ? 0 : (t.flash ?? .6)*(1-u)**2;
          piece?.setFlash(.22*k,t.colour,k);
          return;
        }
        if (inst.shared.strike || inst.timeline.id === 'ogre-shove') {
          const id = inst.timeline.id;
          if (!['ogre-slam','ogre-shove','guard-bash','rook-ram'].includes(id))
            piece?.setFlash(done ? 0 : .16*(1-u)**2, id.startsWith('beast') ? '#ff3b37' : id === 'paladin-lance' ? '#ffba42' : '#aedfff');
          return;
        }
        piece?.setFlash(done ? 0 : u < 0.45 ? (t.flash ?? 1) : (t.flash ?? 1) * (1 - (u - 0.45) / 0.55), t.colour);
      },
      release() { piece?.setFlash(0); piece = undefined; },
      dispose() {},
    };
  },
  recoil(t, env) {
    return {
      update({ inst, first }) {
        if (!first) return;
        const k = (t.kick ?? 0.3) * 30, a = inst.anchors[t.anchor ?? 'bow'] ?? inst.anchors.caster, b = inst.anchors[t.to ?? 'impact'] ?? inst.anchors.target;
        if (t.axis === 'y' || !a || !b) { env.kick(0, k * 0.6); return; }   // the host recoil is planar: a vertical slam becomes a short kick toward the camera
        const d = new THREE.Vector3().subVectors(b, a).setY(0);
        if (d.lengthSq() < 1e-6) { env.kick(0, k * 0.6); return; }
        d.normalize(); env.kick(d.x * k, d.z * k);
      },
      release() {},
      dispose() {},
    };
  },
  hop(t) {
    let piece: PaperPieceHandle | undefined, landed = false, wobble = false;
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    return {
      update({ inst, u, first, done, since }) {
        if (first) {
          piece = inst.actor; landed = false; wobble = false;
          if (!piece) return;
          piece.root.getWorldPosition(from);   // the root, not the 'foot' anchor (that sits a hair up for dust)
          to.copy(inst.worldAnchors[t.to ?? 'victimFoot'] ?? from); to.y = from.y;
        }
        if (!piece) return;
        if (!done) { piece.setWorldPos(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u + (t.height ?? 5.5) * UNIT * u * (1 - u), from.z + (to.z - from.z) * u); return; }
        if (!landed) { landed = true; piece.setWorldPos(to.x, to.y, to.z); }
        wobble = since < SETTLE_S;
        piece.setLean(wobble ? settle(-0.2, since, 4, 6) : 0, 0);
      },
      busy: () => wobble,
      release(cancelled) {
        if (piece && cancelled && !landed) piece.setWorldPos(to.x, to.y, to.z);
        piece?.setLean(0, 0); piece = undefined; wobble = false;
      },
      dispose() {},
    };
  },
  lean(t) {
    let piece: PaperPieceHandle | undefined, wobble = false;
    const set = (a: number) => (t.leanAxis === 'z' ? piece?.setLean(0, a) : piece?.setLean(a, 0));
    return {
      update({ inst, u, first, done, since }) {
        if (first) { piece = inst.actor; wobble = false; }
        const a = t.angle ?? 0.2;
        if (!done) { set(a * smooth(u)); return; }
        wobble = since < SETTLE_S;
        set(wobble ? settle(a, since, 3) : 0);
      },
      busy: () => wobble,
      release() { set(0); piece = undefined; wobble = false; },
      dispose() {},
    };
  },
};

function burstPrimitive(t: ResolvedPaperTrack, env: PaperVfxEnv, map?: THREE.Texture): PaperPrimitive {
  const colours = colourList(t.colours, ['#fff3d8', '#e2ae45']), count = t.count ?? 12;
  const cut = t.cut ?? 'confetti';
  const pool = env.bursts({ capacity: Math.max(32, count * 3), cut: PAPER_CUTS[cut] ?? cut, colors: colours, size: t.size ?? [0.1, 0.18], gravity: t.gravity ?? 1.6, drag: t.drag ?? 1.75, glow: t.glow ?? 0 }, map);
  return {
    update({ inst, first }) {
      if (!first) return;
      const o = anchorOf(inst, t.anchor, t.id);
      pool.spawn([o.x, o.y, o.z], { count, speed: t.speed, upBoost: t.upBoost, life: t.life, colors: colours });
    },
    release() {},
    reset() { pool.mesh.count = 0; },
    dispose() {},   // the burst mesh lives in the shared life group, disposed with the runner
  };
}

// ---- runner ---------------------------------------------------------------------------------------------------------

/** A damped spring (the lab's paper-motion Spring, kept here so the runner owns its board kick). */
class KickSpring {
  x = 0; v = 0;
  constructor(readonly hz: number, readonly zeta: number) {}
  step(dt: number) {
    const w = 2 * Math.PI * this.hz, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-w * w * this.x - 2 * this.zeta * w * this.v) * h; this.x += this.v * h; }
  }
  get settled() { return Math.abs(this.x) < 1e-3 && Math.abs(this.v) < 1e-3; }
  reset() { this.x = 0; this.v = 0; }
}

export interface PaperVfxOptions {
  /** Extra timelines to register after the defaults. */
  timelines?: readonly PaperTimelineSpec[];
  /** Replace the default primitives (tests, or a cheaper tier). */
  primitives?: Partial<Record<PaperTrackType, PaperPrimitiveBuilder>>;
  /** Override host.reducedMotion. */
  reducedMotion?: boolean;
  /** Where effects live (default: a new group under host.boardGroup, so the board recoil moves them too). */
  parent?: THREE.Object3D;
}

export interface PaperVfxPlayOptions {
  /** Named world-space points; they override the anchors derived from the pieces and squares. */
  anchors?: Readonly<Record<string, THREE.Vector3>>;
  /** A striker whose feet the view moves, separately from preview timelines that hop their actor. */
  striker?: PaperPieceHandle;
  /** An approved film shows the blow: it has its own gathering time, and nothing of it is left out. */
  whole?: boolean;
  flank?: number;
  pace?: number;
  /** A power carrying the actor lands when its board glide ends. */
  rideMs?: number;
  actor?: PaperPieceHandle;
  victim?: PaperPieceHandle;
  /** Squares for anchors when a piece is not there (king powers, cards). */
  fromSquare?: number;
  toSquare?: number;
  delayMs?: number;
  /** Called as each beat's time passes (e.g. 'contact': start the capture fall). */
  onBeat?: (beat: string) => void;
}

export interface PaperVfxHandle {
  readonly timeline: ResolvedPaperTimeline;
  readonly done: boolean;
  /** Resolves when the timeline ends or is cancelled. */
  readonly finished: Promise<void>;
  /** Time since play() on the board clock, including the delay and excluding pauses. */
  elapsedMs(): number;
  /** ms from play() to the beat (null for an event beat not fired yet). */
  beatDelayMs(beat: string): number | null;
  /** Start an event beat now. */
  fire(beat: string): void;
  cancel(): void;
}

interface TrackState { t0: number; t1: number; prim?: PaperPrimitive; finished: boolean }
interface Running {
  strike?: Strike | DrawnStrike; pace: number; riding: boolean;
  inst: PaperVfxInstance; startedAt: number; events: Record<string, number>; firedBeats: Set<string>;
  tracks: TrackState[]; timedEnd: number; done: boolean; resolve: () => void; onBeat?: (beat: string) => void;
  /** The one frame object this run hands its primitives, rewritten each update. */
  frame: { inst: PaperVfxInstance; time: number; u: number; first: boolean; done: boolean; since: number };
}

const _q = new THREE.Quaternion();

/** Default anchors from the pieces and squares. bow / caster: the actor's chest; impact / target: the victim's middle;
 *  body: where a fallen victim lies (its foot, unless the caller gives it). */
export function derivePaperAnchors(host: PaperSceneHost, o: Pick<PaperVfxPlayOptions, 'actor' | 'victim' | 'fromSquare' | 'toSquare'>): Record<string, THREE.Vector3> {
  const out: Record<string, THREE.Vector3> = {};
  const fromSq = (sq: number) => { const w = squareToWorld(sq, host.flipped); return host.boardGroup.localToWorld(new THREE.Vector3(w.x, BOARD_Y, w.z)); };
  const at = (p: PaperPieceHandle | undefined, sq: number | undefined) => (p ? p.root.getWorldPosition(new THREE.Vector3()) : sq != null ? fromSq(sq) : null);
  const a = at(o.actor, o.fromSquare), b = at(o.victim, o.toSquare);
  const ha = o.actor?.height ?? TILE_SIZE * 1.1, hb = o.victim?.height ?? TILE_SIZE * 1.1;
  if (a) { out.foot = a.clone().setY(a.y + 0.04); out.bow = a.clone().setY(a.y + ha * 0.62); out.caster = out.bow.clone(); }
  if (b) {
    out.victimFoot = b.clone().setY(b.y + 0.04); out.body = out.victimFoot.clone(); out.impact = b.clone().setY(b.y + hb * 0.5); out.target = out.impact.clone();
    out.above = b.clone().setY(b.y + TILE_SIZE * 2.4); out.above.x -= TILE_SIZE * 0.7;   // where a wind dart or a beam comes from
  }
  return out;
}

/**
 * The data-driven paper VFX runner. play() a registered timeline; call update(dt) each frame while it returns true.
 * Every primitive is built once per (timeline, track) and pooled, so repeat plays allocate no GPU objects.
 */
export class PaperVfx {
  readonly layer: THREE.Group;
  private readonly specs = new Map<string, PaperTimelineSpec>();
  private readonly resolved = new Map<string, ResolvedPaperTimeline>();
  private readonly pools = new Map<string, PaperPrimitive[]>();
  private readonly built: PaperPrimitive[] = [];
  private readonly running: Running[] = [];
  private readonly stepping: Running[] = [];
  private readonly layerInverse = new THREE.Matrix4();
  private readonly builders: Record<PaperTrackType, PaperPrimitiveBuilder>;
  private readonly kickX = new KickSpring(9, 0.3);
  private readonly kickZ = new KickSpring(9, 0.3);
  private readonly env: PaperVfxEnv;
  private readonly burstMeshes: THREE.InstancedMesh[] = [];
  private life: ReturnType<typeof createLife> | null = null;
  private puffTex: THREE.Texture | null = null;
  private recoiling = false;
  private time = 0;
  private disposed = false;
  reducedMotion: boolean;

  constructor(readonly host: PaperSceneHost, opts: PaperVfxOptions = {}) {
    this.reducedMotion = opts.reducedMotion ?? host.reducedMotion;
    this.builders = { ...PAPER_PRIMITIVES, ...opts.primitives };
    this.layer = new THREE.Group(); this.layer.name = 'paper-vfx';
    (opts.parent ?? host.boardGroup).add(this.layer);
    for (const s of [...DEFAULT_PAPER_TIMELINES, ...(opts.timelines ?? [])]) this.register(s);
    const layer = this.layer;
    this.env = {
      host, layer, camera: host.camera, ink: new StrikeInk(layer, host.camera), lens: new DuelLens(host),
      billboard: (o) => { layer.getWorldQuaternion(_q).invert().multiply(host.camera.quaternion); o.quaternion.copy(_q); },
      kick: (dx, dz) => { this.kickX.v += dx; this.kickZ.v += dz; this.recoiling = true; },
      bursts: (bo, map) => {
        this.life ??= createLife({ scene: layer as unknown as THREE.Scene, camera: host.camera, heroHeight: TILE_SIZE, seed: 3, groundY: () => BOARD_Y + 0.02 });
        const pool = this.life.bursts(bo), mesh = this.life.group.children.at(-1) as THREE.InstancedMesh;
        if (map) { (mesh.material as THREE.MeshLambertMaterial).map = map; (mesh.material as THREE.Material).needsUpdate = true; }
        this.burstMeshes.push(mesh);
        return { spawn: (at, so) => pool.spawn(at, so), mesh };
      },
      puffTexture: () => (this.puffTex ??= makePuffTexture()),
    };
  }

  /** A rematch can reuse the same board and already warm figures. */
  newMatch(): void { this.env.lens.history.clear(); }

  /** Update reduced-motion filtering at runtime and stop active recoil if enabled. */
  setReducedMotion(on: boolean): void {
    if (this.reducedMotion === on) return;
    this.reducedMotion = on;
    this.resolved.clear();
    if (on) {
      for (const run of this.running) run.strike?.end();
      this.env.lens.reset();
      this.env.ink.start(); this.env.ink.finish();
      this.kickX.reset(); this.kickZ.reset(); this.recoiling = false;
      this.host.setBoardRecoil(0, 0);
      this.host.requestRender();
    }
  }

  /** Register (or replace) a timeline spec; returns it resolved. Throws if its extends chain is broken. */
  register(spec: PaperTimelineSpec): ResolvedPaperTimeline {
    // Replacing a base invalidates its skins. Adding a new name cannot
    // change a previously resolved chain. Keep the work from board setup.
    if (this.specs.has(spec.id)) this.resolved.clear();
    this.specs.set(spec.id, spec);
    return this.timeline(spec.id);
  }

  /** The resolved timeline (reduced-motion filtered if this runner is). */
  timeline(id: string): ResolvedPaperTimeline {
    let tl = this.resolved.get(id);
    if (!tl) {
      tl = resolvePaperTimeline(id, this.specs);
      if (this.reducedMotion) tl = filterReducedMotion(tl);
      this.resolved.set(id, tl);
    }
    return tl;
  }

  get timelineIds(): string[] { return [...this.specs.keys()]; }
  readonly hasTimeline = (id: string) => this.specs.has(id);

  /** True while any timeline, particle or board kick moves. */
  get active(): boolean {
    if (this.running.length > 0 || this.recoiling) return true;
    for (const m of this.burstMeshes) if (m.count > 0) return true;
    return false;
  }

  private instance(timeline: ResolvedPaperTimeline, o: PaperVfxPlayOptions): PaperVfxInstance {
    this.layer.updateWorldMatrix(true, false);   // fresh board matrix (it may be mid-recoil)
    const worldAnchors: Record<string, THREE.Vector3> = { ...derivePaperAnchors(this.host, o) };
    if (o.striker) {
      worldAnchors.foot = o.striker.root.getWorldPosition(new THREE.Vector3());
      worldAnchors.bow = releasePoint(o.striker);
      if (o.victim) worldAnchors.impact = impactPoint(o.victim);
    }
    for (const [k, v] of Object.entries(o.anchors ?? {})) worldAnchors[k] = v.clone();
    worldAnchors.caster ??= worldAnchors.bow; worldAnchors.bow ??= worldAnchors.caster;
    worldAnchors.target ??= worldAnchors.impact; worldAnchors.impact ??= worldAnchors.target;
    for (const k of Object.keys(worldAnchors)) if (!worldAnchors[k]) delete worldAnchors[k];
    for (const t of timeline.tracks) for (const name of [t.anchor, t.type === 'bolt' ? (t.to ?? 'impact') : undefined])
      if (name && !worldAnchors[name]) throw new Error(`Paper timeline "${timeline.id}" track "${t.id}" needs anchor "${name}"`);
    const anchors: Record<string, THREE.Vector3> = {};
    this.layerInverse.copy(this.layer.matrixWorld).invert();
    for (const name in worldAnchors) anchors[name] = worldAnchors[name].clone().applyMatrix4(this.layerInverse);
    return { timeline, anchors, worldAnchors, actor: o.actor, victim: o.victim, shared: { strike: !!o.striker } };
  }

  // The browser compiles the stance and camera maths lazily. Sample a single
  // wind-up in the selection's idle slice, off the board and off the clock.
  private primed = false;
  prepareStrike(id: string, striker: PaperPieceHandle, toSquare: number) {
    if (this.primed || this.reducedMotion || this.disposed || this.active || this.host.pixels) return;
    const timeline = this.timeline(id);
    if (timeline.beats.contact == null) return;
    this.env.lens.prepare();
    this.env.ink.prepare();
    const fromSquare = striker.square;
    const { run: plan } = this.plan(timeline,{striker,fromSquare,toSquare},new THREE.Group());
    plan.strike?.update((this.time - plan.events.contact)*1000 + 1);
    plan.resolve();
    this.primed = true;
  }

  private plan(timeline: ResolvedPaperTimeline, o: PaperVfxPlayOptions, rehearsal?: THREE.Group) {
    const id = timeline.id, inst = this.instance(timeline,o);

    const pace = o.pace ?? 1;
    const now = this.time, startedAt = now + (o.delayMs ?? 0) / 1000;
    // Shorten only the gathering time of a jab or chained bite. Contact still drives
    // the sound, hold, fall and next step from one clock.
    const rush = o.striker && !o.whole && !this.reducedMotion ? (id==='beast-maul-3' ? 78 : id==='beast-maul-2' ? 39 : id==='paper-lunge' ? 64 : 0) : 0;
    const zero = startedAt + (timelineLeadMs(timeline)-rush) * pace / 1000;
    const events: Record<string, number> = {};
    for (const [b, ms] of Object.entries(timeline.beats)) events[b] = zero + ms * pace / 1000;
    if (rush) events.leap = Math.max(startedAt, events.leap);
    const riding = !!o.rideMs && !!o.actor && events.impact != null && !this.reducedMotion;
    if (riding) events.impact = startedAt + o.rideMs! / 1000;
    // In a real shot spend some of the draw on the visible flight. Keep contact and landing at their beats.
    if (o.striker && id === 'paper-shot' && o.fromSquare != null && o.toSquare != null)
      events.release = events.contact - flightMs(o.fromSquare, o.toSquare, this.env.host.renderer.domElement) * pace / 1000;
    let resolve!: () => void;
    const finished = new Promise<void>((r) => { resolve = r; });
    const run: Running = {
      strike: o.striker && o.toSquare != null && o.fromSquare != null && events.contact != null
        ? this.host.pixels?.strike(id, o.striker, o.victim, events.release == null ? 0 : (events.contact - events.release) * 1000 / pace)
          ?? (this.reducedMotion ? undefined : new Strike(this.env, inst, o.striker, (events.contact - this.time) * 1000 / pace, o.fromSquare, o.toSquare, o.flank, rehearsal))
        : this.host.pixels?.dust(id, inst.anchors.victimFoot),
      inst, pace, riding, startedAt, events, firedBeats: new Set(), tracks: [], timedEnd: startedAt, done: false, resolve, onBeat: o.onBeat,
      frame: { inst, time: 0, u: 0, first: false, done: false, since: 0 },
    };
    // A held impact stops this clock too. A skipped move drops the beat with the plates.
    if (run.strike instanceof Strike && run.strike.clatterMs != null)
      events.clatter = events.contact + run.strike.clatterMs * pace / 1000;
    this.schedule(run);
    return { run, finished };
  }

  play(id: string, o: PaperVfxPlayOptions = {}): PaperVfxHandle {
    if (this.disposed) throw new Error('PaperVfx is disposed');
    const now = this.time;
    let timeline = this.timeline(id);
    // A walking power borrows the glide clock. It has no delayed cast, lens or board recoil.
    if (o.rideMs && o.actor && isPowerStep(id)) {
      const impact = o.rideMs / (o.pace ?? 1);
      timeline = { ...timeline, beats: { cast:0, impact }, tracks: [{ id:'stride', type:'shock', beat:'cast', toMs:impact }] };
    }
    const { run, finished } = this.plan(timeline,o);
    const { startedAt } = run;
    this.running.push(run);
    this.host.requestRender();
    return {
      timeline, finished,
      get done() { return run.done; },
      elapsedMs: () => (this.time - now) * 1000,
      beatDelayMs: (b) => (run.events[b] == null ? null : (run.events[b] - startedAt) * 1000),
      fire: (b) => { if (!run.done && run.events[b] == null) { run.events[b] = this.time; this.schedule(run); this.host.requestRender(); } },
      cancel: () => {
        if (run.done) return;
        this.finish(run, true);
        if (!this.running.length) { this.env.ink.start(); this.env.ink.finish(); this.env.lens.reset(); }
        this.host.requestRender();
      },
    };
  }

  private schedule(run: Running) {
    const tl = run.inst.timeline;
    run.tracks = tl.tracks.map((t, i) => {
      const prev = run.tracks[i]; if (prev && prev.t0 !== Infinity) return prev;
      if (run.riding && (t.id==='gather' || t.id==='gust' || t.id==='ribbon'))
        return { t0: run.startedAt, t1: run.events.impact, finished: false };
      const b = run.events[t.beat], w = trackWindowMs(t, tl);
      return b == null ? { t0: Infinity, t1: Infinity, finished: false } : { t0: b + w.fromMs * run.pace / 1000, t1: b + w.toMs * run.pace / 1000, finished: false };
    });
    run.timedEnd = Math.max(run.startedAt, ...run.tracks.filter((s) => s.t1 !== Infinity).map((s) => s.t1));
  }

  private acquire(tl: ResolvedPaperTimeline, t: ResolvedPaperTrack): PaperPrimitive {
    const key = `${tl.id}/${t.id}`, free = this.pools.get(key);
    const p = free?.pop();
    if (p) return p;
    const builder = this.builders[t.type];
    const impact = builder === PAPER_PRIMITIVES[t.type] && (tl.id === 'landing-dust' || tl.beats.contact != null);
    const frost = builder === PAPER_PRIMITIVES[t.type] && frostTimeline(tl.id) &&
      (t.type==='stack' || t.type==='bits' || t.type==='star' || t.type==='shock');
    const gift = builder === PAPER_PRIMITIVES[t.type] && tl.id === 'paladin-sacrifice' &&
      (t.type==='stack' || t.type==='bits' || t.type==='star' || t.type==='shock');
    const element = builder === PAPER_PRIMITIVES[t.type] && elementInk(tl.id,t.type);
    const build = element ? castElement : gift ? grace : frost ? frostCast : impact && tl.id === 'ogre-shove' && t.type === 'stack' ? skidMarks
      : impact && t.type === 'shock' ? drawWave
      : impact && (t.type === 'bits' || t.type === 'puffs') ? drawDebris : builder;
    const made = build(t, this.env);
    this.built.push(made);
    return made;
  }

  private finish(run: Running, cancelled: boolean) {
    if (run.done) return;
    run.done = true; run.strike?.end();
    const tl = run.inst.timeline;
    run.tracks.forEach((s, i) => {
      if (!s.prim) return;
      s.prim.release(cancelled);
      const key = `${tl.id}/${tl.tracks[i].id}`;
      if (!this.pools.has(key)) this.pools.set(key, []);
      this.pools.get(key)!.push(s.prim); s.prim = undefined;
    });
    const k = this.running.indexOf(run); if (k >= 0) this.running.splice(k, 1);
    run.resolve();
  }

  /** Advance by dt seconds. Returns true while anything moves (keep rendering), false at calm rest. */
  update(dt: number): boolean {
    if (this.disposed) return false;
    const wasActive = this.active;
    if (!wasActive) return false;
    dt = Math.min(Math.max(dt, 0), 0.1);
    this.time += dt;
    const time = this.time;
    // a reused snapshot: onBeat may play() or cancel while we walk (no allocation per frame)
    this.env.ink.start();
    this.env.lens.start();
    const runs = this.stepping; runs.length = 0;
    for (const run of this.running) runs.push(run);
    for (const run of runs) {
      if (run.done) continue;   // cancelled by an earlier run's onBeat
      for (const b in run.events) if (time >= run.events[b] && !run.firedBeats.has(b)) { run.firedBeats.add(b); run.onBeat?.(b); }
      if (run.done) continue;
      const tl = run.inst.timeline, frame = run.frame;
      let pending = false, waiting = false;
      const strike = run.strike;
      // Drawn arrows keep their static star in reduced motion. Painted sparks stop with the swing.
      if (strike && (!this.reducedMotion || 'busy' in strike)) {
        const age = (time - (run.events.contact ?? run.startedAt)) * 1000 / run.pace;
        strike.update(age);
        pending = 'cooling' in strike ? strike.cooling(age) : !!strike.busy;
      }
      for (let i = 0; i < tl.tracks.length; i++) {
        const s = run.tracks[i];
        const type = tl.tracks[i].type;
        if (run.strike?.draws(type) && this.builders[type] === PAPER_PRIMITIVES[type]) continue;
        if (s.t0 === Infinity) { waiting = true; continue; }
        if (s.finished) continue;
        if (time < s.t0) { pending = true; continue; }
        const first = !s.prim;
        if (first) s.prim = this.acquire(tl, tl.tracks[i]);
        frame.time = time; frame.first = first; frame.done = time >= s.t1;
        frame.u = s.t1 > s.t0 ? clamp((time - s.t0) / (s.t1 - s.t0)) : 1; frame.since = frame.done ? time - s.t1 : 0;
        s.prim!.update(frame);
        if (frame.done && !s.prim!.busy?.()) s.finished = true; else pending = true;
      }
      // an event beat that never comes: its tracks are skipped after the grace time
      if (!pending && (!waiting || time > run.timedEnd + EVENT_GRACE_MS / 1000)) this.finish(run, false);
    }
    runs.length = 0;
    if (this.reducedMotion) { this.env.ink.start(); this.env.lens.start(); }
    this.env.lens.finish();
    this.env.ink.finish();
    if (this.life) this.life.update(dt);
    if (this.recoiling) {
      this.kickX.step(dt); this.kickZ.step(dt);
      if (this.kickX.settled && this.kickZ.settled) { this.kickX.reset(); this.kickZ.reset(); this.recoiling = false; this.host.setBoardRecoil(0, 0); }
      else this.host.setBoardRecoil(this.kickX.x * RECOIL_GAIN * UNIT, this.kickZ.x * RECOIL_GAIN * UNIT);
    }
    this.host.requestRender();
    return this.active;
  }

  /** Cancel every timeline, kill particles, put the board and pieces at rest. Keeps the pools for reuse. */
  clear(): void {
    this.env.lens.reset();
    for (const run of [...this.running]) this.finish(run, true);
    for (const p of this.built) { p.release(true); p.reset?.(); }
    for (const m of this.burstMeshes) m.count = 0;
    this.life?.reset();
    this.env.ink.clear();
    this.kickX.reset(); this.kickZ.reset(); this.recoiling = false;
    this.host.setBoardRecoil(0, 0);
    this.host.requestRender();
  }

  /** clear(), then free every geometry, material and texture this runner made. */
  dispose(): void {
    if (this.disposed) return;
    this.clear();
    for (const p of this.built) p.dispose();
    this.built.length = 0; this.pools.clear(); this.burstMeshes.length = 0;
    if (this.life) { disposePaperObject(this.life.group, new Set([this.host.paper.map, this.host.paper.normalMap])); this.life = null; }
    this.env.lens.dispose();
    this.env.ink.dispose();
    this.puffTex?.dispose(); this.puffTex = null;
    this.layer.removeFromParent();
    this.disposed = true;
  }
}

// the spiral cut printed on a puff disc, in a warm taupe ink so the puffs read on cream stone tiles
function makePuffTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!; g.fillStyle = '#f1e8d6'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#8f7f66'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath();
  for (let a = 0; a <= 9.5; a += 0.2) { const r = ((0.07 + a * 0.062) / 0.9) * 64, x = 64 + 1.4 + Math.cos(a) * r, y = 64 - 3.5 + Math.sin(a) * r; if (a === 0) g.moveTo(x, y); else g.lineTo(x, y); }
  g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.offset.set(0.5, 0.5);
  return t;
}
