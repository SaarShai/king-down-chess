import type { Box } from './sword';

/** THE SWORD ON A PHONE of 390 x 844: a drawing of 585 x 1266 dots, two by two on the screen, after the approved pages of 26 December.
 * Every group of the window (the scroll, the sword, your King, the King opposite) keeps its own dots and goes to another place. Only the scroll above a hand of cards is another cut of the same paper: shorter, with Look back over the last two moves.
 * A finger needs 66 dots here. */
type At = readonly [x: number, y: number];
export const TALL = 1266, WIDE = 585;
/** How far each group lies from its place in the window. The large King opposite has his own place (giant.ts); `rival` is every other one. */
export const SHIFT = { scroll: [-157, 250], list: [-202, 0], sword: [-166, 281], king: [52, 107], rival: [-14, 151] } as const satisfies Record<string, At>;
/** Your cards: the middle of the hand, from one card to the next, and the middle line of a card. */
export const FAN = { middle: 293, step: 139, y: 1045 } as const;
/** The short scroll above the hand: its left edge, its upper edge, its size. */
export const SHORT = { x: 151, y: 859, wide: 338, tall: 113 } as const;
/** Your King above the hand is a fifth smaller, and his name stands on the front of his anvil. */
export const SMALL = { x: 17, y: 836, tray: [12, 943], name: [79, 959] } as const;
/** The middle of the menu. */
const MENU = [526, 918] as const;
type Names = 'back' | 'moves' | 'words' | 'aside' | 'list' | 'undo' | 'end' | 'earlier' | 'later' | 'now' | 'power' | 'foe' | 'name' | 'menu' | 'to-home' | 'to-past' | 'to-share' | 'to-next' | 'hand' | 'cards';
const BLADE = { undo: [185, 1127, 120, 68], end: [318, 1127, 212, 68], earlier: [181, 1127, 108, 68], later: [291, 1127, 96, 68], now: [389, 1127, 100, 68], menu: [493, 884, 66, 68] } as const;
/** The ways on after a match (interface/play/after/end-phone.ts). */
const ENDS = { 'to-home': [57, 919, 108, 77], 'to-past': [172, 919, 240, 77], 'to-share': [419, 919, 108, 77], 'to-next': [27, 1075, 530, 100] } as const;
/** The places of the buttons and of the paper, in dots. */
export const PHONE: Record<Names, Box> = {
  ...BLADE, ...ENDS, back: [72, 1002, 138, 66], moves: [212, 1002, 312, 66], words: [80, 1008, 424, 54], aside: [219, 1008, 285, 54], list: [2, 834, 488, 286], power: [236, 905, 176, 66], foe: [30, 88, 180, 66], name: [262, 886, 124, 28], hand: [0, 0, 0, 0], cards: [0, 0, 0, 0],
};
export const PHONE_HAND: Record<Names, Box> = {
  ...PHONE, back: [165, 846, 310, 66], moves: [165, 914, 310, 66], words: [172, 878, 296, 78], aside: [172, 914, 296, 42], power: [12, 900, 136, 86], name: [12, 944, 136, 28], hand: [15, 988, 556, 116], foe: [12, 88, 136, 66], cards: [152, 84, 408, 140],
};

// A window fan is 400 x 92 dots, with 100 dots for each card.
export const rivalFan = (originY: number, dot: number) => ({ x: 245, y: Math.round(originY / dot) + 20, scale: .84 });

/** A straight chain from `top` down to `foot`, link after link. */
export function chain(g: CanvasRenderingContext2D, link: HTMLImageElement | undefined, x: number, top: number, foot: number): void {
  if (link) for (let y = top; y < foot; y += 46) { const h = Math.min(link.height, foot - y); g.drawImage(link, 0, 0, link.width, h, x, y, link.width, h); }
}
/** The menu without the bar that holds it in the window. */
export function menu(g: CanvasRenderingContext2D, button: HTMLImageElement | undefined): void {
  if (button) g.drawImage(button, 0, 13, button.width, button.height - 13, MENU[0] - 27, MENU[1] - 27, button.width, button.height - 13);
}
/** A quiet dark place behind words that stand on the scenery, in steps of whole dots. */
export function shade(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, [r, green, b]: readonly [number, number, number], strength: number): void {
  let before = 0;
  for (let i = 16; i > 0; i--) {
    const now = strength * (1 - (i - 1) / 16) ** 1.5, a = Math.round(rx * i / 16), c = Math.round(ry * i / 16);
    g.fillStyle = `rgb(${r} ${green} ${b} / ${((now - before) / (1 - before)).toFixed(4)})`; before = now;
    for (let v = -c; v <= c; v++) { const w = Math.floor(a * Math.sqrt(1 - (v / (c + .5)) ** 2)); g.fillRect(x - w, y + v, 2 * w + 1, 1); }
  }
}

const smaller = new Map<string, HTMLCanvasElement>();
/** A picture drawn again with fewer dots: in each new dot the colour with the most weight wins, so no colour is mixed and every edge stays hard. */
export function shrink(name: string, image: HTMLImageElement | HTMLCanvasElement, wide: number, tall: number): HTMLCanvasElement {
  const key = `${name}|${wide}x${tall}`, known = smaller.get(key); if (known) return known;
  const from = document.createElement('canvas'); [from.width, from.height] = image instanceof HTMLCanvasElement ? [image.width, image.height] : [image.naturalWidth, image.naturalHeight]; const read = from.getContext('2d', { willReadFrequently: true })!; read.drawImage(image, 0, 0);
  const { data, width } = read.getImageData(0, 0, from.width, from.height), to = document.createElement('canvas'); to.width = wide; to.height = tall; const pen = to.getContext('2d')!, sheet = pen.createImageData(wide, tall), sx = from.width / wide, sy = from.height / tall, votes = new Map<number, number>();
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    votes.clear(); let best = 0, most = 0;
    for (let v = Math.floor(y * sy); v < Math.min(from.height, (y + 1) * sy); v++) for (let u = Math.floor(x * sx); u < Math.min(width, (x + 1) * sx); u++) {
      const i = (v * width + u) * 4, ink = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
      const part = (Math.min(v + 1, (y + 1) * sy) - Math.max(v, y * sy)) * (Math.min(u + 1, (x + 1) * sx) - Math.max(u, x * sx)), sum = (votes.get(ink) ?? 0) + part; votes.set(ink, sum); if (sum > most) { most = sum; best = ink; }
    }
    const o = (y * wide + x) * 4; sheet.data[o] = best >>> 24; sheet.data[o + 1] = best >>> 16 & 255; sheet.data[o + 2] = best >>> 8 & 255; sheet.data[o + 3] = best & 255;
  }
  pen.putImageData(sheet, 0, 0); smaller.set(key, to); return to;
}
