import { drawOnlineWays } from './online-end';
import { setDial } from './dial';
import { fit, isReady, ready, sizeOf, write } from '../page/letters';
import { crestOf, landOf, nextOf, wordsOf, type End, type Outcome } from './end';


type Get = (name: string) => HTMLImageElement | undefined;
const part = (name: string) => `ends/phone/${name}`, partsOf = (land: string) => ['decree', 'foot', `blade-${land}`, `cords-${land}`].map(part);
/** Asks for the letters and the parts of this land before the match ends. */
export function readyEndPhone(land: string | undefined, get: Get): void { void ready().catch(() => {}); for (const name of partsOf(landOf(land))) get(name); }
/** Where the cloth and the middle of the words stand here, and the room of the words. The cloth of the window moves with its own left edge. */
function placeOf(name: string | undefined, outcome: Outcome): { at: readonly [x: number, y: number]; mid: number; room: number } {
  if (outcome === 'draw') return { at: [38, 103], mid: 382, room: 291 };
  if (name === 'lose-time') return { at: [25, 103], mid: 377, room: 302 };
  return name ? { at: [outcome === 'loss' ? 47 : 48, 105], mid: 355, room: 346 } : { at: [0, 0], mid: 292, room: 460 };
}
const FOOT = { y: 957, 'to-home': [111, 100], 'to-past': [292, 236], 'to-share': [473, 100], rules: [166, 418] } as const;
/** Draws the page. `down` is how far the decree still has to fall, `pressed` the way under a finger. */
export function drawEndPhone(pen: CanvasRenderingContext2D, end: End, outcome: Outcome, land: string | undefined, { pressed, down, get, again, sky }: { pressed: string; down: number; get: Get; again: () => void; sky?: { top: number; height: number } }): void {
  const own = landOf(land), show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, cords = get(part(`cords-${own}`)), letters = isReady(); if (!letters) void ready().then(again, () => {});
  const crest = crestOf(end, outcome), { at, mid, room } = placeOf(crest.name, outcome), { title, said, why } = wordsOf(end, outcome);
  // The sheet of the cords: 363 rows from the top, and then the rows from 820 down to the paper. The board covers the first of those.
  if (cords) pen.drawImage(cords, 0, 411, 585, 92, 0, 868, 585, 92);
  // Shorten the paper above the back rank. Its text keeps the full width
  // and the seal keeps its proportions, even on the shortest painted phone.
  const scale = sky ? Math.min(1, (sky.height - 6) / 211) : 1;
  pen.save();
  if (sky) {
    pen.imageSmoothingEnabled = false;
    pen.translate(0, Math.round(sky.top + (sky.height - 211 * scale) / 2 - 87 * scale));
    pen.scale(1, scale);
  }
  if (cords) pen.drawImage(cords, 0, 0, 585, 363, 0, Math.min(0, down), 585, 363);
  pen.translate(0, down); show(part('decree'), 9, 87);
  if (crest.name) {
    pen.save(); pen.translate(Math.round(110 * (1 - scale)), 0); pen.scale(scale, 1);
    show(`ends/${crest.name}`, ...at);
    if (crest.name === 'lose-time') setDial(pen, at, end.time ?? '');
    pen.restore();
  }
  if (letters) {
    // Each sentence keeps one line while its letters stay large enough; a longer one takes two of the same size.
    const rows = (text: string, face: 'bold' | 'regular', tone: 'ink' | '#82321d' | '#522937') => {
      const split = fit(text, fit(text, 24, room, 1, face, 20).size, room, 2, face, 17);
      const lines = split.lines.length === 2 && text.includes(' ghost crown ') ? text.split(/ (?=ghost crown )/) : split.lines;
      const size = Math.min(...lines.map(line => fit(line, 24, room, 1, face).size));
      return lines.map(line => ({ text: line, face, tone, size }));
    };
    const lines = [...said ? why ? rows(said, 'bold', 'ink') : rows(said, 'regular', '#522937') : [], ...why ? rows(why, 'regular', '#82321d') : []], step = lines.length > 3 ? 25 : 31, first = lines.length > 2 ? 142 : lines.length > 1 ? 148 : 160;
    pen.scale(1, 1 / scale);
    const lineGap = lines.length > 2 ? step : 37, after = lines.length > 2 ? 43 : lines.length > 1 ? 50 : 58;
    const titleSize = Math.min(38, Math.floor((after - 5) * scale));
    write(pen, title, { size: fit(title, titleSize, room, 1).size, tone: 'ink', x: mid, y: Math.round(first * scale) });
    lines.forEach(({ text, face, tone, size }, i) => write(pen, text, {
      size: sizeOf(Math.min(size, lineGap * scale), face), face, tone, x: mid, y: Math.round((first + after + i * lineGap) * scale),
    }));
  }
  pen.restore(); show(part('foot'), 17, 898);
  if (letters && end.online) drawOnlineWays(pen, end.online, true);
  if (letters) for (const { id, text } of end.links) { const [x, wide] = FOOT[id as 'to-home' | 'to-past' | 'to-share']; write(pen, text, { size: fit(text, 24, wide, 1).size, tone: 'ink', x, y: FOOT.y + (pressed === id ? 2 : 0) }); }
  // With two ways one rule stands between them: no empty place where Look back would be.
  for (const x of end.links.length > 2 ? FOOT.rules : end.links.length > 1 ? [291] : []) { pen.fillStyle = '#ae7850'; pen.fillRect(x, FOOT.y - 19, 2, 39); }
  const low = pressed === 'to-next' ? 3 : 0, next = nextOf(end, outcome), draw = outcome === 'draw'; show(part(draw ? 'twin' : `blade-${own}`), 12, (draw ? 1087 : 1074) + low);
  if (letters) write(pen, next, { size: fit(next, 28, draw ? 190 : 340, 1).size, tone: 'gold', x: draw ? 292 : 323, y: (draw ? 1122 : 1120) + low });
}
