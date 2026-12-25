/**
 * How anything in the interface moves. Pixel gets drawn poses: each stands for one beat, on whole art pixels, with nothing
 * in between. Paper gets one smooth curve. Both are Web Animations, so the browser runs them off the page's own work,
 * every frame can be drawn alone, and the state of the page is never held back: the end is there from the first frame.
 */
import { CURVE, POSE, STEP, TIMES, type Motion } from './times';

/** The marks on the page: look, motion speed. A page without a document (a unit test) has none. */
const marks = (): DOMStringMap => globalThis.document?.documentElement?.dataset ?? {};
/** The interface wears the pixel skin now (interface/pixel sets this mark). Read when a motion starts: the look can change in a match. */
export const pixel = () => marks().gui === 'pixel';
/** One answer for every motion here: the system setting, Motion speed Off, a hidden page and a page that cannot animate all go to the end at once. */
export const still = () => typeof Element === 'undefined' || !Element.prototype?.animate || marks().motion === 'reduce' || off() || document.hidden;
/** One art pixel in CSS pixels. */
export const unit = () => pixel() && parseFloat(document.documentElement.style.getPropertyValue('--u')) || 2;
/** A length on the art grid. Paper keeps it as it is. */
export const whole = (px: number) => { if (!pixel()) return px; const u = unit(); return Math.round(px / u) * u; };
/** Off for a comparison: the page then moves as it did before this folder. */
export const off = () => marks().moves === 'off';
/** The match screen moves as it did on 24 December, for a comparison. */
export const older = () => marks().moves === 'first';
/** The motions as they were approved on the morning of 25 December, before the repairs and the other screens. For a comparison. */
export const second = () => marks().moves === 'second' || older() || off();
export const fast = () => marks().motion === 'fast';

/** x and y are art pixels away from the place of rest. `cut` hides a part from each side, in art pixels: a wipe. */
export interface Pose { x?: number; y?: number; cut?: [top: number, right: number, bottom: number, left: number]; seen?: boolean }
export interface MoveOptions {
  /** A second motion with another name can run on the same part. */
  channel?: string;
  /** Move the drawn face of a control and leave its touch area at rest. */
  part?: '::before' | '::after';
  /** The property that carries the place. `translate` replaces the resting value, `transform` adds to it. */
  by?: 'transform' | 'translate';
  delay?: number;
  /** The part stands at rest until its delay is over. Without this it waits in its first pose, as a thing that arrives does. */
  rest?: boolean;
  /** How long each pose stands. STEP for a long way across the screen; POSE for all else. */
  beat?: number;
  /** `arrived` is false when a touch ended it on its way: what would follow then does not start. */
  done?: (arrived?: boolean) => void;
}
interface Live { animation: Animation; end(arrived?: boolean): void }
const lives = new Map<Element, Map<string, Live>>();

function run(target: Element, frames: Keyframe[], timing: KeyframeAnimationOptions, { channel = 'move', part, done }: MoveOptions): Animation | undefined {
  const name = channel + (part ?? '');
  let own = lives.get(target);
  own?.get(name)?.end(true);
  if (!own) lives.set(target, own = new Map());
  own = lives.get(target) ?? own; lives.set(target, own);
  let animation: Animation;
  try { animation = target.animate(frames, { ...timing, ...(part && { pseudoElement: part }) }); } catch { done?.(); return; }
  let ended = false;
  const end = (arrived = false) => {
    if (ended) return;
    ended = true; animation.cancel();
    if (own.get(name)?.end === end) { own.delete(name); if (!own.size) lives.delete(target); }
    done?.(arrived);
  };
  own.set(name, { animation, end });
  animation.onfinish = () => end(true); animation.oncancel = () => end();
  return animation;
}

/** Pixel: show each pose for one beat, then rest. Fast speed leaves out poses; it never makes one shorter. */
export function poses(target: Element, list: readonly Pose[], options: MoveOptions = {}): Animation | undefined {
  const shown = fast() && list.length > 1 ? list.filter((_, i) => (list.length - i) % 2 === 1) : list;
  if (still() || !shown.length) { options.done?.(); return; }
  const u = unit(), by = options.by ?? 'transform', beat = options.beat ?? POSE, px = (n = 0) => `${n * u}px`;
  const draw = ({ x, y, cut, seen }: Pose): Keyframe => ({
    [by]: by === 'transform' ? `translate(${px(x)}, ${px(y)})` : `${px(x)} ${px(y)}`,
    ...(cut && { clipPath: `inset(${cut.map(px).join(' ')})` }),
    ...(seen && { visibility: 'visible', opacity: 1 }),
  });
  const n = shown.length;
  // Each pose is its own pair of equal frames, so nothing is ever drawn between two poses.
  const frames = shown.flatMap((pose, i) => [{ ...draw(pose), offset: i / n }, { ...draw(pose), offset: (i + 1) / n }]);
  return run(target, frames, { duration: n * beat, delay: options.delay, fill: options.delay && !options.rest ? 'backwards' : 'none', composite: by === 'transform' && !shown[0].cut ? 'add' : 'replace' }, options);
}

/** Any property in held frames: nothing is drawn between two of them. For what a Pose cannot say (a length, a mask, a path). */
export function held(target: Element, frames: readonly Keyframe[], options: MoveOptions = {}): Animation | undefined {
  const shown = fast() && frames.length > 1 ? frames.filter((_, i) => (frames.length - i) % 2 === 1) : frames, n = shown.length;
  if (still() || !n) { options.done?.(); return; }
  return run(target, shown.flatMap((frame, i) => [{ ...frame, offset: i / n }, { ...frame, offset: (i + 1) / n }]),
    { duration: n * (options.beat ?? POSE), delay: options.delay, fill: options.delay ? 'backwards' : 'none' }, options);
}

/** Paper: one curve from the table. */
export function glide(target: Element, name: Motion, frames: Keyframe[], options: MoveOptions = {}): Animation | undefined {
  if (still()) { options.done?.(); return; }
  const { paper, curve } = TIMES[name];
  return run(target, frames, { duration: paper * (fast() ? .5 : 1), delay: options.delay, easing: CURVE[curve], fill: options.delay ? 'backwards' : 'none' }, options);
}

/** A wrong move: the paper with the reason takes one knock. */
export function knock(paper: Element | null): void { if (paper && pixel() && !second()) poses(paper, [{ y: 2 }, { y: 2 }, { x: -1, y: -1 }, { x: 1 }], { beat: STEP }); }
/** The panel of a question comes up under the picture, and goes down again when it has its answer. */
export function asks(panel: Element, comes: boolean): void {
  if (!pixel() || second()) return;
  held(panel, (comes ? [30, 14, 4, -2, -2, 1] : [-2, 8, 26, 56]).map(y => ({ opacity: 1, translate: `0 ${y * unit()}px` })), { beat: STEP });
}

/** End the motion of one part, or of every part, at its last state. */
export function settle(target?: Element): void {
  for (const own of target ? [lives.get(target)] : [...lives.values()]) for (const live of [...own?.values() ?? []]) live.end();
}
/** The same for everything that moves on one screen. */
export function settleIn(screen: Element): void {
  for (const [target, own] of [...lives]) if (screen.contains(target)) for (const live of [...own.values()]) live.end();
}
/** For tests and for the rest check: how many motions run now. */
export const running = () => [...lives.values()].reduce((n, own) => n + own.size, 0);

/** Run once on the next touch or key, before anything else hears it. Returns a function that takes the wait away. */
export function onTouch(run: () => void): () => void {
  const lifetime = new AbortController(), options = { capture: true, signal: lifetime.signal };
  const once = () => { lifetime.abort(); run(); };
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(type, once, options);
  document.addEventListener('visibilitychange', once, options);
  window.addEventListener('resize', once, options);
  return () => lifetime.abort();
}
