import { covers, isReady, sizeOf, widthOf as widthIn, write } from '../../interface/play/page/letters';

/** Letters for the painted table, in the dots of the painting (one dot is one pixel of a figure). The game sets every word itself, from the label of its own button: no word is part of a picture.
 * They are the one set of the game (interface/play/page/letters.ts), in the weight of the match. Only a name with a sign that is not cut, and a word that has no room for the smallest cut letters, comes from the face of the device. */
const LEAST = 14, inSet = (text: string, high: number) => high >= LEAST && isReady() && covers(text);
const FACE = 'Georgia, "Times New Roman", serif', FAINT = 107;
type Tones = readonly [top: string, body: string, low: string, foot: string, edge?: string];
const METALS = {
  silver: ['#fffcda', '#efece7', '#c6c3c9', '#9194aa', '#170e1c'], gold: ['#fffdda', '#ffe991', '#ffd052', '#ef802a', '#361325'], cold: ['#c6bebd', '#aca6ad', '#9693a5', '#807f93', '#17111e'],
  hot: ['#fff0c8', '#ffb070', '#ff7a3c', '#d8401c', '#3a0d05'],
  ink: ['#211421', '#291722', '#2a1a24', '#422333'], umber: ['#613928', '#6b3829', '#693525', '#552c20'], red: ['#a72e25', '#841e28', '#781f2a', '#6c2026'],
} satisfies Record<string, Tones>;
export type Metal = keyof typeof METALS;

let measure: CanvasRenderingContext2D | undefined;
const pen = () => measure ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
/** The width of a word in dots. */
export function widthOf(text: string, high: number): number { if (inSet(text, high)) return widthIn(text, sizeOf(high, 'strong'), 'strong'); const p = pen(); p.font = `bold ${high}px ${FACE}`; return Math.ceil(p.measureText(text).width); }
/** The largest letters, from `high` down to `least`, with which a word fits into `room`. */
export function sizeFor(text: string, high: number, room: number, least = 13): number { while (high > least && widthOf(text, high) > room) high--; return high; }

const cut = new Map<string, HTMLCanvasElement>();
function stamp(text: string, high: number, metal: Metal): HTMLCanvasElement {
  const key = `${text}|${high}|${metal}`, known = cut.get(key); if (known) return known;
  const [top, body, low, foot, edge] = METALS[metal] as Tones, wide = widthOf(text, high) + 16, tall = high * 2, p = pen();
  p.canvas.width = wide; p.canvas.height = tall; p.font = `bold ${high}px ${FACE}`; p.fillStyle = '#000'; p.textBaseline = 'alphabetic';
  p.fillText(text, 8, Math.round(high + (p.measureText('H').actualBoundingBoxAscent - 1) * .5));
  const { data } = p.getImageData(0, 0, wide, tall), on = (x: number, y: number) => x >= 0 && y >= 0 && x < wide && y < tall && data[(y * wide + x) * 4 + 3] > FAINT;
  const made = document.createElement('canvas'); made.width = wide; made.height = tall; const g = made.getContext('2d')!, q = high >= 30 ? 2 : 1;
  const each = (draw: (x: number, y: number) => void) => { for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) if (on(x, y)) draw(x, y); };
  if (edge) { g.fillStyle = edge; each((x, y) => { g.fillRect(x - q, y - q, 2 * q + 1, 2 * q + 2); g.fillRect(x, y + q, 2, 3); }); }
  each((x, y) => { g.fillStyle = !on(x, y - 1) ? top : !on(x, y + 1) ? foot : y > high + 1 ? low : body; g.fillRect(x, y, 1, 1); });
  if (cut.size > 300) cut.clear(); cut.set(key, made); return made;
}
/** Sets a word with its middle line on `y`. `anchor`: 0 begins at `x`, .5 stands in the middle of it. Tells its width. */
export function imprint(g: CanvasRenderingContext2D, text: string, x: number, y: number, high: number, metal: Metal, anchor = 0): number {
  const wide = widthOf(text, high); if (inSet(text, high)) { write(g, text, { face: 'strong', size: sizeOf(high, 'strong'), tone: metal, x: Math.round(x), y: Math.round(y), anchor: anchor as 0 | .5 | 1 }); return wide; }
  const made = stamp(text, high, metal); g.drawImage(made, Math.round(x - wide * anchor) - 8, Math.round(y - high)); return wide;
}
