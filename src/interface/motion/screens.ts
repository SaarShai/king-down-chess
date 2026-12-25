/**
 * Sheets, pages and the small events outside the match. Each function gets the page in its final state and shows how it came
 * to be so. Pixel only draws a few poses; where Paper has an approved motion the caller keeps it (these return false).
 */
import { off, glide, pixel, poses, second, settle, still, unit, type Pose } from './play';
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
  // With no old page behind it a wipe would show bare wood: the leaf then steps in from its side.
  poses(page, old ? [cut(.6), cut(.2)] : [{ x: direction * 7 }, { x: direction * 2 }], { channel: 'leaf', done: gone });
  return true;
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
        if (pixel()) poses(king, [{ x: side * 9 }, { x: side * 3, y: -2 }], { delay });
        else glide(king, 'rival', [{ transform: `translateX(${side * 26}px)` }, { transform: 'none' }], { delay });
      };
      settle(old); stage.prepend(old); king.style.visibility = 'hidden';
      void drawn(king).then(come);
    });
  };
}
/** New game: the king jumps once under the finger that chose him in the list, and his power lands with a knock. */
export function chosenKing(portrait: Element | null, seal: Element | null, strike: () => void): boolean {
  if (!pixel() || off()) return false;
  if (portrait) poses(portrait, [{ y: -4 }, { y: -2 }]);
  if (seal) poses(seal, [{ y: -4 }, { y: -2 }], { done: strike });
  return true;
}
