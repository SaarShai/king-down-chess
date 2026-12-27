import './lineup.css';
import type { Press } from '../../interface/play/lineup-choice';
import { isReady, ready, sizeOf, widthOf, write } from '../../interface/play/page/letters';


type At = readonly [x: number, y: number];
type Box = readonly [x: number, y: number, wide: number, tall: number];
/** Where the strip lies on the paper, in dots from its corner: the middles of the arrows, of the name and of Shuffle, the room of the name, the hairline, and what a finger can press. */
interface Form { size?: number; back: At; name: At; next: At; shuffle: At; room: number; line: Box; places: Record<'back' | 'name' | 'next' | 'shuffle', Box> }
/** One row. `reach` is half a finger, in dots: 22 pixels are 33 dots on a phone. */
const row = (reach: number): Form => {
  const line = 342, from = 319 - Math.max(reach, 2 * reach - 23), top = 43 - Math.max(29, reach), tall = 2 * Math.max(29, reach);
  return { back: [51, 43], name: [185, 43], next: [319, 43], shuffle: [401, 43], room: 228, line: [line, 27, 1, 33],
    places: { back: [51 - reach, top, 2 * reach, tall], name: [51 + reach, top, from - 51 - reach, tall], next: [from, top, line - from, tall], shuffle: [line + 1, top, 123, tall] } };
};
/** Above a hand of cards on a phone the paper is shorter: Shuffle stands below the name. */
export const SHORT: Form = { back: [42, 37], name: [169, 37], next: [296, 37], shuffle: [169, 73], room: 200, line: [43, 53, 252, 1], places: { back: [9, -13, 66, 66], name: [75, -13, 188, 66], next: [263, -13, 66, 66], shuffle: [14, 55, 310, 66] } };
/** Beside the name of the King opposite, over his open cards, the paper is one low row (his-hand.ts), and its corner is the middle of that row. With a clock the row lies on the foot of the paper. */
export const beside = (clock: boolean): Form => { const top = clock ? -27 : -22; return { size: 18, back: [35, 0], name: [106, 0], next: [177, 0], shuffle: [246, 0], room: 108, line: clock ? [200, -12, 1, 22] : [200, -13, 1, 26], places: { back: [13, top, 44, 44], name: [57, top, 98, 44], next: [155, top, 44, 44], shuffle: [201, top, 94, 44] } }; };

const stripIn = (game: HTMLElement) => game.querySelector<HTMLElement>(':scope > .lineup-strip[data-open]');
/** What the strip shows now, for the view of the sword: it draws again when this changes. */
export const lineupOf = (game: HTMLElement): string => stripIn(game)?.dataset.lineup ?? '';

/** The mark under the piece that you hold: it can change places with another one of its row. The dots of the approved picture. */
const SWAP_INK: Record<string, string> = { a: '#230e1f', b: '#351123', c: '#ffdd75', d: '#fff4ab', e: '#eb9426', f: '#f7b82c', g: '#ffc54b', h: '#fffbe2', i: '#ab491a', j: '#d57a14' };
const SWAP = [
  '.........aaa.......................aa..........',
  '........aaaaa.....................aaaaa........',
  '......aaabcaa.....................aacaaaa......',
  '.....aaaddeaa.....................aafdcaaa.....',
  '...aaagdcceaaaaaaaaaaaaaaaaaaaaaaaaafccdbaaa...',
  '..aaacdcccebaaaaaaaaaaaaaaaaaaaaaaabfcccccaaa..',
  '.aagdccccchhhhhhhhhhhhhhhhhhhhhhhhhhhccccccgaa.',
  'aaicgeeeefggfffffggggggggggggffffffffeeeeecciaa',
  'aaajjeefeeiiiiiiiiiiiiiiiiiiiiiiiiiiifeeeeiiaaa',
  '.aaaajjeefjbaaaaaaaaaaaaaaaaaaaaaaabjfeeiiaaaa.',
  '...aaabjeejaaaaaaaaaaaaaaaaaaaaaaaaajfeibaaa...',
  '.....aaaiieaa.....................aafiiaaa.....',
  '......aaaaiaa.....................aaiaaaa......',
  '........aaaaa.....................aaaaa........',
  '..........aa.......................aa..........',
] as const;
/** From the lower edge of the square to the top of that mark. */
const UNDER = 20;

/** An arrow of one stroke, three dots thick. */
function arrow(pen: CanvasRenderingContext2D, x: number, y: number, way: -1 | 1, down: boolean): void {
  pen.fillStyle = down ? '#8a3917' : '#2b1825'; if (down) { x += way; y++; }
  for (let k = -7; k <= 7; k++) pen.fillRect(x + way * (4 - Math.abs(k)) - 1, y + k, 3, 1);
}
/** Draws the strip on the paper that hangs at `corner`, and lays its buttons there. False while the lineup is not to be chosen: the scroll shows what it always shows. */
export function hangLineup(pen: CanvasRenderingContext2D, [x, y]: At, game: HTMLElement, again: () => void, own?: Form): boolean {
  const strip = stripIn(game); if (!strip) return false;
  if (strip.hidden) strip.hidden = false;
  // One dot of this canvas can be less than a pixel of the page, and the paper hangs higher when you hold cards.
  const { canvas } = pen, { e, f } = pen.getTransform(), dot = parseFloat(canvas.style.width) / canvas.width || 1, form = own ?? row(Math.max(23, Math.ceil(22 / dot)));
  const [left, top] = [canvas.style.left, canvas.style.top].map(side => parseFloat(side) || 0);
  for (const [part, [u, v, wide, tall]] of Object.entries(form.places)) Object.assign(strip.querySelector<HTMLElement>(`.lineup-${part}`)!.style, { left: `${left + (x + e + u) * dot}px`, top: `${top + (y + f + v) * dot}px`, width: `${wide * dot}px`, height: `${tall * dot}px` });
  if (!isReady()) { void ready().then(again); return true; }
  const [name, down, picked] = JSON.parse(strip.dataset.lineup!) as [name: string, down: Press, picked?: number], face = 'bold' as const; let size = sizeOf(form.size ?? 24, face); while (size > 14 && widthOf(name, size, face) > form.room) size = sizeOf(size - 1, face);
  arrow(pen, x + form.back[0], y + form.back[1] - 1, -1, down === 'back'); arrow(pen, x + form.next[0], y + form.next[1] - 1, 1, down === 'next');
  write(pen, name, { face, size, tone: '#2b1825', x: x + form.name[0], y: y + form.name[1] });
  const [u, v, wide, tall] = form.line; pen.fillStyle = '#b9825c'; pen.fillRect(x + u, y + v, wide, tall);
  write(pen, 'Shuffle', { face, size: sizeOf(form.size ? 18 : 20, face), tone: down === 'shuffle' ? '#9c3b14' : '#6d321e', x: x + form.shuffle[0], y: y + form.shuffle[1] + 1 + Number(down === 'shuffle') });
  if (picked !== undefined) {
    const at = game.querySelector(`.play-square[data-square="${picked}"]`)?.getBoundingClientRect(), page = canvas.getBoundingClientRect(); if (!at) return true;
    const from = Math.round((at.x + at.width / 2 - page.x) / dot - SWAP[0].length / 2), below = Math.round((at.bottom - page.y) / dot) - UNDER;
    pen.save(); pen.setTransform(1, 0, 0, 1, 0, 0);
    SWAP.forEach((dots, v) => [...dots].forEach((ink, u) => { if (ink !== '.') { pen.fillStyle = SWAP_INK[ink]; pen.fillRect(from + u, below + v, 1, 1); } })); pen.restore();
  }
  return true;
}
