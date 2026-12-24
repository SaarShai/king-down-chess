/** What only the clips of cards draw: the choice of a new figure, the numbers of Rally, the lost piece of Salvation, the copy that Mirror makes, and a card that rests. */
import { LETTERS, colorOf, type CardName } from '../../rules/engine';
import type { Cell, Scene } from './motion';
import { ME, type Mark, type Script } from './script';

type Rect = (x: number, y: number, w: number, h: number, colour: string) => void;
type Spot = readonly [x: number, y: number];
/** Squares on which a card works only: they burn inside one frame. */
export const AREAS: Partial<Record<CardName, readonly number[]>> = { Burn: [27, 28, 35, 36], FireStarter: [56, 57, 58, 59, 60, 61, 62, 63] };
/** The part of a wide card painting that shows on a small card: its left edge. */
export const CARD_CUTS: Record<string, readonly [number]> = { Salvation: [45], MirrorB: [57], EarthQuake: [20], FireStarter: [30], Rally: [34], MorphP: [42], Curse: [46], SkyLift: [58] };
export const CARD_FONT: Record<string, string[]> = { b: ['1000', '1000', '1110', '1001', '1001', '1001', '1110'], F: ['1111', '1000', '1000', '1110', '1000', '1000', '1000'] };
const LINE = '#241827', GOLD = '#ffd768';

/** The clip opens with a move of the opponent, and this is still going on. */
export const opens = (script: Script, t: number): boolean => { const p = script.plays[0]; return script.start.turn !== ME && !!p && t < p.at + p.ms; };

/** The type of figure that a tap on `=N` or `=B` chooses. */
export const typeAsked = (spot: string) => LETTERS.indexOf(spot[1]);
/** Where the figure `i` of a choice stands: over the pawn, inside the picture. */
export function choiceSpot(i: number, count: number, squareX: number, squareY: number, size: number, width: number): Spot {
  const wide = count * size, left = Math.max(10, Math.min(width - wide - 10, squareX + size / 2 - wide / 2)); return [Math.round(left + i * size), squareY - size - 8];
}
const DIGITS = [['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'], ['##.', '..#', '..#', '.#.', '#..', '#..', '###']];
interface Marks { script: Script; t: number; s: Scene; rect: Rect; square(sq: number): Spot; size: number; choiceAt(i: number): Spot; choice?: Mark; figure(type: number, x: number, y: number): void }

/** Marks over the figures: the numbers of Rally's two pieces, a tap on a figure that cannot move now, and the panel that asks for a new piece. */
export function cardMarks({ script, t, s, rect, square, size, choiceAt, choice, figure }: Marks): void {
  script.plays.filter(p => p.move.power === 'rally' || p.before.rage === 3).forEach((p, i) => { // the numbers of Haste (draw-powers.ts), at the same place
    const from = p.at + p.ms * .75, until = script.taps.find(e => e.spot === 'end' && e.at > p.at)?.at ?? Infinity; if (t < from || t >= until + 200) return;
    const [X, Y] = square(p.move.to), big = t < from + 120 ? 2 : 0, x = X + 4 - big, y = Y + 4 - big;
    s.sparks.push(() => { rect(x, y, 16 + 2 * big, 22 + 2 * big, LINE); rect(x + 2, y + 2, 12 + 2 * big, 18 + 2 * big, big ? '#ffffff' : GOLD); DIGITS[i].forEach((row, j) => [...row].forEach((c, n) => { if (c === '#') rect(X + 9 + n * 2, Y + 8 + j * 2, 2, 2, LINE); })); });
  });
  const rest = script.taps.find(p => p.rests && p.square !== undefined && t >= p.at && t < p.at + 900);
  if (rest) { const [x, y] = square(rest.square!), u = t - rest.at; if (u < 740 || u % 80 < 40) s.sparks.push(pen => pen.cross(x + size - 14, y + 15 - (u < 60 ? 0 : u < 120 ? 4 : 2))); }
  if (!choice?.asks) return;
  const pick = script.taps.find(p => p.spot[0] === '='), types = choice.asks, [x, y] = choiceAt(0), wide = types.length * size, tail = square(choice.sources[0])[0] + Math.floor(size / 2);
  s.sparks.push(() => {
    rect(x - 5, y - 5, wide + 10, size + 10, LINE); rect(x - 3, y - 3, wide + 6, size + 6, GOLD); rect(x - 1, y - 1, wide + 2, size + 2, LINE); for (let i = 0; i < 6; i++) rect(tail - 6 + i, y + size + 3 + i, 12 - 2 * i, 1, GOLD);
    types.forEach((type, i) => { const [X, Y] = choiceAt(i), down = !!pick && t >= pick.at - 60 && i === 0; rect(X + 2, Y + 2, size - 4, size - 4, down ? GOLD : '#3b4a5e'); rect(X + 2, Y + 2, size - 4, 2, down ? '#fff3a6' : '#5b6b86'); figure(type, X + Math.floor(size / 2), Y + size - 5); });
  });
}
/** Salvation: the lost piece waits below the board, pale as a ghost (as with Sacrifice). The card calls it, and it goes into the floor of its new square. */
export function lostRook(script: Script, t: number, home: Spot, foot: (x: number, y: number) => Spot, cell: Cell, draw: (code: number, x: number, y: number, gone: number) => void): void {
  const call = script.plays.find(p => p.move.power === 'salvation'), loss = call && script.plays.find(p => p.at < call.at && p.move.captures.some(sq => p.before.board[sq] && colorOf(p.before.board[sq]) === ME)); if (!loss) return;
  const since = t - loss.at - loss.ms, code = loss.before.board[loss.move.captures[0]], u = Math.max(0, Math.min(1, (t - call.at) / 240)); if (since < 0 || u >= 1) return;
  const c = cell(call.move.to), [x, y] = foot(c.x, c.y), k = u * u * (3 - 2 * u), rise = since < 320 ? Math.round(14 * (1 - since / 320)) : 0;
  draw(code, Math.round(home[0] + (x - home[0]) * k), Math.round(home[1] + (y - home[1]) * k - 26 * Math.sin(Math.PI * k)) - rise, since < 320 ? 7 - Math.floor(since / 80) : 3 + Math.floor(u * 4));
}
/** The lock of the match on a card that has no target now. */
export function drawLock(rect: Rect, x: number, y: number): void {
  rect(x + 3, y, 8, 2, LINE); rect(x + 1, y + 2, 12, 6, LINE); rect(x + 3, y + 2, 8, 2, '#c9d3dc'); rect(x + 3, y + 4, 2, 4, '#c9d3dc'); rect(x + 9, y + 4, 2, 4, '#c9d3dc'); rect(x + 5, y + 4, 4, 4, '#5b4a58');
  rect(x - 1, y + 8, 16, 11, LINE); rect(x + 1, y + 10, 12, 7, GOLD); rect(x + 1, y + 15, 12, 2, '#b06a1d'); rect(x + 6, y + 11, 2, 4, LINE);
}
const SILVER = [[255, 255, 255], [196, 220, 244], [118, 150, 204], [52, 70, 124]] as const;
/** The painting of a card as a glass shows it: turned round, and silver. */
export function mirrored(canvas: HTMLCanvasElement, picture: CanvasImageSource, cut: number): HTMLCanvasElement {
  const g = canvas.getContext('2d', { willReadFrequently: true })!, { width: w, height: h } = canvas; g.translate(w, 0); g.scale(-1, 1); g.drawImage(picture, cut, 6, w, h, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h), d = data.data;
  for (let i = 0; i < d.length; i += 4) { const luma = .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; [d[i], d[i + 1], d[i + 2]] = SILVER[luma > 170 ? 0 : luma > 110 ? 1 : luma > 55 ? 2 : 3]; }
  g.putImageData(data, 0, 0); return canvas;
}
