import { inkBox } from './sword-grid';
import { write } from './imprint';
import { fit, isReady } from '../../interface/play/page/letters';

/** "Capture or push?" as the choice of the new piece asks (after/new-piece.ts): the question on the scroll with Cancel behind a line, and here the two answers on the blade.
 * The buttons are those of the match. sword.css lays them above the drawing, in every form of the scroll. */
export interface Ask { title: string; cancel: string; answers: readonly [string, string] }
type Box = readonly [x: number, y: number, w: number, h: number];
/** The part of the scroll that holds the question. sword.css gives the rest to Cancel. */
export const QUESTION = .72;

const words = (part: Element | null | undefined) => part?.textContent?.trim().replace(/\s+/g, ' ') ?? '';
/** What the match asks now, when two short answers are enough. */
export function askOf(game: HTMLElement): Ask | undefined {
  if (game.dataset.state !== 'choice') return undefined;
  const [one, two, more] = [...game.querySelectorAll('.play-choices .kd-target-choice > .kd-row > .kd-button')].map(words), title = words(game.querySelector('.play-reader .play-title')), cancel = words(game.querySelector('.play-reader .play-choice-cancel'));
  return one && two && !more && title && cancel ? { title, cancel, answers: [one, two] } : undefined;
}
/** The question on the paper whose words have this place. */
export function drawAsk(pen: CanvasRenderingContext2D, { title, cancel }: Ask, [x, y, w, h]: Box, pressed: string): void {
  if (!isReady()) return; const line = Math.round(x + w * QUESTION), middle = Math.round(y + h / 2), large = w > 400 ? 26 : 20, tall = w > 400 ? 16 : 12;
  write(pen, title, { face: 'strong', size: fit(title, large, line - x - 12, 1, 'strong', 14).size, tone: 'ink', x: Math.round((x + line) / 2), y: middle });
  pen.fillStyle = '#bd8e6e'; inkBox(pen, line, middle - tall, 1, 2 * tall); pen.fillStyle = '#fff1cb'; inkBox(pen, line + 1, middle - tall + 1, 1, 2 * tall);
  write(pen, cancel, { face: 'strong', size: fit(cancel, w > 400 ? 20 : 17, x + w - line - 10, 1, 'strong', 14).size, tone: 'umber', x: Math.round((line + x + w) / 2) + 1, y: middle + (pressed === 'cancel' ? 2 : 0) });
}
