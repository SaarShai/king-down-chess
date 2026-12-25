// How a papercraft card dies, from the painted board's own curves (one source of truth, no new tuning):
// - a captured piece: crush, run through, thrown, bitten or cut, by its captor (fx-melee.mjs crushPose, impalePose,
//   thrownPose, bitePose and drawCut's split), sampled on a unit pose and read back as card lean, rock, offset, squash,
//   split and opacity;
// - the Paladin that leaves with its target: it falls back and fades (fx-fallen.mjs selfRemovalAt);
// - the mated King: he rocks back, falls faster and faster, slams, rebounds and rests flat (fx-fallen.mjs fallFraction).
//   His dust veil is whole round SWAP, where his card's art becomes his painted lying figure (FALLEN_FILES).
// Pure: no three, no DOM. AnimatedPaperPiece plays the frames; PapercraftView picks the mode and the beats.
// Times are ms since the contact (a capture) or since the fall starts (a King); the view scales them for the pace.
import { bitePose, crushPose, impalePose, thrownPose, type MeleePose } from '../painted/fx-melee.mjs';
import { DEMISE, FALL, FALLEN_FILES, IMPACT, SWAP, fallFraction, selfRemovalAt, veilAt } from '../painted/fx-fallen.mjs';
import { DEFAULT_CARD_LEAN, flatBack, flatForward } from './CardPose';
import type { PieceName } from './PaperCombat';
import { TILE_SIZE } from './types';

export type DefeatMode = 'crush' | 'impale' | 'thrown' | 'bite' | 'cut';
export const DEFEAT_MODES: readonly DefeatMode[] = ['crush', 'impale', 'thrown', 'bite', 'cut'];

/** The death each captor deals: a hammer or a ram crushes, a spear, lance or arrow runs through, the Ogre throws, the
 *  Beast bites, a blade or a spell cuts in two. */
export const DEFEAT_OF: Readonly<Record<PieceName, DefeatMode>> = {
  paladin: 'crush', rook: 'crush', guard: 'crush',
  pawn: 'impale', knight: 'impale', archer: 'impale',
  ogre: 'thrown',
  beast: 'bite',
  queen: 'cut', bishop: 'cut', king: 'cut', maester: 'cut',
};
export const defeatModeOf = (captor: PieceName): DefeatMode => DEFEAT_OF[captor] ?? 'impale';

/** How long each death runs from the contact (ms, normal pace): the painted board's afterglow lengths. */
export const DEFEAT_LIFE_MS: Readonly<Record<DefeatMode, number>> = { crush: 640, impale: 620, thrown: 600, bite: 560, cut: 600 };

/** World units per painted board px (AnimatedPaperPiece.UNITS_PER_BOARD_PX; kept here so this module stays pure). */
export const DEFEAT_UNITS = (4.3 * (TILE_SIZE / 4)) / 120;

/** A card's state on one frame of a death. */
export interface DefeatFrame {
  /** Lean (rad, + tips the top away from the camera) and rock (rad, + tips the top to -x), from the upright card. */
  lean: number; rock: number;
  /** Rotation above the planted hips (radians, positive toward screen right). */
  bend?: number;
  /** The foot's offset (world units): x, up, z (+ toward the camera). */
  x: number; y: number; z: number;
  /** Squash about the foot. */
  sx: number; sy: number;
  /** Cut: the upper half slides (x, y world units) and tilts (rad); the lower half settles (tilt, rad). */
  split: { x: number; y: number; tilt: number; lowTilt: number } | null;
  opacity: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOut = (t: number) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };
const unitPose = (): MeleePose => ({ foot: { x: 0, y: 0 }, rotation: 0, facing: 1 });
/** The painted fall's largest turn (impalePose: 1.42 rad from upright is a figure on the floor). */
const FLOOR_TURN = 1.42;
/** From upright to flat, back (away from the camera) and forward, for a card at the default lean (CardPose.ts). */
export const FLAT_BACK = flatBack(), FLAT_FORWARD = flatForward();

/**
 * The hinge brings the face parallel to the tile. The roll turns the head along the thrust in that plane.
 */
function fallAway(turn: number, dx: number, dz: number, lean: number): { lean: number; rock: number } {
  const f = clamp(Math.abs(turn) / FLOOR_TURN, 0, 1);
  const floor = dz > 0 ? -Math.PI / 2 : Math.PI / 2;
  return { lean: f * (floor - lean), rock: -f * Math.asin(clamp(dx, -1, 1)) };
}

/**
 * One frame of a capture death. since: ms from the contact; life: ms until the card must be gone; (dx, dz): the world
 * direction from the captor to the victim; lean: the card's upright lean (rad). The painted curves run on a unit pose in board px (x right, y down the
 * screen, which is +z on the board) and come back in world units.
 */
export function defeatFrame(mode: DefeatMode, since: number, life: number, dx: number, dz: number, lean = DEFAULT_CARD_LEAN): DefeatFrame {
  const len = Math.hypot(dx, dz), ux = len > 1e-6 ? dx / len : 0, uz = len > 1e-6 ? dz / len : 1, dir = { x: ux, y: uz };
  const U = DEFEAT_UNITS, base: DefeatFrame = { lean: 0, rock: 0, x: 0, y: 0, z: 0, sx: 1, sy: 1, split: null, opacity: 1 };
  const t = Math.max(0, since);
  if (mode === 'cut') {
    // drawCut: the two halves part along the slash, the upper one slides down it and tips, the lower one settles.
    // The slash runs down and forward (slashLine: 0.62 across for 1 down); the upper half leaves across it by the gap.
    const side = ux >= 0 ? 1 : -1, fall = clamp((t - 30) / (life * 0.75), 0, 1), slide = fall * fall, gap = 2 + 5 * easeOut(t / 90);
    const across = 0.62 / Math.hypot(0.62, 1), down = 1 / Math.hypot(0.62, 1);
    return { ...base, split: { x: side * (across * 36 * slide + down * gap) * U, y: (across * gap - down * 36 * slide) * U, tilt: -0.42 * slide * side, lowTilt: 0.1 * slide * side },
      opacity: 1 - clamp((t - life * 0.55) / (life * 0.44), 0, 1) };
  }
  let d;
  if (mode === 'crush') d = crushPose(unitPose(), t, life, dir);
  else if (mode === 'impale') d = impalePose(unitPose(), t, life, dir);
  else if (mode === 'thrown') d = thrownPose(unitPose(), t, life, dir);
  else d = bitePose(unitPose(), t, life, { x: -ux * 40, y: -uz * 40 }, { x: 0, y: 0 });   // the jaws: 40 px back toward the Beast
  const p = d.pose, ground = p.ground ?? p.foot;
  const out: DefeatFrame = { ...base, x: ground.x * U, z: ground.y * U, y: Math.max(0, ground.y - p.foot.y) * U, sx: p.sx ?? 1, sy: p.sy ?? 1, opacity: clamp(d.opacity, 0, 1) };
  if (mode === 'impale') Object.assign(out, fallAway(p.rotation, ux, uz, lean));
  else if (mode === 'bite') { out.x = p.foot.x * U; out.z = p.foot.y * U; out.y = 0; out.rock = -p.rotation; }   // the wag stays upright
  else out.rock = -p.rotation;                                                       // the crush's lurch, the throw's tumble
  return out;
}

/** The Paladin's exit over life ms: it falls back on the King's curve, then fades as the dust clears. */
export const SELF_REMOVAL_MS = DEMISE;
export function selfRemovalFrame(since: number, life = SELF_REMOVAL_MS, lean = DEFAULT_CARD_LEAN): { lean: number; opacity: number } {
  const s = selfRemovalAt(Math.max(0, since), 0, life);
  return { lean: (Math.PI / 2 - lean) * fallFraction(s.fall), opacity: clamp(s.opacity, 0, 1) };
}

// ---------------------------------------------------------------------------------------------------------------
// the mated King
// ---------------------------------------------------------------------------------------------------------------
export type KingDesign = keyof typeof FALLEN_FILES;
export const FALLEN_DESIGNS = Object.keys(FALLEN_FILES) as KingDesign[];
/** His painted lying figure (two 360×240 cells: the Light army above, the Dark below; head left, feet at 340, 120). */
export const fallenArtOf = (design: string): string | null => (FALLEN_FILES as Record<string, string>)[design.toLowerCase()] ?? null;
export const FALLEN_CELL = { w: 360, h: 240 } as const;

/** The fall's beats (ms from its start, normal pace). The Mud King is heavy clay: his fall runs 15 % slower. */
export interface KingFallPlan { stretch: number; impactMs: number; swapMs: number; restMs: number; demiseMs: number }
export function kingFallPlan(design: string): KingFallPlan {
  const k = design.toLowerCase() === 'mud' ? 1.15 : 1;
  return { stretch: k, impactMs: Math.round(IMPACT * k), swapMs: Math.round(SWAP * k), restMs: Math.round(FALL * k), demiseMs: Math.round(DEMISE * k) };
}
/** How far over he is (0 upright, 1 flat; a little below 0 as he rocks back) and how thick his dust veil is, at ms. */
export function kingFallAt(plan: KingFallPlan, ms: number): { fall: number; veil: number; swapped: boolean; landed: boolean } {
  const m = ms / plan.stretch;
  return { fall: fallFraction(m), veil: veilAt(m, 0.5, 0.5), swapped: m >= SWAP, landed: m >= IMPACT };
}

/** The King's own flourish as he dies (a PaperVfx track set on the land beat), by design. */
export const KING_FLOURISH: Readonly<Record<KingDesign, string>> = {
  spirit: 'his glow leaves the body and rises', shadow: 'dark motes drift up', frost: 'ice shards scatter',
  flame: 'embers rise from the scorch', mud: 'clods and leaves fall and the dust settles', stratus: 'his cloud rolls out along the floor',
};

/** The first frames of a painted fall need the direction of the blow. Keep the feet on the square
 * until the shoulders give, then carry the painting away from the advancing attacker. */
export interface Blow {
  x: number; z: number; mode: DefeatMode; force: number; flank?: number;
  /** A shot. True allows carry onto a free tile, false pins the paper in place. */
  arrow?: boolean;
  /** A diving spear or swinging hammer can send the crushed card sideways. */
  swing?: boolean;
  /** There is no stone beyond the last rank for a sliding landing. */
  endRank?: boolean;
}

/** These attacks finish in loose shards. The remaining falls hold their painted last frame. */
export const breaksApart = (hit?: Blow): boolean => hit?.mode==='cut' || !!hit?.swing || hit?.arrow != null;

/** Signed space for a fall on screen. A free diagonal wins, a crowded file gets a shorter recoil.
 * Read the position once on approach, before a capture removes the card or advances the attacker. */
export function fallSpace(board: ArrayLike<number>, target: number, flipped: boolean, dir: { x: number; z: number }, swing = false): number {
  const sign = flipped ? -1 : 1, x = target & 7, y = target >> 3;
  const forward = -sign * Math.sign(dir.z);
  const room = (side: number) => {
    const file = x + sign * side;
    if (file < 0 || file > 7) return 0;
    const row = y + forward;
    const across = !board[8 * y + file];
    const clear = row >= 0 && row <= 7 && !board[8 * row + file];
    return (across ? 0.55 : 0.15) + (clear ? 0.45 : 0);
  };
  // At the rim the hammer comes from the open side. Fold there instead
  // of throwing the card back behind its attacker. A dive follows its file.
  if (swing && !dir.x && (x===0 || x===7)) return sign * (x===0 ? -.15 : .15);
  if (Math.abs(dir.x) > 0.51 || swing && dir.x) {
    const side = Math.sign(dir.x);
    return side * Math.max(0.18, room(side));
  }
  const left = room(-1), right = room(1);
  if (swing) {
    // For a vertical hammer blow the Paladin winds up on the opposite
    // side of the fall. Prefer a free shoulder and a full square inside the rim.
    const windUp = (side: number) => {
      const file = x + sign*side, row = y - forward;
      return (board[8*row+file] ? 0 : .49) + (file>0 && file<7 ? .28 : 0);
    };
    return left+windUp(1) > right+windUp(-1) ? -left : right;
  }
  return left > right ? -left : right;
}

export function recoilFrame(blow: Blow, elapsed: number): DefeatFrame {
  const { x, z, mode, force } = blow;
  const t = clamp(elapsed, 0, 1), flank = blow.flank ?? (x < 0 ? -1 : 1), side = Math.sign(flank);
  const heavy = mode === 'crush', bitten = mode === 'bite', tossed = mode === 'thrown', cut = mode === 'cut';
  const settle = clamp((t - 0.47) / 0.47, 0, 1);
  // The blade stops against the waist. Bend the two panels towards each other,
  // hold the planted boots, then uncoil into the flight as the panels part.
  const brace = cut ? 1 - easeOut((t - .045) / .159) : 0;
  const winded = !cut && breaksApart(blow) ? 1 - easeOut((t-.033)/.153) : 0;
  const jolt = (0.65 + 0.35 * easeOut(t / 0.16) - .412*brace) * (1 - settle * settle * (3 - 2 * settle));
  const shot = blow.arrow != null;
  // The body takes the impulse in three stages. The shoulders snap back on
  // contact, the boot rocks over its outside edge, then the floor lets go.
  const plant = shot ? .226 : blow.swing ? .174 : heavy ? .158 : tossed ? .115 : .13;
  const release = easeOut((t-(shot ? .096 : .066))/(.125+plant*.40));
  // A released arrow catches up in the air. Its landing keeps the same beat
  // whether a collapse sheet is ready or the standing pose takes the blow.
  const landing = shot ? .68 : .745;
  const carry = cut ? easeOut((t-.156)/.65) : easeOut((t-plant)/(landing-plant));
  const size = Math.min(1.42, force);
  const reach = tossed ? .63 : bitten ? .14-.32*carry : cut ? .52 : blow.arrow ? .99 : blow.swing ? .54 : .35;
  const drift = TILE_SIZE * size * carry * reach;
  const slip = flank * Math.abs(z) ** 3 * (cut ? .57 : tossed ? .48 : bitten ? .06 : blow.swing ? .58 : .19);
  // Follow the weapon past the shoulder only when both the adjacent tile
  // and its diagonal are open. Otherwise the defender folds in place.
  const clear = blow.swing && Math.abs(flank) > .6 ? 1 : 0;
  const fling = clear * side * (.51 + .08*Math.abs(x));
  const lift = tossed ? .54 : blow.arrow ? .35 : blow.swing ? (heavy ? .19 : .29) + .11*clear : cut ? .22 : heavy ? 0 : .09;
  // At a rim or an occupied square, fold in place. Only the Beast can pull the card back in.
  const space = Math.min(1, Math.abs(flank) * 1.4);
  const room = cut ? space * space : space;
  const roll = side * (cut ? .67*(.19 + .81*room) : (tossed ? .65 : bitten ? .64 : .54)*(.38 + .62*room));
  // Keep the split open until the panels turn into fragments at the floor beat.
  const rip = cut ? easeOut((t - .14) / .24) : 0;
  const crumble = cut ? clamp((t - .53) / .23, 0, 1) : breaksApart(blow) ? easeOut((t-.55)/.26) : 0;
  const tip = (shot ? .56 : blow.swing ? (heavy ? .37 : .51) : tossed ? .46 : heavy ? .36 : .35)*(.46+.54*room);
  const twist = (.68+.32*easeOut(t/.092))*(1-easeOut((t-.108)/.31));
  const bend = cut ? 0 : side*tip*twist*Math.min(1.16,size);
  const back = blow.endRank && drift>0 ? Math.min(drift,TILE_SIZE*.09) : drift;
  return {
    x: x*drift*(drift < 0 ? 1 : room) + TILE_SIZE*carry*(slip+fling),
    y: TILE_SIZE*lift*(blow.endRank ? 2.4 : 4)*carry*(1-carry), z: z*back,
    bend, lean: -z*jolt*.18*(cut ? 1 : .36+.64*release),
    rock: -roll*jolt*size*(cut ? 1 : .085+release*(shot ? 1.08 : .95)) - (tossed ? side * carry * .69 * room : 0),
    sx: 1 + (heavy ? (blow.swing ? .074 : .22)*(1-.84*carry) : cut ? .04 : -.05) * jolt,
    sy: 1 + (heavy ? -(blow.swing ? .197 : .39)*(1-.92*carry) : bitten ? -.14 : .06) * jolt - .176*brace - (heavy ? .04 : .15)*winded,
    opacity: 1 - crumble*crumble, split: rip || brace ? {
      x: side * TILE_SIZE * ((.157 + .21*crumble) * rip * room + .087*brace), y: TILE_SIZE * (.072*rip-.024*brace),
      tilt: side*(.54*brace-.2*rip), lowTilt: side*(.084*rip-.17*brace),
    } : null,
  };
}
