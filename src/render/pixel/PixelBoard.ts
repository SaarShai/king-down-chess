// The Pixel board style behind the Board interface (src/interface/board-api.ts): a flat board on a 2D canvas.
// One art pixel is a whole number of screen pixels, so each figure keeps its drawn grid. Each figure plays its own drawn
// attack from atlas.json; a Guard never captures, so it has none. atlas.webp holds each frame at one pixel per art pixel.
import { CRASH_HIT, CRASH_END, crashPose, crashRecoil } from './crash-landing';
import { landingPair, colorOf, KINGS, K, A, N, L, S, O, M, P, Q, B, R, G, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { nextBeastChain, type BeastChain } from '../beast-chain';
import { GameRules } from '../../game-rules';
import { PLAIN_KINGS } from '../../rules/rules';
import { boardStates } from '../effects/states';
import { FrameSounds, prepareCue } from './frame-sound';
import { scoreMove, type MovementScore } from './movement-score';
import { boardSounds } from '../sounds';
import { snd } from '../sfx';
import { listenBoardPointer } from '../tap';
import { HIT_RING, PLAIN, emptyMarks, outlineLastMove, type PlainMarks, type PlainRing } from '../plain-marks';
import type { Pace } from '../PaintedView';
import type { Board, BoardAction, MountOptions, Playback } from '../../interface/board-api';
import { pixelPowers, type Cover, type Dress } from './powers';
import { sheetUrl, loadPixelArt, pixelSheet, placeOf, type Sheet } from './PixelBoardSheet';
import atlas from './atlas.json';
import { living } from './cast/switch';
import type { CastPlayer, CastPose } from './cast/clips';
import { RookRuns } from './cast/rook';
import type { FlatCast } from './cast/flat';
import type { IdleCast, IdleFigure } from './cast/idle';

const NAME: Record<number, string> = { [S]: 'beast', [Q]: 'queen', [L]: 'paladin', [M]: 'maester', [P]: 'pawn', [A]: 'archer', [O]: 'ogre', [N]: 'knight', [B]: 'bishop', [R]: 'rook', [G]: 'guard' };
const FRAMES = atlas.frames as unknown as Record<string, [x: number, y: number, w: number, h: number, pivot: number, below?: number]>;
/** One attack: frame times, the frame that hits, the distance to the victim in art pixels, the hit height, and what flies to a far victim. */
interface Attack { ms: number[]; hit: number; reach: number; up: number; star: boolean; tip?: [x: number, up: number]; shot?: 'arrow' | 'shadow' }
const ATTACKS = atlas.attacks as unknown as Record<string, Attack>;
const SQUARE = atlas.square, FOOT = atlas.foot / atlas.square;
const SQUARES = ['#d9cfa8', '#7f9a78'] as const;
const LINE = '#241827', LIGHT = '#fdf3dc', GOLD = '#f2b73d', RED = '#c22f3b', ICE = '#8fd3f4';
const BREATH_MS = 340;
// 4 x 4 order for the dissolve: each step removes one more art pixel of each 4 x 4 group.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const FONT: Record<string, string[]> = { 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '011', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
  a: ['010', '101', '111', '101', '101'], b: ['110', '101', '110', '101', '110'], c: ['011', '100', '100', '100', '011'], d: ['110', '101', '101', '101', '110'], e: ['111', '100', '110', '100', '111'], f: ['111', '100', '110', '100', '100'], g: ['011', '100', '101', '101', '011'], h: ['101', '101', '111', '101', '101'] };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };

const mated = (at: Position, rules: GameRules) => { try { return rules.legalMoves(at).length === 0; } catch { return false; } };

type Look = 'plain' | 'white' | 'ice' | 'char' | 'fallen' | 'violet' | 'gold' | 'teal' | 'silver';
type Ink = readonly [r: number, g: number, b: number];
/** A power's colours on a figure, from its light parts to its dark parts. The outline stays. */
const INKS: Partial<Record<Look, readonly [Ink, Ink, Ink, Ink]>> = {
  ice: [[244, 253, 255], [183, 226, 245], [121, 178, 216], [74, 117, 168]], char: [[226, 82, 30], [138, 38, 30], [84, 34, 40], [58, 34, 48]],
  violet: [[246, 230, 255], [199, 154, 240], [126, 70, 192], [67, 32, 110]], gold: [[255, 253, 235], [255, 230, 140], [245, 184, 56], [168, 100, 30]],
  teal: [[230, 255, 248], [122, 232, 208], [38, 166, 156], [16, 92, 100]], silver: [[255, 255, 255], [206, 222, 240], [140, 164, 204], [80, 98, 150]],
};
/** One figure on the board. x and y are screen squares (column, row from the top); lift and dx, dy are art pixels. */
export interface Actor { code: number; x: number; y: number; dx: number; dy: number; lift: number; flip: boolean; look: Look; gone: number; hidden: boolean; frame?: string; crouch?: boolean; front?: boolean; /** art pixels under the floor */ sunk?: number; /** quarter turns in the air */ turn?: number; /** the drawing of a living figure, in place of `frame` */ pose?: CastPose; player?: CastPlayer; /** a taken figure that still falls, in this move */ falls?: number }
/** The Archer and the Maester look to the left in their drawings, the others to the right or to the front. */
const looksLeft = (code: number) => typeOf(code) === A || typeOf(code) === M;
/** Turn a figure to the side it goes or strikes: -1 left, 1 right. */
const face = (a: { code: number; flip: boolean }, side: number) => { a.flip = side < 0 !== looksLeft(a.code); };
export type Spark = (ctx: CanvasRenderingContext2D) => void;
/** A piece of a power's effect that stands among the figures. y is its row: a little more or less puts it before or behind the figure there. */
export interface Prop { y: number; draw: Spark; front?: boolean }

/** The crown offer comes with the board's own file, so that it is there without a connection too. */
export { pixelOfferPortrait } from './PixelOffer';

/** Fetch the board's files and each still picture, so that Pixel also works without a connection. A new offline worker starts with an empty cache: fetch them again then. */
export async function warmPixelBoard(): Promise<void> {
  await loadPixelArt();
  const stills = [...Object.values(NAME), ...Object.keys(KINGS).map(king => `king-${king.toLowerCase()}`)].flatMap(name => ['w', 'b'].map(army => `/ui/pixel/${name}-${army}.webp`));
  for (const url of [import.meta.url, sheetUrl, ...stills]) await (await fetch(url)).arrayBuffer();
}

export function mountPixelBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: MountOptions = {}): Board {
  void onSquare; // the play screen's square grid takes the taps
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.style.cssText = 'display:block;position:relative;visibility:hidden;image-rendering:pixelated';
  element.dataset.engine = 'pixel'; element.append(canvas);
  const sounds = boardSounds(), hooks = options.sceneHooks;

  let art: Sheet | null = null, standIn = false, disposed = false, flipped = false, pace: Pace = 'normal', reduced = false, paused = false, coordinates = true;
  let rules = new GameRules(), position: Position | null = null, generation = 0, busy = false, skipped = false, releaseHold = () => {};
  let marks: PlainMarks = emptyMarks(), selected: number | null = null, symbols: ((piece: number) => HTMLImageElement) | undefined;
  const resting = new Map<Actor, IdleFigure>();
  let idle: IdleCast | undefined;
  let cast: FlatCast | undefined; // the living figures (cast/flat.ts), when they are on
  let actors: Actor[] = [], sparks: Spark[] = [], props: Prop[] = [], ground: Spark[] = [], shake = { x: 0, y: 0 }, beat = 0, frame = 0, breathTimer = 0, dragGrid: HTMLElement | null = null, pointer: ReturnType<typeof listenBoardPointer> | undefined;
  const effects = new Map<number, { kind: 'frozen' | 'protected'; turns: number }>();
  let fallen: { square: number; code: number } | null = null; // the mated King lies until the position changes
  // Screen geometry in device pixels: the board's corner, one square, one art pixel, and the art pixels in a square.
  let X0 = 0, Y0 = 0, T = 138, Z = 2, U = 69, floor: HTMLCanvasElement | null = null;
  const cache = new Map<string, { image: HTMLCanvasElement; pivot: number; below: number }>();

  // ---- geometry -------------------------------------------------------------------------------------------------
  const cell = (sq: number) => ({ x: flipped ? 7 - (sq & 7) : sq & 7, y: flipped ? sq >> 3 : 7 - (sq >> 3) });
  function measure(): void {
    const box = element.getBoundingClientRect(), w = element.clientWidth, h = element.clientHeight;
    if (!w || !h) return;
    const dpr = devicePixelRatio || 1, W = Math.min(w, h * 960 / 1024);
    const cw = Math.round(W * dpr), ch = Math.round(W * dpr * 1024 / 960);
    // The canvas starts on a whole device pixel, or the browser would blur the drawn grid.
    const ox = Math.round(box.left * dpr) / dpr - box.left, oy = Math.round(box.top * dpr) / dpr - box.top;
    canvas.style.left = `${ox}px`; canvas.style.top = `${oy}px`;
    const t = W * dpr * 112 / 960, x0 = W * dpr * 32 / 960 - ox * dpr, y0 = W * dpr * 96 / 960 - oy * dpr;
    if (cw === canvas.width && ch === canvas.height && Math.abs(t - T) < .01 && Math.abs(x0 - X0) < .01 && Math.abs(y0 - Y0) < .01) return;
    canvas.width = cw; canvas.height = ch; canvas.style.width = `${cw / dpr}px`; canvas.style.height = `${ch / dpr}px`;
    X0 = x0; Y0 = y0; T = t;
    // The largest whole zoom at which a 66-pixel figure stays within 1.12 squares. If that figure would be small, the
    // figures take the exact square size and lose a little sharpness.
    const whole = Math.max(1, Math.floor(1.12 * T / 66)), full = 66 * whole / T;
    Z = full >= .74 ? whole : T / SQUARE; U = T / Z;
    canvas.dataset.zoom = String(Math.round(Z * 1000) / 1000); canvas.dataset.square = String(Math.round(T * 100) / 100);
    cache.clear(); floor = null;
  }
  const edge = (origin: number, i: number) => Math.round(origin + i * T);
  function drawFloor(): HTMLCanvasElement {
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const g = c.getContext('2d')!;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = SQUARES[(x + y) % 2]; g.fillRect(edge(X0, x), edge(Y0, y), edge(X0, x + 1) - edge(X0, x), edge(Y0, y + 1) - edge(Y0, y)); }
    // The square names lie on the floor, under the figures' feet, in the colour of the other squares.
    if (coordinates) for (let i = 0; i < 8; i++) {
      const rank = { x: 0, y: i }, file = { x: i, y: 7 }, n = Math.floor(U);
      letter(rank, String(flipped ? i + 1 : 8 - i), 2, 2, SQUARES[(i + 1) % 2], g); letter(file, 'abcdefgh'[flipped ? 7 - i : i], n - 8, n - 12, SQUARES[i % 2], g);
    }
    return c;
  }
  function letter(sq: { x: number; y: number }, name: string, x: number, y: number, colour: string, g: CanvasRenderingContext2D): void {
    FONT[name].forEach((row, j) => [...row].forEach((on, i) => { if (on === '1') block(sq, x + 2 * i, y + 2 * j, 2, 2, colour, g); }));
  }

  // ---- figures --------------------------------------------------------------------------------------------------
  const kingOf = (c: Color) => (rules.rules.kings[c]?.king ?? PLAIN_KINGS[c]).toLowerCase();
  const nameOf = (code: number) => { const name = typeOf(code) === K ? `king-${kingOf(colorOf(code) as Color)}` : NAME[typeOf(code)]; return name && FRAMES[`${name}-white-0`] ? name : 'pawn'; };
  const armyOf = (code: number) => colorOf(code) ? 'black' as const : 'white' as const;
  const heightOf = (code: number) => FRAMES[`${nameOf(code)}-white-0`][3];
  /** A figure at the board's zoom. The one-pixel source is changed first, then each art pixel becomes a block. */
  function figure(key: string, flip: boolean, look: Look, gone: number): { image: HTMLCanvasElement; pivot: number; below: number } {
    const id = `${key}:${flip}:${look}:${gone}`, hit = cache.get(id);
    if (hit) return hit;
    const cut = key.startsWith('cast:') ? cast!.cut(key) : undefined, [sx, sy, w, h, pivot, below = 0] = cut?.frame ?? placeOf(key, standIn), small = document.createElement('canvas'); small.width = w; small.height = h;
    const g = small.getContext('2d', { willReadFrequently: true })!;
    if (flip) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(cut?.image ?? art!, sx, sy, w, h, 0, 0, w, h);
    const inks = INKS[look];
    if (look === 'white' || inks || gone) {
      const data = g.getImageData(0, 0, w, h), d = data.data;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        if (!d[i + 3]) continue;
        const luma = .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2], dark = luma < 44;
        if (look === 'white' && !dark) { d[i] = 255; d[i + 1] = 250; d[i + 2] = 236; }
        if (inks && !dark) [d[i], d[i + 1], d[i + 2]] = inks[luma > 190 ? 0 : luma > 130 ? 1 : luma > 80 ? 2 : 3];
        if (gone && BAYER[(Math.floor(p / w) % 4) * 4 + p % w % 4] < gone * 2) d[i + 3] = 0;
      }
      g.putImageData(data, 0, 0);
    }
    const big = document.createElement('canvas'), whole = Number.isInteger(Z); let source = small;
    if (!whole) { source = document.createElement('canvas'); source.width = w * 8; source.height = h * 8; const e = source.getContext('2d')!; e.imageSmoothingEnabled = false; e.drawImage(small, 0, 0, w * 8, h * 8); }
    big.width = Math.round(w * Z); big.height = Math.round(h * Z);
    const out = big.getContext('2d')!; out.imageSmoothingEnabled = !whole; out.imageSmoothingQuality = 'high'; out.drawImage(source, 0, 0, big.width, big.height);
    const made = { image: big, pivot: flip ? w - pivot : pivot, below };
    cache.set(id, made); return made;
  }
  const snap = (v: number) => Math.round(v * Z);
  const footOf = (x: number, y: number) => [Math.round(X0 + (x + .5) * T), Math.round(Y0 + (y + FOOT) * T)] as const;
  function drawActor(a: Actor): void {
    if (a.hidden || a.gone >= 8) return;
    const [fx, fy] = footOf(a.x, a.y);
    if (symbols) { const image = symbols(a.code), s = .66 * T; if (image.complete && image.naturalWidth) { ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 1 - a.gone / 8; ctx.drawImage(image, fx - s / 2 + snap(a.dx), Math.round(Y0 + (a.y + .5) * T - s / 2) + snap(a.dy - a.lift), s, s); ctx.globalAlpha = 1; } return; }
    const calmFigure = resting.get(a), player = a.pose ? a.player : calmFigure?.player;
    const pose = a.pose ?? (player?.standing || player?.musing ? player.pose() : undefined);
    const name = nameOf(a.code), sheet = !a.pose && pose && cast ? cast.idleName(name) : name;
    if (pose && cast?.fits(sheet, player)) { // every sheet looks to the right
      const { x, y, white, gone } = pose, cell = pose.turning && !a.flip ? player!.sheet.rest : pose.cell, left = a.flip !== looksLeft(a.code), broken = Math.floor(gone * 8); if (broken >= 8) return;
      const { image, pivot, below } = figure(`cast:${sheet}:${armyOf(a.code)}:${cell}`, left, white ? 'white' : a.look === 'fallen' ? 'plain' : a.look, Math.max(broken, a.gone));
      ctx.drawImage(image, fx + snap(Math.round(a.dx + (left ? -x : x))) - Math.round(pivot * Z), fy + snap(Math.round(a.dy - a.lift - y)) - image.height + Math.round(below * Z)); return;
    }
    const low = a.crouch ?? !!calmFigure?.lowUntil, base = `${name}-${armyOf(a.code)}-${low ? 1 : 0}`;
    const { image, pivot, below } = figure(a.frame ?? base, a.flip, a.look === 'fallen' ? 'plain' : a.look, a.gone);
    // Move on the art-pixel grid, so a travelling figure keeps its blocks.
    const x = fx + snap(Math.round(a.dx)), y = fy + snap(Math.round(a.dy - a.lift));
    if (a.look === 'fallen') { ctx.save(); ctx.translate(x, y); ctx.rotate(a.flip ? -Math.PI / 2 : Math.PI / 2); ctx.drawImage(image, a.flip ? 0 : -image.width, a.flip ? -Math.round(image.height / 2) : -Math.round(image.height / 2)); ctx.restore(); return; }
    if (a.sunk) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, canvas.width, fy + snap(3)); ctx.clip(); ctx.drawImage(image, x - Math.round(pivot * Z), y - image.height + Math.round(below * Z) + snap(a.sunk)); ctx.restore(); return; }
    if (a.turn) { const mid = Math.round(image.height / 2); ctx.save(); ctx.translate(x, y - mid); ctx.rotate(a.turn * Math.PI / 2); ctx.drawImage(image, -Math.round(pivot * Z), -mid); ctx.restore(); return; }
    ctx.drawImage(image, x - Math.round(pivot * Z), y - image.height + Math.round(below * Z)); // `below`: pixels under the foot line
  }

  // ---- marks: blocks on the same art-pixel grid -------------------------------------------------------------------
  const block = (sq: { x: number; y: number }, x: number, y: number, w: number, h: number, colour: string, g = ctx) => {
    const ox = edge(X0, sq.x), oy = edge(Y0, sq.y); g.fillStyle = colour;
    g.fillRect(ox + snap(x), oy + snap(y), snap(x + w) - snap(x), snap(y + h) - snap(y));
  };
  const tint = (sq: { x: number; y: number }, colour: string) => { ctx.fillStyle = colour; ctx.fillRect(edge(X0, sq.x), edge(Y0, sq.y), edge(X0, sq.x + 1) - edge(X0, sq.x), edge(Y0, sq.y + 1) - edge(Y0, sq.y)); };
  /** Four corner brackets: a shape that reads without its colour. */
  function corners(sq: { x: number; y: number }, colour: string, inset = 2, arm = 13, thick = 3): void {
    const n = Math.floor(U) - inset;
    for (const [c, m] of [[LINE, 1], [colour, 0]] as const) for (const right of [false, true]) for (const low of [false, true]) {
      const x = right ? n - arm : inset, y = low ? n - thick : inset, vx = right ? n - thick : inset, vy = low ? n - arm : inset;
      block(sq, x - m, y - m, arm + 2 * m, thick + 2 * m, c); block(sq, vx - m, vy - m, thick + 2 * m, arm + 2 * m, c);
    }
  }
  function border(sq: { x: number; y: number }, colour: string, dashed: boolean): void {
    const n = Math.floor(U) - 1, step = dashed ? 8 : n;
    for (let i = 1; i < n; i += step) { const len = Math.min(dashed ? 5 : n, n - i); block(sq, i, 1, len, 2, colour); block(sq, i, n - 2, len, 2, colour); block(sq, 1, i, 2, len, colour); block(sq, n - 2, i, 2, len, colour); }
  }
  /** A round or diamond stone in the middle of a square. */
  function stone(sq: { x: number; y: number }, colour: string, r: number, diamond: boolean): void {
    const c = Math.round(U / 2);
    for (const [ink, more] of [[LINE, 1], [colour, 0]] as const) for (let y = -r - more; y <= r + more; y++) {
      const half = diamond ? r + more - Math.abs(y) : Math.round(Math.sqrt((r + more + .4) ** 2 - y * y)); block(sq, c - half, c + y, 2 * half + 1, 1, ink);
    }
    block(sq, c - Math.round(r / 2), c - Math.round(r / 2), 2, 2, LIGHT);
  }
  /** The ring on a square that a shot hit from a distance: a record, never a target. Rows of blocks with a dark edge. */
  function hitRing(sq: { x: number; y: number }): void {
    const c = Math.round(U / 2), r = Math.round(HIT_RING.radius * U);
    const reach = (radius: number, y: number) => Math.abs(y) > radius ? -1 : Math.round(Math.sqrt((radius + .4) ** 2 - y * y));
    for (const [ink, more] of [[LINE, 1], [RED, 0]] as const) for (let y = -r - 1 - more; y <= r + 1 + more; y++) {
      const out = reach(r + 1 + more, y), hole = reach(r - 2 - more, y);
      if (hole < 0) block(sq, c - out, c + y, 2 * out + 1, 1, ink);
      else { block(sq, c - out, c + y, out - hole, 1, ink); block(sq, c + hole + 1, c + y, out - hole, 1, ink); }
    }
  }
  const occupied = (sq: number) => !!position?.board[sq] || actors.some(a => !a.hidden && !a.falls && Math.round(a.x) === cell(sq).x && Math.round(a.y) === cell(sq).y);
  function dots(from: { x: number; y: number }, to: { x: number; y: number }, colour: string, until = 1): void {
    const [ax, ay] = [X0 + (from.x + .5) * T, Y0 + (from.y + .5) * T], [bx, by] = [X0 + (to.x + .5) * T, Y0 + (to.y + .5) * T], long = Math.hypot(bx - ax, by - ay), step = 12 * Z;
    for (let d = step; d < long * until - .35 * T; d += step) { const x = Math.round(ax + (bx - ax) * d / long), y = Math.round(ay + (by - ay) * d / long), s = snap(4); ctx.fillStyle = LINE; ctx.fillRect(x - s / 2 - snap(1), y - s / 2 - snap(1), s + 2 * snap(1), s + 2 * snap(1)); ctx.fillStyle = colour; ctx.fillRect(x - s / 2, y - s / 2, s, s); }
  }
  const inkOf = (ring: PlainRing) => ring.color === PLAIN.enemy ? RED : ring.color === PLAIN.actor ? GOLD : ring.color === PLAIN.move ? LIGHT : ring.color;
  /** Tints, routes and lines lie on the floor. Target shapes lie over the figures while the player chooses, and on the floor while a move plays. */
  function drawMarks(over: boolean): void {
    if (!over) {
      const line = outlineLastMove();
      for (const { square, opacity } of marks.shadows ?? []) { // as strong as on the other boards (plain-marks.ts)
        tint(cell(square), `rgba(242,183,61,${Math.max(.5, opacity * 2.9)})`);
        if (line) border(cell(square), LINE, false);
      }
      for (const square of marks.hits ?? []) hitRing(cell(square));
      for (const state of states()) if (symbols || !COVERS[state.kind]) tint(cell(state.sq), state.kind === 'freeze' ? 'rgba(143,211,244,.6)' : 'rgba(253,243,220,.5)');
      if (selected != null) tint(cell(selected), 'rgba(242,183,61,.6)');
      if (marks.check != null) tint(cell(marks.check), `rgba(194,47,59,${.6 * (marks.checkProgress ?? 1)})`);
      for (const ring of marks.rings) if (ring.role === 'actor' && !ring.shape) { tint(cell(ring.square), ring.dash ? 'rgba(242,183,61,.28)' : 'rgba(242,183,61,.45)'); border(cell(ring.square), inkOf(ring), !!ring.dash); }
    for (const path of marks.paths) for (let i = 1; i < path.squares.length; i++) dots(cell(path.squares[i - 1]), cell(path.squares[i]), path.color === PLAIN.move ? LIGHT : path.color);
    for (const threat of marks.threats ?? []) dots(cell(threat.sq), cell(threat.king), RED, marks.checkProgress ?? 1);
    }
    if (over === busy) return;
    if (marks.check != null) corners(cell(marks.check), RED);
    for (const ring of marks.rings) {
      const at = cell(ring.square), ink = inkOf(ring), full = ring.color === PLAIN.enemy || occupied(ring.square);
      if (ring.role === 'actor' && !ring.shape) continue;
      if (ring.frost) { corners(at, ICE); continue; }
      if (ring.shape === 'dot') { if (full) corners(at, ink); else stone(at, ink, ring.role === 'focus' ? 8 : 6, false); }
      else if (ring.shape === 'special') { if (full) border(at, ink, true); else stone(at, ink, 8, true); }
      else if (ring.shape === 'capture') corners(at, ink);
      else if (ring.shape === 'both') { corners(at, ink); if (!full) stone(at, ink, 8, true); }
      else if (ring.role === 'trail') stone(at, ink, 3, false);
      else if (ring.role === 'state') border(at, ink, true);
      else if (full) corners(at, ink); else stone(at, ink, ring.role === 'focus' ? 7 : 5, false);
    }
    for (const step of marks.steps) {
      const at = cell(step.square), x = Math.floor(U) - 13; block(at, x, 2, 11, 13, LINE); block(at, x + 1, 3, 9, 11, LIGHT);
      (FONT[step.number] ?? FONT[9]).forEach((row, y) => [...row].forEach((on, i) => { if (on === '1') block(at, x + 4 + i, 6 + y, 1, 1, LINE); }));
    }
  }
  /** The position with the marks of showEffect, for the drawing only. */
  function shown(at: Position): Position {
    const by = [at.marks?.[0], at.marks?.[1]] as [NonNullable<Position['marks']>[0], NonNullable<Position['marks']>[1]];
    for (const [sq, { kind, turns }] of effects) if (at.board[sq]) by[kind === 'frozen' ? colorOf(at.board[sq]) ^ 1 : colorOf(at.board[sq])] = { sq, left: turns, ward: kind === 'protected' };
    return effects.size ? { ...at, marks: by } : at;
  }
  const states = () => position ? boardStates(rules, shown(position)) : [];

  // ---- drawing ----------------------------------------------------------------------------------------------------
  const calm = () => reduced || pace === 'off', still = () => pace === 'off' || document.hidden;
  function render(): void {
    cancelAnimationFrame(frame); frame = 0; if (disposed || !art) return; // one drawing for each frame
    floor ??= drawFloor();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.imageSmoothingEnabled = false;
    if (shake.x || shake.y) ctx.setTransform(1, 0, 0, 1, snap(shake.x), snap(shake.y));
    ctx.drawImage(floor, 0, 0);
    drawMarks(false);
    for (const draw of ground) draw(ctx);
    [...actors.map(a => ({ front: !!a.front, y: a.y - (a.falls ? .01 : 0), draw: () => drawActor(a) })), ...props.map(prop => ({ front: !!prop.front, y: prop.y, draw: () => prop.draw(ctx) }))]
      .sort((p, q) => Number(p.front) - Number(q.front) || p.y - q.y).forEach(item => item.draw());
    drawMarks(true);
    for (const spark of sparks) spark(ctx);
  }
  const wake = () => { if (!frame && !ticking && !disposed) frame = requestAnimationFrame(render); };
  // Only the lasting fire still needs the old atlas beat.
  function fireBeat(): void {
    clearInterval(breathTimer);
    if (![...covers.values()].some(list => list.some(c => c.kind === 'firewall'))) return;
    breathTimer = window.setInterval(() => { if (document.hidden || paused || busy || calm() || symbols) return; beat = (beat + 1) % 4; wake(); }, BREATH_MS);
  }
  function rest(code: number, sq: number): Actor { const { x, y } = cell(sq); return { code, x, y, dx: 0, dy: 0, lift: 0, flip: false, look: 'plain', gone: 0, hidden: false }; }
  /** The living figures of this position. With no movement on the board nothing is asked for. */
  const sheets = () => { if (position && !calm()) cast?.ask([...position.board].filter(Boolean).map(nameOf)); };
  const lay = (a: Actor) => { a.look = 'fallen'; a.flip = a.x > 3; a.crouch = true; a.dx = 0; };
  function sync(): void {
    idle?.hush(); resting.clear();
    sparks = []; props = []; ground = []; covers.clear(); gait = {}; if (cache.size > 400) cache.clear(); shake = { x: 0, y: 0 }; actors = actors.filter(a => a.falls === generation && !a.hidden);
    if (!position) return;
    sheets();
    if (art) measure(); // the page may have moved the board
    const held = shields();
    position.board.forEach((code, sq) => { if (code) { const a = rest(code, sq); for (const kind of held.get(sq) ?? []) { if (kind === 'freeze') { a.look = 'ice'; a.crouch = false; } cover(a, kind); } if (fallen?.square === sq && fallen.code === code) lay(a); actors.push(a); } });
    fireBeat();
    wake();
  }

  // ---- power effects: drawn frames `fx-<name>-<frame>` in the sheet --------------------------------------------------
  /** Draw one effect frame. Its pivot column and foot row lie on the point (x, y) of the canvas. The floor of a square is the line at
   *  the figure's feet: what lies, lands or grows there takes `footOf`, never the middle of the square. */
  function fx(name: string, x: number, y: number, gone = 0, flip = false): void {
    const { image, pivot, below } = figure(`fx-${name}`, flip, 'plain', gone); ctx.drawImage(image, x - Math.round(pivot * Z), y - image.height + Math.round(below * Z));
  }
  /** The frame that shows after `ms`: each frame has its own length. The last one stays. */
  const frameAt = (lengths: number[], ms: number) => { let i = 0; while (i < lengths.length - 1 && ms >= lengths[i]) ms -= lengths[i++]; return i; };
  /** What the marks of the shown position put round each figure. */
  const COVERS: Partial<Record<string, Cover>> = { freeze: 'freeze', ward: 'ward', firewall: 'firewall' };
  function shields(): Map<number, Cover[]> { const out = new Map<number, Cover[]>(); for (const { kind, sq } of states()) { const own = COVERS[kind]; if (own) out.set(sq, [...out.get(sq) ?? [], own]); } return out; }
  /** Ice or fire that stands round a figure and goes with it. `grow` builds it and `melt` breaks it, both from 0 to 1. */
  const covers = new Map<Actor, { kind: Cover; grow: number; melt: number }[]>();
  function cover(a: Actor, kind: Cover): { grow: number } {
    const own = { kind, grow: 1, melt: 0 }, foot = () => { const [x, y] = footOf(a.x, a.y); return [x + snap(Math.round(a.dx)), y + snap(Math.round(a.dy))] as const; }, melt = () => Math.max(own.melt, a.gone / 8); covers.set(a, [...covers.get(a) ?? [], own]);
    if (kind !== 'firewall') ground.push(() => { if (!symbols && !a.hidden && own.grow > 0) fx(`freeze-floor-${melt() > .3 ? 5 : Math.floor(own.grow * 4)}`, ...foot(), Math.floor(melt() * 8)); });
    props.push({ get y() { return a.y + .01; }, get front() { return !!a.front; }, draw: () => {
      if (symbols || a.hidden || own.grow <= 0) return; const m = melt(), [x, floor] = foot(), y = floor - snap(a.lift);
      if (kind === 'freeze') { if (m < .3) fx(`freeze-grow-${m ? 5 : 3}`, x, y); else if (m < 1) fx(`freeze-burst-${m < .65 ? 3 : 6}`, x, y - snap(31)); }
      if (kind === 'ward') { if (m < 1) fx(`icewall-${own.grow < 1 ? [0, 1, 2, 2][Math.floor(own.grow * 4)] : m > .5 ? 5 : m ? 4 : 3}`, x, y, m > .7 ? Math.floor((m - .7) / .3 * 8) : 0); }
      // The flames flicker: on the breath while the board rests, faster while something plays.
      if (kind === 'firewall') { if (m < 1) fx(`firewall-${own.grow < 1 ? Math.floor(own.grow * 3) : m ? 5 : 2 + (calm() ? 0 : busy ? Math.floor(tick / 110) + Math.round(a.x) : beat + Math.round(a.x)) % 3}`, x, y, m > .5 ? Math.floor((m - .5) * 16) : 0); }
    } });
    return own;
  }

  // ---- motion -----------------------------------------------------------------------------------------------------
  const rate = () => pace === 'fast' ? .5 : 1;
  /** The time that the running move has shown, and how a power changes its walks. */
  let tick = 0, gait: Dress = {};
  // A skip ends each running motion at once: a hidden page gives no more frames.
  const stops = new Set<() => void>(), endRuns = () => { for (const stop of [...stops]) stop(); };
  /** Run `draw` from 0 to 1. False: the move ended early. */
  /** All the running parts of a move go on together, and the board is drawn one time for each frame. */
  const steps = new Set<(now: number) => void>(); let ticking = false, tickFrame = 0;
  let beastChain: BeastChain | null = null;
  let score: MovementScore | undefined, lastSound = 0;
  function onFrame(now: number): void {
    const playing = score && (paused || score.tick(clamp(now - lastSound, 0, 100) * score.pace / rate(), score.pace / rate()));
    lastSound = now;
    try { for (const step of [...steps]) step(now); if (!disposed) render(); }
    finally { ticking = (steps.size > 0 || !!playing) && !disposed; if (ticking) tickFrame = requestAnimationFrame(onFrame); } // a fault in one drawing does not stop the board
  }
  function run(ms: number, own: number, draw: (t: number, elapsed: number) => void, until?: { end: boolean }): Promise<boolean> {
    if (own !== generation || disposed) return Promise.resolve(false); // the move was skipped
    return new Promise(resolve => {
      let last = performance.now(), elapsed = 0;
      const end = (ok: boolean) => { stops.delete(stop); steps.delete(step); resolve(ok); }, stop = () => end(false); stops.add(stop);
      const step = (now: number) => {
        if (own !== generation || disposed) { stop(); return; }
        if (until?.end) { end(true); return; }
        if (!paused) { elapsed += Math.min(now - last, 100) / rate(); tick = now; } // the speed can change during a move
        last = now; try { draw(clamp(elapsed / ms), elapsed); } finally { if (elapsed >= ms) end(true); }
      };
      steps.add(step); if (!ticking) { ticking = true; cancelAnimationFrame(frame); frame = 0; tickFrame = requestAnimationFrame(onFrame); }
    });
  }
  // ---- the living figures: each movement has its own player, and the time of the move stays the one of today ----------
  const alive = (a: Actor) => cast && !symbols && !calm() ? cast.player(nameOf(a.code)) : undefined;
  /** Show a player's movement for as long as it is this figure's own. */
  function live(a: Actor, player: CastPlayer, ms: number, own: number, more: (elapsed: number) => void = () => {}): Promise<boolean> {
    let last = 0; a.player = player; a.pose = player.pose();
    return run(ms, own, (_t, elapsed) => { if (a.player !== player) return; player.update(elapsed - last); last = elapsed; const count = player.contacts; if (count && !score?.owns && !frames.tread(nameOf(a.code), count)) sounds.footfall(nameOf(a.code)); more(elapsed); a.pose = player.busy ? player.pose() : undefined; });
  }
  /** What is left of a movement plays beside the move. */
  const settle = (a: Actor, player: CastPlayer, own: number) => { player.settle(); if (player.busy) void live(a, player, 1500, own); else a.pose = undefined; };
  /** A taken figure falls in his own drawing. The move does not wait for his end. */
  function drop(a: Actor, player: CastPlayer, own: number, dirX = 0): void {
    const way = player.push('fall'); if (dirX && way) face(a, Math.sign(dirX) * way);
    a.falls = own; a.look = 'plain'; a.dx = a.dy = 0; void live(a, player, 1000, own, () => { if (!player.falling) a.hidden = true; });
  }
  const runs = new RookRuns(), frames = new FrameSounds();
  /** Travel between two points in hops: one low hop for each square, or one high leap. */
  function travel(a: Actor, to: { x: number; y: number }, own: number, leap: boolean, fast = 1, act?: string, quiet?: Move): Promise<boolean> {
    const from = { x: a.x, y: a.y }, far = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)); if (far < .01) return Promise.resolve(true);
    if (Math.abs(to.x - from.x) > .05) face(a, to.x - from.x);
    const hops = leap ? 1 : Math.max(1, Math.round(far)); a.front = leap;
    // A painted walk brings its own time and its own height.
    const player = far > .3 ? alive(a) : undefined, running = !!quiet && runs.choose(a.code, quiet, player);
    if (running && !calm() && options.armourSounds !== false) frames.beginRun();
    const painted = act ? undefined : player?.paces(Math.max(1, Math.round(far)), running), ms = (painted ?? (leap ? 300 + 40 * far : 130 + 95 * far)) * fast * (gait.fast ?? 1), ground = !!painted || !leap || Math.round(far) <= 1, long = painted ? ms : Math.min(ms, 620); a.player = player; a.pose = undefined;
    if (score?.power?.startsWith('haste') || score?.power === 'mercy') score.stride?.(long);
    let last = 0; if (act && player?.act(act, long)) return run(long, own, (t, elapsed) => { player.update(elapsed - last); last = elapsed; const u = ease(t); a.x = from.x + (to.x - from.x) * u; a.y = from.y + (to.y - from.y) * u; a.pose = t < 1 ? player.pose() : undefined; a.lift = Math.round(12 * Math.sin(Math.PI * u)); if (t === 1) { a.lift = 0; a.front = false; } });
    const moving = run(calm() ? 160 : long, own, t => {
      const along = player?.walk(t, ground ? Math.max(1, Math.round(far)) : 1, long, ground, false, Math.abs(to.x - from.x) < .1, running);
      if (typeOf(a.code) === K) frames.kingStride(t, long);
      const contacts = player?.contacts;
      if (contacts && !score?.owns && !frames.tread(nameOf(a.code), contacts) && !(running && !calm() && options.armourSounds !== false && frames.footfall())) sounds.footfall(nameOf(a.code));
      if (along !== undefined) {
        a.x = from.x + (to.x - from.x) * along; a.y = from.y + (to.y - from.y) * along; a.lift = ground ? 0 : Math.round(24 * 4 * along * (1 - along)); a.crouch = undefined; a.pose = player!.pose();
        if (t === 1) { a.lift = 0; a.front = false; if (!running) settle(a, player!, own); } return;
      }
      const u = leap ? ease(t) : t < 1 ? clamp(t * 1.04) : 1; a.x = from.x + (to.x - from.x) * u; a.y = from.y + (to.y - from.y) * u;
      const hop = Math.abs(Math.sin(Math.PI * u * hops)); a.lift = calm() ? 0 : Math.round(hop * (leap ? 24 : gait.fast && gait.fast < .7 ? 2 : 5)); a.crouch = !calm() && hop < .3;
      if (t === 1) { a.lift = 0; a.front = false; }
    });
    if (!running || !player) return moving;
    return moving.then(ok => ok && player.settlingMs ? live(a, player, player.settlingMs, own) : ok);
  }
  function star(x: number, y: number, r: number, colour: string): void {
    const p = (dx: number, dy: number, w: number, h: number) => { ctx.fillStyle = colour; ctx.fillRect(x + snap(dx), y + snap(dy), snap(w), snap(h)); };
    p(-r, 0, 2 * r + 1, 1); p(0, -r, 1, 2 * r + 1); const m = Math.floor(r / 2); p(-m, -1, 2 * m + 1, 3); p(-1, -m, 3, 2 * m + 1); for (let i = 1; i <= m; i++) for (const a of [-1, 1]) for (const b of [-1, 1]) p(a * i, b * i, 1, 1);
  }
  const bodyPoint = (a: Actor, up: number) => { const [x, y] = footOf(a.x, a.y); return [x + snap(Math.round(a.dx)), y - snap(up)] as const; };
  /** Dust at the feet after a landing: four blocks move apart. */
  function dust(a: Actor, own: number): void {
    const [x, y] = bodyPoint(a, 0); let t = 0;
    const spark: Spark = () => { if (t >= 1) return; for (const [side, up] of [[-1, 0], [1, 0], [-1, 4], [1, 4]]) { const s = snap(t < .5 ? 3 : 2); ctx.fillStyle = '#efe4c8'; ctx.fillRect(x + side * snap(12 + Math.round(10 * t)) - s / 2, y - snap(up + Math.round(4 * t)) - s, s, s); } };
    sparks.push(spark); void run(220, own, v => { t = v; }).then(() => { sparks = sparks.filter(s => s !== spark); });
  }
  /** The contact: hold, flash, a small push, then the figure breaks into its pixels. */
  async function fell(victim: Actor, dir: { x: number; y: number }, own: number, up: number, shine: boolean): Promise<boolean> {
    const [x, y] = bodyPoint(victim, up); let r = 9; const spark: Spark = () => { star(x, y, r, GOLD); star(x, y, Math.max(1, r - 4), LIGHT); };
    const player = alive(victim);
    if (player?.fall(1.2)) {
      if (shine && !player.lit) sparks.push(spark); drop(victim, player, own, dir.x); // the light of the blow can be in his drawings
      const ok = await run(90, own, t => { r = t < .5 ? 9 : 6; }); sparks = sparks.filter(s => s !== spark); return ok && run(110, own, () => {});
    }
    if (shine) sparks.push(spark); victim.look = 'white';
    if (!await run(90, own, t => { r = t < .5 ? 9 : 6; victim.dx = Math.round(dir.x * 5 * t); victim.dy = Math.round(dir.y * 3 * t); })) return false;
    sparks = sparks.filter(s => s !== spark); victim.look = 'plain'; victim.crouch = true;
    void run(300, own, t => { victim.gone = Math.floor(t * 8); victim.dx = Math.round(dir.x * (5 + 4 * t)); victim.dy = Math.round(dir.y * 4 - 3 * t); if (t === 1) victim.hidden = true; });
    return run(110, own, () => {});
  }
  function contact(sq: number, victim: Actor, cue: ReturnType<typeof sounds.move> | null): void {
    hooks?.onCaptureVictim?.(sq, nameOf(victim.code), armyOf(victim.code), heightOf(victim.code) / SQUARE * 112, element.getBoundingClientRect(), () => false);
    score?.strike();
    cue?.contact(hooks?.onCaptureContact?.(sq, !calm(), !!score?.owns) === true);
  }
  /** A living blow: who strikes, where the other one stands (none: a shot), from which side, and which capture of the move it is. */
  interface Blow { player: CastPlayer; to?: { x: number; y: number }; side: number; turn: number; push?: boolean }
  const blowOf = (a: Actor, to: { x: number; y: number } | undefined, side: number, turn = 0, push = false): Blow | undefined => { const player = alive(a); if (!player?.strike(1, 1, turn, !to, push)) return; player.cancel(); return { player, to, side, turn, push }; };
  /** Play a figure's drawn attack. `hit` runs on the contact frame. */
  async function swing(a: Actor, key: string, own: number, hit: () => void, behind = false, blow?: Blow): Promise<boolean> {
    const plan = ATTACKS[key], army = armyOf(a.code), total = plan.ms.reduce((sum, ms) => sum + ms, 0); let struck = false; a.front = !behind;
    if (blow) { // his own drawing goes from one square beside the other one to the hit, and then onto the square
      const { player, to, side } = blow, from = { x: a.x, y: a.y }, lead = plan.ms.slice(0, plan.hit).reduce((sum, ms) => sum + ms, 0);
      player.strike(lead, total - lead, blow.turn, !to, blow.push);
      const reach = to && { x: to.x - side * (player.reach ?? SQUARE) / SQUARE, y: to.y };
      // What his blow does to the other one: thorns, fire, ice. It stays where that one stood.
      let effect: number | undefined; const spark: Spark = () => { if (effect === undefined) return; const { image, pivot, below } = figure(`cast:${nameOf(a.code)}:${army}:${effect}`, side < 0, 'plain', 0), [x, y] = footOf(to!.x, to!.y); ctx.drawImage(image, x - Math.round(pivot * Z), y - image.height + Math.round(below * Z)); };
      if (to && !blow.push) sparks.push(spark);
      const done = await live(a, player, total, own, ms => {
        effect = player.burst(ms - lead);
        if (ms >= lead && !struck) { struck = true; player.contact(); hit(); }
        const pose = player.pose(); if (!to || !reach || !pose) return;
        const near = { x: from.x + (reach.x - from.x) * pose.near, y: from.y + (reach.y - from.y) * pose.near }; a.x = near.x + (to.x - near.x) * pose.on; a.y = near.y + (to.y - near.y) * pose.on;
      });
      sparks = sparks.filter(s => s !== spark); a.front = false; if (done) { if (to) { a.x = to.x; a.y = to.y; } settle(a, player, own); } return done;
    }
    const ok = await run(total, own, (_t, ms) => {
      let i = 0, left = ms; while (i < plan.ms.length - 1 && left >= plan.ms[i]) left -= plan.ms[i++];
      a.frame = `${key}-attack-${army}-${i}`; if (i >= plan.hit - 1) a.front = true; if (i >= plan.hit && !struck) { struck = true; hit(); }
    });
    a.frame = undefined; a.front = false; return ok;
  }
  /** What flies from the figure to a far victim: the Archer's golden arrow or the Shadow King's dark touch. */
  async function fly(a: Actor, victim: Actor, plan: Attack, side: number, own: number): Promise<boolean> {
    const [fx, fy] = bodyPoint(a, 0), [bx, by] = bodyPoint(victim, plan.shot === 'shadow' ? 22 : 28), ax = fx + side * snap(plan.tip![0]), ay = fy - snap(plan.tip![1]), long = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / long, uy = (by - ay) / long; let d = 0;
    const dot = (x: number, y: number, size: number, colour: string) => { const s = snap(size); ctx.fillStyle = colour; ctx.fillRect(ax + snap(Math.round((x - ax) / Z)) - Math.floor(s / 2), ay + snap(Math.round((y - ay) / Z)) - Math.floor(s / 2), s, s); };
    const arrow: Spark = () => {
      for (let i = 30; i < 62; i += 5) if (d > i * Z) { const wave = Math.round(2 * Math.sin(i + d / Z / 6)); dot(ax + ux * (d - i * Z) - uy * wave * Z, ay + uy * (d - i * Z) + ux * wave * Z, i < 44 ? 2 : 1, i < 44 ? '#fff3a6' : '#d08224'); }
      for (const more of [1, 0]) for (let i = 26; i >= 0; i--) {
        const size = (i < 1 ? 1 : i < 3 ? 3 : i < 6 ? 5 : i > 25 ? 3 : i > 20 ? 5 : 1) + 2 * more; dot(ax + ux * (d - i * Z), ay + uy * (d - i * Z), size, more ? '#84481e' : i < 3 ? '#fffdf0' : i < 6 ? '#fff3a6' : i > 20 ? (i % 2 ? '#d08224' : '#fff3a6') : '#fac43e');
      }
    };
    // Death Touch: the drawn smoke runs over the board, a burst in front and torn pieces that stay behind it.
    const smoke = (name: number, at: number) => { const [sx, sy, w, h] = FRAMES[`fx-shadow-${name}`]; ctx.save(); ctx.translate(ax + snap(Math.round(ux * at / Z)), ay + snap(Math.round(uy * at / Z))); ctx.scale(side * Z, Z); ctx.drawImage(art!, sx, sy, w, h, -Math.floor(w / 2), -Math.floor(h / 2), w, h); ctx.restore(); };
    const shadow: Spark = () => { const first = Math.min(long * .4, 30 * Z); for (let at = first; at < d - 10 * Z; at += 20 * Z) smoke(d - at > 46 * Z ? 5 : 4, at); if (d > first) smoke(1, d); };
    const spark = plan.shot === 'shadow' ? shadow : arrow; sparks.push(spark); const ok = await run((plan.shot === 'shadow' ? 150 : 90) + 35 * long / T, own, t => { d = long * t; }); sparks = sparks.filter(s => s !== spark); return ok;
  }
  /** A drawn burst on a figure: the effect's frames 2 to 5, turned to the side of the blow. */
  async function burst(name: string, victim: Actor, side: number, own: number): Promise<void> {
    const [x, y] = bodyPoint(victim, 30); let i = 2;
    const spark: Spark = () => { const [sx, sy, w, h] = FRAMES[`fx-${name}-${i}`]; ctx.save(); ctx.translate(x, y); ctx.scale(side * Z, Z); ctx.drawImage(art!, sx, sy, w, h, -Math.floor(w / 2), -Math.floor(h / 2), w, h); ctx.restore(); };
    sparks.push(spark); await run(300, own, t => { i = Math.min(5, 2 + Math.floor(t * 4)); }); sparks = sparks.filter(s => s !== spark);
  }
  /** The drawn attacks go sideways. The figure stands beside its victim, on the side it comes from; on a file, on the free side. */
  function stand(a: Actor, target: Actor, reach: number): { x: number; y: number; side: number } {
    const dx = target.x - a.x, dy = target.y - a.y, far = reach / SQUARE, taken = (side: number) => actors.some(o => o !== a && o !== target && !o.hidden && !o.falls && Math.abs(o.x - (target.x - side * far)) < .5 && Math.abs(o.y - target.y) < .5), inside = (side: number) => target.x - side * far > -.2 && target.x - side * far < 7.2;
    const sides = Math.abs(dx) > .05 ? [Math.sign(dx), -Math.sign(dx)] : a.flip !== looksLeft(a.code) ? [-1, 1] : [1, -1], side = Math.abs(dx) > .05 ? (inside(sides[0]) ? sides[0] : sides[1]) : sides.find(s => inside(s) && !taken(s)) ?? sides.find(inside) ?? 1;
    // Another figure stands there: keep a little lower or higher, on the way he came, so both stay readable.
    return { x: target.x - side * far, y: target.y - (taken(side) ? .3 * Math.sign(dy) : 0), side };
  }
  async function strike(a: Actor, target: Actor, sq: number, own: number, cue: ReturnType<typeof sounds.move>, ranged: boolean, jump: boolean, turn = 0): Promise<boolean> {
    if (calm()) { contact(sq, target, cue); target.hidden = true; return true; }
    const hit = () => { contact(sq, target, cue); hooks?.hold?.(45); }, name = nameOf(a.code), key = ranged && ATTACKS[`${name}-cast`] ? `${name}-cast` : name, drawn = ATTACKS[key], plan = symbols ? undefined : drawn;
    const lead = plan?.ms.slice(0, plan.hit).reduce((n, ms) => n + ms, 0) ?? 0;
    let fall: Promise<boolean> = Promise.resolve(true);
    if (ranged && drawn?.shot) {
      const dx = target.x - a.x, dy = target.y - a.y, long = Math.hypot(dx, dy) || 1, side = Math.abs(dx) > .05 ? Math.sign(dx) : a.x > 6.5 ? -1 : a.x < .5 ? 1 : a.flip !== looksLeft(a.code) ? -1 : 1; face(a, side);
      score?.swing(nameOf(target.code), lead + 90 + 35 * long, turn);
      const shot = async () => { if (!await fly(a, target, plan ?? { ...drawn, tip: [0, 34] }, side, own)) return false; hit(); if (drawn.shot === 'shadow') void burst('shadow', target, side, own); return fell(target, { x: dx / long, y: dy / long }, own, 28, drawn.shot !== 'shadow'); };
      if (!plan) return await run(140, own, t => { a.dx = -Math.round(dx / long * 3 * t); a.dy = -Math.round(dy / long * 3 * t); }) && (a.dx = a.dy = 0, true) && shot(); // symbols: a short pull back, then the same shot
      if (!await swing(a, key, own, () => { fall = shot(); }, false, key.endsWith('-cast') ? undefined : blowOf(a, undefined, side))) return false;
      return fall;
    }
    if (plan) {
      const own_ = blowOf(a, target, 1, turn), spot = stand(a, target, own_ ? SQUARE : plan.reach); if (own_) own_.side = spot.side;
      if (!await (gait.leap && gait.carry ? gait.carry(a, spot) : travel(a, spot, own, jump))) return false; if (jump) dust(a, own); face(a, spot.side);
      score?.swing(nameOf(target.code), lead, turn);
      if (!await swing(a, key, own, () => { hit(); fall = fell(target, { x: spot.side, y: 0 }, own, plan.up, plan.star); }, false, own_)) return false;
      return fall;
    }
    // No drawn attack (symbols): a short lunge.
    const from = { x: a.x, y: a.y }, dx = target.x - from.x, dy = target.y - from.y, long = Math.hypot(dx, dy) || 1, dir = { x: dx / long, y: dy / long };
    if (!await travel(a, { x: target.x - dir.x * .8, y: target.y - dir.y * .8 }, own, jump)) return false; a.front = true;
    if (!await run(130, own, t => { a.dx = -Math.round(dir.x * 7 * ease(t)); a.dy = -Math.round(dir.y * 5 * ease(t)); })) return false;
    if (!await run(70, own, t => { a.dx = Math.round(dir.x * (-7 + 27 * t)); a.dy = Math.round(dir.y * (-5 + 21 * t)); })) return false;
    hit(); const ok = await fell(target, dir, own, 30, true);
    a.front = false; return ok && run(80, own, t => { a.dx = Math.round(dir.x * 20 * (1 - t)); a.dy = Math.round(dir.y * 16 * (1 - t)); });
  }
  /** Freeze: the cold gathers on the square, bursts, and the crystals that stay grow up round the figure. */
  async function freeze(a: Actor, sq: { x: number; y: number }, own: number): Promise<void> {
    const HIT = 280; let foot = footOf(sq.x, sq.y), up = foot[1] - snap(31), ms = 0; // placed again for each frame: the board can change its size
    ground.push(() => { if (ms > 40) fx(`freeze-floor-${ms < HIT ? frameAt([90, 90, 90], ms - 40) : 3 + frameAt([90, 90], ms - HIT)}`, ...foot); });
    props.push({ y: sq.y + .01, draw: () => { if (ms >= HIT + 40) fx(`freeze-grow-${[0, 1, 2, 3, 4, 3][frameAt([45, 45, 60, 190, 110, 1], ms - HIT - 40)]}`, ...foot); } });
    sparks.push(() => {
      if (ms < HIT) for (let i = 0; i < 14; i++) { // hard grains of ice draw in to the body
        const k = clamp((ms - i % 5 * 22) / (HIT - 88)); if (k <= 0 || k >= 1) continue;
        const turn = i * 2.4 + 1.7 * k, far = 50 * (1 - k * k) + 4, s = i % 3 ? 3 : 4, x = foot[0] + snap(Math.round(Math.cos(turn) * far)), y = Math.min(up + snap(Math.round(Math.sin(turn) * far * .8)), foot[1] - snap(s));
        ctx.fillStyle = '#15304a'; ctx.fillRect(x - snap(1), y - snap(1), snap(s + 2), snap(s + 2)); ctx.fillStyle = i % 2 ? '#c4fff6' : '#44d8e0'; ctx.fillRect(x, y, snap(s), snap(s));
      }
      const i = ms < HIT - 60 ? -1 : frameAt([60, 45, 85, 65, 65, 75, 75, 1], ms - HIT + 60); if (i >= 0 && i < 7) fx(`freeze-burst-${i}`, foot[0], up);
    });
    await run(1000, own, (_t, now) => { ms = now; foot = footOf(sq.x, sq.y); up = foot[1] - snap(31); a.look = ms < HIT ? 'plain' : ms < HIT + 60 ? 'white' : 'ice'; a.crouch = ms > HIT - 120 && ms < HIT; a.dx = ms > HIT - 120 && ms < HIT ? Math.floor(ms / 30) % 2 : 0; if (ms >= HIT) a.crouch = false; });
  }
  /** Burn: the figure throws a ball of fire, a pillar takes the victim, and the figure walks to the burnt square. */
  async function burn(a: Actor, victim: Actor | undefined, move: Move, own: number, cue: ReturnType<typeof sounds.move>): Promise<void> {
    if (!victim) return;
    const end = cell(move.to), dx = end.x - a.x, dy = end.y - a.y, long = Math.hypot(dx, dy) || 1, dir = { x: dx / long, y: dy / long }, GATHER = 230, FLY = 170 + 38 * long, HIT = GATHER + FLY;
    if (Math.abs(dx) > .05) face(a, dx);
    const start = { ...a }; let sx = 0, sy = 0, foot0 = 0, foot1 = 0, tx = 0, ty = 0, ms = 0, struck = false;
    const place = () => { const [ax, ay] = bodyPoint(start, 34); sx = ax + snap(Math.round(dir.x * 24)); sy = ay + snap(Math.round(dir.y * 14)); [foot0, foot1] = footOf(end.x, end.y); tx = foot0; ty = foot1 - snap(14); }; place();
    const ballAt = (k: number) => { const u = clamp(k) ** 1.5; return [sx + snap(Math.round((tx - sx) * u / Z)), sy + snap(Math.round(((ty - sy) * u) / Z - Math.sin(Math.PI * clamp(k)) * 16))] as const; };
    ground.push(() => { if (ms >= HIT) fx(`burn-scorch-${frameAt([50, 60, 260, 190, 200, 1], ms - HIT)}`, foot0, foot1, clamp(Math.floor((ms - HIT - 620) / 35), 0, 8)); });
    const flight: Spark = () => {
      if (ms < GATHER) {
        for (let i = 0; i < 9; i++) { const k = clamp((ms - i % 4 * 30) / (GATHER - 90)); if (k <= 0 || k >= 1) continue; const turn = i * 2.4 + 2 * k, far = 30 * (1 - k) + 4; ctx.fillStyle = i % 2 ? '#ffa42c' : '#e2521e'; ctx.fillRect(sx + snap(Math.round(Math.cos(turn) * far)), sy + snap(Math.round(Math.sin(turn) * far)), snap(3), snap(3)); }
        if (ms > 60) fx(`burn-ball-${ms < 110 ? 5 : ms < 170 ? 4 : Math.floor(ms / 50) % 4}`, sx, sy); return;
      }
      if (ms >= HIT) return;
      const k = (ms - GATHER) / FLY; for (const [late, frame] of [[.42, 5], [.24, 4]]) if (k > late) fx(`burn-ball-${frame}`, ...ballAt(k - late)); fx(`burn-ball-${Math.floor(ms / 50) % 4}`, ...ballAt(k));
    };
    sparks.push(flight);
    props.push({ y: end.y + .02, draw: () => { if (ms < HIT) return; const i = frameAt([40, 45, 65, 65, 65, 65, 65, 60, 70, 80, 1], ms - HIT); if (i < 10) fx(`burn-column-${[0, 1, 2, 3, 4, 2, 3, 5, 6, 7][i]}`, foot0, foot1); } });
    let walk: Promise<boolean> | undefined;
    await run(HIT + 900, own, (_t, now) => {
      ms = now; place();
      a.crouch = ms < GATHER ? true : undefined; const kick = ms < GATHER ? -4 * ease(ms / GATHER) : 6 * (1 - clamp((ms - GATHER) / 160)); if (!walk) { a.dx = Math.round(dir.x * kick); a.dy = Math.round(dir.y * kick * .7); }
      if (ms >= HIT && !struck) { struck = true; contact(move.captures[0], victim, cue); hooks?.hold?.(45); }
      if (struck) { const past = ms - HIT; victim.look = past < 70 ? 'white' : 'char'; victim.dx = past < 60 ? Math.round(dir.x * 3) : Math.floor(past / 40) % 2; victim.crouch = true; victim.gone = clamp(Math.floor((past - 150) / 30), 0, 8); if (past > 390) victim.hidden = true; const roar = past < 260 ? Math.floor(past / 40) % 2 ? 1 : -1 : 0; shake = { x: roar, y: 0 }; }
      if (ms >= HIT + 440 && !walk) { a.dx = a.dy = 0; a.crouch = undefined; walk = travel(a, end, own, false); }
    });
    if (walk) await walk;
  }
  /** Earth Quake: the floor breaks from the centre, stones fly up, and each pushed figure hops one square out. */
  async function quake(move: Move, centre: Actor | undefined, own: number, cue: ReturnType<typeof sounds.move>): Promise<void> {
    const HIT = 230, sq = cell(move.from), thrown = move.pushes!.map(push => { const c = cell(push.from); return { a: actors.find(o => !o.hidden && o.x === c.x && o.y === c.y), from: c, to: cell(push.to) }; }); let [cx, cy] = footOf(sq.x, sq.y), ms = 0, struck = false;
    ground.push(() => { // the cracks stop at the edge of the board, and close again
      const i = ms < HIT ? frameAt([130, 100], ms) : 2 + frameAt([50, 330, 1], ms - HIT), gone = clamp(Math.floor((ms - HIT - 560) / 35), 0, 8);
      if (gone < 8) { ctx.save(); ctx.beginPath(); ctx.rect(edge(X0, 0), edge(Y0, 0), edge(X0, 8) - edge(X0, 0), edge(Y0, 8) - edge(Y0, 0)); ctx.clip(); fx(`quake-crack-${i}`, cx, cy, gone); ctx.restore(); }
    });
    props.push({ y: sq.y - .01, draw: () => { const i = frameAt([35, 45, 120, 80, 80, 90, 1], ms - HIT); if (ms >= HIT && i < 6) fx(`quake-burst-${i}`, cx, cy); } });
    thrown.forEach(({ from, to }, n) => { for (const [at, when] of [[from, HIT + 10 + n * 53 % 70], [to, HIT + 320 + n * 37 % 60]] as const) props.push({ y: at.y + .02, draw: () => { const i = frameAt([40, 50, 60, 60, 70, 70, 1], ms - when); if (ms >= when && i < 6) fx(`quake-dust-${i}`, ...footOf(at.x, at.y), 0, n % 2 > 0); } }); });
    // Rocks fly out of the break in high arcs, bounce one time and break up. Those that go away from the player pass behind the figure in the centre.
    const rocks = Array.from({ length: 9 }, (_, i) => { const turn = i * 2.4 + .5, far = 52 + i * 31 % 47; return { i, x: Math.cos(turn) * far, y: Math.sin(turn) * far * .2, high: 46 + i * 17 % 34, life: 400 + i * 29 % 90 }; }).sort((a, b) => a.y - b.y);
    const fling = (back: boolean) => { for (const { i, x, y, high, life } of rocks) {
      if (y < 0 !== back) continue;
      const u = (ms - HIT - 20) / life; if (u <= 0 || u >= 1.5) continue;
      const out = Math.min(u, 1) * .9 + (u > 1 ? (u - 1) * .2 : 0), up = u < 1 ? high * 4 * u * (1 - u) : u < 1.3 ? 6 * 4 * (u - 1) / .3 * (1 - (u - 1) / .3) : 0;
      fx(`quake-rock-${i}`, cx + snap(Math.round(x * out)), cy + snap(Math.round(y * out - up - 3)), u > 1.2 ? Math.floor((u - 1.2) / .3 * 8) : 0, i % 2 > 0);
    } };
    props.push({ y: sq.y - .005, draw: () => fling(true) }); sparks.push(() => fling(false));
    await run(1080, own, (_t, now) => {
      ms = now; [cx, cy] = footOf(sq.x, sq.y); const past = ms - HIT, force = past < 0 ? (ms > 60 ? 1 : 0) : past < 90 ? 3 : past < 200 ? 2 : past < 340 ? 1 : 0, turn = Math.floor(ms / 35) % 4;
      shake = { x: [force, -force, 0, force][turn], y: [0, force, -force, -force][turn] };
      if (past >= 0 && !struck) { struck = true; cue.contact(); hooks?.hold?.(45); }
      const u = clamp(past / 330), hop = (n: number, height: number) => Math.round(height * Math.abs(Math.sin(Math.PI * u * n)) * (1 - u) ** .8);
      for (const { a, from, to } of thrown) if (a) { a.x = from.x + (to.x - from.x) * ease(u); a.y = from.y + (to.y - from.y) * ease(u); a.lift = past > 0 ? hop(2, 20) : 0; a.crouch = past < 0 ? ms > 90 : u < 1 ? a.lift < 4 : past < 420 ? true : undefined; if (u === 1) { a.x = to.x; a.y = to.y; } }
      if (centre) { centre.lift = past > 0 ? hop(2, 9) : 0; centre.crouch = ms > 90 && past < 380 ? centre.lift < 3 : undefined; }
    });
    shake = { x: 0, y: 0 };
  }
  /** A figure that removes itself: a flash, then it rises and breaks into its pixels. */
  async function leave(a: Actor, own: number): Promise<void> {
    const player = alive(a); if (player?.fall(1, 700)) { drop(a, player, own); await run(420, own, () => {}); return; }
    await run(420, own, t => { a.look = t < .2 ? 'white' : 'plain'; a.gone = Math.floor(t * 8); a.dy = -Math.round(6 * t); }); a.hidden = true;
  }
  // ---- the card and king powers -----------------------------------------------------------------------------------
  /** The powers of one move. After a skip its scene can still run to its next pause, but it puts nothing more on the board. */
  const powersOf = (own: number, cue: ReturnType<typeof sounds.move>) => { const live = () => own === generation && !disposed; return pixelPowers({
    rules: () => rules, actors: () => live() ? actors : [], add: a => { if (live()) actors.push(a); }, rest, cell, footOf, snap, tall: heightOf, frameAt, fx, run, travel, dust, face,
    cover: (a, kind) => live() ? cover(a, kind) : { grow: 0 },
    ground: draw => { if (live()) ground.push(draw); }, prop: prop => { if (live()) props.push(prop); }, spark: draw => { if (live()) sparks.push(draw); }, shake: (x, y) => { if (live()) shake = { x, y }; },
    ghost: (a, more) => drawActor({ ...a, ...more }), block: (x, y, size, colour) => { const n = snap(size); ctx.fillStyle = colour; ctx.fillRect(x - Math.floor(n / 2), y - Math.floor(n / 2), n, n); },
    contact: (sq, victim) => contact(sq, victim, cue), hold: ms => { hooks?.hold?.(ms); }, sound: () => { if (live()) cue.contact(); },
  }); };
  async function act(move: Move, before: Position, after: Position, own: number, cue: ReturnType<typeof sounds.move>): Promise<void> {
    const at = (sq: number) => actors.find(a => { const c = cell(sq); return !a.hidden && !a.falls && a.x === c.x && a.y === c.y; });
    const me = at(move.from), chain = nextBeastChain(beastChain, before, move);
    beastChain = chain.chain;
    cue.start();
    if (covers.size && !calm() && !still()) { // a figure whose ice or fire ends with this move comes free while the move plays
      const held = shields(), goes = (sq: number) => { const step = [...move.pushes ?? [], ...(move.shove ? [move.shove] : []), ...(move.castle ? [move.castle] : []), ...(move.swap ? [{ from: move.to, to: move.from }] : [])].find(s => s.from === sq); return step ? step.to : sq === move.from ? move.to : sq; };
      before.board.forEach((code, sq) => { const a = code ? at(sq) : undefined; if (!a || move.captures.includes(sq)) return; for (const own_ of covers.get(a) ?? []) if (!(held.get(goes(sq)) ?? []).includes(own_.kind)) void run(300, own, t => { own_.melt = t; if (own_.kind === 'freeze' && t > .3 && a.look === 'ice') a.look = 'plain'; }); });
    }
    if (move.pass) return;
    if (calm()) score?.result(chain.combo);
    if (still()) { // no frames: the play screen still hears each capture, as with the other boards
      let handled = false; move.captures.forEach((sq, i) => { handled = hooks?.onCaptureContact?.(sq, false, !!score?.owns || i > 0) === true || handled; });
      if (handled) cue.contact(true);
      return;
    }
    if (!calm() && !symbols) {
      const powers = powersOf(own, cue), power = powers.nameOf(before, move);
      if (move.power && move.power !== 'giftring' && move.power !== 'crashlanding' && !move.via && !score?.power) sounds.kingElement(kingOf(before.turn));
      if (power?.mirror) { await powers.mirror(move, before, own); if (own !== generation) return; }
      score?.cast(true, Math.hypot((move.from & 7) - (move.to & 7), (move.from >> 3) - (move.to >> 3)));
      if (move.power === 'crashlanding' && me) {
        const heard = frames.crash(CRASH_HIT * rate());
        const pair = landingPair(before.board, move.to, before.turn);
        const from = cell(move.from), to = cell(move.to);
        const neighbours = (pair ?? []).map(at).filter((a): a is Actor => !!a);
        const nearby = actors.filter(a => a !== me && !a.hidden && !a.falls)
          .map(a => ({ a, distance: Math.max(Math.abs(a.x - to.x), Math.abs(a.y - to.y)) }));
        let ms = 0, hit = false;
        const brackets: Spark = () => {
          const [cx, cy] = footOf(to.x, to.y), past = ms - CRASH_HIT;
          if (ms < 270) tint(from, 'rgba(242,183,61,.4)');
          if (ms >= 270 && past < 0) tint(to, 'rgba(242,183,61,.4)');
          if (ms >= 530 && past < 0) {
            const width = snap(6 + 22 * clamp((ms - 470) / 480));
            ctx.fillStyle = 'rgba(32,25,50,.4)';
            ctx.fillRect(cx - width, cy - snap(4), width * 2, snap(5));
          }
          if (past >= 0) {
            const frame = Math.min(4, 2 + Math.floor(past / 80));
            const gone = clamp(Math.floor((past - 390) / 30), 0, 8);
            if (gone < 8) {
              ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, 8 * T, 8 * T); ctx.clip();
              fx('quake-crack-' + frame, cx, cy, gone);
              ctx.restore();
            }
          }
          if (!crashPose(ms).mark) return;
          ctx.fillStyle = '#ffc25b';
          for (const a of neighbours) {
            const [x, foot] = footOf(a.x, a.y), y = foot - snap(FOOT * SQUARE) + T / 2;
            for (const i of [-1, 1]) for (const j of [-1, 1]) {
              const l = x + i * (T / 2 - snap(3)), t = y + j * (T / 2 - snap(3));
              ctx.fillRect(l, t, -i * snap(13), -j * snap(2));
              ctx.fillRect(l, t, -i * snap(2), -j * snap(13));
            }
          }
        };
        const trail: Spark = () => {
          const [x, y] = footOf(to.x, to.y), age = ms - CRASH_HIT;
          if (ms > 270 && age < 0) {
            const [cx, cy] = bodyPoint(me, me.lift);
            for (const i of [-2, -1, 0, 1, 2]) {
              ctx.fillStyle = i ? '#bea7ed' : '#fff6fb';
              ctx.fillRect(cx + snap(i * 6), cy, snap(1), snap((ms < 530 ? 1 : -1) * (86 - 13 * Math.abs(i))));
            }
          }
          if (age < 0 || age > 400) return;
          const u = age / 400;
          for (const i of [-1, 1]) for (let n = 0; n < 8; n++) {
            ctx.fillStyle = n % 2 ? '#9a92b9' : '#eee4ff';
            ctx.fillRect(x + i * snap(9 + u * (23 + 5 * n)), y - snap(4 * u * (1 - u) * (8 + 7 * (n % 4))), snap(3 - u), snap(3 - u));
          }
        };
        ground.push(brackets);
        sparks.push(trail);
        await run(CRASH_END, own, (_k, elapsed) => {
          ms = elapsed;
          const pose = crashPose(ms), square = pose.overGap ? to : from;
          me.x = square.x; me.y = square.y; me.front = pose.front;
          me.crouch = pose.crouch; me.lift = pose.lift;
          me.look = pose.flash ? 'white' : 'plain';
          if (ms >= CRASH_HIT && !hit) { hit = true; cue.contact(heard); dust(me, own); }
          for (const { a, distance } of nearby) a.lift = crashRecoil(ms, distance);
          const past = ms - CRASH_HIT, force = past < 0 ? 0 : past < 90 ? 2 : past < 220 ? 1 : 0;
          shake = { x: 0, y: Math.floor(ms / 35) % 2 ? force : -force };
        });
        ground = ground.filter(f => f !== brackets);
        sparks = sparks.filter(f => f !== trail);
        return;
      }
      if (move.power === 'giftring' && me) {
        frames.gift(280 * rate());
        me.code = after.board[move.from];
        const ring = after.marks?.[before.turn]?.ring ?? [];
        await Promise.all([move.from, ...ring].map(s => {
          const actor = at(s);
          return actor && freeze(actor, cell(s), own);
        }));
        return;
      }
      if (move.power === 'freeze' && me) return freeze(me, cell(move.from), own);
      if (move.power === 'burn' && me && move.captures.length === 1) { await burn(me, at(move.captures[0]), move, own, cue); if (own === generation && move.selfRemove) await leave(me, own); return; }
      if (move.pushes) return quake(move, me, own, cue);
      if (power) {
        const scene = powers.scene(power.id, move, before, after, own);
        if (scene) { await scene; if (own === generation && me && move.selfRemove) await leave(me, own); shake = { x: 0, y: 0 }; return; }
        if (me) { const dress = powers.dress(power.id, me, move, before, own); gait = dress; await dress.before?.(); if (own !== generation) return; await figures(move, before, after, own, cue, chain.combo, dress); if (own !== generation) return; gait = {}; await dress.after?.(); shake = { x: 0, y: 0 }; return; }
      }
    }
    await figures(move, before, after, own, cue, chain.combo);
  }
  /** The figures walk, strike, push or change place. */
  async function figures(move: Move, before: Position, after: Position, own: number, cue: ReturnType<typeof sounds.move>, combo: number, dress: Dress = {}): Promise<void> {
    const at = (sq: number) => actors.find(a => { const c = cell(sq); return !a.hidden && !a.falls && a.x === c.x && a.y === c.y; });
    const me = at(move.from), type = typeOf(before.board[move.from]), jump = type === N || type === L || !!dress.leap;
    if (move.pushes) { // Earth Quake: each pushed figure slides one square away
      const thrown = move.pushes.map(push => ({ a: at(push.from), from: cell(push.from), to: cell(push.to) })); cue.contact();
      if (await run(260, own, t => { for (const { a, from, to } of thrown) if (a) { a.x = from.x + (to.x - from.x) * ease(t); a.y = from.y + (to.y - from.y) * ease(t); } })) for (const { a } of thrown) if (a) dust(a, own);
      return;
    }
    if (!me || move.drop !== undefined || move.power === 'freeze' || move.power === 'ward' || move.power === 'sacrifice') { // a power that changes squares without one figure's walk
      const changed = before.board.map((code, sq) => code !== after.board[sq] ? 1 : 0), touched = actors.filter(a => { for (let sq = 0; sq < 64; sq++) { const c = cell(sq); if (changed[sq] && a.x === c.x && a.y === c.y) return true; } return a === me; });
      await run(220, own, t => { for (const a of touched) a.look = !calm() && Math.floor(t * 4) % 2 === 0 ? 'white' : 'plain'; }); return;
    }
    if (move.swap) { const other = at(move.to); await Promise.all([travel(me, cell(move.to), own, true, 1, 'swap'), other && travel(other, cell(move.from), own, true)]); return; }
    if (move.shove) {
      const pushed = at(move.shove.from), to = cell(move.shove.to), start = cell(move.shove.from), dir = { x: Math.sign(to.x - start.x), y: Math.sign(to.y - start.y) }, push = `${nameOf(me.code)}-${dir.x ? 'side' : dir.y < 0 ? 'up' : 'down'}`, plan = symbols || calm() ? undefined : ATTACKS[push];
      const slide = async () => { cue.contact(); if (!pushed) return true; const hurt = alive(pushed); if (hurt?.hit()) { const way = hurt.push('hit'); if (dir.x && way) face(pushed, dir.x * way); void live(pushed, hurt, 400, own); } const ok = await run(230, own, t => { pushed.x = start.x + (to.x - start.x) * ease(t); pushed.y = start.y + (to.y - start.y) * ease(t); }); if (ok) dust(pushed, own); return ok; };
      if (plan) { // the drawn push (open hands; the attack has fists) goes sideways, up or down; the pushed figure slides away on contact
        const blow = dir.x && move.to === move.shove.from ? blowOf(me, start, dir.x, 0, true) : undefined;
        if (!await travel(me, dir.x ? { x: start.x - dir.x * (blow ? SQUARE : plan.reach) / SQUARE, y: start.y - dir.y * .35 } : { x: start.x, y: start.y - dir.y * .85 }, own, false)) return; if (dir.x) face(me, dir.x);
        let gone: Promise<boolean> = Promise.resolve(true); if (!await swing(me, push, own, () => { gone = slide(); }, dir.y > 0 && !dir.x, blow) || !await gone) return;
      } else {
        if (!await travel(me, { x: start.x - dir.x * .8, y: start.y - dir.y * .8 }, own, false)) return;
        if (!await run(140, own, t => { me.crouch = true; me.dx = -Math.round(dir.x * 6 * t); me.dy = -Math.round(dir.y * 5 * t); })) return;
        const gone = slide(); if (!await run(190, own, t => { me.dx = Math.round(dir.x * 10 * (1 - t)); me.dy = Math.round(dir.y * 8 * (1 - t)); }) || !await gone) return;
      }
      await travel(me, cell(move.to), own, false); return;
    }
    if (move.castle) { const rook = at(move.castle.from); await Promise.all([travel(me, cell(move.to), own, false), rook && travel(rook, cell(move.castle.to), own, true)]); return; }
    for (const [i, sq] of move.captures.entries()) { const victim = at(sq); if (victim && !await strike(me, victim, sq, own, cue, move.from === move.to, jump, combo + i)) return; }
    if (move.selfRemove) { await leave(me, own); return; }
    const end = cell(move.to);
    if (me.x !== end.x || me.y !== end.y) { me.dx = me.dy = 0; if (!await (dress.carry && !move.captures.length ? dress.carry(me, end) : travel(me, end, own, jump && !move.captures.length, 1, undefined, move))) return; if (jump && !calm()) dust(me, own); } // also a figure that took from afar and goes back
    me.flip = false; me.crouch = undefined;
    const now = after.board[move.to];
    if (now && now !== me.code && now !== before.board[move.from] && colorOf(now) === colorOf(me.code)) { if (!move.power) sounds.promote(); await run(420, own, t => { if (t > .35) me.code = now; me.look = !calm() && Math.floor(t * 7) % 2 === 0 ? 'white' : 'plain'; }); } // promotion
    me.look = 'plain';
  }
  async function kingFalls(sq: number, own: number): Promise<void> {
    const c = cell(sq), king = actors.find(a => a.x === c.x && a.y === c.y); if (!king) return;
    fallen = { square: sq, code: king.code };
    if (calm() || still()) { lay(king); hooks?.onKingImpact?.(sq, false); wake(); return; }
    if (!await run(420, own, t => { king.look = Math.floor(t * 6) % 2 ? 'plain' : 'white'; king.dx = [0, 1, 0, -1][Math.floor(t * 12) % 4]; })) return;
    king.look = 'plain'; king.dx = 0; king.crouch = true;
    if (!await run(160, own, () => {})) return;
    lay(king); hooks?.onKingImpact?.(sq, true); dust(king, own); await run(260, own, () => {});
  }
  function interrupt(): void { if (busy) sounds.stop(); }
  function finish(): void { frames.stop(); score?.cancel(); score = undefined; releaseHold(); skipped = true; if (!busy) return; interrupt(); generation++; busy = false; paused = false; endRuns(); sync(); }
  // A hidden page gives no frames: end the sounds and show the result.
  const hide = () => { if (document.hidden) { sounds.stop(); finish(); } };
  document.addEventListener('visibilitychange', hide);

  const ready = pixelSheet().then(({ sheet, late }) => {
    art = sheet; standIn = !!late; if (disposed) return; measure(); render(); canvas.style.visibility = '';
    if (living) void import('./cast/flat').then(({ FlatCast, IdleCast, idleMatch, slowDevice }) => {
      if (disposed) return;
      const flat = cast = new FlatCast(); sheets();
      if (!element.closest?.('.play-game')) return;
      const half = slowDevice();
      idle = new IdleCast({
        get figures() { return resting.values(); },
        active: () => !!position && !busy && !paused && !ticking,
        still: () => calm() || !!symbols, phone: () => element.clientWidth < 600,
        hurried: () => !!hooks?.hurried?.(), idleAllowed: () => !fallen && selected == null && idleMatch(element),
        breathe: wake,
      }, () => half, () => {
        for (const a of actors) {
          if (a.hidden || a.falls || a.look !== 'plain') continue;
          let f = resting.get(a);
          if (!f) resting.set(a, f = { castName: nameOf(a.code), free: true });
          const sheet = flat.idleName(f.castName);
          if (!flat.fits(sheet, f.player)) f.player = flat.player(sheet);
        }
      });
    }).catch(() => {});
    void late?.then(image => { if (disposed) return; art = image; standIn = false; cache.clear(); render(); });
  });
  ready.catch(() => {});
  const fit = () => { if (art) { measure(); render(); } }, resize = new ResizeObserver(fit); resize.observe(element);
  window.addEventListener('resize', fit); // another pixel ratio keeps the element's size
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');

  return {
    ready: () => ready,
    setSkin: () => Promise.resolve(),
    setPosition(next, context = rules) {
      const grid = options.prepareDrag && element.parentElement?.querySelector<HTMLElement>('.play-grid');
      if (grid && grid !== dragGrid) {
        dragGrid = grid; pointer?.dispose();
        pointer = listenBoardPointer(grid, { prepare: options.prepareDrag, pick: e => { const r = grid.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8); return x < 0 || x > 7 || y < 0 || y > 7 ? null : flipped ? y * 8 + 7 - x : (7 - y) * 8 + x; } });
      }
      // A replay shows the end of a move that it has just played: a living figure may still end his fall there.
      const same = !busy && context === rules && actors.some(a => a.falls === generation) && JSON.stringify(next) === JSON.stringify(position);
      pointer?.cancel(); interrupt(); releaseHold(); if (!same) { frames.stop(); if (busy) score?.cancel(); score = undefined; generation++; endRuns(); } busy = false; effects.clear();
      if (fallen && (next.board[fallen.square] !== fallen.code || !mated(next, context))) fallen = null;
      if (beastChain && (next.ply < beastChain.ply || context !== rules || next.board[beastChain.at] !== beastChain.value)) beastChain = null;
      if (!calm() && !symbols) {
        if (options.armourSounds !== false) frames.warmWalk(P);
        if (context.rules.hands.some(hand => hand.includes('GiftRing'))) frames.warmGift();
        if (context.rules.hands.some(hand => hand.includes('CrashLanding'))) void prepareCue('crash-b');
      }
      rules = context; position = structuredClone(next); selected = null; sync();
    },
    async play(action: BoardAction, after?: Position, onStand?: () => void): Promise<Playback> {
      if (!position) throw new Error('Set a position before playback.');
      if (busy) throw new Error('The board already plays an action.');
      idle?.hush();
      await ready; const own = ++generation, before = position, start = performance.now(); actors = actors.filter(a => !a.falls); busy = true; skipped = false;
      try {
        if ('kind' in action) {
          if (action.kind === 'check') snd.check(); else await kingFalls(action.square, own);
        } else {
          score = !symbols ? scoreMove(rules, before, action, rate(), frames) : undefined;
          const walking = frames.beginWalk(before.board[action.from], action, !!cast && !symbols && !calm() && options.armourSounds !== false, kingOf(before.turn));
          lastSound = performance.now();
          const next = structuredClone(after ?? rules.makeMove(before, action)), cue = sounds.move(before, action, rules, pace !== 'off' && !symbols, () => own === generation, options.armourSounds !== false, walking || action.power === 'freeze' || action.power === 'giftring' || score?.owns);
          position = next; fallen = null; // a skip shows the result at once
          try { await act(action, before, next, own, cue); } finally { cue.finish(); }
          cue.contact(); if (own === generation) { score?.land(); onStand?.(); }
          if (own === generation) sync();
          if (options.plainMarks && !action.swap && !calm() && !still() && !skipped && own === generation) await new Promise<void>(resolve => { const timer = setTimeout(resolve, Math.max(0, 900 * rate() - (performance.now() - start))); releaseHold = () => { clearTimeout(timer); resolve(); }; });
        }
        const durationMs = performance.now() - start;
        return { durationMs, blockedMs: durationMs, skipped: skipped || own !== generation };
      } finally { if (own === generation) { busy = false; wake(); } }
    },
    showEffect(kind, square, turns = 1) {
      if (!position?.board[square] || !Number.isInteger(turns) || turns < 1) throw new Error('A mark needs a piece and a positive turn count.');
      effects.set(square, { kind, turns }); sync();
      const by = kind === 'frozen' ? colorOf(position.board[square]) ^ 1 : colorOf(position.board[square]);
      return rules.markKind((by ^ 1) as Color, by as Color, kind === 'protected') !== '';
    },
    clearEffect(square) { if (square == null) effects.clear(); else effects.delete(square); sync(); },
    setMotion(speed, reducedMotion = null) {
      const was = [calm(), pace === 'off']; pace = speed; reduced = reducedMotion ?? motionQuery.matches;
      if (busy && (calm() && !was[0] || pace === 'off' && !was[1])) finish(); // motion goes off during a move: show its end at once
      if (calm()) { releaseHold(); idle?.hush(); } else idle?.wake();
      sheets(); wake();
    },
    skip: finish,
    pause() { idle?.hush(); paused = true; }, resume() { paused = false; idle?.wake(); wake(); },
    setSymbols(next) { symbols = next; if (next) idle?.hush(); else idle?.wake(); wake(); },
    highlight(next) { if (next.check != null) { marks = { ...marks, check: next.check }; wake(); } },
    mark(next) { marks = next; wake(); },
    select(square) {
      if (square != null && position && !symbols && !calm() && options.armourSounds !== false) frames.warmWalk(position.board[square], kingOf(colorOf(position.board[square]) as Color));
      if (square != null) idle?.hush();
      selected = square; wake();
    },
    arrive() { /* the figures stand at once */ },
    dispose() { idle?.dispose(); frames.stop(); disposed = true; generation++; endRuns(); releaseHold(); document.removeEventListener('visibilitychange', hide); sounds.stop(); clearInterval(breathTimer); cancelAnimationFrame(frame); cancelAnimationFrame(tickFrame); resize.disconnect(); window.removeEventListener('resize', fit); pointer?.dispose(); delete element.dataset.engine; element.replaceChildren(); },
    flip(black) { flipped = black; floor = null; sync(); },
    setCoordinates(shown) { coordinates = shown; floor = null; wake(); },
  };
}
