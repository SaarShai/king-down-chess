import './letters.css';

/** THE LETTERS OF THE GAME: one set for every page, cut once on the dot grid (dots.ts) and never drawn from a font here. One dot is one CSS pixel, two by two on a Retina screen.
 * Saar called them right on 26 December: round, strong, with small feet, one dot always one colour. His pictures hold two weights of them, so there are two here:
 * `strong` on the match and on its endings, `bold` on every other page. `regular` is for the small lines of a page.
 * The drawing is STIX Two Text (public/fonts/OFL-STIXTwo.txt), cut to the measures of those pages. The gaps are whole dots, and the same pair always has the same gap.
 * `write` sets words on a canvas. `inscribe` sets them on a button or a heading, which keeps its own text for a screen reader. */
export type Face = 'strong' | 'bold' | 'regular';
/** White between two letters, in parts of a dot, and between two words, in parts of the size. Heavier letters stand closer. On the match the white at the sides of the letters is added to that of the word, on the pages it is a part of it. */
const WHITE = { strong: { air: -.55, word: .27, sides: 1 }, bold: { air: .25, word: .32, sides: 0 }, regular: { air: .25, word: .32, sides: 0 } } as const satisfies Record<Face, { air: number; word: number; sides: 0 | 1 }>;
interface Letter { w: number; h: number; /** Rows of the letter above its line. */ top: number; on: Uint8Array; left: number; right: number }
type Cut = Map<string, Letter>;
const cuts = new Map<string, Cut>();
let coming: Promise<void> | undefined;

/** Reads the cut letters: `open` with the module of them, for a test; `ready` brings that module once. */
export function open({ CHARS, SIDES, CUTS }: typeof import('./dots')): void {
  const chars = [...CHARS], bytes = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  for (const [name, data] of Object.entries(CUTS)) {
    const from = bytes(data), sides = SIDES[name.startsWith('regular') ? 'regular' : 'bold'], cut: Cut = new Map(); let at = 0;
    chars.forEach((c, n) => {
      const w = from[at++], h = from[at++], top = from[at++] - 64, on = new Uint8Array(w * h);
      for (let i = 0; i < on.length; i++) on[i] = from[at + (i >> 3)] >> (7 - (i & 7)) & 1;
      at += Math.ceil(on.length / 8); cut.set(c, { w, h, top, on, left: sides[n * 2] / 1000, right: sides[n * 2 + 1] / 1000 });
    });
    cuts.set(name, cut);
  }
}
/** Asks for the letters. Every page waits for them before it shows, so no word comes late. */
export const ready = (): Promise<void> => coming ??= import('./dots').then(open).catch(error => { coming = undefined; throw error; });
export const isReady = () => cuts.size > 0;

/** The root follows the browser's default type and mobile text adjustment. Canvas dots do not.
 * Read it when laying out a page, before the hall's zoom. Each space still needs a cut that fits. */
export function textScale(): number {
  const root = globalThis.document?.documentElement;
  return root ? Math.max(1, parseFloat(getComputedStyle(root).fontSize) / 16 || 1) : 1;
}

const sizesOf = (face: Face) => [...cuts.keys()].filter(name => name.startsWith(face)).map(name => Number(name.slice(face.length))).sort((a, b) => b - a);
/** The nearest size that is cut and not larger: letters are never stretched. */
export function sizeOf(size: number, face: Face = 'bold'): number { const all = sizesOf(face); return all.find(n => n <= size) ?? all.at(-1)!; }
const cutOf = (size: number, face: Face) => { const cut = cuts.get(`${face}${size}`); if (!cut) throw new Error(`No letters of ${size} ${face}`); return cut; };
/** True when every sign of a text is cut. A page shows any other text (a name from outside) in its normal letters. */
export const covers = (text: string): boolean => { const cut: Cut | undefined = cuts.values().next().value; return !!cut && [...text].every(c => c === ' ' || cut.has(c)); };

/** Dots between two letters: the white that their drawer left at their sides, in whole dots for this pair alone. One clear dot always stays between them, also across a corner. */
function gap(a: Letter, b: Letter, size: number, air: number): number {
  const right = new Map<number, number>(), left = new Map<number, number>();
  for (const [letter, side, from] of [[a, right, 1], [b, left, 0]] as const) for (let y = 0; y < letter.h; y++) for (let i = 0; i < letter.w; i++) if (letter.on[y * letter.w + (from ? letter.w - 1 - i : i)]) { side.set(y - letter.top, i); break; }
  let near = 99; for (const [y, free] of left) for (const by of [-1, 0, 1]) near = Math.min(near, free + (right.get(y + by) ?? 99));
  return Math.max(1 - near, Math.round((a.right + b.left) * size + air));
}
export interface Line { width: number; at: readonly (readonly [x: number, letter: Letter])[] }
const lines = new Map<string, Line>(), pairs = new Map<string, number>();
/** One line of words, from the left edge of its first dot to the right edge of its last. `air` is white between letters, in parts of a dot. */
export function line(text: string, size: number, face: Face = 'bold', air: number = WHITE[face].air): Line {
  const key = `${text}|${size}|${face}|${air}`, known = lines.get(key); if (known) return known;
  const cut = cutOf(size, face), { word, sides } = WHITE[face], at: [number, Letter][] = [], signs = [...text]; let x = 0, last: string | undefined;
  signs.forEach((c, n) => {
    const letter = cut.get(c);
    if (!letter) { if (c === ' ') x += Math.round(size * word + sides * (((cut.get(signs[n - 1])?.right ?? 0) + (cut.get(signs[n + 1])?.left ?? 0)) * size + air)); last = undefined; return; }
    if (last !== undefined) { const pair = `${last}${c}|${size}|${face}|${air}`; let white = pairs.get(pair); if (white === undefined) pairs.set(pair, white = gap(cut.get(last)!, letter, size, air)); x += white; }
    at.push([x, letter]); x += letter.w; last = c;
  });
  const made = { width: x, at }; if (lines.size > 600) lines.clear(); lines.set(key, made); return made;
}
export const widthOf = (text: string, size: number, face?: Face, air?: number): number => line(text, size, face, air).width;

/** Breaks a text into lines of at most `room` dots. A number stays with the word after it. */
export function wrap(text: string, size: number, room: number, face?: Face): string[] {
  const words = text.split(' '), out: string[] = [];
  for (let i = words.length - 2; i >= 0; i--) if (/^\d+$/.test(words[i])) words.splice(i, 2, `${words[i]} ${words[i + 1]}`);
  for (const word of words) { const longer = out.length ? `${out.at(-1)} ${word}` : word; if (out.length && widthOf(longer, size, face) <= room) out[out.length - 1] = longer; else out.push(word); }
  return out;
}
/** The largest size, from `size` down to `least`, with which a text fits into `room` in at most `most` lines. The same words get the same size on every page: give them the same numbers. */
export function fit(text: string, size: number, room: number, most = 1, face: Face = 'bold', least = 14): { size: number; lines: string[] } {
  const all = sizesOf(face).filter(n => n <= size && n >= least); let last = { size: sizeOf(least, face), lines: [text] };
  for (const n of all) { last = { size: n, lines: most > 1 ? wrap(text, n, room, face) : [text] }; if (last.lines.length <= most && last.lines.every(part => widthOf(part, n, face) <= room)) return last; }
  return last;
}

/** The colours of a letter. Metal and ink have four: the lit upper edge, the body, the lower part, the foot. A band has two. One colour is flat.
 * With an edge the letters are carved: they stand on stone, on metal or before a sky. Without one they are plain: ink on paper, or words in a quiet field. */
const RAMPS = {
  silver: ['#fffcda', '#efece7', '#c6c3c9', '#9194aa', '#170e1c'], gold: ['#fffdda', '#ffe991', '#ffd052', '#ef802a', '#361325'], cold: ['#c6bebd', '#aca6ad', '#9693a5', '#807f93', '#17111e'], hot: ['#fff0c8', '#ffb070', '#ff7a3c', '#d8401c', '#3a0d05'],
  ink: ['#211421', '#291722', '#2a1a24', '#422333'], umber: ['#613928', '#6b3829', '#693525', '#552c20'], red: ['#a72e25', '#841e28', '#781f2a', '#6c2026'],
} as const satisfies Record<string, readonly string[]>;
/** Two flat bands, as on the pages beside the hall: the upper part, the lower part, and the edge. */
const BANDS = {
  cream: ['#fffbec', '#d4e1f9', '#0d0918'], sun: ['#fff1bc', '#ffc34b', '#0d0918'], mist: ['#e2ecff', '#a2bcdf', '#0d0918'], sand: ['#f0e6cc', '#cbb088', '#09090e'], ember: ['#f0e6cc', '#f8c560', '#09090e'],
} as const satisfies Record<string, readonly [string, string, string]>;
export type Ramp = keyof typeof RAMPS;
export type Band = keyof typeof BANDS;
export type Tone = Ramp | Band | `#${string}` | readonly [upper: `#${string}`, lower: `#${string}`];
export interface Look {
  /** The height of the letters in dots; `sizeOf` tells which are cut. */
  size: number; face?: Face; tone?: Tone;
  /** The colour of the edge, or false for plain letters. Metal and the named bands bring their own; a colour of your own has none until you name it. */
  edge?: string | false; air?: number;
}
const MARGIN = 6;
const stamps = new Map<string, HTMLCanvasElement>();
/** One line in its colours, on its own canvas. Its first letter begins MARGIN dots from the left, and its line lies `size` + MARGIN dots below the top. */
function stamp(text: string, { size, face = 'bold', tone = 'ink', edge, air }: Look): HTMLCanvasElement {
  const key = JSON.stringify([text, size, face, tone, edge, air]), known = stamps.get(key); if (known) return known;
  const { width, at } = line(text, size, face, air), wide = width + 2 * MARGIN, tall = Math.ceil(size * 1.4) + 2 * MARGIN, foot = size + MARGIN;
  const made = document.createElement('canvas'); made.width = Math.max(1, wide); made.height = tall; const pen = made.getContext('2d', { willReadFrequently: true })! /* dot by dot, so off the graphics card */, on = new Uint8Array(wide * tall);
  for (const [x, letter] of at) for (let i = 0; i < letter.on.length; i++) if (letter.on[i]) on[(foot - letter.top + Math.floor(i / letter.w)) * wide + MARGIN + x + i % letter.w] = 1;
  const each = (draw: (x: number, y: number) => void) => { for (let i = 0; i < on.length; i++) if (on[i]) draw(i % wide, Math.floor(i / wide)); };
  const ramp: readonly string[] | undefined = typeof tone === 'string' ? (RAMPS as Record<string, readonly string[]>)[tone] : undefined, band: readonly string[] | undefined = typeof tone === 'string' ? (BANDS as Record<string, readonly string[]>)[tone] : tone, dark = edge === undefined ? ramp?.[4] ?? band?.[2] : edge;
  if (dark) {
    pen.fillStyle = dark; const q = ramp && size >= 30 ? 2 : 1;
    // Metal has a heavier foot, as on the sword. Bands have one dot all round and one more below.
    each(ramp ? (x, y) => { pen.fillRect(x - q, y - q, 2 * q + 1, 2 * q + 2); pen.fillRect(x, y + q, 2, 3); } : (x, y) => pen.fillRect(x - 1, y - 1, 3, 4));
  }
  const cut = foot - Math.round(size * (ramp ? .28 : .27)), [upper, lower] = band ?? [tone as string, tone as string];
  each((x, y) => { pen.fillStyle = ramp ? !on[(y - 1) * wide + x] ? ramp[0] : !on[(y + 1) * wide + x] ? ramp[3] : y > cut ? ramp[2] : ramp[1] : y >= cut ? lower : upper; pen.fillRect(x, y, 1, 1); });
  if (stamps.size > 400) stamps.clear(); stamps.set(key, made); return made;
}
export interface Place { x: number; /** The middle of the capitals. */ y: number; /** 0: the words begin at x. .5: x is their middle. 1: they end at x. */ anchor?: 0 | .5 | 1; /** From one line to the next, in dots. */ step?: number }
/** From the middle of the capitals down to the line that the letters stand on. */
export const drop = (size: number) => Math.ceil(size * .35 - .5);
/** Sets one line, or several, on a canvas in dots. With several lines `y` is the middle of the first. Tells the box of the words. */
export function write(pen: CanvasRenderingContext2D, text: string | readonly string[], { x, y, anchor = .5, step, ...look }: Look & Place): { x: number; y: number; w: number; h: number } {
  const rows = typeof text === 'string' ? [text] : text, down = step ?? Math.round(look.size * 1.15); let left = Infinity, right = -Infinity;
  rows.forEach((row, i) => {
    const wide = widthOf(row, look.size, look.face, look.air), from = anchor === 0 ? x : anchor === 1 ? x - wide : x - Math.floor(wide / 2), foot = y + i * down + drop(look.size);
    pen.drawImage(stamp(row, look), from - MARGIN, foot - look.size - MARGIN); left = Math.min(left, from); right = Math.max(right, from + wide);
  });
  return { x: left, y: y - Math.round(look.size * .35), w: right - left, h: (rows.length - 1) * down + Math.round(look.size * .7) };
}
/** Sets words on an empty part of the page (a button, a heading), in the place of what it holds. Its text stays for a screen reader, and only the picture of it is seen. A text with a sign that is not cut keeps its normal letters. */
export function inscribe(part: HTMLElement, text: string | readonly string[], look: Look & { step?: number }): void {
  const rows = typeof text === 'string' ? [text] : text, said = rows.join(' '), own = document.createElement('span'); own.className = 'cut-text'; own.textContent = said; part.replaceChildren(own);
  if (!covers(said)) { delete part.dataset.cut; return; }
  const step = look.step ?? Math.round(look.size * 1.15), canvas = document.createElement('canvas'); canvas.className = 'cut-word'; canvas.ariaHidden = 'true';
  canvas.width = Math.max(...rows.map(row => widthOf(row, look.size, look.face, look.air))) + 2 * MARGIN; canvas.height = Math.round(look.size * 1.4) + (rows.length - 1) * step + 2 * MARGIN;
  write(canvas.getContext('2d')!, rows, { ...look, step, x: Math.floor(canvas.width / 2), y: MARGIN + look.size - drop(look.size) });
  canvas.style.width = `${canvas.width}px`; canvas.style.height = `${canvas.height}px`; part.dataset.cut = ''; part.append(canvas);
}
