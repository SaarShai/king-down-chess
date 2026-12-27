import type { KingName, PowerName } from '../../../rules/engine';
import { POWER_NAME } from '../../../powers-ui';
import type { Key, Line } from '../page/frame';
import { widthOf, wrap, type Tone } from '../page/letters';
import { powerLines } from '../texts';

/** WHAT THE PAGES BEFORE A MATCH SHARE: the six kings in the order of their pictures, the signs of the powers and the small parts (public/ui/lands/match). All places are in dots. */
export const ROW: readonly KingName[] = ['Flame', 'Frost', 'Spirit', 'Shadow', 'Mud', 'Stratus'];
const FILE: Record<KingName, string> = { Flame: 'flame', Frost: 'frost', Spirit: 'spirit', Shadow: 'shadow', Mud: 'earth', Stratus: 'sky' };
export const LANDS = '/ui/lands/', MATCH = `${LANDS}match/`, SIGNS = `${MATCH}signs.webp`, PARTS = `${MATCH}parts.webp`;
export const fileOf = (king: KingName) => FILE[king];
export const GOLD: Tone = '#ffcc6c', WHITE: Tone = '#fcf5e1', EDGE = '#09090e';
/** The two powers of a king, left and right, as his hall shows them. */
export const PAIR: Record<KingName, readonly [PowerName, PowerName]> = { Flame: ['Strike', 'Haste'], Frost: ['Freeze', 'IceWall'], Spirit: ['HolyLight', 'Mercy'], Shadow: ['Darkness', 'DeathTouch'], Mud: ['March', 'Leap'], Stratus: ['Flight', 'Sacrifice'] };
export type Picture = (src: string) => HTMLImageElement;

const SIGN = { w: 36, h: 38 } as const;
/** The sign of a power, with its middle on x, y. */
export function sign(pen: CanvasRenderingContext2D, picture: Picture, king: KingName, power: PowerName, lit: boolean, x: number, y: number): void {
  const column = PAIR[king].indexOf(power) * 2 + (lit ? 0 : 1);
  pen.drawImage(picture(SIGNS), column * SIGN.w, ROW.indexOf(king) * SIGN.h, SIGN.w, SIGN.h, Math.round(x) - 18, Math.round(y) - 19, SIGN.w, SIGN.h);
}
const PIECES = { on: [0, 0, 67, 31], off: [70, 0, 67, 31], close: [142, 0, 37, 37], next: [182, 0, 40, 40], turn: [2, 46, 69, 80], 'turn-off': [74, 46, 69, 80], match: [146, 46, 69, 80], 'match-off': [218, 46, 69, 80] } as const;
export function part(pen: CanvasRenderingContext2D, picture: Picture, name: keyof typeof PIECES, x: number, y: number): void {
  const [left, top, w, h] = PIECES[name]; pen.drawImage(picture(PARTS), left, top, w, h, x, y, w, h);
}
/** The X of these pages: its place, its sign and its key. */
export const closeKey = (press: () => void): Key => ({ id: 'close', at: [644, 17, 58, 58], text: 'Close', press });
export const drawClose = (pen: CanvasRenderingContext2D, picture: Picture, pressed: string) => part(pen, picture, 'close', 654, 28 + (pressed === 'close' ? 2 : 0));

/** Where the approved pictures break a rule: the first words of its next lines. A rule with other words breaks by its width. */
const BREAKS: Partial<Record<PowerName, readonly string[]>> = {
  Strike: ['without'], Haste: ['without'], Freeze: ['one turn.'], IceWall: ['a push'], HolyLight: ['No enemy', 'on its'], Mercy: ['pawns and', 'capture your'], Darkness: ['ahead or', 'capture only'], DeathTouch: ['1 away', 'if clear'], March: ['2 squares', 'if both'], Leap: ['over your'], Flight: ['an empty'], Sacrifice: ['a piece'],
};
/** The width for a rule on all three pages: the free room inside the narrowest frame, with air on both sides. */
export const RULE_ROOM = 242;
/** The lines of a rule: as the approved picture breaks them, else by the width, all of them about as long. */
export function ruleLines(power: PowerName, room: number, size: 16 | 18 = 18): string[] {
  const text = powerLines[power] ?? '', drawn = (BREAKS[power] ?? []).reduce<string[]>((done, start) => { const last = done.at(-1)!, at = last.indexOf(` ${start}`); return at < 0 ? done : [...done.slice(0, -1), last.slice(0, at), last.slice(at + 1)]; }, [text]);
  if (drawn.length > 1 && drawn.every(line => widthOf(line, size, 'regular') <= room)) return drawn;
  let lines = wrap(text, size, room, 'regular'); for (let less = room - 6; less > 90; less -= 6) { const next = wrap(text, size, less, 'regular'); if (next.length > lines.length) break; lines = next; } return lines;
}
/** The same few lines, with a break after a sentence where that fits, and else about as long as each other: no word stands alone on the last line. */
export function evenLines(text: string, size: number, room: number): string[] {
  let lines = wrap(text, size, room, 'regular'); const most = lines.length, sentences = text.split(/(?<=\.) /);
  if (sentences.length === most && sentences.every(line => widthOf(line, size, 'regular') <= room)) return sentences;
  for (let less = room - 8; less > room / 3; less -= 8) { const next = wrap(text, size, less, 'regular'); if (next.length > most) break; lines = next; }
  return lines;
}
/** The larger letters when the rule stands in `most` lines, else the smaller ones. */
export const ruleSize = (power: PowerName, room: number, most: number): 16 | 18 => ruleLines(power, room).length <= most ? 18 : 16;
export const ruleWords = { face: 'regular', tone: WHITE } as const;
/** The key of a power says its name and its rule, and whether it is the chosen one. */
export const powerKey = (power: PowerName, at: Key['at'], chosen: boolean | undefined, press: () => void): Key => ({
  id: `power-${power}`, at, text: POWER_NAME[power], name: `${POWER_NAME[power]}. ${powerLines[power] ?? ''}`, marks: chosen === undefined ? undefined : { 'aria-pressed': String(chosen) }, press,
});
export const heading = (text: string, x: number, y: number): Line => ({ text, as: 'h1', word: { size: 32, tone: 'sand', x, y } });
/** Under a finger the stone sinks: its face stands two dots lower and darker. */
export function sink(pen: CanvasRenderingContext2D, [x, y, w, h]: Key['at'], fill = 'rgba(3,3,10,.3)'): void {
  const face = pen.getImageData(x, y, w, h - 2); pen.putImageData(face, x, y + 2); pen.fillStyle = fill; pen.fillRect(x, y, w, h);
}
