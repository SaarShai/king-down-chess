/**
 * Sheets, pages and the small events outside the match. Each function gets the page in its final state and shows how it came
 * to be so. Pixel only draws a few poses; where Paper has an approved motion the caller keeps it (these return false).
 */
import { off, glide, held, pixel, poses, second, settle, still, unit, type Pose } from './play';
import { STEP } from './times';
import { comesOut, goesIn } from './ways';
import { roadOpens } from './wins';

/** A sheet or a dialog comes out of what was pressed (ways.ts). When nothing was pressed it comes up from the edge below it. */
export function rise(panel: HTMLElement): boolean {
  if (!pixel() || still()) return false;
  if (comesOut(panel)) return true;
  poses(panel, [{ y: 14 }, { y: 3 }], { channel: 'sheet' });
  return true;
}
/** It goes back in, or drops out of the picture, faster than it came. `ghost` is a copy: the real one has closed already. */
export function sink(ghost: HTMLElement, gone: () => void): boolean {
  if (!pixel() || still()) return false;
  if (goesIn(ghost, gone)) return true;
  poses(ghost, [{ y: 8 }, { y: 40 }], { channel: 'sheet', done: gone });
  return true;
}

/** A new page covers the old one from the side that was pressed: 1 from the right, -1 from the left. */
export function leaf(page: HTMLElement, direction: number, old?: HTMLElement): boolean {
  if (still()) return false;
  const gone = () => old?.remove();
  if (!pixel()) {
    if (old) return false;
    glide(page, 'leaf', [{ transform: `translateX(${direction * 14}px)`, opacity: .4 }, { transform: 'none', opacity: 1 }]);
    return true;
  }
  const wide = page.clientWidth / unit(), cut = (part: number): Pose => ({ cut: direction > 0 ? [0, 0, 0, Math.round(wide * part)] : [0, Math.round(wide * part), 0, 0] });
  if (old?.matches('.motion-copy')) {
    // The edge runs over the old page: what the new one has reached is gone from it.
    const parts = [.76, .46, .2, .05], left = (part: number): Pose => { const over = Math.round(wide * (1 - part)); return { cut: direction > 0 ? [0, over, 0, 0] : [0, 0, 0, over] }; };
    poses(old, parts.map(left), { channel: 'leaf', beat: STEP, done: gone });
    poses(page, parts.map(cut), { channel: 'leaf', beat: STEP });
    return true;
  }
  // With no old page behind it a wipe would show bare wood: the leaf then steps in from its side.
  poses(page, old ? [cut(.6), cut(.2)] : [{ x: direction * 7 }, { x: direction * 2 }], { channel: 'leaf', done: gone });
  return true;
}

/** The old page of a book lies where it lay, under the new one, until that covers it. Pixel only: the answer goes to `leaf`. */
export function under(book: HTMLElement, old: HTMLElement | null, was: DOMRect | undefined): HTMLElement | undefined {
  const page = book.querySelector<HTMLElement>('.fg-folio');
  if (!page || !old || !was?.width || old === page || !pixel() || still() || second()) return;
  Object.assign(old.style, { position: 'fixed', margin: '0', left: `${was.left}px`, top: `${was.top}px`, width: `${was.width}px`, height: `${was.height}px`, pointerEvents: 'none' });
  old.setAttribute('aria-hidden', 'true'); old.inert = true; old.classList.add('motion-copy'); book.prepend(old);
  return old;
}

/** Learn: the stop that you finished takes its stamp, and that opens the next one. Nothing moves when nothing is new. */
export function road(map: HTMLElement): void {
  if (still()) return;
  const solved = map.querySelectorAll('[data-status=won-clean]').length, key = 'kingdown.road';
  let before = solved;
  try { before = Number(sessionStorage.getItem(key) ?? solved); sessionStorage.setItem(key, String(solved)); } catch { return; }
  if (solved <= before) return;
  const next = map.querySelector<HTMLElement>('[data-status=current]'), stops = [...map.querySelectorAll<HTMLElement>('.kd-learn-seal')];
  const done = stops.slice(0, next ? stops.indexOf(next) : undefined).reverse().find(stop => stop.dataset.status === 'won-clean');
  const stamp = done?.querySelector('.kd-learn-check');
  if (pixel()) {
    if (!second()) { roadOpens(map, stamp, next); return; }
    if (stamp) poses(stamp, [{ y: -5 }, { y: 1 }]);
    if (next) poses(next, [{ y: 0 }, { y: 0 }, { y: -3 }, { y: 1 }]);
    return;
  }
  if (stamp) glide(stamp, 'heart', [{ transform: 'translateY(-10px) scale(1.5)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
  if (next) glide(next, 'power', [{ transform: 'translateY(0)' }, { transform: 'translateY(-5px)' }, { transform: 'none' }], { delay: 140 });
}

/** Daily: the heart that a wrong move costs breaks in two, and the halves drop off the row. The row shows the new count already. */
export function heartLost(row: HTMLElement, left: number): void {
  const heart = still() ? undefined : row.querySelectorAll<HTMLElement>('.kd-gauntlet-heart')[left];
  if (!heart) return;
  const box = heart.getBoundingClientRect(), u = unit(), half = Math.round(box.width / 2 / u);
  if (!box.width) return;
  for (const side of [-1, 1]) {
    const part = heart.cloneNode(true) as HTMLElement;
    part.dataset.full = 'true';
    Object.assign(part.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', zIndex: '60', pointerEvents: 'none' });
    const cut: Pose['cut'] = side < 0 ? [0, half, 0, 0] : [0, 0, 0, half], done = () => part.remove();
    // Inside the row, so it wears the same drawing. A fixed place takes no room in it.
    row.append(part);
    if (pixel()) poses(part, [{ x: side, cut }, { x: side * 2, y: 4, cut }], { done });
    else {
      const inset = side < 0 ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)';
      glide(part, 'heart', [{ transform: 'none', clipPath: inset }, { transform: `translate(${side * 7}px, 16px) rotate(${side * 24}deg)`, clipPath: inset, opacity: 0 }], { done });
    }
  }
}

/** The picture of a king is here, or it took too long. The skin puts its own drawing over the file of the page. */
export function drawn(king: HTMLImageElement): Promise<unknown> {
  const picture = new Image();
  picture.src = /url\("?([^")]+)"?\)/.exec(getComputedStyle(king).content)?.[1] ?? king.src;
  return Promise.race([picture.decode().catch(() => {}), new Promise(done => setTimeout(done, 400))]);
}
const stages = (row: Element) => [...row.querySelectorAll('.setup-figure')];
/**
 * New game: the king you chose walks up from his own side and faces the other. The king before him stays until the new
 * picture is here, so the stage is never empty. After a swipe he comes from where the finger came. Call it before the row
 * is drawn again; call the answer after.
 */
export function faceOff(row: Element): (swipe: number, wait?: number) => void {
  const before = stages(row).map(stage => stage.querySelector<HTMLImageElement>('.king-portrait'));
  return (swipe, delay = 0) => {
    if (off() || typeof Image === 'undefined') return;
    stages(row).forEach((stage, i) => {
      const king = stage.querySelector<HTMLImageElement>('.king-portrait'), old = before[i];
      if (!king || !old || king.src === old.src) return;
      const side = swipe || (i ? 1 : -1);
      const come = () => {
        if (!old.isConnected || old.parentElement !== stage) return;
        old.remove(); king.style.removeProperty('visibility');
        if (pixel() && !second() && !still()) {
          // Out of the list he comes when it is gone, from the edge.
          const wait = delay && delay + 2 * STEP, way: Pose[] = delay ? [{ x: side * 46 }, { x: side * 30, y: -2 }, { x: side * 17 }, { x: side * 8, y: -2 }, { x: side * 3 }, { x: 0, y: -2 }, { x: 0, y: 1 }] : [{ x: side * 9 }, { x: side * 9 }, { x: side * 3, y: -2 }, { x: side * 3, y: -2 }];
          poses(king, way, { delay: wait, beat: STEP }); powerLands(king.closest('.setup-seat') ?? undefined, way.length + wait / STEP);
        } else if (pixel()) poses(king, [{ x: side * 9 }, { x: side * 3, y: -2 }], { delay });
        else glide(king, 'rival', [{ transform: `translateX(${side * 26}px)` }, { transform: 'none' }], { delay });
      };
      settle(old); stage.prepend(old); king.style.visibility = 'hidden';
      void drawn(king).then(come);
    });
  };
}
/** A king turns round and is another one: the old picture gets thin, the new one opens. `wait`: how long the old one still stands. */
export function turnsRound(old: HTMLElement, king: HTMLElement, wait: number): void {
  const u = unit(), thin = (part: number, up = 0): Keyframe => ({ visibility: 'visible', transform: `translateY(${-up * u}px) scaleX(${part})` });
  held(old, [...Array.from({ length: wait }, () => ({ visibility: 'visible' })), thin(.72, 2), thin(.16, 4)], { beat: STEP, channel: 'turn', done: () => old.remove() });
  held(king, [...Array.from({ length: wait + 2 }, () => ({ visibility: 'hidden' })), thin(.16, 4), thin(.72, 3), thin(1, 2), thin(1, -1), thin(1, -1)], { beat: STEP, channel: 'turn' });
}
/** New game: a switch gave a seat another king. Nobody chose him, so he does not walk in: he turns round at his place. */
export function turnKings(row: Element): (() => void) | undefined {
  if (!pixel() || still() || second()) return;
  const before = stages(row).map(stage => stage.querySelector<HTMLImageElement>('.king-portrait'));
  return () => {
    const seats = [...row.querySelectorAll('.setup-seat')];
    stages(row).forEach((stage, i) => {
      const king = stage.querySelector<HTMLImageElement>('.king-portrait'), old = before[i];
      if (!king || !old || king.src === old.src) { powerLands(seats[i], 0); return; }
      settle(old); old.style.removeProperty('visibility'); king.style.visibility = 'hidden'; king.after(old);
      void drawn(king).then(() => { king.style.removeProperty('visibility'); if (old.isConnected) { turnsRound(old, king, 1); powerLands(seats[i], 5); } });
    });
  };
}
/** The power under a king jumps up on its line, and its medal once more. The name over it stays free. */
function powerLands(seat: Element | undefined, wait: number): void {
  const power = seat?.querySelector<HTMLElement>('.setup-seat-power:not([data-off])'), medal = power?.querySelector('img, svg');
  if (!power?.offsetWidth) return;
  poses(power, [{ y: 3 }, { y: -1 }, { y: -2 }, { y: -1 }], { beat: STEP, delay: wait * STEP, rest: true });
  if (medal) poses(medal, [{ y: -2 }, { y: -3 }, { y: -3 }, { y: -1 }, { y: 1 }, { y: 1 }], { beat: STEP, delay: (wait + 3) * STEP, rest: true });
}
/** New game: the king jumps once under the finger that chose him in the list, and his power lands with a knock. */
export function chosenKing(portrait: Element | null, seal: Element | null, strike: () => void): boolean {
  if (!pixel() || off()) return false;
  if (portrait) poses(portrait, [{ y: -4 }, { y: -2 }]);
  if (seal) poses(seal, [{ y: -4 }, { y: -2 }], { done: strike });
  return true;
}
