import type { PulseKind, SoundName, SoundOptions } from './index';
import { bindSlides } from './slides';
import { pixel, poses } from '../../motion/play';

// One press for every control. A key goes straight down at the touch, stays down under the finger, comes up when the
// finger slides off and goes down again when it returns. This file only says what is down (data-press); the travel and
// the shadows are CSS (oak/menus.css, --press), so motion never holds the tap back.
const controls = '.kd-button, .kd-nav a, .kd-segment, .kd-choice, .kd-switch, .kd-game-row, .kd-resource, .list-row, .menu-preferences summary, ' +
  '.home-card, .home-game-row, .speed-label, .crown-print, .all-games, .table-secondary, .fg-top button, .fg-play';
const quiet = '.play-card, .card'; // cards lift instead (motion.ts, trackCard)
const rows = '.home-card, .home-game-row, .kd-nav a, .kd-choice, .kd-game-row, .list-row, .kd-resource, .king-choice, .panel-card'; // long lists: a finger that starts a scroll makes no sound
const ROOM = 14, SHORTEST = 70;
let bound = false;

type Player = (name: SoundName, options?: SoundOptions) => void;
/** The same recording is never exactly the same twice, as with a real thing. */
const alike = (pitch: number) => pitch * (.97 + Math.random() * .06);

export function bindControls(play: Player, pulse: (kind: PulseKind) => void): void {
  if (bound) return;
  bound = true;
  const sound = (name: SoundName, volume: number, pitch: number) => play(name, { volume, pitch: alike(pitch) });
  let press: { element: HTMLElement; id: number; since: number; box: DOMRect } | undefined;
  const find = (target: EventTarget | null): HTMLElement | null => {
    const el = target instanceof Element ? target.closest<HTMLElement>(controls) : null;
    return el?.matches(`:disabled, [aria-disabled="true"], ${quiet}`) ? null : el;
  };
  const isMain = (el: HTMLElement) => el.dataset.kind === 'main' || el.matches('.play-gold');
  const isSlide = (el: HTMLElement) => el.matches('.kd-segment, .kd-switch');
  const down = (el: HTMLElement) => { el.dataset.press = ''; };
  const up = (el: HTMLElement, since: number) => {
    // A quick tap still shows the whole way down.
    const left = SHORTEST - (performance.now() - since);
    const lift = () => {
      if (press?.element === el && press.since !== since || !('press' in el.dataset)) return;
      delete el.dataset.press;
      if (pixel()) poses(el, [{ y: -1 }], { channel: 'press' }); // a drawn key comes up one pixel too far, then rests
    };
    if (left > 0) setTimeout(lift, left); else lift();
  };
  const strike = (el: HTMLElement) => {
    if (el.matches(rows)) return;
    if (isMain(el)) { sound('press', .75, .86); pulse('light'); }
    else if (isSlide(el)) sound('press', .2, 1.5);
    else { sound('press', .4, 1.25); pulse('tick'); }
  };
  const end = (id: number, chosen: boolean) => {
    if (press?.id !== id) return;
    const { element, since } = press, inside = 'press' in element.dataset;
    press = undefined;
    up(element, since);
    if (chosen && inside && !isSlide(element) && !element.matches(rows)) sound('tick', isMain(element) ? .2 : .11, isMain(element) ? .8 : 1.25);
  };

  const on = <K extends 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'click'>(type: K, run: (event: DocumentEventMap[K]) => void) =>
    document.addEventListener(type, run as EventListener, { capture: true, passive: true });
  on('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const element = find(event.target);
    if (!element) return;
    if (press) end(press.id, false);
    press = { element, id: event.pointerId, since: performance.now(), box: element.getBoundingClientRect() };
    down(element); strike(element);
  });
  on('pointermove', event => {
    if (press?.id !== event.pointerId) return;
    const { element, box } = press, x = event.clientX, y = event.clientY;
    const inside = x > box.left - ROOM && x < box.right + ROOM && y > box.top - ROOM && y < box.bottom + ROOM;
    if (inside === 'press' in element.dataset) return;
    if (inside) { down(element); strike(element); } else delete element.dataset.press;
  });
  on('pointerup', event => end(event.pointerId, true));
  on('pointercancel', event => end(event.pointerId, false));
  on('click', event => {
    const element = find(event.target);
    if (!element) return;
    if (element.matches(rows) && !element.hasAttribute('aria-current')) { sound('tick', .51, 1); pulse('tick'); }
    // Enter or Space, not a click made by code.
    if (event.detail === 0 && event.isTrusted) { down(element); strike(element); up(element, performance.now()); }
  });
  bindSlides(sound, pulse);
}
