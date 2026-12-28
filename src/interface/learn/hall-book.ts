import { CAMPAIGN_ACTS } from '../../puzzles/campaign';
import { isComplete, type LearnState } from '../../puzzles/campaign-store';
import type { Painted } from '../play/hall/painted';
import { phoneHall } from '../play/hall/asked';
import { bring, type Key, type Page, type View } from '../play/page/frame';
import { LEARN, PHONE_BOOK } from '../play/page/leaf';
import { fit, line, widthOf, wrap } from '../play/page/letters';
import { OPENING, lessonWords, mapView } from './screens';
import { actTrail, mapTarget, nextOpeningPuzzle } from './trail';

/** LEARN IN THE HALL: the open book on its stone, as Saar approved it on 26 December. The left page holds the picture of a lesson and the right page its words, and a leaf turns to another lesson.
 * The course, its order and its words are those of the plain map (screens.ts). All places are dots of the 718 x 937 picture; on a phone (`onPhone`) the same book lies in its own hall, and its words are larger. */
export interface Lesson { stop: number | 'queen' | 'trap'; act: 0 | 1 | 2; /** Its number in the act. */ n: number; title: string; rule: string; state: 'solved' | 'next' | 'locked' }
export interface Course { lessons: Lesson[]; /** The lesson that comes next. */ at: number; tag: string; action: string }
type Actions = { earned?: number; onPlay(index: number): void; onBack(): void; onGuide?(section: string): void; onPractice?(replay?: 0 | 2): void };
const STEPS = ['queen', 1, 'trap'];

export function courseOf(s: LearnState, earned?: number): Course {
  const view = mapView(s, earned), first = earned === undefined ? null : nextOpeningPuzzle(s, earned), next = first === null ? mapTarget(s, earned) : STEPS[first], seals = view.acts.flatMap(act => act.seals);
  const lessons = CAMPAIGN_ACTS.flatMap((act, a) => actTrail(act, earned).map((stop, n): Lesson => {
    const step = earned === undefined ? -1 : STEPS.indexOf(stop), solved = typeof stop === 'number' ? seals.find(seal => seal.index === stop)!.status === 'won-clean' : earned! > step;
    return { stop, act: a as 0 | 1 | 2, n: n + 1, ...step >= 0 ? OPENING[step] : lessonWords(stop as number, earned), state: solved ? 'solved' : stop === next ? 'next' : 'locked' };
  }));
  return { lessons, at: lessons.findIndex(lesson => lesson.stop === next), tag: view.tag, action: first !== null && isComplete(s) ? 'Continue' : view.action };
}

const FOLDER = '/ui/lands/learn/', SIGNS = `${FOLDER}signs.webp`, ART = [139, 300] as const;
/** The pictures lie in the order of the full trail: the three opening boards are lessons 1 to 3. */
const ORDER = CAMPAIGN_ACTS.flatMap(act => actTrail(act, 0));
const pictureOf = ({ stop }: Lesson) => `${FOLDER}${ORDER.indexOf(stop) + 1}.webp`;
const PALE = '#deeaf8', BLUE = '#a5b9d5', GOLD = '#ffeea8', INK = '#060b14';

// ---------------------------------------------------------------- words on the curved page

/** The row of the right page under column x, at a depth from 0 (its upper edge) to 1. The same curve carries the leaf (page/leaf.ts). */
export function rowAt(x: number, depth: number): number {
  const [upper, lower] = LEARN.right.map(nodes => { const reach = nodes.at(-1)![0] * (x - LEARN.spine - depth) / broad(depth); return curve(nodes, reach); });
  return upper + (lower - upper) * depth;
}
const broad = (depth: number) => LEARN.right[0].at(-1)![0] * (1 - depth) + LEARN.right[1].at(-1)![0] * depth;
function curve(nodes: readonly (readonly [number, number])[], x: number): number {
  const found = nodes.findIndex((_, j) => j < nodes.length - 1 && nodes[j + 1][0] >= x), i = found < 0 ? nodes.length - 2 : found;
  const a = nodes[i], b = nodes[i + 1], p = nodes[Math.max(i - 1, 0)], q = nodes[Math.min(i + 2, nodes.length - 1)], h = b[0] - a[0], t = (x - a[0]) / h;
  return a[1] + (b[1] - a[1]) * t * t * (3 - 2 * t) + h * t * (1 - t) * ((1 - t) * (b[1] - p[1]) / (b[0] - p[0]) - t * (q[1] - a[1]) / (q[0] - a[0]));
}
/** The middle of the words, in parts of the page from the spine; the page is 268 dots deep. */
const MIDDLE = .538, DEEP = 268;
/** One line of words that lies on the right page: each letter leans with the page, and large letters bend with it. */
function print(pen: CanvasRenderingContext2D, text: string, size: number, deep: number, tone: string): void {
  const depth = deep / DEEP, { width, at } = line(text, size), left = Math.round(LEARN.spine + depth + MIDDLE * broad(depth) - width / 2); pen.fillStyle = tone;
  for (const [x, letter] of at) {
    const from = left + x, lean = (1 + 38 * (from + letter.w / 2 - LEARN.spine - depth) / broad(depth)) / DEEP, base = (x: number) => Math.round(rowAt(x, depth));
    const flat = size <= 20 && Math.abs(base(from) - base(from + letter.w - 1)) <= 1 ? base(from + (letter.w >> 1)) : undefined;
    for (let n = 0; n < letter.on.length; n++) if (letter.on[n]) { const row = Math.floor(n / letter.w) - letter.top, column = from + n % letter.w + Math.round(lean * (row + .5)); pen.fillRect(column, (flat ?? base(column)) + row, 1, 1); }
  }
}
/** Where the approved pages break their lines. Other words break where the page has no more room. */
const BREAKS = new Map([
  'Capture|the Queen', 'Capture|three pieces', 'Trap|the King', 'The Last|Ride', 'The Shield|That Stays', 'Trade|Places', 'Arrow Over|the Wall', 'Safe by|the King', 'The King|Hunts', 'The Long|March', 'From|the Sky',
  'Fire in|the Centre', 'Trade in|the Air', 'Borrowed|Move', 'The Archer|Flies', 'Return|and Rise', 'No Help|Coming', 'Shoot over a pawn|with the Archer.', 'Make a chain of|captures with|the Beast.',
  'Play the black Beast.|Checkmate in|two turns.', 'The Ogre can|push a Guard.', 'The Paladin jumps|over its friends.', 'Only a king can|capture a Guard.', 'The Maester|trades squares|with a friend.',
  'The Archer returns.|Checkmate in|one turn.', 'Your King protects|the piece|in front of it.', 'Capture without|moving your King.', 'Haste lets one|piece move twice.', 'Ice Wall first,|then move.',
  'With March, each|pawn can go|2 squares.', 'With Flight,|a piece jumps into|your half.', 'Burn captures|in the 4 centre|squares.', 'Lift trades|the squares of|2 pieces.', 'Hop lets your|Queen jump|one piece.',
  'Control: move|as a neighbour.', 'Mimic: copy|another piece.', 'Two captured|pieces can|come back.', 'Strike, then|Freeze.', 'Flight, then|Firewall.',
].map(text => [text.replaceAll('|', ' '), text.split('|')]));
export const lay = (text: string, size: number): string[] => BREAKS.get(text) ?? wrap(text, size, size > 20 ? 176 : 186);
function printLesson(pen: CanvasRenderingContext2D, { act, title, rule }: Lesson): void {
  print(pen, `Act ${ROMAN[act]}`, 20, 63, '#834011');
  const depth = 77 / DEEP, x = Math.round(LEARN.spine + depth + MIDDLE * broad(depth)), y = Math.round(rowAt(x, depth)); pen.fillStyle = '#99551b';
  for (let i = -52; i <= 52; i++) pen.fillRect(x + i, Math.round(rowAt(x + i, depth)), 1, 1);
  for (let i = -3; i <= 3; i++) pen.fillRect(x - 3 + Math.abs(i), y + i, 7 - 2 * Math.abs(i), 1);
  const head = lay(title, 28), body = lay(rule, 18);
  head.forEach((text, i) => print(pen, text, 28, (head.length > 1 ? 121 : 142) + 35 * i, '#211623'));
  body.forEach((text, i) => print(pen, text, 18, (body.length > 2 ? 191 : 201) + 24 * i, '#282031'));
}

/** Two rules of two sentences: each sentence begins its own line. */
const PHONE_BREAKS = new Map(['Turn 1: Flight.|Turn 2: Firewall,|then move.', 'Haste moves|one piece twice.|No captures.'].map(text => [text.replaceAll('|', ' '), text.split('|')]));

export function phoneLesson({ act, title, rule }: Lesson): { text: string; size: number; deep: number; tone: string }[] {
  // As many lines as the words need, and all of them nearly as long.
  const even = ({ size, lines }: { size: number; lines: string[] }, text: string) => { for (let room = 188; room > 60; room -= 4) { const next = wrap(text, size, room); if (next.length > lines.length) break; if (next.every(part => widthOf(part, size) <= room)) lines = next; } return { size, lines }; };
  const own = BREAKS.get(title), head = own?.every(part => widthOf(part, 30) <= 190) ? { size: 30, lines: own } : even(fit(title, 30, 190, 2), title), said = PHONE_BREAKS.get(rule), body = said ? { size: Math.min(...said.map(part => fit(part, 24, 188).size)), lines: said } : even(fit(rule, 24, 176, 4, 'bold', 18), rule), many = body.lines.length > 3, step = many ? 27 : 28, last = many ? 241 : 237, from = body.lines.length < 3 ? 195 : last - step * (body.lines.length - 1);
  return [
    { text: `Act ${ROMAN[act]}`, size: 24, deep: many ? 41 : 51, tone: '#74380e' }, ...head.lines.map((text, i) => ({ text, size: head.size, deep: (head.lines.length > 1 ? many ? 87 : 103 : many ? 105 : 121) + (many ? 35 : 36) * i, tone: '#2b1926' })),
    ...body.lines.map((text, i) => ({ text, size: body.size, deep: from + step * i, tone: '#2b1926' })),
  ];
}
function printPhone(pen: CanvasRenderingContext2D, lesson: Lesson): void {
  const words = phoneLesson(lesson), depth = (words[0].deep + (words[0].deep < 50 ? 12 : 16)) / DEEP, x = Math.round(LEARN.spine + depth + MIDDLE * broad(depth)), y = Math.round(rowAt(x, depth)); for (const { text, size, deep, tone } of words) print(pen, text, size, deep, tone);
  pen.fillStyle = '#975222'; for (let i = -54; i <= 54; i++) pen.fillRect(x + i, Math.round(rowAt(x + i, depth)), 1, 2); for (let i = -4; i <= 4; i++) pen.fillRect(x - 4 + Math.abs(i), y + i, 9 - 2 * Math.abs(i), 1);
}

// ---------------------------------------------------------------- the page

const ROMAN = ['I', 'II', 'III'];
const SHELF = [['Pieces', 'New pieces', 24, [96, 212], [98, 859], [134, 866]], ['Kings', 'The six Kings', 24, [303, 430], [316, 857], [351, 865]], ['Cards', 'Live cards', 24, [509, 638], [521, 856], [556, 867]]] as const;
/** The signs in signs.webp: three seals of 52 x 52, the house, and the book, the crown and the cards in gold with blue below. */
const SEAL = { here: 0, solved: 52, locked: 104 }, HOUSE = [156, 0, 36, 32, 655, 26] as const, SIGN = [[192, 25, 17], [222, 24, 18], [250, 22, 21]] as const;

export function hallBook(state: LearnState, actions: Actions): Painted<LearnState> {
  let course = courseOf(state, actions.earned), at = course.at, page: Page | undefined;
  const show = (to: number, way: 'leaf' | 'cut' = 'leaf') => {
    if (!page || to === at && way === 'leaf' || !course.lessons[to] || course.lessons[to].state === 'locked') return;
    const back = to < at, held = (document.activeElement as HTMLElement | null)?.dataset.key?.startsWith('seal'); at = to;
    void page.swap(view(), way, back).then(() => { if (held && at === to) page?.element.querySelector<HTMLElement>('[aria-current=step]')?.focus({ preventScroll: true }); }); ahead();
  };
  /** The lessons on both sides of the open one: a leaf must not wait for its picture. */
  const ahead = () => { for (const near of [at + 1, at - 1]) if (course.lessons[near] && course.lessons[near].state !== 'locked') void bring({ scene: `${FOLDER}${phone ? 'phone/' : ''}hall.webp`, pictures: [pictureOf(course.lessons[near])] }).catch(() => {}); };
  const start = ({ stop, state }: Lesson) => {
    const step = actions.onPractice ? STEPS.indexOf(stop) : -1;
    if (step >= 0 && (step !== 1 || state === 'next')) actions.onPractice!(step === 1 ? undefined : step as 0 | 2); else actions.onPlay(stop as number);
  };
  const actionOf = (here: Lesson) => here.state === 'solved' && at !== course.at ? 'Replay puzzle' : course.action;
  const leaf = (to: number, at: Key['at'], id: string): Key[] => { const lesson = course.lessons[to]; return lesson && lesson.state !== 'locked' ? [{ id, at, text: `${lesson.title}, ${lesson.state}`, press: () => show(to) }] : []; };
  const phone = phoneHall(), view = (): View => {
    if (phone) return onPhone(); const { lessons, tag } = course, here = lessons[at], act = lessons.filter(lesson => lesson.act === here.act), left = 358 - 38 * (act.length - 1), name = `Act ${ROMAN[here.act]}`, unseen = { size: 18, tone: '#0000', x: 0, y: 40 } as const, action = actionOf(here);
    const seals = act.map((lesson, i): Key => {
      const shut = lesson.state === 'locked', now = lesson === here;
      return { id: `seal-${lesson.n}`, at: [left + 76 * i - 36, 616, 72, 68], text: String(lesson.n), name: `${lesson.title}, ${lesson.state}`, word: { size: shut ? 20 : 24, x: left + 76 * i, y: 649, tone: shut ? BLUE : INK, edge: false }, marks: { ...now && { 'aria-current': 'step' }, ...shut && { 'aria-disabled': 'true' } }, press: () => show(lessons.indexOf(lesson)) };
    });
    return {
      scene: `${FOLDER}hall.webp`, pictures: [SIGNS, pictureOf(here)],
      words: [
        { text: 'Learn', as: 'h1', word: { size: 34, x: 40, y: 42, anchor: 0, tone: PALE, edge: INK } }, { text: `${tag} solved`, word: { size: 20, face: 'regular', x: 613, y: 43, anchor: 1, tone: PALE, edge: INK } },
        { text: `${name}  ${CAMPAIGN_ACTS[here.act].title}`, as: 'h2', word: { size: 22, x: 359, y: 597, tone: PALE, edge: INK } }, { text: here.title, as: 'h2', word: unseen }, { text: here.rule, word: unseen },
      ],
      keys: [
        { id: 'start', at: [56, 688, 616, 116], text: action, word: { size: action.length < 6 ? 30 : 22, x: 414, y: 738, tone: GOLD, edge: INK }, press: () => start(here) }, ...seals,
        ...leaf(at - 1, [122, 262, 230, 262], 'leaf-back'), ...leaf(at + 1, [362, 262, 232, 262], 'leaf-on'),
        ...SHELF.map(([text, section, size, [l, r], , [x, y]]): Key => ({ id: section, at: [l - 20, 842, r - l + 40, 60], text, word: { size, x, y, anchor: 0, tone: BLUE, edge: INK }, press: () => actions.onGuide?.(section) })),
        { id: 'home', at: [646, 14, 56, 56], text: 'Home', press: () => page?.back() },
      ],
      paint(pen, pressed, picture) {
        const signs = picture(SIGNS), stamp = (from: number, top: number, w: number, h: number, x: number, y: number) => pen.drawImage(signs, from, top, w, h, x, y, w, h);
        pen.drawImage(picture(pictureOf(here)), ART[0], ART[1]); printLesson(pen, here);
        pen.fillStyle = INK; pen.fillRect(left, 649, 76 * (act.length - 1), 1); pen.fillStyle = '#384a63'; pen.fillRect(left, 650, 76 * (act.length - 1), 2);
        act.forEach((lesson, i) => stamp(lesson === here ? SEAL.here : SEAL[lesson.state === 'locked' ? 'locked' : 'solved'], 0, 52, 52, left + 76 * i - 26, 623 + (pressed === `seal-${lesson.n}` ? 2 : 0)));
        // Three doors to the Guide, all alike: a gold word with a line under it read as an open tab.
        SHELF.forEach(([, section, , , [x, y]], i) => stamp(SIGN[i][0], 26, SIGN[i][1], SIGN[i][2], x, y + (pressed === section ? 2 : 0)));
        stamp(HOUSE[0], HOUSE[1], HOUSE[2], HOUSE[3], HOUSE[4], HOUSE[5] + (pressed === 'home' ? 2 : 0));
      },
    };
  };
  /** The page of a phone. The seals of an act stand on one line, and a finger has 68 dots for each. */
  const onPhone = (): View => {
    const { lessons, tag } = course, here = lessons[at], act = lessons.filter(lesson => lesson.act === here.act), left = 292 - 35 * (act.length - 1), unseen = { size: 18, tone: '#0000', x: 0, y: 40 } as const, action = actionOf(here), shut = (lesson: Lesson) => lesson.state === 'locked', sheet = `${FOLDER}phone/seals.webp`;
    const shelf = SHELF.map(([text, section], i) => ({ text, section, x: 116 + 192 * i, left: 80 + 192 * i - (widthOf(text, 28) >> 1) }));
    return {
      phone: true, scene: `${FOLDER}phone/hall.webp`, pictures: [SIGNS, sheet, pictureOf(here)],
      words: [
        { text: 'Learn', as: 'h1', word: { size: 36, x: 28, y: 112, anchor: 0, tone: 'cream' } }, { text: `${tag} solved`, word: { size: 24, face: 'regular', x: 489, y: 113, anchor: 1, tone: 'cream' } },
        { text: `Act ${ROMAN[here.act]}   ${CAMPAIGN_ACTS[here.act].title}`, as: 'h2', word: { size: 28, room: 520, x: 292, y: 766, tone: 'cream' } }, { text: here.title, as: 'h2', word: unseen }, { text: here.rule, word: unseen },
      ],
      keys: [
        { id: 'start', at: [39, 939, 506, 110], text: action, word: { size: fit(action, 36, 230).size, x: 337, y: 994, tone: 'sun' }, press: () => start(here) },
        ...act.map((lesson, i): Key => ({ id: `seal-${lesson.n}`, at: [left + 70 * i - 34, 817, 68, 72], text: String(lesson.n), name: `${lesson.title}, ${lesson.state}`, word: { size: 26, x: left + 70 * i, y: 852, ...shut(lesson) ? { tone: 'mist' } : { tone: '#2b1926', edge: false } }, marks: { ...lesson === here && { 'aria-current': 'step' }, ...shut(lesson) && { 'aria-disabled': 'true' } }, press: () => show(lessons.indexOf(lesson)) })),
        ...leaf(at - 1, [44, 384, 246, 262], 'leaf-back'), ...leaf(at + 1, [296, 384, 246, 262], 'leaf-on'),
        ...shelf.map(({ text, section, x }, i): Key => ({ id: section, at: [12 + 192 * i, 1110, 176, 90], text, word: { size: 28, x, y: 1153, tone: 'mist' }, press: () => actions.onGuide?.(section) })),
        { id: 'home', at: [507, 77, 72, 70], text: 'Home', press: () => page?.back() },
      ],
      paint(pen, pressed, picture) {
        const signs = picture(SIGNS), dip = (id: string) => pressed === id ? 2 : 0;
        pen.save(); pen.translate(...PHONE_BOOK); pen.drawImage(picture(pictureOf(here)), ART[0], ART[1]); printPhone(pen, here); pen.restore();
        pen.fillStyle = '#8495ad'; pen.fillRect(left, 853, 70 * (act.length - 1), 2);
        act.forEach((lesson, i) => pen.drawImage(picture(sheet), lesson === here ? 0 : shut(lesson) ? 120 : 60, 0, 60, 60, left + 70 * i - 30, 823 + dip(`seal-${lesson.n}`), 60, 60));
        shelf.forEach(({ section, left }, i) => { const [from, wide, high] = SIGN[i]; pen.drawImage(signs, from, 26, wide, high, left + [1, 2, 0][i], 1153 - (high >> 1) + dip(section), wide, high); });
      },
    };
  };
  return {
    name: 'Learn', stone: 'learn', first: view, update(next) { course = courseOf(next, actions.earned); at = course.at; show(at, 'cut'); },
    open(opened) {
      page = opened; ahead();
      opened.element.addEventListener('keydown', event => { const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (!by || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return; event.preventDefault(); show(at + by); });
    },
  };
}
