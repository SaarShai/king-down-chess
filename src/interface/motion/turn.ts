/**
 * Whose turn it is, as something you see before you read. End turn comes up as a gold plate and locks into the table; under
 * the finger it sinks, and it goes down for the rival's turn. Your turn: the words jump up letter by letter and the cards hop.
 */
import { held, onTouch, pixel, poses, second, settle, still, type Pose } from './play';
import { fateOfKings } from './kings';
import { STEP } from './times';

export const LOCK: readonly Pose[] = [{ y: 56 }, { y: 30 }, { y: 10 }, { y: -4 }, { y: -4 }, { y: 1 }, { y: 1 }];
/** The drawn face of a control: its plate, its words and its icon. Its touch area is at the final place. */
const face = (control: HTMLElement, list: readonly Pose[], delay = 0) => {
  poses(control, list, { part: '::before', beat: STEP, delay });
  for (const child of control.children) poses(child, list, { beat: STEP, delay });
};

/** `all`: Undo comes with it. It stands already when only the words gave the place of End turn back. */
export function plateLocks(screen: HTMLElement, all: boolean): void {
  if (!pixel() || still()) return;
  const buttons = [...screen.querySelectorAll<HTMLElement>('.play-turn-buttons:not(.scroll-foot) > .kd-button:not(.motion-copy)')].filter(button => all || button.dataset.kind === 'main').filter(button => button.checkVisibility?.({ visibilityProperty: true }) ?? true);
  for (const button of buttons) face(button, LOCK); // Undo stands on the plate and comes up with it
  // The plate knocks when it locks: what lies on the table feels it.
  for (const thing of screen.querySelectorAll('.match-scroll, [data-says=words] > .play-reader, .play-own > .play-power, .play-own > .play-book, .play-own .play-card')) poses(thing, [{ y: 1 }], { channel: 'knock', delay: 5 * STEP, rest: true });
}
/** The two plates as they looked when one of them was pressed. The page dims End turn, or calls it "Waiting", at once: that is not what goes down. */
let pressed: { plates: Map<HTMLElement, HTMLElement>; at: number } | undefined;
globalThis.window?.addEventListener?.('click', event => {
  const row = (event.target as Element | null)?.closest?.('.play-turn-buttons:not(.scroll-foot) > .kd-button')?.parentElement;
  if (row) pressed = { at: performance.now(), plates: new Map([...row.children].filter(plate => !plate.matches('.motion-copy')).map(plate => [plate as HTMLElement, plate.cloneNode(true) as HTMLElement])) };
}, true);
/** The plate goes down behind the edge of the table. After End turn it was pressed already, so it starts lower. */
export function plateSinks(screen: HTMLElement, ended: boolean, all: boolean): void {
  if (!pixel() || still()) return;
  for (const button of screen.querySelectorAll<HTMLElement>('.play-turn-buttons:not(.scroll-foot) > .kd-button:is([data-kind=main], .play-step-back):not(.play-next-game, .motion-copy)')) {
    const main = button.dataset.kind === 'main', copy = pressed && performance.now() - pressed.at < 900 ? pressed.plates.get(button) : undefined;
    if (!all && !main) continue;
    if (copy) { pressed!.plates.delete(button); delete copy.dataset.press; copy.classList.add('motion-copy'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; button.after(copy); }
    poses(copy ?? button, (ended && main ? [3, 3, 9, 22, 40] : [6, 24, 64]).map(y => ({ y, seen: true })), { by: 'translate', beat: STEP, done: () => copy?.remove() });
  }
  const words = screen.querySelector('.play-foot') ?? screen.querySelector('.play-reader'); // a match has its words in the foot (oak/say.css)
  if (words) held(words, [6, 6, 6, 6, 6].map(() => ({ visibility: 'hidden' })).slice(0, ended ? 5 : 3), { channel: 'after', beat: STEP });
  if (words && ended) poses(words, [{ y: 7 }, { y: 2 }, { y: -1 }], { beat: STEP, delay: 5 * STEP, rest: true });
}

const JUMP: readonly Pose[] = [{ y: 2 }, { y: -4 }, { y: -5 }, { y: -3 }, { y: 1 }];
/** The words of a title, and which of them start a line of it. */
function wordsOf(title: HTMLElement): { text: string; starts: boolean }[] {
  const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT), nodes: Text[] = [], range = document.createRange();
  while (walk.nextNode()) nodes.push(walk.currentNode as Text);
  const topAt = (at: number) => { for (const node of nodes) { if (at < node.length) { range.setStart(node, at); range.setEnd(node, at + 1); return range.getBoundingClientRect?.().top ?? 0; } at -= node.length; } return 0; };
  let line: number | undefined;
  return [...title.textContent!.matchAll(/\S+\s*/g)].map(({ 0: text, index }) => { const top = topAt(index), starts = line !== undefined && top > line + 4; if (starts || line === undefined) line = top; return { text, starts }; });
}
/**
 * A line that arrives word by word (`apart`), or all at once. A copy does it, so the page can write its own words again at
 * any time. `words` holds `title` (or is it). Letter by letter looked broken: a word stood on two lines for a moment.
 */
export function hop(words: HTMLElement, title: HTMLElement, jump: readonly Pose[] = JUMP, light = '#fffbe9', rest = '#facd61', apart = true): void {
  const copy = words.cloneNode(true) as HTMLElement, line = title === words ? copy : copy.querySelector<HTMLElement>('.play-title, .play-headline')!, box = words.getBoundingClientRect(), out = (words.offsetParent ?? words.parentElement!).getBoundingClientRect();
  copy.classList.add('motion-words'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  // A line that lies in a column of a grid would count its place from that column.
  Object.assign(copy.style, { gridArea: 'auto', left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  const list: HTMLElement[] = [], run = document.createElement('span'); // one item, also in a title that is a grid
  if (line.dataset.pxt) run.dataset.pxt = 'no'; // it keeps the letters of its title; a title that has none yet gets them word by word (pixel/dress.ts)
  // A space belongs to its word: it has the width that the letters give it.
  const parts = wordsOf(title);
  parts.forEach(({ text, starts }, i) => { const word = document.createElement('i'); word.textContent = parts[i + 1]?.starts ? text.trimEnd() : text; list.push(word); if (starts) run.append(document.createElement('br')); run.append(word); });
  line.replaceChildren(run);
  words.after(copy);
  // At most five steps from the first word to the last: a long line is not slower than a short one.
  const wait = (i: number) => apart ? Math.floor(i * Math.min(1, 5 / list.length)) : 0, beats = wait(list.length - 1) + jump.length, forget = onTouch(() => settle(words));
  held(words, Array.from({ length: beats }, () => ({ visibility: 'hidden' })), { channel: 'words', beat: STEP, done: () => { forget(); copy.remove(); } });
  list.forEach((word, i) => { held(word, [...Array.from({ length: wait(i) }, () => ({ visibility: 'hidden' })), ...jump.map(({ y }, beat) => ({ visibility: 'visible', color: beat < 3 ? light : rest, translate: `0 calc(${y} * var(--u))` }))], { beat: STEP }); });
}

/** The first three turns of a match teach where the words stand; after them the line only hops once, as one. A check is told in full each time. */
let turns = 0;
export const newMatch = (): void => { turns = 0; };
export function yourTurn(screen: HTMLElement): void {
  if (!pixel() || still()) return;
  [...screen.querySelectorAll('.play-own .play-card:not([data-spent=true], [data-not-now=true])')].forEach((card, i) => poses(card, [{ y: -2 }, { y: -3 }, { y: -1 }], { channel: 'ready', beat: STEP, delay: (4 + i * 2) * STEP, rest: true }));
  const words = screen.querySelector<HTMLElement>('.play-reader > .play-detail'), title = words?.querySelector<HTMLElement>('.play-title, .play-headline');
  const foot = screen.querySelector<HTMLElement>('.play-foot:not([hidden])'), check = !!title?.textContent?.startsWith('Protect'), apart = ++turns <= 3;
  if (foot?.textContent) hop(foot, foot, JUMP, undefined, getComputedStyle(foot).color, apart);
  if (words && title?.textContent && (check || !foot)) hop(words, title, JUMP, undefined, foot ? getComputedStyle(title).color : undefined, check || apart);
}

/** The plate of these buttons is their own border, so a copy comes up and the button waits at its place, unseen. A finger finds it there at once. */
export function comesUp(button: HTMLElement, list: readonly Pose[], delay: number): void {
  const copy = button.cloneNode(true) as HTMLElement, box = button.getBoundingClientRect(), out = (button.offsetParent ?? button.parentElement!).getBoundingClientRect();
  copy.classList.add('motion-copy'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.removeAttribute('id');
  Object.assign(copy.style, { position: 'absolute', gridArea: 'auto', margin: '0', pointerEvents: 'none', left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  button.after(copy);
  held(button, list.map(() => ({ opacity: 0 })), { beat: STEP, delay, done: () => copy.remove() });
  poses(copy, list, { beat: STEP, delay });
}
/** Won: the words jump up. Lost or a draw: they fall and land heavily. */
const FALL: readonly Pose[] = [{ y: -26 }, { y: -12 }, { y: 2 }, { y: 1 }];
/** The match is over. What the players used goes down behind the edge of the table; the verdict lands; Rematch locks in, and the other ways follow it. */
export function verdict(screen: HTMLElement, card: HTMLElement): void {
  if (!pixel() || still()) return;
  const won = card.dataset.outcome === 'win', title = card.querySelector<HTMLElement>('h3'), main = card.querySelector<HTMLElement>('.kd-button[data-kind=main]');
  const rest = [...card.querySelectorAll<HTMLElement>('.kd-button:not([data-kind=main])')].filter(button => button.offsetWidth);
  // Share comes to the place of the power, so after a loss or a draw only the cards are seen to go.
  for (const thing of screen.querySelectorAll(won || second() ? '.play-own > :is(.play-hand, .play-power, .play-book)' : '.play-own > .play-hand')) poses(thing, [4, 14, 34, 70].map(y => ({ y, seen: true })), { by: 'translate', channel: 'leaves', beat: STEP });
  if (title?.textContent) hop(title, title, won ? JUMP : FALL, won ? '#fffbe9' : '#fff2d8', getComputedStyle(title).color);
  if (!won) fateOfKings();
  const wait = 3 * STEP;
  if (main) comesUp(main, [{ y: 90 }, ...LOCK], wait);
  rest.forEach((button, i) => comesUp(button, [{ y: 90 }, { y: 24 }, { y: 10 }, { y: -2 }], wait + (4 + i) * STEP));
}
