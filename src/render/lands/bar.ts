import type { MatchFit } from './fit';
import './bar.css';
import { arrange } from './moves';
import { seatOwn } from './own';
import { setSword } from './sword';
import { swordAsked } from './bar-asked';

/** The bar below a painted board: your King at its left end shows by himself whose turn it is, so no line has to say it. Beside him your power, the last two moves and Look back, and under them your cards, or Undo and End turn.
 * Saar pointed at this arrangement on 26 December ("C is best"); its colours are not chosen yet, so every plate here is the picture that the match has today. A trial with `&bar=c`.
 * layout.ts knows only its own board, so the places stand here, in dots of the painting (one dot is one pixel of a figure), and bar.css puts them on the parts of the match. */
export type Box = readonly [x: number, y: number, w: number, h: number];
export interface Bar {
  /** The corner of your King's picture (own.ts), and the plate below him: his name, or your clock. */
  seat: readonly [x: number, y: number]; name: Box;
  /** The line that offers a guest to keep his match stands over the bar: the board does not move for it, and nothing in the bar gives way. */
  keep: Box;
  power: Box; log: Box; back: Box;
  /** The four cards and the room between two of them. Without cards their place is free until a move waits. */
  hand?: Box; gap: number;
  /** While a move waits: the strip with your folded cards and the words, and under it the two buttons. */
  band: Box; undo: Box; end: Box;
  /** The open list of the moves. */
  list: Box;
}
const FULL = 522;
/** The arrangement for each drawing, with cards and without. In a window of 718 x 937 the drawing leaves 165 rows below its frame, so everything there stands in two lines. A phone has more height and less width: a finger needs 66 dots, and power and Look back stand below the scroll. */
export const BARS: Record<string, Bar> = {
  '718x937-hand': { seat: [0, 765], name: [32, 900, 128, 30], keep: [193, 740, 522, 28], power: [193, 773, 136, 44], log: [337, 773, 240, 44], back: [585, 773, 130, 44], hand: [193, 821, FULL, 112], gap: 6, band: [193, 821, FULL, 34], undo: [193, 860, 139, 56], end: [340, 860, 375, 56], list: [193, 773, 384, 160] },
  '718x937': { seat: [0, 765], name: [32, 900, 128, 30], keep: [193, 740, 522, 28], power: [585, 773, 130, 44], log: [193, 773, 384, 92], back: [585, 821, 130, 44], gap: 6, band: [193, 773, 384, 92], undo: [193, 873, 139, 56], end: [340, 873, 375, 56], list: [193, 773, 384, 160] },
  '585x1266-hand': { seat: [2, 876], name: [26, 1010, 144, 42], keep: [200, 846, 377, 30], power: [200, 996, 182, 68], log: [200, 884, 377, 104], back: [390, 996, 187, 68], hand: [8, 1090, 569, 120], gap: 7, band: [8, 1078, 569, 40], undo: [8, 1126, 170, 86], end: [186, 1126, 391, 86], list: [200, 884, 377, 270] },
  '585x1266': { seat: [2, 876], name: [26, 1010, 144, 42], keep: [200, 846, 377, 30], power: [200, 996, 182, 68], log: [200, 884, 377, 104], back: [390, 996, 187, 68], gap: 7, band: [200, 884, 377, 104], undo: [8, 1092, 170, 90], end: [186, 1092, 391, 90], list: [200, 884, 377, 270] },
  '540x960-hand': { seat: [-6, 658], name: [18, 780, 144, 40], keep: [186, 638, 348, 28], power: [186, 758, 170, 66], log: [186, 668, 348, 84], back: [364, 758, 170, 66], hand: [6, 832, 528, 120], gap: 6, band: [6, 830, 528, 36], undo: [6, 872, 170, 78], end: [184, 872, 350, 78], list: [186, 668, 348, 226] },
  '540x960': { seat: [-6, 658], name: [18, 780, 144, 40], keep: [186, 638, 348, 28], power: [186, 758, 170, 66], log: [186, 668, 348, 84], back: [364, 758, 170, 66], gap: 6, band: [186, 668, 348, 84], undo: [6, 842, 170, 90], end: [184, 842, 350, 90], list: [186, 668, 348, 226] },
};
export { barAsked } from './bar-asked';
/** A large screen has the same bar in its middle, under a board of today's size: so many dots to the right and up. */
const MOVED: Record<string, { from: string; by: readonly [x: number, y: number] }> = { '1440x900': { from: '718x937', by: [361, -37] }, '1920x1080': { from: '718x937', by: [601, 143] } };
const shifted = (bar: Bar, [dx, dy]: readonly [number, number]): Bar => Object.fromEntries(Object.entries(bar).map(([part, at]) => [part, Array.isArray(at) ? [at[0] + dx, at[1] + dy, ...at.slice(2)] : at])) as unknown as Bar;
/** The bar of a window, and the form of it that the style sheet knows. */
export function barOf(size: string | undefined): { form?: string; bar?: Bar } {
  const [window = '', hand] = (size ?? '').split('-'), moved = MOVED[window], form = moved ? [moved.from, hand].filter(Boolean).join('-') : size, own = form === undefined ? undefined : BARS[form];
  return { form, bar: own && moved ? shifted(own, moved.by) : own };
}

/** Sets the bar on the table of this match, or takes it away. */
export function setBar(game: HTMLElement, size: string | undefined, dot: number, origin: { x: number; y: number }, fit?: MatchFit): void {
  // The sword (sword.ts) stands in his window and on a phone of 390 x 844. It keeps the places of the bar without cards and puts a hand between the board and the blade.
  const sword = swordAsked() && (!!fit || (dot === 1 ? /^718x937(-hand)?$/ : /^585x1266(-hand)?$/).test(size ?? '')), hand = sword && size!.endsWith('-hand'); if (sword) size = size!.replace('-hand', '');
  const { form, bar } = barOf(size); if (bar && form !== size) game.dataset.broad = ''; else delete game.dataset.broad;
  if (!bar) { if (game.dataset.bar !== undefined) { delete game.dataset.bar; setSword(game); seatOwn(game); arrange(game); for (const name of [...game.style]) if (name.startsWith('--b-')) game.style.removeProperty(name); } return; }
  const put = (name: string, value: number) => { const px = `${+value.toFixed(4)}px`; if (game.style.getPropertyValue(`--b-${name}`) !== px) game.style.setProperty(`--b-${name}`, px); };
  for (const part of ['name', 'keep', 'power', 'log', 'back', 'hand', 'band', 'undo', 'end', 'list'] as const) {
    const [x, y, w, h] = bar[part] ?? [0, 0, 0, 0]; put(`${part}-x`, x * dot - origin.x); put(`${part}-y`, y * dot - origin.y); put(`${part}-w`, w * dot); put(`${part}-h`, h * dot);
  }
  put('gap', bar.gap * dot); put('top', (bar.seat[1] + 6) * dot - origin.y); put('dot', dot);
  if (game.dataset.bar !== form) game.dataset.bar = form!;
  seatOwn(game, sword ? undefined : { x: bar.seat[0] * dot - origin.x, y: bar.seat[1] * dot - origin.y, dot }); setSword(game, sword ? origin : undefined, hand, dot, fit); arrange(game);
}
