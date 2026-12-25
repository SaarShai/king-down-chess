/**
 * One idea for every way in the game: a page comes out of the thing that you pressed, in a gold frame, and goes back into it.
 * door.ts does it for whole screens; this does it for a panel that lies over the screen (Menu, Settings, Guide, a sheet).
 * The panel has its place, its state and its touch areas from the first frame: the plate only covers it for a moment.
 */
import { held, older, onTouch, pixel, settle, still, unit } from './play';
import { STEP } from './times';

type Box = { left: number; top: number; width: number; height: number };
/** How far the plate is on its way in each step. It goes back in fewer steps than it came. */
export const GROW = [.08, .34, .66, .9], SHRINK = [.62, .26, .06];
export const between = (a: Box, b: Box, part: number, u: number): Box => {
  const at = (from: number, to: number) => Math.round((from + (to - from) * part) / u) * u;
  return { left: at(a.left, b.left), top: at(a.top, b.top), width: Math.max(4 * u, at(a.width, b.width)), height: Math.max(4 * u, at(a.height, b.height)) };
};

let pressed: { button: HTMLElement; at: number } | undefined;
/** The panels that came out of a button and are open now, the newest last. Its copy at the end wears the same classes. */
const openers: { classes: string[]; button: HTMLElement }[] = [];
/** What the player pressed a moment ago: a page that opens now comes from there. */
export const opener = (): HTMLElement | undefined => pressed && performance.now() - pressed.at < 900 && pressed.button.isConnected ? pressed.button : undefined;

function plate(steps: readonly Box[], done: () => void): void {
  const node = document.createElement('div');
  node.className = 'motion-plate'; node.setAttribute('aria-hidden', 'true'); node.popover = 'manual';
  document.body.append(node); node.showPopover?.();
  const forget = onTouch(() => settle(node));
  held(node, steps.map(({ left, top, width, height }) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })), { beat: STEP, done: () => { forget(); node.remove(); done(); } });
}
const seen = (box: DOMRect | undefined) => !!box?.width && box.bottom > 0 && box.right > 0 && box.left < innerWidth && box.top < innerHeight;

/** The panel stands already. False: nothing was pressed, so it comes as before. */
export function comesOut(panel: HTMLElement): boolean {
  if (!pixel() || still() || older()) return false;
  const from = opener(), a = from?.getBoundingClientRect(), b = panel.getBoundingClientRect();
  if (!from || !a || !seen(a) || !b.width) return false;
  pressed = undefined; openers.push({ classes: [...panel.classList], button: from });
  held(panel, GROW.map(() => ({ opacity: 0 })), { channel: 'way', beat: STEP });
  plate(GROW.map(part => between(a, b, part, unit())), () => settle(panel));
  return true;
}
/** `ghost` is the copy of a panel that has closed. */
export function goesIn(ghost: HTMLElement, gone: () => void): boolean {
  const last = openers.map(({ classes }) => classes.every(name => ghost.classList.contains(name))).lastIndexOf(true), to = last < 0 ? undefined : openers.splice(last)[0].button;
  if (!pixel() || still() || older()) return false;
  const a = to?.isConnected ? to.getBoundingClientRect() : undefined, b = ghost.getBoundingClientRect();
  if (!a || !seen(a) || !b.width) return false;
  ghost.style.visibility = 'hidden';
  plate(SHRINK.map(part => between(a, b, part, unit())), gone);
  return true;
}

/** A question stands at once (kd-confirm). Learn, Daily and New game have their own window (door.ts, meet.ts). */
const PANEL = 'dialog.kd-dialog:not(.kd-confirm, .new-game-panel, .kd-gauntlet-scrim, .shell-dialog-ghost, :has(.setup-figures))';
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  document.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>('button, a[href], summary');
    if (button) pressed = { button, at: performance.now() };
  }, true);
  new MutationObserver(records => {
    for (const { target } of records) if ((target as HTMLDialogElement).open && (target as Element).matches(PANEL)) comesOut(target as HTMLElement);
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
}
