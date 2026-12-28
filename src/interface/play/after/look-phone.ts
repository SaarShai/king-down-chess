import { fit, isReady, sizeOf, widthOf, wrap, type Face } from '../page/letters';
import { write } from '../../../render/lands/imprint';
import { landOf } from './end';


type Get = (name: string) => HTMLImageElement | undefined;
const part = (name: string) => `ends/phone/${name}`;
/** The left upper corner of the plate, its middle, and half the way of the gem. The colours of the way lie in the rows that the painter's own cut gave them. */
export const PLATE = { x: 14, y: 911, mid: 292, half: 198, seat: 973, fill: [['#ffe894', 58, 1], ['#ffce57', 59, 2], ['#ffb32c', 61, 1], ['#ff9d20', 62, 1], ['#f08514', 63, 1], ['#d56211', 64, 2], ['#9d330c', 66, 1]] } as const;
/** The sentence: the middle of its lines, their room, the first line and the way to the next. A match with a costly turn keeps two lines for what that turn cost, so the sentence always begins at the same place. */
export const SAID = { x: 355, room: 346, first: { cost: 173, plain: 192 }, step: 26 } as const;

/** A line never ends on a small word, and a square never stands alone on the next one: “… moves / from d2 to d4.” */
const SMALL = '(?:a|an|the|to|on|of|from|in|at|by|with|and|or|your|its|his|her)', PLACES = new RegExp(`(?<!\\b${SMALL}) (?=${SMALL}\\b)`, 'i');
const known = new Map<string, Said>();
export interface Said { size: number; step: number; lines: string[] }
/** A sentence in whole words and whole lines: as large as it can stand in at most `most` lines (one more when the letters are small), and then as even as it can be. A tale that is too long for the paper loses its last part, never a piece of a word. */
export function sentence(text: string, most: number, face: Face): Said {
  const key = `${face} ${most} ${text}`, before = known.get(key); if (before) return before;
  let made: Said | undefined;
  for (let size = sizeOf(24, face); !made; size = sizeOf(size - 1, face)) {
    const small = size < 20, rows = most > 2 && small ? most + 1 : most, wide = (line: string) => widthOf(line, size, face), fits = (lines: readonly string[]) => lines.length <= rows && lines.every(line => wide(line) <= SAID.room);
    const parts = text.split(PLACES), ways = parts.length > 12 ? [] : Array.from({ length: 1 << (parts.length - 1) }, (_, way) => parts.reduce<string[]>((lines, part, i) => { if (i && !(way >> (i - 1) & 1)) lines[lines.length - 1] += ` ${part}`; else lines.push(part); return lines; }, [])).filter(fits);
    const uneven = (lines: readonly string[]) => lines.reduce((sum, line) => sum + wide(line) ** 2, 0), best = ways.sort((a, b) => a.length - b.length || uneven(a) - uneven(b))[0] ?? wrap(text, size, SAID.room, face);
    if (fits(best)) made = { size, step: small ? 21 : SAID.step, lines: best };
    else if (size <= 18 ||sizeOf(size - 1, face) >= size) { const shorter = text.replace(/[;.] [^;.]*[;.]?$/, '.'); made = shorter.length < text.length ? sentence(shorter, most, face) : { size, step: 21, lines: best.slice(0, rows) }; }
  }
  if (known.size > 400) known.clear(); known.set(key, made); return made;
}

/** On a short phone shorten the paper, never the glyphs. Keep up to four lines
 * between the heading and the lower crease, with the same heading for each turn. */
export function reviewType(scale: number, count: number) {
  const head = Math.round(138 * scale), last = Math.round(267 * scale);
  const title = sizeOf(Math.max(22, 32 * scale)), link = sizeOf(Math.max(18, 24 * scale));
  const first = head + Math.round((title + link) / 2) + 5;
  const step = Math.min(26, Math.floor((last - first) / Math.max(1, count - 1)));
  return { head, title, link, first, step: Math.max(14, step) };
}

export interface PhoneLook {
  /** A short phone has less room between the top of the window and rank eight. */
  sky?: { y: number; scale: number };
  land: string; get: Get; words: { title: string; play: string; moves: string }; pressed: string;
  /** What happened at this moment, and what the turn cost. `costs`: some turn of this match has a cost. */
  said: string; dear?: string; costs: boolean;
  /** Draws the rows of the moves instead of the sentence. */
  rows?: () => void;
  /** The slider: how far the gem stands from the middle, the cuts, the seat before the costly turn, the count, and which way it can go. */
  gem: number; cuts: readonly { x: number; long: boolean }[]; tab?: number; count: string; less: boolean; more: boolean; held: boolean; friend?: string;
  /** The match can go on from here: the blade is out. */
  bare: boolean;
}
export function drawLookPhone(pen: CanvasRenderingContext2D, look: PhoneLook): void {
  const { land, get, words, pressed, said, dear, costs, rows, bare } = look, own = landOf(land), letters = isReady(), show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); };
  const cords = get(part(`cords-${own}`));
  if (cords) pen.drawImage(cords, 0, 411, 585, 92, 0, 868, 585, 92);
  pen.save();
  if (look.sky) {
    pen.imageSmoothingEnabled = false;
    pen.translate(0, look.sky.y); pen.scale(1, look.sky.scale);
    pen.beginPath(); pen.rect(0, 0, 585, 298); pen.clip();
  }
  if (cords) pen.drawImage(cords, 0, 0, 585, 363, 0, 0, 585, 363);
  show(part('decree'), 9, 87); pen.fillStyle = '#2b1926'; for (let k = -10; k <= 10; k++) for (const s of [-1, 1]) pen.fillRect(507 + s * k, 141 + k, 3, 3);
  // The rows of the moves need the whole decree: the hourglass makes room for them.
  if (rows) rows(); else {
    pen.save();
    if (look.sky) { pen.translate(Math.round(110 * (1 - look.sky.scale)), 0); pen.scale(look.sky.scale, 1); }
    show('ends/look-back', 47, 105); pen.restore();
    if (letters) {
      const first = sentence(said, dear ? 2 : 3, 'bold'), second = dear ? sentence(dear, 2, 'regular') : undefined;
      const scale = look.sky?.scale ?? 1, count = first.lines.length + (second?.lines.length ?? 0);
      const type = reviewType(scale, count), dip = pressed === 'moves' ? 2 : 0;
      pen.scale(1, 1 / scale);
      write(pen, words.title, { size: type.title, tone: 'ink', x: 273, y: type.head });
      write(pen, words.moves, { size: type.link, tone: 'ink', x: 434, y: type.head + dip });
      const width = widthOf(words.moves, type.link);
      pen.fillStyle = '#926847'; pen.fillRect(434 - Math.floor(width / 2), type.head + Math.ceil(type.link / 2) + 3, width, 2);
      const y = scale < 1 ? type.first : costs ? SAID.first.cost : SAID.first.plain;
      const line = (part: Said, n: number, face: Face, tone: 'ink' | '#932d14') => part.lines.forEach((text, i) => {
        const step = Math.min(part.step, type.step), size = sizeOf(Math.min(step, part.size), face);
        write(pen, text, { face, size, tone, x: SAID.x, y: y + n + i * step });
      });
      line(first, 0, 'bold', 'ink');
      if (second) line(second, first.lines.length * Math.min(type.step, first.step), 'regular', '#932d14');
    }
  }
  pen.restore();
  slider(pen, look, show);
  const low = bare && pressed === 'play' ? 3 : 0; show(part(bare ? `blade-${own}` : 'covered'), 12, 1074 + low);
  // The stone in the handle keeps the colour of the land while the blade is covered.
  if (!bare) { const blade = get(part(`blade-${own}`)); if (blade) pen.drawImage(blade, 106, 28, 32, 38, 118, 1102, 32, 38); } else if (letters) write(pen, words.play, { size: 28, tone: 'gold', x: 323, y: 1120 + low });
}
function slider(pen: CanvasRenderingContext2D, { gem, cuts, tab, count, less, more, held, friend, pressed }: PhoneLook, show: (name: string, x: number, y: number) => void): void {
  const { x, y, mid, half, seat, fill } = PLATE; show(part('slider'), x, y); if (less) show(part('slider-less'), x + 24, y + 37 + (pressed === 'less' ? 1 : 0)); if (more) show(part('slider-more'), x + 519, y + 37 + (pressed === 'more' ? 1 : 0));
  for (const [ink, row, tall] of fill) { pen.fillStyle = ink; pen.fillRect(mid - half, y + row, gem + half + 1, tall); }
  for (const { x: at, long } of cuts) { const tall = long ? 10 : 5; pen.fillStyle = '#070917'; pen.fillRect(mid + at - 1, y + 74, 3, tall); pen.fillStyle = at <= gem ? '#dfbf8f' : '#a2acc9'; pen.fillRect(mid + at - (long ? 1 : 0), y + 74, long ? 2 : 1, tall); }
  if (isReady()) {
    write(pen, count, { size: 24, tone: 'silver', x: mid, y: 939 });
    if (friend) { const wide = Math.ceil(widthOf(count, 24) / 2) + 14, room = half - wide - 4, { size } = fit(friend, 20, room, 1); if (widthOf(friend, size) <= room) { pen.fillStyle = '#171a30'; pen.fillRect(mid - half - 6, 928, half + 4 - wide, 26); write(pen, friend, { size, tone: 'silver', x: mid - Math.round((half + wide) / 2), y: 939 }); } }
  }
  show(part('slider-gem'), mid + gem - 20, seat - 23); if (tab !== undefined) show(part('slider-tab'), mid + tab - 9, 992);
  // Four bright corners round the gem while the keyboard holds it.
  if (held) { pen.fillStyle = '#ffe7a8'; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 7; k < 19; k++) pen.fillRect(mid + gem + sx * k, seat + sy * (26 - k), 1, 2); }
}
