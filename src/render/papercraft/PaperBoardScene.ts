// The papercraft board, its evening light rig and the render-on-demand loop (no draws at rest).
import * as THREE from 'three';
import { O, P, R, typeOf } from '../../rules/engine';
import { bankScale } from '../painted/character-runtime.mjs';
import { PIECE_STILLS } from '../painted/piece-stills.mjs';
import { enableSoftShadows, paperLights, paperMaterial, paperTextures, PAPER_LIGHT, type PaperLightRig, type PaperTextureSet } from './lib/paperkit-3d.js';
import type { PaperPost } from './lib/paper-post.js';
import { Spring } from './lib/paper-motion.js';
import { landscape } from '../lands/pick';
import { paintingFailed } from '../lands/fit';
import { detectDeviceProfile, PHONE_MAX_WIDTH } from './DeviceTier';
import { CARD_THICKNESS, DEFAULT_FRAMELESS, DEFAULT_PIECE_SCALE, FOOT_OFFSET_Z, sharedSpriteCache, UNITS_PER_BOARD_PX, type SpriteTextureCache } from './AnimatedPaperPiece';
import { edge } from '../lands/light';
import { inlay, landing } from './Stonework';
import { sunset } from './Sunset';
import { footLight, addFootLight, type GroundedPiece } from './FootLight';
import type { BoardFit } from './BoardFit';
import { CAMERA_PITCH_DEG, DEFAULT_CARD_LEAN, DEFAULT_Y_SCALE, Y_SCALE_RANGE } from './CardPose';
import { BOARD_HALF, BOARD_SIZE, BOARD_Y, PAPER_BG, springImpulse, squareToWorld, TILE_SIZE, type DeviceProfile, type PaperPieceHandle, type PaperSceneHost } from './types';
import { FEEL_PORT } from './feel-mix';
import { onePixel } from './PixelGrid';

const settled = (s: Spring): boolean => {
  if (Math.abs(s.x - s.target) < 2e-4 && Math.abs(s.v) < 2e-3) { s.x = s.target; s.v = 0; return true; }
  return false;
};
/** The loop's clock: one step is at most STEP_S, and one frame moves it at most MAX_FRAME_S (a tab that comes back). */
export const STEP_S = 0.05, MAX_FRAME_S = 0.25;
/**
 * Move the clock by `seconds` in steps of at most STEP_S while `step` reports motion. A slow frame (a slow GPU or
 * software rendering) moves the board by the real time: the springs stay stable, and a short move takes few frames.
 * True when the last step moved.
 */
export function advanceClock(seconds: number, step: (dt: number) => boolean): boolean {
  let left = Math.min(MAX_FRAME_S, Math.max(0, seconds)), active: boolean;
  do { const dt = Math.min(STEP_S, left); left -= dt; active = step(dt); } while (left > 1e-6 && active);
  return active;
}
const smoother = (u: number): number => { u = Math.min(1, Math.max(0, u)); return u * u * u * (u * (u * 6 - 15) + 10); };
const clampTo = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Spike D's 4-unit square scaled to TILE_SIZE. */
const S = TILE_SIZE / 4;
const DEG = Math.PI / 180;
export const TILE_FACE = TILE_SIZE * 0.978;          // the grout gap between tiles
export const TILE_THICKNESS = 0.16 * S;
export const MAX_TILE_LIFT = FEEL_PORT.tileLift;    // ~3.1 mm at 1 unit = 1 cm
/** The longest hit-stop (ms): a held impact frame longer than this reads as a stall, not a hit. */
export const HIT_STOP_MAX_MS = 100;
/** The tabletop thump: a damped spring that dips the camera and nudges it along the blow, then snaps to the base pose. */
export const CAMERA_THUMP = { hz: 11, zeta: 0.42, drop: 0.24 * S, nudge: 0.08 * S, pitch: 1.4, maxStrength: 1.5 } as const;
/**
 * The landing dip of one tile (world units). The tile is TILE_THICKNESS (~0.104) thick and sits on the grout sheet, so
 * the deepest dip (0.04) is under 39 % of it: the tile never sinks into the grout.
 */
export const TILE_DIP = { min: 0.01, max: 0.04, depth: FEEL_PORT.tileDip, hz: 9, zeta: 0.5 } as const;
// the stack round the tiles: a thin grout lip, a slate frame that carries the coordinates, a dark mat lip
const GROUT_HALF = BOARD_HALF + 0.2 * S, FRAME_HALF = BOARD_HALF + 1.55 * S, MAT_HALF = BOARD_HALF + 1.75 * S;
/** Where the a-h / 1-8 labels sit: the middle of the slate rail, from the board's centre. */
export const COORD_OFFSET = (GROUT_HALF + FRAME_HALF) / 2;
export const COORD_INK = '#211625';
/** The square the camera fits: the board and the coordinate labels (the frame's outer lip may fade into the edge mask). */
const FIT_HALF = BOARD_HALF + 1.3 * S;
const STILL_HALF_WIDTH_PX = Math.max(...Object.entries(PIECE_STILLS).flatMap(([character, armies]) =>
  Object.values(armies).map(meta => bankScale({ ...meta, character }) * Math.max(meta.pivot[0], meta.size[0] - meta.pivot[0])),
));
const RAIL = '#364252', RAIL_INK = '#ffdf98';
const LIGHT_TILES = ['#b29c83', '#af957a', '#b99e80'], DARK_TILES = ['#415f70', '#3d5766', '#425e6b'];
/** One board build (BoardFit.ts): the half sizes of the stack round the tiles and the camera fit. */
interface FitDims {
  grout: number; frame: number; mat: number; fit: number; tileFace: number;
  /** Extra rim on the labelled left and near edges. */
  rimOffset: number;
  /** The phone camera's NDC margin; a wider page keeps the outer bevel inside the canvas. */
  margin: number;
  /** Coordinates on the corner squares instead of on the slate rail. */
  corners: boolean;
}
const FIT_DIMS: Record<BoardFit, FitDims> = {
  1: { grout: GROUT_HALF, frame: FRAME_HALF, mat: MAT_HALF, fit: FIT_HALF, tileFace: TILE_FACE, margin: 0.96, corners: false, rimOffset: 0 },
  // the phone default: a 3 px cardstock lip and a dark mat lip
  2: { grout: BOARD_HALF + 0.1 * S, frame: BOARD_HALF + 0.25 * S, mat: BOARD_HALF + 0.35 * S, fit: BOARD_HALF + 0.25 * S, tileFace: TILE_SIZE * 0.975,
    margin: 0.985, corners: true, rimOffset: 0 },
};
// On large phones, a full-size back row covers the pawn bases and part of their touch area.
const COMPACT_WIDTH = 450;
// Give the file and rank ink a wider border without changing the camera fit or moving any square.
const COMPACT_DIMS: FitDims = { ...FIT_DIMS[2], frame: BOARD_HALF + 0.75 * S, mat: BOARD_HALF + 0.85 * S, rimOffset: 0.5 * S, corners: false };
function boardDims(viewport: number, phoneFit: BoardFit): FitDims {
  if (phoneFit === 1 || viewport > PHONE_MAX_WIDTH) return FIT_DIMS[1];
  return viewport <= COMPACT_WIDTH ? COMPACT_DIMS : FIT_DIMS[2];
}
/** The ink on a light corner square and on a dark one. */
export const CORNER_INK = { light: COORD_INK, dark: '#fbf3df' } as const;
/**
 * Corner label quads as a share of a square: ranks bottom left on the left file, files bottom right on the near rank.
 * Both sit in the near strip of the square, in front of the card's foot line: a standee leans back over the far half of its
 * own square, so a top-corner label hides behind every piece. The foot line is 0.2875 of a square from the centre and the
 * phone face ends at 0.4875, so the strip is 0.20 deep: CORNER_PAD + CORNER_RANK fills it and goes no further.
 */
const CORNER_RANK = 0.19 * TILE_SIZE, CORNER_FILE = 0.18 * TILE_SIZE, CORNER_PAD = 0.01 * TILE_SIZE;
/** True when the square at (col, row) on screen is dark. The board's checks are the same after a half turn. */
const darkAt = (col: number, row: number): boolean => (col + row) % 2 === 1;

/**
 * The glyph a coordinate slot shows: slots 0-7 are the near edge left to right (files), 8-15 the left edge far to near
 * (ranks). 0-7 = a-h for a file slot, 1-8 for a rank slot; black's side reads h-a and 8-1.
 */
export function coordGlyph(slot: number, flipped: boolean): number {
  const n = slot & 7;
  return slot < 8 ? (flipped ? 7 - n : n) : (flipped ? n : 7 - n);
}
export const coordLabel = (slot: number, flipped: boolean): string => (slot < 8 ? 'abcdefgh' : '12345678')[coordGlyph(slot, flipped)];

/** The page colour behind a container (its first opaque background), else PAPER_BG. */
export function pageColorOf(el: Element | null | undefined): string {
  const view = el?.ownerDocument?.defaultView;
  for (let e: Element | null | undefined = el; e && view; e = e.parentElement) {
    const bg = view.getComputedStyle(e).backgroundColor, m = /rgba?\(([^)]+)\)/.exec(bg ?? '');
    if (!m) continue;
    const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean);
    if (Number(a) < 0.99) continue;
    return '#' + [r, g, b].map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('');
  }
  return PAPER_BG;
}

/** A piece the scene can rise and tick (AnimatedPaperPiece). */
interface ScenePiece extends GroundedPiece {
  /** The hinge: 0 lying flat, 1 standing. */
  readonly hingeP?: number;
  update?(dt: number): boolean;
  rise?(delay: number): void;
  setReducedMotion?(on: boolean): void;
}

/** The drawn stones of the pixel board, in place of the printed ones (PixelCourt.ts). */
export interface DrawnBoard {
  readonly slab: THREE.BufferGeometry;
  readonly tiles: readonly THREE.Material[];
  readonly letters: THREE.Material;
  readonly shade: THREE.Material;
  readonly caster: THREE.Material;
  /** The parts that turn with the board, and the landing below it. `top` is the foot of the tiles. */
  trim(d: { grout: number; frame: number; mat: number; rimOffset: number; corners: boolean }, top: number): { board: THREE.Mesh[]; landing: THREE.Mesh };
}

export type Tick = (dt: number) => boolean | void;

export interface PaperBoardSceneOptions {
  /** A canvas to draw in; otherwise the scene makes one and appends it to container. */
  canvas?: HTMLCanvasElement;
  /** Sized by a ResizeObserver when given. */
  container?: HTMLElement;
  profile?: DeviceProfile;
  reducedMotion?: boolean;
  flipped?: boolean;
  /** Tile cardstock texture; the stone-paper print is used when absent. */
  skinUrl?: string | null;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  /** The phone build (BoardFit.ts; default 1, the classic frame); a viewport wider than a phone builds 1. */
  fit?: BoardFit;
  /** Frameless piece cutouts (default DEFAULT_FRAMELESS = true; ?frameless=0 restores the cream die-cut cardstock margin). */
  frameless?: boolean;
  /** Piece height/width multiplier (?piecescale=<num>, default DEFAULT_PIECE_SCALE = 1.25). */
  pieceScale?: number;
  /** The upright card lean back from vertical, rad (?lean=<deg>, CardPose.DEFAULT_CARD_LEAN). */
  cardLean?: number;
  /** The card height stretch about the foot (?yscale=<num>, CardPose.DEFAULT_Y_SCALE). */
  yScale?: number;
}

/** Keep the narrow lens on phones for the far pawns. A closer viewpoint lets the rear ranks recede on a large board. */
const VIEW = { fov: 24, phoneFov: 16, pitch: 65 * DEG, target: new THREE.Vector3(0, 0.6 * S, 0.9 * S), focus: new THREE.Vector3(0, 0.6 * S, 1 * S) };
const COMPACT_TARGET = VIEW.target.clone().setX(-COMPACT_DIMS.rimOffset);
// The sun stands beyond the far right rail. Positive Z points towards the player.
const KEY = { dir: [1.2, 0.76, -0.65] as [number, number, number], intensity: 3.25, fill: 1.32, sky: 0.72, pcfRadius: 3.6, softness: 0.08, maxPenumbra: 1.2 * S };
const COMPACT_KEY_DIR: [number, number, number] = [KEY.dir[0], 3.2, KEY.dir[2]];
const KEY_DISTANCE = 80 * S;
// Keep the art, its hit mesh and the camera fit on the same proportions.
const STANDEE_HEIGHT = 0.86, STANDEE_DEPTH = 0.65;
const COMPACT_STANDEE_WIDTH = 0.92, COMPACT_STANDEE_HEIGHT = 0.736;
/**
 * A wide full-size rook or ogre narrows until each side reaches at most STANDEE_REACH of a square, so two neighbours
 * never touch. Its height drops too, so that the width keeps at least STANDEE_ASPECT of the height scale.
 * Perspective pushes tall shoulders outwards at the end files. Leave room for the adjacent rook and rank ink.
 */
const STANDEE_REACH = 0.46, STANDEE_ASPECT = 0.85;
const COMPACT_DEPTH = 0.7;
const LENS = {
  focusBand: 0.7, ramp: 0.55, maxBlur: 4, taps: 40, exposure: 0.94, contrast: 1.12, saturation: 1.0, tint: [1, 1, 1], greenDesat: 0,
  falloff: 0.015, falloffTint: 0.02, vignette: 0, haze: PAPER_BG, hazeAmount: 0, grain: 0.006, chroma: 0.25, sharpen: 0.3,
  ao: 1.0, aoRadius: 1.5 * S, aoBias: 0.08, aoTint: '#6b5238', shadowTint: '#3a2a18', shadowLift: 0.0, edgeLine: 0.25, edgeLineColor: '#c8b8a2',
};

export class PaperBoardScene implements PaperSceneHost {
  private figures?: import('./PixelStage').PixelStage;
  get pixels() { return this.figures; }
  /** The drawn figures bring their own stone. The printed board returns with the paper figures. */
  set pixels(next) {
    if (next === this.figures) return;
    this.figures?.court(false);
    this.figures = next;
    next?.court(true);
  }
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly paper: PaperTextureSet;
  readonly boardGroup = new THREE.Group();
  readonly boardPlane: THREE.Mesh;
  readonly profile: DeviceProfile;
  readonly canvas: HTMLCanvasElement;
  /** Draws and loop frames since creation (diagnostics: 0 draws at rest). */
  readonly stats = { draws: 0, frames: 0 };
  /** The board build in use: the phone build on a phone viewport, else 1. */
  get fit(): BoardFit { return this.dims === FIT_DIMS[1] ? 1 : 2; }
  /** Frameless piece cutouts (default true; ?frameless=0 restores the die-cut cardstock margin). */
  readonly frameless: boolean;
  /** Piece scale multiplier (?piecescale=<num>, default 1.25). */
  readonly pieceScale: number;
  /** The upright card lean (rad) and height stretch (CardPose.ts). */
  readonly cardLean: number;
  readonly yScale: number;
  private readonly phoneFit: BoardFit;
  private dims: FitDims;
  private compact: boolean;
  private readonly trim = new THREE.Group();
  onContextLost?: () => void;
  onContextRestored?: () => void;

  private _flipped: boolean;
  private _reducedMotion: boolean;
  private _isPhone = false;
  private readonly ownsCanvas: boolean;
  private readonly lights: PaperLightRig;
  private post: PaperPost | null = null;
  private readonly paving = new THREE.Texture();
  private unpave?: () => void;
  /** Foot contact shade for every standee: one instanced draw, synced from the pieces in draw(). */
  private readonly footAo: THREE.InstancedMesh;
  private drawn: DrawnBoard | null = null;
  private bases?: THREE.InstancedMesh;
  private readonly baseSquares: number[] = [];
  private coords: THREE.Mesh | null = null;
  /** The player's Coordinates setting: off hides the frame labels and the corner labels. */
  private coordsShown = true;
  private corners: THREE.Mesh | null = null;
  // Per-square transforms for arrival, selection and impact. Each material draws once per pass.
  private readonly tiles: THREE.Mesh[] = [];
  private readonly tileRuns: THREE.InstancedMesh[] = [];
  private focusedTile: number | null = null;
  private readonly tileMats: THREE.MeshLambertMaterial[] = [];
  private readonly tileMaps: THREE.Texture[] = [];
  private readonly tileLift = new Map<number, Spring>();
  /** Landing dips (pulseTileDip): a spring per square, its pull bounded by its depth. */
  private readonly tileDip = new Map<number, { s: Spring; depth: number }>();
  private readonly touchedTiles = new Set<number>();
  private liftedSquare: number | null = null;
  private skin: THREE.Texture | null = null;
  private skinToken = 0;
  private readonly recoilOffset = new THREE.Vector3();
  /** The camera pose placeCamera() last set (the thump always returns to it exactly). */
  private readonly baseCamPos = new THREE.Vector3();
  private readonly baseCamQuat = new THREE.Quaternion();
  /** The thump: x = 1 is the full dip. */
  private readonly camKick = new Spring({ value: 0, hz: CAMERA_THUMP.hz, zeta: CAMERA_THUMP.zeta });
  private camKicking = false;
  private camAmp = 0;
  private readonly camDir = new THREE.Vector2();
  private readonly camLook = new THREE.Vector3();
  /** Seconds of hit-stop left: the ticks and the board hold still, and nothing draws. */
  private hitStopLeft = 0;
  /** How fast the clock of every movement goes: 2 while the board ends a move for a player who has pressed End turn. */
  tempo = 1;
  private _paused = false;
  private flipAnim: { t: number; dur: number } | null = null;
  private arriveAnim: { t: number; dur: number; delays: Float32Array; resolve: () => void } | null = null;
  private readonly pieces = new Set<ScenePiece>();
  /** The widest side of each rook's and ogre's resting art, from its foot, in board units. */
  private readonly standeeReaches = new WeakMap<ScenePiece, number>();
  private readonly pieceTicks = new Map<ScenePiece, () => void>();
  private readonly ticks = new Set<Tick>();
  private tickSnapshot?: readonly Tick[];
  private readonly resizeObserver: ResizeObserver | null = null;
  private raf = 0;
  private inFrame = false;
  private last = 0;
  private dirty = true;
  private shadowsDirty = true;
  private lost = false;
  private disposed = false;
  private width = 1;
  private height = 1;

  constructor(o: PaperBoardSceneOptions = {}) {
    this.profile = o.profile ?? detectDeviceProfile();
    this._reducedMotion = o.reducedMotion ?? false;
    this._flipped = o.flipped ?? false;
    this.onContextLost = o.onContextLost; this.onContextRestored = o.onContextRestored;
    this.frameless = o.frameless ?? DEFAULT_FRAMELESS;
    this.pieceScale = o.pieceScale && Number.isFinite(o.pieceScale) && o.pieceScale > 0 ? clampTo(o.pieceScale, 0.5, 2) : DEFAULT_PIECE_SCALE;
    this.cardLean = o.cardLean !== undefined && Number.isFinite(o.cardLean) ? clampTo(o.cardLean, 0, CAMERA_PITCH_DEG * DEG) : DEFAULT_CARD_LEAN;
    this.yScale = o.yScale !== undefined && Number.isFinite(o.yScale) ? clampTo(o.yScale, Y_SCALE_RANGE[0], Y_SCALE_RANGE[1]) : DEFAULT_Y_SCALE;
    this.ownsCanvas = !o.canvas;
    this.canvas = o.canvas ?? document.createElement('canvas');
    if (this.ownsCanvas) { this.canvas.style.display = 'block'; this.canvas.style.touchAction = 'none'; o.container?.appendChild(this.canvas); }
    const w = o.container?.clientWidth || this.canvas.clientWidth || globalThis.innerWidth || 960;
    const h = o.container?.clientHeight || this.canvas.clientHeight || globalThis.innerHeight || 1020;
    const viewport = globalThis.innerWidth ?? w;
    this.phoneFit = o.fit ?? 1;
    this.dims = boardDims(viewport, this.phoneFit);
    this.compact = viewport <= COMPACT_WIDTH;

    const p = this.profile;
    // Both camera paths composite the landing over the same sky and stairs.
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !p.lensPost, powerPreference: 'high-performance', alpha: true });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, p.maxDpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = p.shadows !== 'contact' && p.shadowMapSize > 0;
    this.renderer.shadowMap.type = p.shadows === 'pcf' ? THREE.PCFShadowMap : THREE.BasicShadowMap;   // the PCSS patch reads raw depth
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.renderer.shadowMap.enabled;

    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 5, 400);
    this.paper = paperTextures(this.renderer, { color: '#f8f4ea', seed: 4, unitsPerTile: 5 * S, fibres: 1.1, mottle: 0.05, normalStrength: 2.5 });

    const lights = paperLights(this.scene, {
      key: '#ffdfb2', keyIntensity: KEY.intensity, keyDir: this.compact ? COMPACT_KEY_DIR : KEY.dir, fill: '#b9dcff', fillIntensity: KEY.fill, fillDir: [-0.55, 0.55, 1.0],
      sky: '#d5eaff', ground: '#f0a475', skyIntensity: KEY.sky, shadowExtent: 27 * S, mapSize: Math.max(256, p.shadowMapSize), distance: KEY_DISTANCE,
    });
    this.lights = lights;
    PAPER_LIGHT.leak.value.set('#384566');
    this.lights.key.castShadow = this.renderer.shadowMap.enabled;
    if (p.shadows === 'pcss' && this.renderer.shadowMap.enabled) {
      enableSoftShadows(this.lights.key, { softness: KEY.softness, maxPenumbra: KEY.maxPenumbra, blockerSamples: p.pcssBlockerSamples, filterSamples: p.pcssFilterSamples });
    } else if (p.shadows === 'pcf') {
      this.lights.key.shadow.radius = KEY.pcfRadius;
    }
    // Only the optional ?dof=1 camera needs the depth and colour passes. Draw directly while
    // loading them or if the player is offline and the preview has never been opened.
    if (p.lensPost) void import('./lib/paper-post.js').then(({ PaperPost }) => {
      if (this.disposed) return;
      this.post = new PaperPost(this.renderer, this.scene, this.camera, LENS);
      this.post.focus.copy(VIEW.focus);
      this.requestRender();
    }, () => {});

    this.scene.add(this.boardGroup);
    this.boardGroup.add(this.trim);
    // Reuse the stone at the foot of the painted steps. The untextured landing also works offline.
    if (o.container) {
      void (landscape ?? import('./Landscape')).then(m => {
        if (this.disposed) return;
        this.unpave = m.pave(this.canvas, image => {
          this.paving.image = image;
          this.paving.needsUpdate = true;
          this.requestRender();
        }, () => this.requestRender());
      // The local game still works on a first offline visit. The build waits for the style file outside then(), so
      // only a catch at the end holds its failure.
      }).catch(() => { if (!this.disposed) paintingFailed(this.canvas); });
    }
    this.buildPage();
    this.buildBoard();
    this.footAo = footLight();
    this.boardGroup.add(this.footAo);
    if (o.container) void import('./Footprints').then(({ setFootprints }) => {
      if (this.disposed) return;
      setFootprints(this.footAo);
      this.requestRender();
    }, () => {});  // A first match offline retains a soft shadow.
    this.boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_SIZE * 1.6, BOARD_SIZE * 1.6), new THREE.MeshBasicMaterial({ visible: false }));
    this.boardPlane.rotation.x = -Math.PI / 2; this.boardPlane.position.y = BOARD_Y; this.boardPlane.name = 'kd-board-plane';
    this.scene.add(this.boardPlane);
    if (o.skinUrl) this.setSkin(o.skinUrl);

    this.canvas.addEventListener('webglcontextlost', this.handleLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleRestored, false);
    if (o.container && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => { const r = entries[0]?.contentRect; if (r) this.resize(r.width, r.height); });
      this.resizeObserver.observe(o.container);
    }
    globalThis.window?.addEventListener('resize', this.onViewportResize);
    this.resize(w, h);
  }

  // ----- PaperSceneHost --------------------------------------------------------------------------------------------
  get flipped(): boolean { return this._flipped; }
  get reducedMotion(): boolean { return this._reducedMotion; }
  get isPhone(): boolean { return this._isPhone; }

  /** The live lift of a square's tile above BOARD_Y (world units; 0 at rest). */
  getTileLift(square: number): number {
    const dip = this.tileDip.get(square);
    return (this.tileLift.get(square)?.x ?? 0) + (this.tileShift.get(square) ?? 0) + (dip ? clampTo(dip.s.x, -dip.depth, dip.depth) : 0);
  }

  private get isMobileTier(): boolean { return this.profile.tier !== 'desktop'; }
  private maxAniso(): number { return this.renderer.capabilities.getMaxAnisotropy(); }
  markShadowsDirty(): void { this.shadowsDirty = true; }

  /** Shade only the stone under the ready piece. The slot follows its square through a board flip. */
  focusTile(square: number | null, black = false): void {
    if (square === this.focusedTile) return;
    const tint = (sq: number, color: THREE.Color) => {
      const { run, slot } = this.tiles[sq].userData;
      const tiles = this.tileRuns[run];
      tiles.setColorAt(slot, color);
      tiles.instanceColor!.needsUpdate = true;
    };
    if (this.focusedTile != null) tint(this.focusedTile, new THREE.Color(1, 1, 1));
    this.focusedTile = square;
    if (square != null) tint(square, black ? new THREE.Color(.4, .66, .8) : new THREE.Color(.15, .32, .53));
    this.requestRender();
  }

  /** Lift one tile (null drops it) on a spring, up to MAX_TILE_LIFT. A new square drops the one lifted before. */
  setTileLift(square: number | null, worldUnits = MAX_TILE_LIFT): void {
    const lift = Math.min(MAX_TILE_LIFT * 1.5, Math.max(0, worldUnits));
    if (this.liftedSquare !== null && this.liftedSquare !== square) this.liftSpring(this.liftedSquare).set(0);
    this.liftedSquare = square;
    if (square !== null) this.liftSpring(square).set(lift);
    if (this._reducedMotion) for (const s of this.tileLift.values()) { s.x = s.target; s.v = 0; }
    this.markShadowsDirty();
    this.requestRender();
  }

  /** Set the planar board recoil offset (world units); the VFX spring drives and settles it back to 0. */
  setBoardRecoil(dx: number, dz: number): void {
    if (this._reducedMotion) {
      if (this.recoilOffset.x !== 0 || this.recoilOffset.z !== 0) {
        this.recoilOffset.set(0, 0, 0);
        this.boardGroup.position.set(0, 0, 0);
        this.markShadowsDirty();
        this.requestRender();
      }
      return;
    }
    this.recoilOffset.set(dx, 0, dz);
    this.boardGroup.position.copy(this.recoilOffset);
    this.markShadowsDirty();
    this.requestRender();
  }

  // ----- juice: pause, hit-stop, camera thump, tile dip ------------------------------------------------------------
  /** True while setPaused(true) holds the loop. */
  get paused(): boolean { return this._paused; }
  /** True while a hit-stop holds the impact frame. */
  get hitStopActive(): boolean { return this.hitStopLeft > 0; }
  /** True while the camera thump moves. */
  get cameraKickActive(): boolean { return this.camKicking; }

  /**
   * Pause: the ticks (pieces, marks, VFX) get no time and the loop stops, so a still board makes 0 draws. A real change
   * (requestRender, a resize) still draws once. Resume: the loop starts again with a normal first dt (1/60 s).
   */
  setPaused(paused: boolean): void {
    if (paused === this._paused) return;
    this._paused = paused;
    if (this.raf && paused) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.last = 0;
    if (!paused) this.schedule();
  }

  /**
   * Hold the frame on screen now (the peak of an impact) for ms, at most HIT_STOP_MAX_MS: the ticks and the board's
   * springs get no time and nothing draws; then time goes on with a normal dt (<= 0.05 s). A second call keeps the longer
   * hold. No-op under reduced motion.
   */
  triggerHitStop(ms: number): void {
    if (this._reducedMotion || this.disposed) return;
    const s = clampTo(ms, 0, HIT_STOP_MAX_MS) / 1000;
    if (!(s > 0)) return;
    this.hitStopLeft = Math.max(this.hitStopLeft, s);
    this.schedule();
  }
  /** End a hit-stop now (a skip, a new game). */
  clearHitStop(): void {
    if (this.hitStopLeft <= 0) return;
    this.hitStopLeft = 0;
    this.schedule();
  }

  /**
   * The tabletop thump: the camera dips at most CAMERA_THUMP.drop * strength (strength clamped to 0..1.5), with a nudge
   * of at most CAMERA_THUMP.nudge along (dirX, dirZ) and a small pitch down, on a damped spring; then it snaps to the
   * exact base pose, so picking at rest never changes. No-op under reduced motion.
   */
  kickCamera(strength: number, dirX = 0, dirZ = 0): void {
    if (this._reducedMotion || this.disposed) return;
    const k = clampTo(strength, 0, CAMERA_THUMP.maxStrength);
    if (!(k > 0)) return;
    if (!this.camKicking || k >= this.camAmp) {
      const len = Math.hypot(dirX, dirZ);
      if (len > 1e-6 && Number.isFinite(len)) this.camDir.set(dirX / len, dirZ / len); else this.camDir.set(0, 0);
      this.camAmp = k;
    }
    this.camKick.v = springImpulse(1, CAMERA_THUMP.hz, CAMERA_THUMP.zeta);
    this.camKicking = true;
    this.requestRender();
  }

  /**
   * A landing dip on one tile: depth (world units) clamped to TILE_DIP.min..max (default TILE_DIP.depth). The tile sinks
   * on a stiff spring and comes back to its rest height (or its hover lift); the corner label rides it. No-op under
   * reduced motion.
   */
  pulseTileDip(square: number, depth: number = TILE_DIP.depth): void {
    if (this._reducedMotion || this.disposed || !Number.isInteger(square) || square < 0 || square > 63) return;
    const d = clampTo(Number.isFinite(depth) ? depth : TILE_DIP.depth, TILE_DIP.min, TILE_DIP.max);
    let e = this.tileDip.get(square);
    if (!e) { e = { s: new Spring({ value: 0, hz: TILE_DIP.hz, zeta: TILE_DIP.zeta }), depth: d }; this.tileDip.set(square, e); }
    e.depth = Math.max(d, Math.abs(e.s.x) > 1e-6 ? e.depth : 0);
    e.s.v = -springImpulse(d, TILE_DIP.hz, TILE_DIP.zeta);
    this.markShadowsDirty();
    this.requestRender();
  }

  /** A drawn movement moves the stone under it: so far from its rest (world units). 0: it lies still again. */
  private readonly tileShift = new Map<number, number>();
  shiftTile(square: number, up: number): void {
    const t = this.tiles[square]; if (!t || this.disposed || up === (this.tileShift.get(square) ?? 0)) return;
    if (up && !this._reducedMotion) this.tileShift.set(square, up); else this.tileShift.delete(square);
    t.position.y = -TILE_THICKNESS / 2 + this.getTileLift(square) + this.arriveOffset(square); this.syncTile(t); if (this.corners) this.liftCorners();
    this.requestRender();
  }

  /** Draw once on the next animation frame (and keep ticking while anything is active). */
  requestRender(): void {
    this.dirty = true;
    this.schedule();
  }

  getPiece(square: number): PaperPieceHandle | undefined {
    for (const p of this.pieces) if (p.square === square) return p;
    return undefined;
  }
  allPieces(): Iterable<PaperPieceHandle> { return this.pieces.values(); }

  // ----- pieces and ticks ------------------------------------------------------------------------------------------
  /** The options an AnimatedPaperPiece on this board needs: new AnimatedPaperPiece({ ...scene.pieceOptions(), square, pieceCode, bank }). */
  pieceOptions(symbol = false): { paper: PaperTextureSet; cache: SpriteTextureCache; requestRender: () => void; reducedMotion: boolean; contactShadow: boolean; mobile: boolean; frameless: boolean; unitsPerBoardPx: number; cardLean: number; yScale: number } {
    // the scene draws every foot's contact shade itself (footAo), so the pieces need no blot of their own
    return {
      paper: this.paper,
      cache: sharedSpriteCache(this.renderer, this.isMobileTier),
      requestRender: () => { this.markShadowsDirty(); this.requestRender(); },
      reducedMotion: this._reducedMotion,
      contactShadow: false,
      mobile: this.isMobileTier,
      frameless: this.frameless,
      unitsPerBoardPx: UNITS_PER_BOARD_PX * this.pieceScale,
      cardLean: symbol ? VIEW.pitch : this.cardLean,
      yScale: symbol ? 1 : this.yScale,
    };
  }

  /** Put a piece on the board (its root joins boardGroup; its update() runs every loop frame). */
  addPiece(piece: PaperPieceHandle, place = true): void {
    const p = piece as ScenePiece;
    if (this.pieces.has(p)) return;
    this.pieces.add(p);
    this.boardGroup.add(p.root);
    const type = typeOf(p.pieceCode);
    if ((type === R || type === O) && p.currentBank?.character !== 'symbol') {
      // Only the resting figures set the shoulder limits. A moving frame can be wider.
      const frame = p.cardMesh.geometry;
      if (!frame.boundingBox) frame.computeBoundingBox();
      const bounds = frame.boundingBox!, reach = Math.max(-bounds.min.x, bounds.max.x);
      if (reach > 0) this.standeeReaches.set(p, reach);
    }
    this.scaleStandee(p, this.compact);
    p.setReducedMotion?.(this._reducedMotion);
    if (place) { const { x, z } = squareToWorld(p.square, this._flipped); p.setWorldPos(x, BOARD_Y, z); }
    if (p.update) this.pieceTicks.set(p, this.registerTick((dt) => p.update!(dt)));
    this.markShadowsDirty();
    this.requestRender();
  }
  /** Take a piece off (does not dispose it). */
  removePiece(piece: PaperPieceHandle): void {
    const p = piece as ScenePiece;
    if (!this.pieces.delete(p)) return;
    this.pieceTicks.get(p)?.(); this.pieceTicks.delete(p);
    p.root.removeFromParent();
    p.root.scale.setScalar(1);
    p.hingeGroup.scale.x = p.hingeGroup.scale.y = 1;
    this.markShadowsDirty();
    this.requestRender();
  }

  /** Run fn(dt) every loop frame. While it returns true the loop keeps running; call requestRender() to draw. */
  registerTick(fn: Tick): () => void {
    this.ticks.add(fn);
    this.tickSnapshot = undefined;
    this.requestRender();
    return () => { if (this.ticks.delete(fn)) this.tickSnapshot = undefined; };
  }

  // ----- board state -----------------------------------------------------------------------------------------------
  /** Black at the bottom when black is true. Smooth: the board turns half a circle; instant under reduced motion. */
  flip(black: boolean, smooth = true): void {
    if (black === this._flipped) return;
    this._flipped = black;
    this.layoutTiles();
    this.layoutCoords();
    for (const p of this.pieces) { const { x, z } = squareToWorld(p.square, black); p.setWorldPos(x, BOARD_Y, z); }
    if (smooth && !this._reducedMotion) {
      this.boardGroup.rotation.y = Math.PI;                       // the new layout, turned to look like the old one
      this.flipAnim = { t: 0, dur: 0.75 };
    } else {
      this.boardGroup.rotation.y = 0; this.flipAnim = null;
    }
    this.markShadowsDirty();
    this.requestRender();
  }

  /** Swap the tile cardstock texture (null: back to the stone-paper print). Geometry stays. */
  setSkin(url: string | null): Promise<void> {
    const token = ++this.skinToken;
    if (!url) { this.applySkin(null); return Promise.resolve(); }
    return new THREE.TextureLoader().loadAsync(url).then((tex) => {
      if (token !== this.skinToken || this.disposed) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.maxAniso();
      this.applySkin(tex);
    });
  }

  setReducedMotion(on: boolean): void {
    this._reducedMotion = on;
    if (on) {
      for (const s of this.tileLift.values()) { s.x = s.target; s.v = 0; }
      this.recoilOffset.set(0, 0, 0);
      this.boardGroup.position.set(0, 0, 0);
      if (this.flipAnim) { this.flipAnim = null; this.boardGroup.rotation.y = 0; }
      if (this.arriveAnim) this.arriveAnim.t = Infinity;
      this.hitStopLeft = 0;
      this.resetCameraKick();
      if (this.tileDip.size) {
        this.tileDip.clear();
        this.layoutTiles();
        if (this.corners) this.liftCorners();
      }
    }
    for (const p of this.pieces) p.setReducedMotion?.(on);
    this.markShadowsDirty();
    this.requestRender();
  }

  /**
   * The pop-up arrival: tiles rise rank by rank, then each piece stands up on its hinge. delays: seconds per square
   * (default: a stagger from the near rank). ms: each tile's rise time. Resolves when the tiles are down.
   */
  arrive(delays?: ReadonlyMap<number, number> | Record<number, number> | null, ms = 900): Promise<void> {
    const d = new Float32Array(64);
    for (let sq = 0; sq < 64; sq++) {
      const { row, col } = squareToWorld(sq, this._flipped);
      const given = delays instanceof Map ? delays.get(sq) : (delays as Record<number, number> | null | undefined)?.[sq];
      d[sq] = given ?? 0.02 + (7 - row) * 0.055 + ((col * 37 + row * 17) % 7) * 0.008;
    }
    this.arriveAnim?.resolve();
    for (const p of this.pieces) p.rise?.(this._reducedMotion ? 0 : d[p.square] + (ms / 1000) * 0.5);
    this.markShadowsDirty();
    if (this._reducedMotion) { this.layoutTiles(); this.requestRender(); return Promise.resolve(); }
    return new Promise((resolve) => {
      this.arriveAnim = { t: 0, dur: ms / 1000, delays: d, resolve };
      this.layoutTiles();
      this.requestRender();
    });
  }

  /** Fit the whole board (and the far rank's figures) in w x h CSS px, for a 960 px desktop and a 390 px phone alike. */
  resize(w: number, h: number): void {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    this.width = w; this.height = h;
    this._isPhone = w <= PHONE_MAX_WIDTH;
    this.updateViewport(globalThis.innerWidth ?? w);
    // Extend the landing past both corners without shrinking the play area. Keep the canvas centred
    // on the host: picking, the keyboard and the move guides all use its actual client rectangle.
    const side = this.ownsCanvas && !this._isPhone ? Math.round(w * .045) : 0;
    if (this.ownsCanvas) this.canvas.style.marginLeft = -side + 'px';
    this.renderer.setSize(w + 2 * side, h, this.ownsCanvas);
    this.camera.aspect = (w + 2 * side) / h;
    this.camera.fov = this._isPhone ? VIEW.phoneFov : VIEW.fov;
    this.fitCamera();
    this.post?.setSize(w + 2 * side, h);
    this.requestRender();
  }

  private scaleStandee(piece: ScenePiece, compact: boolean): void {
    // Discs face the camera squarely. The figure's shoulder limits would squash its icon.
    if (piece.currentBank?.character === 'symbol') {
      piece.hingeGroup.scale.x = piece.hingeGroup.scale.y = COMPACT_STANDEE_WIDTH;
      return;
    }
    // Limit how far the card leans over the rank behind it. Art, hit mesh and pin share this foot.
    piece.root.scale.z = compact ? COMPACT_DEPTH : STANDEE_DEPTH;
    // The depth squeeze foreshortens the painted portrait. Compensate its width at the same
    // hinge as the hit mesh. Keep the heavy figures inside their existing shoulder limits.
    if (typeOf(piece.pieceCode) === P) {
      piece.hingeGroup.scale.x = compact ? 0.81 : 0.77;
      return;
    }
    const reach = this.standeeReaches.get(piece), hinge = piece.hingeGroup.scale;
    if (!reach) {
      hinge.x = compact ? 0.755 : 0.77;
      hinge.y = compact ? 0.825 : 0.895;
    } else if (compact) {
      hinge.x = Math.min(COMPACT_STANDEE_WIDTH, TILE_SIZE * 0.46 / reach);
      hinge.y = COMPACT_STANDEE_HEIGHT;
    } else {
      hinge.x = Math.min(1, TILE_SIZE * STANDEE_REACH / reach);
      hinge.y = Math.min(STANDEE_HEIGHT, hinge.x / STANDEE_ASPECT);
    }
  }

  private updateViewport(viewport: number): boolean {
    const compact = viewport <= COMPACT_WIDTH, dims = boardDims(viewport, this.phoneFit);
    const poseChanged = compact !== this.compact;
    if (!poseChanged && dims === this.dims) return false;
    if (poseChanged) {
      this.compact = compact;
      if (this.bases) this.bases.visible = compact;
      this.lights.key.position.fromArray(compact ? COMPACT_KEY_DIR : KEY.dir).setLength(KEY_DISTANCE);
      for (const piece of this.pieces) this.scaleStandee(piece, compact);
    }
    if (dims.tileFace !== this.dims.tileFace) {
      const geo = roundedSlab(dims.tileFace, TILE_THICKNESS, 0.088 * S, 0.065 * S);
      this.tiles[0].geometry.dispose();
      for (const tile of this.tiles) tile.geometry = geo;
      this.layStones();
    }
    this.dims = dims;
    this.buildTrim();
    this.layoutDropShade();
    this.markShadowsDirty();
    return true;
  }

  // A height-limited board can keep the same canvas size as the page crosses a breakpoint.
  private readonly onViewportResize = (): void => {
    if (this.updateViewport(globalThis.innerWidth)) { this.fitCamera(); this.requestRender(); }
  };

  /** The current viewport in CSS px. */
  get size(): { width: number; height: number } { return { width: this.width, height: this.height }; }

  /** Measure the table without a transient push or thump, even when rotating the device during a move. */
  restingCamera(): THREE.PerspectiveCamera {
    const camera = this.camera.clone();
    camera.position.copy(this.baseCamPos);
    camera.quaternion.copy(this.baseCamQuat);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return camera;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.hitStopLeft = 0;
    this.camKicking = false; this.camKick.reset(0);
    this.tileDip.clear();
    this.resizeObserver?.disconnect();
    this.unpave?.();
    globalThis.window?.removeEventListener('resize', this.onViewportResize);
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
    this.arriveAnim?.resolve(); this.arriveAnim = null;
    for (const p of [...this.pieces]) { this.removePiece(p); p.dispose(); }
    this.ticks.clear();
    this.tickSnapshot = undefined;
    const textures = new Set<THREE.Texture>([...this.tileMaps, this.paper.map, this.paper.normalMap, this.paving]);
    if (this.skin) textures.add(this.skin);
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v);
        mat.dispose();
      }
    });
    for (const t of textures) t.dispose();
    for (const run of this.tileRuns) run.dispose();
    this.footAo.dispose();
    this.bases?.dispose();
    this.lights.key.shadow.map?.dispose();
    this.post?.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    // dispose() keeps the GL context (and the shared sprite frames on it) until a GC: free it now, before the next board
    if (this.ownsCanvas) { this.renderer.forceContextLoss(); this.canvas.remove(); }
  }

  // ----- the loop --------------------------------------------------------------------------------------------------
  private schedule(): void {
    if (this.raf || this.inFrame || this.disposed || this.lost) return;   // a request inside a frame: that frame goes on
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.disposed || this.lost) return;
    const elapsed = this.last ? Math.max(0, (now - this.last) / 1000) : 1 / 60;
    let dt = elapsed;                                         // advanceClock cuts it into steps of at most STEP_S
    this.last = now;
    this.stats.frames++;
    let active = false, run = !this._paused;
    if (run && this.hitStopLeft > 0) {
      // the hit-stop: hold the impact frame (no ticks, no draw), then go on with the time past the hold
      this.hitStopLeft -= elapsed;
      if (this.hitStopLeft > 0) { run = false; active = true; } else { dt = -this.hitStopLeft; this.hitStopLeft = 0; }
    }
    dt *= this.tempo;
    this.inFrame = true;
    try {
      if (run) {
        active = advanceClock(dt, step => {
          if (this.disposed || this.lost || this._paused || this.hitStopLeft > 0) return false;
          let moving = false;
          // the board first: ticks (marks, glides) then read this frame's tile lift
          if (this.stepBoard(step)) { moving = true; this.dirty = true; this.shadowsDirty = true; }
          for (const t of this.tickSnapshot ??= [...this.ticks]) if (t(step)) moving = true;
          return moving;
        });
      }
      if (this.dirty) this.draw();
    } finally { this.inFrame = false; }
    if (this.disposed || this.lost) return;
    // a hit-stop that starts in this frame's ticks holds from the next frame
    if (!this._paused && (active || this.dirty || this.hitStopLeft > 0)) this.raf = requestAnimationFrame(this.frame);
    else this.last = 0;                                        // at rest or paused: no rAF, no draws
  };

  private draw(): void {
    this.dirty = false;
    this.stats.draws++;
    this.syncFootAo();
    this.pixels?.paint();
    if (this.shadowsDirty && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
    }
    if (this.post) this.post.render(performance.now() / 1000);
    else this.renderer.render(this.scene, this.camera);
    edge.seen?.(this.canvas);
  }

  /** The board's own springs and tweens; true while any moves. */
  private stepBoard(dt: number): boolean {
    let moving = false;
    const touched = this.touchedTiles;
    touched.clear();
    for (const [sq, s] of this.tileLift) {
      s.step(dt);
      if (!settled(s)) moving = true;
      else if (s.target === 0) this.tileLift.delete(sq);
      touched.add(sq);
    }
    for (const [sq, e] of this.tileDip) {
      e.s.step(dt);
      if (!settled(e.s)) moving = true;
      else { this.tileDip.delete(sq); this.dirty = true; }        // draw the tile back at rest
      touched.add(sq);
    }
    for (const sq of touched) {
      const t = this.tiles[sq];
      t.position.y = -TILE_THICKNESS / 2 + this.getTileLift(sq) + this.arriveOffset(sq);
      this.syncTile(t);
    }
    if (this.corners && (touched.size || this.cornersLifted)) this.liftCorners();
    if (this.camKicking) {
      const k = this.camKick;
      k.step(dt);
      if (Math.abs(k.x) < 1e-4 && Math.abs(k.v) < 1e-4) { this.resetCameraKick(); this.dirty = true; }
      else { this.applyCameraKick(); moving = true; }
    }
    if (this.flipAnim) {
      const f = this.flipAnim; f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      this.boardGroup.rotation.y = Math.PI * (1 - smoother(u));
      if (u >= 1) { this.flipAnim = null; this.boardGroup.rotation.y = 0; } else moving = true;
    }
    if (this.arriveAnim) {
      const a = this.arriveAnim; a.t += dt;
      this.layoutTiles();
      const end = Math.max(...a.delays) + a.dur;
      if (a.t >= end) { this.arriveAnim = null; this.layoutTiles(); a.resolve(); } else moving = true;
    }
    return moving;
  }

  // ----- context loss ----------------------------------------------------------------------------------------------
  private readonly handleLost = (e: Event): void => {
    e.preventDefault();                                        // allow a restore
    this.lost = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0; this.last = 0;
    this.onContextLost?.();
  };
  private readonly handleRestored = (): void => {
    this.lost = false;
    // three re-creates programs and buffers itself; textures re-upload when marked
    if (this.paving.image) this.paving.needsUpdate = true;
    for (const t of [...this.tileMaps, this.paper.map, this.paper.normalMap, ...(this.skin ? [this.skin] : [])]) t.needsUpdate = true;
    this.scene.traverse((o) => { const map = ((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.map; if (map && map !== this.skin) map.needsUpdate = true; });
    this.onContextRestored?.();
    this.markShadowsDirty();
    this.requestRender();
  };

  // ----- building --------------------------------------------------------------------------------------------------
  private buildPage(): void {
    const size = 600 * S, y = BOARD_Y - TILE_THICKNESS - 0.9 * S - 0.002;
    const geo = new THREE.PlaneGeometry(size, size);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size, uv.getY(i) * size);
    const mat = new THREE.ShadowMaterial({ color: '#5a4330', opacity: 0.3, depthWrite: false });
    const page = new THREE.Mesh(geo, mat);
    page.rotation.x = -Math.PI / 2; page.position.y = y; page.receiveShadow = true; page.name = 'kd-page';
    page.visible = this.renderer.shadowMap.enabled;
    this.scene.add(page);
    const shade = dropShade();
    if (!shade) return;
    const k = MAT_HALF * 2 * 1.5;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(k, k), new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = y + 0.004; m.renderOrder = -1; m.name = 'kd-board-drop-shade'; m.raycast = noRaycast;
    this.boardGroup.add(m);
    this.layoutDropShade();
  }

  private layoutDropShade(): void {
    const shade = this.boardGroup.getObjectByName('kd-board-drop-shade');
    if (!shade) return;
    shade.scale.setScalar(this.dims.mat / MAT_HALF);
    shade.position.x = -0.64 * S - this.dims.rimOffset;
    shade.position.z = 0.35 * S + this.dims.rimOffset;
  }

  private buildTrim(): void {
    for (const obj of this.trim.children) {
      const m = obj as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
      const material: THREE.MeshLambertMaterial = m.userData.ink ?? m.material;
      if (m === this.coords || m === this.corners) material.map?.dispose();
      m.geometry.dispose(); material.dispose();
    }
    this.trim.clear();
    this.coords = this.corners = null;
    const top = BOARD_Y - TILE_THICKNESS;
    const sheet = (size: number, thick: number, color: string, y: number, name: string, offset = 0): void => {
      const geo = roundedSlab(size, thick, 0.25 * S, 0.04 * S);
      const m = new THREE.Mesh(geo, paperMaterial({ color, map: this.paper.map, normalMap: this.paper.normalMap, normalScale: 0.4 }));
      m.position.set(-offset, y, offset); m.castShadow = m.receiveShadow = true; m.name = name;
      this.trim.add(m);
    };
    const d = this.dims;
    const old = this.scene.getObjectByName('kd-stone-landing') as THREE.Mesh<THREE.BufferGeometry, THREE.Material> | undefined;
    if (old) { this.scene.remove(old); old.geometry.dispose(); old.material.dispose(); }
    if (this.drawn) {
      const { board, landing } = this.drawn.trim(d, top);
      this.trim.add(...board);
      this.scene.add(landing);
    } else {
      sheet(d.grout * 2, 0.2 * S, '#212433', top - 0.1 * S, 'kd-board-grout');           // its top meets the tiles' feet
      sheet(d.mat * 2, 0.7 * S, '#554135', top - 0.55 * S, 'kd-board-mat', d.rimOffset);
      // the slate rail on the mat, round the grout: on the classic frame the a-h / 1-8 coordinates are inked on it
      const fGeo = frameSlab(d.frame, d.grout + 0.004, 0.08 * S, 0.25 * S, 0.06 * S, 0.02 * S, d.rimOffset);
      const frame = new THREE.Mesh(fGeo, paperMaterial({ color: RAIL, map: this.paper.map, normalMap: this.paper.normalMap, normalScale: 0.35 }));
      sunset(frame.material, 'frame');
      frame.position.y = top - 0.2 * S + 0.04 * S; frame.castShadow = frame.receiveShadow = true; frame.name = 'kd-board-frame';
      this.trim.add(frame, inlay(d, top - 0.12 * S, this.paper));
      this.scene.add(landing(d, top - 0.9 * S, this.paper, this.paving));
    }
    if (d.corners) this.buildCorners(); else this.buildCoords(top - 0.12 * S + 0.003);
    if (this.drawn) this.layGrain();
  }

  private buildBoard(): void {
    this.buildTrim();
    const geo = roundedSlab(this.dims.tileFace, TILE_THICKNESS, 0.088 * S, 0.065 * S);
    for (let i = 0; i < 6; i++) {
      const dark = i >= 3, base = (dark ? DARK_TILES : LIGHT_TILES)[i % 3];
      const map = stoneTexture(base, dark ? '#2c3e4b' : '#876343', 21 + i * 7);
      if (map) { map.anisotropy = this.maxAniso(); this.tileMaps.push(map); }
      const mat = paperMaterial({ color: map ? '#ffffff' : base, map: map ?? this.paper.map, normalMap: this.paper.normalMap, normalScale: 0.26 });
      sunset(mat, 'stone');
      Object.assign(mat.userData, { base, stone: map ?? null });
      this.tileMats.push(mat);
      const run = new THREE.InstancedMesh(geo, mat, 32);
      // Bind the colour buffer before the first render so selection needs no new shader.
      run.setColorAt(0, new THREE.Color(1, 1, 1));
      run.castShadow = run.receiveShadow = true;
      run.frustumCulled = false;
      run.count = 0;
      this.tileRuns.push(run);
      this.boardGroup.add(run);
    }
    const stones = new THREE.Group();
    stones.visible = false;
    this.boardGroup.add(stones);
    let seed = 5;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let sq = 0; sq < 64; sq++) {
      const file = sq & 7, rank = sq >> 3, dark = (file + rank) % 2 === 0;
      const index = (dark ? 3 : 0) + Math.floor(rand() * 3) % 3;
      const tile = new THREE.Mesh(geo, this.tileMats[index]);
      tile.userData.run = index;
      tile.userData.slot = this.tileRuns[index].count++;
      tile.userData.turn = (rand() - 0.5) * 0.012;               // hand-laid: never quite square
      tile.name = `kd-tile-${sq}`; tile.userData.square = sq;
      this.tiles.push(tile);
      stones.add(tile);
    }
    this.layoutTiles();
  }

  /** Sky Lift moves the drawn slab only. Picking and the resting layout stay on the square. */
  carryTile(square: number, at?: THREE.Vector3, depth = 0): void { this.syncTile(this.tiles[square], at, depth); }

  private syncTile(tile: THREE.Mesh, at?: THREE.Vector3, depth = 0): void {
    const run = this.tileRuns[tile.userData.run];
    tile.updateMatrix();
    if (at) {
      // A ridge pulls up the stone under the surface. The top stays level with the rider.
      tile.matrix.elements[5] *= 1 + depth / TILE_THICKNESS;
      tile.matrix.setPosition(at.x, at.y - (TILE_THICKNESS + depth) / 2, at.z);
    }
    run.setMatrixAt(tile.userData.slot, tile.visible ? tile.matrix : HIDDEN_TILE);
    run.instanceMatrix.needsUpdate = true;
  }

  private layoutTiles(): void {
    if (this.corners) this.corners.visible = this.coordsShown && !this.arriveAnim;   // the labels wait for the tiles to land
    for (let sq = 0; sq < 64; sq++) {
      const { x, z } = squareToWorld(sq, this._flipped), t = this.tiles[sq];
      t.position.set(x, -TILE_THICKNESS / 2 + this.getTileLift(sq) + this.arriveOffset(sq), z);
      const u = this.arriveProgress(sq);
      t.scale.setScalar(0.9 + 0.1 * u);
      t.rotation.y = this.drawn ? 0 : t.userData.turn;
      t.visible = u > 0.001;
      this.syncTile(t);
    }
  }
  private arriveProgress(sq: number): number {
    const a = this.arriveAnim;
    return a ? smoother((a.t - a.delays[sq]) / a.dur) : 1;
  }
  private arriveOffset(sq: number): number { return -(1 - this.arriveProgress(sq)) * 0.9 * S; }

  private liftSpring(square: number): Spring {
    let s = this.tileLift.get(square);
    if (!s) { s = new Spring({ value: 0, hz: 3.4, zeta: 0.5 }); this.tileLift.set(square, s); }
    return s;
  }

  /** a-h along the near edge and 1-8 along the left, inked on the slate rail: 16 quads on one glyph atlas, one draw. */
  private buildCoords(y: number): void {
    const d = this.dims, compactRim = this.compact;
    const atlas = compactRim ? phoneCoordAtlas(true) : coordAtlas();
    if (!atlas) return;
    atlas.anisotropy = this.maxAniso();
    const rim = d.frame + d.rimOffset - d.grout, offset = d.grout + rim / 2;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], middle: number[] = [];
    for (let i = 0; i < 16; i++) {
      // slots 0-7: files under columns 0-7; slots 8-15: ranks beside rows 0-7 (row 0 is the far edge)
      // The compact rail leaves less room beside a rook. Keep the entire digit on the rail.
      const n = i & 7, file = i < 8, x = file ? (n - 3.5) * TILE_SIZE : -offset - rim * (compactRim ? .08 : .035);
      const z = file ? offset : (n - 3.5) * TILE_SIZE;
      const hw = rim * (file ? .48 : compactRim ? .408 : .44), hh = rim * (compactRim && !file ? 0.57 : 0.48);
      pos.push(x - hw, y, z + hh, x + hw, y, z + hh, x + hw, y, z - hh, x - hw, y, z - hh);
      uv.push(0, 0, 0, 0, 0, 0, 0, 0);
      for (let j = 0; j < 4; j++) middle.push(file ? x : -offset, y, z);
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 64 }, () => [0, 1, 0]).flat(), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('middle', new THREE.Float32BufferAttribute(middle, 3));
    geo.setIndex(idx);
    const mat = paperMaterial({ color: '#ffffff', map: atlas, normalMap: this.paper.normalMap, normalScale: 0.2 });
    Object.assign(mat, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.coords = new THREE.Mesh(geo, mat);
    this.coords.userData.ink = mat;
    this.coords.name = 'kd-board-coords'; this.coords.receiveShadow = true; this.coords.renderOrder = 1; this.coords.raycast = noRaycast;
    this.coords.visible = this.coordsShown;
    this.trim.add(this.coords);
    this.layoutCoords();
  }
  /** Point each label quad at its glyph for the current side: a-h / 1-8 for white, h-a / 8-1 for black. */
  private layoutCoords(): void {
    if (this.corners) this.layoutCorners();
    if (!this.coords) return;
    const uv = this.coords.geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < 16; i++) {
      const glyph = coordGlyph(i, this._flipped);
      const u0 = glyph / 8, u1 = (glyph + 1) / 8, v0 = i < 8 ? 0.5 : 0, v1 = i < 8 ? 1 : 0.5;
      uv.setXY(i * 4, u0, v0); uv.setXY(i * 4 + 1, u1, v0); uv.setXY(i * 4 + 2, u1, v1); uv.setXY(i * 4 + 3, u0, v1);
    }
    uv.needsUpdate = true;
  }
  /**
   * Build 2: a-h in the bottom right corner of the near rank's squares and 1-8 in the bottom left corner of the left
   * file's squares, on the tile tops: 16 quads on one atlas, one draw. Dark ink on a light square, cream on a dark one.
   */
  private buildCorners(): void {
    const atlas = phoneCoordAtlas();
    if (!atlas) return;
    atlas.anisotropy = this.maxAniso();
    const pos: number[] = [], idx: number[] = [], f = this.dims.tileFace / 2;
    for (let i = 0; i < 16; i++) {
      const n = i & 7, file = i < 8, q = (file ? CORNER_FILE : CORNER_RANK) / 2;
      const cx = (file ? n - 3.5 : -3.5) * TILE_SIZE, cz = (file ? 3.5 : n - 3.5) * TILE_SIZE;
      // the quad's corner meets the face's corner, CORNER_PAD in: the glyph sits clear of the card's foot line
      const x = file ? cx + f - CORNER_PAD - q : cx - f + CORNER_PAD + q, z = cz + f - CORNER_PAD - q;
      pos.push(x - q, BOARD_Y, z + q, x + q, BOARD_Y, z + q, x + q, BOARD_Y, z - q, x - q, BOARD_Y, z - q);
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 64 }, () => [0, 1, 0]).flat(), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(128).fill(0), 2));
    geo.setIndex(idx);
    const mat = paperMaterial({ color: '#ffffff', map: atlas, normalMap: this.paper.normalMap, normalScale: 0.15 });
    Object.assign(mat, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.corners = new THREE.Mesh(geo, mat);
    // above the feet's contact shade (renderOrder 1), so a card's shade never greys a label
    this.corners.name = 'kd-board-corner-coords'; this.corners.receiveShadow = true; this.corners.renderOrder = 2; this.corners.raycast = noRaycast;
    this.corners.visible = this.coordsShown && !this.arriveAnim;
    this.trim.add(this.corners);
    this.layoutCorners();
  }
  private cornersLifted = false;
  /** Each corner label rides its tile's lift (a phone lifts no tile on hover, but a selection may). */
  private liftCorners(): void {
    const p = this.corners!.geometry.getAttribute('position') as THREE.BufferAttribute;
    let any = false;
    for (let i = 0; i < 16; i++) {
      const n = i & 7, col = i < 8 ? n : 0, row = i < 8 ? 7 : n;
      const file = this._flipped ? 7 - col : col, rank = this._flipped ? row : 7 - row;
      const lift = this.getTileLift((rank << 3) | file), y = BOARD_Y + 0.004 + lift;
      if (Math.abs(lift) > 1e-4) any = true;                     // a dip (below rest) counts too: the next frame puts it back
      for (let k = 0; k < 4; k++) p.setY(i * 4 + k, y);
    }
    this.cornersLifted = any;
    p.needsUpdate = true;
  }
  /** Point each corner quad at its glyph for the current side, in the ink of the square under it. */
  private layoutCorners(): void {
    const uv = this.corners!.geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < 16; i++) {
      const n = i & 7, file = i < 8, dark = file ? darkAt(n, 7) : darkAt(0, n), glyph = coordGlyph(i, this._flipped);
      const row = (file ? 0 : 2) + (dark ? 1 : 0), u0 = glyph / 8, u1 = (glyph + 1) / 8, v0 = 1 - (row + 1) / 4, v1 = 1 - row / 4;
      uv.setXY(i * 4, u0, v0); uv.setXY(i * 4 + 1, u1, v0); uv.setXY(i * 4 + 2, u1, v1); uv.setXY(i * 4 + 3, u0, v1);
    }
    uv.needsUpdate = true;
    this.liftCorners();
  }
  /** The painted court draws its own set of coordinates. */
  get coordinatesVisible(): boolean { return this.coordsShown; }
  /** Show or hide the a-h / 1-8 labels: the frame labels, or the corner labels of the phone build. */
  setCoordinates(shown: boolean): void {
    if (shown === this.coordsShown) return;
    this.coordsShown = shown;
    if (this.coords) this.coords.visible = shown;
    if (this.corners) this.corners.visible = shown && !this.arriveAnim;
    this.requestRender();
  }
  /** The 16 labels as drawn now: the near edge left to right, then the left edge far to near (diagnostics). */
  get coordLabels(): string[] { return Array.from({ length: 16 }, (_, i) => coordLabel(i, this._flipped)); }

  private buildBases(): THREE.InstancedMesh {
    const disk = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    const bases = new THREE.InstancedMesh(disk, new THREE.MeshBasicMaterial({ visible: false }), 64);
    bases.name = 'kd-piece-bases';
    bases.count = 0;
    bases.frustumCulled = false;
    this.boardGroup.add(bases);
    return bases;
  }

  /** Retain the full phone hit disc under the new soft contact, without drawing a token. */
  pickBase(ray: THREE.Raycaster): number | undefined {
    if (!this.compact) return;
    if (this.dirty) this.syncFootAo();
    if (!this.bases?.count) return;
    const id = ray.intersectObject(this.bases, false)[0]?.instanceId;
    return id === undefined ? undefined : this.baseSquares[id];
  }

  /** Sync each contact shadow to the tile and each compact base to its standee's hinge. */
  private syncFootAo(): void {
    const ao = this.footAo, o = FOOT_TMP;
    const bases = this.compact ? this.bases ??= this.buildBases() : undefined;
    ao.count = 0;
    let baseCount = 0;
    const turn = this.boardGroup.rotation.y, sin = Math.sin(turn), cos = Math.cos(turn);
    for (const p of this.pieces) {
      if (ao.count > 64 * 3 - 3 || baseCount >= 64) break;
      const stand = Math.min(1, Math.max(0, p.hingeP ?? 1));
      if (!p.root.visible) continue;
      // A little extra perspective on the far half. Scale about the foot, with its
      // hit mesh and caster, continuously through glides and turns of the board.
      const { x, z } = p.root.position;
      const far = clampTo((x * sin - z * cos) / BOARD_HALF, 0, 1);
      const k = 1 - far * (this.compact ? .05 : .08);
      if (p.currentBank?.character === 'symbol') p.root.scale.setScalar(1);
      else p.root.scale.set(k, k, k * (this.compact ? COMPACT_DEPTH : STANDEE_DEPTH));
      const stamp = p.projectFeet?.();
      if (stand < 0.05) continue;
      // Pixel figures paint their current silhouettes above the cached court.
      if (!this.drawn || !stamp) addFootLight(ao, p, stand, BOARD_Y + this.getTileLift(p.square), sin, cos, stamp);
      if (bases && stand >= 0.5 && p.square >= 0 && p.square < 64) {
        this.baseSquares[baseCount] = p.square;
        o.position.copy(p.root.position);
        o.position.y += 0.012;
        o.scale.set(TILE_SIZE * 0.32 * stand, 1, TILE_SIZE * 0.12 * stand);
        o.updateMatrix();
        bases.setMatrixAt(baseCount++, o.matrix);
      }
    }
    ao.instanceMatrix.needsUpdate = true;
    if (ao.instanceColor) ao.instanceColor.needsUpdate = true;
    if (bases) {
      bases.count = baseCount;
      bases.instanceMatrix.needsUpdate = true;
      bases.boundingSphere = null;
    }
  }

  /** Lay the drawn stones of the pixel board, or null for the printed board. */
  setDrawn(drawn: DrawnBoard | null): void {
    this.drawn = drawn;
    const printed: THREE.Material = this.footAo.userData.printed ??= this.footAo.material;
    this.footAo.material = drawn?.shade ?? printed;
    this.footAo.castShadow = !!drawn;
    this.footAo.customDepthMaterial = drawn?.caster;
    const under = this.boardGroup.getObjectByName('kd-board-drop-shade');
    if (under) under.visible = !drawn;
    this.layStones();
    this.layoutTiles();
    this.buildTrim();
    this.layGrain();
    this.markShadowsDirty();
    this.requestRender();
  }

  private layStones(): void {
    this.tileRuns.forEach((run, i) => {
      run.geometry = this.drawn?.slab ?? this.tiles[0].geometry;
      run.material = this.drawn?.tiles[i] ?? this.tileMats[i];
    });
  }

  /** Paper fibre would break up the flat tones of a drawn board. */
  private layGrain(): void {
    if (this.coords) this.coords.material = this.drawn?.letters ?? this.coords.userData.ink;
    this.scene.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
      if (!m?.normalMap || m.normalMap !== this.paper.normalMap) return;
      const grain: number = m.userData.grain ??= m.normalScale.x;
      m.normalScale.setScalar(this.drawn ? 0 : grain);
    });
  }

  private applySkin(tex: THREE.Texture | null): void {
    if (this.skin && this.skin !== tex) this.skin.dispose();
    this.skin = tex;
    for (const m of this.tileMats) {
      const { base, stone } = m.userData as { base: string; stone: THREE.Texture | null };
      if (tex) { m.map = tex; m.color.set(base).lerp(new THREE.Color('#ffffff'), 0.35); }
      else { m.map = stone ?? this.paper.map; m.color.set(stone ? '#ffffff' : base); }
    }
    this.requestRender();
  }

  /** Back the camera off until the board corners and the far rank's figures fit with a margin. */
  private fitCamera(): void {
    const c = this.camera, margin = this._isPhone ? this.dims.margin : 0.967, F = this.dims.fit;
    // the far rank's tops: a card of length L stands 4.6 S (x the piece scale) tall at the 22° lean; a larger lean puts
    // the top lower and further back, and the stretch makes it longer (at 22° and 1x this is the old fit exactly)
    const heightScale = this.compact ? COMPACT_STANDEE_HEIGHT : STANDEE_HEIGHT, depthScale = this.compact ? COMPACT_DEPTH : STANDEE_DEPTH;
    const L22 = 22 * DEG, L = (4.6 * S * Math.max(1, this.pieceScale) * this.yScale * heightScale) / Math.cos(L22);
    const top = L * Math.cos(this.cardLean), back = -BOARD_HALF - L * (Math.sin(this.cardLean) - Math.sin(L22)) * depthScale;
    const pts = [
      [-F, 0, -F], [F, 0, -F], [-F, 0, F], [F, 0, F],
      [-BOARD_HALF, top, back], [BOARD_HALF, top, back],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    // A wide cutout can project past the end file even when its top fits.
    const foot = -BOARD_HALF + TILE_SIZE / 2 + FOOT_OFFSET_Z;
    const depth = L * Math.sin(this.cardLean) * depthScale;
    const widthScale = this.compact ? COMPACT_STANDEE_WIDTH : 1;
    const side = BOARD_HALF - TILE_SIZE / 2 + STILL_HALF_WIDTH_PX * UNITS_PER_BOARD_PX * this.pieceScale * widthScale;
    const art = [
      [-side, 0, foot], [side, 0, foot],
      [-side, top, foot - depth], [side, top, foot - depth],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z + CARD_THICKNESS));
    const v = new THREE.Vector3();
    const hostWidth = this.width / (c.aspect * this.height);
    const inside = (p: THREE.Vector3, edge: number): boolean => {
      v.copy(p).project(c);
      return Math.abs(v.x) <= edge * hostWidth && Math.abs(v.y) <= edge;
    };
    const fits = (dist: number): boolean => {
      this.placeCamera(dist);
      return pts.every(p => inside(p, margin)) && art.every(p => inside(p, 1));
    };
    let lo = 20 * S, hi = 600 * S;
    for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    this.placeCamera(hi);
    if (this.camKicking) this.applyCameraKick();               // a thump in flight goes on from the new base pose
  }
  private placeCamera(dist: number): void {
    const c = this.camera, t = this.dims === COMPACT_DIMS ? COMPACT_TARGET : VIEW.target;
    const pitch = VIEW.pitch;
    c.position.set(t.x, t.y + dist * Math.sin(pitch), t.z + dist * Math.cos(pitch));
    c.near = Math.max(1, dist * 0.4); c.far = dist * 2.2;
    c.lookAt(t); c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.baseCamPos.copy(c.position); this.baseCamQuat.copy(c.quaternion);
    if (this.post) this.post.focus.copy(VIEW.focus);
  }
  /** The camera at its base pose plus the thump: a dip, a nudge along the blow and a small pitch down. */
  private applyCameraKick(): void {
    const c = this.camera, u = clampTo(this.camKick.x, -1, 1), t = this.dims === COMPACT_DIMS ? COMPACT_TARGET : VIEW.target;
    const drop = CAMERA_THUMP.drop * this.camAmp * u, nudge = CAMERA_THUMP.nudge * (this.camAmp / CAMERA_THUMP.maxStrength) * u;
    const nx = this.camDir.x * nudge, nz = this.camDir.y * nudge;
    c.position.set(this.baseCamPos.x + nx, this.baseCamPos.y - drop, this.baseCamPos.z + nz);
    c.lookAt(this.camLook.set(t.x + nx, t.y - drop * CAMERA_THUMP.pitch, t.z + nz));
    c.updateMatrixWorld();
    if (onePixel && this.pixels) this.kickWhole(this.pixels.block * this.renderer.getPixelRatio());
  }
  /** In one pixel size the thump may not tilt the picture: it moves by as many whole pixels as the middle of the board would. */
  private kickWhole(unit: number): void {
    const c = this.camera, { width, height } = this.renderer.domElement; c.clearViewOffset();
    const moved = this.camLook.copy(VIEW.target).project(c), x = moved.x, y = moved.y;
    c.position.copy(this.baseCamPos); c.quaternion.copy(this.baseCamQuat); c.updateMatrixWorld();
    const rest = this.camLook.copy(VIEW.target).project(c), whole = (v: number) => Math.round(v / 2 / unit) * unit;
    const dx = whole((x - rest.x) * width), dy = whole((y - rest.y) * height);
    if (dx || dy) c.setViewOffset(width, height, -dx, dy, width, height);
  }
  /** Stop the thump and put the camera back on the exact base pose. */
  private resetCameraKick(): void {
    const was = this.camKicking;
    this.camKick.reset(0); this.camKicking = false; this.camAmp = 0;
    if (!was) return;
    this.camera.position.copy(this.baseCamPos); this.camera.quaternion.copy(this.baseCamQuat);
    if (onePixel) this.camera.clearViewOffset();
    this.camera.updateMatrixWorld();
    this.dirty = true;
  }
}

const HIDDEN_TILE = new THREE.Matrix4().makeTranslation(0, -1000, 0);
const FOOT_TMP = new THREE.Object3D();
/** Decorations never take a tap (the picker aims at the board plane and the cards). */
const noRaycast = (): void => {};

/** A flat frame (a rounded square with a rounded square hole) with a soft bevel; top at +thick/2, uv in world units. */
function frameSlab(outerHalf: number, innerHalf: number, thick: number, rOut: number, rIn: number, bevel: number, rimOffset: number): THREE.BufferGeometry {
  const rect = (path: THREE.Path, h: number, r: number, offset = 0): void => {
    const lo = -h + offset, hi = h + offset;
    path.moveTo(lo + r, lo); path.lineTo(hi - r, lo); path.quadraticCurveTo(hi, lo, hi, lo + r); path.lineTo(hi, hi - r); path.quadraticCurveTo(hi, hi, hi - r, hi);
    path.lineTo(lo + r, hi); path.quadraticCurveTo(lo, hi, lo, hi - r); path.lineTo(lo, lo + r); path.quadraticCurveTo(lo, lo, lo + r, lo);
  };
  const s = new THREE.Shape(), hole = new THREE.Path();
  rect(s, outerHalf - bevel, rOut, -rimOffset); rect(hole, innerHalf + bevel, rIn); s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, thick - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox!.max.y + thick / 2, 0);
  const P = geo.attributes.position, UV = geo.attributes.uv;
  for (let i = 0; i < P.count; i++) UV.setXY(i, P.getX(i), -P.getZ(i));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}

/** The coordinate glyphs, lettered in gold: a-h on the top row, 1-8 on the bottom (Canvas2D; null outside a browser). */
function coordAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cell = 128, c = document.createElement('canvas'); c.width = cell * 8; c.height = cell * 2;
  const g = c.getContext('2d');
  if (!g) return null;
  let seed = 11;
  const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.font = `700 ${Math.round(cell * 0.86)}px Georgia, 'Times New Roman', serif`;
  ['abcdefgh', '12345678'].forEach((row, j) => [...row].forEach((ch, i) => {
    g.save();
    g.translate((i + 0.5) * cell + (r() - 0.5) * 3, (j + 0.5) * cell + (j ? 6 : -2) + (r() - 0.5) * 3);
    g.rotate((r() - 0.5) * 0.07);                                   // a hand, not a font
    g.strokeStyle = '#261810'; g.globalAlpha = 0.16; g.lineWidth = cell * 0.07; g.strokeText(ch, 0, 0);   // the ink bleeds into the fibre
    g.globalAlpha = 1; g.fillStyle = RAIL_INK; g.fillText(ch, 0, 0);
    g.restore();
  }));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Phone lettering fills each atlas cell. Corners use dark and cream inks; the compact rim uses gold ink.
 */
function phoneCoordAtlas(rim = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const rows = rim ? ['abcdefgh', '12345678'] : ['abcdefgh', 'abcdefgh', '12345678', '12345678'];
  const cell = 128, c = document.createElement('canvas'); c.width = cell * 8; c.height = cell * rows.length;
  const g = c.getContext('2d');
  if (!g) return null;
  let seed = 13;
  const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  g.font = `700 ${Math.round(cell * 0.94)}px Georgia, 'Times New Roman', serif`;
  // One scale for each row: its largest ink box, with the edge stroke, fills 90% of a cell. The glyphs keep their sizes to
  // each other, and no ink reaches the next cell of the atlas.
  const box = (ch: string): [number, number] => {
    const m = g.measureText(ch);
    return [(m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? m.width), (m.actualBoundingBoxAscent ?? cell * 0.66) + (m.actualBoundingBoxDescent ?? 0)];
  };
  const fill = (row: string): number => Math.min(...[...row].map(ch => box(ch)).map(([w, h]) => cell * 0.9 / (Math.max(w, h) + cell * 0.07)));
  const files = fill('abcdefgh'), ranks = fill('12345678');
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const m = g.measureText(ch), up = m.actualBoundingBoxAscent ?? cell * 0.66, down = m.actualBoundingBoxDescent ?? 0, k = row === 'abcdefgh' ? files : ranks;
    const cream = rim || j % 2 === 1, ink = rim ? RAIL_INK : cream ? CORNER_INK.dark : CORNER_INK.light;
    g.save();
    g.translate((i + 0.5) * cell + (r() - 0.5) * 2, (j + 0.5) * cell + k * (up - down) / 2 + (r() - 0.5) * 2);
    g.rotate((r() - 0.5) * 0.06);                                   // a hand, not a font
    // Use the narrow strip left at the front of the phone rim, including the usual side bearings of each digit.
    const kx = rim && row === '12345678' ? cell * 0.86 / (box(ch)[0] + cell * 0.07) : k;
    g.scale(kx, k);
    if (cream) { g.strokeStyle = '#3b2c1e'; g.globalAlpha = 0.55; g.lineWidth = cell * 0.07; g.strokeText(ch, 0, 0); }
    else { g.strokeStyle = ink; g.globalAlpha = 0.16; g.lineWidth = cell * 0.06; g.strokeText(ch, 0, 0); }   // the ink bleeds into the fibre
    g.globalAlpha = 1; g.fillStyle = ink; g.fillText(ch, 0, 0);
    g.restore();
  }));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The board's soft drop shade on the page when there is no lens (a blurred rounded square; null outside a browser). */
function dropShade(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return null;
  const k = n / 1.5, x = (n - k) / 2 + 6, off = 4 * n;               // the shape drawn off canvas: only its shadow lands
  g.shadowColor = 'rgba(70,48,28,0.5)'; g.shadowBlur = n * 0.09; g.shadowOffsetX = off;
  g.fillStyle = '#000'; g.beginPath();
  if (g.roundRect) g.roundRect(x - off, x, k - 12, k - 12, n * 0.03); else g.rect(x - off, x, k - 12, k - 12);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A rounded-corner slab with a soft bevel (an embossed card tile); the top face is at y = 0, uv 0..1 over the face. */
function roundedSlab(size: number, thick: number, radius: number, bevel: number): THREE.BufferGeometry {
  const h = size / 2 - bevel, r = Math.min(radius, h * 0.5), s = new THREE.Shape();
  s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, thick - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  geo.translate(0, -geo.boundingBox!.max.y + thick / 2, 0);   // centred on its thickness: top at +thick/2
  const P = geo.attributes.position, UV = geo.attributes.uv, half = size / 2;
  for (let i = 0; i < P.count; i++) UV.setXY(i, (P.getX(i) + half) / size, 1 - (P.getZ(i) + half) / size);
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}

/** Marbled stone paper for one tile variant (Canvas2D); null outside a browser. */
function stoneTexture(base: string, vein: string, seed: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return null;
  let s = seed;
  const r = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const tone = (hex: string, k: number): string => { const col = new THREE.Color(hex); col.offsetHSL(0, 0, k); return `#${col.getHexString()}`; };
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 16; i++) {
    const x = r() * n, y = r() * n, rad = (0.15 + r() * 0.4) * n, gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const col = r() < 0.5 ? tone(base, 0.04) : tone(base, -0.05);
    gr.addColorStop(0, col + '8c'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    g.strokeStyle = vein; g.globalAlpha = 0.14 + r() * 0.12; g.lineWidth = 1 + r() * 1.6; g.beginPath();
    let x = r() * n, y = -4; g.moveTo(x, y);
    while (y < n) { x += (r() - 0.5) * 0.26 * n; y += (0.08 + r() * 0.13) * n; g.lineTo(x, y); }
    g.stroke();
  }
  g.globalAlpha = 0.1; g.fillStyle = vein;
  for (let i = 0; i < 260; i++) g.fillRect(r() * n, r() * n, 1, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
