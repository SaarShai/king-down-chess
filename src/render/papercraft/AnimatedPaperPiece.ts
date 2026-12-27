// An animated laminated paper standee (Phase 0A winner, Impl 1: the GPU-shader card).
// The decoded WebP frame of a character-runtime bank is the card texture as it is. One patched paper material draws
// the kraft cut edge, the pale lit inner rim, the paper tooth, the foot contact shade, the hit flash and a tint on the
// GPU. Thin kraft core slabs give the card its edge; a stock MeshDepthMaterial bound to the live frame makes the cast
// shadow move with the arms and weapons. Framing is in geometry (bank pivot = hinge foot), so the feet never jitter.
// Frames upload premultiplied, so a transparent texel never bleeds a dark fringe into the silhouette at 1x; a narrow
// cream die-cut margin round the painted figure makes the card read as laminated cardstock on light stone.
import * as THREE from 'three';
import { sunset } from './Sunset';
import { paperMaterial, type PaperTextureSet } from './lib/paperkit-3d.js';
import { FlapSpring, Spring } from './lib/paper-motion.js';
import { bankScale, frameAt, type RuntimeBank, type RuntimeFrame } from '../painted/character-runtime.mjs';
import { BOARD_Y, springImpulse, TILE_SIZE, type PaperPieceHandle } from './types';
import { FEEL_PORT } from './feel-mix';
import { detectSharpness, resolveSharpness, type Sharpness } from './Sharpness';
import { DEFAULT_CARD_LEAN, DEFAULT_Y_SCALE } from './CardPose';
import { decodeCollapse } from './vfx/CollapseSheet';
import { Brace } from './vfx/Brace';
import { DEFEAT_LIFE_MS, defeatFrame, recoilFrame, breaksApart, type Blow, selfRemovalFrame, SELF_REMOVAL_MS, type DefeatFrame, type DefeatMode } from './PaperDefeat';
import { impactRim } from './vfx/Rim';
import { cellUv, COLLAPSE_FADE_MS, COLLAPSE_FLOOR, COLLAPSE_HOLD_MS, COLLAPSE_MS, isMomentBank, type MomentBank } from './MomentSheets';

const settle = (s: Spring): boolean => {
  if (Math.abs(s.x - s.target) < 2e-4 && Math.abs(s.v) < 2e-3) { s.x = s.target; s.v = 0; return true; }
  return false;
};
const smoother = (u: number): number => { u = Math.min(1, Math.max(0, u)); return u * u * u * (u * (u * 6 - 15) + 10); };
const clampTo = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The card's lean spring at rest (the hit, the hop wobble, the wind-up). */
export const DEFAULT_LEAN_SPRING = { hz: 4.2, zeta: 0.3 } as const;
/**
 * A unit-mass { stiffness, damping } spring (PaperCombat planCheckmateBow().spring) as the { hz, zeta } of a Spring:
 * stiffness = w^2 and damping = 2 zeta w.
 */
export function leanSpringOf(spring: { stiffness: number; damping: number }): { hz: number; zeta: number } {
  const w = Math.sqrt(Math.max(1e-6, spring.stiffness));
  return { hz: w / (2 * Math.PI), zeta: Math.max(0, spring.damping) / (2 * w) };
}
/** The landing settle: the forward lean (rad) at strength 1, and the most strength it takes. */
export const LANDING_SETTLE = { lean: FEEL_PORT.landingSettle, maxStrength: 2 } as const;
/** The skid: the default tilt against the shove (rad), its most, and how long the card holds it (the shove slide, ms). */
export const SKID_LEAN = { amount: FEEL_PORT.ogre.skidLean, max: 0.3, durationMs: FEEL_PORT.ogre.slideMs } as const;

// ---------------------------------------------------------------------------------------------------------------
// constants: spike D / sprite bench values, scaled from its 4-unit square to TILE_SIZE
// ---------------------------------------------------------------------------------------------------------------
const S = TILE_SIZE / 4;
/** World units per game board px: the Archer (120 board px) stands 4.3 units on a 4-unit square, as in spike D. */
export const UNITS_PER_BOARD_PX = (4.3 * S) / 120;
/** Frameless cutouts are on by default on both phone and desktop (?frameless=0 restores the cream die-cut cardstock border). */
export const DEFAULT_FRAMELESS = true;
/** Default piece scale multiplier on both phone and desktop (?piecescale=<num> overrides). */
export const DEFAULT_PIECE_SCALE = 1.25;
/** ?frameless=0 restores the cream die-cut cardstock border and kraft core slabs; default is DEFAULT_FRAMELESS (true). */
export function framelessOf(search = globalThis.location?.search ?? ''): boolean {
  const raw = new URLSearchParams(search).get('frameless');
  if (raw === '0') return false;
  if (raw === '1') return true;
  return DEFAULT_FRAMELESS;
}
/** ?piecescale=<num> multiplies UNITS_PER_BOARD_PX (clamped to 0.5..2.0; default DEFAULT_PIECE_SCALE). */
export function pieceScaleOf(search = globalThis.location?.search ?? ''): number {
  const raw = new URLSearchParams(search).get('piecescale');
  if (!raw) return DEFAULT_PIECE_SCALE;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? clampTo(n, 0.5, 2) : DEFAULT_PIECE_SCALE;
}
export const CARD_THICKNESS = 0.12 * S;
/** The fold line sits in the near part of the square (toward the camera, +z). */
export const FOOT_OFFSET_Z = 1.15 * S;
export const SPRITE_PROGRAM_KEY = 'kd-paper-sprite-v3';
export const DEFAULT_SPRITE_BUDGET = 48 * 1024 * 1024;
const RIM = 0.05 * S, RIM_LIGHT: [number, number] = [0.82, 0.57], TOOTH = 0.3, CONTACT = 0.37, ALPHA_TEST = 0.42;
/** The die-cut margin round the painted figure, as a fraction of the figure's height (~2 %). */
export const DIE_CUT = 0.018;
const KRAFT_HEX = '#b89a72', DARK_HEX = '#3e2a1a', LIT_HEX = '#ffe1a6', FLASH_HEX = '#fff6e2', CREAM_HEX = '#f4ead6', CUT_HEX = '#cbb68e';
const FLAT = -Math.PI / 2 + 0.01;
/** Flat face-down toward the camera (the start-of-game pop-up): the kraft back shows until the card stands. */
const FLAT_DOWN = Math.PI / 2 - 0.01;
const SLIDE = 26 * S;
const FIBRE_TILE = 8 * S;

/** GPU bytes of an RGBA8 texture with its mip chain. */
export const mipBytes = (w: number, h: number): number => Math.round((w * h * 4 * 4) / 3);

// ---------------------------------------------------------------------------------------------------------------
// SpriteTextureCache: decoded frames as GPU textures, LRU by bytes (not by frame count)
// ---------------------------------------------------------------------------------------------------------------
export interface SpriteImage { width: number; height: number; naturalWidth?: number; naturalHeight?: number }
export interface SpriteEntry { readonly url: string; readonly texture: THREE.Texture; readonly width: number; readonly height: number; readonly bytes: number; pins: number }
export interface SpriteCacheOptions {
  /** Most decoded GPU bytes to keep (pinned frames can go over it). Default 48 MiB. */
  budgetBytes?: number;
  /** Fetch and decode one frame. Default: an Image with crossOrigin 'anonymous' and decode(). `again`: the last try failed. */
  load?: (url: string, again?: boolean) => Promise<SpriteImage>;
  /** Upload each new texture at once (renderer.initTexture), not in the first draw that uses it. */
  renderer?: THREE.WebGLRenderer | null;
  anisotropy?: number;
  /** The character-art sharpness (Sharpness.ts; default 'e'). */
  sharp?: Sharpness;
  /** Mobile tier: skip eager GPU uploads on background preloads. */
  mobile?: boolean;
  /** Most concurrent image loads in flight at once (default 3). */
  maxConcurrent?: number;
}

// A Paladin needs two collapse sheets plus its swing in 48 MiB. Use 256 px
// cells on desktop and 192 px on a phone, preserving the whole painted grid.
const flippedBitmaps = new WeakSet<SpriteImage>();
function closeSheet(image: SpriteImage): void {
  if (flippedBitmaps.delete(image)) (image as ImageBitmap).close();
}
const defaultLoad = async (url: string, mobile: boolean, again = false): Promise<SpriteImage> => {
  const collapse = url.includes('/moments/painted/collapse-');
  // Premultiply the selected poses before WebGL sees them. Keep the native
  // pixels for the soles, pick mask and weapon sockets on either screen.
  const pose = url.includes('/character-runtime/assets/') || url.startsWith('/ui/papercraft/');
  if ((pose || collapse || mobile && url.includes('/moments/painted/')) && typeof createImageBitmap === 'function') {
    try {
      const data = await (await fetch(url)).blob();
      const decode = collapse ? decodeCollapse : createImageBitmap;
      const bitmap = await decode(data, {
        imageOrientation: 'flipY', premultiplyAlpha: 'premultiply',
        ...(!pose && { resizeWidth: mobile ? 768 : 1024, resizeQuality: 'medium' as const }),
      });
      flippedBitmaps.add(bitmap);
      return bitmap;
    } catch { /* Full-resolution Image on browsers without bitmap resampling. */ }
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  if (url.startsWith('/ui/pieces/')) img.fetchPriority = 'high';
  if (!again) { img.src = url; await img.decode(); return img; }
  // A new Image may get the old answer from the memory of the page: a new try makes a new request.
  const response = await fetch(url, { cache: 'reload' });
  if (!response.ok) throw new Error(`The piece art did not load: ${response.status} ${url}`);
  const local = URL.createObjectURL(await response.blob());
  try { img.src = local; await img.decode(); } finally { URL.revokeObjectURL(local); }
  return img;
};

interface LoadTask { url: string; gen: number; background: boolean; again?: boolean; resolve: (e: SpriteEntry) => void; reject: (err: unknown) => void }

export class SpriteTextureCache {
  budgetBytes: number;
  renderer: THREE.WebGLRenderer | null;
  mobile: boolean;
  readonly stats = { hits: 0, misses: 0, evictions: 0, loads: 0, failures: 0 };
  /** CPU time of add(): the texture set-up and the GPU upload (initTexture), summed over `frames`. The sharpness runs in the shader, so prep stays near 0. */
  readonly timing = { frames: 0, prepMs: 0, uploadMs: 0, maxMs: 0 };
  readonly sharp: Sharpness;
  private readonly entries = new Map<string, SpriteEntry>();
  private readonly inflight = new Map<string, Promise<SpriteEntry>>();
  private readonly loadQueue: LoadTask[] = [];
  private activeLoads = 0;
  private readonly maxConcurrent: number;
  private readonly loader: (url: string, again?: boolean) => Promise<SpriteImage>;
  private readonly anisotropy: number;
  private total = 0;
  private generation = 0;

  constructor({ budgetBytes = DEFAULT_SPRITE_BUDGET, load, renderer = null, anisotropy = 8, sharp = resolveSharpness(), mobile = false, maxConcurrent = 3 }: SpriteCacheOptions = {}) {
    this.budgetBytes = budgetBytes; this.loader = load ?? ((url, again) => defaultLoad(url, this.mobile, again)); this.renderer = renderer; this.anisotropy = anisotropy; this.sharp = sharp; this.mobile = mobile; this.maxConcurrent = Math.max(1, maxConcurrent);
  }
  get bytes(): number { return this.total; }
  get size(): number { return this.entries.size; }
  has(url: string): boolean { return this.entries.has(url); }
  /** Oldest first. */
  keys(): string[] { return [...this.entries.keys()]; }

  /** The cached frame, marked most recent; undefined (a miss) when it is not decoded. */
  get(url: string): SpriteEntry | undefined {
    const e = this.entries.get(url);
    if (!e) { this.stats.misses++; return undefined; }
    this.stats.hits++;
    this.entries.delete(url); this.entries.set(url, e);
    return e;
  }

  /** Make a texture from a decoded image and cache it (replaces an older entry for the url). */
  add(url: string, image: SpriteImage, opts?: { deferUpload?: boolean }): SpriteEntry {
    const old = this.entries.get(url);
    if (old) {
      this.entries.delete(url);
      this.total -= old.bytes;
      old.texture.dispose();
      if (old.texture.image !== image) closeSheet(old.texture.image as SpriteImage);
    }
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    const t0 = performance.now();
    const texture = new THREE.Texture(image as unknown as HTMLImageElement);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.premultiplyAlpha = true;         // filtered edges blend colour with alpha: no dark fringe (the shader un-premultiplies)
    const maxAniso = this.sharp.maxAniso ? this.renderer?.capabilities?.getMaxAnisotropy() : undefined;
    texture.anisotropy = maxAniso ?? this.anisotropy;
    texture.needsUpdate = true;
    const t1 = performance.now();
    if (!opts?.deferUpload) this.renderer?.initTexture(texture);
    const t2 = performance.now(), T = this.timing;
    T.frames++; T.prepMs += t1 - t0; T.uploadMs += t2 - t1; T.maxMs = Math.max(T.maxMs, t2 - t0);
    const e: SpriteEntry = { url, texture, width, height, bytes: mipBytes(width, height), pins: old?.pins ?? 0 };
    this.entries.set(url, e);
    this.total += e.bytes;
    this.evict(url);
    return e;
  }

  /** The cached frame, or fetch + decode + upload it once (parallel calls share one load, throttled by maxConcurrent).
   *  `figure`: a still that a square waits for. All of them start at once, past the queue of the moving frames. */
  load(url: string, opts?: { background?: boolean; figure?: boolean; again?: boolean }): Promise<SpriteEntry> {
    const hit = this.entries.get(url);
    if (hit) return Promise.resolve(this.get(url)!);
    let p = this.inflight.get(url);
    if (p) return p;
    const gen = this.generation;
    const background = !!opts?.background;
    p = new Promise<SpriteEntry>((resolve, reject) => {
      const task: LoadTask = { url, gen, background, again: opts?.again, resolve, reject };
      if (opts?.figure) { this.start(task); return; }
      if (!background) {
        const bgIdx = this.loadQueue.findIndex(q => q.background);
        if (bgIdx >= 0) this.loadQueue.splice(bgIdx, 0, task);
        else this.loadQueue.push(task);
      } else {
        this.loadQueue.push(task);
      }
      this.pumpLoads();
    });
    this.inflight.set(url, p);
    return p;
  }

  private pumpLoads(): void {
    while (this.activeLoads < this.maxConcurrent && this.loadQueue.length > 0) {
      const task = this.loadQueue.shift()!;
      if (task.gen !== this.generation) {
        this.inflight.delete(task.url);
        task.reject(new Error('sprite cache cleared during load'));
        continue;
      }
      this.activeLoads++;
      this.start(task, () => { this.activeLoads--; this.pumpLoads(); });
    }
  }

  private start(task: LoadTask, done?: () => void): void {
    this.stats.loads++;
    this.loader(task.url, task.again).then(
      (img) => {
        this.inflight.delete(task.url);
        if (task.gen !== this.generation) { closeSheet(img); task.reject(new Error('sprite cache cleared during load')); }
        else { task.resolve(this.add(task.url, img, { deferUpload: this.mobile && task.background })); }
        done?.();
      },
      (err) => {
        this.inflight.delete(task.url);
        this.stats.failures++;
        task.reject(err);
        done?.();
      },
    );
  }

  /** Keep a frame that a card shows: eviction skips pinned entries. */
  pin(url: string): void { const e = this.entries.get(url); if (e) e.pins++; }
  unpin(url: string): void { const e = this.entries.get(url); if (e && e.pins > 0) { e.pins--; this.evict(); } }

  /** Drop least-recent unpinned frames (never `keep`, the one just added) until the cache fits its byte budget;
   *  each evicted texture is disposed. */
  evict(keep?: string): void {
    if (this.total <= this.budgetBytes) return;
    for (const [url, e] of this.entries) {
      if (this.total <= this.budgetBytes) break;
      if (e.pins > 0 || url === keep) continue;
      this.entries.delete(url);
      this.total -= e.bytes;
      e.texture.dispose();
      closeSheet(e.texture.image as SpriteImage);
      this.stats.evictions++;
    }
  }

  /** Free each frame's GPU copy on the renderer that goes away; the decoded images stay, and the next renderer uploads them again. */
  releaseGpu(): void {
    for (const e of this.entries.values()) e.texture.dispose();
    this.renderer = null;
  }

  clear(): void {
    this.generation++;
    for (const e of this.entries.values()) {
      e.texture.dispose();
      closeSheet(e.texture.image as SpriteImage);
    }
    const pending = this.loadQueue.splice(0);
    for (const task of pending) task.reject(new Error('sprite cache cleared during load'));
    this.entries.clear(); this.inflight.clear(); this.total = 0;
  }
  dispose(): void { this.clear(); }
}

let shared: SpriteTextureCache | null = null;
/** One cache for every card on the page (textures are shared between pieces that show the same frame). */
export function sharedSpriteCache(renderer?: THREE.WebGLRenderer, mobile?: boolean): SpriteTextureCache {
  shared ??= new SpriteTextureCache({ sharp: detectSharpness(), mobile: !!mobile });
  if (renderer) shared.renderer = renderer;
  if (mobile !== undefined) shared.mobile = mobile;
  return shared;
}

// ---------------------------------------------------------------------------------------------------------------
// bank sampling
// ---------------------------------------------------------------------------------------------------------------
/** Clip time in ms for a bank, with optional stepped sampling (12 fps rounds down to 83.3 ms steps). */
export function sampleTime(ms: number, stepFps = 0): number {
  if (!(stepFps > 0)) return ms;
  const step = 1000 / stepFps;
  return Math.floor(ms / step + 1e-6) * step;
}
/** The frame a bank shows at clip time ms (character-runtime frameAt), honouring reverse and stepped sampling. */
export function bankFrameAt(bank: RuntimeBank, ms: number, { reverse = false, stepFps = 0 } = {}): RuntimeFrame {
  const t = sampleTime(ms, stepFps);
  return frameAt(bank, reverse ? bank.durationMs - t : t);
}
/** A one-frame bank holding the first or last pose of another (the hold after a turn or an attack). */
export function stillOf(bank: RuntimeBank, last = false): RuntimeBank {
  return { ...bank, id: `${bank.id}:${last ? 'end' : 'start'}`, kind: 'still', durationMs: 1, frames: [last ? bank.frames.at(-1)! : bank.frames[0]] };
}

// ---------------------------------------------------------------------------------------------------------------
// geometry: one plane per card half, framed by the bank (pivot at the hinge foot); uv is the plain canvas uv
// ---------------------------------------------------------------------------------------------------------------
export interface CardGeometry { lo: THREE.BufferGeometry; hi: THREE.BufferGeometry; loBack: THREE.BufferGeometry; hiBack: THREE.BufferGeometry; full: THREE.BufferGeometry; fullBack: THREE.BufferGeometry }

/** Units per canvas px for a bank. */
export const bankUnits = (bank: RuntimeBank, unitsPerBoardPx = UNITS_PER_BOARD_PX): number => bankScale(bank) * unitsPerBoardPx;

/** The canvas rows of each half: the fold line is at mid body height. */
const foldRow = (bank: RuntimeBank): number => bank.pivot[1] - bank.registrationHeightPx * 0.5;

export function bankPlane(bank: RuntimeBank, half: 'lo' | 'hi' | 'full', back: boolean, unitsPerBoardPx = UNITS_PER_BOARD_PX): THREE.BufferGeometry {
  const [cw, ch] = bank.canvasSize, [px, py] = bank.pivot, k = bankUnits(bank, unitsPerBoardPx), yf = foldRow(bank);
  const [y0, y1] = half === 'lo' ? [yf, ch] : half === 'hi' ? [0, yf] : [0, ch];
  const drop = half === 'hi' ? (py - yf) * k : 0;          // the upper half's origin is the fold line (its hinge)
  const geo = new THREE.PlaneGeometry(1, 1);
  const P = geo.attributes.position, UV = geo.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const u = UV.getX(i), v = UV.getY(i), cx = u * cw, cy = y1 - v * (y1 - y0);
    P.setXYZ(i, (cx - px) * k, (py - cy) * k - drop, 0);
    UV.setXY(i, u, 1 - cy / ch);
  }
  if (back) (geo.index!.array as Uint16Array).reverse();    // the same silhouette and uv, facing -z
  geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox();
  return geo;
}

function cardGeometry(bank: RuntimeBank, upb: number): CardGeometry {
  return { lo: bankPlane(bank, 'lo', false, upb), hi: bankPlane(bank, 'hi', false, upb), loBack: bankPlane(bank, 'lo', true, upb), hiBack: bankPlane(bank, 'hi', true, upb), full: bankPlane(bank, 'full', false, upb), fullBack: bankPlane(bank, 'full', true, upb) };
}

// ---------------------------------------------------------------------------------------------------------------
// pick mask: where the figure is on its frame. The frame is the whole canvas, far wider and taller than the figure,
// so the picker asks for the figure, not the frame (a tall card must not take the press of the pawn behind it).
// ---------------------------------------------------------------------------------------------------------------
export interface PickMask { w: number; h: number; a: Uint8ClampedArray }
/** A mask pixel with this alpha or more is figure: the alpha from which the card draws. */
const MASK_ALPHA = Math.round(ALPHA_TEST * 255);
const MASK_SIDE = 128;
// Keep the last frame per image. On an atlas, sample only the shown cell so small frames keep their detail.
const masks = new WeakMap<object, { cell: string; mask: PickMask | null }>();
function pickMask(image: SpriteImage, x: number, y: number, width: number, height: number): PickMask | null {
  const cell = `${x},${y},${width},${height}`, cached = masks.get(image);
  if (cached?.cell === cell) return cached.mask;
  let mask: PickMask | null = null;
  try {
    const k = Math.min(1, MASK_SIDE / Math.max(width, height)), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    if (flippedBitmaps.has(image)) {
      ctx.translate(0, h);
      ctx.scale(1, -1);
      y = image.height - y - height;
    }
    ctx.drawImage(image as unknown as CanvasImageSource, x, y, width, height, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data, a = new Uint8ClampedArray(w * h);
    for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3];
    mask = { w, h, a };
  } catch { /* The whole frame counts as the figure. */ }
  masks.set(image, { cell, mask });
  return mask;
}
/**
 * The distance in mask pixels from (x, y) to the drawn card inside the box [x0, x1) × [y0, y1) (one frame of a
 * sheet), or Infinity when it is more than `reach` pixels away. The drawn card is the figure and its die-cut rim of
 * `rim` pixels, so a point on the rim is at distance 0.
 */
export function maskGap(mask: PickMask, x: number, y: number, reach: number, rim = 0, [x0, y0, x1, y1]: readonly [number, number, number, number] = [0, 0, mask.w, mask.h]): number {
  const cx = Math.floor(x), cy = Math.floor(y), r = Math.ceil(reach + rim);
  if (cx >= x0 && cx < x1 && cy >= y0 && cy < y1 && mask.a[cy * mask.w + cx] >= MASK_ALPHA) return 0;
  let best = Infinity;
  for (let py = Math.max(y0, cy - r); py < Math.min(y1, cy + r + 1); py++) for (let px = Math.max(x0, cx - r); px < Math.min(x1, cx + r + 1); px++) {
    if (mask.a[py * mask.w + px] >= MASK_ALPHA) {
      const dx = px - cx, dy = py - cy;
      best = Math.min(best, dx * dx + dy * dy);
    }
  }
  const gap = Math.max(0, Math.sqrt(best) - rim);
  return gap <= reach ? gap : Infinity;
}

/** The die-cut margin in canvas texels for a bank: DIE_CUT of the figure's height, at least 2 texels. */
export const dieCutTexels = (bank: RuntimeBank): number => Math.max(2, DIE_CUT * bank.registrationHeightPx);

// ---------------------------------------------------------------------------------------------------------------
// the sprite material: the kit's paper BRDF with a sprite pass in place of map_fragment
// ---------------------------------------------------------------------------------------------------------------
const displayColor = (hex: string): THREE.Color => new THREE.Color(hex).convertLinearToSRGB();
// uCell: the frame's sub-rect of its texture (u0, v0, du, dv); a sprite sheet's cell, or the whole frame (0, 0, 1, 1).
// The card's own uv (vCardUv: the fibre, the foot shade) stays the card's.
const CELL_VERT = (s: string): string => s
  .replace('#include <common>', '#include <common>\nuniform vec4 uCell;')
  .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = uCell.xy + vMapUv * uCell.zw;\n#endif');
const SPRITE_VERT = (s: string): string => CELL_VERT(s)
  .replace('#include <common>', '#include <common>\nvarying vec2 vCardUv;')
  .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCardUv = uv;');
// The silhouette dilates the painted alpha by uDieCut texels. KdCardAlpha needs map and UV as arguments
// because this chunk precedes their declarations. Eight softly filtered taps close small gaps.
const SPRITE_FRAG_PARS = /* glsl */ `
varying vec2 vCardUv;
uniform vec2 uTexel,uEdge,uLightDir,uFibreScale,uCanvas,uFoot;
uniform sampler2D uFibre;
uniform vec3 uDark,uLit,uFlashColor,uTint,uCream,uCut;
uniform vec4 uCell;
uniform float uTooth,uContact,uCharcoal,uRelief,uShade,uReady,uRim,uFlash,uTintAmount,uDieCut;
vec3 kdPaint(vec4 spr) {
  return min(pow(spr.rgb,vec3(1./2.2)) / max( spr.a, 1e-3 ),vec3(1.));
}
float kdCardAlpha( sampler2D tex, vec2 uv, float a ) {
  float halo = a;
  for ( int i = 0; i < 8; i ++ ) { float an = float( i ) * 0.78539816 + 0.39269908; halo = max( halo, texture2D( tex, uv + vec2( cos( an ), sin( an ) ) * uDieCut * uTexel, 1.5 ).a ); }
  return max( a, smoothstep( 0.06, 0.3, halo ) );
}
`;
// colours blend in display space, as the kit's Canvas2D stamp does (a linear blend gives a white sticker halo)
// Undo premultiplication before grading. Soft texels below the alpha cut stay cream on framed cards.
const FRONT_SAMPLE = /* glsl */ `
  vec4 spr = texture2D( map, vMapUv );
  float inside=smoothstep(.42,.72,spr.a);
  float level=(uFoot.x-(1.-vCardUv.y)*uCanvas.y)/uFoot.y;
  vec3 col=kdPaint(spr);
`;
// A cold glaze colours the existing ink, leaving the darks under ice.
const FRONT_FINISH = /* glsl */ `
  col*=mix(vec3(1.),pow(texture2D(uFibre,vCardUv*uFibreScale).rgb,vec3(1./2.2)),uTooth );
  col=mix(col,vec3(52.,30.,14.)/255.,uContact*(1.-smoothstep(0.,.18,level)));
  vec3 tint=uTint.b>uTint.r ? col*(uTint+.17) : uTint;
  col=mix(col,tint,uTintAmount*step(.5,card));
  diffuseColor*=vec4(pow(col,vec3(2.2)),card);
`;
// Soft coverage keeps the printed cut line continuous at 1x DPR. Two inks separate the margin and cut edge.
const FRONT_MAP = FRONT_SAMPLE + /* glsl */ `
  float outN = 0.0;
  for ( int i = 0; i < 8; i ++ ) { float an = float( i ) * 0.78539816; outN = max( outN, 1.0 - smoothstep( 0.2, 0.8, texture2D( map, vMapUv + vec2( cos( an ), sin( an ) ) * uEdge.x * uTexel, 0.75 ).a ) ); }
  float lit = ( 1.0 - outN ) * 0.5 * ( 1.0 - smoothstep( 0.25, 0.75, texture2D( map, vMapUv + uLightDir * ( uEdge.x + uEdge.y * 0.5 ) * uTexel ).a )
                                     + 1.0 - smoothstep( 0.25, 0.75, texture2D( map, vMapUv + uLightDir * ( uEdge.x + uEdge.y ) * uTexel ).a ) );
  col = mix( col, uLit, lit * 0.5 * inside );
  col = mix( col, uDark, outN * 0.6 * inside );
  float card = kdCardAlpha( map, vMapUv, spr.a );
  col = mix( mix( uCut, uCream, smoothstep( 0.45, 0.95, card ) ), col, inside );
` + FRONT_FINISH;
// Keep the colours of the heraldry. Sunlight runs across the high edges of the steel and misses the soles.
// Cool sky comes from the other side. The offset sample follows the proportions of the original painting,
// including frames packed into a sheet. The value changes on the Guard's armour and
// Beast's hide catch the sky along their bent limbs. On ivory, shade the hem from below.
// Shade the hood and beard with the same charcoal as the coat, sparing
// the turquoise lenses. At full draw the string catches the sun from each tip to the cheek.
const FRONT_MAP_FRAMELESS = FRONT_SAMPLE + /* glsl */ `
    vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
    vec2 edge = uCharcoal > 0. ? dx * .49 + dy * .87 : dx * uLightDir.x + dy * uLightDir.y;
    vec2 glintOffset = edge * max(1.54, uEdge.y * uTexel.y / max(length(dy), .00001) * 1.26);
    float lit = 1. - smoothstep(.18, .94, texture2D(map, vMapUv + glintOffset, .6).a);
    float sky = 1. - smoothstep(.18, .94, texture2D(map, vMapUv - glintOffset, .6).a);
    vec4 body = texture2D(map,vMapUv,1.05);
    float outN = 1. - smoothstep(.27,.98,min(spr.a,body.a));
    float tone = dot(col, vec3(.22, .66, .12));
    float ink = smoothstep(.25, .72, tone);
    if (uCharcoal > 0.) {
      float steel = 1. - smoothstep(.08, .31, max(col.r,col.b) - min(col.r,col.b));
      float high = smoothstep(.15, .72, level);
      float greave = step(.5, uCharcoal) * (1. - smoothstep(.26,.43,level));
      float shade = uShade*smoothstep(.34,.60,level)*(1.-smoothstep(.0,.16,col.g-col.r));
      vec3 dusk = mix(col*vec3(.59,.625,.65),tone*vec3(.34,.37,.45),steel);
      col *= 1. - uCharcoal * (.25 + .75 * steel) * vec3(1.,.94,.79);
      col += vec3(.35,.235,.10) * high * ink * ink;
      col = mix(col,dusk,shade);
      col = mix(col, min(col,vec3(.18,.185,.21) + .12 * col), greave * steel);
      col = mix(col, vec3(.055,.044,.086), outN * (.38 + .57 * ink));
      vec2 stepUV = uCell.zw*uFoot.y/uCanvas;
      vec4 neighbour = texture2D(map,vMapUv+vec2(-.039,.045)*stepUV,1.05);
      float bounce = smoothstep(.08,.33,tone)*(1.-ink)*steel*(1.-greave)*smoothstep(.01,.16,level);
      float ridge = smoothstep(-.003,.029,body.g-neighbour.g);
      float skyLight = max(.84-neighbour.a,ridge*uRelief)*(1.-.72*smoothstep(.63,.89,level));
      col += vec3(.27,.342,.42)*bounce*skyLight*(1.-lit);
      vec4 aboveRight = texture2D(map,vMapUv+vec2(.028,.036)*stepUV,1.17);
      float arc = 1.-aboveRight.a+.48*steel*aboveRight.a*smoothstep(.012,.095,body.g-aboveRight.g);
      float sunward = (1. - .93 * sky) * smoothstep(.39,.81,spr.a) * (.31 + .69 * high) * (1. - .89 * greave);
      col += vec3(.66,.36,.175)*arc*sunward*(.62+.38*ink)*(1.-.40*shade);
      col = mix(col, vec3(1.21,.91,.50), .96 * lit * sunward * (1.-.13*shade));
    } else {
      float fold = sky*(1.-lit);
      col = mix(col,vec3(.46,.78,1.),fold*(.59-.38*ink));
      col *= 1.-fold*ink*(.52-.31*smoothstep(.18,.8,level));
      col = mix(col, uLit * vec3(1.12,.96,.82), lit * (.72 - .38 * ink));
      col = mix(col, vec3(.055,.044,.086), outN * (.38 + .57 * ink));
    }
    if (uReady > 0.) {
      float edgeLight = max(lit, .30 * sky);
      col *= 1. + .064 * ink;
      col = mix(col, vec3(1.20, .98, .59), edgeLight * (.70 - .30 * ink) * inside);
    }
    ${impactRim}
    float card = spr.a;
    if (uReady > 1.5) {
      vec2 p = vec2(vCardUv.x,1.-vCardUv.y)*uCanvas - vec2(161.,62.);
      float dist = min(abs(p.y - p.x*.49), abs(p.y + p.x*.62));
      float line = (1.-smoothstep(max(.55,length(dy)*90.), max(1.1,length(dy)*220.), dist)) * step(-56.,p.x) * step(p.x,0.);
      card = max(card,line);
      col = mix(col, vec3(1.14,.9,.43), line);
    }
` + FRONT_FINISH;
// Sharpness 'e' (Sharpness.ts), all in this chunk: an optional LOD bias on the figure fetch, a 5-tap CAS (AMD FidelityFX, the cross
// form), Option E's local contrast and less paper tooth on the figure than on the cream border. ?sharp=a keeps FRONT_MAP
// as it is, byte for byte.
const f = (x: number): string => x.toFixed(3);
export function frontMap(sh: Sharpness, frameless = false): string {
  const base = frameless ? FRONT_MAP_FRAMELESS : FRONT_MAP;
  if (sh.mode === 'a') return base;
  const bias = sh.lodBias ? `, ${f(sh.lodBias)}` : '';
  // the taps are one screen pixel apart in uv: the filters sharpen the image as the screen shows it, at any mip
  // Only sharpen solid paint. Dividing the premultiplied taps by their alpha keeps the background out
  // of the mean. Increase local contrast in the near ranks and lift crushed shadows in perceptual luma.
  // Scaling RGB by the luma ratio preserves hue and saturation.
  const pass = /* glsl */ `
  {
    vec2 kdX=dFdx(vMapUv), kdY=dFdy(vMapUv);
    vec4 tN=texture2D(map,vMapUv+kdY${bias}), tS=texture2D(map,vMapUv-kdY${bias});
    vec4 tE=texture2D(map,vMapUv+kdX${bias}), tW=texture2D(map,vMapUv-kdX${bias});
    vec3 cN=kdPaint(tN), cS=kdPaint(tS), cE=kdPaint(tE), cW=kdPaint(tW);
    vec3 mn=min(col,min(min(cN,cS),min(cE,cW))), mx=max(col,max(max(cN,cS),max(cE,cW)));
    vec3 amp=sqrt(clamp(min(mn,1.-mx)/max(mx,vec3(1e-4)),0.,1.));
    vec3 wgt=amp*(-1./mix( 8.0, 5.0, ${f(sh.cas)} ));
    vec3 casCol=clamp((col+(cN+cS+cE+cW)*wgt)/(1.+4.*wgt),0.,1.);
    float solid=smoothstep(.85,1.,min(min(tN.a,tS.a),min(tE.a,tW.a)));
    col=mix(col,casCol,step(.5,inside)*solid);
    const vec3 kdLum = vec3( 0.2126, 0.7152, 0.0722 );
    float y = pow( max( dot( pow( col, vec3( 2.2 ) ), kdLum ), 1e-5 ), 1.0 / 3.0 );
    float tA = tN.a + tS.a + tE.a + tW.a;
    float fine = tA > 1e-3 ? pow( max( dot( tN.rgb + tS.rgb + tE.rgb + tW.rgb, kdLum ) / tA, 1e-5 ), 1.0 / 3.0 ) : y;
    vec4 tB = texture2D( map, vMapUv, ${f(sh.wideBias)} );
    float wide = tB.a > 1e-3 ? pow( max( dot( tB.rgb, kdLum ) / tB.a, 1e-5 ), 1.0 / 3.0 ) : y;
    float y2 = y + ${frameless ? '(4.+1.05*smoothstep(.0,.8,vCourt.y))' : '4.0'} * y * ( 1.0 - y ) * ( ${f(sh.fine)} * ( y - fine ) + ${f(sh.wide)} * ( y - wide ) );
    y2 += ( 1.0 - smoothstep( 0.12, ${f(sh.liftTop)}, y ) ) * ( pow( max( y2, 0.0 ), 0.82 ) - y2 ) * ${f(sh.lift)};
    col = mix( col, min( col * pow( clamp( y2, 0.0, 1.0 ) / y, 3.0 / 2.2 ), vec3( 1.0 ) ), inside );
  }`;
  return base
    .replace('vec4 spr = texture2D( map, vMapUv );', `vec4 spr = texture2D( map, vMapUv${bias} );`)
    .replace('vec3 col=kdPaint(spr);', (m) => m + pass)
    .replace('uTooth );', `mix( uTooth, ${f(sh.figureTooth)}, inside ) );`);
}
const kraftMap = (frameless: boolean) => /* glsl */ `
  float ka=texture2D(map,vMapUv).a;
  ${frameless ? '' : 'ka=kdCardAlpha( map, vMapUv, ka );'}
  diffuseColor*=vec4(mix(vec3(1.),texture2D(uFibre,vCardUv*uFibreScale).rgb,.45),ka);
`;

type SpriteUniforms = Record<string, THREE.IUniform>;
type SpriteKind = 'front' | 'back' | 'core';

function spriteMaterial(kind: SpriteKind, tex: THREE.Texture, U: SpriteUniforms, nrm: THREE.Texture, side: THREE.Side = THREE.FrontSide, sh: Sharpness = resolveSharpness(), frameless = false): THREE.MeshLambertMaterial {
  const m = paperMaterial({ color: kind === 'front' ? '#ffffff' : KRAFT_HEX, map: tex, normalMap: nrm, normalScale: kind === 'front' ? sh.normalScale : kind === 'back' ? 0.45 : 0.25, side, alphaTest: ALPHA_TEST });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    base.call(m, shader, renderer);
    Object.assign(shader.uniforms, U);
    shader.vertexShader = SPRITE_VERT(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SPRITE_FRAG_PARS)
      .replace('#include <map_fragment>', kind === 'front' ? frontMap(sh, frameless) : kraftMap(frameless))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uFlashColor * uFlash;');
  };
  if (frameless && kind === 'front') sunset(m, 'figure');
  // paperMaterial's key is shared by every cutout: without a key of its own three reuses the plain program
  m.customProgramCacheKey = () => `${SPRITE_PROGRAM_KEY}-${kind}${sh.mode === 'e' ? '' : `-sharp-${sh.mode}`}${frameless ? '-frameless' : ''}`;
  m.alphaToCoverage = true;   // phones too: the canvas has MSAA, so the cut edge stays smooth
  return m;
}

// a clear 1x1 frame until the first real one decodes (keeps USE_MAP on: no recompile at the first frame)
let blankTex: THREE.DataTexture | null = null;
const blank = (): THREE.DataTexture => {
  if (!blankTex) { blankTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blankTex.needsUpdate = true; }
  return blankTex;
};

/** A soft umber blot under the foot for the 'contact' shadow tier (no shadow map). Built in JS: no DOM needed. */
function contactBlot(width: number): THREE.Mesh {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1), a = Math.max(0, 1 - r);
    d.set([70, 48, 30, Math.round(255 * 0.42 * a * a)], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(d, n, n); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.5), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0.015, -0.16 * S); m.renderOrder = -1;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// the piece
// ---------------------------------------------------------------------------------------------------------------
export interface AnimatedPaperPieceOptions {
  square: number;
  pieceCode: number;
  /** The bank the card shows first (an idle loops; others hold their first frame). */
  bank: RuntimeBank;
  /** What stands there for one missing still. ask(): load it, and wake the board when it is there. frame(held): a frame
   *  that is ready to draw; a card that already holds a pose of its own gets only one as good as the still, or null. */
  standIn?: { url: string; ask(): void; frame(held: boolean): RuntimeBank | null };
  paper: PaperTextureSet;
  cache?: SpriteTextureCache;
  /** Wakes the render-on-demand loop (PaperBoardScene.requestRender). */
  requestRender?: () => void;
  reducedMotion?: boolean;
  /** 0 = the bank's own timestamps; 12 = stepped 12 fps sampling. */
  stepFps?: number;
  /** Base for the manifest's relative frame urls. */
  frameBase?: string;
  /** Draw a contact blot under the foot (the 'contact' shadow tier). */
  contactShadow?: boolean;
  castShadow?: boolean;
  /** Mobile tier: skip the inner kraft core slabs (the front shader and its sharpness are the same as on desktop). */
  mobile?: boolean;
  /** Frameless cutout (default DEFAULT_FRAMELESS = true): no cream die-cut cardstock margin or kraft core slabs. */
  frameless?: boolean;
  unitsPerBoardPx?: number;
  /** The upright lean back from vertical (rad; default CardPose.DEFAULT_CARD_LEAN). */
  cardLean?: number;
  /** The height stretch about the foot (default CardPose.DEFAULT_Y_SCALE). */
  yScale?: number;
  seed?: number;
}

interface Clip { bank: RuntimeBank; reverse: boolean; loop: boolean; durationMs: number }
interface Tween { t0: number; dur: number; fn: (u: number) => void; end?: () => void; tag?: string }
export interface TurnStep { bank: RuntimeBank; reverse: boolean }
/** pace scales each turn bank's length (Motion speed Fast: 0.55). */
export interface TurnOptions { pace?: number }

const EMPTY_GEO = new THREE.BufferGeometry();
const FALL_CORNER = new THREE.Vector3();

export class AnimatedPaperPiece implements PaperPieceHandle {
  square: number;
  pieceCode: number;
  readonly root = new THREE.Group();
  /** The group the hinge rotates about the fold line. */
  readonly hingeGroup = new THREE.Group();
  /** The full-card pick and bounds mesh (invisible; the drawn card is split in two halves for the capture fold). */
  readonly cardMesh: THREE.Mesh;
  stepFps: number;
  reducedMotion: boolean;
  requestRender: () => void;

  private readonly cache: SpriteTextureCache;
  private readonly standIn?: AnimatedPaperPieceOptions['standIn'];
  private readonly frameBase: string;
  private readonly upb: number;
  /** The upright lean back from vertical (rad) and the height stretch about the foot (CardPose.ts). */
  readonly cardLean: number;
  readonly yScale: number;
  private readonly yawGroup = new THREE.Group();
  private readonly roll = new THREE.Group();
  private readonly card = new THREE.Group();
  private readonly lo = new THREE.Group();
  private readonly hi = new THREE.Group();
  private readonly meshes: THREE.Mesh[] = [];
  private readonly shadowCasters: THREE.Mesh[] = [];
  protected readonly U: SpriteUniforms;
  private readonly nrm: THREE.Texture;
  private readonly mFront: THREE.MeshLambertMaterial;
  private readonly mBack: THREE.MeshLambertMaterial;
  private readonly mCore: THREE.MeshLambertMaterial | null;
  protected readonly cardMats: THREE.MeshLambertMaterial[];
  private readonly depth: THREE.MeshDepthMaterial;
  private readonly pickMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  /** The card has no die-cut rim: the drawn figure is the painted alpha alone. */
  private readonly frameless: boolean;
  private readonly blot: THREE.Mesh | null;
  private readonly geos = new Map<string, CardGeometry>();

  private readonly flap: FlapSpring;
  private readonly lean = new Spring({ hz: DEFAULT_LEAN_SPRING.hz, zeta: DEFAULT_LEAN_SPRING.zeta });
  private readonly rock = new Spring({ hz: 5, zeta: 0.4 });
  protected readonly lift = new Spring({ hz: 3.4, zeta: 0.5 });
  private readonly stance = new Spring({ hz: 4.8, zeta: .83 });
  private hingeOpen = 1;
  private hingeWait = 0;
  private hingePending = false;
  /** The pop-up lies face-down (FLAT_DOWN) until the card stands at rest; every other fall is face-up (FLAT). */
  private faceDown = false;
  private readonly yaw0: number;

  private time = 0;
  private track: Clip[] = [];
  private trackStart = 0;
  private trackDone: (() => void)[] = [];
  private tweens: Tween[] = [];
  private bank: RuntimeBank | null = null;
  private frameUrl: string | null = null;
  /** The shown frame: its url and, on a sprite sheet, its cell. */
  private frameKey: string | null = null;
  private wanted: { bank: RuntimeBank; frame: RuntimeFrame } | null = null;
  private loading = 0;
  private loadingUrl: string | null = null;
  private readonly failedUrls = new Set<string>();
  /** The card shows its stand-in, not a frame of its own. */
  private standing = false;
  private footW = 0;
  private hiY = 0;
  private planes!: CardGeometry;
  /** A death's squash about the foot, and the cut's two-half split (PaperDefeat). */
  private readonly squash = new THREE.Vector2(1, 1);
  private split: DefeatFrame['split'] = null;
  private brace?: Brace;
  private floorClearance = false;
  private twist = 0;
  private fold = 0;
  private readonly base = new THREE.Vector3();
  private readonly off = new THREE.Vector3();
  private awaitingLand: (() => void) | null = null;
  private landBy = 0;
  private pendingResolves = new Set<() => void>();
  private disposed = false;
  private visual = true;

  constructor(o: AnimatedPaperPieceOptions) {
    this.square = o.square; this.pieceCode = o.pieceCode;
    this.cache = o.cache ?? sharedSpriteCache();
    this.standIn = o.standIn;
    this.requestRender = o.requestRender ?? (() => {});
    this.reducedMotion = !!o.reducedMotion;
    this.stepFps = o.stepFps ?? 0;
    this.frameBase = o.frameBase ?? '/character-runtime/';
    this.upb = o.unitsPerBoardPx ?? UNITS_PER_BOARD_PX;
    this.cardLean = o.cardLean ?? DEFAULT_CARD_LEAN; this.yScale = o.yScale ?? DEFAULT_Y_SCALE;
    const r = mulberry(o.seed ?? (o.square * 7919 + o.pieceCode * 104729));

    this.yaw0 = o.bank.character === 'symbol' ? 0 : (r() - 0.5) * 0.04;
    this.yawGroup.rotation.y = this.yaw0;
    this.root.add(this.yawGroup); this.yawGroup.add(this.hingeGroup); this.hingeGroup.add(this.roll); this.roll.add(this.card); this.card.add(this.lo, this.hi);
    this.flap = new FlapSpring({ p: 1, size: 0.24, jitter: r() * 2 - 1 });
    this.root.name = `kd-piece-${o.square}`;

    this.nrm = o.paper.normalMap;
    const t0 = blank();
    this.U = {
      uTexel: { value: new THREE.Vector2(1, 1) }, uEdge: { value: new THREE.Vector2() }, uLightDir: { value: new THREE.Vector2(...RIM_LIGHT).normalize() },
      uFibre: { value: o.paper.map }, uFibreScale: { value: new THREE.Vector2() }, uTooth: { value: TOOTH },
      uDark: { value: displayColor(DARK_HEX) }, uLit: { value: displayColor(LIT_HEX) }, uCanvas: { value: new THREE.Vector2() }, uFoot: { value: new THREE.Vector2(1, 1) },
      uContact: { value: CONTACT }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color(FLASH_HEX) },
      uCharcoal: { value: 0 }, uRelief: { value: 0 }, uShade: { value: 0 }, uReady: { value: 0 }, uRim: { value: 0 },
      uTint: { value: new THREE.Color(1, 1, 1) }, uTintAmount: { value: 0 },
      uDieCut: { value: 4 }, uCream: { value: displayColor(CREAM_HEX) }, uCut: { value: displayColor(CUT_HEX) },
      uCell: { value: new THREE.Vector4(0, 0, 1, 1) }, uShadowFold: { value: new THREE.Vector4(0, 0, 1, 1) },
    };
    const sh = this.cache.sharp ?? resolveSharpness();
    const mobile = !!o.mobile;
    const frameless = this.frameless = o.frameless ?? DEFAULT_FRAMELESS;
    this.mFront = spriteMaterial('front', t0, this.U, this.nrm, THREE.FrontSide, sh, frameless);
    this.mBack = spriteMaterial('back', t0, this.U, this.nrm, THREE.FrontSide, sh, frameless);
    this.mCore = frameless || mobile ? null : spriteMaterial('core', t0, this.U, this.nrm, THREE.DoubleSide, sh, false);
    this.mBack.shadowSide = THREE.DoubleSide;
    this.cardMats = this.mCore ? [this.mFront, this.mBack, this.mCore] : [this.mFront, this.mBack];
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t0, alphaTest: ALPHA_TEST });
    // In the light's view, replace the leaning card's up axis with the ground projection of
    // the painted body. The light camera's third row points towards the sun. Limit
    // the length but preserve the azimuth, even while a card and the board are turning.
    // Displace along the ray to grow the penumbra from the sole to the head.
    this.depth.onBeforeCompile = (shader) => {
      shader.uniforms.uCell = this.U.uCell;
      shader.uniforms.uShadowFold = this.U.uShadowFold;
      shader.uniforms.uReady = this.U.uReady;
      shader.vertexShader = CELL_VERT(shader.vertexShader)
        .replace('#include <common>', '#include <common>\nuniform vec4 uShadowFold; uniform float uReady;')
        .replace('#include <project_vertex>', /* glsl */ `
          vec4 mvPosition=modelViewMatrix*vec4(transformed,1.);
          vec3 up=modelViewMatrix[1].xyz;
          float above=(uShadowFold.x+uv.y*uShadowFold.y)*uShadowFold.z;
          vec2 ray=-normalize(vec2(viewMatrix[0].z,viewMatrix[2].z))*(uReady>0. ? .27 : .44);
          vec3 shade=mat3(viewMatrix)*vec3(ray.x,0.,ray.y);
          shade.z+=.58;
          mvPosition.xyz+=(shade*(length(up)*uShadowFold.w)-up)*above;
          gl_Position=projectionMatrix*mvPosition;
        `);
    };
    this.depth.customProgramCacheKey = () => `${SPRITE_PROGRAM_KEY}-depth`;

    const cast = o.castShadow ?? !o.contactShadow;
    const T = CARD_THICKNESS;
    const zHalf = frameless ? T * 0.15 : T * 0.5;
    for (const half of ['lo', 'hi'] as const) {
      const g = half === 'lo' ? this.lo : this.hi;
      const add = (mat: THREE.Material, z: number, back: boolean, casts: boolean): void => {
        const m = new THREE.Mesh(EMPTY_GEO, mat);
        m.position.z = z; m.castShadow = casts; m.receiveShadow = true; m.customDepthMaterial = this.depth;
        m.userData = { half, back }; g.add(m); this.meshes.push(m);
        if (casts) this.shadowCasters.push(m);
      };
      // The back alone casts a double-sided silhouette, including on a turn or a fold.
      add(this.mFront, zHalf, false, false); add(this.mBack, -zHalf, true, cast);
      if (this.mCore) { add(this.mCore, T * 0.35, false, false); add(this.mCore, -T * 0.35, false, false); }   // the kraft core: no self-shadow
    }
    this.cardMesh = new THREE.Mesh(EMPTY_GEO, this.pickMat);
    this.cardMesh.position.z = zHalf; this.cardMesh.userData = { half: 'full', back: false, pick: true, piece: this };
    this.card.add(this.cardMesh);

    this.applyBank(o.bank);
    this.blot = o.contactShadow ? contactBlot(this.width * 0.9) : null;
    if (this.blot) this.root.add(this.blot);
    this.playLoopOrHold(o.bank);
    this.update(0);
  }

  // ----- PaperPieceHandle ------------------------------------------------------------------------------------------
  /** Figure height in world units (body registration height). */
  get height(): number { return this.bank ? this.bank.registrationHeightPx * bankUnits(this.bank, this.upb) * this.yScale : 0; }
  /** Card width in world units. */
  get width(): number { return this.bank ? this.bank.canvasSize[0] * bankUnits(this.bank, this.upb) : 0; }
  prepareRecoil(): void {
    if (!this.disposed && !this.reducedMotion && this.mFront.visible && this.frameless && !this.brace)
      (this.brace = new Brace()).prepare(this.planes.full,this.hiY*2);
  }
  /** Cache the visible pose's hit mask. A later frame or different atlas cell still reads its own pixels. */
  prepareMask(): PickMask | null {
    const image = this.frameUrl ? this.mFront.map?.image as SpriteImage | undefined : undefined;
    if (!this.bank || !image) return null;
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    const c = this.U.uCell.value as THREE.Vector4;
    return pickMask(image, Math.round(c.x * w), Math.round((1 - c.y - c.w) * h), Math.round(c.z * w), Math.round(c.w * h));
  }
  /** PaperPieceHandle: the gap from a point of the card frame to the drawn figure of the shown frame (0 on it). */
  figureGap(uv: THREE.Vector2, reach: number): number {
    const mask = this.prepareMask();
    if (!mask || !this.bank) return 0;
    const unit = this.width * this.root.scale.x / mask.w, rim = this.frameless ? 0 : dieCutTexels(this.bank) * mask.w / this.bank.canvasSize[0];
    return maskGap(mask, uv.x * mask.w, (1 - uv.y) * mask.h, reach / unit, rim) * unit;
  }
  /** The checkmate burst starts on the upper part of the card face. */
  crownWorldPosition(): THREE.Vector3 {
    return this.cardMesh.localToWorld(new THREE.Vector3(0, (this.height / this.yScale) * 0.82, 0));
  }

  setFlash(amount: number, color: string = FLASH_HEX, rim = 0): void {
    this.U.uFlash.value = Math.max(0, amount);
    this.U.uRim.value = rim;
    (this.U.uFlashColor.value as THREE.Color).set(color);
    this.requestRender();
  }
  setTint(color: string | null, amount = 0.35): void {
    if (color) (this.U.uTint.value as THREE.Color).copy(displayColor(color));
    this.U.uTintAmount.value = color ? Math.min(1, Math.max(0, amount)) : 0;
    this.requestRender();
  }
  setReady(ready: boolean): void {
    this.U.uReady.value = Number(ready);
    // Shift weight towards the near lip, keeping the weapon clear of the far rank.
    this.stance.set(ready ? .082 * TILE_SIZE : 0);
    if (this.reducedMotion) { this.holdSpring(this.stance, this.stance.target); this.place(); }
    this.wake();
  }
  setLift(worldUnits: number): void { this.lift.set(worldUnits); this.wake(); }
  setWait(on: boolean): void { this.setLift(on ? .1 * TILE_SIZE : 0); if (this.reducedMotion) { this.holdSpring(this.lift, this.lift.target); this.place(); } }
  /** Paper shows this way with its own picture (main.ts, rewindStep). */
  comeFrom(_x: number, _z: number, _past?: boolean): void {}
  hop(_wait: number): void {}
  setLean(rx: number, rz = 0): void { this.lean.set(rx); this.rock.set(rz); this.wake(); }
  /** The square's centre on the board top; the fold line sits FOOT_OFFSET_Z toward the camera. */
  setWorldPos(x: number, y: number, z: number): void {
    this.base.set(x, y, z + (this.bank?.character === 'symbol' ? .375 * TILE_SIZE : FOOT_OFFSET_Z));
    this.place(); this.requestRender();
  }
  /** One rock on its sole. The pin stays while the player chooses a capture or a push. */
  triggerTremble(active: boolean): void {
    if (active && !this.reducedMotion) this.rock.v = 1.25;
    else this.rock.set(0);
    this.wake();
  }

  /** Crisp 180 ms damped horizontal paper shudder on refusal (skipped under reduced motion). */
  triggerRefusalShudder(): void {
    if (this.disposed || this.reducedMotion) return;
    this.cancelShudder();
    const amp = 0.11 * S;
    this.tween(this.time, 0.18, (u) => {
      this.off.x = amp * (1 - u) * Math.sin(u * Math.PI * 5);
    }, () => {
      this.off.x = 0;
      this.place();
    }, 'shudder');
  }

  /**
   * The lean spring's feel (hz, damping ratio): PapercraftView sets a king's checkmate bow spring (leanSpringOf) before
   * the fall and calls resetLeanSpring() when the piece syncs. Values are clamped to hz 0.3..30, zeta 0.05..3.
   */
  setLeanSpring(hz: number, zeta: number): void {
    this.lean.hz = clampTo(Number.isFinite(hz) ? hz : DEFAULT_LEAN_SPRING.hz, 0.3, 30);
    this.lean.zeta = clampTo(Number.isFinite(zeta) ? zeta : DEFAULT_LEAN_SPRING.zeta, 0.05, 3);
  }
  /** Back to DEFAULT_LEAN_SPRING. */
  resetLeanSpring(): void { this.lean.hz = DEFAULT_LEAN_SPRING.hz; this.lean.zeta = DEFAULT_LEAN_SPRING.zeta; }
  /** The lean spring's hz and zeta now (diagnostics, tests). */
  get leanSpring(): { hz: number; zeta: number } { return { hz: this.lean.hz, zeta: this.lean.zeta }; }
  /** The live lean (rad, + back) and side rock (rad) of the card. */
  get leanAngle(): number { return this.lean.x; }
  get rockAngle(): number { return this.rock.x; }

  /**
   * A heavy or leap landing: the card's weight carries it forward a little (LANDING_SETTLE.lean * strength rad at the
   * first peak, strength clamped to 0..2), then the lean spring brings it back to its rest lean. Skipped under reduced
   * motion.
   */
  triggerLandingSettle(strength = 1): void {
    if (this.disposed || this.reducedMotion) return;
    const k = clampTo(Number.isFinite(strength) ? strength : 1, 0, LANDING_SETTLE.maxStrength);
    if (!(k > 0)) return;
    // a forward lean is a negative lean (positive leans the card back); the stronger kick wins, kicks do not stack
    this.lean.v = Math.min(this.lean.v, -springImpulse(LANDING_SETTLE.lean * k, this.lean.hz, this.lean.zeta));
    this.wake();
  }

  /**
   * A shoved card (the Ogre's victim) that slides along world (dirX, dirZ): its top tilts back against the push (amount
   * rad, at most SKID_LEAN.max) for durationMs, the slide, then the springs settle it to rest. Skipped under reduced
   * motion.
   */
  triggerSkidLean(dirX: number, dirZ: number, amount: number = SKID_LEAN.amount, durationMs: number = SKID_LEAN.durationMs): void {
    if (this.disposed || this.reducedMotion) return;
    const len = Math.hypot(dirX, dirZ);
    if (!(len > 1e-6) || !Number.isFinite(len)) return;
    const a = clampTo(Number.isFinite(amount) ? amount : SKID_LEAN.amount, 0, SKID_LEAN.max), dx = dirX / len, dz = dirZ / len;
    this.cancelSkid();
    // the feet drag, the top lags: toward the camera (+z) the top tips back (+lean); toward +x it rocks to -x (+rock)
    this.lean.set(a * dz); this.rock.set(a * dx);
    this.lean.v += 3 * a * dz; this.rock.v += 3 * a * dx;       // the jolt of the hit
    this.tween(this.time, Math.max(0, durationMs) / 1000, () => {}, () => { this.lean.set(0); this.rock.set(0); }, 'skid');
  }

  /**
   * Capture B: hit flash, the card falls flat on its hinge with one bounce (onLand), the top half folds over the face so
   * the kraft back shows, and the folded card slides off the board toward (dirX, dirZ). About 1.3 s; nothing lingers.
   * Reduced motion: a plain fade, no fall, fold or flash. Resolves when the card is hidden.
   */
  triggerHitFallFoldSlide(dirX: number, dirZ: number, onLand?: () => void): Promise<void> {
    this.cancelShudder();
    const len = Math.hypot(dirX, dirZ), dx = len > 1e-6 ? dirX / len : -1, dz = len > 1e-6 ? dirZ / len : 0;
    return this.promise((done) => {
      const t = this.time;
      if (this.reducedMotion) {
        onLand?.();
        for (const m of this.cardMats) { m.transparent = true; m.needsUpdate = true; }
        this.tween(t, 0.3, (u) => this.setOpacity(1 - u), () => { this.hide(); done(); });
        return;
      }
      this.tween(t, 0.13, (u) => this.setFlash(u < 0.45 ? 1.2 : 1.2 * (1 - (u - 0.45) / 0.55)), () => this.setFlash(0));
      this.lean.v = 2.4;
      this.tween(t + 0.07, 0, () => {
        this.twist = 0.3 * (dx >= 0 ? -1 : 1);
        this.hingePending = false; this.hingeOpen = 0;
        this.flap.set(0); this.flap.v = -2.6;
        this.landBy = this.time + 1.0;
        this.awaitingLand = () => {
          onLand?.();
          const t1 = this.time + 0.18;
          this.tween(t1, 0.26, (u) => { this.fold = u; this.off.y = 0.25 * S * Math.sin(Math.PI * u); });
          this.tween(t1 + 0.32, 0.55, (u) => { const s = SLIDE * u * u * u; this.off.set(dx * s, 0, dz * s); },
            () => { this.hide(); done(); });
        };
      });
    });
  }

  /**
   * A capture death from the painted board (PaperDefeat.defeatFrame: crush, impale, thrown, bite or cut), from the
   * contact: a hit flash, then the painted curve frame by frame until the card is gone (lifeMs, the view scales it for
   * the pace). (dirX, dirZ): from the captor to this card. Reduced motion: a plain fade. Resolves when the card is hidden.
   */
  triggerDefeat(mode: DefeatMode, dirX: number, dirZ: number, lifeMs: number = DEFEAT_LIFE_MS[mode], blow?: Blow): Promise<void> {
    this.cancelShudder(); this.cancelSkid();
    return this.promise((done) => {
      const t = this.time;
      this.transparent();
      if (this.reducedMotion) { this.tween(t, 0.3, (u) => this.setOpacity(1 - u), () => { this.hide(); done(); }); return; }
      // A late sheet mustn't change the trajectory of the lodged arrow or the
      // split paper. The strike already lights this card at the contact beat.
      if (blow && breaksApart(blow)) {
        this.recoil(blow, Math.max(1, lifeMs) / 1000, done);
        return;
      }
      this.floorClearance = mode === 'impale';
      if (!blow) this.tween(t, 0.13, (u) => this.setFlash(u < 0.45 ? 1.2 : 1.2 * (1 - (u - 0.45) / 0.55)), () => this.setFlash(0));
      // the curve keeps its painted shape; lifeMs only stretches it (the pace)
      const life = DEFEAT_LIFE_MS[mode];
      this.tween(t, Math.max(1, lifeMs) / 1000, (u) => this.pose(defeatFrame(mode, u * life, life, dirX, dirZ, this.cardLean)), () => { this.hide(); done(); }, 'defeat');
    });
  }

  /**
   * The Paladin leaves with its target: it falls back on the King's curve and fades as the dust clears
   * (PaperDefeat.selfRemovalFrame). Reduced motion: a plain fade. Resolves when the card is hidden.
   */
  triggerSelfRemoval(lifeMs: number = SELF_REMOVAL_MS): Promise<void> {
    this.cancelShudder(); this.cancelSkid();
    return this.promise((done) => {
      const t = this.time;
      this.transparent();
      if (this.reducedMotion) { this.tween(t, 0.3, (u) => this.setOpacity(1 - u), () => { this.hide(); done(); }); return; }
      this.floorClearance = true;
      const ms = Math.max(1, lifeMs);
      this.tween(t, ms / 1000, (u) => {
        const f = selfRemovalFrame(u * SELF_REMOVAL_MS, SELF_REMOVAL_MS, this.cardLean);
        this.holdSpring(this.lean, f.lean); this.holdSpring(this.rock, 0);
        this.setOpacity(f.opacity);
      }, () => { this.hide(); done(); }, 'defeat');
    });
  }

  /**
   * A painted collapse (MomentSheets: collapse/<piece>/<army>). A directed blow holds the first pose through
   * the shoulder recoil, then the painting falls, holds the last pose and fades.
   * onFloor runs as the figure meets the floor (COLLAPSE_FLOOR of the play), onDown when it is down (the last frame), each
   * in the card's own tick. Reduced motion: the last pose at once, then a plain fade.
   * Resolves when the card is hidden.
   */
  triggerCollapse(bank: RuntimeBank, { playMs = COLLAPSE_MS, holdMs = COLLAPSE_HOLD_MS, fadeMs = COLLAPSE_FADE_MS, onFloor, onDown, blow, flash = true }: { blow?: Blow; flash?: boolean; playMs?: number; holdMs?: number; fadeMs?: number; onFloor?: () => void; onDown?: () => void } = {}): Promise<void> {
    this.cancelShudder(); this.cancelSkid(); this.endFall();
    return this.promise((done) => {
      const t = this.time;
      this.transparent();
      this.holdSpring(this.lean, 0); this.holdSpring(this.rock, 0); this.off.set(0, 0, 0); this.squash.set(1, 1); this.split = null; this.place();
      const fade = (from: number) => this.tween(from, Math.max(1, fadeMs) / 1000, (u) => this.setOpacity(1 - u), () => { this.hide(); done(); }, 'defeat');
      if (this.reducedMotion) { this.play(stillOf(bank, true)); onDown?.(); fade(t); return; }
      const play = Math.max(1, playMs) / 1000;
      if (blow) this.recoil(blow, play);
      else if (flash) this.tween(t, 0.13, (u) => this.setFlash(u < 0.45 ? 1.2 : 1.2 * (1 - (u - 0.45) / 0.55)), () => this.setFlash(0));
      const hold = blow?.mode === 'cut' ? .32 : blow?.mode === 'thrown' || blow?.arrow != null ? .26 : blow?.swing ? .23 : 0;
      if (hold) this.playTrack([
        { bank: stillOf(bank), reverse: false, loop: false, durationMs: play * hold * 1000 },
        { bank, reverse: false, loop: false, durationMs: play * (1-hold) * 1000 },
      ]);
      else this.play(bank, { durationMs: play * 1000 });
      if (onFloor) this.tween(t + play * (hold + (1-hold) * COLLAPSE_FLOOR), 0, () => {}, onFloor, 'defeat');
      this.tween(t, play, () => {}, () => onDown?.(), 'defeat');
      // Cut paper is already in fragments. A new fade would bring the whole painting back.
      if (breaksApart(blow)) this.tween(t + play, 0, () => {}, done, 'defeat');
      else fade(t + play + Math.max(0, holdMs) / 1000);
    });
  }

  /**
   * A mated King's painted bow (MomentSheets: bow/<design>/<army>): the hand-painted frames over playMs on the upright
   * card; at(u) runs each frame (u 0 to 1: the view's beats). It ends held on the last frame, the kneeling bow; the
   * card stays so until a sync plays another bank. Reduced motion: the last frame at once. Resolves at the end.
   */
  playBow(bank: RuntimeBank, playMs: number = bank.durationMs, at?: (u: number) => void): Promise<void> {
    this.cancelShudder(); this.cancelSkid(); this.endFall();
    this.setLean(0, 0); this.holdSpring(this.lean, 0); this.holdSpring(this.rock, 0);
    if (this.reducedMotion || !(playMs > 0)) { this.play(stillOf(bank, true)); at?.(1); this.place(); this.requestRender(); return Promise.resolve(); }
    return this.promise((done) => {
      this.play(bank, { durationMs: playMs });
      this.tween(this.time, playMs / 1000, (u) => at?.(u), () => { this.play(stillOf(bank, true)); done(); }, 'fall');
    });
  }

  /**
   * Drive the card's fall on a curve, not on its spring (the mated King: PaperDefeat.kingFallAt): over durMs, lean
   * reaches leanAt(u) and the rock rollAt(u), u from 0 to 1; at(u) runs each frame (the view's beats). It ends held at
   * the last values. Reduced motion: the end at once.
   */
  driveFall(durMs: number, leanAt: (u: number) => number, rollAt: (u: number) => number, at?: (u: number) => void): Promise<void> {
    this.cancelShudder(); this.cancelSkid();
    return this.promise((done) => {
      const step = (u: number) => { this.holdSpring(this.lean, leanAt(u)); this.holdSpring(this.rock, rollAt(u)); at?.(u); };
      if (this.reducedMotion || !(durMs > 0)) { step(1); this.place(); this.requestRender(); done(); return; }
      this.tween(this.time, durMs / 1000, step, done, 'fall');
    });
  }

  // ----- animation -------------------------------------------------------------------------------------------------
  /** Play one bank (replaces the track). Resolves at its end (a loop never ends: resolves at once). */
  play(bank: RuntimeBank, { reverse = false, loop = false, durationMs = bank.durationMs, elapsedMs = 0, immediate = false }:
      { reverse?: boolean; loop?: boolean; durationMs?: number; elapsedMs?: number; immediate?: boolean } = {}): Promise<void> {
    const end = this.playTrack([{ bank, reverse, loop, durationMs }]);
    this.trackStart -= elapsedMs / 1000;
    // A strike reads the painted hand and facing before the next piece tick.
    // Show its prepared pose now, without stepping springs or advancing time.
    if (immediate) { this.sampleTrack(); if (this.applyWanted()) this.place(); }
    return end;
  }
  /** Play banks one after another; the last loops when it is an idle. */
  playTrack(clips: Clip[]): Promise<void> {
    this.finishTrack();
    this.track = clips; this.trackStart = this.time;
    this.wake();
    if (!clips.length || clips.at(-1)!.loop) return Promise.resolve();
    return this.promise((done) => this.trackDone.push(done));
  }
  /** Preload every frame of the banks (resolves when all are decoded and uploaded). */
  async preload(banks: RuntimeBank[], opts?: { background?: boolean }): Promise<void> {
    await Promise.all([...new Set(banks.flatMap((b) => b.frames.map((f) => this.urlOf(f))))].map((u) => this.cache.load(u, opts)));
  }

  /**
   * Turn to a new facing on a steady card: the paper standee never spins about its own axis. The character's painted
   * turn banks play in order at `options.pace`, then `rest` plays (or the last turn pose holds when `rest` is null).
   * Resolves when the last turn bank ends. With no painted route (a symbol, a one-still piece) or under reduced motion,
   * the card shows `rest` (or the last turn pose) at once and the promise resolves at once.
   */
  turn(route: TurnStep[] | null, rest: RuntimeBank | null, options: TurnOptions = {}): Promise<void> {
    const pace = Math.max(0.1, options.pace ?? 1);
    const clips: Clip[] = (route ?? []).map(({ bank, reverse }) => ({ bank, reverse, loop: false, durationMs: Math.max(1, bank.durationMs * pace) }));
    const restClip: Clip | null = rest ? { bank: rest, reverse: false, loop: rest.kind === 'idle', durationMs: rest.durationMs } : null;
    if (this.reducedMotion || !clips.length) {
      // The end pose of a reversed bank is its first frame.
      const last = clips.at(-1);
      const end = restClip ?? (last ? { bank: stillOf(last.bank, !last.reverse), reverse: false, loop: false, durationMs: 1 } : null);
      if (end) this.playTrack([end]);
      return Promise.resolve();
    }
    const totalSec = clips.reduce((sum, c) => sum + c.durationMs, 0) / 1000;
    return this.promise((done) => {
      this.playTrack(restClip ? [...clips, restClip] : clips);
      this.tween(this.time, totalSec, () => {}, done, 'turn');
    });
  }

  /** The pop-up rise: lie flat now (face-down: the kraft back up), stand up on the hinge spring after delay seconds. */
  rise(delay = 0, faceDown = false): void {
    if (this.reducedMotion) { this.flap.reset(1); this.hingePending = false; this.faceDown = false; this.place(); this.requestRender(); return; }
    this.flap.reset(0); this.hingeOpen = 1; this.hingeWait = delay; this.hingePending = true; this.faceDown = faceDown;
    this.place(); this.wake();
  }
  /** Lie flat on the tile with no rise pending (the start-of-game pop-up waits for its first frame): no frames asked. */
  holdFlat(faceDown = false): void {
    if (this.reducedMotion) return;
    this.flap.reset(0); this.hingeOpen = 1; this.hingePending = false; this.faceDown = faceDown;
    this.place(); this.requestRender();
  }
  /** Stand upright at once, at rest (a tap ends the pop-up). */
  standNow(): void {
    this.flap.reset(1); this.hingeOpen = 1; this.hingePending = false; this.faceDown = false;
    this.place(); this.requestRender();
  }
  /** Lying flat or still rising on its hinge. */
  get lyingFaceDown(): boolean { return this.faceDown; }
  get rising(): boolean { return this.hingePending || this.flap.p < 1 || !this.flap.atRest; }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on) {
      this.cancelShudder();
      this.cancelSkid();
      this.endFall();
      for (const s of [this.lean, this.rock, this.lift, this.stance]) { s.x = s.target; s.v = 0; }
      if (this.hingePending || !this.flap.atRest || this.faceDown) { this.hingePending = false; this.flap.reset(this.hingeOpen); this.faceDown = false; }
    }
    this.place(); this.requestRender();
  }

  /** Advance by dt seconds. Returns true while anything still moves or plays (the scene keeps its rAF loop running). */
  update(dt: number): boolean {
    if (this.disposed) return false;
    this.time += dt;
    let dirty = false;
    if (this.tweens.length) {
      dirty = true;
      const now = this.time, list = this.tweens;
      this.tweens = [];
      for (const w of list) {
        if (now < w.t0 - 1e-9) { this.tweens.push(w); continue; }
        const u = w.dur > 0 ? Math.min(1, (now - w.t0) / w.dur) : 1;
        w.fn(u);
        if (u >= 1) w.end?.(); else this.tweens.push(w);
      }
    }
    const playing = this.sampleTrack();
    if (this.applyWanted()) dirty = true;

    // springs
    if (this.hingePending) { this.hingeWait -= dt; if (this.hingeWait <= 0) { this.hingePending = false; this.flap.set(this.hingeOpen); } }
    const flapMoving = !this.flap.atRest;
    this.flap.step(dt);
    if (this.faceDown && this.flap.atRest && this.flap.p >= 1) this.faceDown = false;
    if (this.awaitingLand && (this.flap.p <= 0 || this.time >= this.landBy)) { const land = this.awaitingLand; this.awaitingLand = null; land(); }
    this.lean.step(dt); const leanMoving = !settle(this.lean);
    this.rock.step(dt); const rockMoving = !settle(this.rock);
    this.lift.step(dt); const liftMoving = !settle(this.lift);
    this.stance.step(dt); const shifting = !settle(this.stance);
    const moving = flapMoving || this.hingePending || leanMoving || rockMoving || liftMoving || shifting;
    if (moving || dirty) { this.place(); this.requestRender(); }
    return moving || playing || this.tweens.length > 0 || this.loading > 0 || this.awaitingLand !== null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    if (this.frameUrl) this.cache.unpin(this.frameUrl);
    for (const g of this.geos.values()) for (const geo of Object.values(g)) geo.dispose();
    this.geos.clear();
    this.brace?.dispose(this.cardMesh);
    for (const m of [...this.cardMats, this.depth, this.pickMat]) m.dispose();
    if (this.blot) { (this.blot.material as THREE.MeshBasicMaterial).map?.dispose(); (this.blot.material as THREE.Material).dispose(); this.blot.geometry.dispose(); }
    for (const r of this.pendingResolves) r();
    this.pendingResolves.clear(); this.trackDone = []; this.tweens = []; this.track = [];
  }

  // ----- diagnostics (tests, perf HUD) -----------------------------------------------------------------------------
  get currentFrameUrl(): string | null { return this.frameUrl; }
  /** The sheet cell shown (a painted moment), or -1 for a whole frame. */
  get currentCell(): number { const i = this.frameKey?.lastIndexOf('#') ?? -1; return this.frameKey && i >= 0 && this.frameKey !== this.frameUrl ? Number(this.frameKey.slice(i + 1)) : -1; }
  get currentBank(): RuntimeBank | null { return this.bank; }
  /** The cutout vanishes at its alpha test. Its footprint must leave on that same frame. */
  get footOpacity(): number { return Math.max(0, (this.mFront.opacity - ALPHA_TEST) / (1 - ALPHA_TEST)); }
  get hingeP(): number { return this.flap.p; }
  get foldAmount(): number { return this.fold; }
  get visible(): boolean { return this.visual; }

  // ----- internals -------------------------------------------------------------------------------------------------
  private wake(): void { this.requestRender(); }

  private promise(fn: (done: () => void) => void): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = (): void => { if (this.pendingResolves.delete(done)) resolve(); };
      this.pendingResolves.add(done);
      fn(done);
      this.wake();
    });
  }
  private tween(t0: number, dur: number, fn: (u: number) => void, end?: () => void, tag?: string): void { this.tweens.push({ t0, dur, fn, end, tag }); this.wake(); }
  /** Drop a skid in progress: its tilt goes back to 0. */
  private cancelSkid(): void {
    if (!this.tweens.some(w => w.tag === 'skid')) return;
    this.tweens = this.tweens.filter(w => w.tag !== 'skid');
    this.lean.set(0); this.rock.set(0);
  }
  private cancelShudder(): void {
    if (!this.tweens.some(w => w.tag === 'shudder')) return;
    this.tweens = this.tweens.filter(w => w.tag !== 'shudder');
    this.off.x = 0;
  }

  private playLoopOrHold(bank: RuntimeBank): void {
    this.track = [{ bank, reverse: false, loop: bank.kind === 'idle' && bank.frames.length > 1, durationMs: bank.durationMs }];
    this.trackStart = this.time;
  }
  private finishTrack(): void { const d = this.trackDone; this.trackDone = []; for (const f of d) f(); }

  /** Pick the frame for the track at the piece clock; true while a clip still plays. */
  private sampleTrack(): boolean {
    if (!this.track.length) return false;
    let ms = (this.time - this.trackStart) * 1000;
    for (let i = 0; i < this.track.length; i++) {
      const c = this.track[i], last = i === this.track.length - 1, dur = Math.max(1, c.durationMs);
      if (c.loop && last) { this.want(c.bank, bankFrameAt(c.bank, sampleTime(ms, this.stepFps) % dur, { reverse: c.reverse })); return c.bank.frames.length > 1; }
      if (ms < dur || last) {
        const t = Math.min(ms, dur), scaled = (sampleTime(t, this.stepFps) / dur) * c.bank.durationMs;
        this.want(c.bank, frameAt(c.bank, c.reverse ? c.bank.durationMs - scaled : scaled));
        if (ms >= dur) { this.track = []; this.finishTrack(); return false; }   // hold the last frame
        return true;
      }
      ms -= dur;
    }
    return false;
  }

  private urlOf(f: RuntimeFrame): string {
    return /^(?:[a-z]+:|\/)/i.test(f.url) ? f.url : this.frameBase + f.url;
  }
  private want(bank: RuntimeBank, frame: RuntimeFrame): void { this.wanted = { bank, frame }; }

  /** Show the wanted frame if decoded; otherwise load it and hold the shown frame. True if the card changed. */
  private applyWanted(): boolean {
    const w = this.wanted;
    if (!w) return false;
    const url = this.urlOf(w.frame);
    if (w.bank !== this.bank && w.bank.canvasSize.join() === this.bank?.canvasSize.join() && w.bank.pivot.join() === this.bank?.pivot.join() && bankScale(w.bank) === bankScale(this.bank!)) {
      this.useBank(w.bank);                                    // same framing (a still of a bank): keep the geometry
    }
    const cell = isMomentBank(w.bank) ? (w.frame as MomentBank['frames'][number]).cell ?? 0 : -1, fkey = cell < 0 ? url : `${url}#${cell}`;
    if (fkey === this.frameKey) { this.wanted = null; return false; }
    const e = this.cache.get(url);
    if (!e && this.standIn?.url === url) {
      this.standIn.ask();
      const bank = this.standIn.frame(!!this.frameUrl && !this.standing), key = bank?.frames[0].url;
      if (!bank || key === this.frameKey) return false;
      this.standing = true;
      return this.showFrame(bank, this.cache.get(key!)!, key!, -1);
    }
    if (!e) {
      if (this.failedUrls.has(url)) { this.wanted = null; return false; }
      if (this.loadingUrl !== url) {
        this.loadingUrl = url;
        this.loading++;
        const finish = () => { this.loading--; if (this.loadingUrl === url) this.loadingUrl = null; };
        this.cache.load(url).then(
          () => { finish(); if (!this.disposed) this.requestRender(); },
          () => {
            finish(); this.failedUrls.add(url);
            if (this.wanted && this.urlOf(this.wanted.frame) === url) this.wanted = null;
          },
        );
      }
      return false;
    }
    this.wanted = null;
    this.standing = false;
    return this.showFrame(w.bank, e, fkey, cell);
  }

  private showFrame(bank: RuntimeBank, e: SpriteEntry, fkey: string, cell: number): boolean {
    if (bank !== this.bank) this.applyBank(bank);
    this.cache.pin(e.url);
    if (this.frameUrl) this.cache.unpin(this.frameUrl);
    this.frameUrl = e.url; this.frameKey = fkey;
    for (const m of this.cardMats) m.map = e.texture;
    this.depth.map = e.texture;
    // The rim light and the ink keep the width that they have on the still.
    const [tw, th] = this.standing ? bank.canvasSize : [e.width, e.height];
    (this.U.uTexel.value as THREE.Vector2).set(1 / tw, 1 / th);
    const sheet = (bank as MomentBank).sheet;
    const sourceWidth = cell >= 0 && flippedBitmaps.has(e.texture.image as SpriteImage) ? sheet.size * sheet.columns : e.width;
    (this.U.uCell.value as THREE.Vector4).fromArray(cell < 0 ? [0, 0, 1, 1] : cellUv(sheet, cell, sourceWidth, e.height * sourceWidth / e.width));
    return true;
  }

  private useBank(bank: RuntimeBank): void {
    this.bank = bank;
    if (this.U.uReady.value) this.U.uReady.value = bank.id === 'ready-taut' ? 2 : 1;
    this.U.uCharcoal.value = bank.army !== 'black' || bank.character === 'symbol' ? 0 : bank.character === 'pawn' ? .51 : .29;
    this.U.uRelief.value = bank.character === 'beast' ? 1 : bank.character === 'guard' ? .72 : 0;
    this.U.uShade.value = bank.army === 'black' && (bank.character === 'archer' || bank.character === 'maester') ? 1 : 0;
  }

  private applyBank(bank: RuntimeBank): void {
    this.useBank(bank);
    const key = `${bank.character}/${bank.id}/${bank.canvasSize}/${bank.pivot}/${bank.registrationHeightPx}/${bank.boardScale ?? ''}`;
    let g = this.geos.get(key);
    if (!g) { g = cardGeometry(bank, this.upb); this.geos.set(key, g); }
    this.planes = g;
    this.setJoined(this.frameless && !this.fold && !this.split);
    this.cardMesh.geometry = g.full;
    const [cw, ch] = bank.canvasSize, k = bankUnits(bank, this.upb);
    this.hiY = this.hi.position.y = bank.registrationHeightPx * 0.5 * k;
    const ppu = 1 / k;
    (this.U.uEdge.value as THREE.Vector2).set(Math.max(1.2, RIM * 0.42 * ppu), Math.max(1.5, RIM * ppu));
    this.U.uDieCut.value = dieCutTexels(bank);
    (this.U.uFibreScale.value as THREE.Vector2).set((cw * k) / FIBRE_TILE, (ch * k) / FIBRE_TILE);
    (this.U.uCanvas.value as THREE.Vector2).set(cw, ch);
    (this.U.uFoot.value as THREE.Vector2).set(bank.pivot[1], bank.registrationHeightPx);
    const shadow = this.U.uShadowFold.value as THREE.Vector4;
    const heavy = bank.character === 'guard' || bank.character === 'ogre' || bank.character === 'rook' || bank.character === 'beast';
    shadow.set((bank.pivot[1] - ch) * k, ch * k, shadow.z, heavy ? 1.14 : bank.character === 'pawn' ? .84 : bank.character === 'symbol' ? .35 : .95);
    this.footW = bank.registrationHeightPx * k * 0.18;
  }

  // The halves share a plane until a fold or a cut. Submit one face and one caster,
  // using the exact silhouette, UVs and pivot of the picking plane.
  private setJoined(joined: boolean): void {
    const g = this.planes;
    this.hi.visible = !joined;
    for (const m of this.meshes) {
      const { half, back } = m.userData;
      if (half === 'hi') m.geometry = back ? g.hiBack : g.hi;
      else if (joined) m.geometry = back ? g.fullBack : g.full;
      else m.geometry = back ? g.loBack : g.lo;
    }
  }

  /** Write the springs into the transforms. */
  private place(): void {
    const p = this.flap.p, pc = Math.min(1, Math.max(0, p));
    const flat = this.faceDown ? FLAT_DOWN : FLAT;
    this.hingeGroup.rotation.x = flat + (-this.cardLean - flat) * p - this.lean.x * pc;
    const a = this.rock.x, cx = a > 0 ? -this.footW : this.footW;       // rock about the foot on the side it leans to
    this.roll.rotation.set(0, 0, a);                                  // a steady card: no yaw about its own axis
    this.roll.position.set(cx - cx * Math.cos(a), -cx * Math.sin(a), 0);
    const f = smoother(this.fold), cut = this.split;
    const joined = this.frameless && !f && !cut;
    if (this.hi.visible === joined) this.setJoined(joined);
    this.brace?.pose(this.cardMesh,this.planes,this.meshes,this.hiY*2,joined);
    (this.U.uShadowFold.value as THREE.Vector4).z = pc * (1 - f) * Math.max(0, 1 - Math.abs(this.lean.x) * 1.6);
    this.hi.rotation.x = Math.PI * f * 0.995; this.hi.position.z = CARD_THICKNESS * 1.15 * f;
    this.hi.position.x = cut ? cut.x : 0; this.hi.position.y = this.hiY + (cut ? cut.y : 0);
    this.hi.rotation.z = cut ? cut.tilt : 0; this.lo.rotation.z = cut ? cut.lowTilt : 0;
    this.card.scale.set(this.squash.x, this.squash.y * this.yScale, 1);   // the stretch is about the foot (y 0)
    this.yawGroup.rotation.y = this.yaw0 + this.twist * (1 - pc);
    const flatLift = (1 - pc) * (CARD_THICKNESS * 0.5 + 0.02);           // a flat card never z-fights the board
    this.root.position.set(this.base.x + this.off.x, this.base.y + this.off.y + this.lift.x + flatLift, this.base.z + this.off.z + this.stance.x);
    if (this.floorClearance) this.clearFloor();
  }

  private clearFloor(): void {
    this.root.updateWorldMatrix(true, true);
    let lowest = Infinity;
    for (const mesh of this.meshes) {
      const corners = mesh.geometry.getAttribute('position');
      for (let i = 0; i < corners.count; i++) {
        lowest = Math.min(lowest, FALL_CORNER.fromBufferAttribute(corners, i).applyMatrix4(mesh.matrixWorld).y);
      }
    }
    // The board can turn about its vertical axis or move with the impact.
    const floor = this.root.matrixWorld.elements[13] - this.root.position.y + BOARD_Y;
    this.root.position.y += Math.max(0, floor + 0.002 - lowest);
  }

  /** A driven fall in progress ends at its last frame (still motion, a skip): it lies where the curve ends. */
  private endFall(): void {
    const falls = this.tweens.filter(w => w.tag === 'fall');
    if (!falls.length) return;
    this.tweens = this.tweens.filter(w => w.tag !== 'fall');
    for (const w of falls) { w.fn(1); w.end?.(); }
  }
  /** Pin a spring at a value (a curve drives it, not the spring). */
  private holdSpring(s: Spring, x: number): void { s.x = s.target = x; s.v = 0; }
  private recoil(blow: Blow, play: number, done?: () => void): void {
    this.pose(recoilFrame(blow, 0)); this.place();
    this.tween(this.time, play, u => {
      const frame = recoilFrame(blow, u);
      this.pose(frame);
      if (!frame.opacity && this.visual) this.hide();
    }, done, 'defeat');
  }
  /** One frame of a death: the springs pinned, the offset, the squash, the split and the fade. */
  private pose(f: DefeatFrame): void {
    this.holdSpring(this.lean, f.lean); this.holdSpring(this.rock, f.rock);
    this.off.set(f.x, f.y, f.z); this.squash.set(f.sx, f.sy); this.split = f.split;
    if ((f.bend && this.mFront.visible && this.frameless) || this.brace) (this.brace ??= new Brace()).angle = f.bend ?? 0;
    this.setOpacity(f.opacity);
  }
  /** The materials blend (a fade). */
  private transparent(): void { for (const m of this.cardMats) { if (!m.transparent) { m.transparent = true; m.needsUpdate = true; } } }

  private setOpacity(a: number): void {
    for (const m of this.cardMats) m.opacity = a;
    for (const m of this.shadowCasters) m.castShadow = a > ALPHA_TEST;
    if (this.blot) (this.blot.material as THREE.MeshBasicMaterial).opacity = a;
    this.requestRender();
  }
  private hide(): void { this.root.visible = false; this.visual = false; this.requestRender(); }
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
