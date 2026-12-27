/**
 * One idea for every way in the game: a page comes out of the thing that you pressed, in a gold frame, and goes back into it.
 * door.ts does it for whole screens; this does it for a panel that lies over the screen (Menu, Settings, Guide, a sheet).
 * The panel has its state from the first frame, and any touch ends the way.
 */
import { held, older, onTouch, pixel, second, settle, still, unit } from './play';
import { STEP } from './times';

type Box = { left: number; top: number; width: number; height: number };
/** How far the plate is on its way in each step. It goes back in fewer steps than it came. */
export const GROW = [.08, .34, .66, .9], SHRINK = [.62, .26, .06];
export const between = (a: Box, b: Box, part: number, u: number): Box => {
  const at = (from: number, to: number) => Math.round((from + (to - from) * part) / u) * u;
  return { left: at(a.left, b.left), top: at(a.top, b.top), width: Math.max(4 * u, at(a.width, b.width)), height: Math.max(4 * u, at(a.height, b.height)) };
};

let pressed: { button: HTMLElement; at: number; place: DOMRect; box?: DOMRect } | undefined;
/** The panels that came out of a button and are open now, the newest last. Its copy at the end wears the same classes. */
const openers: { classes: string[]; button: HTMLElement }[] = [];
/** What the player pressed a moment ago: a page that opens now comes from there. */
export const opener = (): HTMLElement | undefined => pressed && performance.now() - pressed.at < 900 && pressed.button.isConnected ? pressed.button : undefined;

/** Where that was, also when its page has gone by now. */
export const pressedBox = (): DOMRect | undefined => pressed && performance.now() - pressed.at < 900 ? pressed.place : undefined;

/**
 * The panel itself, seen through a window that grows out of the button: its words are there from the first step. A page as
 * large as the screen stands still behind its window; a smaller panel comes along with it. The gold edge lies above both.
 */
function opening(panel: HTMLElement, b: Box, steps: readonly Box[], done: () => void): void {
  const u = unit(), full = b.width >= innerWidth && b.height >= innerHeight, step = (n: number) => Math.round(n / u) * u;
  const edge = document.createElement('div');
  edge.className = 'motion-plate'; edge.setAttribute('aria-hidden', 'true'); edge.popover = 'manual';
  document.body.append(edge); edge.showPopover?.();
  // A small panel is bare wood on its way, and its words stand when it stands: a window on the move only cut them. Opacity, because a hidden control would lose the focus.
  const words = full || second() ? [] : [...panel.children].filter(part => part instanceof HTMLElement || part instanceof SVGElement);
  for (const part of words) held(part, steps.map(() => ({ opacity: 0 })), { channel: 'words', beat: STEP });
  const forget = onTouch(() => { settle(panel); settle(edge); words.forEach(part => settle(part)); });
  held(panel, steps.map(s => {
    const left = full ? s.left - b.left : step((b.width - s.width) / 2), top = full ? s.top - b.top : step((b.height - s.height) / 2);
    return { translate: `${s.left - b.left - left}px ${s.top - b.top - top}px`, clipPath: `inset(${top}px ${b.width - s.width - left}px ${b.height - s.height - top}px ${left}px)` };
  }), { channel: 'way', beat: STEP });
  held(edge, steps.map(({ left, top, width, height }) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })), { beat: STEP, done: () => { forget(); edge.remove(); done(); } });
}
const seen = (box: DOMRect | undefined) => !!box?.width && box.bottom > 0 && box.right > 0 && box.left < innerWidth && box.top < innerHeight;

/** A page that came out of `button` by its own motion (New game): it goes back in there too. */
export const cameFrom = (panel: HTMLElement, button: HTMLElement): void => { openers.push({ classes: [...panel.classList], button }); };
/** Words that lie on the match itself (its Guide) have no paper that could come out of a button. */
const bare = (panel: HTMLElement) => { const { backgroundColor, backgroundImage } = getComputedStyle(panel); return backgroundImage === 'none' && /^(transparent|rgba\(.*, 0\))$/.test(backgroundColor); };

/** A dialog of the kit says that it closes, and a copy of it goes back in (play/motion.ts). The Menu closes without a word: say it for it. */
function tellsClose(panel: HTMLElement): void {
  if (!(panel instanceof HTMLDialogElement) || Object.hasOwn(panel, 'close')) return;
  let told = false;
  panel.addEventListener('kd-before-close', () => { told = true; });
  panel.close = value => { if (panel.open && !told) panel.dispatchEvent(new CustomEvent('kd-before-close', { bubbles: true })); told = false; HTMLDialogElement.prototype.close.call(panel, value); };
}

/** The panel stands already. False: nothing was pressed, so it comes as before. */
export function comesOut(panel: HTMLElement): boolean {
  if (!pixel() || still() || older()) return false;
  const from = opener(), a = from?.getBoundingClientRect();
  if (from) for (const rise of panel.getAnimations()) if ('animationName' in rise) rise.cancel(); // motion.css lifts a dialog that nothing opened: measure this one at rest
  const b = panel.getBoundingClientRect();
  if (!from || !a || !seen(a) || !b.width || bare(panel)) return false;
  pressed = undefined; cameFrom(panel, from);
  tellsClose(panel);
  opening(panel, b, GROW.map(part => between(a, b, part, unit())), () => {});
  return true;
}
/** A small panel that the game itself opens comes out of the thing that it is about. The answer: how many steps that takes. */
export function comesFrom(panel: HTMLElement, from: HTMLElement): number {
  const a = from.getBoundingClientRect(), b = panel.getBoundingClientRect();
  if (!pixel() || still() || !seen(a) || !b.width) return 0;
  opening(panel, b, GROW.map(part => between(a, b, part, unit())), () => {});
  return GROW.length;
}
/** `ghost` is the copy of a panel that has closed. */
export function goesIn(ghost: HTMLElement, gone: () => void): boolean {
  const last = openers.map(({ classes }) => classes.every(name => ghost.classList.contains(name))).lastIndexOf(true), to = last < 0 ? undefined : openers.splice(last)[0].button;
  if (!pixel() || still() || older()) return false;
  ghost.style.animation = 'none'; // the copy of a Menu would fade in like a new one (kd-fade)
  const a = to?.isConnected ? to.getBoundingClientRect() : undefined, b = ghost.getBoundingClientRect();
  if (!a || !seen(a) || !b.width) return false;
  opening(ghost, b, SHRINK.map(part => between(a, b, part, unit())), gone);
  return true;
}

/** Settings opens inside the Menu, which gets longer: the panel goes up to its new place and its lower edge runs down. */
function unrolls(list: HTMLDetailsElement): void {
  const panel = list.closest<HTMLElement>(PANEL), a = pressed?.box, u = unit();
  if (!panel || !a || !list.contains(pressed!.button) || !pixel() || still() || second()) return;
  const b = panel.getBoundingClientRect();
  if (b.height - a.height < 8 * u) return;
  const edge = document.createElement('div'), steps = [.14, .4, .68, .9].map(part => between(a, b, part, u));
  edge.className = 'motion-plate'; edge.setAttribute('aria-hidden', 'true'); edge.popover = 'manual'; document.body.append(edge); edge.showPopover?.();
  const forget = onTouch(() => { settle(panel); settle(edge); });
  held(panel, steps.map(s => ({ translate: `0 ${s.top - b.top}px`, clipPath: `inset(0 0 ${Math.max(0, b.height - s.height)}px)` })), { channel: 'way', beat: STEP });
  held(edge, steps.map(s => ({ left: `${b.left}px`, top: `${s.top}px`, width: `${b.width}px`, height: `${s.height}px` })), { beat: STEP, done: () => { forget(); edge.remove(); } });
}

/** A question stands at once (kd-confirm). Learn, Daily and New game have their own window (door.ts, meet.ts). */
const PANEL = 'dialog.kd-dialog:not(.kd-confirm, .new-game-panel, .kd-gauntlet-scrim, .shell-dialog-ghost, :has(.setup-figures))';
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  document.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>('button, a[href], summary');
    if (button) pressed = { button, at: performance.now(), place: button.getBoundingClientRect(), box: button.matches('summary') ? button.closest('dialog')?.getBoundingClientRect() : undefined };
  }, true);
  new MutationObserver(records => {
    for (const { target } of records) if ((target as HTMLDialogElement).open) { if ((target as Element).matches(PANEL)) comesOut(target as HTMLElement); else if (target instanceof HTMLDetailsElement) unrolls(target); }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
}
