/**
 * New game: two kings face each other, and Start game never takes them away. The choices drop out of the picture, the kings
 * step up to each other and VS lands between them. The match is laid out under that page; its window opens out of VS.
 */
import { POSE } from './times';
import { older, onTouch, pixel, poses, still, type Pose } from './play';
import { cameFrom, opener } from './ways';
import { door, overlay } from './door';
import { drawn } from './screens';

const all = (page: Element, parts: string) => [...page.querySelectorAll<HTMLElement>(parts)];
const kings = (page: Element) => [...page.querySelectorAll<HTMLImageElement>('.setup-figure .king-portrait')];

/** The page opens: the kings walk in from their sides and the choices come up. A press finds each control at its place. */
export function kingsArrive(page: Element): void {
  if (!pixel() || still()) return;
  const from = opener(), frame = page.closest<HTMLElement>('dialog');
  if (from && frame && !older() && overlay(frame, () => from, true)) cameFrom(frame, from);
  const pair = [...kings(page), ...all(page, '.setup-vs')];
  for (const part of pair) part.style.visibility = 'hidden';
  void Promise.all(kings(page).map(drawn)).then(() => {
    for (const part of pair) part.style.removeProperty('visibility');
    pair.forEach((part, i) => poses(part, i > 1 ? [{ y: 400 }, { y: 400 }, { y: -4 }] : [40, 16, 5].map((far, beat) => ({ x: far * (i ? 1 : -1), y: beat === 1 ? -2 : 0 }))));
  });
  for (const part of all(page, '.setup-controls, .setup-foot')) poses(part, [{ y: 7 }, { y: 2 }]);
}

export interface Meeting {
  /** The match stands under the page: open the window. */
  open(): Promise<void>;
  /** The match does not come: the page goes. Nothing happens after `open`. */
  end(): void;
  /** New game is closed: from here Back ends the meeting at once, not when the match has loaded. */
  watch(): void;
}
let held: Meeting | undefined;
/** The meeting that Start game left on the screen, once. */
export const meeting = (): Meeting | undefined => { const now = held; held = undefined; return now; };

/** `page` is the copy that stays when New game closes. False: the page has no such way out, and it leaves as before. */
export function hold(page: HTMLElement): boolean {
  const vs = page.querySelector<HTMLElement>('.setup-vs'), box = page.getBoundingClientRect();
  if (!pixel() || still() || !vs || box.width < innerWidth || box.height < innerHeight) return false;
  held?.end();
  // The copy is inert, so a press goes through it: this takes the press until the match is there.
  const shield = document.createElement('i'), since = performance.now();
  shield.className = 'motion-shield'; shield.setAttribute('aria-hidden', 'true'); document.body.append(shield);
  page.dataset.meets = '';
  const down: Pose[] = [{ y: 6 }, { y: 40 }, { y: 130 }].map(pose => ({ ...pose, seen: true }));
  // Start before the pictures came: the king that was chosen last is there, alone, and nobody is hidden any more.
  for (const stage of all(page, '.setup-figure')) [...stage.querySelectorAll('.king-portrait')].slice(0, -1).forEach(old => old.remove());
  for (const part of [...kings(page), vs]) part.style.removeProperty('visibility');
  for (const part of all(page, '.setup-head, .setup-seat-edit')) part.style.visibility = 'hidden';
  for (const part of all(page, '.setup-controls, .setup-foot, .setup-mode')) { part.style.visibility = 'hidden'; poses(part, down); }
  kings(page).forEach((king, i) => { const side = i ? 1 : -1; king.style.transform = `translateX(calc(${side * -3} * var(--u)))`; poses(king, [{ x: side * 6 }, { x: side * -2, y: -1 }]); });
  poses(vs, [{ y: -14 }, { y: 1 }], { delay: POSE });
  let state: 'waits' | 'opens' | 'over' = 'waits', breath = 0;
  // A slow phone needs longer for the match: the kings breathe in turn, so the page never looks frozen.
  const alive = setInterval(() => poses(kings(page)[breath++ % 2], [{ y: 1 }, { y: 1 }, { y: 1 }]), 6 * POSE);
  const limit = setTimeout(() => end(), 15000);
  const end = () => { if (state === 'waits') over(); };
  const over = () => { state = 'over'; removeEventListener('popstate', end); clearInterval(alive); clearTimeout(limit); shield.remove(); page.remove(); };
  held = {
    async open() {
      if (state !== 'waits') return;
      state = 'opens';
      // The match is ready, so it takes every press from here. A press ends the meeting at once.
      clearInterval(alive); shield.remove();
      const left = since + 5 * POSE - performance.now();
      let pressed = false, forget = () => {};
      if (left > 0) await Promise.race([new Promise(done => setTimeout(done, left)), new Promise<void>(done => { forget = onTouch(() => { pressed = true; done(); }); })]);
      forget();
      if (!pressed) await door(page, vs, true);
      over();
    },
    end, watch() { addEventListener('popstate', end); },
  };
  return true;
}
