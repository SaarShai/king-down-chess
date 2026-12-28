import { inkBox } from './sword-grid';
import { write } from './imprint';
import { lessonWords } from '../../interface/lesson-words';
import { fit, isReady, ready, widthOf, wrap, type Tone } from '../../interface/play/page/letters';
import { isPiece, named, writeNamed } from './named';
import { askOf, drawAsk, type Ask } from './ask';
import { lightInStone } from './stone';
import type { PLACES } from './sword';


const FOLDER = '/ui/lands/daily/', /** The open book of a lesson, and its sword with the violet stone, which a phone has too. */ BOOKS = '/ui/lands/learn/window/', BLADE = '/ui/lands/learn/phone/', TRAY = [12, 44, 228, 78] as const, MIDDLE = 359;
type At = readonly [x: number, y: number, w: number, h: number];
/** The places of the buttons, for sword.css. The sword lies in the middle here, 93 dots to the left of its place in a match. */
export const DAILY_PLACES = { words: [101, 742, 516, 84], undo: [258, 851, 120, 56], end: [391, 848, 212, 64], next: [248, 846, 354, 64], again: [180, 780, 358, 44], foe: [262, 72, 190, 44], power: [612, 874, 104, 56], slide: [161, 771, 396, 48], less: [108, 748, 50, 74], more: [560, 748, 50, 74] } as const satisfies Record<string, At>;
export const dailyPlaces = (places: Record<keyof typeof PLACES, At>): Record<string, At> => ({ ...places, ...DAILY_PLACES });

export interface Step { id: string; text: string; /** One of two answers (ask.ts). */ pair?: boolean }
export interface DailyView {
  /** "Daily #27", the puzzle in play (0 to 2), and its coin: silver with a ring, or gold when it is solved. */
  day: string; at: number; solved: boolean;
  goal: string; line: string; wrong: boolean;
  /** The rule of the piece in the hand. It has the scroll to itself, so that the goal never moves. */
  told: string;
  /** Buttons of the page lie on the scroll ("Capture or push?"): it has no words of its own then. */
  asks: boolean; ask?: Ask;
  /** A lesson on a phone (task-phone.ts): its number in the book. */
  lesson?: number;
  /** The words on the blade. None: the sword lies in its sheath. */
  steps: readonly Step[];
  /** The answer is on the board: how many of its turns, of how many. */
  answer?: { at: number; all: number };
  foe: string; foePower: string; foeLive: boolean; power: string; live: boolean;
}
export const words = (part: Element | null | undefined) => part?.textContent?.trim().replace(/\s+/g, ' ') ?? '';
export const usable = (part: HTMLElement | null) => !!part && part.dataset.spent !== 'true' && part.dataset.notNow !== 'true';
/** What the page of the Daily says now, read from its own words and buttons. */
export function dailyOf(game: HTMLElement, steps: readonly Step[]): DailyView | undefined {
  if (game.dataset.puzzle !== 'daily') return undefined;
  const one = (what: string) => game.querySelector<HTMLElement>(what), seals = [...game.querySelectorAll<HTMLElement>('.kd-daily-hud .kd-gauntlet-seal')], done = seals.filter(seal => seal.dataset.status?.startsWith('won')).length;
  const solved = game.dataset.state === 'result', wrong = one('.task-words > .trap-why'), next = game.hasAttribute('data-finale') ? null : one('.kd-daily-next-puzzle'), foe = one('.play-opp .play-power'), own = one('.play-own > .play-power');
  // "A turn without a capture or pawn move is a draw." belongs to the goal, so it takes the small line.
  // A piece in the hand tells its rule after its name, as on the scroll of a match. A check stands on the board, and its words are for a listener.
  const [title = '', ...rule] = [...game.querySelectorAll('.play-reader .play-narr-copy > :not(.play-quiet-count)')].map(words).filter(Boolean), told = rule.length ? isPiece(title) ? named(title, rule.join(' ')) : [...title.includes(' ') ? [title.replace(/[^.!?]$/, '$&.')] : [], ...rule].join(' ') : '';
  const cardRule = words(one('.play-reader .play-daily-rule')) ||
    (one('.play-card[aria-pressed=true]') ? words(one('.play-reader .learn-short')) : '');
  const [stop, all] = one(':scope > .daily-answer')?.dataset.answer?.split('/').map(Number) ?? [], again = one('.daily-answer-again');
  return {
    ...all && { answer: { at: stop, all } },
    day: words(one('.kd-daily-hud .kd-gauntlet-hud-seal')), at: Math.max(0, Math.min(2, solved ? done - 1 : done)), solved,
    goal: wrong ? words(wrong) : words(one('.task-goal')), line: wrong ? '' : solved ? words(one('.task-line')) : cardRule || words(one('.play-reader .play-quiet-count')) || lineOf(words(one('.task-line'))), wrong: !!wrong, told: wrong || solved || cardRule ? '' : told,
    ask: askOf(game), asks: game.dataset.state === 'choice' || !!game.dataset.state?.startsWith('arrange'), steps: all ? [{ id: 'next', text: words(again) }] : next ? [{ id: 'next', text: words(next) }] : solved ? [] : steps,
    foe: foe ? words(one('.play-opp .play-opponent-name')) : '', foePower: words(foe?.querySelector('[data-button-label]')), foeLive: usable(foe), power: words(own?.querySelector('[data-button-label]')), live: usable(own),
  };
}
/** The three exercises of the first visit are the first three lessons of the book. */
const FIRST: Record<string, number> = { shot: 1, wall: 1, chain: 2, trap: 3 };
/** What the page of a lesson says now, in the same way. The `|` in its line parts your side from what to do. */
export function lessonOf(game: HTMLElement, steps: readonly Step[]): DailyView | undefined {
  if (game.dataset.puzzle === undefined) return undefined;
  const one = (what: string) => game.querySelector<HTMLElement>(what), solved = game.dataset.state === 'result', wrong = one('.task-words > .trap-why'), next = game.hasAttribute('data-finale') ? null : one('.first-actions > .table-primary, .kd-learn-cheer .kd-gauntlet-primary'), foe = one('.play-opp .play-power'), own = one('.play-own > .play-power');
  // Whose turn it is and a check show on the board and are for a listener. Your side belongs to the goal. The rest is what to do now, or the rule of the piece in the hand after its name.
  const said = [...game.querySelectorAll('.play-reader .play-narr-copy > :not(.play-quiet-count)')].map(words).filter(text => text && !/^(Your turn|You move first|Your King is in check)\b/.test(text)), side = said.find(text => /^You play (White|Black)\b/.test(text))?.replace(/[.]| here/g, ''), rest = said.filter(text => !/^You play (White|Black)\b/.test(text)), told = rest.length > 1 && isPiece(rest[0]) ? named(rest[0], rest.slice(1).map(text => text.replace(/[^.!?]$/, '$&.')).join(' ')) : (rest.length > 1 && !rest[0].includes(' ') ? rest.slice(1) : rest).map(text => text.replace(/[^.!?]$/, '$&.')).join(' ');
  return {
    lesson: FIRST[game.dataset.seal ?? ''] ?? Number(one('.kd-learn-hud')?.dataset.lesson ?? 0), day: '', at: 0, solved, goal: words(wrong ?? one('.task-goal')), wrong: !!wrong, told: wrong || solved ? '' : told,
    line: wrong ? '' : [solved || !side ? '' : `${side} here.`, words(one('.task-line'))].filter(Boolean).join('|'),
    ask: askOf(game), asks: game.dataset.state === 'choice' || !!game.dataset.state?.startsWith('arrange'), steps: next ? [{ id: 'next', text: words(next) }] : solved ? [] : steps,
    foe: foe ? words(one('.play-opp .play-opponent-name')) : '', foePower: words(foe?.querySelector('[data-button-label]')), foeLive: usable(foe), power: words(own?.querySelector('[data-button-label]')), live: usable(own),
  };
}
export const pageOf = (game: HTMLElement, steps: readonly Step[]): DailyView | undefined => dailyOf(game, steps) ?? lessonOf(game, steps);
/** The light lies on the pieces with which the puzzle starts, and stays there until the next one. */
let lit = '';
export function lightDaily(game: HTMLElement, view?: DailyView): void {
  const key = view ? `${view.lesson ?? view.day} ${view.at}` : ''; if (key === lit) return; lit = key;
  lightInStone(view && [...game.querySelectorAll<HTMLElement>('.play-square')].filter(cell => / (White|Black) /.test(cell.ariaLabel ?? '')).map(cell => Number(cell.dataset.square)));
}
/** The small line as it was approved: "You play Black here." before the first move, then the last move of the other side, without the name of a King who is not on this page. */
export const lineOf = (line: string): string => line === 'You play Black' ? lessonWords.daily : line === 'You play White' ? lessonWords.daily.replace('Black', 'White') : line.replace(/^[A-Z][a-z]+ King: (.+)\.$/, '$1');

export interface Hand { get(name: string): HTMLImageElement | undefined; again(): void; pressed: string }
export interface Row { text: string; y: number; size: number; goal: boolean }
/** Rows of about the same length: no word stands alone below a full row. */
export function even(text: string, size: number, room: number, most: number, least: number): { size: number; lines: string[] } {
  const all = fit(text, size, room, most, 'bold', least); let { lines } = all;
  if (lines.length > 1) for (let less = room - 8; less > room / 2; less -= 8) { const next = wrap(text, all.size, less, 'bold'); if (next.length > lines.length || next.some(part => widthOf(part, all.size, 'bold') > less)) break; lines = next; }
  return { size: all.size, lines };
}
/** The rows of the scroll, each with the middle of its capitals: the goal in large letters over one small line, or alone in the middle. A long text takes smaller letters, then a second row. The rule of a piece stands alone. */
export function rowsOf({ goal, line, told, lesson }: Pick<DailyView, 'goal' | 'line' | 'told' | 'lesson'> & { solved?: boolean }, room = 493): Row[] {
  // A lesson says what to do below its goal while that is one line. White is the usual side and goes first only where both have the full size; Black stays while both can be read.
  if (lesson !== undefined) { const fits = (text: string, size = 16) => widthOf(text, size, 'bold') <= room, [side, todo = ''] = line.split('|'); if (told && fits(told)) { line = told; told = ''; } else line = todo && !fits(`${side} ${todo}`, side.includes('Black') ? 16 : 20) ? todo : `${side} ${todo}`.trim(); }
  const rows = (text: string, size: number, most: number, least: number, y: number, step: number, goal: boolean): Row[] => { const { lines, size: fits } = even(text, size, room, most, least), first = y - Math.floor((lines.length - 1) * step / 2); return lines.map((text, i) => ({ text, y: first + i * step, size: fits, goal })); };
  if (told) return rows(told, 20, 2, 14, 783, 22, false);
  // Keep a long card rule or the complete explanation below the goal.
  if (lesson === undefined && line && widthOf(line, 14, 'bold') > room) {
    const body = even(line, 20, room, 2, 14), third = body.lines.length > 2;
    return [{ text: goal, y: third ? 758 : 761, size: fit(goal, third ? 22 : 26, room, 1, 'bold', 14).size, goal: true },
      ...body.lines.map((text, i) => ({ text, y: third ? 775 + 15 * i : 784 + 20 * i, size: body.size, goal: false }))];
  }
  const wide = widthOf(goal, 26, 'bold') > room, title = wide ? rows(goal, wide && widthOf(goal, 24, 'bold') > room ? 22 : 24, 2, 16, line ? 770 : 784, 21, true) : rows(goal, 32, 1, 26, line ? 771 : 784, 0, true);
  return line ? [...title, ...rows(line, 20, 1, 14, title.length > 1 ? 803 : 799, 0, false)] : title;
}
export function drawDaily(pen: CanvasRenderingContext2D, view: DailyView, { get, again, pressed }: Hand): void {
  const show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, part = (name: string) => `${FOLDER}${name}.webp`, cut = isReady(); if (!cut) void ready().then(again, () => {});
  const say = (text: string, x: number, y: number, size: number, tone: Tone, room = 493) => { if (cut && text) write(pen, text, { face: 'bold', size: fit(text, size, room, 1).size, tone, x, y }); };
  const { lesson } = view, trays = lesson === undefined && get(part('trays')), [left, top, w, h] = TRAY; if (lesson) { show(`${BOOKS}book-${lesson}.webp`, 14, 12); if (view.solved) show(`${BOOKS}book-done.webp`, 14, 0); }
  if (trays) pen.drawImage(trays, view.answer ? 2 * w : view.solved ? w : 0, h * view.at, w, h, left, top, w, h);
  say(view.day, 126, 28, 28, 'silver');
  if (view.answer) plate(pen, view.answer, get, pressed); else show(part('paper'), 71, 725);
  if (view.ask) drawAsk(pen, view.ask, DAILY_PLACES.words, pressed);
  if (cut && !view.asks && !view.answer) for (const row of rowsOf(view)) writeNamed(pen, row.text, { face: 'bold', size: row.size, tone: view.wrong || !row.goal ? 'umber' : 'ink', x: MIDDLE, y: row.y + (pressed === 'again' && !row.goal ? 1 : 0) });
  drawSteps(pen, view.steps, { get, again, pressed }, lesson === undefined ? FOLDER : BLADE);
  if (view.answer) say('Replay', 359, 769, 20, 'silver'); else if (view.foePower) { if (cut) for (const [text, y, size, tone] of [[view.foe, 66, 20, 'silver'], [view.foePower, 92 + (pressed === 'foe' ? 2 : 0), 18, view.foeLive ? 'gold' : 'cold']] as const) write(pen, text, { face: 'bold', size, tone, x: 262 + (tone === 'silver' ? 0 : 20), y, anchor: 0 }); stone(pen, 270, 92 + (pressed === 'foe' ? 2 : 0), 5, view.foeLive); }
  if (view.power && !view.answer) { const y = 906 + (pressed === 'power' ? 2 : 0); say(view.power, 664, y, 18, view.live ? 'gold' : 'cold', 100); stone(pen, 664, y - 19, 5, view.live); }
}
/** The sword: its words, or its sheath when there are none. A phone has the same sword at another place, and another one for a lesson. */
export function drawSteps(pen: CanvasRenderingContext2D, steps: readonly Step[], { get, pressed }: Hand, folder = FOLDER, next = 26): void {
  const show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, part = (name: string) => `${folder}${name}.webp`, cut = isReady();
  const say = (text: string, x: number, y: number, size: number, tone: Tone, room: number) => { if (cut && text) write(pen, text, { face: 'bold', size: fit(text, size, room, 1).size, tone, x, y }); };
  const down = steps.some(step => step.id !== 'undo' && step.id === pressed) ? 3 : 0; if (steps.length) show(part('sword'), 111, 832 + down); else show(part('covered'), 110, 832);
  for (const { id, text, pair } of steps) {
    if (pair) say(text, id === 'end' ? 483 : 321, 876 + (down || (pressed === id ? 3 : 0)), Math.min(...steps.map(step => fit(step.text, 26, 106, 1, 'bold').size)), 'gold', 106);
    else if (id === 'next') say(text, 402, 875 + down, next, 'gold', 288);
    else if (id === 'end') say(text, steps.length > 1 ? 474 : 402, 875 + down, 28, 'gold', 170);
    else { const dip = pressed === id ? 3 : down; show(text === 'Cancel' ? 'close' : 'undo', 268, 869 + dip); if (cut) write(pen, text, { face: 'bold', size: 22, tone: 'silver', x: 298, y: 878 + dip, anchor: 0 }); }
  }
  // The small gold stone parts the two words, as in a match.
  if (steps.length > 1) { const y = 876 + down, x = steps[0].pair ? 396 : 388; pen.fillStyle = '#71708d'; for (let k = 0; k <= 17; k++) for (const s of [-1, 1]) inkBox(pen, x - 1 + Math.round(k * 4 / 17), y + s * k, 1, 1); stone(pen, x, y, 5); }
}
/** The slider of the answer: a stop for each turn, the way behind the gem in gold, and the two arrows at its ends. */
const HALF = 180;
function plate(pen: CanvasRenderingContext2D, { at, all }: { at: number; all: number }, get: Hand['get'], pressed: string): void {
  const show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, seat = (stop: number) => MIDDLE - HALF + Math.round(2 * HALF * stop / all); show(`${FOLDER}replay.webp`, 108, 725);
  pen.fillStyle = '#080b19'; inkBox(pen, seat(at), 792, MIDDLE + HALF + 1 - seat(at), 7);
  pen.fillStyle = '#ffdd97'; for (let stop = 0; stop <= all; stop++) inkBox(pen, seat(stop), 805, 2, 8);
  for (const [on, side, name] of [[at > 0, -1, 'less'], [at < all, 1, 'more']] as const) { const image = on && get('ends/slider-on'); if (image) { pen.save(); pen.translate(MIDDLE, 785 + (pressed === name ? 1 : 0)); if (side < 0) pen.scale(-1, 1); pen.drawImage(image, 212, -14); pen.restore(); } }
  show('ends/slider-gem', seat(at) - 18, 777);
}
/** A small gold stone, grey when the power rests. */
export function stone(pen: CanvasRenderingContext2D, x: number, y: number, r: number, live = true): void {
  for (const [n, ink] of [[r + 1, '#170e1c'], [r - 1, live ? '#ffbc4b' : '#aca6ad']] as const) { pen.fillStyle = ink; for (let k = -n; k <= n; k++) inkBox(pen, x - n + Math.abs(k), y + k, 2 * (n - Math.abs(k)) + 1, 1); }
}
/** The pictures of the page, asked for early. */
export const DAILY_PICTURES = ['trays', 'paper', 'covered', 'sword', 'replay'].map(name => `${FOLDER}${name}.webp`);
export const LESSON_PICTURES = [`${FOLDER}paper.webp`, `${BLADE}covered.webp`, `${BLADE}sword.webp`, `${BOOKS}book-done.webp`];
