import { reducedMotion } from '../../interface/play/fx';
import './card-front.css';
import { imprint, sizeFor } from './imprint';

/** THE CARD THAT YOU TOUCH comes to the front (Saar, 26 December): it is a little larger, a gold light climbs round its edge, and the others make room.
 * The sword draws the cards that rest (sword.ts, `fan`). The front card has its own canvas above the sword, for it lies before the blade. The ticks are those of the painter: twelve, 60 in a second. */
export interface FrontCard { name: string; up: boolean; away: boolean; seat: number; spent: boolean }
/** Keep the dealt indices, with the raised card last. */
export function paintOrder(hand: readonly { spent: boolean; away?: boolean }[], up: number): number[] {
  const order: number[] = [];
  hand.forEach((card, i) => { if (!card.spent && !card.away && i !== up) order.push(i); });
  if (up >= 0 && !hand[up].spent && !hand[up].away) order.push(up);
  return order;
}
type Spot = readonly [x: number, y: number];
const WIDE = 154, TALL = 120, LEFT = 170, TOP = 692, ROOM = [548, 170] as const, LAST = 12;
/** Small cards whose picture he has seen in the hand; the rest of the game shows them in their larger pictures later. */
const HAND_ONLY: Readonly<Record<string, string>> = { leap: 'leap', skylift: 'skylift', icewall: 'icewall', march: 'march', freeze: 'freeze-hand' };
/** The file of a card that has a picture of its own in the hand. Freeze keeps its older one in the Guide. */
export const handPicture = (id: string): string | undefined => HAND_ONLY[id];
/** Where the painter cuts the small card out of its wider picture, when it is not the middle. */
export const CROP: Readonly<Record<string, number>> = { icewall: 44, freeze: 28, leap: 25 };
/** How far the way is at each tick, in 28 parts, and how far the light has climbed when a card comes and when it goes. */
const WAY = [0, 2, 5, 9, 14, 18, 22, 25, 27, 28, 28, 28, 28], COMES = [0, 0, 0, 0, 1, 2, 3, 5, 6, 8, 9, 10, 12], GOES = [12, 11, 9, 7], CLIMB = [0, .04, .125, .22, .34, .49, .63, .77, .91, 1.02, 1.13, 1.24, 1.35];
/** The two outer faces sit five dots lower. Follow the curve through fractional places on a slide. */
export const fanDrop = (seat: number) => Math.round(10 * Math.max(0, Math.abs(seat) - 1));
/** Where the middle of each card lies: all at rest, or with one before them. The outer ones stay inside the window. */
export function spots(n: number, front: number, middle: number, step: number, hand?: readonly { seat: number }[]): Spot[] {
  return Array.from({ length: n }, (_, i) => {
    const d = hand?.[i].seat ?? i - (n - 1) / 2, x = Math.round(middle + d * step), y = 783 + fanDrop(d); if (front < 0) return [x, y];
    if (i === front) return [Math.min(713 - WIDE / 2, Math.max(196 + WIDE / 2, x + (d > 0 ? 2 : -2))), 776];
    return [x + Math.sign(i - front) * (Math.abs(i - front) > 1 ? 6 : i && i < n - 1 ? 9 : 7), y];
  });
}

const lights = new Map<number, HTMLCanvasElement>();
/** The gold edge after so many steps: two reflections climb from the middle of the lower edge and meet above. */
export function glow(step: number): HTMLCanvasElement {
  const known = lights.get(step); if (known) return known;
  const P = 14, w = WIDE + 2 * P, h = TALL + 2 * P, canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const pen = canvas.getContext('2d')!, sheet = pen.createImageData(w, h), head = CLIMB[step];
  const coats: readonly (readonly [reach: number, ink: readonly [number, number, number], alpha: number])[] = [...[[13, 13], [10, 21], [8, 33], [6, 52], [5, 87], [4, 175]].map(([reach, alpha]) => [reach, [255, 158, 24], alpha] as const), [3, [255, 156, 25], 255], [2, [255, 221, 88], 255], [1, [255, 255, 205], 255], [-.01, [255, 250, 187], 255]];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i - P, y = j - P, u = Math.abs(x - (WIDE - 1) / 2), dx = u - (WIDE - 1) / 2, dy = Math.abs(y - (TALL - 1) / 2) - (TALL - 1) / 2, off = Math.max(dx, dy, Math.round((dx + dy + 6) * .707));
    const path = (dy > dx ? y >= TALL / 2 ? u : WIDE + TALL - u : WIDE / 2 + TALL - y) / (WIDE + TALL); if (path >= head || off < -1) continue;
    let dot: readonly number[] = [0, 0, 0, 0]; for (const [reach, ink, alpha] of coats) if (off <= reach) dot = [...ink, alpha];
    if (off === -1 && y > TALL >> 1) dot = [255, 204, 71, 255]; const near = head - path; if (near < .18 && off <= 5) dot = [255, 187, 46, 218]; if (near < .13 && off <= 3) dot = [255, 242, 141, 255]; if (near < .09 && off <= 2) dot = [255, 255, 255, 255];
    sheet.data.set(dot, (j * w + i) * 4);
  }
  pen.putImageData(sheet, 0, 0); lights.set(step, canvas); return canvas;
}
/** One plate for every card, so that nothing of it changes while the light climbs. */
function plate(g: CanvasRenderingContext2D, x: number, y: number, art: HTMLImageElement | undefined, name: string): void {
  const block = (inset: number, cut: number, ink: string, down = 0) => { g.fillStyle = ink; for (let k = 0; k < TALL - 2 * inset; k++) { const off = Math.max(0, cut - k, cut - (TALL - 2 * inset - 1 - k)); g.fillRect(x + inset + off, y + inset + k + down, WIDE - 2 * (inset + off), 1); } };
  block(0, 6, 'rgba(14, 8, 26, .75)', 6); block(0, 6, '#100b19'); block(1, 5, '#ffc940'); block(2, 4, '#0f0c1e');
  g.fillStyle = '#ffffed'; g.fillRect(x + 6, y + 1, 142, 1); g.fillRect(x + 1, y + 6, 1, 23); g.fillRect(x + 152, y + 5, 1, 12);
  if (art) { const wide = Math.round(art.naturalWidth * 90 / art.naturalHeight); g.save(); g.beginPath(); g.rect(x + 3, y + 3, 148, 90); g.clip(); g.imageSmoothingEnabled = false; g.drawImage(art, 0, 0, art.naturalWidth, art.naturalHeight, x + 77 - Math.round(wide / 2), y + 3, wide, 90); g.restore(); }
  g.fillStyle = '#ffcf62'; g.fillRect(x + 3, y + 92, 148, 1); g.fillStyle = '#ffda65'; g.fillRect(x + 7, y + 118, 140, 1);
  for (const at of [4, 149]) { for (const [r, ink] of [[4, '#311728'], [3, '#ffe071']] as const) { g.fillStyle = ink; for (let k = -r; k <= r; k++) { const half = Math.round((r - 1) * (1 - Math.abs(k) / r)); g.fillRect(x + at - half, y + 5 + k, 2 * half + 1, 1); } } g.fillStyle = '#fffbd5'; g.fillRect(x + at - 1, y + 4, 1, 1); }
  imprint(g, name, x + WIDE / 2, y + 105, sizeFor(name, 18, 138, 12), 'gold', .5);
}

/** The hand of one match: which card is in front, and how far it has come. */
export class CardFront {
  private readonly canvas = document.createElement('canvas'); private readonly pen = this.canvas.getContext('2d')!;
  private from: readonly Spot[] = []; private to: readonly Spot[] = []; private before = -1; private now = -1; private start = 0; private asked = 0; private known = '';
  constructor(private readonly sword: HTMLCanvasElement, private readonly middle: number, private readonly step: number, private readonly redraw: () => void) { this.canvas.ariaHidden = 'true'; this.canvas.width = ROOM[0]; this.canvas.height = ROOM[1]; }
  private get tick(): number { return Math.min(LAST, Math.floor((performance.now() - this.start) * .06)); }
  /** The middle of every card at this moment, and which of them only the front canvas shows. */
  lay(hand: readonly FrontCard[]): { at: readonly Spot[]; front: number } {
    const up = hand.findIndex(card => card.up && !card.away && !card.spent), key = `${hand.length}|${up}`;
    if (key !== this.known) {
      const same = this.to.length === hand.length, still = !same || reducedMotion();
      this.from = same ? this.where() : [];
      this.before = same ? this.now : -1; this.now = up;
      this.start = still ? -1e9 : performance.now(); this.known = key;
      if (!still && !this.asked) this.asked = requestAnimationFrame(this.run);
    }
    // The same centre as the real button, including every step of a slide.
    this.to = spots(hand.length, up, this.middle, this.step, hand);
    return { at: this.where(), front: this.front };
  }
  private where(): readonly Spot[] { const part = WAY[this.tick] / 28; return this.to.map(([x, y], i) => { const [a, b] = this.from[i] ?? [x, y]; return [Math.round(a + (x - a) * part), Math.round(b + (y - b) * part)]; }); }
  private get front(): number { return this.tick < 4 && this.tick !== LAST ? this.before : this.now; }
  private readonly run = (): void => { this.asked = 0; if (!this.sword.isConnected) return; const last = this.tick === LAST; this.redraw(); if (!last) this.asked = requestAnimationFrame(this.run); };
  /** After the sword is drawn. Without a hand the canvas goes away. */
  show(hand: readonly FrontCard[] | undefined, art: (n: number) => HTMLImageElement | undefined): void {
    if (!hand) { this.canvas.remove(); this.known = ''; this.to = []; return; } const { at, front } = this.lay(hand), { canvas, pen, tick, sword } = this;
    if (front < 0 || !hand[front] || hand[front].spent || hand[front].away) { canvas.remove(); return; } if (canvas.previousSibling !== sword) sword.after(canvas);
    const dot = parseFloat(sword.style.width) / sword.width;
    Object.assign(canvas.style, { position: 'absolute', zIndex: '2', maxWidth: 'none', left: `${parseFloat(sword.style.left) + LEFT * dot}px`, top: `${parseFloat(sword.style.top) + TOP * dot}px`, width: `${ROOM[0] * dot}px`, height: `${ROOM[1] * dot}px`, pointerEvents: 'none', imageRendering: 'pixelated' });
    const x = at[front][0] - WIDE / 2 - LEFT, y = at[front][1] - TALL / 2 - TOP, step = tick < 4 ? GOES[tick] : COMES[tick]; pen.clearRect(0, 0, ...ROOM); plate(pen, x, y, art(front), hand[front].name);
    // The light ends below the letters of the board.
    if (step) { pen.save(); pen.beginPath(); pen.rect(0, 714 - TOP, ROOM[0], ROOM[1]); pen.clip(); pen.drawImage(glow(step), x - 14, y - 14); pen.restore(); imprint(pen, hand[front].name, x + WIDE / 2, y + 105, sizeFor(hand[front].name, 18, 138, 12), 'gold', .5); }
  }
  end(): void { cancelAnimationFrame(this.asked); this.asked = 0; this.canvas.remove(); }
}
