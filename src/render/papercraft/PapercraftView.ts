// The papercraft board behind the Board interface (board-api.ts). It loads only for ?board=paper, as a lazy chunk:
// the default board (PaintedView) never imports this file or three.
// - Pieces: one AnimatedPaperPiece per occupied square. A card shows its WebP rest still (public/ui/pieces); while that
//   is on its way the card shows the same figure from a small sheet in this code (StandIn). Its character-runtime banks (turns, walks, leaps, attacks, idles) load behind it and play for actions only.
//   At rest every card holds a one-frame still, so the board makes no draws.
// - Input: PaperPicker on the canvas; the play screen's square grid lets taps through (data-engine on the host).
// - Playback: PaperCombat's beat sheet (turn, walk or leap, the piece's own strike, the victim's painted collapse
//   (MomentSheets; without its sheet, PaperDefeat's crush, impale, thrown, bite or cut), promotion, the paladin's own
//   collapse, the mated King's painted bow) with each King power and card on its own paper timeline (paper-cards);
//   reduced motion keeps slides only.
// - Juice: each contact holds its frame (hit-stop) and thumps the camera; a Beast chain (one bot move, or a human's
//   bites one move each) climbs three tiers; heavy and leaping pieces land with dust, a tile dip and a settle; the
//   Ogre's shove skids its victim; the Paladin's sacrifice has its own halo; the mated King bows on his painted sheet and
//   stays on his knee until the position changes (without the sheet: he falls flat and lies as his painted figure).
// - Start of game: on a new game (ply 0) the cards lie flat until the Versus card clears, then pop up on their
//   hinges as Royal Unfurl, both armies at once in 0.43 s (PaperIntro; ?intro=a|b|c|d for QA). A tap or a move stands them at once; a resumed
//   game, reduced motion and pace off skip it.
// - Sound: King Down's board sounds, and a soft paper foley under them (PaperFoley; off for Sound off, pace off and
//   symbols; a quiet board still plays it, as the play screen plays its move sounds itself).
import './Court.css';
import { stages, type Stage } from './Muster';
import './vfx/Seat.css';
import { colorOf, K, A, N, L, LETTERS, S, O, M, P, Q, B, R, G, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { GameRules } from '../../game-rules';
import { PLAIN_KINGS } from '../../rules/rules';
import type { Highlights } from '../marks';
import type { PlainMarks } from '../plain-marks';
import type { Pace } from '../PaintedView';
import type { Board, BoardAction, Playback } from '../../interface/board-api';
import type { DaylightSceneHooks } from '../painted/scene.mjs';
import { nextBeastChain, type BeastChain } from '../beast-chain';
import { FrameSounds, prepareCue } from '../pixel/frame-sound';
import { scoreMove, type MovementScore } from '../pixel/movement-score';
import { boardSounds, type ContactOptions } from '../sounds';
import { isSoundEnabled, onSoundChange, snd } from '../sfx';
import { cardAction, needsPower, walkAction } from '../effects/card-action';
import { boardStates } from '../effects/states';
import { PIECE_STILLS } from '../painted/piece-stills.mjs';
import { createCharacterRuntime, facingOf, restBankOf, reverseRoute, thinTurn, turnRoute, walkStride, type RuntimeBank } from '../painted/character-runtime.mjs';
import { Vector3 } from 'three';
import { HIT_STOP_MAX_MS, PaperBoardScene } from './PaperBoardScene';
import { AnimatedPaperPiece, framelessOf, leanSpringOf, pieceScaleOf, sharedSpriteCache, stillOf, UNITS_PER_BOARD_PX, type TurnStep } from './AnimatedPaperPiece';
import { BOW_KNEEL, COLLAPSE_FADE_MS, COLLAPSE_HOLD_MS, COLLAPSE_MS, COLLAPSE_PIECES, boardHeightOf, bowKey, collapseKey, createMomentIndex, momentBank, type MomentBank, type MomentIndex } from './MomentSheets';
import { boardFitOf } from './BoardFit';
import { kneelingPose } from './PaperKneel';
import { figureStills, smallFigures } from './StandIn';
export { standBehind } from './StandIn';
import { PaperMarks, highlightsToPlainMarks } from './PaperMarks';
import { chooseInStone } from '../lands/stone';
import { PaperStates } from './PaperStates';
import type { readyTrack } from './ReadyPose';
import { PaperPicker } from './PaperPicker';
import { PaperVfx, checkmateTimeline, timelineLeadMs, type PaperTimelineSpec, type PaperVfxPlayOptions, type ResolvedPaperTimeline } from './vfx/PaperVfx';
import { CARD_PAPER_TIMELINE, resolveActionVfxId } from './vfx/paper-cards';
import { knightArc } from './vfx/Dive';
import type { BoardCast } from './PixelStage';
import { idleMatch } from '../pixel/cast/idle';
import type { Medal } from './PixelMeet';
import { isPowerStep, powerArc } from './vfx/Elements';
import { clearBehind } from './vfx/Arrow';
import { chargeTurn, playSwing, StrikePoses } from './vfx/Aim';
import { atRest, fightingMarks } from './vfx/Duel';
import { prepareDecrees } from './decree/load';
import { SACRIFICE_PACE } from './vfx/Grace';
import { PIECE_CHOREOGRAPHY, TIMING, CapturePlans, sameLineup, warmCaptureMasks, captureTiming, beastComboChoreography, checkmateVfxId, pieceNameOf, planCheckmateBow, planMoveBeatSheet, resolveStrikeVfx, type Beat, type PieceName } from './PaperCombat';
import { createPaperFoley } from './PaperFoley';
import { detectDeviceProfile } from './DeviceTier';
import { introOptionOf, introPlays, planIntro, type IntroOption, type IntroPlan } from './PaperIntro';
import { cardLeanOf, yScaleOf } from './CardPose';
import { KNEEL_MS, type CrownAct } from './PixelKneel';
import { DEFEAT_LIFE_MS, FALLEN_CELL, SELF_REMOVAL_MS, defeatModeOf, fallSpace, fallenArtOf, kingFallAt, kingFallPlan } from './PaperDefeat';
import { BOARD_Y, squareToWorld, TILE_SIZE } from './types';
import { FEEL, FEEL_PORT, feelEase } from './feel-mix';
import type { PreparePieceDrag } from '../tap';

export const pixelFactory = () => import('./PixelFigures').then(m => m.loadFigures());
export interface PapercraftBoardOptions {
  figures?: Awaited<ReturnType<typeof pixelFactory>>;
  onFiguresChanged?: (pixel: boolean) => void;
  soloResult?: () => boolean;
  liveInput?: boolean;
  prepareDrag?: PreparePieceDrag;
  /** The play screen's quiet board: it plays its own move sounds (the paper foley still plays under them). */
  quiet?: boolean;
  plainMarks?: boolean;
  armourSounds?: boolean;
  sceneHooks?: DaylightSceneHooks;
  onArtError?: (url: string) => void;
  /** The start-of-game pop-up (PaperIntro). Default: the page's ?intro= (Royal Unfurl, 'c', without it). */
  intro?: IntroOption;
  /** The painted moments' pack index (MomentSheets). Default: public/moments/painted.json. */
  moments?: MomentIndex;
}

// ---------------------------------------------------------------------------------------------------------------
// pure helpers (unit-tested)
// ---------------------------------------------------------------------------------------------------------------
const ART: Record<number, string> = { [K]: 'king', [S]: 'beast', [Q]: 'queen', [L]: 'paladin', [M]: 'maester', [P]: 'pawn', [A]: 'archer', [O]: 'ogre', [N]: 'knight', [B]: 'bishop', [R]: 'rook', [G]: 'guard' };
type Stills = Record<string, Record<string, { pivot: number[]; size: number[]; registrationHeightPx: number; boardScale: number | null }>>;
const STILLS = PIECE_STILLS as unknown as Stills;

/** The king design a side plays (Spirit and Shadow without powers), as PaintedView draws it. */
export const kingDesignOf = (rules: GameRules, c: Color): string => (rules.rules.kings[c]?.king ?? PLAIN_KINGS[c]).toLowerCase();

/** The runtime character of a piece code; a type with no art (catapult, reaver, a designed piece) draws as a pawn. */
export function characterOf(value: number, kings: readonly [string, string]): string {
  const name = typeOf(value) === K ? `king-${kings[colorOf(value)]}` : ART[typeOf(value)];
  return name && STILLS[name] ? name : 'pawn';
}
export const armyOf = (value: number): 'white' | 'black' => (colorOf(value) ? 'black' : 'white');

/** A one-frame bank of a piece's WebP rest still: the same pivot and size as its runtime rest frame. */
export function stillBankOf(character: string, army: 'white' | 'black'): RuntimeBank {
  const meta = STILLS[character]?.[army] ?? STILLS.pawn[army];
  const known = STILLS[character]?.[army] ? character : 'pawn';
  return {
    id: `${army}-still`, character: known, army, kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
    frames: [{ url: `/ui/pieces/${known}-${army[0]}.webp`, timeMs: 0 }],
    pivot: [meta.pivot[0], meta.pivot[1]], canvasSize: [meta.size[0], meta.size[1]],
    bodyHeightPx: meta.registrationHeightPx, registrationHeightPx: meta.registrationHeightPx, ...(meta.boardScale != null && { boardScale: meta.boardScale }),
  };
}

/** The facing from one square toward another as the viewer sees the board (world x right, z toward the camera). */
export function facingFor(from: number, to: number, flipped: boolean): string {
  const a = squareToWorld(from, flipped), b = squareToWorld(to, flipped);
  return facingOf(b.x - a.x, b.z - a.z);
}

const jumps = (character: string) => character === 'knight' || character === 'paladin';
/** The travel bank toward a facing: a leap ('movement') for a jumper, else a walk ('move'), else either. */
export function travelBankOf(banks: readonly RuntimeBank[], character: string, facing: string): RuntimeBank | null {
  const ok = (b: RuntimeBank) => b.facing === facing && b.frames.length > 0 && b.durationMs > 0;
  const first = jumps(character) ? 'movement' : 'move', second = jumps(character) ? 'move' : 'movement';
  return banks.find(b => b.kind === first && ok(b)) ?? banks.find(b => b.kind === second && ok(b)) ?? null;
}
export const attackBankOf = (banks: readonly RuntimeBank[], facing: string): RuntimeBank | null =>
  banks.find(b => b.kind === 'attack' && b.facing === facing && b.frames.length > 0) ?? null;

/** How long a board that can already be read waits for its stills, so that a good line opens sharp. */
export const STILLS_MS = 250;
/** The most banks a selected card preloads, so its first move does not wait on a frame mid-turn. */
export const SELECTION_PRELOAD_CAP = 24;
/** Lower preload cap on phones to avoid decode and GPU upload stalls on tap. */
export const MOBILE_SELECTION_PRELOAD_CAP = 6;
/**
 * The banks a selected card preloads, in the order its move needs them: every turn-route bank first (the turn plays
 * before the walk, and the turn back plays the same banks in reverse), then the walk, leap or attack toward each
 * target. Each bank shows once; at most `cap` banks.
 */
export function selectionBanks(all: readonly RuntimeBank[], character: string, square: number, targets: readonly number[], captures: readonly number[], flipped: boolean, cap = SELECTION_PRELOAD_CAP): RuntimeBank[] {
  const rest = restBankOf([...all]), turns = all.filter(b => b.kind === 'turn').map(thinTurn);
  const turnBanks: RuntimeBank[] = [], travelBanks: RuntimeBank[] = [];
  for (const t of targets) {
    const facing = facingFor(square, t, flipped);
    if (rest) for (const part of turnRoute(turns, rest.facing, facing) ?? []) turnBanks.push(part.bank);
    const travel = captures.includes(t) ? attackBankOf(all, facing) : travelBankOf(all, character, facing);
    if (travel) travelBanks.push(travel);
  }
  return [...new Set([...turnBanks, ...travelBanks])].slice(0, cap);
}

/**
 * Every paper timeline a move needs (for Mirror-copied plays, both `card-mirrorb` and the copied card's timeline),
 * ordered with Mirror first.
 */
export function actionVfxList(context: GameRules, before: Position, move: Move, design: string): string[] {
  if (move.pass) return [];
  const action = cardAction(context, before, move) ?? walkAction(context, before, move);
  let tag: string | undefined = action?.id ?? move.power;
  const value = before.board[move.from];
  if (!tag && value && move.drop === undefined && !move.castle) {
    const power = context.rules.kings[colorOf(value)]?.power;
    if (power && needsPower(context, before, move)) tag = power === 'Darkness' ? 'DarkGrip' : power;
  }
  const out: string[] = [];
  if (action?.mirror || move.via) {
    const mirrorId = resolveActionVfxId({ cardId: 'MirrorB', powerTag: 'mirrorb', kingDesign: design });
    if (mirrorId) out.push(mirrorId);
  }
  const main = tag ? resolveActionVfxId({ powerTag: tag, kingDesign: design }) : null;
  if (main && !out.includes(main)) out.push(main);
  return out;
}

/**
 * The paper timeline of a move's King power or card (paper-cards resolveActionVfxId), or null for a plain move. The
 * card or power moment comes from cardAction / walkAction (as the painted board reads it), else the move's power tag,
 * else an always-on King power the move needs (Darkness: DarkGrip; Mercy, DeathTouch, HolyLight, March, Leap).
 */
export function actionVfxOf(context: GameRules, before: Position, move: Move, design: string): string | null {
  return actionVfxList(context, before, move, design)[0] ?? null;
}

/** The promotion's gold star burst (a paper-burst skin, on the burst clock). */
export const PROMOTE_STAR: PaperTimelineSpec = {
  id: 'paper-promote', extends: 'paper-burst',
  tracks: [
    { id: 'gather', points: 5, spin: -7, colours: { face: '#f2c14e', core: '#ffe7a3', deep: '#b8862b' } },
    { id: 'burst', points: 10, colours: ['#ffe7a3', '#f2c14e', '#fff6dc'] },
    { id: 'bits', cut: 'confetti', count: 18, upBoost: 1.6, colours: ['#f2c14e', '#ffe7a3', '#b8862b'] },
    { id: 'ring', colours: { face: '#f2d58a' } },
  ],
};

/** Merge the imported highlights into the plain marks (the check mark of a check action keeps the plain rings). */
export function mergeMarks(plain: PlainMarks | null, h: Highlights): PlainMarks {
  const base = plain ?? { rings: [], paths: [], steps: [] };
  const lit = highlightsToPlainMarks(h);
  return { ...base, rings: [...base.rings, ...lit.rings], paths: [...base.paths, ...lit.paths], steps: [...base.steps, ...lit.steps], check: h.check ?? base.check, threats: base.threats ?? lit.threats };
}

const PIECE_SKINS: ReadonlySet<string> = new Set(Object.values(PIECE_CHOREOGRAPHY).map(c => c.strikeVfx));
/**
 * ms from a timeline's play() to its contact (a burst's impact): its lead plus that beat, from the timeline clock
 * (the three Beast tiers: 550). With no timeline or neither beat, the old table: the shot 650, a piece skin 550, else 260.
 */
export function contactLeadMs(id: string, timeline?: ResolvedPaperTimeline | null): number {
  const beat = timeline ? timeline.beats.contact ?? timeline.beats.impact : undefined;
  if (timeline && beat != null) return timelineLeadMs(timeline) + beat;
  return id === 'paper-shot' ? FEEL.archer.leadMs : PIECE_SKINS.has(id) ? FEEL.capture.leadMs : FEEL['power-spirit'].impactMs;
}

export { nextBeastChain, type BeastChain } from '../beast-chain';

/** Heavy pieces land with a thump; the leaping ones too (their hop, or a Vault, Hop, Sky Lift, Flight or Leap). */
export const HEAVY_PIECES: ReadonlySet<PieceName> = new Set(['ogre', 'paladin', 'rook', 'queen', 'king']);
export const LEAP_TAGS: ReadonlySet<string> = new Set(['vault', 'hop', 'skylift', 'flight', 'leap']);
/** A landing's juice: dust, a tile dip and a settle (dust), and the land thump (thump). */
export function landingOf(piece: PieceName, tag?: string | null): { dust: boolean; thump: boolean } {
  const c = PIECE_CHOREOGRAPHY[piece];
  const thump = HEAVY_PIECES.has(piece) || c.hopRatio > 0 || (!!tag && LEAP_TAGS.has(tag.toLowerCase()));
  return { dust: thump || c.landingDust, thump };
}

/** The scene owns the bow, the swap and the sound of a power leaving the caster's hand. */
export function sceneOwnsLaunch(before: Position, move: Move): boolean {
  const value = before.board[move.from];
  return !!move.swap || move.power === 'strike' ||
    (!!value && (typeOf(value) === A || typeOf(value) === K) && move.from === move.to && move.captures.length > 0 && !move.shove);
}

/**
 * One sound owner for each capture. The scene owns the Beast's bite, the arrow's hit and any signature melee
 * cue it supplies. It tells the screen with `sceneSound` so no victim sounds twice.
 */
export function sceneHitSound(piece: PieceName, ranged: boolean): 'bite' | 'arrow' | null {
  return piece === 'beast' && !ranged ? 'bite' : ranged && piece === 'archer' ? 'arrow' : null;
}

/**
 * A capture victim's contact: the play screen hears it first (its seat ring, haptics and impact cue), then the board
 * plays only what the screen does not. The Beast's bite plays here; the arrow's hit played at the arrow's contact beat.
 */
export function captureContact(o: {
  piece: PieceName; ranged: boolean; combo: number; square: number; animated: boolean;
  medal?: Medal; hook?: DaylightSceneHooks['onCaptureContact']; cues: { beastChain(combo: number): void; meleeHit?(piece: string): (() => void) | undefined };
  sound: { contact(handledByScene?: boolean, opts?: ContactOptions): void };
}): void {
  const hitSound = sceneHitSound(o.piece, o.ranged);
  const melee = !o.ranged && !hitSound ? o.cues.meleeHit?.(o.piece) : undefined;
  const handled = o.hook?.(o.square, o.animated, !!hitSound || !!melee, ...o.medal ? [o.medal] : []) === true;
  melee?.();
  if (hitSound === 'bite') o.cues.beastChain(o.combo);
  o.sound.contact(handled || !!hitSound || !!melee, { combo: o.combo, pieceType: o.piece, kind: 'capture' });
}

/**
 * The side that acts. A power can have `from` on an enemy piece (Freeze or Ice Wall on a target, a Curse that moves
 * the enemy piece): the side to move acts. Else the moving piece's side.
 */
export function actorOf(before: Position, move: Move): Color {
  const value = before.board[move.from];
  return (move.power || !value ? before.turn : colorOf(value)) as Color;
}

/**
 * The move plays its King's element cue: a power the move spends (Freeze, Flight, Rage...) or a King-design timeline.
 * A follow-up move of a card (the second move of Haste) and a Mirror copy play none.
 */
export function playsElementCue(move: Move, powerVfx: string | null, mirrorVfx: string | null): boolean {
  if (!powerVfx || powerVfx === mirrorVfx || move.via) return false;
  return !!move.power || !CARD_VFX.has(powerVfx);
}

/** The Paladin's sacrifice: a soft held frame and a small camera thump. */
export const SACRIFICE_HIT = { hitStopMs: FEEL_PORT.paladin.sacHitStopMs, thump: 0.3 } as const;
/** The mated king lands: the camera thump and the tile dip. */
export const KING_LAND = { thump: 0.75, dip: 0.036 } as const;
const CARD_VFX: ReadonlySet<string> = new Set(Object.values(CARD_PAPER_TIMELINE));

/** WebGL2 is there (the papercraft board needs it), with textures of `size` pixels; false in Node and on old GPUs. */
export function webgl2Available(doc: Document | undefined = globalThis.document, size = 0): boolean {
  if (!doc) return false;
  try {
    const gl = doc.createElement('canvas').getContext('webgl2'), fits = !!gl && (!size || gl.getParameter(gl.MAX_TEXTURE_SIZE) >= size);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return fits;
  } catch { return false; }
}

// ---------------------------------------------------------------------------------------------------------------
// the board
// ---------------------------------------------------------------------------------------------------------------
interface Card { piece: AnimatedPaperPiece; character: string; army: 'white' | 'black'; symbol?: RuntimeBank; standIn?: ReturnType<ReturnType<typeof figureStills>['standIn']> }

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
/** No legal move: the side to move is mated (or stalemated), so a king that fell there stays down. */
const mated = (p: Position, rules: GameRules) => { try { return rules.legalMoves(p).length === 0; } catch { return false; } };
const ease = feelEase(FEEL.pickup.travelEase);

/** Mount the papercraft board in element. Throws when WebGL2 is not available (the caller falls back to PaintedView). */
export function mountPapercraftBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: PapercraftBoardOptions = {}): Board {
  // Firefox with its fingerprint protection has textures of 2048 pixels at most. The Pixel sheet is higher, so its flat board opens there.
  if (!webgl2Available(element.ownerDocument, options.figures?.size)) throw new Error('WebGL2 is not available for the papercraft board.');
  const page = element.ownerDocument;
  let reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pace: Pace = 'normal';
  let lostTimer: ReturnType<typeof setTimeout> | undefined, contextLost = false;
  const scene = new PaperBoardScene({
    container: element, profile: detectDeviceProfile(), reducedMotion: reduced, fit: boardFitOf(),
    frameless: framelessOf(), pieceScale: pieceScaleOf(), cardLean: cardLeanOf(), yScale: yScaleOf(),
    onContextLost: () => { contextLost = true; finish(); reportLost(); },
    onContextRestored: () => { contextLost = false; clearTimeout(lostTimer); rebuild(); pixels?.prepare(marks); },
  });
  element.dataset.engine = 'papercraft';
  scene.canvas.classList.add('kd-paper-board');
  const cliff = page.createElement('div');
  cliff.className = 'kd-cliff';
  cliff.ariaHidden = 'true';
  element.append(cliff);
  const lightAtRest = () => { element.dataset.calm = String(page.hidden || reduced || pace === 'off'); };
  lightAtRest();
  const marks = new PaperMarks(scene), states = new PaperStates(scene), picker = new PaperPicker(scene);
  const vfx = new PaperVfx(scene, { reducedMotion: reduced, timelines: [PROMOTE_STAR] });
  const offStates = scene.registerTick(dt => states.step(dt));
  // A diving Knight moves during the strike. Put his feet on this frame
  // before the effect projects the spear, even across a long frame.
  let advanceDive: ((dt:number) => void) | undefined;
  const offVfx = scene.registerTick(dt => { advanceDive?.(dt); return vfx.update(dt); });
  const decrees = prepareDecrees(scene, list => states.sync(list, { animate: false }));
  const cache = sharedSpriteCache(scene.renderer, scene.profile.tier !== 'desktop');
  const runtime = createCharacterRuntime({ wake: () => {} });
  const bankCache = new Map<string, RuntimeBank[]>();
  const bankLoads = new Map<string, Promise<RuntimeBank[]>>();

  let rules = new GameRules(), position: Position | null = null, kings: [string, string] = ['spirit', 'shadow'];
  let busy = false, skipped = false, undone = false, generation = 0, disposed = false, symbols: ((piece: number) => RuntimeBank | undefined) | undefined;
  let plain: PlainMarks | null = null, lit: Highlights = {};
  let selection: [number | null, number[], number[]] = [null, [], []], shownSelection = '';
  let hoveredSquare: number | null = null;
  let movableCache: { pos: Position | null; squares: Set<number> } = { pos: null, squares: new Set() };
  const HOVER_LIFT = TILE_SIZE * 0.045;
  const cards = new Map<number, Card>();
  const breathing = () => !busy && !disposed && motionOn();
  let pixels = options.figures?.(scene, cache, breathing);
  /** What the figures ask the page: the sound of a sole, and whether the player has time to look. */
  const frames = new FrameSounds();
  const connect = () => { if (pixels) {
    pixels.idleAllowed = () => !intro && !muster.finish && selection[0] == null && waiting == null && idleMatch(element);
    pixels.tread = (name, running, contacts) => { if (!score?.owns && options.armourSounds !== false && !page.hidden && !frames.tread(name, contacts) && !(running && frames.footfall())) cues.footfall(name); }; pixels.hurried = () => !!options.sceneHooks?.hurried?.(); pixels.promotes = () => rules.rules.promotionSet; } };
  connect();
  scene.pixels = pixels; marks.signs = !!pixels;
  element.dataset.figures = pixels ? 'pixel' : 'paper';
  const dying = new Set<AnimatedPaperPiece>();
  const skips = new Set<() => void>(), /** ... and what a rush does to the waits that run */ hurries = new Set<() => void>();
  /** A plain move with no picture of a power or a card plays: it can go faster. */
  let plainMove = false;
  const effects = new Map<number, { kind: 'frozen' | 'protected'; turns: number }>();
  const cues = boardSounds({ pixel: () => !!pixels }), { move: moveSound } = cues;
  // A Beast chain over the moves of one turn (nextBeastChain): each bite strikes one tier harder.
  let beastChain: BeastChain | null = null;
  // Paper foley: soft card sounds under the board sounds (a quiet board too), muted for Sound off, pace off and symbols.
  const foleyOn = () => isSoundEnabled() && pace !== 'off' && !symbols;
  const foley = createPaperFoley({ enabled: foleyOn(), reducedMotion: reduced });
  // Only the Pixel figures have a movement score. Keep drawing tails on the scene clock after the move lands.
  let score: MovementScore | undefined;
  let offScore = () => {};
  function followDrawings() {
    // Tick after the meeting updated its clock. Register only when a Pixel move actually needs this.
    offScore();
    offScore = scene.registerTick(dt => score?.tick(dt * 1000, scene.tempo) ?? false);
  }
  const stopCues = () => { frames.stop(); cues.stop(); foley.stopClatter(); };
  const syncFoley = () => { foley.setEnabled(foleyOn()); foley.setReducedMotion(reduced); };
  const offSound = onSoundChange(syncFoley);

  // ----- the start-of-game pop-up --------------------------------------------------------------------------------
  // The first position's cards lie flat (holdFlat: no frames) until ready() has drawn; then each rises at its delay.
  let introOption: IntroOption = options.intro ?? introOptionOf(page.defaultView?.location?.search);
  let introArmed = introOption !== 'a', intro: { plan: IntroPlan; t: number; lifts: number; cues: number; off: () => void } | null = null;
  let unveil: (() => void) | null = null;
  const introOn = () => introOption !== 'a' && motionOn() && !stillBoard();
  function holdIntro() {
    if (!introArmed) return;
    if (!position || !introPlays(introOption, position.ply)) { endIntro(); return; }   // a resumed game: the cards stand
    if (!introOn()) return;
    for (const card of cards.values()) card.piece.holdFlat(true);
  }
  function startIntro(option: IntroOption = introOption): IntroPlan | null {
    endIntro();
    introArmed = false;
    if (option === 'a' || !position || !motionOn() || stillBoard()) { for (const card of cards.values()) card.piece.standNow(); return null; }
    const plan = planIntro(option, position.board, factor());
    for (const [sq, card] of cards) card.piece.rise(plan.delays.get(sq) ?? 0, true);
    // The drawn kings come up bare-headed. Their crowns land when they stand.
    // The Versus card has crowned them already.
    if (!page.querySelector('.play-versus')) for (const [sq, card] of cards) if (typeOf(card.piece.pieceCode) === K) crown(sq, 'crowned', 1);
    const run = { plan, t: 0, lifts: 0, cues: 0, off: () => {} };
    const lifts = plan.lifts.flatMap(l => [{ at: l.at, sq: l.square, up: true }, { at: l.until, sq: l.square, up: false }]).sort((a, b) => a.at - b.at);
    run.off = scene.registerTick(dt => {
      if (intro !== run) return false;
      run.t += dt;
      while (run.lifts < lifts.length && lifts[run.lifts].at <= run.t) { const l = lifts[run.lifts++]; cards.get(l.sq)?.piece.setLift(l.up ? TILE_SIZE * 0.16 : 0); }
      while (run.cues < plan.cues.length && plan.cues[run.cues].at <= run.t) { const c = plan.cues[run.cues++]; foley.rise(c.size, c.pan); }
      if (run.lifts >= lifts.length && run.cues >= plan.cues.length && run.t >= plan.uprightS) { intro = null; queueMicrotask(() => run.off()); return false; }
      return true;
    });
    intro = run;
    return plan;
  }
  /**
   * Start the pop-up when the board shows: the play screen's Versus card (.play-versus) covers it for its first
   * 1.8 s, so the cards stay flat (no frames) until that card starts to leave or goes, at most VEIL_MS.
   */
  const VEIL_MS = 4000;
  function introWhenSeen() {
    const veil = page.querySelector<HTMLElement>('.play-versus');
    if (!veil || typeof MutationObserver !== 'function') { startIntro(); return; }
    const leaving = () => !veil.isConnected || veil.style.getPropertyValue('--versus-ground') !== '';
    const watch = new MutationObserver(() => { if (leaving()) go(); });
    const timer = setTimeout(() => go(), VEIL_MS);
    function go() { if (unveil !== stop) return; stop(); if (introArmed && !disposed && position) startIntro(); }
    function stop() { unveil = null; watch.disconnect(); clearTimeout(timer); }
    unveil = stop;
    watch.observe(veil, { attributes: true, attributeFilter: ['style'] });
    if (veil.parentNode) watch.observe(veil.parentNode, { childList: true });
    if (leaving()) go();
  }
  /** End the pop-up: every card that still lies flat or rises stands at once (a tap, a move, a new position). */
  function endIntro() {
    unveil?.();
    const wasArmed = introArmed;
    introArmed = false;
    if (wasArmed && !intro) for (const card of cards.values()) if (card.piece.rising) card.piece.standNow();
    const run = intro;
    if (!run) return;
    intro = null; run.off();
    for (const l of run.plan.lifts) cards.get(l.square)?.piece.setLift(0);
    for (const card of cards.values()) if (card.piece.rising) card.piece.standNow();
  }

  // ----- banks ---------------------------------------------------------------------------------------------------
  const key = (c: string, a: string) => `${c}:${a}`;
  function banksOf(character: string, army: string): readonly RuntimeBank[] { return pixels ? [] : bankCache.get(key(character, army)) ?? []; }
  function loadBanks(character: string, army: string): Promise<RuntimeBank[]> {
    if (pixels) return Promise.resolve([]);
    const k = key(character, army);
    const have = bankCache.get(k);
    if (have) return Promise.resolve(have);
    let p = bankLoads.get(k);
    if (!p) {
      p = runtime.warm(character, army).then(() => {
        const all = runtime.banks(character, army);
        if (all.length) bankCache.set(k, all);
        return all;
      }, () => []).finally(() => bankLoads.delete(k));
      bankLoads.set(k, p);
    }
    return p;
  }
  const restOf = (c: Card) => restBankOf([...banksOf(c.character, c.army)]);
  const turnsOf = (c: Card) => banksOf(c.character, c.army).filter(b => b.kind === 'turn').map(thinTurn);

  // ----- the painted moments (MomentSheets): a capture's collapse, the mated King's bow ------------------------------
  // One sheet is one GPU texture of 12 to 22 MB, so a sheet loads only when its moment may come: the captures a
  // selected card can make, a played move's victims, and the King that the move mates. A move pins its sheets until it
  // ends; a card that shows a sheet pins it itself. A sheet that is not in the cache at the contact keeps the old death.
  const moments = options.moments ?? createMomentIndex();
  if (!pixels) void moments.load();
  const sheetUrl = (key: string) => { const pack = moments.pack(key); return pack ? moments.base + pack.image : null; };
  /** Load a pack's sheet into the sprite cache. True when it is there. */
  async function loadSheet(key: string): Promise<boolean> {
    if (pixels) return false;
    await moments.load();
    const url = sheetUrl(key);
    if (!url || disposed) return false;
    try { await cache.load(url); return !disposed; } catch { return false; }
  }
  /** The collapse key of a card (null for a King, a symbol or a piece with no painted collapse). */
  function collapseOf(card: Card): string | null {
    const name = pieceNameOf(card.piece.pieceCode);
    return !card.symbol && (COLLAPSE_PIECES as readonly string[]).includes(name) ? collapseKey(name, card.army) : null;
  }
  /** The card bank of a pack whose sheet is in the cache, at the board height of the bank the card shows (no size jump). */
  function momentFor(card: Card, key: string | null): MomentBank | null {
    if (pixels) return null;
    const pack = key ? moments.pack(key) : undefined, url = key && sheetUrl(key), shown = card.piece.currentBank;
    if (!pack || !url || !shown || card.symbol || !cache.has(url)) return null;
    // the lying figure is not his standing height: his still is
    const ref = shown.id.startsWith('fallen-') ? stillFor(card) : shown;
    return momentBank(key!, pack, boardHeightOf(ref), moments.base, card.army);
  }
  /** The sheets a move may need: its victims' collapses, a Paladin's own, and the bow of the King it mates. */
  function movesSheets(before: Position, action: Move, after?: Position): string[] {
    const keys = new Set<string>();
    for (const sq of action.captures) { const c = cards.get(sq), k = c && collapseOf(c); if (k) keys.add(k); }
    const mover = cards.get(action.from), own = mover && collapseOf(mover);
    if (action.selfRemove && own) keys.add(own);
    try {
      const next = after ?? rules.makeMove(before, action), king = next.board.findIndex(v => !!v && typeOf(v) === K && colorOf(v) === next.turn);
      // The bow only needs to know whether a reply exists. Stop at the first legal one.
      if (king >= 0 && ['checkmate','stalemate'].includes(rules.status(next))) keys.add(bowKey(kingDesignOf(rules, next.turn), next.turn ? 'black' : 'white'));
    } catch { /* an odd position: no bow to load */ }
    return [...keys];
  }
  /** Load and pin sheets for a move; the returned call unpins them. */
  function holdSheets(keys: string[]): () => void {
    const pinned: string[] = [];
    let released = false;
    for (const key of keys) void loadSheet(key).then(ok => { const url = sheetUrl(key); if (ok && url && !released) { cache.pin(url); pinned.push(url); } });
    return () => { released = true; for (const url of pinned.splice(0)) cache.unpin(url); };
  }

  // ----- cards ---------------------------------------------------------------------------------------------------
  function stillFor(card: Pick<Card, 'character' | 'army' | 'symbol'>): RuntimeBank {
    return card.symbol ?? pixels?.still(card.character, card.army) ?? stillBankOf(card.character, card.army);
  }
  // The same source first supplies a letter, then the illustrated icon. Cache by image
  // and resolve codes as they appear, including a promotion or a later position.
  function symbolSet(source: (piece: number) => HTMLImageElement) {
    const banks = new Map<number, RuntimeBank | undefined>();
    function lookup(value: number) {
      const bank = banks.get(value);
      if (banks.has(value) && (!bank || cache.has(bank.frames[0].url))) return bank;
      const img = source(value);
      const print = () => {
        const url = `symbol:${value}:${img.src}`;
        const { width: w, height: h } = cache.get(url) ?? cache.add(url, img);
        banks.set(value, {
          id: `symbol-${value}`, character: 'symbol', army: armyOf(value), kind: 'still', from: 'SE', to: 'SE', facing: 'SE', durationMs: 1,
          frames: [{ url, timeMs: 0 }], pivot: [w / 2, h], canvasSize: [w, h], bodyHeightPx: h, registrationHeightPx: h,
          boardScale: (TILE_SIZE * .76) / (h * UNITS_PER_BOARD_PX * (scene.pieceScale || 1)),
        });
      };
      if (img.complete && img.naturalWidth) print();
      else {
        banks.set(value, undefined);
        void img.decode().then(() => {
          if (!disposed && symbols === lookup) { print(); syncPieces(false); }
        }, () => { /* Keep the figure if the image failed. */ });
      }
      return banks.get(value);
    }
    return lookup;
  }
  // The stills of the figures come first and all at once, both armies in turn: neither side waits for the other.
  const stills = figureStills(cache, () => scene.requestRender());
  function askStills() {
    if (!position || pixels || symbols) return;
    const armies: [Set<string>, Set<string>] = [new Set(), new Set()];
    for (const code of position.board) if (code) armies[colorOf(code)].add(stillBankOf(characterOf(code, kings), armyOf(code)).frames[0].url);
    const [light, dark] = armies.map(urls => [...urls]);
    for (let i = 0; i < Math.max(light.length, dark.length); i++) for (const url of [light[i], dark[i]]) if (url) stills.ask(url);
  }
  // The movement data of the armies (about 0.5 MB) waits for those stills, at most SEAT_MS on a slow line.
  const SEAT_MS = 5000;
  let seated = false, seatTimer: ReturnType<typeof setTimeout> | undefined;
  function seat() {
    clearTimeout(seatTimer);
    if (seated || disposed) return;
    seated = true;
    for (const card of cards.values()) warmCard(card);
  }
  function warmCard({ piece, character, army, symbol, standIn }: Card) {
    if (symbol) return;
    const loading = loadBanks(character, army);
    if (standIn) void loading.then(all => {
      if (disposed || cache.has(standIn.url) || cards.get(piece.square)?.piece !== piece) return;
      const rest = restBankOf(all);
      if (rest) { standIn.use(stillOf(rest), runtime.rest(character, army)); scene.requestRender(); }
    });
  }
  function makeCard(square: number, value: number, rise: boolean): Card {
    const character = characterOf(value, kings), army = armyOf(value), symbol = symbols?.(value);
    const bank = stillFor({ character, army, symbol });
    const standIn = pixels || symbol ? undefined : stills.standIn(bank, LETTERS[typeOf(value)] ?? '?');
    const settings = { ...scene.pieceOptions(!!symbol), reducedMotion: stillBoard(), square, pieceCode: value, bank, standIn };
    const piece = pixels && !symbol ? pixels.make(settings) : new AnimatedPaperPiece(settings);
    scene.addPiece(piece);
    if (rise && !stillBoard()) {
      if (pixels && !symbol) piece.triggerLandingSettle();
      else piece.rise(0);
    }
    const card = { piece, character, army, symbol, standIn };
    if (seated) warmCard(card);
    return card;
  }
  function dropCard(card: Card) { if (ready?.card === card) releasePose(); scene.removePiece(card.piece); card.piece.dispose(); }
  // Where each card's foot is now (board x, z): a glide starts there, not at its square (a strike stops short).
  let where = new WeakMap<AnimatedPaperPiece, { x: number; z: number }>();
  function setPos(piece: AnimatedPaperPiece, x: number, y: number, z: number) { where.set(piece, { x, z }); piece.setWorldPos(x, y, z); }
  function placeAt(piece: AnimatedPaperPiece, square: number) { const w = squareToWorld(square, scene.flipped); setPos(piece, w.x, BOARD_Y, w.z); }

  /** Show the position's pieces. hard: also put every kept card back at rest (after a skip or a new position). */
  function syncPieces(hard: boolean, rise = false, same = false) {
    if (!position) return;
    askStills();
    const board = position.board, next = new Map<number, Card>();
    for (const card of cards.values()) {
      const p = card.piece, sq = p.square, wantSymbol = symbols?.(p.pieceCode);
      if (p.visible && sq >= 0 && sq < 64 && board[sq] === p.pieceCode && characterOf(p.pieceCode, kings) === card.character
        && wantSymbol?.frames[0].url === card.symbol?.frames[0].url && !next.has(sq)) {
        next.set(sq, card);
        if (hard) { placeAt(p, sq); p.setLean(0, 0); p.setLift(0); p.setFlash(0); p.resetLeanSpring(); p.play(stillFor(card)); }
      } else dropCard(card);
    }
    if (hard) for (const p of dying) { if (same && pixels?.lingers(p)) continue; dying.delete(p); scene.removePiece(p); p.dispose(); }
    cards.clear();
    for (const [sq, card] of next) cards.set(sq, card);
    for (let sq = 0; sq < 64; sq++) if (board[sq] && !cards.has(sq)) cards.set(sq, makeCard(sq, board[sq], rise));
    if (hard) layFallen();
    if (hard && atKnee()) { const card = cards.get(yielded!.square); if (card && !card.symbol) pixels?.fallen(card.piece, 'yield'); }
    drawMarks();
  }
  // A king that is mated stays down until the position changes (an undo, a new game): each hard sync puts him down again.
  // He kneels as the last frame of his painted bow (bow/<design>/<army>). A symbol card, or a King whose bow sheet does
  // not load, falls flat instead and lies as his painted lying figure (PaperDefeat fallenArtOf).
  /** A king who resigned stays on his knee in the final position. */
  let yielded: { square: number; ply: number } | null = null;
  const atKnee = () => !!yielded && !!position && position.ply === yielded.ply;
  let fallen: { square: number; code: number; angle: number; roll: number; design: string; side: number; swapped: boolean; key: string; bow: RuntimeBank | null } | null = null;
  function layFallen() {
    const card = fallen && cards.get(fallen.square);
    if (!fallen || !card || card.piece.pieceCode !== fallen.code) return;
    if (pixels && !card.symbol) { pixels.fallen(card.piece); return; }
    // A symbol that falls away from the eye is only an edge: it lies on its side. It turns about the end of its foot, half a square from the middle.
    if (card.symbol) {
      const w = squareToWorld(fallen.square, scene.flipped);
      fallen.swapped = true; card.piece.setLean(0, -Math.PI / 2); setPos(card.piece, w.x - TILE_SIZE / 2, BOARD_Y, w.z);
      return;
    }
    if (!card.symbol) fallen.bow ??= momentFor(card, fallen.key);
    const bow = card.symbol ? null : fallen.bow;
    card.piece.setLean(bow ? 0 : fallen.angle, bow ? 0 : fallen.roll); card.piece.setReducedMotion(true); card.piece.setReducedMotion(stillBoard());
    fallen.swapped = true;
    if (bow) { card.piece.play(stillOf(bow, true)); return; }
    if (!card.symbol) {
      // The bow's sheet may come later (an evicted sheet, symbols turned off): he kneels when it does.
      const was = fallen;
      void loadSheet(was.key).then(ok => { if (ok && fallen === was && !was.bow && cards.get(was.square) === card) layFallen(); });
      void loadFallen(fallen.design, fallen.side);
    }
    showFallen();
  }
  /** The fallen King's card shows his painted lying figure (when its art has loaded; a symbol card keeps its symbol). */
  function showFallen() {
    const card = fallen?.swapped ? cards.get(fallen.square) : undefined;
    if (pixels && card && !card.symbol) { pixels.fallen(card.piece); return; }
    if (!fallen || !card || card.symbol || fallen.bow || card.piece.pieceCode !== fallen.code) return;
    const bank = fallenBanks.get(`${fallen.design}:${fallen.side}`);
    if (bank) card.piece.play(bank);   // also over a still that a sync asked for in the same tick
  }
  // One card bank for each King's lying figure and army: his cell of fallen.webp, cut out once into the sprite cache.
  const fallenBanks = new Map<string, RuntimeBank>(), fallenLoads = new Map<string, Promise<void>>();
  function loadFallen(design: string, side: number): Promise<void> {
    if (pixels) return Promise.resolve();
    const key = `${design}:${side}`, url = `fallen:${key}`, src = fallenArtOf(design);
    if (!src || (fallenBanks.has(key) && cache.has(url))) return Promise.resolve();
    fallenBanks.delete(key);   // the shared cache let his cut-out go, and no file has that name: cut it again
    let p = fallenLoads.get(key);
    if (!p) {
      p = (async () => {
        const img = Object.assign(new Image(), { crossOrigin: 'anonymous' });
        img.src = src;
        await img.decode();
        const { w, h }: { w: number; h: number } = FALLEN_CELL, canvas = page.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const g = canvas.getContext('2d', { willReadFrequently: true });
        if (!g) return;
        g.drawImage(img, 0, side * h, w, h, 0, 0, w, h);
        // The figure's box: the card's foot is its lowest painted row, at the middle of its length.
        const a = g.getImageData(0, 0, w, h).data;
        let x0 = w, x1 = 0, y0 = h, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        if (x1 <= x0 || y1 <= y0) return;
        cache.add(url, canvas);
        fallenBanks.set(key, {
          id: `fallen-${design}-${side}`, character: `king-${design}`, army: side ? 'black' : 'white', kind: 'still', from: 'SE', to: 'SE', facing: 'SE',
          durationMs: 1, frames: [{ url, timeMs: 0 }], pivot: [(x0 + x1) / 2, y1], canvasSize: [w, h], bodyHeightPx: y1 - y0, registrationHeightPx: y1 - y0,
          boardScale: 0.5,   // drawn at half its cell size, as the painted board's drawLying
        });
      })().catch(() => {}).finally(() => { fallenLoads.delete(key); showFallen(); });
      fallenLoads.set(key, p);
    }
    return p;
  }
  function rebuild() { setHover(null); for (const card of cards.values()) dropCard(card); cards.clear(); syncPieces(true); syncEffects(); applySelection(true); }

  // Prepare the incoming army while the old one is still visible. The scene, picker,
  // clock, position, selection and marks stay alive. Only the latest choice may commit.
  let change = 0;
  async function setFigures(style: 'paper' | 'pixel'): Promise<boolean> {
    const own = ++change;
    const current = () => !disposed && !contextLost && own === change;
    if (!current()) return false;
    if (!!pixels === (style === 'pixel')) return true;
    const pins = new Set<string>();
    try {
      const make = style === 'pixel' ? await pixelFactory() : undefined;
      if (make && make.size > scene.renderer.capabilities.maxTextureSize) return false;
      if (!make) {
        // Play may finish while the pictures decode, including a promotion.
        for (;;) {
          const before = position;
          // During a live move the board already knows the result, while the
          // cards may still include the pawn or a piece on its way offstage.
          const urls = new Set<string>();
          for (const code of before?.board ?? []) {
            if (code) urls.add(stillBankOf(characterOf(code, kings), armyOf(code)).frames[0].url);
          }
          const pending = [...urls].filter(url => !pins.has(url));
          await Promise.allSettled(pending.map(async url => {
            await cache.load(url, { figure: true });
            cache.pin(url);
            pins.add(url);
          }));
          if (!current() || pending.some(url => !pins.has(url))) return false;
          if (before === position) break;
        }
      }
      if (!current()) return false;
      muster.finish?.();
      if (busy) finish();
      endIntro();
      releasePose();
      clearSelectionLift();
      const previous = pixels;
      pixels = make?.(scene, cache, breathing); connect();
      scene.pixels = symbols ? undefined : pixels; marks.signs = !!pixels;
      element.dataset.figures = style;
      options.onFiguresChanged?.(!!pixels);
      if (!pixels) void moments.load();
      if (position) { decrees.position(rules, position); pixels?.powers.position(rules); }
      rebuild();
      pixels?.prepare(marks);
      previous?.dispose();
      scene.requestRender();
      return true;
    } finally {
      for (const url of pins) cache.unpin(url);
    }
  }

  // ----- hover, marks, states, selection -------------------------------------------------------------------------
  function movableSquares(): Set<number> {
    if (!position) return new Set();
    if (movableCache.pos === position) return movableCache.squares;
    const set = new Set<number>();
    try { for (const m of rules.legalMoves(position)) if (m.drop === undefined && !m.power) set.add(m.from); } catch { /* terminal or invalid position */ }
    movableCache = { pos: position, squares: set };
    return set;
  }
  function canHover(square: number | null): boolean {
    if (square == null || busy || disposed || contextLost || scene.isPhone || !position) return false;
    if (selection[0] != null) return square !== selection[0] && (selection[1].includes(square) || marks.markedSquares.has(square));
    return marks.markedSquares.has(square) || movableSquares().has(square);
  }
  function setHover(square: number | null): void {
    const next = canHover(square) ? square : null;
    if (next === hoveredSquare) return;
    if (hoveredSquare != null && hoveredSquare !== selection[0]) cards.get(hoveredSquare)?.piece.setLift(0);
    hoveredSquare = next;
    marks.setHover(next);
    if (next != null && !reduced && pace !== 'off' && selection[0] == null && movableSquares().has(next)) {
      cards.get(next)?.piece.setLift(HOVER_LIFT);
    }
    scene.canvas.style.cursor = next != null ? 'pointer' : '';
  }
  const stillBoard = () => reduced || pace === 'off' || !!symbols;
  let still = stillBoard();
  function syncMotion() {
    const next = stillBoard();
    if (next === still) return;
    still = next;
    if (next) {
      endIntro(); scene.clearHitStop(); (pixels?.powers ?? decrees.stage)?.skip();
      // Reset both springs before reduced motion snaps them to their targets.
      scene.setTileLift(null);
      clearSelectionLift();
      if (hoveredSquare != null) cards.get(hoveredSquare)?.piece.setLift(0);
    }
    scene.setReducedMotion(next);
    if (next) pixels?.hush();
    vfx.setReducedMotion(next);
    syncEffects(false);
    if (next && ready?.last) void ready.card.piece.play(ready.last);
  }
  function shudderPiece(square: number): void {
    if (disposed || busy || stillBoard()) return;
    cards.get(square)?.piece.triggerRefusalShudder();
  }
  let activeCaptures: readonly number[] = [];
  /** Where the last move ended. */
  let moved = -1;
  let warned: number | undefined;
  function drawMarks(comes = !busy) {
    const shown = Object.keys(lit).length ? mergeMarks(plain, lit) : plain;
    // A king sees the check once, when it comes.
    if (shown?.check !== warned && comes) {
      warned = shown?.check;
      const king = warned === undefined ? undefined : cards.get(warned);
      if (king && motionOn() && !stillBoard()) pixels?.sign(king.piece, 'check');
    }
    marks.setMarks(busy && !stillBoard() && shown ? fightingMarks(shown,activeCaptures) : shown);
    if (busy && decrees.stage?.acting) scene.setTileLift(null); // Keep the origin ring, but never lift a stone through its moving rider.
  }
  function syncEffects(animate = true) {
    if (!position) return;
    const shown = structuredClone(position);
    for (const [square, effect] of effects) {
      if (!shown.board[square]) continue;
      const by = effect.kind === 'frozen' ? (colorOf(shown.board[square]) ^ 1) : colorOf(shown.board[square]);
      shown.marks = [
        by === 0 ? { sq: square, left: effect.turns, ward: effect.kind === 'protected' } : shown.marks?.[0],
        by === 1 ? { sq: square, left: effect.turns, ward: effect.kind === 'protected' } : shown.marks?.[1],
      ];
    }
    let list: ReturnType<typeof boardStates> = [];
    try { list = boardStates(rules, shown); } catch { list = []; }
    const paper = pixels ? pixels.powers.states(symbols ? [] : list, animate && !stillBoard()) : decrees.states(symbols ? [] : list);
    pixels?.hold(list.filter(s => s.kind === 'freeze').map(s => s.sq));
    const walls = symbols && pixels ? list.filter(s => s.kind === 'ward') : [];
    marks.walled(walls.map(s => s.sq));
    states.sync(symbols ? list.filter(s => !walls.includes(s)) : paper, { animate: animate && !stillBoard() });
  }
  const plans = new CapturePlans();
  const aim = new StrikePoses(cache), poses = import('./ReadyPose').then(m => m.readyLibrary(aim.remember), () => () => []);
  let ready: { card: Card; last?: RuntimeBank; request: AbortController } | null = null;
  function releasePose() {
    if (!ready) return;
    const { card, last, request } = ready;
    request.abort();
    ready = null;
    card.piece.setReady(false);
    delete element.dataset.readyPiece;
    scene.focusTile(null); chooseInStone();
    if (last) void card.piece.play(stillFor(card));
  }
  async function preparePose(card: Card, track: ReturnType<typeof readyTrack>, request: AbortController) {
    const last = track.at(-1)?.bank;
    if (!last || request.signal.aborted) return;
    // Never delay the input or play an incomplete gesture. A failed load keeps the lit still.
    const animate = motionOn();
    const lifting = card.piece.preload(animate ? track.map(c => c.bank) : [last]);
    if (animate) void aim.prepare(card.army, selection[2].map(t => facingFor(card.piece.square,t,scene.flipped)), card.character);
    await lifting;
    if (ready?.request !== request || disposed || busy || !card.piece.visible) return;
    ready.last = last;
    if (!animate || !motionOn()) void card.piece.play(last);
    else void card.piece.playTrack(track);
  }
  /** A figure that a friend on the next square protects nods to him when it is chosen: once in a turn, and not the same two again soon. */
  const greeted = new Map<string, number>();
  function greet(square: number, card: Card): void {
    if (!pixels?.meets || !motionOn() || !position || typeOf(card.piece.pieceCode) === K) return;
    const { ply, board } = position, side = colorOf(card.piece.pieceCode); if (Math.max(-9, ...greeted.values()) > ply - 2) return;
    // Who could take back here, if an enemy stood on this square?
    const probe = structuredClone(position); probe.board[square] = P | (side ? 0 : 16);
    let back: number[] = [];
    try { back = rules.legalMoves(probe).filter(m => !m.power && m.captures.length === 1 && m.captures[0] === square && Math.max(Math.abs((m.from & 7) - (square & 7)), Math.abs((m.from >> 3) - (square >> 3))) === 1).map(m => m.from); } catch { return; }
    const near = (sq: number) => Number((sq & 7) !== (square & 7) && (sq >> 3) !== (square >> 3)) * 2 + Number(((sq & 7) < (square & 7)) === scene.flipped);
    const friend = back.filter(sq => typeOf(board[sq]) !== K).sort((a, b) => near(a) - near(b))[0], other = friend === undefined ? undefined : cards.get(friend), key = `${board[square]} ${board[friend]}`;
    if (other && (greeted.get(key) ?? -9) <= ply - 6 && pixels.greet(card.piece, other.piece)) greeted.set(key, ply);
  }
  let liftedCard: Card | null = null;
  function clearSelectionLift() {
    if (liftedCard) { liftedCard.piece.setLift(0); liftedCard = null; }
  }
  let waiting: number | null = null, waits: Card | null = null;
  /** The piece of a staged move hovers until End turn: then it lands, with its settle and its dust. */
  function applyWait() {
    const card = waiting == null || busy || symbols ? null : cards.get(waiting) ?? null, before = waits;
    waits = card;
    if (before && before !== card) {
      before.piece.setWait?.(false);
      if (waiting == null && !busy && motionOn()) { before.piece.triggerLandingSettle?.(1); scene.pulseTileDip(before.piece.square); juice('landing-dust', { toSquare: before.piece.square }); }
    }
    card?.piece.setWait?.(true);
  }
  function applySelection(force = false) {
    const k = JSON.stringify(selection);
    if (busy || (!force && k === shownSelection)) return;
    shownSelection = k;
    const [square, targets, captures] = selection;
    if (hoveredSquare != null && (hoveredSquare === square || !canHover(hoveredSquare))) setHover(null);
    // A tile above its rider cuts through the boots. Still positions keep both springs at rest.
    scene.setTileLift(stillBoard() || pixels ? null : square, Math.min(FEEL_PORT.tellLift, FEEL_PORT.tileLift));
    const nextCard = square == null ? undefined : cards.get(square);
    if (liftedCard && liftedCard !== nextCard) clearSelectionLift();
    if (nextCard && !stillBoard() && !pixels && FEEL_PORT.tellLift > 0) { liftedCard = nextCard; nextCard.piece.setLift(FEEL_PORT.tellLift); }
    const card = targets.length || captures.length ? nextCard : undefined;
    if (ready && ready.card !== card) releasePose();
    if (!card || card.symbol || symbols) return;
    warmCaptureMasks(captures, sq => cards.get(sq)?.piece,
      () => !disposed && !busy && !document.hidden && shownSelection === k,
      target => {
        if (!position || !motionOn()) return;
        plans.prepare(position,card.piece.square,target,scene.flipped,kings);
        vfx.prepareStrike(resolveStrikeVfx(pieceNameOf(card.piece.pieceCode),vfx.hasTimeline),card.piece,target);
      });
    if (!ready) {
      const request = new AbortController();
      ready = { card, request };
      card.piece.setReady(true);
      element.dataset.readyPiece = card.army;
      if (!pixels) scene.focusTile(square, card.army === 'black');
      chooseInStone(square!);
      if (pixels) { greet(square!, card); return; }
      void poses.then(select => select(card.character, card.army, banksOf(card.character, card.army), request.signal))
        .then(track => preparePose(card, track, request)).catch(() => {});
    }
    void loadBanks(card.character, card.army).then(all => {
      if (disposed || cards.get(square!) !== card || JSON.stringify(selection) !== k || busy) return;
      const preloadCap = scene.isPhone || scene.profile.tier !== 'desktop' ? MOBILE_SELECTION_PRELOAD_CAP : SELECTION_PRELOAD_CAP;
      // Long walk banks evict the prepared attacks and even the collapse
      // sheet. A quiet choice still loads its own route on demand.
      if (!captures.length) void card.piece.preload(selectionBanks(all, card.character, square!, targets, [], scene.flipped, preloadCap), { background: true }).catch(() => {});
    });
  }

  // ----- input ---------------------------------------------------------------------------------------------------
  const pickContext = () => ({ selected: selection[0], marked: marks.markedSquares, anchors: marks.anchors, dotRadius: marks.dotRadius, targets: pixels ? selection[1] : undefined, pins: marks.pins });
  const cellCenterSquare = (up?: PointerEvent, down?: PointerEvent): number | null => {
    const gridEl = element.parentElement?.querySelector('.play-grid');
    const upTarget = up?.target as { closest?: (s: string) => Element | null } | null;
    const downTarget = down?.target as { closest?: (s: string) => Element | null } | null;
    if (!gridEl || !up || !down || typeof upTarget?.closest !== 'function' || typeof downTarget?.closest !== 'function') return null;
    const cell = upTarget.closest('.play-square[data-square]') as HTMLElement | null;
    if (!cell || !gridEl.contains(cell) || downTarget.closest('.play-square') !== cell) return null;
    const r = cell.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (Math.abs(up.clientX - cx) > 1.2 || Math.abs(up.clientY - cy) > 1.2 || Math.abs(down.clientX - cx) > 1.2 || Math.abs(down.clientY - cy) > 1.2) return null;
    const sq = Number(cell.dataset.square);
    return Number.isInteger(sq) && sq >= 0 && sq < 64 ? sq : null;
  };
  let boundPickTarget: HTMLElement | null = null;
  const syncPickTarget = () => {
    const grid = element.parentElement?.querySelector('.play-grid');
    const target = grid && element.parentElement ? element.parentElement : scene.canvas;
    scene.canvas.style.pointerEvents = grid ? 'none' : 'auto';
    if (target === boundPickTarget) return;
    boundPickTarget = target;
    picker.listen((hit, up, down) => {
      endIntro();
      const centre = cellCenterSquare(up, down);
      let sq = centre ?? hit.square;
      if (sq == null || sq < 0 || sq >= 64) return;
      if (options.liveInput && busy) {
        finish();
        // A figure on its way can cover the pressed square. The press counts on the board that the move leaves behind.
        if (centre == null && up) sq = picker.pickClient(up.clientX, up.clientY, pickContext()).square ?? sq;
      }
      pixels?.rest();
      if (!busy) {
        const prevSel = selection[0], wasTarget = selection[1].includes(sq) || marks.markedSquares.has(sq);
        onSquare(sq);
        if (!busy && cards.has(sq) && sq !== prevSel && !wasTarget && selection[0] !== sq) {
          const errored = !!element.parentElement?.querySelector(`.play-square[data-square="${sq}"].square-error`);
          if (errored) shudderPiece(sq);
        }
      }
    }, pickContext, target, options.prepareDrag);
    picker.listenHover(hit => setHover(hit.square), pickContext, target);
  };
  syncPickTarget();

  // ----- playback ------------------------------------------------------------------------------------------------
  const motionOn = () => !reduced && pace !== 'off' && !symbols && !page.hidden && !contextLost;   // no frames: show the position at once
  const factor = () => (pace === 'fast' ? 0.55 : 1);
  /** A wait that a skip ends at once and a lost context cannot hold up (each has a ceiling). */
  function wait<T>(p: Promise<T> | number, ceiling = 4000): Promise<void> {
    return new Promise<void>(resolve => {
      let done = false;
      const end = () => { if (done) return; done = true; clearTimeout(timer); skips.delete(end); hurries.delete(hurry); resolve(); };
      const began = performance.now(), hurry = () => { clearTimeout(timer); timer = setTimeout(end, Math.max(0, Number(p) - performance.now() + began) / scene.tempo); };
      let timer = setTimeout(end, typeof p === 'number' ? p / scene.tempo : ceiling);
      skips.add(end); if (typeof p === 'number') hurries.add(hurry);
      if (typeof p !== 'number') void p.then(end, end);
    });
  }
  /** Slide (and hop) a card from one square to another over ms; bow (world units) curves the path to its side. */
  function glide(piece: AnimatedPaperPiece, from: number, to: number, ms: number, hop = 0, stopShort = 0, bow: number | { x: number; z: number } = 0, curve: (u: number) => number = ease, flank = 0, onFoot: boolean | 'run' = false): Promise<void> {
    const a = where.get(piece) ?? squareToWorld(from, scene.flipped), b = squareToWorld(to, scene.flipped);
    const len = Math.hypot(b.x - a.x, b.z - a.z), k = len > 0 ? Math.max(0, 1 - stopShort / len) : 1;
    const side = typeof bow === 'object' ? bow : len > 0 ? { x: -(b.z - a.z) / len * bow, z: (b.x - a.x) / len * bow } : { x: 0, z: 0 };
    const end = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    const steps = hop > .25 * TILE_SIZE ? 1 : Math.max(1, Math.round(Math.max(Math.abs(b.x-a.x), Math.abs(b.z-a.z))/TILE_SIZE));
    const gait = { ms, hop: hop / TILE_SIZE, stops: stopShort > 0, squares: Math.max(1, Math.round(Math.max(Math.abs(b.x-a.x), Math.abs(b.z-a.z))/TILE_SIZE)) };
    const goes = { ...gait, running: onFoot === 'run', goes: Math.max(1, Math.round(Math.max(Math.abs(end.x - a.x), Math.abs(end.z - a.z)) / TILE_SIZE)) };
    if (flank && len) { end.x -= (b.z - a.z) * flank / len; end.z += (b.x - a.x) * flank / len; }
    if (ms <= 0 || skipped) { setPos(piece, end.x, BOARD_Y, end.z); return Promise.resolve(); }
    return new Promise<void>(resolve => {
      let t = 0, off = () => {};
      // A tick that never comes (a lost context) cannot hold the glide past its time.
      const timer = setTimeout(() => stop(), ms + 1000);
      const stop = () => { clearTimeout(timer); off(); skips.delete(stop); setPos(piece, end.x, BOARD_Y, end.z); resolve(); };
      skips.add(stop);
      const step = (dt: number) => {
        t += dt * 1000;
        const u = Math.min(1, t / ms);
        // A living figure on his own feet says how far he is: then no foot slides over the stone.
        const { along: e, arc, same } = pixels?.stride(piece, b.x-a.x, steps, u, onFoot ? goes : undefined) ?? { along: curve(u), arc: 4 * u * (1 - u), same: false };
        if (typeOf(piece.pieceCode) === K) frames.kingStride(u, ms);
        if (!same) setPos(piece, a.x + (end.x - a.x) * e + side.x * arc, BOARD_Y + hop * arc, a.z + (end.z - a.z) * e + side.z * arc);
        if (u >= 1) { stop(); return false; }
        return true;
      };
      if (typeof bow === 'number' && bow && stopShort) {
        advanceDive = step;
        off = () => { advanceDive = undefined; };
      } else off = scene.registerTick(step);
    });
  }
  /** The longest a wait holds for a painted turn: its banks at pace, plus a margin for a late frame. */
  const turnCeiling = (route: readonly TurnStep[] | null, pace: number) => (route ?? []).reduce((n, r) => n + r.bank.durationMs, 0) * pace + 600;
  /** Turn a card toward a facing: preload its painted turn frames, then play the turn on the steady card. */
  async function turnToward(card: Card, facing: string, after: RuntimeBank | null, fromFacing?: string): Promise<void> {
    if (!motionOn() || reduced) { if (after) card.piece.play(after); return; }
    if (!card.symbol && !banksOf(card.character, card.army).length) await wait(loadBanks(card.character, card.army), 350);
    if (skipped || disposed) return;
    const rest = restOf(card);
    const startFacing = fromFacing ?? rest?.facing;
    if (startFacing && facing === startFacing) { if (after) card.piece.play(after); return; }
    const route: TurnStep[] | null = startFacing ? turnRoute(turnsOf(card), startFacing, facing) : null;
    if (route?.length) {
      const toPreload = after ? [...route.map(r => r.bank), after] : route.map(r => r.bank);
      await wait(card.piece.preload(toPreload), 280);
      if (skipped || disposed) return;
    }
    // No painted route (a symbol, a one-still piece): the card shows its still at once.
    const pace = decrees.stage?.walkPace ?? factor();
    await wait(card.piece.turn(route, after ?? (route?.length ? null : stillFor(card)), { pace }), turnCeiling(route, pace));
  }
  async function turnBack(card: Card, facing: string): Promise<void> {
    const still = stillFor(card);
    if (!motionOn() || reduced) { card.piece.play(still); return; }
    const rest = restOf(card);
    if (!rest || facing === rest.facing) { card.piece.play(still); return; }
    const route = turnRoute(turnsOf(card), rest.facing, facing);
    const rev = route && reverseRoute(route);
    if (rev?.length) {
      await wait(card.piece.preload(rev.map(r => r.bank)), 240);
      if (skipped || disposed) return;
    }
    const pace = decrees.stage?.walkPace ?? factor();
    await wait(card.piece.turn(rev, still, { pace }), turnCeiling(rev, pace));
  }
  /** Walk or leap a card (PIECE_CHOREOGRAPHY: its leap arc and stride); stopShort in world units. */
  async function travel(card: Card, from: number, to: number, facing: string, hopScale = 1, stopShort = 0, fromFacing?: string, opts?: { quiet?: Move; overrideMs?: number; curve?: (u: number) => number; lift?: (ms: number) => number; stride?: (ms: number) => void }): Promise<void> {
    if (!card.symbol && !banksOf(card.character, card.army).length) await wait(loadBanks(card.character, card.army), 350);
    if (skipped || disposed) return;
    const bank = travelBankOf(banksOf(card.character, card.army), card.character, facing);
    const c = PIECE_CHOREOGRAPHY[pieceNameOf(card.piece.pieceCode)];
    const dist = Math.hypot((to & 7) - (from & 7), (to >> 3) - (from >> 3));
    const hopRatio = c.hopRatio || (bank?.kind === 'movement' ? 0.55 : 0);
    let ms = opts?.overrideMs ?? (hopRatio > 0 ? c.leapMs ?? TIMING.leap : (TIMING.walkBase + TIMING.walkPerSquare * dist) / c.strideScale);
    if (opts?.overrideMs == null && bank?.kind === 'move' && bank.strideSquares) ms = (dist / Math.max(0.2, walkStride(bank))) * bank.durationMs / c.strideScale;
    const stepPace=(pixels?.powers ?? decrees.stage)?.walkPace;
    ms = Math.min(TIMING.walkMax, Math.max(opts?.overrideMs != null ? 0 : TIMING.walkMin, ms)) * (stepPace ?? factor());
    // A painted walk brings its own time: he stands on the square when the painter says so, and settles after it. A power or a card keeps its clock.
    const running = !!(opts?.quiet && motionOn() && stepPace == null && pixels?.runRook(card.piece, opts.quiet));
    if (running && options.armourSounds !== false) frames.beginRun();
    const own = opts?.overrideMs == null && stepPace == null && !opts?.lift ? pixels?.paces(card.piece, from, to, running) : undefined; if (own) ms = own * factor();
    if (!motionOn()) ms = 0;
    await turnToward(card, facing, bank, fromFacing);
    if (skipped || disposed) return;
    if (bank && motionOn() && !reduced) card.piece.play(bank, bank.kind === 'movement' ? { durationMs: ms }
      : { loop: true, durationMs: stepPace && bank.durationMs * stepPace });
    const arcRatio = ms && opts?.lift ? opts.lift(ms) : hopRatio || c.walkHop || 0;
    const walk = glide(card.piece, from, to, ms, arcRatio > 0 && !reduced ? TILE_SIZE * arcRatio * hopScale : 0, stopShort, 0, opts?.curve ?? ease, 0, running ? 'run' : !opts?.lift);
    if (ms) opts?.stride?.(ms);
    await walk;
  }

  /** A timeline's delay so its contact lands at contactMs (contactLeadMs: the lunge skins and the Beast tiers 550, the shot 650). */
  const leadOf = (id: string) => { try { return contactLeadMs(id, vfx.timeline(id)); } catch { return contactLeadMs(id); } };
  /** Play a juice timeline when this board has it; a missing anchor never stops the move. */
  function juice(id: string, o: PaperVfxPlayOptions): void {
    if (!vfx.timelineIds.includes(id)) return;
    try { vfx.play(id, o); } catch { /* the move plays on without the effect */ }
  }
  /** The contact's held frame and camera thump; returns the ms the scene holds (0 when it does not). */
  function impact(hitStopMs = 0, thump = 0, dir?: { x: number; z: number }): number {
    if (stillBoard()) return 0;
    scene.triggerHitStop(hitStopMs);
    scene.kickCamera(thump, dir?.x, dir?.z);
    return Math.min(HIT_STOP_MAX_MS, Math.max(0, hitStopMs));
  }

  /** The 3-beat accordion: the card folds, its art changes to the new piece at the fold, it pops open with a gold burst. */
  async function promote(card: Card | undefined, square: number, value: number, live: () => boolean, reveal?: () => void, speed = factor()): Promise<void> {
    if (!card || !motionOn() || reduced || !live()) return;
    // On the Pixel board the pawn turns to light in place of a fold.
    // An approved film shows how a Pawn becomes another figure: light covers him, and there the new one takes his square. Morph and Sacrifice (`reveal`)
    // keep their own picture: the light of the power is on that square already, and the one who changes is often no Pawn.
    const film = !reveal && value && typeOf(card.piece.pieceCode) === P ? pixels?.rises(card.piece, pieceNameOf(value), speed) : undefined;
    if (film) {
      await wait(film.swap * speed);
      if (!live()) return;
      for (const [sq, c] of cards) if (c === card) cards.delete(sq);
      const next = makeCard(square, value, true);
      placeAt(next.piece, square); cards.set(square, next);
      film.hand(next.piece); dropCard(card); cues.promote();
      return wait((film.end - film.swap) * speed);
    }
    const crowned = reveal ? undefined : pixels?.powers.moment('Promotion', square, speed);
    if (!pixels) { card.piece.setLean(0.95, 0); card.piece.setLift(TILE_SIZE * 0.12); }
    await wait(TIMING.promoteFold * speed);
    if (!live()) return;
    if (!pixels) card.piece.setLean(1.1, 0);
    await wait(TIMING.promoteSwap * speed);
    if (!live() || !value) return;
    // The art swap: the new piece's card replaces the folded one on its square, and pops open on its hinge.
    for (const [sq, c] of cards) if (c === card) cards.delete(sq);
    dropCard(card);
    const next = makeCard(square, value, true);
    placeAt(next.piece, square);
    cards.set(square, next);
    if (!reveal) cues.promote();
    if (reveal) reveal();
    else if (crowned) crowned();
    else vfx.play(PROMOTE_STAR.id, { toSquare: square, victim: next.piece, delayMs: Math.max(0, TIMING.promotePop * speed - 260) });
    await wait(TIMING.promotePop * speed);
  }

  /** A painted collapse's lengths at the pace (Fast: 0.55). */
  const collapsePace = () => ({ playMs: COLLAPSE_MS * factor(), holdMs: COLLAPSE_HOLD_MS * factor(), fadeMs: COLLAPSE_FADE_MS * factor() });

  /** The paladin leaves after its strike: a shield flash, then it falls back and fades (not a pop on sync). */
  async function foldAway(card: Card, heldMs = 0): Promise<void> {
    const speed = factor() * SACRIFICE_PACE;
    pixels?.leave(card.piece, (TIMING.sacrificeFlash + SELF_REMOVAL_MS) * speed, speed);
    await wait(TIMING.sacrificeFlash * speed + heldMs);
    card.piece.setFlash(0);
    for (const [sq, c] of cards) if (c === card) cards.delete(sq);
    card.piece.square = -1; dying.add(card.piece);
    const gone = () => { if (dying.delete(card.piece)) { scene.removePiece(card.piece); card.piece.dispose(); } };
    // Its painted collapse (collapse/paladin/<army>); without the sheet it falls back on the King's curve and fades as the
    // dust clears (fx-fallen.mjs selfRemovalAt).
    const painted = momentFor(card, collapseOf(card));
    const paladinCollapse = { flash: false, playMs: FEEL_PORT.paladin.collapseMs * speed, holdMs: COLLAPSE_HOLD_MS * speed, fadeMs: COLLAPSE_FADE_MS * speed };
    await wait((painted ? card.piece.triggerCollapse(painted, paladinCollapse) : card.piece.triggerSelfRemoval(SELF_REMOVAL_MS * speed)).then(gone), 1800);
  }

  async function animate(before: Position, action: Move, sound: ReturnType<typeof moveSound>, own: number, combo = 0): Promise<void> {
    clearSelectionLift(); applyWait();
    const live = () => own === generation && !skipped && !disposed;
    const fx = () => motionOn() && !reduced;
    const mover = cards.get(action.from), movement = score;
    sound.start?.();
    const design = kingDesignOf(rules, actorOf(before, action));
    const sheet = plans.read(before,action,scene.flipped) ?? planMoveBeatSheet(before, action, scene.flipped, kings);
    const piece: PieceName = sheet.piece, chore = PIECE_CHOREOGRAPHY[piece];
    const moveCurve = action.power ? feelEase(FEEL['power-spirit'].moveEase)
      : piece === 'paladin' ? feelEase(FEEL.paladin.travelEase)
      : piece === 'knight' && action.captures.length ? feelEase(FEEL.capture.travelEase)
      : ease;
    // The contact beats in order (one for each victim): each has its held frame, its camera thump and its direction.
    const contacts: Beat[] = sheet.steps.flatMap(s => s.beats.filter(b => b.name === 'contact'));
    const tag = (cardAction(rules, before, action) ?? walkAction(rules, before, action))?.id ?? action.power;
    const leaps = !!tag && LEAP_TAGS.has(tag.toLowerCase()), armour = options.armourSounds !== false;
    /** A card lands on its square: dust, a tile dip and a settle (motion on), and the thump of a heavy or leaping piece. */
    const land = (card: Card | undefined, square: number, name: PieceName = piece, thump = true) => {
      const j = landingOf(name, tag);
      if (!card || !j.dust || !live()) return;
      if (fx()) { scene.pulseTileDip(square); card.piece.triggerLandingSettle(PIECE_CHOREOGRAPHY[name].settleStrength ?? 1); juice('landing-dust', { toSquare: square }); }
      // The knight's own armour landing plays already.
      if (!movement?.owns && thump && j.thump && !(name === 'knight' && armour)) cues.landThump();
    };
    // Each King power and card on its own paper timeline (the old Mirror shards remain for boards without a stage); a plain strike on the piece's own.
    // A follow-up uses the piece's own walk or strike. The card opened on the first step.
    const powerVfxs = (pixels || decrees.stage) && !action.power && (tag === 'Firewall' || tag === 'Haste') ? [] : actionVfxList(rules, before, action, design);
    const mirrorVfx = powerVfxs.find(id => id === 'card-mirrorb') ?? null;
    const powerVfx = powerVfxs.find(id => id !== 'card-mirrorb') ?? mirrorVfx;
    const kingPower = playsElementCue(action, powerVfx, mirrorVfx);
    const strikeVfx = resolveStrikeVfx(sheet.kind === 'ranged-capture' ? 'archer' : piece, vfx.hasTimeline);
    let burstShown = false, mirrorShown = false; plainMove = !powerVfx && !kingPower && !action.power;
    // A spent power (a King power or a card) or a King-design timeline plays the element's cue with it.
    const showPower = () => {
      burstShown = true;
      if (!kingPower) return;
      if (action.power === 'giftring' && motionOn()) frames.gift(280 * factor());
      else if (action.power === 'crashlanding' && motionOn()) frames.crash(1010 * factor());
      else if (!movement?.power) cues.kingElement(design);
      const king = pixels && [...cards.values()].find(c => typeOf(c.piece.pieceCode) === K && colorOf(c.piece.pieceCode) === before.turn);
      if (king && fx()) pixels!.sign(king.piece, tag === 'Firewall' ? 'stamp' : 'power');
    };
    const cast: BoardCast | undefined = pixels ? pixels.powers.begin(before, action, factor()) : decrees.stage?.begin(before, action, factor());
    if (movement) { movement.cast(false, 0, !!cast?.lift, cast?.filmed); followDrawings(); }
    if (cast) {
      if (!cast.stride) showPower(); // March keeps its cue on the first step.
      if (cast.lead) await wait(cast.lead);
      if (!live()) return;
    }
    const playMirror = () => { if ((!cast || pixels) && mirrorVfx && !mirrorShown && fx()) { mirrorShown = true; vfx.play(mirrorVfx, { toSquare: action.to, victim: cards.get(action.to)?.piece }); } };
    const burst = () => {
      cast?.hit(action.to);
      playMirror();
      if (powerVfx && powerVfx !== mirrorVfx && !burstShown && fx()) {
        showPower();
        // The stone breaks as the Earthquake pushes the pieces away and sounds. The film has no wind-up before that.
        vfx.play(powerVfx, { toSquare: action.to, victim: cards.get(action.to)?.piece, delayMs: pixels && action.pushes?.length ? -300 : 0 });
      }
    };
    const promoted = () => (action.promo ? rules.makeMove(before, action).board[action.to] : 0);
    // A guard or a card's piece enters from beside the board: the final sync raises it. A quake may pick an empty square.
    if (action.drop !== undefined || !mover && !action.pushes?.length) { burst(); return; }
    // A transform on its square (Sacrifice, Morph): the accordion promotion in place.
    if (sheet.kind === 'promote' && action.from === action.to) {
      if (!cast) burst();
      await promote(mover, action.to, promoted(), live, cast && burst, cast?.pace);
      return;
    }
    // A power that changes no square (Freeze, Ice Wall, a card on the king): the burst only.
    if (sheet.kind === 'power-burst') { burst(); await wait(fx() ? (cast?.hold ?? TIMING.burst * factor()) : 0); return; }

    const others: Promise<void>[] = [];
    let filmed: string | undefined; // the approved film that this move's capture had
    const facing = sheet.facing;
    // A Paladin that gives itself up folds away from its strike pose: it does not turn back first.
    const sacrifices = sheet.steps.some(s => s.kind === 'sacrifice');
    for (const step of sheet.steps) {
      if (!live()) break;
      if (step.kind === 'pushes') {
        // Earth Quake: each pushed piece slides one square, the nearest first.
        burst();
        if (cast?.quake) { activeCaptures = [action.to]; drawMarks(); } // The drawn stone breaks here: no ring lies on it.
        for (const slide of step.slides) {
          const c = cards.get(slide.from);
          if (!c) continue;
          c.piece.square = slide.to;
          const wave = cast?.quake?.launch(slide.from), pace = wave && cast ? cast.pace : factor();
          const ms = motionOn() ? (wave?.ms ?? TIMING.push) * pace : 0, delay = (wave?.delay ?? slide.delayMs) * pace;
          const push = () => glide(c.piece, slide.from, slide.to, ms, wave?.hop);
          others.push(delay && ms ? wait(delay).then(() => live() && motionOn() ? push() : undefined) : push());
        }
        continue;
      }
      if (!mover) break;
      if (cast?.lift && (step.kind === 'quiet-move' || step.kind === 'swap')) {
        const other = step.kind === 'swap' ? cards.get(action.to) : undefined;
        if (other && !movement?.power) cues.swapWhoosh();
        await cast.lift.carry(glide, mover.piece, other?.piece);
        if (!live()) return;
        movement?.land(); cast.hit(action.to);
        if (!cast.filmed) {
          if (other) land(other, action.from, pieceNameOf(other.piece.pieceCode), false);
          land(mover, action.to);
        }
      } else if (step.kind === 'castle') {
        // Castling: the king and the rook each turn, walk and turn back, at the same time (one thump, the king's).
        const rook = cards.get(step.rook.from);
        if (rook) {
          rook.piece.square = step.rook.to;
          const rookFacing = facingFor(step.rook.from, step.rook.to, scene.flipped);
          others.push(travel(rook, step.rook.from, step.rook.to, rookFacing).then(() => { land(rook, step.rook.to, 'rook', false); if (live()) cues.castle(); return live() ? turnBack(rook, rookFacing) : undefined; }));
        }
        mover.piece.square = action.to;
        await travel(mover, action.from, action.to, facing);
        land(mover, action.to);
        if (live()) await turnBack(mover, facing);
      } else if (step.kind === 'swap') {
        // Maester swap (and Skylift, Firewall B, Morph S): each card turns toward its new square, the two fly on paper
        // arcs at different heights, bowed apart so they never clip, and each turns back to rest when it lands.
        const other = cards.get(action.to), ms = motionOn() ? TIMING.swap * factor() : 0, arc = (r: number) => (reduced ? 0 : TILE_SIZE * r);
        const moverFacing = facingFor(action.from, action.to, scene.flipped), otherFacing = facingFor(action.to, action.from, scene.flipped);
        mover.piece.square = action.to;
        if (other) {
          other.piece.square = action.from;
          others.push((async () => {
            await turnToward(other, otherFacing, null);
            if (live()) await glide(other.piece, action.to, action.from, ms, arc(step.other.hop), 0, arc(step.other.bow));
            if (leaps) land(other, action.from, pieceNameOf(other.piece.pieceCode), false);
            if (live()) await turnBack(other, otherFacing);
          })());
        }
        await turnToward(mover, moverFacing, null);
        if (live() && !movement?.power) cues.swapWhoosh();
        if (live()) pixels?.trade(mover.piece, ms);
        if (live()) await glide(mover.piece, action.from, action.to, ms, arc(step.mover.hop), 0, arc(step.mover.bow));
        if (leaps) land(mover, action.to);
        if (live()) await turnBack(mover, moverFacing);
      } else if (step.kind === 'shove' || step.kind === 'ranged-capture' || step.kind === 'multi-capture' || step.kind === 'melee-capture') {
        const ranged = step.kind === 'ranged-capture' && action.power !== 'strike', archer = ranged && piece === 'archer';
        const victims = step.kind === 'shove' ? [step.victim.from] : step.kind === 'multi-capture' ? step.victims : [step.victim];
        let at = action.from, treads = false, choice: ReturnType<NonNullable<typeof pixels>['film']>;
        // The gesture faces the defender. Turn during a leap and keep the
        // approach and recovery independent of the sprite loading time.
        const advance = (to: number, ms: number, hop: number, stop = 0) =>
          glide(mover.piece, at, to, motionOn() ? ms*factor() : 0, TILE_SIZE*hop, stop, 0, moveCurve, 0, true);
        for (const [i, victimSq] of victims.entries()) {
          const f = facingFor(at, victimSq, scene.flipped), victim = cards.get(victimSq);
          const dist = Math.max(Math.abs((victimSq & 7) - (at & 7)), Math.abs((victimSq >> 3) - (at >> 3)));
          const timing = captureTiming(piece, dist);
          const { character, army } = mover;
          const gesture = () => archer ? aim.ready(army,f) : aim.melee(character,army,f);
          const armed = !pixels && (!powerVfx || !!cast || archer);
          const warming = fx() && armed && !(piece==='beast' ? aim.bite(mover.army) : gesture())
            ? aim.warm(army,f,character,async signal => (await poses)(character,army,banksOf(character,army),signal)) : null;
          const stands = cast?.fixed || (!!powerVfx && action.from === action.to);
          const dive = piece === 'knight' && !cast?.lift && (pixels ? !powerVfx && !cast : !powerVfx || cast) && !ranged && dist > 1 && fx() && knightArc(at, victimSq, scene.flipped);
          // An approved film is the whole capture. Some of them bring him there from any square; before the others he walks up as always.
          choice = victim && step.kind !== 'shove' && (archer || !ranged && action.to !== at) && !stands && !cast && !powerVfx && fx() ? pixels?.film(mover.piece, victim.piece, {
            ply: before.ply, from: at, square: victimSq, flipped: scene.flipped, turn: combo + i, first: !combo && !i, next: cards.get(victims[i + 1])?.piece, last: choice }) : undefined;
          filmed = choice?.name;
          // A melee striker walks (or leaps) up to its stop-short point before its victim.
          const hop = chore.hopRatio || chore.walkHop || 0;
          if (cast?.lift && !ranged && dist > 1 && live()) {
            await cast.lift.approach(glide,mover.piece,timing.approach*factor(),chore.stopShortRatio);
          } else if (!stands && !ranged && !dive && !choice?.whole && dist > 1 && live()) {
            let approaching = true;
            if (piece==='paladin' && fx() && !mover.symbol) {
              // A reply can arrive before the board has warmed its movement data.
              // Turn in flight only. A late load must never replace the swing.
              void loadBanks(mover.character,mover.army).then(banks => {
                if (!approaching || !live() || !fx()) return;
                const path = chargeTurn(banks,f,timing.approach);
                if (path.length) void mover.piece.turn(path,null,{pace:factor()});
              });
            }
            await advance(victimSq,timing.approach,hop,TILE_SIZE*chore.stopShortRatio);
            approaching = false;
          }
          if (!live()) break;
          if (piece==='paladin' && !(armed && gesture())) void mover.piece.play(stillFor(mover),{ immediate:true });
          const shot = choice && pixels?.shoot(choice, mover.piece, victim!.piece);
          // A painted blow brings its own time to the contact, and the sound, the flash and the held frame come with it. Fast, a power and a card keep theirs.
          const windup = shot ? (shot.film.contact - shot.film.from) * factor() : victim && step.kind !== 'shove' && !archer && !ranged && !stands && !dive && !cast && !powerVfx && action.to !== at && factor() === 1 && fx() ? pixels?.windup(mover.piece, victim.piece, combo + i) : undefined;
          const contactMs = windup ?? (archer ? FEEL.archer.leadMs : 300) * factor();
          // The blow: the beat's held frame and thump; a Beast bite by its place in the chain (tiers 1, 2, 3).
          const beat = contacts[i], tier = piece === 'beast' && !ranged && step.kind !== 'shove' ? beastComboChoreography(combo + i) : null;
          const hit = { hitStopMs: tier?.hitStopMs ?? beat?.hitStopMs ?? chore.hitStopMs, thump: tier?.cameraThump ?? beat?.thump ?? chore.cameraThump, dir: beat?.dir };
          const swing = piece==='knight' || piece==='paladin';
          const flank = hit.dir && fallSpace(before.board, victimSq, scene.flipped, hit.dir, swing);
          let held = 0, landed = false;
          /** Two living figures: this pair has its own way to meet (PixelMeet.ts). */
          let meet: ReturnType<NonNullable<typeof pixels>['meet']>, medal: Medal | undefined;
          // The victim's hit sound and its death (PaperDefeat: crush, impale, thrown, bite or cut, by the captor).
          const defeat = () => {
            if (step.kind === 'shove' || !victim) return;
            // One hit sound for each victim (captureContact): the screen's impact, the Beast's bite or the arrow's hit.
            const heard = () => {
              if (live()) movement?.strike();
              if (movement?.owns) {
                options.sceneHooks?.onCaptureContact?.(victimSq, fx(), true, ...medal ? [medal] : []);
                return;
              }
              captureContact({ piece, ranged, combo: combo + i, square: victimSq, animated: fx(), medal, hook: options.sceneHooks?.onCaptureContact, cues, sound });
              foley.capture();
            };
            if (meet?.script.silent) { options.sceneHooks?.onCaptureContact?.(victimSq, fx(), true, ...medal ? [medal] : []); sound.contact(true, { combo: combo + i, pieceType: piece, kind: 'capture' }); } // nobody strikes: no hit
            else if (meet?.script.hit) others.push(wait(meet.script.hit * factor()).then(() => { if (!live()) { if (skipped && !undone && !disposed && !page.hidden) heard(); return; } meet!.contact(impact(hit.hitStopMs, hit.thump, hit.dir) / factor()); heard(); })); // the blow lands later
            else heard();
            cards.delete(victimSq); victim.piece.square = -1; dying.add(victim.piece);
            const gone = () => { if (dying.delete(victim.piece)) { scene.removePiece(victim.piece); victim.piece.dispose(); } };
            // Its painted collapse (collapse/<piece>/<army>): the move waits until the figure is down, not for its fade.
            const key = collapseOf(victim), painted = momentFor(victim, key);
            const mode = defeatModeOf(piece);
            const blow = key && hit.dir ? { ...hit.dir, flank, mode, force: tier?.recoilScale ?? 1, endRank:victimSq<8 || victimSq>=56,
              arrow: archer ? clearBehind(before.board,at,victimSq) : undefined, swing } : undefined;
            if (painted) {
              let down!: () => void;
              const isDown = new Promise<void>(r => { down = r; });
              const floor = () => { if (live() && fx()) juice('landing-dust', { toSquare: victimSq, victim: victim.piece }); };
              void victim.piece.triggerCollapse(painted, { ...collapsePace(), blow, onFloor: floor, onDown: down }).then(() => { down(); gone(); });
              others.push(wait(isDown, 1800));
              return;
            }
            const w0 = squareToWorld(at, scene.flipped), w1 = squareToWorld(victimSq, scene.flipped);
            const fall = victim.piece.triggerDefeat(mode, w1.x - w0.x, w1.z - w0.z, Math.min(COLLAPSE_MS, DEFEAT_LIFE_MS[mode]) * factor(), blow).then(() => { if (!pixels?.linger(victim.piece, gone)) gone(); });
            others.push(wait(fall, 1800));
          };
          // The contact: the held frame, the thump, the hit sound and the death start in one tick (the contact beat's).
          const strike = () => {
            if (landed || !live()) return;
            landed = true;
            pixels?.contact(mover.piece);
            const bite = !pixels && tier && fx() && aim.bite(army);
            if (bite) void mover.piece.play(bite, { durationMs: bite.durationMs * factor(), immediate:true });
            cast?.hit(victimSq);
            if (archer && !movement?.owns) cues.archerHit();
            if (fx() && !meet?.bout.shot && !meet?.script.hit && !meet?.script.silent) held = impact(victim && step.kind !== 'shove' && pixels?.lit(victim.piece) ? 0 : hit.hitStopMs, hit.thump, hit.dir); // the painted light of a fall is not held
            meet?.contact(held / factor());
            defeat();
          };
          if (archer && fx() && !movement?.owns) cues.archerDraw();
          if (archer && shot && !movement?.owns) void wait((shot.film.by.marks.release ?? 0) * factor()).then(() => { if (live()) cues.archerRelease(); });
          let contact: Promise<void>;
          if (cast?.fixed && fx()) {
            // Death Touch closes the king's hand on the same contact clock as the old strike.
            contact = wait(cast.contact ?? Math.max(contactMs,leadOf(powerVfx ?? strikeVfx)*factor()));
          } else if (fx()) {
            // The power or card wins the contact (once); else the piece's own strike (the archer's golden arrow, the Beast's tier).
            const id = powerVfx && !burstShown && !ranged ? powerVfx : tier && vfx.hasTimeline(tier.vfx) ? tier.vfx : strikeVfx;
            // A Knight arrives on the very tick his steel lands. His approach is the attack.
            if (dive && !shot) others.push(glide(mover.piece, at, victimSq, Math.max(contactMs, leadOf(id)*factor()),
              TILE_SIZE*dive.height, TILE_SIZE*chore.stopShortRatio, TILE_SIZE*dive.bow));
            if (id === powerVfx) { showPower(); playMirror(); }
            let contactBeat = 'contact';
            try { if (vfx.timeline(id).beats.contact == null) contactBeat = 'impact'; } catch { /* the play below throws the same */ }
            let hitBeat!: () => void;
            const struck = new Promise<void>(r => { hitBeat = r; });
            // The hit-stop starts in the tick of the contact beat, so the held frame is the contact frame.
            // Under a drawn power, each piece strikes at the same moment.
            const lead = leadOf(id), rate = shot ? Math.min(factor(), contactMs / lead) : factor() * (pixels && cast && !ranged ? Math.min(1, 300 / lead) : 1);
            const delayMs = Math.max(0, contactMs - lead*rate);
            const effect = vfx.play(id, { striker: mover.piece, whole: !!shot, flank, pace: rate, actor: ranged ? mover.piece : undefined, victim: victim?.piece, fromSquare: at, toSquare: victimSq, delayMs, onBeat: b => {
              if (b === 'leap' && live() && !movement?.owns) cues.windUp(id, combo + i);
              if (b === 'release' && archer && !shot && live()) { if (!movement?.owns) cues.archerRelease(); pixels?.contact(mover.piece); }
              if (b === contactBeat) { strike(); hitBeat(); }
              if (b === 'clatter' && !movement?.owns && victim && armour && live() && fx()) foley.clatter(typeOf(victim.piece.pieceCode) === R);
            } });
            if (pixels && victim) {
              const drawnBeat = archer && !shot ? effect.beatDelayMs('release') : null;
              const holds = Math.min(HIT_STOP_MAX_MS, Math.max(0, shot || pixels.lit(victim.piece) && step.kind !== 'shove' ? 0 : hit.hitStopMs)) / factor(), many = victims.length;
              // A power or a card has its own picture. Only a Control shot is the plain blow of another figure.
              if (!cast && !powerVfx || ranged && !archer) meet = pixels.meet({ push: step.kind === 'shove', from: at, square: victimSq, board: before.board, flipped: scene.flipped, ply: before.ply,
                lead: delayMs + (effect.beatDelayMs(contactBeat) ?? contactMs), pace: factor(), shot, home: ranged || stands || action.to === at, lent: ranged && !archer, combo: combo + i, many, calm: timing.follow, step: timing.step, held: holds }, mover.piece, victim.piece);
              const follow = (Math.max(timing.follow, (meet?.stay ?? 0) - holds) + timing.step) * factor(); medal = meet?.medal(follow); treads = !!meet && !!pixels.treads(mover.piece, victim.piece, combo + i);
              pixels.swing(mover.piece, victim.piece, delayMs + (drawnBeat ?? effect.beatDelayMs(contactBeat) ?? contactMs), follow, ranged || stands, step.kind === 'shove', meet);
            } else if (armed && !tier) {
              const lead = delayMs + (effect.beatDelayMs(contactBeat) ?? contactMs);
              void playSwing(mover.piece,effect,lead,() => live() && fx() && !landed ? gesture() : null,warming);
            }
            // The timeline's contact beat leads; the wall clock only backs it up (a beat that never comes).
            contact = wait(struck, contactMs + (ranged ? 1200 : 400));
          } else {
            if (archer && !movement?.owns) cues.archerRelease();
            contact = wait(0);
          }
          if (movement && victim && step.kind !== 'shove') {
            const lead = (meet?.bout.lead ?? contactMs) / factor() + (meet?.script.hit ?? 0);
            movement.swing(pieceNameOf(victim.piece.pieceCode), lead, combo + i, choice?.name, meet);
            if (meet) followDrawings();
          }
          await contact;
          if (!live()) break;
          strike();
          if (step.kind === 'shove') {
            // The Ogre's slam: its own cue and the shove timeline; the victim skids back against the push and lands in dust.
            const ogre = piece === 'ogre';
            if (ogre) { cues.ogreShove(); sound.contact(true); } else sound.contact(false, { kind: 'shove', pieceType: piece });
            if (ogre && fx()) juice('ogre-shove', { actor: mover.piece, victim: victim?.piece, fromSquare: at, toSquare: victimSq });
            if (victim) {
              const to = step.victim.to, slide = step.beats.find(b => b.name === 'slide')?.dir;
              victim.piece.square = to;
              if (fx() && slide) { victim.piece.triggerSkidLean(slide.x, slide.z, ogre ? .22 : undefined); if (!meet) pixels?.shoved(victim.piece, slide.x, step.victim.from); }
              const own = meet; // he slides on his feet, as the pair says
              others.push((own?.script.slide ? glide(victim.piece, step.victim.from, to, own.script.slide * factor() - held, 0, 0, 0, () => own.way)
                : glide(victim.piece, step.victim.from, to, motionOn() ? TIMING.shoveSlide * factor() : 0, ogre && fx() ? TILE_SIZE*.61 : 0, 0, 0, feelEase(FEEL.ogre.slideEase))).then(() => {
                if (!live() || !fx()) return;
                if (!own) juice('landing-dust', { toSquare: to });
                scene.pulseTileDip(to);
              }));
            }
          }
          // The follow-through runs on the wall clock: it also waits out the held frame, so the next beat stays on the art.
          // The winner of a meeting waits a little longer, or he hides the one he hit.
          const follow = Math.max((fx() ? timing.follow * factor() : 0) + held, (meet?.stay ?? 0) * factor());
          if (follow > 0) await wait(follow, 1500);
          if (!live()) break;   // an undo in the middle of a chain: the piece stands where the position says
          // The beast pivots and hops onto the taken square before its next victim.
          if (shot && i < victims.length - 1) { mover.piece.square = victimSq; placeAt(mover.piece, victimSq); at = victimSq; }
          else if (!ranged && i < victims.length - 1) { mover.piece.square = victimSq; await glide(mover.piece, at, victimSq, motionOn() ? TIMING.chainGlide * factor() : 0, reduced ? 0 : TILE_SIZE * FEEL_PORT.beast.glideHop, 0, 0, feelEase(FEEL.beast.travelEase)); at = victimSq; }
        }
        if (live() && action.to !== at) {
          mover.piece.square = action.to;
          await advance(action.to,captureTiming(piece,1).step,piece==='knight' ? 0 : TIMING.settleHop*(chore.hopRatio || chore.walkHop || 0));
          if (!choice && !treads) land(mover, action.to); // a film, or a painted blow, shows how he comes down
        }
        if (live() && !sacrifices) void mover.piece.play(stillFor(mover),{ immediate:true });
      } else if (step.kind === 'quiet-move') {
        mover.piece.square = action.to;
        const arc = fx() && !burstShown && powerArc(powerVfx,action.from,action.to,scene.flipped);
        await travel(mover, action.from, action.to, facing, 1, 0, undefined, arc ? {
          overrideMs: arc.ms, curve: feelEase('smooth'),
          lift(rideMs) {
            movement?.stride?.(rideMs / factor());
            playMirror();
            burstShown = true;
            vfx.play(arc.id, { actor: mover.piece, toSquare: action.to, rideMs, pace: factor(),
              onBeat: b => { if (live() && b === (arc.earth ? 'impact' : 'cast')) showPower(); } });
            return arc.height;
          },
        } : { quiet: action, curve: moveCurve, stride(rideMs) {
          movement?.stride?.(rideMs / factor());
          if (cast?.stride) { showPower(); cast.stride(rideMs, () => where.get(mover.piece)?.z); return; }
          if (burstShown || !fx() || !isPowerStep(powerVfx)) return;
          playMirror(); showPower();
          vfx.play(powerVfx, { actor: mover.piece, toSquare: action.to, rideMs });
        } });
        if (live()) { movement?.land(); cast?.hit(action.to); }
        land(mover, action.to);
        if (live()) await turnBack(mover, facing);
      } else if (step.kind === 'promote') {
        await promote(cards.get(action.to) ?? mover, action.to, promoted(), live);
      } else if (step.kind === 'sacrifice') {
        // The Paladin gives itself up: its own cue (in place of a second hit), a sun halo, a soft held frame and thump.
        const film = fx() && mover.piece.square === action.to ? pixels?.kneels(mover.piece, filmed, factor()) : undefined;
        if (film) { // the approved film: he kneels first, and the sound comes with the light
          others.push((async () => {
            movement?.oath();
            await wait(film.light * factor()); if (!live()) return;
            if (!movement?.owns) cues.paladinSacrifice();
            sound.contact(true); pixels?.uncover(mover.piece, 100 * factor());
            await wait((film.end - film.light) * factor() - 17); if (!live()) return;
            for (const [sq, c] of cards) if (c === mover) cards.delete(sq);
            mover.piece.square = -1; dropCard(mover);
          })());
          continue;
        }
        cues.paladinSacrifice(); sound.contact(true);
        if (fx() && mover.piece.square === action.to) {
          const rises = pixels?.powers.moment('Paladin', action.to, factor() * SACRIFICE_PACE);
          pixels?.uncover(mover.piece, 200 * factor() * SACRIFICE_PACE); // he goes up from then on
          if (rises) rises();
          else juice('paladin-sacrifice', { toSquare: action.to, victim: mover.piece, pace: factor() * SACRIFICE_PACE });
          others.push(foldAway(mover, impact(SACRIFICE_HIT.hitStopMs, SACRIFICE_HIT.thump)));
        }
      }
    }
    if (live()) burst();
    await Promise.all(others.map(p => wait(p, 1800)));
  }

  /**
   * The mated King falls on the painted board's curve (PaperDefeat.kingFallAt, from fx-fallen.mjs): he rocks back from
   * the blow, goes over faster and faster, slams flat (the land beat: the play screen's impact, a thump, a tile dip, a
   * dust veil and his own flourish), rebounds and rests. Behind the thick veil his card becomes his painted lying figure.
   * Every beat runs in the card's own tick, so the slam, the sound and the dust share one frame. He stays down (layFallen).
   */
  function crown(square: number, act: CrownAct | 'rise', wait = 0, still = false) {
    // He plays on. A mark that stays would put him down again at the next redraw of this position.
    if (act === 'rise') { yielded = null; pixels?.cancel(); return; }
    const card = cards.get(square);
    if (act === 'yield') {
      if (atKnee() || !position) return;
      yielded = { square, ply: position.ply };
    }
    if (!pixels || !card || card.symbol) return;
    if (!still && motionOn() && !stillBoard()) pixels.perform(card.piece, act, factor(), wait);
    else if (act === 'yield' || act === 'fall') pixels.fallen(card.piece, act);
  }
  async function layKing(square: number, animated: boolean, own: number, still = false): Promise<void> {
    const live = () => own === generation && !skipped && !disposed;
    const card = cards.get(square);
    if (!card || !live()) return;
    const side = colorOf(card.piece.pieceCode) as Color, design = kingDesignOf(rules, side);
    const bow = planCheckmateBow(design, scene.cardLean), plan = kingFallPlan(design), key = bowKey(design, card.army);
    const down = fallen = { square, code: card.piece.pieceCode, angle: bow.fallAngle, roll: bow.roll, design, side, swapped: false, key, bow: null as MomentBank | null };
    // The solo result owns the moving close-up. Keep its final pose on the board, including a restored result.
    if (!pixels && !card.symbol && options.soloResult?.()) {
      const current = () => !disposed && fallen === down && cards.get(square) === card && !card.symbol;
      const king = rules.rules.kings[side]?.king ?? PLAIN_KINGS[side];
      layFallen();
      void kneelingPose(cache, king, !!side, boardHeightOf(stillFor(card)), current).then(art => {
        if (art && current() && fallen) { fallen.bow = art; layFallen(); }
      }).catch(() => {});
      return;
    }
    if (still) { layFallen(); return; } // Review restores the last pose, without another blow or cue.
    if (card.symbol) { layFallen(); options.sceneHooks?.onKingImpact?.(square, false); return; } // A symbol lies down at once, with the sound and the pulse.
    // His painted bow: its sheet loads with the mating move (movesSheets); a late one waits a little here.
    if (!card.symbol && !momentFor(card, key)) await wait(loadSheet(key), 400);
    if (!live() || cards.get(square) !== card) return;
    down.bow = momentFor(card, key);
    if (down.bow) { await bowKing(card, square, design, down.bow, animated, live); return; }
    if (!card.symbol) void loadFallen(design, side);   // his lying figure loads while he falls
    const { hz, zeta } = leanSpringOf(bow.spring);
    card.piece.setLeanSpring(hz, zeta);
    if (!animated) {
      layFallen();
      options.sceneHooks?.onKingImpact?.(square, false);
      return;
    }
    // A win over the Bot shows its king from near, and a little slower. The whole of it stays under the result's 3 s. A loss
    // has less time (the 3 s start with the Bot's move), so it stays small.
    const near = pixels && !card.symbol && side !== (scene.flipped ? 1 : 0) && options.soloResult?.(), slow = factor() * (near ? 1.2 : 1);
    // His own film goes on after he is on the ground, but the winner does not wait for the end of it.
    const lands = card.symbol ? undefined : pixels?.falls(card.piece).down; let stands!: () => void; const grounded = new Promise<void>(done => { stands = done; });
    const drawn = card.symbol ? undefined : pixels?.topple(card.piece, slow, () => {
      stands();
      if (!live()) return;
      options.sceneHooks?.onKingImpact?.(square, true);
      scene.kickCamera(KING_LAND.thump);
      scene.pulseTileDip(square, KING_LAND.dip);
      vfx.play('landing-dust', { toSquare: square, victim: card.piece });
    });
    if (drawn) {
      /** The one who gives mate bows. */
      const salute = (from = 0) => { const last = cards.get(moved); if (last && !last.symbol && typeOf(last.piece.pieceCode) !== K && colorOf(last.piece.pieceCode) !== side) pixels?.salute(last.piece, card.piece, factor(), from); };
      // The winner waits for the knee to meet the stone.
      const king = [...cards].find(([, c]) => typeOf(c.piece.pieceCode) === K && colorOf(c.piece.pieceCode) !== side)?.[0];
      const close = near ? pixels?.closeOn(element, square, factor()) : undefined;
      if (!close) {
        salute();
        if (king != null) crown(king, 'cheer', lands! + 160);
        return drawn;
      }
      const end = () => { skips.delete(end); close.end(); };
      skips.add(end);
      await (lands === KNEEL_MS ? drawn : Promise.race([drawn, grounded]));
      if (!live()) { end(); return; }
      // The board steps back to the winner, who raises his arms.
      const back = close.back();
      salute(820);
      if (king != null) crown(king, 'cheer');
      await wait(back + 170 * factor()); // his arms are up; he goes on while the result comes
      end();
      return;
    }
    const crownPos = card.piece.crownWorldPosition();
    const w = squareToWorld(square, scene.flipped), body = scene.boardGroup.localToWorld(new Vector3(w.x, BOARD_Y + 0.05, w.z));
    // The timeline runs on the scene clock, as the card: a pace other than normal plays a copy with its beats scaled.
    let id = checkmateVfxId(design);
    const pace = factor();
    if (pace !== 1) {
      const paced = `${id}@${pace}`;
      if (!vfx.timelineIds.includes(paced)) vfx.register({ ...checkmateTimeline(id.slice('checkmate-'.length), pace), id: paced });
      id = paced;
    }
    vfx.play(id, { toSquare: square, victim: card.piece, anchors: { impact: crownPos, body } });
    let landed = false;
    const at = (ms: number) => kingFallAt(plan, ms);
    await card.piece.driveFall(plan.restMs * factor(), u => bow.fallAngle * at(u * plan.restMs).fall, u => bow.roll * Math.max(0, at(u * plan.restMs).fall), u => {
      if (!live()) return;
      const ms = u * plan.restMs, now = at(ms);
      if (!landed && now.landed) {
        landed = true;
        options.sceneHooks?.onKingImpact?.(square, true);
        scene.kickCamera(KING_LAND.thump);
        scene.pulseTileDip(square, KING_LAND.dip);
      }
      if (fallen && !fallen.swapped && now.swapped) { fallen.swapped = true; showFallen(); }
    });
    if (!live()) return;
    if (fallen) { fallen.swapped = true; showFallen(); }
    // The dust clears and his flourish ends (DEMISE).
    await wait((plan.demiseMs - plan.restMs) * factor());
  }

  /**
   * The mated King's painted bow: he bows his head and goes down on one knee over the pack's 1400 ms (at the pace). The
   * knee meets the floor at BOW_KNEEL: the play screen's impact, a thump, a tile dip, and his element's flourish and dust
   * at his feet (the checkmate timeline without its veil, its land beat moved to the knee). He stays on his knee
   * (layFallen). Reduced motion: the last frame at once.
   */
  async function bowKing(card: Card, square: number, design: string, painted: MomentBank, animated: boolean, live: () => boolean): Promise<void> {
    if (!animated) { layFallen(); options.sceneHooks?.onKingImpact?.(square, false); return; }
    const playMs = painted.durationMs * FEEL_PORT.bowLengthScale * factor(), kneelMs = playMs * BOW_KNEEL, plan = kingFallPlan(design);
    const crownPos = card.piece.crownWorldPosition();
    const w = squareToWorld(square, scene.flipped), body = scene.boardGroup.localToWorld(new Vector3(w.x, BOARD_Y + 0.05, w.z));
    const pace = factor() * (kneelMs / plan.impactMs), base = checkmateVfxId(design), id = `${base}@bow${pace.toFixed(3)}`;
    if (!vfx.timelineIds.includes(id)) {
      const spec = checkmateTimeline(base.slice('checkmate-'.length), pace);
      vfx.register({ ...spec, id, tracks: spec.tracks.filter(t => t.id !== 'veil') });
    }
    vfx.play(id, { toSquare: square, victim: card.piece, anchors: { impact: crownPos, body } });
    let landed = false;
    await card.piece.playBow(painted, playMs, u => {
      if (landed || !live() || u < BOW_KNEEL) return;
      landed = true;
      options.sceneHooks?.onKingImpact?.(square, true);
      scene.kickCamera(FEEL_PORT.bowThump);
      scene.pulseTileDip(square, KING_LAND.dip * 0.6);
    });
  }

  const muster: Stage = {
    scene, cards,
    begin() {
      if (disposed || contextLost || busy || symbols || !position) return false;
      endIntro();
      return true;
    },
    extra: (square, code) => makeCard(square, code, false),
    drop: dropCard,
    rest: stillFor,
    async walk({ character, army }, dx, dz) {
      return travelBankOf(await loadBanks(character, army), character, facingOf(dx, dz));
    },
    stride: (piece, dx, steps, u) => pixels?.stride(piece, dx, steps, u),
    dust: square => juice('landing-dust', { toSquare: square }),
    clear() { vfx.clear(); scene.requestRender(); },
  };
  stages.set(element, muster);

  function finish() {
    muster.finish?.();
    if (busy) pixels?.cancel(false, true);
    aim.cancel();
    setHover(null);
    if (busy || !ready) clearSelectionLift();
    if (ready?.last) void ready.card.piece.play(ready.last);
    score?.cancel(); score = undefined; stopCues(); skipped = true; scene.tempo = 1;
    for (const end of [...skips]) end();
    skips.clear();
    vfx.clear(); scene.clearHitStop(); (pixels?.powers ?? decrees.stage)?.skip();
    if (options.liveInput && busy) { generation++; busy = false; syncPieces(true); syncEffects(false); applySelection(true); applyWait(); }
    else if (busy) layFallen();   // a cut fall ends flat, with no motion
  }
  /** A context that stays lost for 3 s on a visible page goes to the host. A hidden page waits: a phone restores the context when the page comes back. */
  function reportLost() {
    clearTimeout(lostTimer);
    if (contextLost && !disposed && !page.hidden) lostTimer = setTimeout(() => { if (contextLost && !disposed) options.onArtError?.('webgl-context-lost'); }, 3000);
  }
  const hideMovement = () => { lightAtRest(); if (page.hidden) { stopCues(); finish(); } reportLost(); };
  page.addEventListener('visibilitychange', hideMovement);

  const board: Board = {
    setFigures,
    async ready() {
      const urls = [...cards.values()].map(c => c.standIn?.url ?? c.piece.currentBank?.frames[0].url).filter((u): u is string => !!u && !u.startsWith('symbol:'));
      // Every figure can be read as soon as the small sheet is decoded; without it the letters stand there (StandIn.ts).
      // A good line brings the stills in the same moment.
      const asked = Promise.allSettled(urls.map(u => cache.load(u, { figure: true })));
      if (!pixels) await wait(smallFigures());
      await wait(asked, STILLS_MS);
      if (disposed || contextLost) throw new Error('WebGL context lost before first papercraft frame.');
      // Draw what has come by now before the page shows the board. With the sheet of Pixel the first picture of a slow phone
      // comes 0.1 s after its draw, and the page stood there without a board: the second draw follows it.
      const drawn = scene.stats.draws + (pixels ? 2 : 1);
      for (let i = 0; i < 30 && scene.stats.draws < drawn && !disposed && !contextLost; i++) { scene.requestRender(); await frame(); }
      if (contextLost || (!disposed && scene.stats.draws === 0)) { endIntro(); throw new Error('Papercraft board failed to draw its first frame.'); }
      if (!disposed) pixels?.prepare(marks);
      if (!disposed) seatTimer = setTimeout(seat, SEAT_MS);
      void asked.then(seat);
      if (introArmed && !disposed && position) introWhenSeen();
    },
    setSkin() { return Promise.resolve(); },   // the tiles keep their stone-paper print; the painted board picture is not a tile skin
    setPosition(next, context = rules) {
      muster.finish?.();
      // The local tap has just skipped playback. An unchanged view only
      // needs to put the selected card down. Leave the other tracks alone.
      if (skipped && ready && selection[2].length && context===rules && !busy && !fallen && !intro && !introArmed &&
          !dying.size && !effects.size && !Object.keys(lit).length && !vfx.active && sameLineup(position,next)) {
        selection = [null, [], []]; applySelection(true);
        return;
      }
      // A replay shows the end of a move that it has just played: a living figure may still end his fall there.
      const same = !busy && !skipped && !fallen && context === rules && sameLineup(position, next);
      if (!same) { if (busy) score?.cancel(); score = undefined; }
      pixels?.cancel(same, context === rules && sameLineup(position, next));
      picker.cancelDrag();
      syncPickTarget();
      setHover(null);
      stopCues(); scene.tempo = 1; for (const end of [...skips]) end(); skips.clear(); vfx.clear(); scene.clearHitStop();
      generation++; busy = false; effects.clear();
      // A new game, an undo or a jump ends a Beast chain; the next bite's own position keeps it.
      if (context !== rules || next.ply === 0 && position?.ply) { vfx.newMatch(); pixels?.match(); greeted.clear(); }
      if (beastChain && (next.ply < beastChain.ply || context !== rules || next.board[beastChain.at] !== beastChain.value)) beastChain = null;
      if (context !== rules) yielded = null;
      if (fallen && (next.board[fallen.square] !== fallen.code || !mated(next, context))) fallen = null;
      position = structuredClone(next); rules = context;
      if (motionOn() && !symbols) {
        if (pixels && options.armourSounds !== false) frames.warmWalk(P);
        if (context.rules.hands.some(hand => hand.includes('GiftRing'))) frames.warmGift();
        if (context.rules.hands.some(hand => hand.includes('CrashLanding'))) void prepareCue('crash-b');
      }
      stills.retry();
      decrees.position(context, next); pixels?.powers.position(context);
      movableCache = { pos: null, squares: new Set() };
      kings = [kingDesignOf(rules, 0), kingDesignOf(rules, 1)];
      lit = {};
      shownSelection = JSON.stringify([null, [], []]); selection = [null, [], []];
      if (intro || !introArmed) endIntro();   // a pop-up that runs ends; one that waits for its first frame waits on
      syncPieces(true, false, same); syncEffects(false); applySelection(true);
      holdIntro();
    },
    async play(action: BoardAction, after?: Position, onStand?: () => void, placed = false): Promise<Playback> {
      muster.finish?.();
      if (!position) throw new Error('Set a position before playback.');
      if (busy) throw new Error('The board already plays an action.');
      setHover(null);
      releasePose();
      pixels?.rest(true);
      const own = generation, before = position, start = performance.now();
      busy = true; skipped = undone = plainMove = false;
      // The page round the board can wait for the landing of a piece (interface/motion/match.ts).
      if (!placed && motionOn() && !('kind' in action) && !action.power && action.from !== action.to) element.dataset.walks = '';
      activeCaptures = 'kind' in action ? [] : action.shove ? [action.shove.from] : action.captures;
      // Only the computer (or a replay) plays during the pop-up (a tap ends it): its move waits for the cards to stand.
      if (intro) { const left = intro.plan.uprightS - intro.t; if (left > 0) await wait(left * 1000, left * 1000); }
      endIntro();
      if (!('kind' in action)) { fallen = null; moved = action.to; }
      const releaseSheets = !pixels && !('kind' in action) && motionOn() ? holdSheets(movesSheets(before, action, after)) : () => {};
      if (options.liveInput && !('kind' in action)) position = structuredClone(after ?? rules.makeMove(before, action));
      try {
        if ('kind' in action) {
          if (action.kind === 'check') { lit = { check: action.square }; drawMarks(true); snd.check(); }
          else await layKing(action.square, motionOn() && !reduced, own, action.still);
        } else {
          score = pixels && !symbols && !page.hidden && !contextLost ? scoreMove(rules, before, action, factor(), frames) : undefined;
          const walking = frames.beginWalk(before.board[action.from], action, !!pixels && motionOn() && !placed && options.armourSounds !== false, kings[before.turn]);
          const silent = walking || action.power === 'freeze' || action.power === 'giftring' || score?.owns;
          const chain = nextBeastChain(beastChain, before, action);
          beastChain = chain.chain;
          // With no travel, keep the element with the result. A stationary cast
          // must not fall back to the generic ranged sound (the Archer's bow).
          const instant = (reduced || pace === 'off') && !symbols && !page.hidden && !contextLost && kingDesignOf(rules,actorOf(before,action));
          const cast = instant && playsElementCue(action,actionVfxOf(rules,before,action,instant),'card-mirrorb');
          if (instant && cast && !score?.power) cues.kingElement(instant);
          const sound = moveSound(before, action, rules, pace !== 'off' && !symbols, () => own === generation, options.armourSounds !== false, silent, !!(motionOn() || cast) && sceneOwnsLaunch(before, action));
          let handled = false;
          try {
            // The player's hand has carried the piece already: it only lands, it does not walk there again.
            if (placed && motionOn()) { if (score?.owns) score.result(chain.combo); else foley.place(); }
            else if (motionOn()) { await animate(before, action, sound, own, chain.combo); if (own === generation && !skipped && !score?.owns) foley.place(); }
            // No frames: the play screen still hears each capture (as the painted board's animateMove).
            // One impact for the whole move: a later victim of a chain (no frames, so no gap) asks for no second sound.
            else {
              score?.result(chain.combo);
              if (!symbols) (pixels?.powers ?? decrees.stage)?.still(before, action);
              action.captures.forEach((square, i) => { handled = options.sceneHooks?.onCaptureContact?.(square, false, !!score?.owns || i > 0) === true || handled; });
            }
          } finally { sound.finish(); }
          // A blow the animation did not reach (no frames, a skip); once struck, contact() plays nothing more.
          sound.contact(handled, { combo: chain.combo, pieceType: pieceNameOf(before.board[action.from] ?? 0) });
          delete element.dataset.walks;
          if (own === generation) onStand?.();
          if (own === generation) {
            position = structuredClone(after ?? rules.makeMove(before, action));
            lit = {};
            syncPieces(skipped || placed || !motionOn(), motionOn() && !reduced && !placed);
            if (placed && !('kind' in action) && motionOn() && !reduced) { cards.get(action.to)?.piece.triggerLandingSettle?.(1); scene.pulseTileDip(action.to); juice('landing-dust', { toSquare: action.to }); }
            syncEffects();
          }
        }
        const durationMs = performance.now() - start;
        if (!page.hidden && !contextLost) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([frame(), new Promise<void>(r => { timer = setTimeout(r, 100); })]);
          clearTimeout(timer);
        }
        return { durationMs, blockedMs: performance.now() - start, skipped: skipped || own !== generation };
      } finally { delete element.dataset.walks; releaseSheets(); if (own === generation) { busy = false; scene.tempo = 1; applySelection(true); applyWait(); } }
    },
    showEffect(kind, square, turns = 1) {
      if (!position?.board[square] || !Number.isInteger(turns) || turns < 1) throw new Error('A mark needs a piece and a positive turn count.');
      effects.set(square, { kind, turns }); syncEffects(); foley.state(kind === 'frozen' ? 'freeze' : 'ward');
      const by = kind === 'frozen' ? colorOf(position.board[square]) ^ 1 : colorOf(position.board[square]);
      return rules.markKind((by ^ 1) as Color, by as Color, kind === 'protected') !== '';
    },
    clearEffect(square) { if (square == null) effects.clear(); else effects.delete(square); syncEffects(false); },
    foresee(move) {
      const slice = () => { if (disposed || busy || !position || !motionOn() || contextLost || pixels?.foresee(position, move, 3) !== false) return; setTimeout(slice, 16); };
      setTimeout(slice, 150); // The card has left the hand, and the board stands as before it.
    },
    setMotion(speed, reducedMotion = null) {
      pace = speed;
      reduced = reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
      lightAtRest();
      if (pace === 'off' || reduced) score = undefined;
      if (pace === 'off') stopCues();
      syncMotion();
      syncFoley();
      if (motionOn()) pixels?.wake();
    },
    skip(counts = true) { undone ||= !counts; finish(); }, // Undo: the blow that has not landed never sounds
    // The player goes on before the figure stands: nobody is cut in the air. Without its own film a move of the Paper board has too many clocks for it.
    rush() {
      if (!busy || !plainMove || skipped || !pixels || !motionOn()) return false;
      if (scene.tempo === 1) { scene.tempo = 2; scene.clearHitStop(); for (const hurry of [...hurries]) hurry(); }
      return true;
    },
    // The play screen's hold (the checkmate's 90 ms): the scene's ticks stop, then go on.
    pause() { pixels?.hush(); scene.setPaused(true); },
    resume() { scene.setPaused(false); scene.requestRender(); },
    setSymbols(next) {
      muster.finish?.();
      if (busy) finish(); // a running capture would leave its new card on the board
      releasePose();
      symbols = next && symbolSet(next);
      scene.pixels = symbols ? undefined : pixels; marks.signs = !!pixels;
      syncFoley();
      syncMotion();
      if (next) stopCues();
      if (position) { syncPieces(true); if (pixels) syncEffects(false); applySelection(true); }
    },
    highlight(h) { lit = h ?? {}; drawMarks(); },
    mark(m) { if (options.plainMarks) { plain = m; drawMarks(); } },
    select(square, targets = [], captures = []) {
      const isNew = square != null && square !== selection[0];
      const isArrangementRing = square != null && !!plain?.rings.some(r => r.square === square && r.role === 'target' && !r.shape);
      const immovableTap = isNew && targets.length === 0 && captures.length === 0 && cards.has(square!) && !isArrangementRing && (!position || !movableSquares().has(square!));
      if (isNew) pixels?.hush();
      if (isNew && cards.has(square!)) foley.select();
      if (isNew && position && pixels && motionOn() && options.armourSounds !== false) frames.warmWalk(position.board[square!], kings[colorOf(position.board[square!])]);
      // The painted collapses its captures would play load now (a Paladin that may give itself up: its own too).
      if (!pixels && isNew && motionOn()) {
        const keys = new Set(captures.map(sq => cards.get(sq)).map(c => c && collapseOf(c)));
        const self = cards.get(square!);
        if (self && captures.length && pieceNameOf(self.piece.pieceCode) === 'paladin') keys.add(collapseOf(self));
        for (const k of keys) if (k) void loadSheet(k);
      }
      if (square != null && cards.get(square)?.piece.rising && (intro || introArmed)) cards.get(square)!.piece.standNow();
      selection = [square, targets, captures]; applySelection();
      if (immovableTap) shudderPiece(square!);
    },
    hold(square) { if (square !== waiting) { pixels?.hush(); waiting = square; applyWait(); } },
    rally(squares) { if (pixels && !symbols && !reduced && motionOn()) for (const [square, wait] of squares) cards.get(square)?.piece.hop(wait); },
    back(from, to) {
      const piece = cards.get(to)?.piece;
      if (!piece || !pixels || symbols || reduced || !motionOn()) return false;
      const { x, z } = squareToWorld(from, scene.flipped);
      piece.comeFrom(x, z, cards.has(from));
      return true;
    },
    crown: (square, act, still) => crown(square, act, 0, still),
    arrive(delays, ms = 900) {
      if (!delays.size) { scene.setReducedMotion(true); void scene.arrive(null, 1); scene.setReducedMotion(reduced); return; }
      const seconds = new Map([...delays].map(([sq, d]) => [sq, d / 1000]));
      void scene.arrive(seconds, ms);
    },
    dispose() {
      if (disposed) return;
      muster.finish?.();
      stages.delete(element);
      setHover(null);
      endIntro();
      releasePose();
      aim.cancel();
      disposed = true; generation++; busy = false;
      stopCues(); for (const end of [...skips]) end(); skips.clear(); clearTimeout(lostTimer); scene.clearHitStop();
      page.removeEventListener('visibilitychange', hideMovement);
      offStates(); offVfx(); offScore(); offSound(); foley.dispose(); stills.dispose(); clearTimeout(seatTimer);
      pixels?.dispose();
      decrees.dispose(); picker.dispose(); marks.dispose(); states.dispose(); vfx.dispose();
      for (const p of dying) p.dispose();
      dying.clear(); cards.clear();
      // a newer board that shares the cache keeps its GPU frames; else free them before the context goes
      if (cache.renderer === scene.renderer) cache.releaseGpu();
      scene.dispose(); runtime.dispose();
      delete element.dataset.calm;
      delete element.dataset.figures;
      delete element.dataset.engine;
      element.replaceChildren();
      if ((globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard === debug) delete (globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard;
    },
    flip(black) {
      if (black === scene.flipped) return;
      muster.finish?.();
      setHover(null);
      if (intro) endIntro();
      const smooth = scene.stats.draws > 0 && !reduced && pace !== 'off';   // the first flip, before any frame, is instant
      scene.flip(black, smooth);
      if (smooth) foley.flip();
      where = new WeakMap();
      syncEffects(false);
      drawMarks();
    },
    setCoordinates(shown) { scene.setCoordinates(shown); },
  };
  // Diagnostics for the browser checks: draw counts (0 at rest), the engine and the card count.
  const debug = {
    engine: 'papercraft', moments, stats: scene.stats, pieces: () => cards.size, profile: scene.profile, busy: () => busy, scene, states, vfx, board, cache, picker, marks,
    /** The start-of-game pop-up: its option, whether it runs, and a restart from flat (the capture tools). */
    intro: {
      get option() { return introOption; },
      running: () => !!intro || [...cards.values()].some(c => c.piece.rising),
      restart(option: IntroOption = introOption) { introOption = option; for (const card of cards.values()) card.piece.holdFlat(true); return startIntro(option); },
      end: () => endIntro(),
    },
    /** The side of one block of the pixel board in CSS px; 0 while another board is on show. */
    block: () => scene.pixels?.block ?? 0,
    /** Client px of a square's centre on the tiles, or `up` world units above it (a card's body). `still` leaves out
     *  the close-up of a capture and the turn of the board to the other side. */
    screenOf(square: number, up = 0, viewport?: DOMRect, still = false) {
      const w = squareToWorld(square, scene.flipped), at = new Vector3(w.x, BOARD_Y + up, w.z);
      const v = (still ? at : scene.boardGroup.localToWorld(at)).project(scene.camera);
      if (still) atRest(scene.camera, v);
      const r = viewport ?? scene.canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
  };
  (globalThis as { __kdPaperBoard?: unknown }).__kdPaperBoard = debug;
  return board;
}
