/**
 * The way from Home into a match. A window opens in Home from the button that was pressed, and the match is behind it from
 * the first frame: it is drawn already, and it takes every touch at once. On the way back the window closes on that button.
 */
import { CURVE, POSE, TIMES } from './times';
import { held, onTouch, pixel, poses, second, settle, still, unit } from './play';
import { between, pressedBox } from './ways';
import './motion.css';

type Box = { left: number; top: number; right: number; bottom: number };
/** How far the window is open in each pose. The first is just past the plate; the last leaves a rim to see. */
const OPEN = [.12, .34, .64, .9];
const fast = () => document.documentElement.dataset.motion === 'fast';

export function windowBox(from: Box, view: { width: number; height: number }, open: number, u: number): Box {
  const at = (a: number, b: number) => Math.round((a + (b - a) * open) / u) * u;
  return { left: at(from.left, 0), top: at(from.top, 0), right: at(from.right, view.width), bottom: at(from.bottom, view.height) };
}
/** Everything but the window, as one outline: round the page, in to the window, round it the other way, and out. */
export const outside = ({ left, top, right, bottom }: Box, { width, height }: { width: number; height: number }) =>
  `polygon(0px 0px, 0px ${height}px, ${left}px ${height}px, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${height}px, ${width}px ${height}px, ${width}px 0px)`;

/** The edge of the window, from `inner` to `outer` CSS pixels outside it: one plate of colour, cut to a frame. */
const ring = (b: Box, outer: number, inner: number) => {
  const loop = (d: number) => [[b.left - d, b.top - d], [b.right + d, b.top - d], [b.right + d, b.bottom + d], [b.left - d, b.bottom + d], [b.left - d, b.top - d]];
  return `polygon(${[...loop(outer), ...loop(inner).reverse()].map(([x, y]) => `${x}px ${y}px`).join(', ')})`;
};

/**
 * The browser aims a touch at the picture of that moment, and Home is not whole yet. A press that ends the way back counts
 * for the button that stands under the finger now.
 */
function passTouch(home: HTMLElement): void {
  const life = new AbortController(), options = { capture: true, signal: life.signal };
  setTimeout(() => life.abort(), 1000);
  window.addEventListener('pointerdown', down => {
    const aim = document.elementFromPoint(down.clientX, down.clientY)?.closest<HTMLElement>('button, a, summary');
    if (!aim || !home.contains(aim) || aim.contains(down.target as Node)) { life.abort(); return; }
    window.addEventListener('pointerdown', () => life.abort(), options);
    window.addEventListener('click', click => {
      life.abort();
      if (aim.contains(click.target as Node)) return;
      click.preventDefault(); click.stopImmediatePropagation(); aim.click();
    }, options);
  }, { ...options, once: true });
}

/** The way back to Home that runs now. A page that opens over Home at the same time holds it: one window at a time. */
let shutting: { hold(): void; end(): void } | undefined;

/** Pixel: a page that lies over Home (Learn, Daily) opens out of the button that asked for it, and closes on it again. */
export function overlay(page: HTMLElement, button: () => Element | null, open: boolean, done?: () => void): boolean {
  if (!pixel() || still()) return false;
  // From a solved lesson to the map: the match stays behind it until the map is open, and the map comes out of the Map button.
  const way = open && !second() ? shutting : undefined, box = way && pressedBox() || button()?.getBoundingClientRect(), view = { width: innerWidth, height: innerHeight };
  if (!box?.width || !box.height) return false;
  way?.hold();
  // Only the sheet grows out of the button, and it comes along with its window: the dark round it is there when the map stands.
  const u = unit(), sheet = way && page.querySelector<HTMLElement>('.kd-gauntlet-folio'), goal = sheet?.getBoundingClientRect();
  const all = goal ? OPEN.map(part => { const { left, top, width, height } = between(box, goal, part, u); return { left, top, right: left + width, bottom: top + height }; }) : OPEN.map(part => windowBox(box, view, part, u)), list = open ? all : [...all].reverse().slice(1);
  const mid = (a: number, b: number, c: number, d: number) => `${Math.round((a + b - c - d) / 2 / u) * u}px`;
  if (sheet && goal) held(sheet, list.map(b => ({ translate: `${mid(b.left, b.right, goal.left, goal.right)} ${mid(b.top, b.bottom, goal.top, goal.bottom)}` })), { channel: 'door' });
  // The page is the top layer, so the gold edge lies on it, just inside the window.
  const rim = document.createElement('div'), edge = document.createElement('i'), n = list.length;
  rim.className = 'motion-rim'; rim.setAttribute('aria-hidden', 'true'); rim.append(edge); page.append(rim);
  edge.animate(list.flatMap((b, i) => [i, i + 1].map(at => ({ clipPath: ring(b, 0, -2 * u), offset: at / n }))), { duration: n * POSE });
  const forget = onTouch(() => { settle(page); if (sheet) settle(sheet); });
  poses(page, list.map(b => ({ cut: [b.top / u, (view.width - b.right) / u, (view.height - b.bottom) / u, b.left / u] })), { channel: 'door', done: () => { forget(); rim.remove(); way?.end(); done?.(); } });
  return true;
}

/** How the light of the hall goes, pose by pose. A page beside the hall (play/page/frame.ts) comes out of the same dark. */
export const LIGHT = [.62, .3, .1, 0] as const;
/** Home as a hall (play/hall): no window opens in it. Its light goes, and the match stands there; on the way back the light comes. */
function dusk(home: HTMLElement, open: boolean): Promise<void> {
  if (!open) for (const flying of document.querySelectorAll('.motion-plate, .shell-dialog-ghost')) { settle(flying); flying.remove(); } // the Menu goes back into its button: that button is gone, and its panel must not cross the dark hall
  if (open && home.dataset.dark !== undefined) { home.style.visibility = 'hidden'; return Promise.resolve(); } // it is dark already: the match began on a page over the hall (play/before)
  if (still()) return Promise.resolve();
  const frames = (open ? LIGHT : [...LIGHT].reverse()).map(part => ({ filter: `brightness(${part})` }));
  home.dataset.door = open ? 'open' : 'shut';
  if (open) home.style.filter = 'brightness(0)'; // the caller takes it away: until then its light must not come back
  return new Promise(resolve => {
    const forget = onTouch(() => settle(home));
    held(home, frames, { channel: 'door', done: () => { forget(); if (open) home.style.visibility = 'hidden'; delete home.dataset.door; resolve(); } });
  });
}

/** `home` lies over `game`. Resolves when the way is over, or at the first touch. */
export function door(home: HTMLElement, button: Element | null | undefined, open: boolean): Promise<void> {
  if (home.dataset.hall !== undefined) return dusk(home, open);
  const box = button?.getBoundingClientRect(), view = { width: innerWidth, height: innerHeight };
  if (still() || !box?.width) return Promise.resolve();
  const from: Box = box, u = unit(), { pixel: beats, paper, curve } = TIMES[open ? 'enter' : 'leave'];
  home.dataset.door = open ? 'open' : 'shut';
  const rim = document.createElement('div'), edges = [[2, 0], [3, 2]].map(() => document.createElement('i'));
  rim.className = 'motion-rim'; rim.setAttribute('aria-hidden', 'true'); rim.append(...edges); document.body.append(rim);
  const running: Animation[] = [];
  if (pixel()) {
    const all = OPEN.map(part => windowBox(from, view, part, u)), list = open ? all : [...all].reverse().slice(0, beats / POSE);
    const shown = fast() ? list.filter((_, i) => i % 2 === 1) : list, n = shown.length, timing = { duration: n * POSE, fill: 'forwards' as const };
    const held = (draw: (b: Box) => Keyframe) => shown.flatMap((b, i) => [{ ...draw(b), offset: i / n }, { ...draw(b), offset: (i + 1) / n }]);
    running.push(home.animate(held(b => ({ clipPath: outside(b, view) })), timing), ...edges.map((edge, i) => edge.animate(held(b => ({ clipPath: ring(b, [2, 3][i] * u, [0, 2][i] * u) })), timing)));
  } else {
    // Paper: Home comes forward and goes past the player, out of the place that was pressed. Two layers, no redraw.
    rim.remove();
    const timing = { duration: paper * (fast() ? .5 : 1), easing: CURVE[curve], fill: 'forwards' as const };
    home.style.transformOrigin = `${(from.left + from.right) / 2}px ${(from.top + from.bottom) / 2}px`;
    const near = { transform: 'scale(1.35)', opacity: 0 }, rest = { transform: 'none', opacity: 1 };
    running.push(home.animate(open ? [rest, near] : [near, rest], timing));
  }
  return new Promise(resolve => {
    let over = false;
    const end = () => {
      if (over) return;
      over = true; forget(); rim.remove(); if (!open) { shutting = undefined; home.style.removeProperty('visibility'); } home.style.transformOrigin = ''; delete home.dataset.door;
      if (open) home.style.visibility = 'hidden'; // the caller takes it away: until then it must not show again
      for (const animation of running) animation.cancel();
      resolve();
    };
    const forget = onTouch(end);
    if (!open) { passTouch(home); shutting = { hold() { for (const animation of running) animation.pause(); home.style.visibility = rim.style.visibility = 'hidden'; }, end }; }
    void running[0].finished.then(end, end);
  });
}
