/**
 * Whose turn it is, as something you see before you read. End turn comes up as a gold plate and locks into the table; under
 * the finger it sinks, and it goes down for the rival's turn. Your turn: the words jump up letter by letter and the cards hop.
 */
import { held, onTouch, pixel, poses, settle, still, type Pose } from './play';
import { STEP } from './times';

const LOCK: readonly Pose[] = [{ y: 56 }, { y: 30 }, { y: 10 }, { y: -4 }, { y: -4 }, { y: 1 }, { y: 1 }];
/** The drawn face of a control: its plate, its words and its icon. Its touch area is at the final place. */
const face = (control: HTMLElement, list: readonly Pose[], delay = 0) => {
  poses(control, list, { part: '::before', beat: STEP, delay });
  for (const child of control.children) poses(child, list, { beat: STEP, delay });
};

/** `all`: Undo comes with it. It stands already when only the words gave the place of End turn back. */
export function plateLocks(screen: HTMLElement, all: boolean): void {
  if (!pixel() || still()) return;
  const buttons = [...screen.querySelectorAll<HTMLElement>('.play-turn-buttons > .kd-button:not(.motion-copy)')].filter(button => all || button.dataset.kind === 'main').filter(button => button.checkVisibility?.({ visibilityProperty: true }) ?? true);
  for (const button of buttons) face(button, LOCK); // Undo stands on the plate and comes up with it
  // The plate knocks when it locks: what lies on the table feels it.
  for (const thing of screen.querySelectorAll('.match-scroll, .play-own > .play-power, .play-own > .play-book, .play-own .play-card')) poses(thing, [{ y: 1 }], { channel: 'knock', delay: 5 * STEP, rest: true });
}
/** The two plates as they looked when one of them was pressed. The page dims End turn, or calls it "Waiting", at once: that is not what goes down. */
let pressed: { plates: Map<HTMLElement, HTMLElement>; at: number } | undefined;
if (typeof window !== 'undefined') window.addEventListener('click', event => {
  const row = (event.target as Element | null)?.closest?.('.play-turn-buttons > .kd-button')?.parentElement;
  if (row) pressed = { at: performance.now(), plates: new Map([...row.children].filter(plate => !plate.matches('.motion-copy')).map(plate => [plate as HTMLElement, plate.cloneNode(true) as HTMLElement])) };
}, true);
/** The plate goes down behind the edge of the table. After End turn it was pressed already, so it starts lower. */
export function plateSinks(screen: HTMLElement, ended: boolean, all: boolean): void {
  if (!pixel() || still()) return;
  for (const button of screen.querySelectorAll<HTMLElement>('.play-turn-buttons > .kd-button:is([data-kind=main], .play-step-back):not(.play-next-game, .motion-copy)')) {
    const main = button.dataset.kind === 'main', copy = pressed && performance.now() - pressed.at < 900 ? pressed.plates.get(button) : undefined;
    if (!all && !main) continue;
    if (copy) { pressed!.plates.delete(button); delete copy.dataset.press; copy.classList.add('motion-copy'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; button.after(copy); }
    poses(copy ?? button, (ended && main ? [3, 3, 9, 22, 40] : [6, 24, 64]).map(y => ({ y, seen: true })), { by: 'translate', beat: STEP, done: () => copy?.remove() });
  }
  const words = screen.querySelector('.play-reader');
  if (words) held(words, [6, 6, 6, 6, 6].map(() => ({ visibility: 'hidden' })).slice(0, ended ? 5 : 3), { channel: 'after', beat: STEP });
  if (words && ended) poses(words, [{ y: 7 }, { y: 2 }, { y: -1 }], { beat: STEP, delay: 5 * STEP, rest: true });
}

const JUMP: readonly Pose[] = [{ y: 5 }, { y: -4 }, { y: -6 }, { y: -4 }, { y: 1 }];
/**
 * Words that arrive letter by letter. A copy does it, so the page can write its own words again at any time. `words` holds
 * `title` (or is it). At most nine letters or groups of letters follow each other: a long line is not slower than a short one.
 */
export function letters(words: HTMLElement, title: HTMLElement, jump: readonly Pose[] = JUMP, light = '#fffbe9', rest = '#facd61', after?: () => void): void {
  const copy = words.cloneNode(true) as HTMLElement, line = title === words ? copy : copy.querySelector<HTMLElement>('.play-title, .play-headline')!, box = words.getBoundingClientRect(), out = (words.offsetParent ?? words.parentElement!).getBoundingClientRect(), most = 9;
  copy.classList.add('motion-letters'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  Object.assign(copy.style, { left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  // Whole words stay together at the end of a line.
  const spans: HTMLElement[] = [];
  const run = document.createElement('span'); run.dataset.pxt = 'no'; // one item, also in a title that is a grid; it keeps the letters of its title (pixel/dress.ts)
  run.append(...line.textContent!.split(/(\s+)/).map(word => {
    if (!word.trim()) return document.createTextNode(word);
    const group = document.createElement('i'); group.append(...[...word].map(letter => { const span = document.createElement('i'); span.textContent = letter; spans.push(span); return span; })); return group;
  }));
  line.replaceChildren(run);
  words.after(copy);
  const wave = Math.max(1, spans.length / most), beats = Math.min(most, spans.length) + jump.length, forget = onTouch(() => settle(words));
  held(words, Array.from({ length: beats }, () => ({ visibility: 'hidden' })), { channel: 'letters', beat: STEP, done: () => { forget(); copy.remove(); after?.(); } });
  spans.forEach((span, i) => { held(span, [...Array.from({ length: Math.floor(i / wave) }, () => ({ visibility: 'hidden' })), ...jump.map(({ y }, beat) => ({ visibility: 'visible', color: beat < 3 ? light : rest, translate: `0 calc(${y} * var(--u))` }))], { beat: STEP }); });
}

export function yourTurn(screen: HTMLElement): void {
  if (!pixel() || still()) return;
  [...screen.querySelectorAll('.play-own .play-card:not([data-spent=true], [data-not-now=true])')].forEach((card, i) => poses(card, [{ y: -2 }, { y: -3 }, { y: -1 }], { channel: 'ready', beat: STEP, delay: (4 + i * 2) * STEP, rest: true }));
  const words = screen.querySelector<HTMLElement>('.play-reader > .play-detail'), title = words?.querySelector<HTMLElement>('.play-title, .play-headline');
  if (words && title?.textContent) letters(words, title);
}

/** The plate of these buttons is their own border, so a copy comes up and the button waits at its place, unseen. A finger finds it there at once. */
function comesUp(button: HTMLElement, list: readonly Pose[], delay: number): void {
  const copy = button.cloneNode(true) as HTMLElement, box = button.getBoundingClientRect(), out = (button.offsetParent ?? button.parentElement!).getBoundingClientRect();
  copy.classList.add('motion-copy'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.removeAttribute('id');
  Object.assign(copy.style, { position: 'absolute', margin: '0', pointerEvents: 'none', left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  button.after(copy);
  held(button, list.map(() => ({ opacity: 0 })), { beat: STEP, delay, done: () => copy.remove() });
  poses(copy, list, { beat: STEP, delay });
}
/** Won: the letters jump up. Lost or a draw: they fall and land heavily. */
const FALL: readonly Pose[] = [{ y: -26 }, { y: -12 }, { y: 2 }, { y: 1 }];
/** The match is over. What the players used goes down behind the edge of the table; the verdict lands; Rematch locks in, and the other ways follow it. */
export function verdict(screen: HTMLElement, card: HTMLElement): void {
  if (!pixel() || still()) return;
  const won = card.dataset.outcome === 'win', title = card.querySelector<HTMLElement>('h3'), main = card.querySelector<HTMLElement>('.kd-button[data-kind=main]');
  const rest = [...card.querySelectorAll<HTMLElement>('.kd-button:not([data-kind=main])')].filter(button => button.offsetWidth);
  for (const thing of screen.querySelectorAll('.play-own > :is(.play-hand, .play-power, .play-book)')) poses(thing, [4, 14, 34, 70].map(y => ({ y, seen: true })), { by: 'translate', channel: 'leaves', beat: STEP });
  if (title?.textContent) letters(title, title, won ? JUMP : FALL, won ? '#fffbe9' : '#fff2d8', getComputedStyle(title).color);
  const wait = Math.min(9, title?.textContent?.length ?? 0) * STEP;
  if (main) comesUp(main, [{ y: 90 }, ...LOCK], wait);
  rest.forEach((button, i) => comesUp(button, [{ y: 90 }, { y: 24 }, { y: 10 }, { y: -2 }], wait + (4 + i) * STEP));
}
