import { dateOfSet } from '../../puzzles/daily-calendar';
import type { dailyHistory } from '../../puzzles/daily-history';
import { still } from '../motion/play';
import { phoneHall } from '../play/hall/asked';
import type { Painted } from '../play/hall/painted';
import type { Key, Page, View } from '../play/page/frame';
import { widthOf, write } from '../play/page/letters';

/** THE DAILY OF AN EARLIER DAY IN THE HALL: a chest with one drawer for each day under the moon, as Saar approved it on 26 December (second-hand/past-days). A gold coin in a drawer is a solved puzzle, and one drawer stands open with its three coins.
 * A press opens a drawer, and a press on the open drawer opens its puzzles. "Show more" goes a week back, and the way out goes to the week before that. All places are dots of the 718 x 937 picture, or of the one of the phone, 585 x 1266. */
const OPEN = 149, WEEK = 7, EDGE = '#060911' as const;
const SILVER = ['#f2f9ff', '#c3d6ec'] as const, MIST = ['#a6bdd8', '#869eb9'] as const, GOLD = ['#fff3bb', '#ffd06b'] as const, TITLE = ['#f5f9ff', '#cedef3'] as const;
/** The chest: its left edge, the top of its drawers, its width, the height of all drawers, of a closed one and of the first one. day, date, word: where these words stand.
 * In drawers.webp: the open drawer with 0, 1, 2 and 3 coins won, five closed ones, the one of tomorrow (`none`: its place and height), the ring, three coins in gold and dark, and the joint beside the open drawer. */
const WINDOW = {
  folder: '/ui/lands/daily/', middle: 359, left: 61, top: 358, wide: 596, tall: 432, shut: 56, first: 59, none: [280, 60], ring: [596, 340, 44, 39], coin: [646, 340, 49, 50], coins: [300, 63], day: 120, date: 205, word: 363, head: [40, 43], more: [886, 904], close: [636, 8, 72, 70],
  joint: { x: 596, y: 400, w: 61, h: 112, top: 460 },
} as const;
const PHONE = {
  folder: '/ui/lands/daily/phone/', middle: 292, left: 12, top: 470, wide: 560, tall: 548, shut: 80, first: 79, none: [400, 80], ring: [884, 482, 44, 39], coin: [560, 482, 53, 54], coins: [276, 58], day: 111, date: 193, word: 345, head: [28, 112], more: [1150, 1168], close: [507, 77, 72, 70],
  joint: undefined,
} as const;
type Chest = typeof WINDOW | typeof PHONE;
/** The film of a drawer: a breath after the touch, then the stone starts slowly and runs out softly. */
const WAIT = 80, LONG = 560;
const slide = (u: number) => u < .35 ? u * u * (3 - 2 * u) : 1 - (1 - u) ** 2.2 * (1 - .28175) / .65 ** 2.2;

interface Day { n: number; won: number; word: string; name: string }
/** The days of a leaf from the top down. The first leaf has tomorrow, this day and the four before it; every other has a week, and the last one ends with the first day. 0: the drawer has no day. */
export const daysOf = (leaf: number, current: number): number[] => leaf ? Array.from({ length: WEEK }, (_, i) => Math.max(0, Math.max(WEEK, current - 5 - WEEK * (leaf - 1)) - i)) : Array.from({ length: 6 }, (_, i) => Math.max(0, current + 1 - i));
export const leafOf = (n: number, current: number) => n > current - 5 ? 0 : 1 + Math.floor((current - 5 - n) / WEEK);
/** The upper edge of each drawer, and the end of the last one. `part` tells how far a drawer is open, 0 to 1. The chest keeps its height, so the others make room. */
export function edges(leaf: number, rows: number, part: readonly number[], chest: Pick<Chest, 'tall' | 'shut' | 'first'> = WINDOW): number[] {
  const low = lowOf(leaf, rows, part, chest), at = [0];
  for (let i = 0; i < rows; i++) at.push(at[i] + low + (OPEN - low) * part[i] + (!leaf && !i ? chest.first - chest.shut : 0));
  return at.map(Math.round);
}
/** The height of a closed drawer. */
const lowOf = (leaf: number, rows: number, part: readonly number[], { tall, shut }: Pick<Chest, 'tall' | 'shut'>): number => { const out = Math.min(1, part.reduce((a, b) => a + b, 0)); return leaf ? (tall - OPEN * out) / (rows - out) : shut; };
/** A drawer on its way, `k` of 93 dots out of the chest: what has not come out yet stays hidden, and its corners move apart as it comes nearer (past-days/chest.py, `sliding`). A narrower drawer is cut in its middle. */
export function sliding(from: Uint8ClampedArray, k: number, wide = 596): Uint8ClampedArray<ArrayBuffer> {
  const cut = 596 - wide, v = k + 3, to = new Uint8ClampedArray(wide * (v + 53) * 4), left = (r: number) => 66 - 37 * r / 96, right = (r: number) => 526 - cut + 42 * r / 96;
  const copy = (a: number, b: number) => { for (let c = 0; c < 4; c++) to[b + c] = from[a + c]; };
  for (let y = 0; y < v; y++) {
    const r = y > 2 ? y + 96 - v : y, l = left(y), e = right(y);
    for (let x = Math.floor(l); x <= Math.ceil(e); x++) { const u = Math.max(0, Math.min(wide - 1, Math.round(left(r) + (x - l) * (right(r) - left(r)) / (e - l)))), a = (r * wide + u) * 4, b = (y * wide + x) * 4; if (from[a + 3]) copy(a, b); else { to[b] = 4; to[b + 1] = 8; to[b + 2] = 13; to[b + 3] = 255; } }
  }
  const a = Math.round(37 * (1 - v / 96)), b = Math.round(42 * (1 - v / 96));
  for (let y = 0; y < 53; y++) for (let x = a + 26; x < 572 - cut - b; x++) {
    const far = x + cut; let u = x; if (x < a + 62) u = x - a; else if (far >= 535 - b) u = x + b; else if (y >= 13 && y < 43 && far >= 492 - b && far < 536 - b) u = x + b; else if (y >= 13 && y < 43 && far >= 492) u = x - 52;
    copy(((96 + y) * wide + u) * 4, ((v + y) * wide + x) * 4);
  }
  return to;
}

export function dayDrawers(history: Pick<ReturnType<typeof dailyHistory>, 'read' | 'solved'>, current: number, selected: number | undefined, actions: { onPick(n: number): void }): Painted {
  let page: Page | undefined; const trays: ImageData[] = [], phone = phoneHall(), set: Chest = phone ? PHONE : WINDOW, { left, top, wide, joint } = set, DRAWERS = `${set.folder}drawers.webp`;
  const dayOf = (n: number): Day => {
    const date = new Date(`${dateOfSet(n)}T12:00:00`), state = n <= current ? history.read(n) : null, won = state && history.solved(n, state) ? 3 : state?.results.filter(Boolean).length ?? 0;
    return { n, won, word: n > current ? 'Not yet' : won === 3 ? 'Play again' : won || state?.missed ? 'Continue' : 'Start', name: date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) };
  };
  const short = (n: number, part: 'day' | 'date') => { const date = new Date(`${dateOfSet(n)}T12:00:00`); return part === 'day' ? n === current ? 'Now' : date.toLocaleDateString('en-GB', { weekday: 'short' }) : `${date.getDate()} ${date.toLocaleDateString('en-GB', { month: 'short' }).slice(0, 3)}`; };
  /** `was`: the drawer that goes in while the new one comes out, from the moment `began`. */
  const view = (leaf: number, open?: number, was?: number, began = 0): View => {
    const days = daysOf(leaf, current).map(n => n ? dayOf(n) : undefined), rows = days.length, more = (days.at(-1)?.n ?? 0) > 1, part = (t: number) => days.map(day => !day ? 0 : day.n === open ? t : day.n === was ? 1 - t : 0), rest = edges(leaf, rows, part(1), set); let asked = 0;
    const paint = (pen: CanvasRenderingContext2D, pressed: string, picture: (src: string) => HTMLImageElement) => {
      const sheet = picture(DRAWERS), t = began ? Math.max(0, Math.min(1, (performance.now() - began - WAIT) / LONG)) : 1, parts = part(slide(t)), at = edges(leaf, rows, parts, set), low = lowOf(leaf, rows, parts, set);
      const say = (text: string, x: number, y: number, size: number, tone: readonly [`#${string}`, `#${string}`]) => write(pen, text, { size, x: left + x, y, tone, edge: EDGE });
      if (joint && !leaf && parts[1] === 1) for (const [i, x] of [0, 535].entries()) pen.drawImage(sheet, joint.x + joint.w * i, joint.y, joint.w, joint.h, left + x, joint.top, joint.w, joint.h);
      /** The front of an open drawer is lower than a high closed one: above it the closed one still shows, less and less. */
      const gapOf = (i: number) => phone && parts[i] ? Math.round(Math.max(0, low - 56) * (1 - parts[i])) : 0;
      const names = (day: Day, y: number) => { const tone = day.n > current ? MIST : day.n === current ? GOLD : SILVER; say(short(day.n, 'day'), set.day, y, 24, parts[days.indexOf(day)] ? GOLD : tone); say(short(day.n, 'date'), set.date, y, 24, day.n > current ? MIST : SILVER); };
      days.forEach((day, i) => {
        const y = top + at[i], h = at[i + 1] - at[i], none = !!day && day.n > current, from = none ? set.none[0] : set.shut * (i === 3 && leaf ? 4 : !leaf && i === 1 ? 4 : (leaf ? i : i - 2) % 4), tall = none ? set.none[1] : set.shut, [head, foot] = none ? [12, 12] : [9, 10];
        const deep = none && phone ? tall : h; if (parts[i] && h >= 56 && !gapOf(i)) return; const dip = day && pressed === `day-${day.n}` ? 1 : 0, mid = y + (h >> 1);
        for (const [a, b, c, d] of [[0, head, 0, head], [head, tall - foot, head, deep - foot], [tall - foot, tall, deep - foot, deep]]) pen.drawImage(sheet, wide, from + a, wide - 122, b - a, left + 61, y + c, wide - 122, d - c);
        if (!day || parts[i] && h >= 56) return; names(day, mid); if (none) { say(day.word, set.word, mid - 1, 20, MIST); return; }
        const [rx, ry, rw, rh] = set.ring; pen.drawImage(sheet, rx, ry, rw, rh, left + wide - 128, y + ((h - 56) >> 1) + 8 + dip, rw, rh);
        for (let j = 0; j < 3; j++) { const [x, y, size, step] = set.coin, half = size >> 1; pen.drawImage(sheet, x + step * (2 * j + (j < day.won ? 0 : 1)), y, size, size, left + set.coins[0] + set.coins[1] * j - half, mid - half, size, size); }
      });
      days.forEach((day, i) => {
        const y = top + at[i], h = at[i + 1] - at[i]; if (!day || !parts[i] || h < 56) return; const foot = y + h - 28;
        if (parts[i] === 1) { pen.drawImage(sheet, 0, OPEN * day.won, wide, OPEN, left, y, wide, OPEN); names(day, foot); say(day.word, set.word, foot + (pressed === `day-${day.n}` ? 1 : 0), 28, GOLD); return; }
        if (!trays[day.won]) { const cut = document.createElement('canvas'); cut.width = wide; cut.height = OPEN; const own = cut.getContext('2d', { willReadFrequently: true })!; own.drawImage(sheet, 0, OPEN * day.won, wide, OPEN, 0, 0, wide, OPEN); trays[day.won] = own.getImageData(0, 0, wide, OPEN); }
        const gap = gapOf(i), made = document.createElement('canvas'); made.width = wide; made.height = h - gap; made.getContext('2d')!.putImageData(new ImageData(sliding(trays[day.won].data, h - gap - 56, wide), wide, h - gap), 0, 0); pen.drawImage(made, left, y + gap); names(day, foot);
      });
      if (more) { const long = widthOf('Show more', 28); pen.fillStyle = '#7086a1'; pen.fillRect(set.middle - (long >> 1), set.more[1], long, 1); }
      if (t < 1) asked ||= requestAnimationFrame(() => { asked = 0; page?.draw(); });
    };
    return {
      phone, scene: `${set.folder}chest.webp`, pictures: [DRAWERS], paint, words: [{ text: 'Earlier sets', as: 'h1', word: { size: 36, x: set.head[0], y: set.head[1], anchor: 0, tone: TITLE, edge: EDGE } }],
      keys: [
        ...days.flatMap((day, i): Key[] => !day || day.n > current ? [] : [{
          id: `day-${day.n}`, at: [left + (day.n === open ? 32 : 66), top + rest[i], wide - (day.n === open ? 64 : 132), rest[i + 1] - rest[i]], text: day.n === open ? day.word : `Daily #${day.n}`, name: `Daily #${day.n}, ${day.name}, ${day.n === open ? day.word : `${day.won} of 3 solved`}`,
          press: () => { if (day.n === open) actions.onPick(day.n); else void page?.swap(view(leaf, day.n, open, still() ? 0 : performance.now())); },
        }]),
        ...more ? [{ id: 'more', at: [set.middle - (widthOf('Show more', 28) >> 1) - 29, set.more[0] - 34, widthOf('Show more', 28) + 58, 68], text: 'Show more', word: { size: 28, x: set.middle, y: set.more[0], tone: SILVER, edge: EDGE }, press: () => page?.go(view(leaf + 1)) } satisfies Key] : [],
        { id: 'close', at: set.close, text: leaf ? 'Later sets' : 'Back to Daily', press: () => page?.back() },
      ],
    };
  };
  const last = selected === undefined ? 0 : leafOf(selected, current);
  return { name: 'Earlier sets', stone: 'daily', first: () => view(0, last ? current : selected ?? current), open(opened) { page = opened; if (last) opened.go(view(last, selected), 'cut'); } };
}
