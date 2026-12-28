import { write } from './imprint';
import { drawSteps, even, pageOf, stone, words, type DailyView, type Hand, type Step } from './daily';
import { isReady, ready, widthOf, type Tone } from '../../interface/play/page/letters';
import { writeNamed } from './named';
import { drawAsk } from './ask';
import { chain, menu, PHONE, shade } from './sword-phone';
import type { Box } from './sword';


const LESSON = '/ui/lands/learn/phone/', DAILY = '/ui/lands/daily/phone/', MIDDLE = 292, ROOM = 412;
/** The places of the buttons, for sword.css. Those of the sword and of the menu are the places of a match. */
export const TASK_PLACES: Record<string, Box> = { ...PHONE, words: [62, 968, 460, 134], next: [38, 1113, 508, 100], again: [72, 1030, 440, 66], foe: [24, 100, 190, 66], power: [2, 878, 134, 72] };
/** What the page of a lesson or of the Daily says now. Here the goal stays above "Not this move.", and a solved puzzle has room for its words. */
export function taskOf(game: HTMLElement, steps: readonly Step[]): DailyView | undefined {
  const page = pageOf(game, steps), said = (what: string) => words(game.querySelector(what));
  return page && { ...page, answer: undefined, goal: said('.task-goal'), line: page.wrong ? page.goal : page.solved ? said('.task-line') : page.line };
}
export interface Row { text: string; y: number; size: number; goal: boolean }
/** The rows of the tall scroll: the goal, always at the same height, and one or two lines below it. Longer words take smaller letters, then a third row. The `|` parts your side from what to do. */
export function taskRows({ goal, line, told }: Pick<DailyView, 'goal' | 'line' | 'told'>): Row[] {
  const high = widthOf(goal, 32, 'bold') <= ROOM ? 32 : widthOf(goal, 26, 'bold') <= ROOM ? 28 : 24, title = even(goal, high, ROOM, high > 24 ? 1 : 2, 18), tall = title.lines.length > 1, rows: Row[] = title.lines.map((text, i) => ({ text, y: tall ? 994 + 25 * i : 1008, size: title.size, goal: true }));
  let parts = (told || line).split('|').filter(Boolean); if (!parts.length) return rows;
  // Your side has a row of its own while there is room for it: you see it on the board too.
  if (parts.length > 1 && widthOf(parts[1], 24, 'bold') > ROOM) parts = parts[0].includes('Black') ? [parts.join(' ')] : [parts[1]];
  // Two short sentences: each has its own row.
  const pair = parts.length === 1 && /^(.+?[.!?]) (.+)$/.exec(parts[0]); if (pair && widthOf(parts[0], 24, 'bold') > ROOM && pair.slice(1).every(text => widthOf(text, 24, 'bold') <= ROOM)) parts = pair.slice(1);
  let body = parts.length > 1 ? { size: 24, lines: parts } : even(parts[0], 24, ROOM, 2, 24); if (body.lines.length > 2 || body.lines.some(text => widthOf(text, body.size, 'bold') > ROOM)) body = even(parts.join(' '), 20, ROOM, 3, 14);
  const n = body.lines.length, step = n > 2 ? 22 : tall ? 26 : 29, first = n > 2 ? tall ? 1042 : 1037 : n > 1 ? tall ? 1048 : 1042 : tall ? 1058 : 1052;
  return [...rows, ...body.lines.map((text, i) => ({ text, y: first + step * i, size: body.size, goal: false }))];
}
export function drawTask(pen: CanvasRenderingContext2D, view: DailyView, hand: Hand & { menu: boolean }, offset = 0): void {
  const { get, again, pressed } = hand, show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, cut = isReady(); if (!cut) void ready().then(again, () => {});
  const say = (text: string, x: number, y: number, size: number, tone: Tone, room = ROOM, anchor: 0 | .5 = .5) => { if (cut && text) write(pen, text, { face: 'bold', size: even(text, size, room, 1, 12).size, tone, x, y, anchor }); };
  for (const x of [50, 514]) chain(pen, get('chain'), x, 816, 974);
  if (hand.menu) menu(pen, get(pressed === 'menu' ? 'menu-down' : 'menu'));
  const { lesson } = view;
  if (lesson !== undefined) { if (lesson) { show(`${LESSON}book-${lesson}.webp`, 200, 846); if (view.solved) show(`${LESSON}book-done.webp`, 200, 846); } }
  else { const trays = get(`${DAILY}trays.webp`); if (trays) pen.drawImage(trays, view.solved ? 308 : 0, 125 * view.at, 308, 125, 138, 847, 308, 125); say(view.day, MIDDLE, 948, 28, 'silver', 260); }
  show(`${DAILY}paper.webp`, 48, 960);
  if (view.ask) drawAsk(pen, view.ask, TASK_PLACES.words, pressed);
  if (cut && !view.asks) for (const row of taskRows(view)) writeNamed(pen, row.text, { face: 'bold', size: row.size, tone: row.goal ? 'ink' : view.wrong ? '#862c1d' : '#613020', x: MIDDLE, y: row.y + (pressed === 'again' && !row.goal ? 1 : 0) });
  pen.save(); pen.translate(-68, 281); drawSteps(pen, view.steps, hand, lesson === undefined ? undefined : LESSON, 28); pen.restore();
  if (view.foePower) { const y = 124 + offset + (pressed === 'foe' ? 2 : 0); say(view.foe, 30, 92 + offset, 24, 'silver', 300, 0); say(view.foePower, 52, y, 20, view.foeLive ? 'gold' : 'cold', 160, 0); stone(pen, 38, y, 6, view.foeLive); }
  if (view.power) { const x = lesson === undefined ? 69 : 128, y = 924 + (pressed === 'power' ? 2 : 0); shade(pen, x, 914, 66, 38, [13, 16, 38], .7); say(view.power, x, y, 20, view.live ? 'gold' : 'cold', 126); stone(pen, x, y - 22, 6, view.live); }
}
/** The pictures of the page, asked for when it begins to stand. */
export const taskPictures = (daily: boolean): string[] => daily ? [`${DAILY}trays.webp`, `${DAILY}paper.webp`, '/ui/lands/daily/covered.webp', '/ui/lands/daily/sword.webp'] : [`${DAILY}paper.webp`, ...['covered', 'sword', 'book-done'].map(name => `${LESSON}${name}.webp`)];
