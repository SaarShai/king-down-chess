// The Pixel board style behind the Board interface (src/interface/board-api.ts): a flat board on a 2D canvas.
// One art pixel is a whole number of screen pixels, so each figure keeps its drawn grid. Each figure plays its own drawn
// attack from atlas.json; a Guard never captures, so it has none. atlas.webp holds each frame at one pixel per art pixel.
import { colorOf, KINGS, K, A, N, L, S, O, M, P, Q, B, R, G, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { GameRules } from '../../game-rules';
import { PLAIN_KINGS } from '../../rules/rules';
import { boardStates } from '../effects/states';
import { boardSounds } from '../sounds';
import { snd } from '../sfx';
import { listenBoardPointer } from '../tap';
import { PLAIN, emptyMarks, type PlainMarks, type PlainRing } from '../plain-marks';
import type { Pace } from '../PaintedView';
import type { Board, BoardAction, MountOptions, Playback } from '../../interface/board-api';
import atlasUrl from './atlas.webp';
import atlas from './atlas.json';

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

type Look = 'plain' | 'white' | 'ice' | 'fallen';
/** One figure on the board. x and y are screen squares (column, row from the top); lift and dx, dy are art pixels. */
interface Actor { code: number; x: number; y: number; dx: number; dy: number; lift: number; flip: boolean; look: Look; gone: number; hidden: boolean; frame?: string; crouch?: boolean; front?: boolean }
/** The Archer and the Maester look to the left in their drawings, the others to the right or to the front. */
const looksLeft = (code: number) => typeOf(code) === A || typeOf(code) === M;
/** Turn a figure to the side it goes or strikes: -1 left, 1 right. */
const face = (a: { code: number; flip: boolean }, side: number) => { a.flip = side < 0 !== looksLeft(a.code); };
type Spark = (ctx: CanvasRenderingContext2D) => void;

/** The picture sheet. It loads one time; a failed load can run again. */
export const loadPixelArt = (() => { let art: Promise<HTMLImageElement> | undefined; return () => art ??= new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => { art = undefined; reject(new Error('The pixel art did not load.')); }; image.src = atlasUrl; }); })();

/** Fetch the board's files and each still picture, so that Pixel also works without a connection. A new offline worker starts with an empty cache: fetch them again then. */
export async function warmPixelBoard(): Promise<void> {
  await loadPixelArt();
  const stills = [...Object.values(NAME), ...Object.keys(KINGS).map(king => `king-${king.toLowerCase()}`)].flatMap(name => ['w', 'b'].map(army => `/ui/pixel/${name}-${army}.webp`));
  for (const url of [import.meta.url, atlasUrl, ...stills]) await (await fetch(url)).arrayBuffer();
}

export function mountPixelBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: MountOptions = {}): Board {
  void onSquare; // the play screen's square grid takes the taps
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.style.cssText = 'display:block;position:relative;visibility:hidden;image-rendering:pixelated';
  element.dataset.engine = 'pixel'; element.append(canvas);
  const sounds = boardSounds(), hooks = options.sceneHooks;

  let art: HTMLImageElement | null = null, disposed = false, flipped = false, pace: Pace = 'normal', reduced = false, paused = false, coordinates = true;
  let rules = new GameRules(), position: Position | null = null, generation = 0, busy = false, skipped = false, releaseHold = () => {};
  let marks: PlainMarks = emptyMarks(), selected: number | null = null, symbols: ((piece: number) => HTMLImageElement) | undefined;
  let actors: Actor[] = [], sparks: Spark[] = [], beat = 0, frame = 0, breathTimer = 0, dragGrid: HTMLElement | null = null, pointer: ReturnType<typeof listenBoardPointer> | undefined;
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
    const [sx, sy, w, h, pivot, below = 0] = FRAMES[key], small = document.createElement('canvas'); small.width = w; small.height = h;
    const g = small.getContext('2d', { willReadFrequently: true })!;
    if (flip) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(art!, sx, sy, w, h, 0, 0, w, h);
    if (look === 'white' || look === 'ice' || gone) {
      const data = g.getImageData(0, 0, w, h), d = data.data;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        if (!d[i + 3]) continue;
        const luma = .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2], dark = luma < 44;
        if (look === 'white' && !dark) { d[i] = 255; d[i + 1] = 250; d[i + 2] = 236; }
        if (look === 'ice' && !dark) { const [r, gg, b] = luma > 190 ? [244, 253, 255] : luma > 130 ? [183, 226, 245] : luma > 80 ? [121, 178, 216] : [74, 117, 168]; d[i] = r; d[i + 1] = gg; d[i + 2] = b; }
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
  function drawActor(a: Actor, i: number): void {
    if (a.hidden || a.gone >= 8) return;
    const [fx, fy] = footOf(a.x, a.y);
    if (symbols) { const image = symbols(a.code), s = .66 * T; if (image.complete && image.naturalWidth) { ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 1 - a.gone / 8; ctx.drawImage(image, fx - s / 2 + snap(a.dx), Math.round(Y0 + (a.y + .5) * T - s / 2) + snap(a.dy - a.lift), s, s); ctx.globalAlpha = 1; } return; }
    // Each figure breathes on its own beat, as in the approved army picture.
    const low = a.crouch ?? (calm() ? false : (beat + i * 3) % 4 > 1), base = `${nameOf(a.code)}-${armyOf(a.code)}-${low ? 1 : 0}`;
    const { image, pivot, below } = figure(a.frame ?? base, a.flip, a.look === 'fallen' ? 'plain' : a.look, a.gone);
    // Move on the art-pixel grid, so a travelling figure keeps its blocks.
    const x = fx + snap(Math.round(a.dx)), y = fy + snap(Math.round(a.dy - a.lift));
    if (a.look === 'fallen') { ctx.save(); ctx.translate(x, y); ctx.rotate(a.flip ? -Math.PI / 2 : Math.PI / 2); ctx.drawImage(image, a.flip ? 0 : -image.width, a.flip ? -Math.round(image.height / 2) : -Math.round(image.height / 2)); ctx.restore(); return; }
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
  const occupied = (sq: number) => !!position?.board[sq] || actors.some(a => !a.hidden && Math.round(a.x) === cell(sq).x && Math.round(a.y) === cell(sq).y);
  function dots(from: { x: number; y: number }, to: { x: number; y: number }, colour: string, until = 1): void {
    const [ax, ay] = [X0 + (from.x + .5) * T, Y0 + (from.y + .5) * T], [bx, by] = [X0 + (to.x + .5) * T, Y0 + (to.y + .5) * T], long = Math.hypot(bx - ax, by - ay), step = 12 * Z;
    for (let d = step; d < long * until - .35 * T; d += step) { const x = Math.round(ax + (bx - ax) * d / long), y = Math.round(ay + (by - ay) * d / long), s = snap(4); ctx.fillStyle = LINE; ctx.fillRect(x - s / 2 - snap(1), y - s / 2 - snap(1), s + 2 * snap(1), s + 2 * snap(1)); ctx.fillStyle = colour; ctx.fillRect(x - s / 2, y - s / 2, s, s); }
  }
  const inkOf = (ring: PlainRing) => ring.color === PLAIN.enemy ? RED : ring.color === PLAIN.actor ? GOLD : ring.color === PLAIN.move ? LIGHT : ring.color;
  /** Tints, routes and lines lie on the floor. Target shapes lie over the figures while the player chooses, and on the floor while a move plays. */
  function drawMarks(over: boolean): void {
    if (!over) {
      for (const { square, opacity } of marks.shadows ?? []) tint(cell(square), `rgba(242,183,61,${.62 * opacity})`);
      for (const state of states()) tint(cell(state.sq), state.kind === 'freeze' ? 'rgba(143,211,244,.6)' : 'rgba(253,243,220,.5)');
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
    frame = 0; if (disposed || !art) return;
    measure(); floor ??= drawFloor();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(floor, 0, 0); ctx.imageSmoothingEnabled = false;
    drawMarks(false);
    actors.map((a, i) => ({ a, i })).sort((p, q) => Number(!!p.a.front) - Number(!!q.a.front) || p.a.y - q.a.y || p.i - q.i).forEach(({ a, i }) => drawActor(a, i));
    drawMarks(true);
    for (const spark of sparks) spark(ctx);
  }
  const wake = () => { if (!frame && !disposed) frame = requestAnimationFrame(render); };
  function breathe(): void { clearInterval(breathTimer); breathTimer = window.setInterval(() => { if (document.hidden || paused || busy || calm() || symbols) return; beat = (beat + 1) % 4; wake(); }, BREATH_MS); }
  function rest(code: number, sq: number): Actor { const { x, y } = cell(sq); return { code, x, y, dx: 0, dy: 0, lift: 0, flip: false, look: 'plain', gone: 0, hidden: false }; }
  const lay = (a: Actor) => { a.look = 'fallen'; a.flip = a.x > 3; a.crouch = true; a.dx = 0; };
  function sync(): void {
    sparks = []; actors = [];
    if (!position) return;
    const cold = new Set(states().filter(state => state.kind === 'freeze').map(state => state.sq));
    position.board.forEach((code, sq) => { if (code) { const a = rest(code, sq); if (cold.has(sq)) { a.look = 'ice'; a.crouch = false; } if (fallen?.square === sq && fallen.code === code) lay(a); actors.push(a); } });
    wake();
  }

  // ---- motion -----------------------------------------------------------------------------------------------------
  const rate = () => pace === 'fast' ? .5 : 1;
  // A skip ends each running motion at once: a hidden page gives no more frames.
  const stops = new Set<() => void>(), endRuns = () => { for (const stop of [...stops]) stop(); };
  /** Run `draw` from 0 to 1. False: the move ended early. */
  function run(ms: number, own: number, draw: (t: number, elapsed: number) => void): Promise<boolean> {
    ms *= rate();
    return new Promise(resolve => {
      let last = performance.now(), elapsed = 0;
      const stop = () => { stops.delete(stop); resolve(false); }; stops.add(stop);
      const step = (now: number) => {
        if (own !== generation || disposed) { stop(); return; }
        if (!paused) elapsed += Math.min(now - last, 100);
        last = now; draw(clamp(elapsed / ms), elapsed / rate()); render();
        if (elapsed >= ms) { stops.delete(stop); resolve(true); } else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  /** Travel between two points in hops: one low hop for each square, or one high leap. */
  function travel(a: Actor, to: { x: number; y: number }, own: number, leap: boolean, fast = 1): Promise<boolean> {
    const from = { x: a.x, y: a.y }, far = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)); if (far < .01) return Promise.resolve(true);
    if (Math.abs(to.x - from.x) > .05) face(a, to.x - from.x);
    const hops = leap ? 1 : Math.max(1, Math.round(far)), ms = (leap ? 300 + 40 * far : 130 + 95 * far) * fast; a.front = leap;
    return run(calm() ? 160 : Math.min(ms, 620), own, t => {
      const u = leap ? ease(t) : t < 1 ? clamp(t * 1.04) : 1; a.x = from.x + (to.x - from.x) * u; a.y = from.y + (to.y - from.y) * u;
      const hop = Math.abs(Math.sin(Math.PI * u * hops)); a.lift = calm() ? 0 : Math.round(hop * (leap ? 24 : 5)); a.crouch = !calm() && hop < .3;
      if (t === 1) { a.lift = 0; a.front = false; }
    });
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
    if (shine) sparks.push(spark); victim.look = 'white';
    if (!await run(90, own, t => { r = t < .5 ? 9 : 6; victim.dx = Math.round(dir.x * 5 * t); victim.dy = Math.round(dir.y * 3 * t); })) return false;
    sparks = sparks.filter(s => s !== spark); victim.look = 'plain'; victim.crouch = true;
    void run(300, own, t => { victim.gone = Math.floor(t * 8); victim.dx = Math.round(dir.x * (5 + 4 * t)); victim.dy = Math.round(dir.y * 4 - 3 * t); if (t === 1) victim.hidden = true; });
    return run(110, own, () => {});
  }
  function contact(sq: number, victim: Actor, cue: ReturnType<typeof sounds.move> | null): void {
    hooks?.onCaptureVictim?.(sq, nameOf(victim.code), armyOf(victim.code), heightOf(victim.code) / SQUARE * 112, element.getBoundingClientRect(), () => false);
    cue?.contact(hooks?.onCaptureContact?.(sq, !calm(), false) === true);
  }
  /** Play a figure's drawn attack. `hit` runs on the contact frame. */
  async function swing(a: Actor, key: string, own: number, hit: () => void, behind = false): Promise<boolean> {
    const plan = ATTACKS[key], army = armyOf(a.code), total = plan.ms.reduce((sum, ms) => sum + ms, 0); let struck = false; a.front = !behind;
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
    const dx = target.x - a.x, dy = target.y - a.y, far = reach / SQUARE, taken = (side: number) => actors.some(o => o !== a && o !== target && !o.hidden && Math.abs(o.x - (target.x - side * far)) < .5 && Math.abs(o.y - target.y) < .5), inside = (side: number) => target.x - side * far > -.2 && target.x - side * far < 7.2;
    const sides = Math.abs(dx) > .05 ? [Math.sign(dx), -Math.sign(dx)] : a.flip !== looksLeft(a.code) ? [-1, 1] : [1, -1], side = Math.abs(dx) > .05 ? (inside(sides[0]) ? sides[0] : sides[1]) : sides.find(s => inside(s) && !taken(s)) ?? sides.find(inside) ?? 1;
    // Another figure stands there: keep a little lower or higher, on the way he came, so both stay readable.
    return { x: target.x - side * far, y: target.y - (taken(side) ? .3 * Math.sign(dy) : 0), side };
  }
  async function strike(a: Actor, target: Actor, sq: number, own: number, cue: ReturnType<typeof sounds.move>, ranged: boolean, jump: boolean): Promise<boolean> {
    if (calm()) { contact(sq, target, cue); target.hidden = true; return true; }
    const hit = () => { contact(sq, target, cue); hooks?.hold?.(45); }, name = nameOf(a.code), key = ranged && ATTACKS[`${name}-cast`] ? `${name}-cast` : name, drawn = ATTACKS[key], plan = symbols ? undefined : drawn;
    let fall: Promise<boolean> = Promise.resolve(true);
    if (ranged && drawn?.shot) {
      const dx = target.x - a.x, dy = target.y - a.y, long = Math.hypot(dx, dy) || 1, side = Math.abs(dx) > .05 ? Math.sign(dx) : a.x > 6.5 ? -1 : a.x < .5 ? 1 : a.flip !== looksLeft(a.code) ? -1 : 1; face(a, side);
      const shot = async () => { if (!await fly(a, target, plan ?? { ...drawn, tip: [0, 34] }, side, own)) return false; hit(); if (drawn.shot === 'shadow') void burst('shadow', target, side, own); return fell(target, { x: dx / long, y: dy / long }, own, 28, drawn.shot !== 'shadow'); };
      if (!plan) return await run(140, own, t => { a.dx = -Math.round(dx / long * 3 * t); a.dy = -Math.round(dy / long * 3 * t); }) && (a.dx = a.dy = 0, true) && shot(); // symbols: a short pull back, then the same shot
      if (!await swing(a, key, own, () => { fall = shot(); })) return false;
      return fall;
    }
    if (plan) {
      const spot = stand(a, target, plan.reach);
      if (!await travel(a, spot, own, jump)) return false; if (jump) dust(a, own); face(a, spot.side);
      if (!await swing(a, key, own, () => { hit(); fall = fell(target, { x: spot.side, y: 0 }, own, plan.up, plan.star); })) return false;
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
  async function act(move: Move, before: Position, after: Position, own: number, cue: ReturnType<typeof sounds.move>): Promise<void> {
    const at = (sq: number) => actors.find(a => { const c = cell(sq); return !a.hidden && a.x === c.x && a.y === c.y; });
    const me = at(move.from), type = typeOf(before.board[move.from]), jump = type === N || type === L;
    cue.start();
    if (move.pass) return;
    if (still()) { // no frames: the play screen still hears each capture, as with the other boards
      let handled = false; move.captures.forEach((sq, i) => { handled = hooks?.onCaptureContact?.(sq, false, i > 0) === true || handled; });
      if (handled) cue.contact(true);
      return;
    }
    if (move.pushes) { // Earth Quake: each pushed figure slides one square away
      const thrown = move.pushes.map(push => ({ a: at(push.from), from: cell(push.from), to: cell(push.to) })); cue.contact();
      if (await run(260, own, t => { for (const { a, from, to } of thrown) if (a) { a.x = from.x + (to.x - from.x) * ease(t); a.y = from.y + (to.y - from.y) * ease(t); } })) for (const { a } of thrown) if (a) dust(a, own);
      return;
    }
    if (!me || move.drop !== undefined || move.power === 'freeze' || move.power === 'ward' || move.power === 'sacrifice') { // a power that changes squares without one figure's walk
      const changed = before.board.map((code, sq) => code !== after.board[sq] ? 1 : 0), touched = actors.filter(a => { for (let sq = 0; sq < 64; sq++) { const c = cell(sq); if (changed[sq] && a.x === c.x && a.y === c.y) return true; } return a === me; });
      await run(220, own, t => { for (const a of touched) a.look = !calm() && Math.floor(t * 4) % 2 === 0 ? 'white' : 'plain'; }); return;
    }
    if (move.swap) { const other = at(move.to); await Promise.all([travel(me, cell(move.to), own, true), other && travel(other, cell(move.from), own, true)]); return; }
    if (move.shove) {
      const pushed = at(move.shove.from), to = cell(move.shove.to), start = cell(move.shove.from), dir = { x: Math.sign(to.x - start.x), y: Math.sign(to.y - start.y) }, push = `${nameOf(me.code)}-${dir.x ? 'side' : dir.y < 0 ? 'up' : 'down'}`, plan = symbols || calm() ? undefined : ATTACKS[push];
      const slide = async () => { cue.contact(); if (!pushed) return true; const ok = await run(230, own, t => { pushed.x = start.x + (to.x - start.x) * ease(t); pushed.y = start.y + (to.y - start.y) * ease(t); }); if (ok) dust(pushed, own); return ok; };
      if (plan) { // the drawn push (open hands; the attack has fists) goes sideways, up or down; the pushed figure slides away on contact
        if (!await travel(me, dir.x ? { x: start.x - dir.x * plan.reach / SQUARE, y: start.y - dir.y * .35 } : { x: start.x, y: start.y - dir.y * .85 }, own, false)) return; if (dir.x) face(me, dir.x);
        let gone: Promise<boolean> = Promise.resolve(true); if (!await swing(me, push, own, () => { gone = slide(); }, dir.y > 0 && !dir.x) || !await gone) return;
      } else {
        if (!await travel(me, { x: start.x - dir.x * .8, y: start.y - dir.y * .8 }, own, false)) return;
        if (!await run(140, own, t => { me.crouch = true; me.dx = -Math.round(dir.x * 6 * t); me.dy = -Math.round(dir.y * 5 * t); })) return;
        const gone = slide(); if (!await run(190, own, t => { me.dx = Math.round(dir.x * 10 * (1 - t)); me.dy = Math.round(dir.y * 8 * (1 - t)); }) || !await gone) return;
      }
      await travel(me, cell(move.to), own, false); return;
    }
    if (move.castle) { const rook = at(move.castle.from); await Promise.all([travel(me, cell(move.to), own, false), rook && travel(rook, cell(move.castle.to), own, true)]); return; }
    for (const sq of move.captures) { const victim = at(sq); if (victim && !await strike(me, victim, sq, own, cue, move.from === move.to, jump)) return; }
    if (move.selfRemove) { await run(420, own, t => { me.look = t < .2 ? 'white' : 'plain'; me.gone = Math.floor(t * 8); me.dy = -Math.round(6 * t); }); me.hidden = true; return; }
    const end = cell(move.to);
    if (me.x !== end.x || me.y !== end.y) { me.dx = me.dy = 0; if (!await travel(me, end, own, jump && !move.captures.length)) return; if (jump && !calm()) dust(me, own); } // also a figure that took from afar and goes back
    me.flip = false; me.crouch = undefined;
    const now = after.board[move.to];
    if (now && now !== me.code && colorOf(now) === colorOf(me.code)) await run(420, own, t => { if (t > .35) me.code = now; me.look = !calm() && Math.floor(t * 7) % 2 === 0 ? 'white' : 'plain'; }); // promotion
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
  function finish(): void { releaseHold(); skipped = true; if (!busy) return; interrupt(); generation++; busy = false; paused = false; endRuns(); sync(); }
  // A hidden page gives no frames: end the sounds and show the result.
  const hide = () => { if (document.hidden) { sounds.stop(); finish(); } };
  document.addEventListener('visibilitychange', hide);

  const ready = loadPixelArt().then(image => { art = image; if (disposed) return; measure(); render(); canvas.style.visibility = ''; breathe(); });
  ready.catch(() => {});
  const resize = new ResizeObserver(() => { if (art) render(); }); resize.observe(element);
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
      pointer?.cancel(); interrupt(); releaseHold(); generation++; busy = false; endRuns(); effects.clear();
      if (fallen && (next.board[fallen.square] !== fallen.code || !mated(next, context))) fallen = null;
      rules = context; position = structuredClone(next); selected = null; sync();
    },
    async play(action: BoardAction, after?: Position, onStand?: () => void): Promise<Playback> {
      if (!position) throw new Error('Set a position before playback.');
      if (busy) throw new Error('The board already plays an action.');
      await ready; const own = ++generation, before = position, start = performance.now(); busy = true; skipped = false;
      try {
        if ('kind' in action) {
          if (action.kind === 'check') snd.check(); else await kingFalls(action.square, own);
        } else {
          const next = structuredClone(after ?? rules.makeMove(before, action)), cue = sounds.move(before, action, rules, pace !== 'off' && !symbols, () => own === generation, options.armourSounds !== false, action.power === 'freeze');
          position = next; fallen = null; // a skip shows the result at once
          try { await act(action, before, next, own, cue); } finally { cue.finish(); }
          cue.contact(); if (own === generation) onStand?.();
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
      if (calm()) releaseHold(); wake();
    },
    skip: finish,
    pause() { paused = true; }, resume() { paused = false; wake(); },
    setSymbols(next) { symbols = next; wake(); },
    highlight(next) { if (next.check != null) { marks = { ...marks, check: next.check }; wake(); } },
    mark(next) { marks = next; wake(); },
    select(square) { selected = square; wake(); },
    arrive() { /* the figures stand at once */ },
    dispose() { disposed = true; generation++; endRuns(); releaseHold(); document.removeEventListener('visibilitychange', hide); sounds.stop(); clearInterval(breathTimer); cancelAnimationFrame(frame); resize.disconnect(); pointer?.dispose(); delete element.dataset.engine; element.replaceChildren(); },
    flip(black) { flipped = black; floor = null; sync(); },
    setCoordinates(shown) { coordinates = shown; floor = null; wake(); },
  };
}
