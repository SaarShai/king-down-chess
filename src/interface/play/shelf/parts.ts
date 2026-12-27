import { diamond, fill } from '../field-guide/draw';
import { widthOf, write } from '../page/letters';

/** What the pages of the shelf share: the sign of the way out, the gold words between two lines, and the days as they are written there. */
type Pen = CanvasRenderingContext2D;
export const GOLD = ['#fff1bc', '#ffc34b'] as const, SILVER = ['#fffbec', '#d4e1f9'] as const, CREAM = ['#fff7e0', '#d5c2b8'] as const, NIGHT = '#100d1d' as const;
export function cross(pen: Pen, x: number, y: number, r = 11): void {
  const dots = (tone: string, dx: number, dy: number) => { pen.fillStyle = tone; for (let i = -r; i <= r; i++) for (const side of [1, -1]) { const wide = Math.abs(i) < r ? 1 : 0; pen.fillRect(x + i - wide + dx, y + i * side + dy, 2 * wide + 1, 1); } };
  for (let dy = -1; dy <= 2; dy++) for (const dx of [-1, 1]) dots('#0c0b22', dx, dy); dots('#fff8e6', 0, 0);
}
/** The gold step of a page. Its letters are set by its key. */
/** `part`: how much of the two lines is gold already, while something is being made. */
export function rules(pen: Pen, text: string, x: number, y: number, size: number, part = 1): void {
  const from = Math.floor(widthOf(text, size) / 2) + 28;
  for (const side of [-1, 1]) { const at = x + from * side; const long = Math.round(87 * part); if (part < 1) fill(pen, '#4a3a34', side < 0 ? at - 86 : at, y - 1, 87, 2); fill(pen, '#dca949', side < 0 ? at + 1 - long : at, y - 1, long, 2); diamond(pen, '#ffcc63', at, y, 4); }
}
export const action = (pen: Pen, text: string, x: number, y: number, size = 32) => { write(pen, text, { size, x, y, tone: GOLD, edge: NIGHT }); rules(pen, text, x, y, size); };
