import './answers.css';
import { fit, isReady, ready, sizeOf, widthOf, write } from '../../interface/play/page/letters';

/** A QUESTION WITH OTHER ANSWERS ("Choose the piece that returns."): "Capture or push?" has its answers on the sword (ask.ts); the answers here are longer or more than two, so they stand on the scroll in large letters with a hairline between them, as the ways on after a match, and Cancel on the sword. The square in question has its gold corners on the board.
 * The question stands above its answers only where they do not say it themselves, and where the paper has room for it. The buttons are real ones (interface/play/ask-strip.ts) and keep the question for a listener; here they get their places. */
export interface Answers { prompt: string; answers: readonly string[] }
/** The paper that can be written on: its middle, its size, and the largest letters. */
export interface Sheet { x: number; y: number; wide: number; tall: number; size: number }
/** The scroll of a match, and the taller one with a clock, which also takes a longer question; the short one above a hand on a phone; the low one beside the open cards opposite; and the papers of the Daily and of a lesson. */
export const SHEETS = {
  match: { x: 448, y: 785, wide: 420, tall: 58, size: 26 }, long: { x: 448, y: 782, wide: 420, tall: 94, size: 26 }, short: { x: 320, y: 915, wide: 310, tall: 80, size: 24 }, low: { x: 154, y: 0, wide: 282, tall: 36, size: 20 },
  daily: { x: 359, y: 784, wide: 484, tall: 96, size: 32 }, task: { x: 292, y: 1035, wide: 420, tall: 120, size: 32 },
} as const satisfies Record<string, Sheet>;
/** The question needs more than one row. */
export const isLong = (ask: Answers): boolean => { const { cells, ask: head } = answerCells(ask, SHEETS.long, 44); return !!head || cells.at(-1)!.y > cells[0].y; };
export interface Cell { text: string; size: number; x: number; y: number; /** What a finger can press. */ place: readonly [x: number, y: number, wide: number, tall: number] }
type Wide = (text: string, size: number) => number;
/** Where every answer stands: side by side, or two and two when they are long. `finger` is the least height of a button, in dots. */
export function answerCells({ prompt, answers }: Answers, { x, y, wide, tall, size }: Sheet, finger: number, wideOf: Wide = (text, size) => widthOf(text, size, 'bold')): { cells: Cell[]; ask?: { size: number; y: number }; lines: (readonly [x: number, y: number, wide: number, tall: number])[] } {
  const n = answers.length, across = n < 4 && answers.every(text => wideOf(text, 18) <= wide / n - 20) ? n : 2, rows = Math.ceil(n / across), room = wide / across, own = answers.every(text => prompt.toLowerCase().includes(text.toLowerCase()));
  const told = !own && rows === 1 && tall >= 80 && wideOf(prompt, 14) <= wide, high = rows > 1 ? tall / rows : finger, first = rows > 1 ? y - high / 2 : told ? y + 13 : y;
  let letters = sizeOf(rows > 1 ? Math.min(size, 24) : told ? Math.min(size, 26) : size); while (letters > 14 && answers.some(text => wideOf(text, letters) > room - 20)) letters = sizeOf(letters - 1);
  const cells = answers.map((text, i) => { const row = Math.floor(i / across), alone = i === n - 1 && i % across === 0, middle = alone ? x : x - wide / 2 + room * (i % across + .5), at = first + row * high; return { text, size: letters, x: Math.round(middle), y: Math.round(at), place: [Math.round(middle - room / 2), Math.round(at - high / 2), Math.round(room), Math.round(high)] as const }; });
  const lines = Array.from({ length: rows }, (_, row) => Array.from({ length: Math.min(across, n - row * across) - 1 }, (_, i) => [Math.round(x - wide / 2 + room * (i + 1)), Math.round(first + row * high) - (rows > 1 ? 12 : 16), 1, rows > 1 ? 25 : 33] as const)).flat();
  return { cells, ...told && { ask: { size: wideOf(prompt, 18) <= wide ? 18 : 14, y: y - 23 } }, lines };
}
const stripIn = (game: HTMLElement) => game.querySelector<HTMLElement>(':scope > .ask-strip');
/** What the match asks now, for the view of the sword. */
export function answersOf(game: HTMLElement): Answers | undefined {
  const strip = stripIn(game); return strip ? { prompt: strip.ariaLabel ?? '', answers: [...strip.querySelectorAll('.ask-answer')].map(button => button.ariaLabel ?? '') } : undefined;
}
/** Writes the question on the paper and lays its buttons there. `down` is the answer under the finger. */
export function hangAnswers(pen: CanvasRenderingContext2D, game: HTMLElement, sheet: Sheet, down: number, again: () => void): void {
  const strip = stripIn(game), ask = answersOf(game); if (!strip || !ask) return; if (!isReady()) { void ready().then(again, () => {}); return; }
  const { canvas } = pen, { e, f } = pen.getTransform(), dot = parseFloat(canvas.style.width) / canvas.width || 1, [left, top] = [canvas.style.left, canvas.style.top].map(side => parseFloat(side) || 0), { cells, ask: head, lines } = answerCells(ask, sheet, Math.ceil(44 / dot));
  strip.querySelectorAll<HTMLElement>('.ask-answer').forEach((button, i) => { const [x, y, wide, tall] = cells[i].place; Object.assign(button.style, { left: `${left + (x + e) * dot}px`, top: `${top + (y + f) * dot}px`, width: `${wide * dot}px`, height: `${tall * dot}px` }); });
  if (head) write(pen, ask.prompt, { face: 'bold', size: fit(ask.prompt, head.size, sheet.wide, 1).size, tone: '#6d321e', x: sheet.x, y: head.y });
  pen.fillStyle = '#b9825c'; for (const line of lines) pen.fillRect(...line);
  cells.forEach(({ text, size, x, y }, i) => write(pen, text, { face: 'bold', size: fit(text, size, sheet.wide, 1).size, tone: down === i ? '#9c3b14' : '#2b1825', x, y: y + Number(down === i) }));
}
