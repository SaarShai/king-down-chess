import './shelf.css';
import type { KingName } from '../../../rules/engine';
import type { Key, Page, View } from '../page/frame';
import { endFits, phoneHall } from '../hall/asked';
import { still } from '../../motion/play';
import { write } from '../page/letters';
import { kingLabel } from '../texts';
import type { ShelfMatch } from './account-shelf';
import { dayOf, resultWords } from './matches';
import { action, CREAM, cross, GOLD, NIGHT, rules, SILVER } from './parts';
import { letter, takeScroll } from './roll-film';


const FOLDER = '/ui/lands/shelf/', ROLLS = `${FOLDER}rolls.webp`, CLOTH = { x: 34, y: 1, w: 96, h: 112 } as const;
/** feet: the lower edge of each scroll. one: the only one of the niche. The heading, the cross and the gold words stand on their middle lines. */
const WINDOW = { folder: FOLDER, roll: ROLLS, wide: 718, tall: 937, feet: [296, 457, 611, 767], one: 767, w: 492, head: 105, cross: [676, 42, 11], close: [646, 12, 60, 60], older: 842, none: 671, play: 724 } as const;
const PHONE = { folder: `${FOLDER}phone/`, roll: `${FOLDER}phone/roll.webp`, wide: 585, tall: 1266, feet: [303, 491, 679, 867, 1055], one: 990, w: 470, head: 112, cross: [543, 112, 12], close: [507, 77, 72, 70], older: 1161, none: 880, play: 947 } as const;
const HIGH = 114;
const KINGS: readonly KingName[] = ['Spirit', 'Flame', 'Frost', 'Stratus', 'Mud', 'Shadow'];
/** What hangs over the game while its board is being set: the dark room, and the closed scroll above it. */
export interface Cover { dark: HTMLCanvasElement; close(): void }
export interface PastHost {
  matches(): readonly ShelfMatch[]; /** The board code, and the moves of a match of the account, may come early. */ soon(match?: ShelfMatch): void; /** `cover` is missing when nothing moves. */ open(match: ShelfMatch, cover?: Cover, here?: () => boolean): void; play(): void;
  /** Only with an account that keeps matches: the shelf knows this many, or all. It never waits long. `fresh`: ask the account again. */ ready?(count: number, fresh?: boolean): Promise<void> | undefined;
}
/** One leaf, and one more behind it. */
export const LEAVES = 11;
export const kingWord = (king: KingName) => kingLabel(king, 0);

/** `leaf`: the first match on the wall when the page opens. */
export function pastPage(own: PastHost, leaf = 0): { first(): View; open(page: Page): void; leaf(): number } {
  let page: Page | undefined, last = leaf, taking: AbortController | undefined;
  const phone = phoneHall(), set = phone ? PHONE : WINDOW, { wide: WIDE, tall: TALL, feet: SHELVES } = set, FOOT = `${set.folder}foot.webp`, MID = WIDE >> 1, ROLL = { w: set.w, h: HIGH, x: MID - (set.w >> 1) };
  leaf = last = Math.min(leaf, Math.floor(Math.max(0, own.matches().length - 1) / SHELVES.length) * SHELVES.length); // a match that was hidden can have been the only one of its leaf
  const wordsOf = (match: ShelfMatch) => ({ name: kingWord(match.king), day: dayOf(match.at), result: resultWords[match.end].text, tone: resultWords[match.end].tone });
  const cloth = (pen: CanvasRenderingContext2D, rolls: HTMLImageElement, king: KingName, x: number, y: number) => { const i = KINGS.indexOf(king); pen.drawImage(rolls, i * CLOTH.w, HIGH, CLOTH.w, CLOTH.h, x, y, CLOTH.w, CLOTH.h); };
  const canvasOf = (w: number, h: number, draw: (pen: CanvasRenderingContext2D) => void) => { const made = document.createElement('canvas'); made.width = w; made.height = h; draw(made.getContext('2d', { willReadFrequently: true })!); return made; };
  const view = (from = 0): View => {
    const all = own.matches(), some = all.slice(from, from + SHELVES.length), one = all.length === 1, more = all.length > from + SHELVES.length, feet = one ? [set.one] : SHELVES, row = (i: number) => feet[i] - ROLL.h + 1;
    const lay = (pen: CanvasRenderingContext2D, picture: (src: string) => HTMLImageElement, gone = -1, pressed = '') => {
      some.forEach((match, i) => { if (i === gone) return; const y = row(i) + (pressed === `match-${from + i}` ? 1 : 0), rolls = picture(ROLLS); pen.drawImage(picture(FOOT), ROLL.x - 13, row(i)); pen.drawImage(picture(set.roll), 0, 0, ROLL.w, ROLL.h, ROLL.x, y, ROLL.w, ROLL.h); cloth(pen, rolls, match.king, ROLL.x + CLOTH.x, y + CLOTH.y); letter(pen, ROLL.x, y, wordsOf(match), ROLL.w); });
      cross(pen, set.cross[0], set.cross[1] + (pressed === 'close' ? 2 : 0), set.cross[2]);
    };
    let picture: ((src: string) => HTMLImageElement) | undefined;
    const take = async (match: ShelfMatch, i: number) => {
      const here = page; if (!here || taking) return; last = from; own.soon(match);
      const current = () => here.element.open && here.view === made;
      // The film ends on the painted match, and that stands only in the window and on the phone of its picture.
      if (still() || !endFits() || !picture || !HTMLElement.prototype.showPopover) { own.open(match, undefined, current); return; }
      const get = picture, mine = taking = new AbortController(), top = canvasOf(WIDE, TALL, () => {}), to = top.getContext('2d')!; top.className = 'shelf-film'; top.toggleAttribute('data-phone', phone); top.ariaHidden = 'true'; top.popover = 'manual';
      const room = canvasOf(WIDE, TALL, pen => { pen.drawImage(get(scene), 0, 0); lay(pen, get, i); headings(pen); }), bare = canvasOf(ROLL.w, ROLL.h, pen => { pen.drawImage(get(set.roll), 0, 0, ROLL.w, ROLL.h, 0, 0, ROLL.w, ROLL.h); pen.drawImage(get(set.roll), 200, 0, 40, ROLL.h, ROLL.w - 66, 0, 40, ROLL.h); });
      const paper = canvasOf(ROLL.w, ROLL.h, pen => { pen.drawImage(get(set.roll), 0, 0, ROLL.w, ROLL.h, 0, 0, ROLL.w, ROLL.h); letter(pen, 0, 0, wordsOf(match), ROLL.w); });
      let there = false; const close = () => { top.remove(); if (taking === mine) taking = undefined; };
      here.element.addEventListener('close', () => { if (!there) { mine.abort(); close(); } }, { once: true }); document.body.append(top); top.showPopover();
      try {
        const { dark } = await takeScroll(to, { phone, room, paper, bare, cloth: canvasOf(CLOTH.w, CLOTH.h, pen => cloth(pen, get(ROLLS), match.king, 0, 0)), hook: [ROLL.x + CLOTH.x, row(i) + CLOTH.y], foot: feet[i], shade: (pen, part) => { pen.save(); pen.globalAlpha = part; pen.drawImage(get(FOOT), ROLL.x - 13, row(i)); pen.restore(); } }, mine.signal);
        there = true; own.open(match, { dark, close }, current);
      } catch { close(); }
    };
    const scene = `${set.folder}${all.length > 1 ? 'wall' : 'niche'}.webp`, headings = (pen: CanvasRenderingContext2D) => { made.words!.forEach(({ text, word }) => write(pen, text, word)); if (more) action(pen, 'Older matches', MID, set.older); };
    const made: View = {
      phone, scene, pictures: [ROLLS, set.roll, FOOT],
      words: [{ text: 'Past matches', as: 'h1', word: { size: 36, x: MID, y: set.head, tone: SILVER, edge: NIGHT } }, ...all.length ? [] : [{ text: 'No matches yet', word: { size: 26, x: MID, y: set.none, tone: CREAM, edge: NIGHT } }]],
      keys: [
        ...some.map((match, i): Key => ({ id: `match-${from + i}`, at: [ROLL.x, row(i), ROLL.w, ROLL.h], text: Object.values(wordsOf(match)).slice(0, 3).join(', '), press: () => void take(match, i) })),
        ...more ? [{ id: 'older', at: [MID - 219, set.older - 34, 438, 68], text: 'Older matches', word: { size: 32, x: MID, y: set.older, tone: GOLD, edge: NIGHT }, press: () => { const here = page, go = () => { if (page === here) here?.go(view(from + SHELVES.length)); }, wait = own.ready?.(from + SHELVES.length + LEAVES); if (wait) void wait.then(go); else go(); } } satisfies Key] : [],
        ...all.length ? [] : [{ id: 'play', at: [MID - 159, set.play - 34, 318, 68], text: 'Play', word: { size: 36, x: MID, y: set.play, tone: GOLD, edge: NIGHT }, press: own.play } satisfies Key],
        { id: 'close', at: set.close, text: 'Close', press: () => page?.back() },
      ],
      paint(pen, pressed, get) { picture = get; lay(pen, get, -1, pressed); if (more) rules(pen, 'Older matches', MID, set.older, 32); if (!all.length) rules(pen, 'Play', MID, set.play, 36); },
    };
    return made;
  };
  // Back from an older leaf goes to the newest one, also when a match of it has just been closed.
  return { first: () => view(), open(opened) { page = opened; if (own.matches().length) own.soon(); if (leaf) opened.go(view(leaf), 'cut'); }, leaf: () => last };
}
