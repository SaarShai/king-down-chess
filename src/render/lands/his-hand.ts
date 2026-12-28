import { pieceSign } from './sword-signs';
import { cutFor, write } from './imprint';
import { inkBox } from './sword-grid';
import { paintOrder } from './card-front';
import { CARD_PICTURES } from './card-pictures';
import { fit, isReady, line, ready, widthOf, wrap, write as print, type Look } from '../../interface/play/page/letters';
import { isPiece, partsOf, writeNamed } from './named';
import { drawAsk, type Ask } from './ask';
import { shrink } from './sword-phone';
import type { Box } from './sword';

/** HIS CARDS: the hand of the King opposite lies open before the sky, each card with its name, a fifth smaller than yours (26 December: you should know what the other player has).
 * The one that you touch stands up large with a gold edge, and the others make room. In a window the scroll beside his name says what it does, on a phone the words stand below the card.
 * sword.ts draws them on its own canvas; the buttons of the match (`.play-his-card`) lie above them. The pictures hold each card twice: 96 x 67 dots, and right of it 120 x 76. */
export interface HisCard { seat: number; id: string; name: string; spent: boolean; up: boolean }
type Pen = CanvasRenderingContext2D;
type Get = (name: string) => HTMLImageElement | undefined;
type Slot = readonly [x: number, y: number, angle: number];
/** The middle of each card and its lean in degrees, against the clock. `give`: how far the cards left and right of the open one go. `lowest`: an open card ends above this row. */
const FORMS = {
  window: { slots: [[212, 101, -5], [312, 101, -2], [412, 101, 2], [512, 101, 5]], open: 74, give: [-7, 13], lowest: 151 },
  phone: { slots: [[214, 166, 12], [308, 142, 6], [402, 132, 1], [496, 135, -5]], open: 76, give: [-12, 17], lowest: 290 },
} as const satisfies Record<string, { slots: readonly Slot[]; open: number; give: readonly [number, number]; lowest: number }>;
/** Where the parts of the match go when his cards lie open: the scroll is short and stands beside his name. */
export const HIS_WINDOW = { back: [342, 1, 48, 48], moves: [390, 1, 246, 48], words: [357, 3, 264, 44], aside: [390, 3, 231, 44], foe: [159, 8, 166, 46], cards: [162, 56, 400, 92] } as const satisfies Record<string, Box>;
export const HIS_PHONE = { cards: [167, 86, 376, 128] } as const satisfies Record<string, Box>;
/** The cards with a new small picture. Every other one shows the picture of today, drawn again with fewer dots. */
export const HIS = CARD_PICTURES;
const SMALL = [96, 67] as const, WIDE = 120, STRIP = 18, TICKS = 12;
/** The way of a card at each tick, in 28 parts, and how far the light has climbed. The ticks are those of your own hand: twelve, 60 in a second. */
const WAY = [0, 2, 5, 9, 14, 18, 22, 25, 27, 28, 28, 28, 28], CLIMB = [0, .04, .125, .22, .34, .49, .63, .77, .91, 1.02, 1.13, 1.24, 1.35], COMES = [0, 0, 0, 0, 1, 2, 3, 5, 6, 8, 9, 10, 12];

const sheet = (w: number, h: number): [HTMLCanvasElement, Pen] => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return [canvas, canvas.getContext('2d', { willReadFrequently: true })!]; };
/** A plate with cut corners, `inset` dots inside the card. */
const plate = (g: Pen, w: number, h: number, inset: number, ink: string) => { const cut = 6 - inset, high = h - 2 * inset; g.fillStyle = ink; for (let k = 0; k < high; k++) { const off = Math.max(0, cut - k, cut - (high - 1 - k)); inkBox(g, inset + off, inset + k, w - 2 * (inset + off), 1); } };
const jewel = (g: Pen, x: number, r: number, ink: string) => { g.fillStyle = ink; for (let k = -r; k <= r; k++) { const half = Math.round((r - 1) * (1 - Math.abs(k) / r)); g.fillRect(x - half, 5 + k, 2 * half + 1, 1); } };

/** The picture of a card with so many dots. */
function art(id: string, w: number, h: number, get: Get): CanvasImageSource | undefined {
  const own = (HIS as readonly string[]).includes(id), image = get(own ? `/ui/lands/hand/his/${id}.webp` : `/ui/pixel-art/card-${id || 'back'}.webp`); if (!image) return undefined;
  // The studio also supplies single 120 x 84 faces. Keep the centre when the card opens.
  if (own && image.naturalWidth === WIDE && w !== WIDE) return shrink(`his/${id}`, image, w, h);
  const [canvas, g] = sheet(w, h);
  if (own && image.naturalWidth === WIDE) { g.drawImage(image, 0, -Math.round((image.naturalHeight - h) / 2)); return canvas; }
  if (own) { const large = w === WIDE; g.drawImage(image, large ? SMALL[0] : 0, Math.round(((large ? 76 : SMALL[1]) - h) / 2), w, h, 0, 0, w, h); return canvas; }
  // The middle of the picture of today, cut to the same form.
  const wide = Math.min(image.naturalWidth, Math.round(image.naturalHeight * w / h)), [part, pen] = sheet(wide, image.naturalHeight); pen.drawImage(image, -Math.floor((image.naturalWidth - wide) / 2), 0);
  return shrink(`his/${id}`, part, w, h);
}
const faces = new Map<string, { canvas: HTMLCanvasElement; /** The middle of the name. */ at: readonly [number, number] }>();
/** One card, leaning by whole dots: every dot of it is a dot of the straight card. Its name keeps its letters, and only their height follows the lean. */
function face({ id }: HisCard, w: number, h: number, angle: number, front: boolean, get: Get) {
  const picture = art(id, w, h, get), key = `${id}|${w}x${h}|${angle}|${front}|${!!picture}`, known = faces.get(key); if (known) return known;
  const W = w + 6, H = h + 4 + STRIP; const [flat, g] = sheet(W, H); let canvas = flat; const light = front ? '#ffffed' : '#fff1b0';
  plate(g, W, H, 0, '#100b19'); plate(g, W, H, 1, front ? '#ffc940' : '#be7742'); plate(g, W, H, 2, '#0f0c1e');
  g.fillStyle = light; g.fillRect(6, 1, W - 12, 1); g.fillRect(1, 6, 1, 23); g.fillRect(W - 2, 5, 1, 12); if (picture) g.drawImage(picture, 3, 3);
  g.fillStyle = front ? '#ffcf62' : '#b7805a'; g.fillRect(3, h + 3, W - 6, 1); if (front) { g.fillStyle = '#ffda65'; g.fillRect(7, H - 2, W - 14, 1); }
  for (const x of [4, W - 5]) { jewel(g, x, 4, '#311728'); jewel(g, x, 3, front ? '#ffe071' : '#ffbc50'); g.fillStyle = '#fffbd5'; g.fillRect(x - 1, 4, 1, 1); }
  let at: [number, number] = [W / 2, h + 4 + (STRIP - 3) / 2];
  if (angle) {
    const r = angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), xs = [-W / 2, W / 2].flatMap(x => [-H / 2, H / 2].map(y => [x * c + y * s, y * c - x * s])), wide = 2 * Math.ceil(Math.max(...xs.map(([x]) => x))), tall = 2 * Math.ceil(Math.max(...xs.map(([, y]) => y)));
    const from = g.getImageData(0, 0, W, H), [turned, pen] = sheet(wide, tall), to = pen.createImageData(wide, tall);
    for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) { const u = x + .5 - wide / 2, v = y + .5 - tall / 2, a = Math.floor(u * c - v * s + W / 2), b = Math.floor(u * s + v * c + H / 2); if (a >= 0 && b >= 0 && a < W && b < H) for (let k = 0; k < 4; k++) to.data[(y * wide + x) * 4 + k] = from.data[(b * W + a) * 4 + k]; }
    pen.putImageData(to, 0, 0); const [dx, dy] = [at[0] - W / 2, at[1] - H / 2]; at = [wide / 2 + dx * c + dy * s, tall / 2 - dx * s + dy * c]; canvas = turned;
  }
  const made = { canvas, at }; if (picture) faces.set(key, made); return made;
}

/** Set the name after placing the picture. The card leans, but the cuts of
 * its letters stay upright and their baseline follows the edge in steps. */
function caption(g: Pen, name: string, cx: number, cy: number, angle: number, front: boolean, phone: boolean): void {
  if (!isReady() || !name) return;
  const room = front ? WIDE - 6 : SMALL[0] - 6 - (phone ? 14 : 0);
  const look = { face: 'strong', size: fit(name, 18, room, 1, 'strong', 14).size, tone: front ? 'gold' : 'silver', edge: false } as const;
  const { a, d, e, f } = g.getTransform(), cut = cutFor(name, look, a);
  const style = { ...look, ...cut };
  const { width, at } = line(name, style.size, style.face, style.air);
  const left = Math.round(cut ? cx * a + e : cx) - (width >> 1), y = Math.round(cut ? cy * d + f : cy);
  const slope = Math.abs(angle) > 2.5 ? Math.sin(angle * Math.PI / 180) : 0;
  g.save();
  if (cut) g.resetTransform();
  if (!slope) print(g, name, { ...style, anchor: 0, x: left, y });
  else {
    const signs = [...name].filter(c => c !== ' ');
    at.forEach(([x, letter], i) => print(g, signs[i], { ...style, x: left + x, y: y - Math.round((x + letter.w / 2 - width / 2) * slope), anchor: 0 }));
  }
  g.restore();
}
const shades = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
/** The dark form of a card: it lies `deep` dots lower. */
function shadow(card: HTMLCanvasElement): HTMLCanvasElement {
  let dark = shades.get(card); if (!dark) { const [canvas, g] = sheet(card.width, card.height); g.drawImage(card, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(14, 8, 26, .75)'; g.fillRect(0, 0, canvas.width, canvas.height); shades.set(card, dark = canvas); } return dark;
}
const lights = new Map<string, HTMLCanvasElement>(), P = 14;
/** The gold edge after so many steps: two lights climb from the middle of the lower edge and meet above. */
function glow(W: number, H: number, step: number): HTMLCanvasElement {
  const key = `${W}x${H}|${step}`, known = lights.get(key); if (known) return known;
  const w = W + 2 * P, h = H + 2 * P, [canvas, pen] = sheet(w, h), dots = pen.createImageData(w, h), head = CLIMB[step], round = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const coats = [[13, '#ff9e18', 13], [10, '#ff9e18', 21], [8, '#ff9e18', 33], [6, '#ff9e18', 52], [5, '#ff9e18', 87], [4, '#ff9e18', 175], [3, '#ff9c19', 255], [2, '#ffdd58', 255], [1, '#ffffcd', 255], [-1, '#fffabb', 255]].map(([reach, ink, alpha]) => [reach as number, [...round(ink as string), alpha as number]] as const);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i - P, y = j - P, u = Math.abs(x - (W - 1) / 2), dx = u - (W - 1) / 2, dy = Math.abs(y - (H - 1) / 2) - (H - 1) / 2, off = Math.max(dx, dy, Math.round((dx + dy + 6) * .707)), path = (dy > dx ? y >= H / 2 ? u : W + H - u : W / 2 + H - y) / (W + H); if (path >= head || off < -1) continue;
    let dot: readonly number[] = [0, 0, 0, 0]; for (const [reach, ink] of coats) if (off <= reach) dot = ink;
    if (off === -1 && y > H >> 1) dot = [255, 204, 71, 255]; const near = head - path; if (near < .18 && off <= 5) dot = [255, 187, 46, 218]; if (near < .13 && off <= 3) dot = [255, 242, 141, 255]; if (near < .09 && off <= 2) dot = [255, 255, 255, 255]; dots.data.set(dot, (j * w + i) * 4);
  }
  pen.putImageData(dots, 0, 0); lights.set(key, canvas); return canvas;
}
/** The same gold edge around one of your cards on a phone. */
export function goldEdge(g: Pen, x: number, y: number, wide: number, tall: number): void { g.drawImage(glow(wide, tall, CLIMB.length - 1), x - P, y - P); }

/** Where every card stands, all at rest or with one open. A shorter hand keeps the middle of the row. */
export function places(n: number, up: number, phone: boolean, hand?: readonly { seat: number }[]): Slot[] {
  const { slots, give, open, lowest } = FORMS[phone ? 'phone' : 'window'], H = open + 4 + STRIP;
  // Between two of the four painted places, follow the same arc and lean by whole degrees.
  return Array.from({ length: n }, (_, i) => {
    const at = (hand?.[i].seat ?? i - (n - 1) / 2) + 1.5, k = Math.max(0, Math.min(2, Math.floor(at)));
    const between = (axis: number) => Math.round(slots[k][axis] + (slots[k + 1][axis] - slots[k][axis]) * (at - k));
    const x = between(0), y = between(1);
    return i === up ? [x, phone ? y : lowest - 2 - (H >> 1), 0] : [up < 0 ? x : x + give[i < up ? 0 : 1], y, between(2)];
  });
}
/** His hand on the canvas of the sword. While a card goes up or down it asks for the next picture itself. */
export class HisHand {
  private known = ''; private from: Slot[] = []; private to: Slot[] = []; private start = -1e9; private frame = 0;
  constructor(private readonly phone: boolean, private readonly redraw: () => void) { if (!isReady()) void ready().then(redraw, () => {}); }
  end(): void { cancelAnimationFrame(this.frame); this.frame = 0; }
  private get tick(): number { return Math.min(TICKS, Math.floor((performance.now() - this.start) * .06)); }
  private where(): Slot[] { const part = WAY[this.tick] / 28; return this.to.map(([x, y, angle], i) => { const [a, b] = this.from[i] ?? [x, y]; return [Math.round(a + (x - a) * part), Math.round(b + (y - b) * part), angle]; }); }
  /** `rule`: what the open card does, for a phone. */
  draw(g: Pen, cards: readonly HisCard[], pressed: number, get: Get, rule?: string, trim = 0): void {
    const up = cards.findIndex(card => card.up && !card.spent), key = `${cards.length}|${up}`, { open, lowest } = FORMS[this.phone ? 'phone' : 'window'];
    if (key !== this.known) { const still = this.to.length !== cards.length || document.documentElement.dataset.motion === 'reduce'; this.from = still ? [] : this.where(); this.start = still ? -1e9 : performance.now(); this.known = key; }
    this.to = places(cards.length, up, this.phone, cards);
    const at = this.where(), { tick } = this, put = (i: number, front: boolean) => {
      // Keep the name and the top edge fixed. Only the picture gives up rows.
      const [x, y, angle] = at[i], { canvas, at: name } = front ? face(cards[i], WIDE, open - trim, 0, true, get) : face(cards[i], SMALL[0], SMALL[1] - trim, i === up ? 0 : angle, false, get);
      const left = x - (canvas.width >> 1), top = y - (trim >> 1) - (canvas.height >> 1) + (pressed === i && !front ? 2 : 0);
      g.drawImage(shadow(canvas), left, top + (front ? 5 : 3)); g.drawImage(canvas, left, top);
      caption(g, cards[i].name, left + name[0], top + name[1], i === up ? 0 : angle, front, this.phone);
      if (!front || !COMES[tick]) return;
      g.save(); g.beginPath(); g.rect(0, 0, 718, lowest - trim); g.clip(); g.drawImage(glow(canvas.width, canvas.height, COMES[tick]), left - P, top - P); g.restore();
    };
    for (const i of paintOrder(cards, up)) put(i, i === up && tick >= 4);
    if (this.phone && up >= 0 && rule && isReady() && tick >= 4) {
      // The words stay between his first card and the edge of the screen.
      const { size } = fit(rule, 20, 304, 3, 'strong', 16), lines = even(rule, size, 304), half = Math.max(...lines.map(row => widthOf(row, size, 'strong'))) >> 1, x = Math.min(576 - half, Math.max(268 + half, 402, at[up][0])), y = this.to[up][1] + (open >> 1) + 33, step = size + 3, wide = 2 * half + 24, tall = lines.length * step + 12;
      // They lie on the plate of a card, or the lights of the tower stand between the letters. The gold edge of the card goes over it.
      g.save(); g.translate(x - (wide >> 1), y - (step >> 1) - 6); for (const [inset, ink] of [[0, '#100b19'], [1, '#be7742'], [2, '#0f0c1e']] as const) plate(g, wide, tall, inset, ink); g.restore();
      write(g, lines, { face: 'strong', size, tone: 'silver', x, y, step });
    }
    if (tick < TICKS && !this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.redraw(); });
  }
}

/** THE SHORT SCROLL beside his name in a window: Look back is only its sign, and the moves are written short. */
export const LEFT = 329;
const LONG = 320;
export interface Short { back: '' | 'on' | 'off'; tag: string; moves: readonly { army: 'w' | 'b'; card?: string; piece?: string; text: string; taken?: string; after?: string }[]; open: boolean; pressed: string; speech?: { title: string; body: string; red: boolean; instruction?: boolean }; clock: boolean; ask?: Ask }
/** The same paper with fewer rows: its rolls and its torn edges keep their dots. */
export function shortPaper(g: Pen, paper: HTMLImageElement | undefined, x: number, y: number, wide: number, tall: number): void {
  if (!paper) return; const half = wide >> 1, top = (tall - 2) >> 1, right = paper.naturalWidth - (wide - half);
  for (const [from, rows, to] of [[16, top, 0], [74 - (tall - top), tall - top, top]] as const) { g.drawImage(paper, 0, from, half, rows, x, y + to, half, rows); g.drawImage(paper, right, from, wide - half, rows, x + half, y + to, wide - half, rows); }
}
/** "h4 to f3" becomes "h4–f3", and "swaps with d5" becomes "swaps d5". */
export const brief = (text: string) => text.replace(/^([a-h][1-8]) to ([a-h][1-8])/, '$1–$2').replace(/^swaps with ([a-h][1-8])$/, 'swaps $1');
/** "swaps with Bishop": the sign of the friend takes the place of its name. */
export const friendOf = (text: string): string | undefined => { const name = /^swaps with ([A-Z][a-z]+)$/.exec(text)?.[1]; return name && isPiece(name) ? name.toLowerCase() : undefined; };
/** A move that needs two lines. Where a move with a card has no room for all its words, the name of the card stands alone: the sign beside it shows the piece. */
export function wrapMove(words: string, room: number, size = 14): string[] {
  const rows = wrap(words, size, room, 'strong'); return rows.length <= 2 && rows.every(row => widthOf(row, size, 'strong') <= room) ? rows : wrap(words.replace(/(:| on [a-h][1-8]).*$/, '').replace('Earthquake', 'Earth- quake'), size, room, 'strong').slice(0, 2);
}
/** Breaks words so that the last line is not one word alone. */
export const even = (text: string, size: number, room: number, face: Look['face'] = 'strong'): string[] => { const { length } = wrap(text, size, room, face); while (length > 1 && wrap(text, size, room - 4, face).length === length) room -= 4; return wrap(text, size, room, face); };
/** What the match says on the short scroll: one line, else two. A long sentence takes three on a taller paper. A longer one, or a long one below a clock, takes the small letters. */
export function sayShort(said: string, clock: boolean, room = 268): { size: number; face: 'strong' | 'bold'; rows: string[] } {
  const one = fit(said, clock ? 17 : 20, room, 1, 'strong', 16); let face: 'strong' | 'bold' = 'strong', { size, lines } = widthOf(said, one.size, 'strong') <= room ? one : fit(said, clock ? 15 : 18, room, 2, 'strong', 14);
  if (lines.length > (clock ? 2 : 3)) { face = 'bold'; size = 14; room += 12; }
  return { size, face, rows: even(said, size, room, face) };
}
/** A title above a short rule: its size when it fits one line. One that does not fit runs on into the rule. */
export function sayBoth(title: string, body: string, room = 268): { size?: number; said: string } {
  const { size } = fit(title, 18, room, 1, 'strong', 14); return widthOf(title, size, 'strong') <= room ? { size, said: body } : { said: `${title} ${body}` };
}
/** An armed card asks for an action. It has priority over the rule below it.
 * Keep each on its own line when possible. Never lose the action to the clock. */
export function cardPrompt(action: string, rule: string) {
  const first = wrap(action, 14, 276, 'bold'), next = even(rule, 14, 276, 'bold');
  if (first.length + next.length <= 3) return { rows: [...first, ...next], head: first.length };
  const both = even(action + ' ' + rule, 14, 276, 'bold');
  return both.length <= 3 ? { rows: both, head: 3 } : { rows: first, head: first.length };
}
// A small, framed copy of the card already in the hand. Keep the same
// pixels on both scrolls, cropping the sides of the landscape painting.
export function cardSign(g: Pen, get: Get, file: string, x: number, y: number, clock = false): void {
  const art = get(file);
  if (!art) return;
  const w = clock ? 34 : 44, h = clock ? 20 : 26, top = y - h / 2;
  const crop = Math.min(art.naturalWidth, Math.round(art.naturalHeight * w / h));
  g.save(); g.imageSmoothingEnabled = false;
  g.fillStyle = '#412427'; g.fillRect(x - 2, top - 2, w + 4, h + 4);
  g.fillStyle = '#e7b46d'; g.fillRect(x - 1, top - 1, w + 2, h + 2);
  g.drawImage(art, Math.floor((art.naturalWidth - crop) / 2), 0, crop, art.naturalHeight, x, top, w, h);
  g.restore();
}

export function shortScroll(g: Pen, { back, tag, moves, open, pressed, speech, clock, ask }: Short, get: Get): void {
  if (speech?.instruction && !ask && isReady()) {
    const { rows, head } = cardPrompt(speech.title, speech.body);
    const tall = (clock ? 36 : 14) + 13 * rows.length, first = clock ? 34 : 12;
    shortPaper(g, get('scroll'), LEFT, 0, LONG, tall);
    rows.forEach((row, i) => write(g, row, { face: 'bold', size: 14, tone: i < head ? speech.red ? 'red' : 'ink' : 'umber', x: 489, y: first + i * 13, anchor: .5 }));
    return;
  }
  const pair = speech?.title && speech.body && !clock && isReady() && fit(speech.body, 20, 268, 2, 'strong', 14).lines.length === 1 ? sayBoth(speech.title, speech.body) : undefined, said = pair?.said ?? (speech?.body || speech?.title || '');
  const long = clock && !!speech && isReady() && widthOf(said, 16, 'strong') > 268, words = speech && isReady() ? sayShort(said, clock) : undefined, high = !clock && (words?.rows.length ?? 0) > 2, deep = clock && (words?.rows.length ?? 0) > 2;
  const tall = clock ? deep ? 70 : long ? 63 : 57 : high ? 61 : 47, y = clock || high ? 0 : 2, mid = clock ? deep ? 45 : long ? 44 : 41 : high ? 30 : 25; if (!get('scroll')) return; shortPaper(g, get('scroll'), LEFT, y, LONG, tall); if (!isReady()) return;
  const set = (text: string, x: number, line: number, size: number, tone: Look['tone'], anchor: 0 | .5 = .5) => write(g, text, { face: 'strong', size, tone, x, y: line, anchor });
  if (ask) { const [ax, , aw] = HIS_WINDOW.words; drawAsk(g, ask, [ax, mid - 22, aw, 44], pressed); return; }
  if (speech) {
    const { title, body, red } = speech, room = 268, main = red ? 'red' : 'ink', rule = body && fit(body, clock ? 17 : 20, room, 2, 'strong', 14);
    // His open card says its name itself: a long rule takes the place of the title.
    if (rule && pair?.size) { set(title, 489, y + 13, pair.size, red ? 'red' : 'umber'); set(body, 489, y + 32, rule.size, 'ink'); return; }
    const { size, face, rows } = words!, step = face === 'bold' ? clock ? 12 : 13 : rows.length > 2 ? 15 : clock ? 14 : size;
    rows.forEach((row, i) => writeNamed(g, row, { face, size, tone: main === 'ink' && partsOf(said) ? 'umber' : main, x: 489, y: Math.round(mid - (rows.length - 1) * step / 2 + i * step) - (rows.length > 1 ? 1 : 0), anchor: .5 })); return;
  }
  const dip = pressed === 'back' ? 2 : 0, low = pressed === 'moves' ? 2 : 0, r = clock ? 11 : 15, size = clock ? 17 : 20;
  if (tag) set(tag, LEFT + 92, mid, 16, 'umber');
  else if (back) for (const x of [LEFT + 35, LEFT + 45]) { g.fillStyle = back === 'on' ? '#301a25' : '#a98467'; for (let k = 0; k < 8; k++) inkBox(g, x + k, mid - k + dip, 1, 2 * k + 1); }
  if (open && moves.length) { g.fillStyle = '#412427'; const x = LEFT + LONG - 39; for (let k = 0; k < 7; k++) for (const side of [-1, 1]) inkBox(g, x - 1 + side * k, mid + 2 - k + low, 3, 3); }
  const shown = tag ? moves.slice(-1) : moves;
  shown.forEach((move, i) => {
    const x = LEFT + (tag || i ? 181 : 76), { army, piece } = move, other = army === 'w' ? 'b' : 'w', head = piece && get(`pieces/${clock ? 'small' : 'symbol'}-${piece}-${army}`), hit = move.taken && /^captures/.test(move.text), text = hit ? '×' : brief(move.text), from = x + (piece ? r + 5 : -12), room = (shown.length > 1 || tag ? 66 : 172) + (piece ? 0 : r + 17), line = mid + low;
    if (move.card) {
      cardSign(g, get, move.card, x - r, line, clock);
      set(text, x - r + (clock ? 42 : 52), line, size, 'ink', 0);
      return;
    }
    if (head) pieceSign(g, head, x - r, line - r);
    const small = move.taken && get(`pieces/small-${move.taken}-${other}`);
    if (hit) { const square = /[a-h][1-8]/.exec(move.after ?? '')?.[0] ?? ''; set('×', from, line, size, 'ink', 0); const past = from + widthOf('×', size, 'strong') + 2; if (small) pieceSign(g, small, past, line - 11); if (square) set(square, past + 25, line, size, /check/.test(move.after ?? '') ? 'red' : 'ink', 0); return; }
    if (move.after && /^check/.test(move.after) && widthOf(text, size, 'strong') <= room) { set(text, from, line, size, 'red', 0); return; }
    const friend = friendOf(move.text), sign = friend && get(`pieces/small-${friend}-${army}`); if (sign) { const left = from - (clock ? 0 : 3); set('swaps', left, line, 14, 'ink', 0); pieceSign(g, sign, left + widthOf('swaps', 14, 'strong') + 2, line - 11); return; }
    const words = move.after ? `${text} ${move.after}` : text, one = widthOf(words, size, 'strong') <= room, rows = one ? [words] : wrapMove(words, room);
    rows.forEach((row, n) => set(row, from, rows.length > 1 ? clock ? line - 7 + n * 12 : line - 8 + n * 16 : line, one ? size : 14, 'ink', 0));
  });
}
