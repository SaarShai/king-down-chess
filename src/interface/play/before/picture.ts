import './before.css';
import { still } from '../../motion/play';
import { G, M, N, P, Q, R } from '../../../rules/engine';
import { pulse, sound } from '../fx';
import { openPage, type Layers, type Page, type View } from '../page/frame';
import { write } from '../page/letters';
import { dotX } from '../hall/asked';
import { pieces } from '../texts';
import { LANDS, sink, type Picture } from './kings';

/** YOUR PICTURE: a row of round pictures that a finger pushes along (approved on 26 December). The one in the middle is the choice. It has no door in the game yet: the page of the player will open it.
 * A picture is here when its painting is: bake `<name>.webp` (412 dots for the middle, and right of it 240 dots for beside it) and add its name. */
const FOLDER = `${LANDS}picture/`, HALL = `${FOLDER}hall.webp`, TABLE = `${FOLDER}table.webp`;
const PIECE = { pawn: P, queen: Q, rook: R, knight: N, guard: G, maester: M } as const;
export type PlayerPicture = keyof typeof PIECE;
export const PICTURES = Object.keys(PIECE) as PlayerPicture[];
export const pictureName = (name: PlayerPicture): string => pieces[PIECE[name]].name;
/** The choice stays on this device. Nothing else reads it yet. */
const KEY = 'kingdown.picture';
export const storedPicture = (): PlayerPicture | undefined => { try { const kept = localStorage.getItem(KEY); return PICTURES.find(name => name === kept); } catch { return undefined; } };
export const keepPicture = (name: PlayerPicture): void => { try { localStorage.setItem(KEY, name); } catch { /* private mode */ } };
export const pictureFile = (name: PlayerPicture) => `${FOLDER}${name}.webp`;

const SIDE = 342, MIDDLE = 359, TOP = 620, HIGH = 100;
const line = (a: number, values: readonly number[]) => { const at = Math.min(a * 2, values.length - 1), i = Math.min(Math.floor(at), values.length - 2); return values[i] + (values[i + 1] - values[i]) * (at - i); };
/** Where a picture stands that is `s` steps from the middle: its size, its middle, its foot, and how much light it has. */
export function spot(s: number): { size: number; x: number; foot: number; light: number } {
  const a = Math.abs(s); return { size: Math.round(line(a, [412, 336, 240, 180, 130]) / 2) * 2, x: Math.round(MIDDLE + Math.sign(s) * line(a, [0, 181, SIDE, 470, 560])), foot: Math.round(line(a, [662, 655, 640, 630, 625])), light: line(a, [1, .96, .46, .3, .2]) };
}
/** The steps from place `at` in a ring of `count`, by the shorter way round. */
export const around = (i: number, at: number, count: number): number => { const s = ((i - at) % count + count) % count; return s > count / 2 ? s - count : s; };
/** The place on the row for a finger that has moved `px` to the right. */
export const pushed = (from: number, px: number): number => from - px / SIDE;

/** On its way a picture has other sizes: every dot of it is one dot of the page, with a hard edge. */
const ways = new Map<string, HTMLCanvasElement>();
function onTheWay(image: HTMLImageElement, size: number, light: number): HTMLCanvasElement {
  const shade = Math.round(light * 20) / 20, id = `${image.src} ${size} ${shade}`; let made = ways.get(id); if (made) return made;
  if (ways.size > 60) ways.clear();
  made = document.createElement('canvas'); made.width = made.height = size; const pen = made.getContext('2d', { willReadFrequently: true })!; pen.imageSmoothingQuality = 'high'; pen.drawImage(image, 0, 0, 412, 412, 0, 0, size, size);
  const dots = pen.getImageData(0, 0, size, size), { data } = dots, k = 1 - shade, keep = 1 - .86 * k;
  for (let i = 0; i < data.length; i += 4) { data[i + 3] = data[i + 3] > 127 ? 255 : 0; if (k) { data[i] = data[i] * keep * .98 + 2 * k; data[i + 1] = data[i + 1] * keep + 6 * k; data[i + 2] = data[i + 2] * keep * 1.1 + 24 * k; } }
  pen.putImageData(dots, 0, 0); ways.set(id, made); return made;
}
/** The moon stands behind: the shade of each picture falls over the edge of the table. */
function shades(pen: CanvasRenderingContext2D, table: HTMLImageElement, spots: readonly ReturnType<typeof spot>[]): void {
  pen.drawImage(table, 0, TOP); const dots = pen.getImageData(0, TOP, 718, HIGH), { data } = dots, held = (value: number) => Math.min(1, Math.max(0, value));
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < 718; x++) {
    let k = 0;
    for (const { size, x: middle, foot } of spots) {
      const down = y + TOP - foot; if (down < -6 || down > 46) continue; const from = Math.max(0, down);
      k = Math.max(k, .72 * held((size * .1 + Math.max(0, down + 6) * 2.1 - Math.abs(x - middle)) / (5 + from * .6)) * held((down + 5) / 3) * held(1 - down / 46) ** .8, .95 * held((1.2 - Math.hypot((x - middle) / (size * .15), (down + 1) / 3.2)) * 2.5));
    }
    if (k) { const i = (y * 718 + x) * 4; data[i] = data[i] * (1 - k) + 3 * k; data[i + 1] = data[i + 1] * (1 - k * .97) + 6 * k; data[i + 2] = data[i + 2] * (1 - k * .86) + 18 * k; }
  }
  pen.putImageData(dots, 0, TOP);
}

/** `chosen` is undefined for a player who has no picture yet: the row then opens on the Queen, as in the approved picture. */
export function pictureView({ chosen, done, close, draw }: { chosen: PlayerPicture | undefined; done(picture: PlayerPicture): void; close(): void; draw(): void }): View {
  const count = PICTURES.length, now = () => (Math.round(at) % count + count) % count;
  let at = PICTURES.indexOf(chosen ?? 'queen'), frame = 0, held: { x: number; from: number; time: number } | undefined;
  const row = document.createElement('div'); row.className = 'before-slider before-pictures'; row.tabIndex = 0; row.setAttribute('role', 'listbox'); row.setAttribute('aria-orientation', 'horizontal'); row.ariaLabel = 'Your picture';
  row.append(...PICTURES.map((name, i) => { const option = document.createElement('span'); option.id = `picture-${name}`; option.setAttribute('role', 'option'); option.textContent = pictureName(name); option.ariaPosInSet = String(i + 1); option.ariaSetSize = String(count); return option; }));
  const say = () => { [...row.children].forEach((option, i) => { option.ariaSelected = String(i === now()); }); row.setAttribute('aria-activedescendant', `picture-${PICTURES[now()]}`); };
  /** To a whole place: fast at first, and it settles. A new touch takes over at any moment. */
  let goal = at;
  const roll = (to: number) => {
    cancelAnimationFrame(frame); frame = 0; goal = to; const from = at, long = Math.min(420, 180 + Math.abs(to - from) * 130), start = performance.now(), land = () => { at = goal = (to % count + count) % count; frame = 0; say(); draw(); };
    if (to !== from) { sound('tick', { volume: .4 }); pulse('light'); }
    if (still() || to === from) { land(); return; }
    const step = (time: number) => { if (!row.isConnected) { land(); return; } const t = Math.min(1, Math.max(0, (time - start) / long)); if (t === 1) { land(); return; } at = from + (to - from) * (1 - (1 - t) ** 3); draw(); frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
  };
  const walk = (n: number) => roll(goal + n);
  row.addEventListener('keydown', event => { const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]; if (n) { event.preventDefault(); walk(n); } else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); roll(event.key === 'Home' ? 0 : count - 1); } });
  row.addEventListener('pointerdown', event => { if (event.button) return; row.setPointerCapture(event.pointerId); cancelAnimationFrame(frame); frame = 0; held = { x: dotX(event.clientX), from: at, time: event.timeStamp }; });
  row.addEventListener('pointermove', event => { if (!held) return; at = pushed(held.from, dotX(event.clientX) - held.x); draw(); });
  const drop = (event: PointerEvent) => {
    if (!held) return; const { x, from, time } = held, moved = dotX(event.clientX) - x; held = undefined;
    // A touch without a push takes the picture it stands on. A short, quick push goes one picture on.
    if (Math.abs(moved) < 6) { at = from; const middle = dotX(event.clientX); roll(Math.round(from) + (middle < 153 ? -1 : middle > 565 ? 1 : 0)); return; }
    const to = Math.round(at), quick = event.timeStamp - time < 400 && Math.abs(moved) > 24; roll(quick && to === Math.round(from) ? to - Math.sign(moved) : to);
  };
  row.addEventListener('pointerup', drop); row.addEventListener('pointercancel', () => { if (held) { held = undefined; roll(Math.round(at)); } });
  Object.assign(row.style, { left: '0px', top: '250px', width: '718px', height: '460px' }); say();
  return {
    scene: HALL, pictures: [TABLE, ...PICTURES.map(pictureFile)],
    words: [{ text: 'Your picture', as: 'h1', word: { size: 34, tone: '#fafcff', x: 42, y: 44, anchor: 0 } }],
    keys: [{ id: 'close', at: [643, 17, 58, 58], text: 'Close', press: close }, { id: 'last', at: [16, 722, 56, 56], text: 'Previous picture', press: () => walk(-1) }, { id: 'next', at: [646, 722, 56, 56], text: 'Next picture', press: () => walk(1) },
      { id: 'done', at: [286, 822, 146, 62], text: 'Done', word: { size: 36, tone: 'sun', x: 359, y: 853 }, press: () => done(PICTURES[now()]) }],
    parts: [row],
    paint(pen, pressed, picture: Picture) {
      const spots = PICTURES.map((name, i) => { const s = around(i, at, count); return { name, s, ...spot(s) }; }).filter(({ s }) => Math.abs(s) <= 1.6).sort((a, b) => Math.abs(b.s) - Math.abs(a.s)), rest = !frame && !held || Number.isInteger(at);
      if (!rest) shades(pen, picture(TABLE), spots);
      for (const { name, s, size, x, foot, light } of spots) {
        const left = x - size / 2, top = foot - size, image = picture(pictureFile(name));
        if (rest) pen.drawImage(image, s ? 412 : 0, 0, size, size, left, top, size, size); else pen.drawImage(onTheWay(image, size, light), left, top);
      }
      for (const { name, s, x } of spots) { const near = Math.abs(s); if (near < .8) write(pen, pictureName(name), { size: near < .3 ? 36 : 30, tone: 'mist', x: near < .3 ? MIDDLE : x, y: 750 }); }
      if (pressed === 'close') sink(pen, [656, 30, 32, 32]); if (pressed === 'last') sink(pen, [34, 732, 26, 36]); if (pressed === 'next') sink(pen, [658, 732, 26, 36]);
    },
  };
}

/** Opens the page over the hall. Done keeps the picture; X and Back leave it as it was. */
export async function openPicture({ from, layers }: { from?: HTMLElement | null; layers?: Layers }): Promise<boolean> {
  let page: Page | undefined; const view = pictureView({ chosen: storedPicture(), draw: () => page?.draw(), close: () => page!.back(), done: picture => { keepPicture(picture); page!.back(); } });
  page = await openPage(view, { name: 'Your picture', from, layers }); return !!page;
}
