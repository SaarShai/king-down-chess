/**
 * Draws a lesson clip on a small canvas, one canvas pixel for one art pixel. `renderAt(t)` draws exactly the time t:
 * it builds the scene new each time and keeps nothing, so each frame can be drawn alone. CSS makes the canvas larger by a
 * whole number of screen pixels.
 */
import { colorOf, type Position } from '../../rules/engine';
import { usesOf as usesAllowed, farHalf, lostPiece, opens, stepNumbers } from './draw-powers';
import atlas from '../../render/pixel/atlas.json';
import { FILES, ME, WIPE, tagOf, type Clip, type Script } from './script';
import { GLYPHS, extras } from './draw-pieces';
import { army, cellOf, face, nameOf, planOf, shieldsOf, type Actor, type Look, type Pen, type Plan, type Scene } from './motion';
import { AREAS, CARD_FONT, cardCrop, cardMarks, choiceSpot, drawLock, lostRook, mirrored, typeAsked } from './draw-cards';

const FRAMES = atlas.frames as unknown as Record<string, [x: number, y: number, w: number, h: number, pivot: number, below?: number]>;
const SIZE = atlas.square, FOOT = atlas.foot - 2;
/** The floor of the cut-out: its left edge and its top edge. The room above is for the heads of the last rank. */
const LEFT = 7, EDGE = 13, SLAB = 9, TRAY = 74;
export const WIDTH = LEFT * 2 + FILES * SIZE;
/** The opponent's side over the board: his cards, or the medal of his power. */
const stripOf = (clip: Clip) => clip.rival ? 80 : clip.kings?.[1] ? 62 : 0;
const topOf = (clip: Clip) => EDGE + stripOf(clip);
export const heightOf = (script: Script) => topOf(script.clip) + script.ranks * SIZE + SLAB + (script.tray === 'none' ? 4 : TRAY);

const LINE = '#241827', RED = '#d23b46', TEAL = '#5dede1';
const BREATH = 340;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
type Ink3 = readonly [number, number, number];
const INKS: Partial<Record<Look, readonly [Ink3, Ink3, Ink3, Ink3]>> = {
  ice: [[244, 253, 255], [183, 226, 245], [121, 178, 216], [74, 117, 168]], char: [[226, 82, 30], [138, 38, 30], [84, 34, 40], [58, 34, 48]],
  violet: [[246, 230, 255], [199, 154, 240], [126, 70, 192], [67, 32, 110]], gold: [[255, 253, 235], [255, 230, 140], [245, 184, 56], [168, 100, 30]],
  teal: [[230, 255, 248], [122, 232, 208], [38, 166, 156], [16, 92, 100]], silver: [[255, 255, 255], [206, 222, 240], [140, 164, 204], [80, 98, 150]],
};
/** The player's hand, two canvas pixels for each point. The finger's tip is at (4, 0). */
const HAND = ['...##.........', '..#ww#........', '..#ww#........', '..#ww#........', '..#ww#........', '..#ww###......', '..#ww#ww##....', '..#ww#ww#w##..', '.##ww#ww#ww#..', '#w#wwwwwwww#..', '#wwwwwwwwww#..', '#wwwwwwwwww#..', '.#wwwwwwwwg#..', '.#wwwwwwwgg#..', '..#wwwwwwg#...', '..#gggggggg#..', '..#rrrrrrrr#..', '..#RRRRRRRR#..', '..##########..'];
/** The small pawn on the pale circle of Mercy: pawns can still capture the figure (as in the match, PaperStates.ts). */
const PAWN = ['...###...', '..#ppp#..', '..#ppp#..', '...#p#...', '..#ppp#..', '..#ppp#..', '.#ppppp#.', '#ppppppp#', '#########'];
const CROSS = ['.##.....##.', '#rr#...#rr#', '#rrr#.#rrr#', '.#rrr#rrr#.', '..#rrrrr#..', '...#rrr#...', '..#rrrrr#..', '.#rrr#rrr#.', '#rrr#.#rrr#', '#rr#...#rr#', '.##.....##.'];
const HAND_INK: Record<string, string> = { y: '#ffd768', b: '#2f6fb5', '#': LINE, w: '#fff6e2', g: '#d9c3a0', r: '#c8483f', R: '#8f2f35', p: '#6d5a48' };
/** The letters that a clip can draw. A word with another letter stops the page. */
export const FONT: Record<string, string[]> = {
  E: ['1111', '1000', '1000', '1110', '1000', '1000', '1111'], n: ['0000', '0000', '1110', '1001', '1001', '1001', '1001'], d: ['0001', '0001', '0111', '1001', '1001', '1001', '0111'], ' ': ['000', '000', '000', '000', '000', '000', '000'],
  a: ['0000', '0000', '0110', '0001', '0111', '1001', '0111'], B: ['1110', '1001', '1001', '1110', '1001', '1001', '1110'], c: ['0000', '0000', '0111', '1000', '1000', '1000', '0111'], e: ['0000', '0000', '0110', '1001', '1111', '1000', '0111'],
  f: ['011', '010', '111', '010', '010', '010', '010'], h: ['1000', '1000', '1110', '1001', '1001', '1001', '1001'], i: ['1', '0', '1', '1', '1', '1', '1'], l: ['1', '1', '1', '1', '1', '1', '1'], m: ['00000', '00000', '11110', '10101', '10101', '10101', '10101'],
  o: ['0000', '0000', '0110', '1001', '1001', '1001', '0110'], p: ['0000', '0000', '1110', '1001', '1001', '1001', '1110', '1000', '1000'], q: ['0000', '0000', '0111', '1001', '1001', '1001', '0111', '0001', '0001'], s: ['0000', '0000', '0111', '1000', '0110', '0001', '1110'],
  v: ['00000', '00000', '10001', '10001', '01010', '01010', '00100'], w: ['00000', '00000', '10001', '10101', '10101', '10101', '01010'], y: ['0000', '0000', '1001', '1001', '1001', '1001', '0111', '0001', '0110'], N: ['10001', '11001', '11001', '10101', '10011', '10011', '10001'],
  g: ['0000', '0000', '0111', '1001', '1001', '1001', '0111', '0001', '0110'], k: ['1000', '1000', '1001', '1010', '1100', '1010', '1001'],
  U: ['1001', '1001', '1001', '1001', '1001', '1001', '0110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'], C: ['0111', '1000', '1000', '1000', '1000', '1000', '0111'], ':': ['0', '0', '1', '0', '0', '1', '0'],
  L: ['1000', '1000', '1000', '1000', '1000', '1000', '1111'], S: ['0111', '1000', '1000', '0110', '0001', '0001', '1110'], O: ['0110', '1001', '1001', '1001', '1001', '1001', '0110'], '?': ['0110', '1001', '0001', '0010', '0100', '0000', '0100'], '.': ['0', '0', '0', '0', '0', '0', '1'], ',': ['00', '00', '00', '00', '00', '01', '01', '10'],
  t: ['010', '010', '111', '010', '010', '010', '011'], u: ['0000', '0000', '1001', '1001', '1001', '1001', '0111'], r: ['000', '000', '101', '110', '100', '100', '100'], ...CARD_FONT,
};
Object.assign(FONT, GLYPHS);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const noise = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export interface Art { sheet: CanvasImageSource; /** The painting of a card or the medal of a power, by its file name */ picture(name: string): CanvasImageSource | undefined }
/** Figures with a changed look, for all the clips on a page. */
const cache = new Map<string, HTMLCanvasElement>();

export interface Options { /** Show the hand and the marks of the match. */ hand?: boolean; /** Show the words of the tray. */ words?: boolean; /** The player acts on this board (your-turn.ts): no drawn hand, no End turn */ live?: Live }
/** What the player's own turn adds. All times are times of the clip. */
export interface Live { /** this square, power or card glows once from this time; without an end, it stays */ glow?: { spot: string; at: number; stays?: boolean }; /** a tap that the game does not allow: the marks grow for a moment */ nudge?: number; /** what is under the player's finger, in art pixels */ held?: { spot: string; x: number; y: number }; /** the good move was a fork: red lines show both */ aims?: { from: number; on: readonly string[]; at: number } }

export function clipView(canvas: HTMLCanvasElement, script: Script, art: Art, options: Options = {}) {
  const { clip, rules } = script, TOP = topOf(clip), STRIP = stripOf(clip), height = heightOf(script), RANKS = script.ranks, cell = cellOf(script.origin, RANKS), withHand = options.hand ?? true, words = options.words ?? true, live = options.live;
  canvas.width = WIDTH; canvas.height = height;
  const plans = new Map<number, Plan>(script.plays.map((p, i) => [i, planOf(p, rules, cell)]));
  let g = canvas.getContext('2d')!; const page = g, other = canvasOf(WIDTH, height);

  // ---- parts --------------------------------------------------------------------------------------------------------
  const rect = (x: number, y: number, w: number, h: number, colour: string) => { g.fillStyle = colour; g.fillRect(Math.round(x), Math.round(y), w, h); };
  let quiver = { x: 0, y: 0 }; // the floor shakes, and all that stands on it
  const footOf = (x: number, y: number) => [Math.round(LEFT + (x + .5) * SIZE) + quiver.x, Math.round(TOP + y * SIZE + FOOT) + quiver.y] as const;
  function figure(key: string, flip: boolean, look: Look, gone: number): HTMLCanvasElement {
    const id = `${key}:${flip}:${look}:${gone}`, hit = cache.get(id); if (hit) return hit;
    const [sx, sy, w, h] = FRAMES[key], c = canvasOf(w, h), k = c.getContext('2d', { willReadFrequently: true })!;
    if (flip) { k.translate(w, 0); k.scale(-1, 1); }
    k.drawImage(art.sheet, sx, sy, w, h, 0, 0, w, h);
    const inks = INKS[look];
    if (look === 'white' || inks || gone) {
      const data = k.getImageData(0, 0, w, h), d = data.data;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        if (!d[i + 3]) continue;
        const luma = .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2], dark = luma < 44;
        if (look === 'white' && !dark) { d[i] = 255; d[i + 1] = 250; d[i + 2] = 236; }
        if (inks && !dark) [d[i], d[i + 1], d[i + 2]] = inks[luma > 190 ? 0 : luma > 130 ? 1 : luma > 80 ? 2 : 3];
        if (gone && BAYER[(Math.floor(p / w) % 4) * 4 + p % w % 4] < gone * 2) d[i + 3] = 0;
      }
      k.putImageData(data, 0, 0);
    }
    cache.set(id, c); return c;
  }
  const put = (key: string, x: number, y: number, flip = false, look: Look = 'plain', gone = 0) => {
    if (gone >= 8) return; const [, , w, h, pivot, below = 0] = FRAMES[key]; g.drawImage(figure(key, flip, look, gone), Math.round(x) - (flip ? w - pivot : pivot), Math.round(y) - h + below);
  };
  const pen: Pen = {
    foot: footOf, fx: (name, x, y, gone = 0, flip = false) => put(`fx-${name}`, x, y, flip, 'plain', gone),
    centred: (name, x, y, flip = false) => { const [, , w, h] = FRAMES[`fx-${name}`]; g.drawImage(figure(`fx-${name}`, flip, 'plain', 0), Math.round(x - w / 2), Math.round(y - h / 2)); },
    block: (x, y, size, colour) => rect(Math.round(x) - Math.floor(size / 2), Math.round(y) - Math.floor(size / 2), size, size, colour),
    star: (x, y, r, colour) => { if (r < 1) return; const m = Math.floor(r / 2); rect(x - r, y, 2 * r + 1, 1, colour); rect(x, y - r, 1, 2 * r + 1, colour); rect(x - m, y - 1, 2 * m + 1, 3, colour); rect(x - 1, y - m, 3, 2 * m + 1, colour); for (let i = 1; i <= m; i++) for (const a of [-1, 1]) for (const b of [-1, 1]) rect(x + a * i, y + b * i, 1, 1, colour); },
    ghost: a => drawActor(a, 0),
    cross: (x, y) => glyph(CROSS, Math.round(x) - 11, Math.round(y) - 11),
    ray: (a, b, colour, to) => ray(a, b, colour, 0, to),
  };
  const glyph = (rows: readonly string[], x: number, y: number) => rows.forEach((row, j) => { for (let n = 0; n < row.length; n++) if (row[n] !== '.') rect(x + n * 2, y + j * 2, 2, 2, HAND_INK[row[n]]); });

  /** The floor: worn stone tiles on a slab, as in the match. */
  const floor = canvasOf(WIDTH, height); { const keep = g; g = floor.getContext('2d')!;
    const pair = [['#b39a78', '#c4ac89', '#9c8566'], ['#5d7a80', '#6d8b8f', '#4c676f']];
    rect(LEFT - 3, TOP - 3, FILES * SIZE + 6, RANKS * SIZE + 6 + SLAB - 3, LINE); rect(LEFT - 2, TOP + RANKS * SIZE + 2, FILES * SIZE + 4, SLAB - 3, '#3b4650'); rect(LEFT - 2, TOP + RANKS * SIZE + 2, FILES * SIZE + 4, 1, '#66757c');
    rect(LEFT - 1, TOP - 1, FILES * SIZE + 2, RANKS * SIZE + 2, LINE);
    for (let y = 0; y < RANKS; y++) for (let x = 0; x < FILES; x++) {
      const file = (script.origin & 7) + x, rank = (script.origin >> 3) + RANKS - 1 - y, [base, high, low] = pair[(file + rank) % 2 ? 0 : 1], X = LEFT + x * SIZE, Y = TOP + y * SIZE, seed = file * 13 + rank * 57;
      rect(X, Y, SIZE, SIZE, base); rect(X, Y, SIZE, 1, high); rect(X, Y, 1, SIZE, high); rect(X, Y + SIZE - 1, SIZE, 1, low); rect(X + SIZE - 1, Y, 1, SIZE, low);
      for (let i = 0; i < 9; i++) { const a = noise(seed + i), b = noise(seed + i * 7 + 3); rect(X + 4 + Math.floor(a * (SIZE - 12)), Y + 4 + Math.floor(b * (SIZE - 9)), 2 + i % 3, 1 + i % 2, i % 2 ? high : low); }
      let cx = X + 8 + Math.floor(noise(seed + 91) * 40), cy = Y + 8 + Math.floor(noise(seed + 17) * 44); if (noise(seed + 5) > .45) for (let i = 0; i < 9; i++) { rect(cx, cy, 2, 1, low); cx += 1 + Math.floor(noise(seed + i * 3) * 2); cy += noise(seed + i * 11) > .5 ? 1 : 0; }
    }
    g = keep; }

  function shade(a: Actor): void { // the figure's shadow on the stone
    const [x, y] = footOf(a.x, a.y), w = a.lift > 14 ? 13 : a.lift > 4 ? 17 : 20; g.fillStyle = 'rgba(20,14,34,.36)';
    for (const [dy, cut] of [[-4, 9], [-3, 5], [-2, 2], [-1, 1], [0, 0], [1, 0], [2, 1], [3, 3], [4, 7]]) g.fillRect(x + Math.round(a.dx) - w + cut, y - 1 + dy, 2 * (w - cut), 1);
  }
  /** The pale circle under a figure that its king protects. */
  function shelter(a: Actor, s: Scene): void {
    const [x, y] = footOf(a.x, a.y);
    for (const [w, h, ink] of [[31, 14, '#cdb890'], [30, 13, '#fbf4e6'], [22, 9, '#fffdf6']] as const) for (let d = -h; d <= h; d++) { const half = Math.round(w * Math.sqrt(1 - (d / (h + .5)) ** 2)); rect(x - half, y - 6 + d, 2 * half, 1, ink); }
    if (clip.kings?.[0]?.power === 'Mercy') s.sparks.push(() => glyph(PAWN, x + 12, y - 16));
  }
  let beat = 0;
  /** A figure that is partly in the floor: only the part above it shows. */
  function sink(a: Actor): void {
    const [x, y] = footOf(a.x, a.y), key = `${nameOf(a.code, rules)}-${army(a.code)}-0`, [, , w, h, pivot, below = 0] = FRAMES[key], high = h - below - a.sunk!; if (high <= 0) return;
    g.drawImage(figure(key, a.flip, a.look, a.gone), 0, 0, w, high, x - (a.flip ? w - pivot : pivot), y - high, w, high);
  }
  function drawActor(a: Actor, index: number): void {
    if (a.hidden || a.gone >= 8) return;
    if (a.sunk) { sink(a); return; }
    const [x, y] = footOf(a.x, a.y), low = a.crouch ?? (((beat + index) % 4 + 4) % 4 > 1); // neighbours in the list breathe at other times, so the picture never stands still
    put(a.frame ?? `${nameOf(a.code, rules)}-${army(a.code)}-${low ? 1 : 0}`, x + Math.round(a.dx), y + Math.round(a.dy - a.lift), a.flip, a.look, a.gone);
  }

  // ---- marks: the shapes and colours of the match ---------------------------------------------------------------------
  const square = (sq: number) => { const c = cell(sq); return [LEFT + c.x * SIZE, TOP + c.y * SIZE] as const; };
  const tint = (sq: number, colour: string) => { const [x, y] = square(sq); g.fillStyle = colour; g.fillRect(x, y, SIZE, SIZE); };
  const seen = (sq: number) => { const c = cell(sq); return c.x >= 0 && c.x < FILES && c.y >= 0 && c.y < RANKS; };
  function corners(sq: number, colour: string, inset: number): void {
    const [X, Y] = square(sq), n = SIZE - inset, arm = 15, thick = 4;
    for (const [c, m] of [[LINE, 1], [colour, 0]] as const) for (const right of [0, 1]) for (const low of [0, 1]) {
      const x = right ? n - arm : inset, y = low ? n - thick : inset, vx = right ? n - thick : inset, vy = low ? n - arm : inset;
      rect(X + x - m, Y + y - m, arm + 2 * m, thick + 2 * m, c); rect(X + vx - m, Y + vy - m, thick + 2 * m, arm + 2 * m, c);
    }
  }
  /** Where the chosen figure can go: the dot of the match (turn-guides.ts). A card or a power has the same dot in its own teal. */
  function dot(sq: number, card: boolean, more: number): void {
    const [X, Y] = square(sq), c = Math.floor(SIZE / 2);
    for (const [r, ink] of [[9 + more, '#102d34'], [8 + more, card ? TEAL : '#e8e6bd'], [4 + more, card ? '#0b3a40' : '#166268']] as const) disc(X + c, Y + c, r, ink);
  }
  const line = (a: number, b: number, colour: string, from: number, to: number, run = 0) => ray(cell(a), cell(b), colour, from, to, run);
  function ray(p: { x: number; y: number }, q: { x: number; y: number }, colour: string, from: number, to: number, run = 0): void { // blocks along a line of attack
    const [ax, ay] = [LEFT + (p.x + .5) * SIZE, TOP + (p.y + .62) * SIZE], [bx, by] = [LEFT + (q.x + .5) * SIZE, TOP + (q.y + .62) * SIZE], long = Math.hypot(bx - ax, by - ay);
    for (let d = 30 + Math.floor(run) % 13; d < long - 24; d += 13) { const k = d / long; if (k < from || k > to) continue; pen.block(ax + (bx - ax) * k, ay + (by - ay) * k, 8, LINE); pen.block(ax + (bx - ax) * k, ay + (by - ay) * k, 6, colour); }
  }

  // ---- the tray under the board -----------------------------------------------------------------------------------------
  const trayTop = TOP + RANKS * SIZE + SLAB;
  const cards = clip.hand ?? [], CARD = { w: 50, h: 66 }, [FIRST, NEXT] = cards.length > 3 ? [33, 54] : [42, 64]; // four cards stand closer
  /** The middle of a control of the tray. */
  function controlAt(spot: string): readonly [number, number] {
    const own = more.controlAt(spot); if (own) return own;
    if (spot === 'end') return [WIDTH - 72, trayTop + 40];
    if (spot === 'power') return [58, trayTop + 40];
    if (spot === 'undo') return [WIDTH - 179, trayTop + 40];
    if (spot[0] === '=' && script.marks.some(m => m.asks)) { const [x, y] = choiceAt(script.marks.find(m => m.asks)!.asks!.indexOf(typeAsked(spot))); return [x + 38, y + 44]; }
    const i = Math.max(0, cards.indexOf(spot as never)); return [FIRST + i * NEXT, trayTop + 42];
  }
  /** Where the figure `i` of a choice stands. */
  const choiceAt = (i: number) => { const m = script.marks.find(m => m.asks)!; return choiceSpot(i, m.asks!.length, ...square(m.sources[0]), SIZE, WIDTH); };
  // Read the room's surface once, including when the clip is in a short Guide window.
  const stone = canvas.ownerDocument?.defaultView?.getComputedStyle(canvas.ownerDocument.documentElement).getPropertyValue('--px-stone').trim();
  function plaque(word: string, x: number, y: number, w: number, h: number, on: boolean, pressed: boolean): void { // the gold plaque of End turn, the steel one of Undo, or their dark rest state
    const steel = word === 'Undo', [base, high, low] = on ? steel ? ['#5b6b86', '#93a7c6', '#36425a'] : ['#efab2f', '#ffd768', '#b06a1d'] : ['#343443', '#4b4b5c', '#23222f'], dy = pressed ? 2 : 0;
    rect(x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 5, LINE); rect(x - w / 2, y - h / 2 + dy, w, h, base); rect(x - w / 2, y - h / 2 + dy, w, 2, high); rect(x - w / 2, y + h / 2 - 3 + dy, w, 3, low); rect(x - w / 2, y - h / 2 + dy, 2, h - 3, high);
    write(word, Math.round(x - wideOf(word) / 2), y - 8 + dy, on ? steel ? '#ffffff' : LINE : stone ? '#a3b4e0' : '#77778a');
  }
  function wideOf(word: string): number { return [...word].reduce((s, c) => s + FONT[c][0].length + 1, -1) * 2; }
  function write(word: string, x: number, y: number, ink: string): void {
    if (words) for (const c of word) { FONT[c].forEach((row, j) => [...row].forEach((bit, i) => { if (bit === '1') rect(x + i * 2, y + j * 2, 2, 2, ink); })); x += (FONT[c][0].length + 1) * 2; }
  }
  function trayBase(x: number, w: number, inset = 6): void {
    rect(x, trayTop + inset, w, TRAY - inset, stone || '#6f3519');
    if (stone) return;
    for (const [y, c] of [[27, '#5a2a14'], [28, '#824222'], [52, '#5a2a14'], [53, '#824222']] as const) rect(x, trayTop + y, w, 1, c);
  }
  function tray(t: number): void {
    if (script.tray === 'none') return;
    trayBase(0, WIDTH, 0); rect(0, trayTop, WIDTH, 4, '#4b5560'); rect(0, trayTop, WIDTH, 1, '#7d8b92'); rect(0, trayTop + 4, WIDTH, 1, LINE);
    if (!stone) for (let i = 0; i < 16; i++) rect(noise(i + 3) * WIDTH, trayTop + 8 + Math.floor(noise(i * 5 + 1) * 60), 10 + Math.floor(noise(i) * 22), 1, i % 2 ? '#5f2d16' : '#7d3d1f');
    const say = clip.says?.filter(l => t >= l[0]).at(-1)?.slice(1) as string[] | undefined ?? clip.say;
    if (!STRIP) say?.forEach((line, i, all) => { const from = script.tray === 'cards' ? 14 + cards.length * NEXT : script.tray === 'power' ? 90 : 18; const step = all.length > 2 ? 20 : 24; write(line, from, trayTop + 42 - all.length * step / 2 + i * step, '#fff3e0'); });
    if (script.plays.some(p => p.bite) || live && script.start.board.some((c, sq) => (c & 15) === 11 && seen(sq) && colorOf(c) === ME)) { // the Beast has three captures in a turn: each one fills a stone, and End turn empties them
      const ended = script.taps.some(p => p.spot === 'end' && t >= p.at + 200), bites = script.plays.flatMap((p, i) => p.mine && p.bite && t >= p.at + plans.get(i)!.hits[0] ? [p.at + plans.get(i)!.hits[0]] : []);
      for (const i of [0, 1, 2]) { const full = !ended && i < bites.length, big = full && t - bites[i] < 160 ? 3 : 0, X = (live ? 254 : 132) + i * 30 - big, Y = trayTop + 29 - big, w = 22 + 2 * big; rect(X, Y, w, w, LINE); rect(X + 2, Y + 2, w - 4, w - 4, big ? '#ffffff' : full ? RED : '#5a2a14'); if (full && !big) rect(X + 2, Y + 2, w - 4, 3, '#ff7a5c'); }
    }
    const chosen = lit(t), press = (spot: string) => script.taps.some(p => p.spot === spot && t >= p.at && t < p.at + 130);
    const spent = script.plays.find(p => p.mine && (p.move.power || p.move.via) && t >= p.at), turn = script.taps.find(p => p.spot === 'end');
    if (script.tray === 'power') {
      const [x, y] = controlAt('power'), name = nameOfPower(clip), picture = art.picture(name), on = !!chosen || usesAllowed(clip.kings![0]!.power, rules.rules) === null && (script.marks.some(m => t >= m.from && t < m.to) || script.plays.some(p => p.mine && t >= p.at - 90 && t < p.at + p.ms)); g. /* an always-on power lights up while it changes a move */imageSmoothingEnabled = false;
      if (on) for (const [r, c] of [[29, LINE], [28, '#ffd768'], [25, LINE]] as const) disc(x, y, r, c);
      if (picture) g.drawImage(picture, x - 22, y - 22 + (press('power') ? 2 : 0), 44, 44);
      const uses = usesAllowed(clip.kings![0]!.power, rules.rules) ?? 0; // one stone for each use: a spent one goes dark, and with the last one the medal
      for (let i = 0; i < uses; i++) { const X = x + 32, Y = y - 6 * uses + i * 14; rect(X, Y, 12, 12, LINE); rect(X + 2, Y + 2, 8, 8, i >= (spent ? 1 : 0) ? '#ffd768' : '#5a2a14'); }
      if (spent && uses === 1) disc(x, y, 23, 'rgba(42,26,28,.62)');
    }
    if (script.tray === 'cards') cards.forEach((card, i) => {
      const [x, y] = controlAt(card), mine = chosen === card, played = script.plays.find(p => p.mine && (p.move.via ?? p.move.power) === tagOf(card)), gone = played ? clamp((t - played.at) / 320) : 0, lock = script.locks.find(l => l.card === card), woke = lock ? t - lock.until : -1, jolt = script.taps.some(p => p.rests && p.spot === card && t >= p.at && t < p.at + 300) ? [-3, 3, -2, 2][Math.floor(t / 50) % 4] : 0, X = x - CARD.w / 2 + jolt, Y = y - CARD.h / 2;
      if (clip.rival) slot(X, Y); if (gone >= 1) return;
      const up = (mine ? 7 : woke >= 0 && woke < 460 ? Math.round(9 * Math.sin(Math.PI * woke / 460)) : 0) - (press(card) ? 3 : 0) + Math.round(gone * -70) + pair(t, i); g.save(); g.beginPath(); g.rect(0, trayTop + (mine || gone ? -8 : 5), WIDTH, TRAY + 8); g.clip(); if (card === 'MirrorB') glass(X, Y - up, t, mine); else paint(card, X, Y - up, mine || woke >= 0 && woke < 700 && Math.floor(woke / 90) % 2 < 1); if (lock && woke < 0) { rect(X, Y - up, CARD.w, CARD.h, 'rgba(30,20,34,.62)'); drawLock(rect, X + CARD.w / 2 - 7, Y + CARD.h / 2 - 10); } if (woke >= 0 && woke < 90) rect(X + 3, Y - up + 3, 44, 58, '#fffdeb'); g.restore();
    });
    const over = script.ends.find(e => t >= e.at + 500 && t < e.until); if (over && !live) (over.mate ? ['Checkmate:', 'you win.'] : ['No check:', 'draw.']).forEach((line, i) => write(line, 18, trayTop + 18 + i * 24, over.mate ? '#ffd768' : '#fff3e0'));
    const last = script.plays.filter(p => p.mine && t >= p.at + p.ms * .7).at(-1), done = !!last && !last.back && !script.taps.some(e => e.spot === 'end' && e.at > last.at && t >= e.at + 160);
    if (turn && !live) plaque('End turn', ...controlAt('end'), 110, 34, done, press('end'));
    if (script.dangers.length) plaque('Undo', ...controlAt('undo'), 74, 34, done, press('undo'));
    lostRook(script, t, live ? LOST : [cards.length * NEXT + 52, trayTop + 66], footOf, cell, (code, x, y, gone) => put(`${nameOf(code, rules)}-${army(code)}-0`, x, y, false, 'silver', gone));
  }
  function paint(card: string, X: number, Y: number, chosen: boolean): void {
    rect(X, Y, CARD.w, CARD.h, LINE); rect(X + 1, Y + 1, CARD.w - 2, CARD.h - 2, '#fbe6c6'); rect(X + 1, Y + CARD.h - 4, CARD.w - 2, 3, '#d9b98f');
    const picture = art.picture(`card-${card.toLowerCase()}`); g.imageSmoothingEnabled = false; if (picture) g.drawImage(picture, ...cardCrop(card), X + 3, Y + 3, 44, 58);
    if (chosen) frame(X, Y);
  }
  function frame(X: number, Y: number, more = 0): void { for (const right of [0, 1]) for (const low of [0, 1]) { const cx = right ? X + CARD.w + more - 9 : X - 3, cy = low ? Y + CARD.h + more - 9 : Y - 3; rect(cx, low ? cy + 8 : cy, 12, 4, '#ffd768'); rect(right ? cx + 8 : cx, cy, 4, 12, '#ffd768'); } }
  let copy: HTMLCanvasElement | undefined;
  /** Mirror: from the tap on it, its glass shows the other card. */
  function glass(X: number, Y: number, t: number, chosen: boolean): void {
    const u = t - (script.taps.find(p => p.spot === 'MirrorB')?.at ?? Infinity), other = cards.find(c => c !== 'MirrorB')!, picture = art.picture(`card-${other.toLowerCase()}`); paint('MirrorB', X, Y, false);
    if (u >= 0 && picture) { const slide = Math.round(44 * (1 - ease(u / 520))); g.save(); g.beginPath(); g.rect(X + 3, Y + 3, 44, 58); g.clip(); g.drawImage(copy ??= mirrored(canvasOf(44, 58), picture, other), X + 3 + slide, Y + 3); if (slide) rect(X + 1 + slide, Y + 3, 3, 58, '#ffffff'); g.restore(); if (!slide) for (let j = 0, shine = Math.floor(u / 14) % 130 - 20; j < 58; j++) { const x = shine - (j >> 1); if (x >= 0 && x < 40) rect(X + 3 + x, Y + 3 + j, 4, 1, '#ffffff'); } }
    if (chosen) frame(X, Y); if (u >= 0 && u < 760) { const [x, y] = controlAt(other); frame(x - CARD.w / 2, y - CARD.h / 2); } // this one is copied
  }
  /** The place of a card that is gone. */
  const slot = (X: number, Y: number) => { rect(X, Y, CARD.w, CARD.h, LINE); rect(X + 2, Y + 2, CARD.w - 4, CARD.h - 4, '#4a2413'); };
  /** At the start the same card of both players hops at the same time, one pair after the other. */
  const pair = (t: number, i: number) => clip.rival && t >= 200 + i * 260 && t < 420 + i * 260 ? 5 : 0;
  /** The opponent's hand or his power, on the far side of the board. */
  function rivalSide(t: number): void {
    rect(0, 0, WIDTH, STRIP, '#3d2a3a'); for (const y of [21, 47]) rect(0, y, WIDTH, 1, '#2c1d2b'); rect(0, STRIP - 4, WIDTH, 4, '#4b5560'); rect(0, STRIP - 1, WIDTH, 1, LINE);
    if (clip.rival) {
      const turn = script.plays.find(p => !p.mine && (p.move.via ?? p.move.power));
      g.save(); g.beginPath(); g.rect(0, 0, WIDTH, STRIP - 4); g.clip();
      cards.forEach((card, i) => {
        const X = controlAt(card)[0] - CARD.w / 2, own = turn && tagOf(card) === (turn.move.via ?? turn.move.power), gone = own ? clamp((t - turn.at) / 320) : 0, up = own && t >= turn.at - 800; slot(X, 5); if (gone < 1) paint(card, X, 5 + (up ? 3 : 0) + pair(t, i) - Math.round(gone * 76), !!up);
      });
      g.restore();
    } else { // it lights up while it changes a move of his
      const picture = art.picture(nameOfPower(clip, 1)), [x, y] = [36, 28], on = script.plays.some(p => !p.mine && !p.fresh && t >= p.at - 300 && t < p.at + p.ms + 200); if (on) for (const [r, c] of [[26, LINE], [25, '#ff7a5c'], [23, LINE]] as const) disc(x, y, r, c); if (picture) g.drawImage(picture, x - 22, y - 22, 44, 44);
    }
    clip.say?.forEach((line, i) => write(line, clip.rival ? 14 + cards.length * NEXT : 74, STRIP / 2 - 21 + i * 24, '#fff3e0'));
  }
  /** The card that is chosen at `t`. */
  const lit = (t: number) => script.marks.some(m => m.armed && t >= m.from && t < m.to) ? script.taps.filter(p => p.at <= t && p.square === undefined).at(-1)?.spot : undefined;
  const areaCard = clip.hand?.find(c => AREAS[c] && script.taps.some(p => p.spot === c && !p.rests)), chosenArea = areaCard ? AREAS[areaCard]! : [];
  function disc(x: number, y: number, r: number, colour: string): void { for (let d = -r; d <= r; d++) { const half = Math.round(Math.sqrt(r * r - d * d)); rect(x - half, y + d, 2 * half, 1, colour); } }

  const more = extras(script, { trayBase, rect, put, write, wideOf, disc, font: FONT, board: [LEFT, TOP, FILES * SIZE, RANKS * SIZE], WIDTH, top: trayTop, tray: TRAY });

  // ---- the hand ------------------------------------------------------------------------------------------------------------
  const spotAt = (i: number): readonly [number, number] => { const tap = script.taps[i]; if (tap.square === undefined) return controlAt(tap.spot); const [x, y] = square(tap.square); return [x + 36, y + 40]; };
  const ringAt = ([cx, cy]: readonly [number, number], k: number) => { const r = 8 + Math.round(16 * k); for (let a = 0; a < 16; a++) pen.block(cx + Math.cos(a / 16 * 6.283) * r, cy + Math.sin(a / 16 * 6.283) * r * .8, k < .5 ? 4 : 2, k < .6 ? '#ffffff' : '#ffe9ae'); };
  const REST = [WIDTH - 50, height + 8] as const, REACH = 420;
  /** In the player's turn a lost piece waits at the right end of the tray, after the words. */
  const LOST = [324, trayTop + 66] as const;
  let posed = false; // a still: a finger that is on its way points at nothing, so it is not there
  function hand(t: number): void {
    const i = script.taps.findIndex(p => t < p.at + 40), taps = script.taps, foe = script.plays.find(p => !p.mine && t >= p.at - 250 && t < p.at + p.ms);
    // Between two taps the hand waits a little below the last one, so that it covers nothing.
    const away = (n: number): readonly [number, number] => { if (n < 0) return REST; const [x, y] = spotAt(n), next = taps[n + 1]; if (!next || script.plays.some(p => !p.mine && p.at > taps[n].at && p.at < next.at)) return REST; return [x + 15, Math.min(height - 24, y + 22)]; };
    const last = i < 0 ? taps.length - 1 : i - 1, p = away(last), back = taps[last] ? ease((t - taps[last].at - 160) / 260) : 1, here = taps[last] ? spotAt(last) : REST;
    let x = here[0] + (p[0] - here[0]) * back, y = here[1] + (p[1] - here[1]) * back;
    if (i >= 0) { const go = ease((t - taps[i].at + REACH) / (REACH - 60)), q = spotAt(i); x += (q[0] - x) * go; y += (q[1] - y) * go; }
    const now = taps.find(tap => t >= tap.at - 20 && t < tap.at + 130), touched = taps.filter(tap => t >= tap.at).at(-1);
    if (touched && t < touched.at + 280) ringAt(spotAt(taps.indexOf(touched)), (t - touched.at) / 280);
    if (foe || y > height || posed && !taps.some(p => Math.abs(t - p.at) < 330)) return; const X = Math.round(x) - 8, Y = Math.round(y) + (now ? 0 : -5);
    glyph(HAND, X, Y);
  }

  /** The player's own finger: a ring where it taps, a pale copy of what it carries, and the one glow of the next tap. */
  function finger(t: number, { glow, held, aims }: Live): void {
    if (aims && t >= aims.at) for (const to of aims.on.map(squareOf)) { const k = posed ? 1 : (t - aims.at) / 320; line(aims.from, to!, RED, 0, k); if (k >= 1) corners(to!, RED, 2); }
    const tap = script.taps.filter(p => t >= p.at && p.spot !== 'end').at(-1); if (tap && !posed && t < tap.at + 280) ringAt(spotAt(script.taps.indexOf(tap)), (t - tap.at) / 280);
    if (glow && t >= glow.at && (glow.stays || t < glow.at + 1300)) {
      const sq = squareOf(glow.spot), k = glow.stays ? .3 : Math.round(Math.sin(Math.PI * (t - glow.at) / 1300) * 5) / 5, out = glow.stays ? 0 : Math.round(9 * (1 - ease((t - glow.at) / 420)));
      if (sq !== undefined) { const [x, y] = square(sq); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,205,90,${.55 * k})`; g.fillRect(x, y, SIZE, SIZE); g.globalCompositeOperation = 'source-over'; if (k) corners(sq, '#ffd768', 2 - out); }
      else if (k) { const [x, y] = controlAt(glow.spot); if (glow.spot === 'power') for (const r of [27, 28, 29]) for (let a = 0; a < 40; a++) pen.block(x + Math.cos(a / 40 * 6.283) * (r + out), y + Math.sin(a / 40 * 6.283) * (r + out), 3, '#ffd768'); else frame(x - CARD.w / 2 - out, y - CARD.h / 2 - out, 2 * out); }
    }
    if (!held) return; const sq = squareOf(held.spot);
    if (sq !== undefined) { const c = script.end.board[sq]; if (c) put(`${nameOf(c, rules)}-${army(c)}-0`, held.x, held.y + 6, false, 'plain', 3); }
    else if (held.spot === 'power') { const picture = art.picture(nameOfPower(clip)); if (picture) g.drawImage(picture, Math.round(held.x) - 22, Math.round(held.y) - 40, 44, 44); }
    else paint(held.spot, Math.round(held.x) - CARD.w / 2, Math.round(held.y) - CARD.h, true);
  }

  // ---- one moment ----------------------------------------------------------------------------------------------------------
  function sceneOf(pos: Position): Scene {
    const shields = shieldsOf(pos), actors: Actor[] = [];
    pos.board.forEach((code, sq) => { if (!code || !seen(sq)) return; const c = cell(sq), a: Actor = { code, sq, x: c.x, y: c.y, dx: 0, dy: 0, lift: 0, flip: false, look: 'plain', gone: 0, hidden: false, covers: (shields.get(sq) ?? []).map(kind => ({ kind, grow: 1, melt: 0 })) }; face(a, colorOf(code) ? -1 : 1); actors.push(a); });
    return { actors, ground: [], props: [], sparks: [], shake: { x: 0, y: 0 } };
  }
  function scene(t: number): void {
    beat = Math.floor(t / BREATH); const now = script.plays.findIndex(p => t >= p.at && t < p.at + p.ms), past = script.plays.filter(p => t >= p.at + p.ms).at(-1), play = script.plays[now];
    const s = sceneOf(play ? play.before : past ? past.after : script.start); if (play) plans.get(now)!.draw(t - play.at, s); more.pose(t, s); quiver = s.shake;
    // A figure that has struck keeps its side.
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.imageSmoothingEnabled = false; g.fillStyle = '#14191f'; g.fillRect(0, 0, WIDTH, height); g.drawImage(floor, quiver.x, quiver.y);
    frameOf(t); const mark = withHand ? script.marks.find(m => t >= m.from && t < m.to) : undefined, pulse = live?.nudge !== undefined && t >= live.nudge && t < live.nudge + 260 ? 4 : Math.floor(t / 170) % 2;
    if (mark?.selected !== undefined) tint(mark.selected, 'rgba(255,196,64,.62)');
    if (mark?.selected !== undefined && lit(t) === 'Control') { const c = cell(mark.selected), [x, y] = [LEFT + (c.x - 1) * SIZE, TOP + (c.y - 1) * SIZE], end = 3 * SIZE; // only a neighbour can lend its move
      for (let d = 0; d < end; d += 16) for (const [X, Y, w, h] of [[x + d, y, 10, 3], [x + d, y + end - 3, 10, 3], [x, y + d, 3, 10], [x + end - 3, y + d, 3, 10]] as const) if (X >= LEFT && Y >= TOP && X < LEFT + FILES * SIZE && Y < TOP + RANKS * SIZE) rect(X, Y, w, h, TEAL); }
    for (const p of script.taps) if (p.no !== undefined && t >= p.at + 60 && t < p.at + 360) { const a = s.actors.find(f => f.sq === p.no); if (a) a.dx = [-3, 3, -3, 3, -2, 2][Math.floor((t - p.at - 60) / 50)] ?? 0; }
    if (chosenArea.length && lit(t) === areaCard) { // the only squares where this card works: they burn inside one frame
      const own = chosenArea.filter(seen), at = own.map(square), x0 = Math.min(...at.map(p => p[0])), y0 = Math.min(...at.map(p => p[1])), x1 = Math.max(...at.map(p => p[0])) + SIZE, y1 = Math.max(...at.map(p => p[1])) + SIZE;
      for (const q of own) tint(q, 'rgba(196,60,20,.5)');
      for (const [c, m] of [[LINE, 2], ['#ff8a2a', 0]] as const) for (const [x, y, w, h] of [[x0, y0, x1 - x0, 5], [x0, y1 - 5, x1 - x0, 5], [x0, y0, 5, y1 - y0], [x1 - 5, y0, 5, y1 - y0]] as const) rect(x + (w > 5 ? 0 : m ? -1 : 0), y + (h > 5 ? 0 : m ? -1 : 0), w + (w > 5 ? 0 : m), h + (h > 5 ? 0 : m), c);
      own.forEach((q, i) => { const c = cell(q); if (own.some(s => cell(s).y > c.y)) return; for (const s of [-1, 1]) pen.fx(`burn-column-${(beat * 2 + i + (s > 0 ? 1 : 0)) % 2}`, ...((p: readonly [number, number]) => [p[0] + s * 17, p[1] + 4] as const)(footOf(c.x, c.y))); });
    }
    farHalf(script, t, rect, square, posed);
    const over = script.ends.find(e => t >= e.at && t < e.until), king = over && s.actors.find(a => a.sq === over.king);
    if (over && king) { // each square round the king gets a cross. With check he falls; without it he only shakes his head
      const u = t - over.at, wait = over.mate ? 420 : 0; if (over.mate) { line(over.by, over.king, RED, 0, u / 300); s.sparks.push(pen => { const [x, y] = pen.foot(king.x, king.y); if (u > 300 && u < 420) { pen.star(x, y - 28, 11, '#f2b73d'); pen.star(x, y - 28, 5, '#fdf3dc'); } }); }
      const round = [-9, -8, -7, -1, 1, 7, 8, 9].map(step => over.king + step).filter(q => q >= 0 && q < 64 && Math.abs((q & 7) - (over.king & 7)) < 2 && seen(q) && q !== over.by);
      round.forEach((q, i) => { const own = u - wait - 200 - i * 170; if (own >= 0) s.sparks.push(() => { const [x, y] = square(q); glyph(CROSS, x + 24, y + 24 - (own < 60 ? 0 : own < 120 ? 4 : 2)); }); });
      if (u > wait + 100 && u < wait + 700) king.dx = [-3, 3, -3, 3, -2, 2][Math.floor(u / 50) % 6];
      const fallen = u - wait - 800; if (over.mate && fallen > 0) { king.look = fallen < 90 ? 'white' : 'plain'; king.gone = Math.min(8, Math.floor(clamp((fallen - 90) / 420) * 8)); }
    }
    for (const d of script.dangers) if (t >= d.at && t < d.until - (posed ? 0 : 450)) line(d.from, d.to, RED, 0, (t - d.at) / 260); // not the red corners: those say what I can capture
    for (const c of script.checks) if (t >= c.at && t < c.until) line(c.from, c.to, RED, 0, posed ? 1 : (t - c.at) / 420, Math.max(0, t - c.at - 420) / 60); // it runs until a move ends the check
    for (const p of script.taps) if (p.by && t >= p.at + 80 && t < p.at + (p.shut ? 1640 : 1100)) { // why it cannot go there, and what else is closed
      const u = t - p.at, closed = p.shut ?? [p.king!]; for (const by of p.by) for (const q of closed) line(by, q, RED, 0, (u - 80) / 260);
      if (p.shut && (u < 1500 || u % 80 < 40)) closed.forEach((q, i) => { if (seen(q) && u > 260 + i * 90) s.sparks.push(() => { const [x, y] = square(q); glyph(CROSS, x + 24, y + 24); }); });
    }
    for (const a of s.actors) if (!a.hidden && !a.gone && colorOf(a.code) === ME && script.plays.some(p => p.shelters?.includes(a.sq) && t >= p.at + p.ms)) shelter(a, s); // it lasts as long as the king stays
    for (const a of s.actors) if (!a.hidden && !(a.gone > 5) && !a.sunk) shade(a);
    for (const draw of s.ground) draw(pen);
    if (clip.threat && (!script.plays[0] || t < script.plays[0].at)) { const k = (t % 900) / 900 * 1.5; line(sq(clip.threat[0]), sq(clip.threat[1]), RED, 0, t > 650 ? 1 : k); }
    if (mark?.lender !== undefined && mark.selected !== undefined) { // blocks run from the friend that lends its move to the figure that borrows it
      const k = (t - mark.from) / 420, a = s.actors.find(f => f.sq === mark.lender); corners(mark.lender, '#ffffff', 3 + pulse); if (a && t - mark.from < 260) a.look = Math.floor((t - mark.from) / 65) % 2 ? 'plain' : 'silver';
      line(mark.lender, mark.selected, '#ffffff', 0, k, (t - mark.from) / 60);
    }
    for (const a of s.actors) for (const c of a.covers) coverOf(a, c, s);
    [...s.actors.map((a, i) => ({ front: !!a.front, y: a.y, draw: () => drawActor(a, i) })), ...s.props.map(p => ({ front: !!p.front, y: p.y, draw: () => p.draw(pen) }))].sort((p, q) => Number(p.front) - Number(q.front) || p.y - q.y).forEach(p => p.draw());
    cardMarks({ script, t, s, rect, square, size: SIZE, choiceAt, choice: withHand ? mark : undefined, figure: (type, x, y) => put(`${nameOf(type, rules)}-white-${beat % 4 > 1 ? 1 : 0}`, x, y) });
    if (mark?.pays && mark.selected !== undefined && t > mark.to - 620) { corners(mark.selected, RED, 2 + pulse); line(mark.selected, script.taps.find(p => p.at === mark.to)!.square!, RED, 0, 1); } // both will leave
    if (mark?.selected !== undefined && areaCard && lit(t) === areaCard) { const to = script.taps.find(p => p.at === mark.to)?.square; if (to !== undefined) line(mark.selected, to, RED, 0, (t - mark.from - 200) / 420); } // it goes there like a queen
    if (mark) { for (const q of mark.sources) if (seen(q)) { if (s.actors.some(a => a.sq === q)) corners(q, TEAL, 3 + pulse); else dot(q, true, pulse); } for (const q of mark.moves) if (seen(q)) { if (s.actors.some(a => a.sq === q)) corners(q, TEAL, 2 + pulse); else dot(q, !!mark.armed, pulse); } for (const q of mark.captures) if (seen(q)) corners(q, RED, 2 + pulse); }
    const no = script.taps.find(p => p.no !== undefined && t >= p.at && t < p.at + 1100); // this figure cannot go there: a red cross, and it shakes its head
    if (no && !no.shut) { const [x, y] = square(no.square!), u = t - no.at; if (u < 940 || u % 80 < 40) glyph(CROSS, x + 6, y + 4 - (u < 60 ? 0 : u < 120 ? 4 : 2)); }
    for (const draw of s.sparks) draw(pen);
    stepNumbers(script, t, rect, square);
    tray(t); more.draw(t); if (STRIP) rivalSide(t);
    const ghost = (code: number, x: number, y: number, gone: number) => put(`${nameOf(code, rules)}-${army(code)}-0`, x, y, false, 'silver', gone), loss = script.plays[0];
    lostPiece(script, t, live ? LOST : [cards.length ? 180 : 162, trayTop + 66], footOf, cell, ghost);
    if (live && loss && !script.plays.some(p => p.mine) && t >= loss.at + loss.ms && loss.move.captures.length) { const since = posed ? 320 : t - loss.at - loss.ms; ghost(loss.before.board[loss.move.captures[0]], LOST[0], LOST[1] - (since < 320 ? Math.round(14 * (1 - since / 320)) : 0), since < 320 ? 6 - 2 * Math.floor(since / 107) : 0); } // the player sees what can come back
    if (live) finger(t, live); else if (withHand) hand(t);
  }
  /** The edge of the board is gold in the player's turn and red in the opponent's. */
  function frameOf(t: number): void {
    const done = script.taps.filter(p => p.spot === 'end' && t >= p.at + 200).at(-1), reply = script.plays.find(p => !p.mine && done && p.at > done.at), foe = opens(script, t) || !live && !!done && !(script.offer && t >= script.offer.until) && (!reply || t < reply.at + reply.ms - (reply.melts ?? 0)), [ink, high] = foe ? ['#c8323c', '#ff7a5c'] : ['#d0973a', '#ffd768'], X = LEFT - 4, Y = TOP - 4, W = FILES * SIZE + 8, H = RANKS * SIZE + 8;
    for (const [x, y, w, h] of [[X, Y, W, 3], [X, Y + H - 3, W, 3], [X, Y, 3, H], [X + W - 3, Y, 3, H]] as const) rect(x, y, w, h, ink); rect(X, Y, W, 1, high); rect(X, Y, 1, H, high);
  }
  const sq = (name: string) => name.charCodeAt(0) - 97 + 8 * (name.charCodeAt(1) - 49), squareOf = (spot: string) => /^[a-h][1-8]$/.test(spot) ? sq(spot) : undefined;
  function coverOf(a: Actor, c: Actor['covers'][number], s: Scene): void {
    if (a.hidden || c.grow <= 0) return; const [x0, y0] = footOf(a.x, a.y), x = x0 + Math.round(a.dx), y = y0 + Math.round(a.dy), m = Math.max(c.melt, a.gone / 8), tick = beat + a.sq;
    if (c.kind === 'ward') { pen.fx(`freeze-floor-${m > .3 ? 5 : Math.floor(c.grow * 3.99)}`, x, y, Math.floor(m * 8)); s.props.push({ front: a.front, y: a.y + .01, draw: () => { if (m < 1) pen.fx(`icewall-${c.grow < 1 ? [0, 1, 2, 2][Math.floor(c.grow * 4)] : m > .5 ? 5 : m ? 4 : 3}`, x, y - a.lift, m > .7 ? Math.floor((m - .7) / .3 * 8) : 0); } }); }
    if (c.kind === 'freeze') { if (m < .3) a.look = 'ice'; a.crouch = false; pen.fx(`freeze-floor-${m > .3 ? 5 : 3}`, x, y, Math.floor(m * 8)); s.props.push({ front: a.front, y: a.y + .01, draw: () => { if (m < .3) pen.fx(`freeze-grow-${m ? 5 : 3}`, x, y - a.lift); else if (m < 1) pen.fx(`freeze-burst-${m < .65 ? 3 : 6}`, x, y - 31); } }); }
    if (c.kind === 'firewall') s.props.push({ front: a.front, y: a.y + .01, draw: () => { if (m < 1) pen.fx(`firewall-${c.grow < 1 ? Math.floor(c.grow * 3) : m ? 5 : 2 + (tick % 3 + 3) % 3}`, x, y - a.lift, m > .5 ? Math.floor((m - .5) * 16) : 0); } });
  }

  /** Draw the clip at `t` milliseconds. In its last part the start comes back, so the loop has no seam. */
  function renderAt(t: number, still = false): void {
    posed = still; const at = ((t % clip.ms) + clip.ms) % clip.ms, end = [...script.plays.filter(p => p.fresh).map(p => p.at), clip.ms].find(e => at < e)!, melt = (at - end + WIPE) / WIPE; scene(at); if (melt <= 0) return;
    // A bright bar goes over the board and leaves the start behind it: a new showing, not a figure that comes back.
    g = other.getContext('2d')!; scene(at - end); g = page; g.setTransform(1, 0, 0, 1, 0, 0); const x = Math.round(melt * (WIDTH + 8)) - 8;
    if (x > 0) g.drawImage(other, 0, 0, x, height, 0, 0, x, height); rect(x, 0, 2, height, '#ffd768'); rect(x + 2, 0, 3, height, '#fff6e2'); rect(x + 5, 0, 2, height, '#ffd768');
  }
  return { renderAt, ms: clip.ms, width: WIDTH, height, controlAt, board: { x: LEFT, y: TOP, size: SIZE, ranks: RANKS }, trayTop, hits: script.plays.flatMap((p, i) => plans.get(i)!.hits.map(h => p.at + h)) };
}
const MEDAL: Record<string, string> = { IceWall: 'ice-wall', HolyLight: 'holy-light', DeathTouch: 'death-touch' };
const nameOfPower = (clip: Clip, side = 0) => { const p = clip.kings?.[side]?.power ?? ''; return `medal-${MEDAL[p] ?? p.toLowerCase()}`; };
/** The three moments for a player who wants no motion: what is there, what I choose, what comes of it. */
export function stillsOf(script: Script): [number, number, number] {
  const target = script.taps.filter(p => p.square !== undefined && p.no === undefined).at(-1)!, end = script.taps.at(-1)!; // the finger is on the square, then on End turn
  return script.clip.stills ? [...script.clip.stills] : [0, target.at - 20, end.at - 20];
}
/** The files that a clip needs beside the figures. */
export const picturesOf = (clip: Clip): string[] => [...(clip.hand ?? []).map(c => `card-${c.toLowerCase()}`), ...[0, 1].flatMap(side => clip.kings?.[side] ? [nameOfPower(clip, side)] : [])];
