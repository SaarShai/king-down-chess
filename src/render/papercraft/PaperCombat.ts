// Combat choreography for the papercraft board: pure data and planners, no scene. PapercraftView reads them to play a
// move (Stage 2.5); the tests read them to pin each piece's feel.
// - PIECE_CHOREOGRAPHY: how each of the 12 King Down pieces travels and strikes (leap arc, stride, stop-short, strike
//   VFX timeline, landing dust, the board's recoil, the hit-stop and the camera thump on contact).
// - beastComboChoreography(): the Beast chain's tiers, more drama on each victim.
// - planMoveBeatSheet(): the ordered steps of one move (castle, swap, quake pushes, ogre shove, archer shot, beast chain,
//   melee capture, guard drop, promotion, paladin sacrifice, quiet move), each with timed beats at normal pace.
// - planCheckmateBow(): the defeated king's bow and fall.
// Times are ms at normal pace; the view scales them (fast pace) and drops them (pace off, reduced motion).
import { A, B, G, K, L, M, N, O, P, Q, R, S, colorOf, typeOf, type Move, type PieceType, type Position } from '../../rules/engine';
import { facingOf } from '../painted/character-runtime.mjs';
import { DEFAULT_CARD_LEAN, flatBack } from './CardPose';
import { squareToWorld } from './types';
import { FEEL_PORT } from './feel-mix';

export type PieceName = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn' | 'archer' | 'beast' | 'paladin' | 'ogre' | 'maester' | 'guard';

/** Read one likely target per idle slice, well before a tap can need the mask.
 * No rendering, and no work once selection changes. Picking itself stays synchronous. */
export function warmCaptureMasks(squares: readonly number[], find: (sq: number) => { prepareMask(): unknown; prepareRecoil?(): void } | undefined, valid: () => boolean,
                                 prepare?: (sq: number) => void) {
  if (!squares.length || !globalThis.requestIdleCallback) return;
  let index = 0;
  const next = () => {
    if (!valid()) return;
    const square = squares[index++];
    const target = find(square);
    target?.prepareMask();
    target?.prepareRecoil?.();
    prepare?.(square);
    if (index < squares.length) requestIdleCallback(next);
  };
  requestIdleCallback(next);
}

/** Reuse a selected view only for an exact repeat. The same army can have
 * different marks, spent powers or an unfinished chain on the same ply. */
export function sameLineup(a: Position | null, b: Position): boolean {
  if (!a || a.turn!==b.turn || a.ply!==b.ply || !a.board.every((code,i)=>code===b.board[i])) return false;
  const {board: _a, ...first} = a, {board: _b, ...second} = b;
  return JSON.stringify(first) === JSON.stringify(second);
}

/** A plain capture's beats depend only on the attacker, endpoints and board
 * orientation. Keep one selection. Always plan compound moves on their own. */
export class CapturePlans {
  private readonly plans = new Map<number, { move: Move; sheet: MoveBeatSheet }>();
  private code = 0;
  private flipped = false;
  private from = -1;

  prepare(before: Position, from: number, target: number, flipped: boolean, kings: readonly [string,string]) {
    const code = before.board[from];
    if (!code || typeOf(code) === K) return;
    if (this.from !== from || this.code !== code || this.flipped !== flipped) {
      this.plans.clear();
      this.from = from; this.code = code; this.flipped = flipped;
    }
    if (this.plans.has(target)) return;
    const move = { from, to: typeOf(code) === A ? from : target, captures:[target] };
    this.plans.set(target,{ move, sheet: planMoveBeatSheet(before,move,flipped,kings) });
  }

  read(before: Position, move: Move, flipped: boolean) {
    if (this.from !== move.from || this.code !== before.board[move.from] || this.flipped !== flipped ||
        move.captures.length !== 1 || Object.keys(move).length !== 3) return;
    const plan = this.plans.get(move.captures[0]);
    return plan?.move.to === move.to ? plan.sheet : undefined;
  }
}
export const PIECE_NAMES: readonly PieceName[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn', 'archer', 'beast', 'paladin', 'ogre', 'maester', 'guard'];

/** Paper VFX timelines a strike can play. The two fallbacks (paper-lunge, paper-shot) ship in DEFAULT_PAPER_TIMELINES. */
export type StrikeVfx = 'paper-shot' | 'paper-lunge' | 'ogre-slam' | 'paladin-lance' | 'queen-sweep' | 'knight-impact' | 'rook-ram'
  | 'bishop-arc' | 'guard-bash' | 'maester-chime' | 'king-strike' | BeastMaulVfx;
/** The Beast chain's strike timelines, tier 1 to 3 (PaperVfx PAPER_JUICE_TIMELINES; lunge skins). */
export type BeastMaulVfx = 'beast-maul' | 'beast-maul-2' | 'beast-maul-3';

export interface PieceChoreography {
  /** Leap arc height at mid-flight, in TILE_SIZE units (0 = a walk on the board). */
  hopRatio: number;
  /** Walk speed against the standard stride (above 1 is quicker). */
  strideScale: number;
  /** A melee striker stops this far (TILE_SIZE units) before its victim's square to strike. */
  stopShortRatio: number;
  strikeVfx: StrikeVfx;
  /** Landing throws a ring of paper puffs. */
  landingDust: boolean;
  /** The board's recoil kick on contact (world units). */
  recoilKick: number;
  /** Strikes from its own square (the archer). */
  ranged?: boolean;
  /** The held impact frame on contact (ms, PaperBoardScene.triggerHitStop; 0 = none). */
  hitStopMs: number;
  /** The camera thump on contact (PaperBoardScene.kickCamera strength, 0..1.5). */
  cameraThump: number;
  /** Its own leap time (ms; default TIMING.leap). */
  leapMs?: number;
  /** Its own step onto the taken square after a strike (ms; default the travel x TIMING.settleHop). */
  stepInMs?: number;
  /** Its own follow-through after contact (ms, before the held frame; default the rest of its attack bank). */
  followMs?: number;
  /** The strength of its landing settle (AnimatedPaperPiece.triggerLandingSettle; default 1). */
  settleStrength?: number;
  /** Subtle walk arc height (TILE_SIZE units) for a non-leaping walker. */
  walkHop?: number;
}

const { knight: KN, archer: AR, ogre: OG, paladin: PA } = FEEL_PORT;

export const PIECE_CHOREOGRAPHY: Readonly<Record<PieceName, Readonly<PieceChoreography>>> = {
  king:    { hopRatio: 0,    strideScale: 0.9,  stopShortRatio: 0.95, strikeVfx: 'king-strike',   landingDust: false, recoilKick: 0.06, hitStopMs: FEEL_PORT.king.hitStopMs, cameraThump: 0.9 },
  queen:   { hopRatio: 0,    strideScale: 1.15, stopShortRatio: 0.95, strikeVfx: 'queen-sweep',   landingDust: false, recoilKick: 0.07, hitStopMs: 60, cameraThump: 0.55 },
  rook:    { hopRatio: 0,    strideScale: 1.05, stopShortRatio: 0.95, strikeVfx: 'rook-ram',      landingDust: false, recoilKick: 0.12, hitStopMs: 60, cameraThump: 0.6, walkHop: FEEL_PORT.rookWalkHop },
  bishop:  { hopRatio: 0,    strideScale: 1.05, stopShortRatio: 0.95, strikeVfx: 'bishop-arc',    landingDust: false, recoilKick: 0.05, hitStopMs: 40, cameraThump: 0.3 },
  knight:  { hopRatio: KN.hopRatio, strideScale: 1, stopShortRatio: 0.95, strikeVfx: 'knight-impact', landingDust: true, recoilKick: 0.08, hitStopMs: KN.hitStopMs, cameraThump: KN.cameraThump,
    stepInMs: KN.stepInMs, followMs: KN.followMs, settleStrength: KN.settleStrength },
  pawn:    { hopRatio: 0,    strideScale: 0.85, stopShortRatio: 0.95, strikeVfx: 'paper-lunge',   landingDust: false, recoilKick: 0.03, hitStopMs: 0,  cameraThump: 0.15 },
  // Lower the bow during the collapse, still facing the falling figure.
  archer:  { hopRatio: 0,    strideScale: 0.95, stopShortRatio: 0,    strikeVfx: 'paper-shot',    landingDust: false, recoilKick: 0.02, hitStopMs: AR.hitStopMs, cameraThump: AR.cameraThump, ranged: true, followMs: 392 },
  beast:   { hopRatio: 0.48, strideScale: 1.2,  stopShortRatio: 0.9,  strikeVfx: 'beast-maul',    landingDust: true,  recoilKick: 0.07, hitStopMs: 55, cameraThump: 0.55 },
  paladin: { hopRatio: PA.hopRatio, strideScale: 1, stopShortRatio: 0.95, strikeVfx: 'paladin-lance', landingDust: true, recoilKick: 0.1, hitStopMs: PA.hitStopMs, cameraThump: PA.cameraThump,
    leapMs: PA.leapMs, followMs: PA.followMs },
  ogre:    { hopRatio: 0,    strideScale: 0.75, stopShortRatio: 0.85, strikeVfx: 'ogre-slam',     landingDust: true,  recoilKick: 0.18, hitStopMs: OG.hitStopMs, cameraThump: OG.cameraThump,
    stepInMs: OG.stepInMs, followMs: OG.followMs, settleStrength: OG.settleStrength },
  maester: { hopRatio: 0,    strideScale: 0.9,  stopShortRatio: 0.95, strikeVfx: 'maester-chime', landingDust: false, recoilKick: 0.03, hitStopMs: 35, cameraThump: 0.25 },
  guard:   { hopRatio: 0,    strideScale: 0.9,  stopShortRatio: 0.95, strikeVfx: 'guard-bash',    landingDust: true,  recoilKick: 0.06, hitStopMs: 50, cameraThump: 0.45 },
};

export interface BeastCombo {
  vfx: BeastMaulVfx;
  hitStopMs: number;
  cameraThump: number;
  /** Scales the board recoil and the victim's knock-back on this hit. */
  recoilScale: 1.0 | 1.3 | 1.65;
}
const BEAST_COMBO: readonly BeastCombo[] = ([['beast-maul', 1.0], ['beast-maul-2', 1.3], ['beast-maul-3', 1.65]] as const).map(([vfx, recoilScale], i) =>
  ({ vfx, hitStopMs: FEEL_PORT.beast.hitStopMs[i], cameraThump: FEEL_PORT.beast.cameraThump[i], recoilScale }));
/** The Beast chain's tier for its comboIndex-th victim (0 = the first); index 2 and up stay at the peak tier. */
export function beastComboChoreography(comboIndex: number): BeastCombo {
  const i = Number.isFinite(comboIndex) ? Math.min(2, Math.max(0, Math.floor(comboIndex))) : 0;
  return { ...BEAST_COMBO[i] };
}

const NAME_OF: Partial<Record<PieceType, PieceName>> = { [K]: 'king', [Q]: 'queen', [R]: 'rook', [B]: 'bishop', [N]: 'knight', [P]: 'pawn', [A]: 'archer', [S]: 'beast', [L]: 'paladin', [O]: 'ogre', [M]: 'maester', [G]: 'guard' };
/** The choreography name of a piece type or code; a type with no art (catapult, reaver, a designed piece) moves as a pawn. */
export const pieceNameOf = (value: number): PieceName => NAME_OF[typeOf(value)] ?? 'pawn';

/**
 * The strike timeline to play: the piece's own if the runner has it, else the shipped fallback (paper-shot for a ranged
 * piece, paper-lunge for the rest). `available` is a list of ids (PaperVfx.timelineIds) or a test.
 */
export function resolveStrikeVfx(piece: PieceName, available: Iterable<string> | ((id: string) => boolean)): string {
  const has = typeof available === 'function' ? available : ((ids: Set<string>) => (id: string) => ids.has(id))(new Set(available));
  const own = PIECE_CHOREOGRAPHY[piece].strikeVfx, fallback = PIECE_CHOREOGRAPHY[piece].ranged ? 'paper-shot' : 'paper-lunge';
  return has(own) ? own : fallback;
}

// ---------------------------------------------------------------------------------------------------------------
// beat sheets
// ---------------------------------------------------------------------------------------------------------------
/** Normal-pace timings (ms), the values PapercraftView plays. */
export const TIMING = {
  turn: 260, leap: 560, walkBase: 260, walkPerSquare: 260, walkMin: 320, walkMax: FEEL_PORT.walkMaxMs,
  castle: 620, swap: 620, push: 360, pushStagger: 70, shoveSlide: FEEL_PORT.ogre.slideMs, chainGlide: FEEL_PORT.beast.glideMs,
  windUp: 300, recover: 220, fall: 700, dust: 380, settleHop: 0.6,
  drop: 520, promoteFold: 160, promoteSwap: 120, promotePop: 300, starBurst: 600,
  sacrificeFlash: FEEL_PORT.paladin.sacFlashMs, sacrificeFold: 420, burst: 650,
} as const;
/** Swap arcs (TILE_SIZE units): the mover rides the high arc, the other the low one, bowed to opposite sides. */
export const SWAP_ARC = { high: 0.7, low: 0.35, bow: 0.18 } as const;
const PROMOTE_GOLD = ['#f2c14e', '#ffe7a3', '#b8862b'] as const;
const SACRIFICE_FLASH = ['#e6b24c', '#a3242a'] as const;

export type BeatName = 'turn' | 'travel' | 'leap' | 'land' | 'dust' | 'wind-up' | 'shot' | 'strike' | 'contact' | 'fall' | 'slide' | 'recoil'
  | 'recover' | 'step-in' | 'pivot' | 'turn-back' | 'rise' | 'fold' | 'art-swap' | 'pop' | 'star-burst' | 'flash' | 'fold-away' | 'burst';

export interface Beat {
  name: BeatName;
  /** ms from the start of the sheet. */
  atMs: number;
  durMs: number;
  /** The square the beat acts on (a victim, a landing, the drop). */
  square?: number;
  /** World direction (x, z) the beat faces or pushes. */
  dir?: { x: number; z: number };
  /** Leap arc height (TILE_SIZE units). */
  hop?: number;
  /** Stop this far short of `square` (TILE_SIZE units). */
  stopShort?: number;
  vfx?: StrikeVfx;
  recoil?: number;
  colors?: readonly string[];
  /** The other card in the beat (the castling rook, the swapped piece, a pushed or shoved piece). */
  piece?: PieceName;
  /** A contact beat's held impact frame (ms) and camera thump strength (PieceChoreography; the Beast chain by tier). */
  hitStopMs?: number;
  thump?: number;
}

interface StepBase { atMs: number; durMs: number; beats: Beat[] }
interface Glide { from: number; to: number; hop: number; bow: number }
export type BeatStep = StepBase & (
  | { kind: 'castle'; king: Glide; rook: Glide }
  | { kind: 'swap'; mover: Glide; other: Glide }
  | { kind: 'pushes'; slides: { from: number; to: number; delayMs: number }[] }
  | { kind: 'shove'; from: number; victim: { from: number; to: number }; vfx: StrikeVfx; recoil: number; advance: boolean }
  | { kind: 'ranged-capture'; from: number; victim: number; vfx: StrikeVfx }
  | { kind: 'multi-capture'; from: number; victims: number[]; to: number; vfx: StrikeVfx }
  | { kind: 'melee-capture'; from: number; victim: number; to: number; vfx: StrikeVfx; stopShort: number; hop: number }
  | { kind: 'drop'; square: number; piece: PieceName }
  | { kind: 'promote'; square: number; from: PieceName; to: PieceName; folds: 3; colors: readonly string[] }
  | { kind: 'sacrifice'; square: number; colors: readonly string[] }
  | { kind: 'power-burst'; square: number }
  | { kind: 'quiet-move'; from: number; to: number; hop: number; landingDust: boolean }
);
export type BeatStepKind = BeatStep['kind'];

export interface MoveBeatSheet {
  /** The move's main step (the first step that is not a castle rook or a push). */
  kind: BeatStepKind;
  piece: PieceName;
  /** The runtime character (king-<design> for a king). */
  character: string;
  army: 'white' | 'black';
  /** The mover's first facing (toward its first victim, the shoved piece, or its target). */
  facing: string;
  /** A king power or card plays its elemental burst at the end. */
  burst: boolean;
  steps: BeatStep[];
  totalMs: number;
}

const cheb = (a: number, b: number) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
const dist = (a: number, b: number) => Math.hypot((a & 7) - (b & 7), (a >> 3) - (b >> 3));
function dirOf(from: number, to: number, flipped: boolean): { x: number; z: number } {
  const a = squareToWorld(from, flipped), b = squareToWorld(to, flipped), d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
}
/** The facing from one square toward another as the viewer sees the board (as PapercraftView.facingFor). */
export function facingFor(from: number, to: number, flipped: boolean): string {
  const a = squareToWorld(from, flipped), b = squareToWorld(to, flipped);
  return facingOf(b.x - a.x, b.z - a.z);
}
/** ms of a travel: a leap for a jumper, else a walk at the piece's stride (PapercraftView.travel). */
export function travelMs(piece: PieceName, from: number, to: number): number {
  const c = PIECE_CHOREOGRAPHY[piece];
  const ms = c.hopRatio > 0 ? c.leapMs ?? TIMING.leap : (TIMING.walkBase + TIMING.walkPerSquare * dist(from, to)) / c.strideScale;
  return Math.min(TIMING.walkMax, Math.max(TIMING.walkMin, ms));
}

/** Builds one step's beats on a running clock. */
class Clock {
  t: number;
  beats: Beat[] = [];
  constructor(start: number) { this.t = start; }
  /** A beat that holds the clock for its length. */
  add(name: BeatName, durMs: number, extra: Omit<Beat, 'name' | 'atMs' | 'durMs'> = {}): Beat { const b = { name, atMs: this.t, durMs, ...extra }; this.beats.push(b); this.t += durMs; return b; }
  /** A beat beside the clock (it does not hold the sequence). */
  side(name: BeatName, durMs: number, extra: Omit<Beat, 'name' | 'atMs' | 'durMs'> = {}, atMs = this.t): Beat { const b = { name, atMs, durMs, ...extra }; this.beats.push(b); return b; }
  get end(): number { return Math.max(this.t, ...this.beats.map(b => b.atMs + b.durMs)); }
}

/**
 * Plan one move as an ordered list of steps with timed beats. Pure: it reads only the position before the move.
 * A Paladin's exit is `move.selfRemove` (engine.ts); `power: 'sacrifice'` is the pawn that becomes a lost piece on its
 * square, a promotion in place.
 */
export function planMoveBeatSheet(before: Position, move: Move, flipped: boolean, kings: readonly [string, string]): MoveBeatSheet {
  const steps: BeatStep[] = [];
  let t = 0;
  const push = (s: BeatStep) => { steps.push(s); t = s.atMs + s.durMs; };
  const value = before.board[move.from] ?? 0;
  const color = value ? colorOf(value) : before.turn;
  const piece = move.drop !== undefined && !value ? pieceNameOf(move.drop) : pieceNameOf(value);
  const c = PIECE_CHOREOGRAPHY[piece];
  const character = piece === 'king' ? `king-${kings[color]}` : piece;
  const firstTarget = move.captures[0] ?? move.shove?.from ?? move.to;
  const facing = facingFor(move.from, firstTarget, flipped);
  const sheet = (): MoveBeatSheet => {
    const main = steps.find(s => s.kind !== 'pushes') ?? steps[0];
    return { kind: main?.kind ?? 'power-burst', piece, character, army: color ? 'black' : 'white', facing, burst: !!move.power, steps, totalMs: Math.max(0, ...steps.map(s => s.atMs + s.durMs)) };
  };

  // A piece enters from beside the board (a waiting guard, a Salvation's piece, a Spawn's pawn): it rises with a puff.
  if (move.drop !== undefined) {
    for (const square of [move.to, ...(move.drop2 != null ? [move.drop2] : [])]) {
      const k = new Clock(t);
      k.add('rise', TIMING.drop, { square });
      k.side('dust', TIMING.dust, { square }, k.t - 120);
      push({ kind: 'drop', square, piece: pieceNameOf(move.drop), atMs: k.beats[0].atMs, durMs: k.end - k.beats[0].atMs, beats: k.beats });
    }
    return sheet();
  }

  // A transform on its square (power Sacrifice, Morph): a promotion in place, nothing travels.
  if (move.from === move.to && move.promo && !move.captures.length) {
    push(promoteStep(t, move.to, piece, pieceNameOf(move.promo)));
    return sheet();
  }
  // A power that changes no square (Freeze, Ice Wall, a Firewall mark, a card on the king): its burst only.
  if (move.from === move.to && !move.captures.length && !move.pushes?.length && !move.shove) {
    push({ kind: 'power-burst', square: move.to, atMs: t, durMs: TIMING.burst, beats: [{ name: 'burst', atMs: t, durMs: TIMING.burst, square: move.to }] });
    return sheet();
  }

  // Castling: the king and the rook glide at once.
  if (move.castle) {
    const king: Glide = { from: move.from, to: move.to, hop: 0, bow: 0 }, rook: Glide = { from: move.castle.from, to: move.castle.to, hop: 0, bow: 0 };
    push({ kind: 'castle', king, rook, atMs: t, durMs: TIMING.castle, beats: [
      { name: 'travel', atMs: t, durMs: TIMING.castle, square: move.to, dir: dirOf(move.from, move.to, flipped) },
      { name: 'slide', atMs: t, durMs: TIMING.castle, square: move.castle.to, dir: dirOf(move.castle.from, move.castle.to, flipped), piece: 'rook' },
    ] });
    return sheet();
  }

  // Maester swap (and Skylift, Firewall B, Morph S): two arcs at different heights, bowed apart, so the cards never clip.
  if (move.swap) {
    const other = pieceNameOf(before.board[move.to] ?? 0);
    const mover: Glide = { from: move.from, to: move.to, hop: SWAP_ARC.high, bow: SWAP_ARC.bow };
    const back: Glide = { from: move.to, to: move.from, hop: SWAP_ARC.low, bow: -SWAP_ARC.bow };
    push({ kind: 'swap', mover, other: back, atMs: t, durMs: TIMING.swap, beats: [
      { name: 'leap', atMs: t, durMs: TIMING.swap, square: move.to, hop: SWAP_ARC.high, dir: dirOf(move.from, move.to, flipped) },
      { name: 'leap', atMs: t, durMs: TIMING.swap, square: move.from, hop: SWAP_ARC.low, dir: dirOf(move.to, move.from, flipped), piece: other },
    ] });
    return sheet();
  }

  // Earth Quake: each pushed piece slides one square, the nearest first.
  if (move.pushes?.length) {
    const order = [...move.pushes].sort((a, b) => dist(move.from, a.from) - dist(move.from, b.from));
    const slides = order.map((p, i) => ({ from: p.from, to: p.to, delayMs: i * TIMING.pushStagger }));
    const beats: Beat[] = slides.map(s => ({ name: 'slide', atMs: t + s.delayMs, durMs: TIMING.push, square: s.to, dir: dirOf(s.from, s.to, flipped), piece: pieceNameOf(before.board[s.from] ?? 0) }));
    const durMs = TIMING.push + (slides.length - 1) * TIMING.pushStagger;
    // the quake's square bursts while the pushes play
    beats.unshift({ name: 'burst', atMs: t, durMs, square: move.from });
    steps.push({ kind: 'pushes', slides, atMs: t, durMs, beats });
    if (move.from === move.to && !move.captures.length && !move.shove) { t += durMs; return sheet(); }
  }

  if (move.shove) {
    // Ogre: a heavy approach, the slam, the victim slides away in dust; under 'push' the ogre then steps into the gap.
    const k = new Clock(t), victim = move.shove;
    const d = dirOf(move.from, victim.from, flipped);
    k.add('turn', TIMING.turn, { dir: d });
    if (cheb(move.from, victim.from) > 1) k.add('travel', travelMs(piece, move.from, victim.from), { square: victim.from, stopShort: c.stopShortRatio, dir: d });
    k.add('wind-up', TIMING.windUp, { square: victim.from, vfx: c.strikeVfx });
    k.add('contact', 0, { square: victim.from, vfx: c.strikeVfx, recoil: c.recoilKick, dir: d, hitStopMs: c.hitStopMs, thump: c.cameraThump });
    k.side('recoil', 200, { recoil: c.recoilKick, dir: d });
    k.add('slide', TIMING.shoveSlide, { square: victim.to, dir: dirOf(victim.from, victim.to, flipped), piece: pieceNameOf(before.board[victim.from] ?? 0) });
    k.side('dust', TIMING.dust, { square: victim.to }, k.t - 80);
    const advance = move.to !== move.from;
    if (advance) k.add('step-in', travelMs(piece, move.from, move.to), { square: move.to, dir: dirOf(move.from, move.to, flipped) });
    k.add('turn-back', TIMING.turn);
    push({ kind: 'shove', from: move.from, victim: { ...victim }, vfx: c.strikeVfx, recoil: c.recoilKick, advance, atMs: t, durMs: k.end - t, beats: k.beats });
  } else if (move.captures.length) {
    // A Control shot borrows the Archer's action. The real mover stays on its own square.
    if (move.from === move.to && (c.ranged || (move.power==='control' && move.captures.length===1))) push(rangedStep(t, move, 'archer', flipped));
    else if (move.captures.length > 1) push(chainStep(t, move, piece, flipped));
    else push(meleeStep(t, move, piece, flipped));
  } else if (!move.pushes?.length || move.from !== move.to) {
    // A quiet move: turn, walk or leap, land (a jumper throws dust), turn back.
    const k = new Clock(t), d = dirOf(move.from, move.to, flipped);
    k.add('turn', TIMING.turn, { dir: d });
    k.add(c.hopRatio > 0 ? 'leap' : 'travel', travelMs(piece, move.from, move.to), { square: move.to, hop: c.hopRatio, dir: d });
    k.add('land', 0, { square: move.to });
    if (c.landingDust) k.side('dust', TIMING.dust, { square: move.to });
    k.add('turn-back', TIMING.turn);
    push({ kind: 'quiet-move', from: move.from, to: move.to, hop: c.hopRatio, landingDust: c.landingDust, atMs: t, durMs: k.end - t, beats: k.beats });
  }

  // A pawn that reaches the far rank: the accordion pop into its new piece.
  if (move.promo && move.from !== move.to) push(promoteStep(t, move.to, piece, pieceNameOf(move.promo)));
  // Paladin: it leaves the board after its strike, with a shield flash and a fold-away, not a pop on the final sync.
  if (move.selfRemove) {
    const k = new Clock(t);
    k.add('flash', TIMING.sacrificeFlash, { square: move.to, colors: SACRIFICE_FLASH });
    k.add('fold-away', TIMING.sacrificeFold, { square: move.to });
    push({ kind: 'sacrifice', square: move.to, colors: SACRIFICE_FLASH, atMs: t, durMs: k.end - t, beats: k.beats });
  }
  return sheet();
}

/**
 * One strike on a victim from `at`: approach to stop-short (more than a square away), wind-up, contact, Capture B fall.
 * combo: the victim's place in a chain (a Beast strikes harder on each one).
 */
function strike(k: Clock, piece: PieceName, at: number, victim: number, flipped: boolean, combo = 0): void {
  const c = PIECE_CHOREOGRAPHY[piece], d = dirOf(at, victim, flipped);
  const tier = piece === 'beast' ? beastComboChoreography(combo) : null;
  const vfx: StrikeVfx = tier?.vfx ?? c.strikeVfx, hit = { hitStopMs: tier?.hitStopMs ?? c.hitStopMs, thump: tier?.cameraThump ?? c.cameraThump };
  if (cheb(at, victim) > 1) k.add(c.hopRatio > 0 ? 'leap' : 'travel', travelMs(piece, at, victim), { square: victim, stopShort: c.stopShortRatio, hop: c.hopRatio, dir: d });
  else k.add('turn', TIMING.turn, { dir: d });
  if (c.hopRatio > 0 && cheb(at, victim) > 1 && c.landingDust) k.side('dust', TIMING.dust, { square: victim });
  k.add('strike', TIMING.windUp, { square: victim, vfx, dir: d });
  k.add('contact', 0, { square: victim, vfx, recoil: c.recoilKick * (tier?.recoilScale ?? 1), dir: d, ...hit });
  k.side('fall', TIMING.fall, { square: victim, dir: d });
  // the attack's follow-through after contact
  k.add('recover', TIMING.recover, { dir: d });
}

function meleeStep(t: number, move: Move, piece: PieceName, flipped: boolean): BeatStep {
  const c = PIECE_CHOREOGRAPHY[piece], k = new Clock(t), victim = move.captures[0];
  strike(k, piece, move.from, victim, flipped);
  // A strike that takes without moving (Strike's capture mode) stays home.
  if (move.to !== move.from) {
    k.add('step-in', c.stepInMs ?? travelMs(piece, victim, move.to) * TIMING.settleHop, { square: move.to, hop: c.hopRatio * TIMING.settleHop, dir: dirOf(move.from, move.to, flipped) });
    k.add('land', 0, { square: move.to });
    if (c.landingDust) k.side('dust', TIMING.dust, { square: move.to });
  }
  k.add('turn-back', TIMING.turn);
  return { kind: 'melee-capture', from: move.from, victim, to: move.to, vfx: c.strikeVfx, stopShort: c.stopShortRatio, hop: c.hopRatio, atMs: t, durMs: k.end - t, beats: k.beats };
}

function rangedStep(t: number, move: Move, piece: PieceName, flipped: boolean): BeatStep {
  const c = PIECE_CHOREOGRAPHY[piece], k = new Clock(t), victim = move.captures[0], d = dirOf(move.from, victim, flipped);
  k.add('turn', TIMING.turn, { dir: d });
  k.add('wind-up', TIMING.windUp, { square: victim, dir: d });   // the draw
  k.add('shot', 420 + 60 * dist(move.from, victim), { square: victim, vfx: c.strikeVfx, dir: d });   // the arrow's flight
  k.add('contact', 0, { square: victim, vfx: c.strikeVfx, recoil: c.recoilKick, dir: d, hitStopMs: c.hitStopMs, thump: c.cameraThump });
  k.side('fall', TIMING.fall, { square: victim, dir: d });
  k.add('turn-back', TIMING.turn);
  return { kind: 'ranged-capture', from: move.from, victim, vfx: c.strikeVfx, atMs: t, durMs: k.end - t, beats: k.beats };
}

function chainStep(t: number, move: Move, piece: PieceName, flipped: boolean): BeatStep {
  const c = PIECE_CHOREOGRAPHY[piece], k = new Clock(t);
  let at = move.from;
  move.captures.forEach((victim, i) => {
    strike(k, piece, at, victim, flipped, i);
    // pivot and hop onto the taken square before the next victim
    if (i < move.captures.length - 1) {
      k.add('pivot', TIMING.chainGlide, { square: victim, hop: c.hopRatio * TIMING.settleHop, dir: dirOf(victim, move.captures[i + 1], flipped) });
      at = victim;
    }
  });
  const last = move.captures[move.captures.length - 1];
  if (move.to !== at) {
    k.add('step-in', travelMs(piece, last, move.to) * TIMING.settleHop, { square: move.to, hop: c.hopRatio * TIMING.settleHop, dir: dirOf(at, move.to, flipped) });
    k.add('land', 0, { square: move.to });
    if (c.landingDust) k.side('dust', TIMING.dust, { square: move.to });
  }
  k.add('turn-back', TIMING.turn);
  return { kind: 'multi-capture', from: move.from, victims: [...move.captures], to: move.to, vfx: c.strikeVfx, atMs: t, durMs: k.end - t, beats: k.beats };
}

/** The 3-beat accordion: the card folds up, its art changes at the fold, it pops open as the new piece with a gold burst. */
function promoteStep(t: number, square: number, from: PieceName, to: PieceName): BeatStep {
  const k = new Clock(t);
  k.add('fold', TIMING.promoteFold, { square });
  k.add('art-swap', TIMING.promoteSwap, { square, piece: to });
  k.add('pop', TIMING.promotePop, { square });
  k.side('star-burst', TIMING.starBurst, { square, colors: PROMOTE_GOLD }, k.t - TIMING.promotePop);
  return { kind: 'promote', square, from, to, folds: 3, colors: PROMOTE_GOLD, atMs: t, durMs: k.end - t, beats: k.beats };
}

// ---------------------------------------------------------------------------------------------------------------
// the checkmate bow
// ---------------------------------------------------------------------------------------------------------------
/** The view's lie-flat lean at the default upright lean (CardPose.flatBack): the card down on the board, past the camera pitch. */
export const FLAT_LEAN = flatBack();
/** PapercraftView.layKing's fall time (ms). */
export const KING_FALL_MS = 900;

export interface CheckmateBow {
  design: string;
  /** A short bow forward before the fall (rad, ms). */
  bowAngle: number;
  bowMs: number;
  /** The fall flat (rad), the spring that carries it, and its length (ms). */
  fallAngle: number;
  fallMs: number;
  spring: { stiffness: number; damping: number };
  /** The card's side tilt as it lies down (rad). */
  roll: number;
  /** The crown's paper flutters off as the king falls; null for a crownless slump. */
  crownFlutter: { pieces: number; colors: readonly string[]; driftMs: number } | null;
  /** The puff ring as the card lands. */
  dust: boolean;
}

const CROWN: Record<string, readonly string[]> = {
  spirit: ['#f2c14e', '#fff6dc', '#d9a441'],
  shadow: ['#3b2a4a', '#7d5a9e', '#c9b2e0'],
  frost: ['#e9f1f4', '#9cc0da', '#5f86b4'],
  flame: ['#ffe2a8', '#e8501c', '#8c231b'],
  stratus: ['#f4f8fb', '#a9c7de', '#e6b24c'],
};

export const CHECKMATE_DESIGNS = ['spirit', 'shadow', 'frost', 'flame', 'mud', 'stratus'] as const;

/** The PaperVfx timeline id for a checkmate bow and crown flutter. */
export function checkmateVfxId(kingDesign: string): string {
  const d = kingDesign.toLowerCase();
  return (CHECKMATE_DESIGNS as readonly string[]).includes(d) ? `checkmate-${d}` : 'checkmate-default';
}

/** The defeated king's bow and fall, by its design (spirit, shadow, frost, flame, mud, stratus), for a card at `lean` (rad). */
export function planCheckmateBow(kingDesign: string, lean = DEFAULT_CARD_LEAN): CheckmateBow {
  const design = kingDesign.toLowerCase(), fallAngle = flatBack(lean);
  // The mud king is heavy clay: no crown to flutter, a slower slump that does not bounce.
  if (design === 'mud') return { design, bowAngle: 0.22, bowMs: 360, fallAngle, fallMs: KING_FALL_MS * 1.15, spring: { stiffness: 38, damping: 11 }, roll: 0.02, crownFlutter: null, dust: true };
  const colors = CROWN[design] ?? CROWN.spirit;
  return { design, bowAngle: 0.36, bowMs: 280, fallAngle, fallMs: KING_FALL_MS, spring: { stiffness: 62, damping: 7.5 }, roll: 0.04,
    crownFlutter: { pieces: design in CROWN ? FEEL_PORT.crownPieces : 4, colors, driftMs: 1100 }, dust: true };
}

/** The approach only covers the distance to the striking stance. The last step waits for the recoil.
 * Distances are squares. Keep a long reach readable without spending a full walk on a single stride. */
export function captureTiming(piece: PieceName, distance: number) {
  const c = PIECE_CHOREOGRAPHY[piece];
  if (piece === 'paladin') return { approach: 282, follow: 176, step: 148 };
  const approach = piece === 'knight' ? 330 : Math.min(395, 145 + 35 * distance);
  const follow = c.followMs ?? (piece === 'queen' ? 245 : piece === 'beast' ? 140 : 165);
  const step = c.stepInMs ?? (piece === 'beast' ? 155 : 178);
  return { approach, follow, step };
}
