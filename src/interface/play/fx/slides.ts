import { onFrame, reducedMotion } from './clock';
import { Spring } from './curves';
import type { Effect, PulseKind, SoundName } from './index';
import { POSE } from '../../motion/times';
import { pixel, poses, unit, whole } from '../../motion/play';

/** The plates that are on their way. */
const moving = new Set<Effect>();
/** All plates stand in their places now: the page changes its look and has another motion. */
export const seatPlates = () => { for (const run of [...moving]) run.finish(); moving.clear(); };

type Sound = (name: SoundName, volume: number, pitch: number) => void;

/** Each place holds the bolt a little: it lags as it leaves and jumps in as it arrives. */
export const notch = (x: number) => { const place = Math.round(x), off = x - place; return place + Math.sign(off) * (Math.abs(off) * 2) ** 1.7 / 2; };

/** A choice in a row is a brass bolt in a channel, and a switch is a stud in a slot: both follow the finger.
    Every choice still goes through the control's own click, so keyboard, reader and code see one path. */
export function bindSlides(sound: Sound, pulse: (kind: PulseKind) => void): void {
  type Bolt = { track: HTMLElement; places: HTMLElement[]; node: HTMLElement; spring: Spring; run?: Effect };
  const bolts = new WeakMap<HTMLElement, Bolt>();
  const places = (track: HTMLElement) => [...track.querySelectorAll<HTMLElement>('[role="radio"]')];
  const chosen = (all: HTMLElement[]) => all.findIndex(place => place.getAttribute('aria-checked') === 'true');
  const draw = ({ places, node, spring }: Bolt) => {
    const x = Math.max(0, Math.min(places.length - 1, spring.x)), low = Math.max(0, Math.min(places.length - 2, Math.floor(x))), part = x - low;
    const a = places[low], b = places[low + 1], mix = (from: number, to: number) => from + (to - from) * part;
    node.style.width = `${whole(mix(a.offsetWidth, b.offsetWidth))}px`;
    node.style.transform = `translateX(${whole(mix(a.offsetLeft, b.offsetLeft))}px)`;
    const near = Math.round(x);
    places.forEach((place, i) => place.toggleAttribute('data-under', i === near));
  };
  const clear = (bolt: Bolt) => {
    if (bolt.run) { moving.delete(bolt.run); bolt.run.cancel(); }
    bolt.node.remove(); delete bolt.track.dataset.sliding;
    bolt.places.forEach(place => place.removeAttribute('data-under')); bolts.delete(bolt.track);
  };
  /** The bolt exists only while it moves; at rest the chosen place is brass by itself. */
  const lift = (track: HTMLElement, at: number): Bolt | undefined => {
    const live = bolts.get(track);
    if (live) { live.run?.cancel(); live.run = undefined; return live; }
    const all = places(track);
    if (all.length < 2 || all.some(place => place.offsetTop !== all[0].offsetTop)) return;
    const node = document.createElement('span'); node.className = 'kd-bolt'; node.setAttribute('aria-hidden', 'true');
    Object.assign(node.style, { top: `${all[0].offsetTop}px`, height: `${all[0].offsetHeight}px` });
    const bolt: Bolt = { track, places: all, node, spring: new Spring(at, 620, 34) };
    track.append(node); track.dataset.sliding = ''; bolts.set(track, bolt); draw(bolt);
    return bolt;
  };
  const seat = (bolt: Bolt) => {
    bolt.spring.to = chosen(bolt.places);
    // Pixel: the plate is in two places on its way, then home. Paper: the approved spring.
    const start = bolt.spring.x, places = [.55, .9]; let age = -1;
    bolt.run = onFrame(dt => {
      if (!bolt.track.isConnected) return false;
      if (pixel()) {
        const beat = age < 0 ? (age = 0) : Math.floor((age += dt) / POSE);
        if (beat >= places.length) return false;
        bolt.spring.x = start + (bolt.spring.to - start) * places[beat]; draw(bolt);
        return;
      }
      bolt.spring.step(dt); draw(bolt);
      if (bolt.spring.still) return false;
    }, () => clear(bolt));
    moving.add(bolt.run);
  };

  document.addEventListener('kd-change', event => {
    const group = event.target as HTMLElement, detail = (event as CustomEvent<{ previous?: number; checked?: boolean }>).detail;
    if (group.matches('.kd-switch') && pixel()) {
      const knob = group.querySelector<HTMLElement>('.kd-switch-knob'), slot = knob?.parentElement;
      if (knob && slot) { const way = Math.round((slot.clientWidth - knob.offsetWidth) / unit()) * (detail.checked ? -1 : 1); poses(knob, [{ x: Math.round(way * .55) }, { x: Math.round(way * .15) }]); }
    }
    if (group.matches('.kd-switch')) { sound('tick', detail.checked ? .62 : .5, detail.checked ? 1.12 : .78); pulse('tick'); return; }
    const track = group.querySelector<HTMLElement>('.kd-segments:not(:has(> .level-thumb))');
    if (!track || detail.previous === undefined) return;
    if (chosen(places(track)) !== detail.previous) { sound('clink', .34, .92); pulse('tick'); }
    if (reducedMotion()) return;
    const bolt = lift(track, detail.previous);
    if (bolt) seat(bolt);
  });

  let drag: { id: number; x: number; from: number; at: number; bolt?: Bolt; track?: HTMLElement; places: HTMLElement[]; knob?: { row: HTMLElement; node: HTMLElement; travel: number; at: number } } | undefined;
  let swallow = 0;
  document.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    drag = undefined;
    const row = event.target.closest<HTMLElement>('.kd-switch:not(:disabled, [aria-disabled="true"])');
    if (row) {
      const node = row.querySelector<HTMLElement>('.kd-switch-knob')!, slot = node.parentElement!.getBoundingClientRect(), box = node.getBoundingClientRect();
      const on = row.getAttribute('aria-checked') === 'true', gap = Math.max(0, on ? slot.right - box.right : box.left - slot.left);
      drag = { id: event.pointerId, x: event.clientX, from: +on, at: +on, places: [], knob: { row, node, travel: slot.width - box.width - gap * 2, at: +on } };
      return;
    }
    const track = event.target.closest<HTMLElement>('.kd-segments:not(:has(> .level-thumb))');
    const all = track ? places(track) : [];
    if (track && all.length > 1 && !all.some(place => place.offsetTop !== all[0].offsetTop || place.matches(':disabled, [aria-disabled="true"]')))
      drag = { id: event.pointerId, x: event.clientX, from: bolts.get(track)?.spring.x ?? chosen(all), at: chosen(all), track, places: all };
  }, { capture: true, passive: true });

  document.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (drag.knob) {
      const { row, node, travel } = drag.knob;
      if (!node.style.transform) { if (Math.abs(dx) < 4) return; row.setPointerCapture(drag.id); node.style.transition = 'none'; }
      const x = drag.knob.at = Math.max(0, Math.min(1, drag.from + dx / travel));
      node.style.transform = `translateX(${whole(x * travel)}px)`;
      return;
    }
    const { track, places } = drag;
    if (!track) return;
    if (!drag.bolt) {
      if (Math.abs(dx) < 6) return;
      drag.bolt = lift(track, drag.from);
      if (!drag.bolt) { drag = undefined; return; }
      track.setPointerCapture(drag.id);
    }
    const x = notch(Math.max(0, Math.min(places.length - 1, drag.from + dx / (track.clientWidth / places.length)))), at = Math.round(x);
    if (at !== drag.at) { drag.at = at; sound('tick', .3, .95); pulse('tick'); }
    drag.bolt.spring.snap(x); draw(drag.bolt);
  }, { capture: true, passive: true });

  const end = (event: PointerEvent, kept: boolean) => {
    if (drag?.id !== event.pointerId) return;
    const { bolt, knob, at, places } = drag; drag = undefined;
    if (knob?.node.style.transform) {
      const { row, node } = knob, on = row.getAttribute('aria-checked') === 'true';
      node.style.removeProperty('transition'); node.getBoundingClientRect(); node.style.removeProperty('transform');
      // The finger has done the work of the tap: the browser's own click must not turn it back.
      swallow = event.timeStamp;
      if (kept && knob.at > .5 !== on) row.click();
    } else if (bolt) {
      if (kept && at !== chosen(places)) { places[at].focus({ preventScroll: true }); places[at].click(); }
      else if (reducedMotion()) clear(bolt); else seat(bolt);
      if (reducedMotion()) clear(bolt);
    }
  };
  document.addEventListener('pointerup', event => end(event, true), { capture: true });
  document.addEventListener('pointercancel', event => end(event, false), { capture: true });
  document.addEventListener('click', event => {
    if (!swallow || !event.isTrusted || event.detail === 0) return;
    const late = event.timeStamp - swallow; swallow = 0;
    if (late < 60 && (event.target as Element).closest('.kd-switch')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, { capture: true });
}
