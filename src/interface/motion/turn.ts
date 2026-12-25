/**
 * Whose turn it is, as something you see before you read. End turn comes up as a gold plate and locks into the table; under
 * the finger it sinks, and it goes down for the rival's turn. Your turn: the words jump up letter by letter and the cards hop.
 */
import { held, onTouch, pixel, poses, settle, still, type Pose } from './play';
import { STEP } from './times';

const LOCK: readonly Pose[] = [{ y: 30 }, { y: 16 }, { y: 5 }, { y: -4 }, { y: -4 }, { y: 1 }, { y: 1 }];
/** The drawn face of a control: its plate, its words and its icon. Its touch area is at the final place. */
const face = (control: HTMLElement, list: readonly Pose[], delay = 0) => {
  poses(control, list, { part: '::before', beat: STEP, delay });
  for (const child of control.children) poses(child, list, { beat: STEP, delay });
};

export function plateLocks(screen: HTMLElement): void {
  if (!pixel() || still()) return;
  const buttons = [...screen.querySelectorAll<HTMLElement>('.play-turn-buttons > .kd-button')].filter(button => button.checkVisibility?.({ visibilityProperty: true }) ?? true);
  for (const button of buttons) face(button, button.dataset.kind === 'main' ? LOCK : [{ y: 16 }, { y: 6 }, { y: -2 }, { y: 0 }], button.dataset.kind === 'main' ? 0 : 2 * STEP);
  // The plate knocks when it locks: what lies on the table feels it.
  for (const thing of screen.querySelectorAll('.match-scroll, .play-own > .play-power, .play-own > .play-book, .play-own .play-card')) poses(thing, [{ y: 1 }], { channel: 'knock', delay: 5 * STEP });
}
/** The plate goes down behind the edge of the table. After End turn it was pressed already, so it starts lower. */
export function plateSinks(screen: HTMLElement, ended: boolean): void {
  if (!pixel() || still()) return;
  for (const button of screen.querySelectorAll<HTMLElement>('.play-turn-buttons > .kd-button:is([data-kind=main], .play-step-back):not(.play-next-game)'))
    poses(button, (ended && button.dataset.kind === 'main' ? [3, 3, 9, 22, 40] : [6, 20, 40]).map(y => ({ y, seen: true })), { by: 'translate', beat: STEP });
  const words = screen.querySelector('.play-reader');
  if (words) held(words, [6, 6, 6, 6, 6].map(() => ({ visibility: 'hidden' })).slice(0, ended ? 5 : 2), { channel: 'after', beat: STEP, done: () => { if (ended) poses(words, [{ y: 7 }, { y: 2 }, { y: -1 }], { beat: STEP }); } });
}

const JUMP: readonly Pose[] = [{ y: 5 }, { y: -4 }, { y: -6 }, { y: -4 }, { y: 1 }];
export function yourTurn(screen: HTMLElement): void {
  if (!pixel() || still()) return;
  [...screen.querySelectorAll('.play-own .play-card:not([data-spent=true], [data-not-now=true])')].forEach((card, i) => poses(card, [{ y: -2 }, { y: -3 }, { y: -1 }], { channel: 'ready', beat: STEP, delay: (4 + i * 2) * STEP }));
  const words = screen.querySelector<HTMLElement>('.play-reader > .play-detail'), title = words?.querySelector<HTMLElement>('.play-title, .play-headline');
  if (!words || !title?.textContent) return;
  // A copy of the words does the jump, so the page can write its own words again at any time.
  const copy = words.cloneNode(true) as HTMLElement, line = copy.querySelector<HTMLElement>('.play-title, .play-headline')!, box = words.getBoundingClientRect(), out = words.parentElement!.getBoundingClientRect();
  const most = 9;
  copy.classList.add('motion-yours'); copy.setAttribute('aria-hidden', 'true'); copy.inert = true; copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  Object.assign(copy.style, { left: `${box.left - out.left}px`, top: `${box.top - out.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  // Whole words stay together at the end of a line.
  const spans: HTMLElement[] = [];
  line.replaceChildren(...line.textContent!.split(/(\s+)/).map(word => {
    if (!word.trim()) return document.createTextNode(word);
    const group = document.createElement('i'); group.append(...[...word].map(letter => { const span = document.createElement('i'); span.textContent = letter; spans.push(span); return span; })); return group;
  }));
  words.after(copy);
  const wave = Math.max(1, spans.length / most), beats = Math.ceil(Math.min(most, spans.length)) + JUMP.length;
  const forget = onTouch(() => settle(words));
  held(words, Array.from({ length: beats }, () => ({ visibility: 'hidden' })), { channel: 'yours', beat: STEP, done: () => { forget(); copy.remove(); } });
  spans.forEach((span, i) => { const wait = Math.floor(i / wave); held(span, [...Array.from({ length: wait }, () => ({ visibility: 'hidden' })), ...JUMP.map(({ y }, beat) => ({ visibility: 'visible', color: beat < 3 ? '#fffbe9' : '#facd61', translate: `0 calc(${y} * var(--u))` }))], { beat: STEP }); });
}
