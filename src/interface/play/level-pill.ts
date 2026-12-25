import { choiceGroup } from '../ui/kit.js';
import { LEVELS } from './new-game';
import type { Level } from './saved';
import { text } from './texts';
import { onFrame, pulse, reducedMotion, sound, Spring, tween, type Effect } from './fx';
import { notch } from './fx/slides';
import { pixel, whole } from '../motion/play';
import { POSE } from '../motion/times';

export function levelPill(value: Level, describe: (value: Level) => string, onChange: (value: Level) => void): HTMLElement {
  const pill = choiceGroup('Difficulty', LEVELS.map(level => ({ value: level, label: text[level] })), value);
  pill.classList.add('level-pill');
  const track = pill.querySelector<HTMLElement>('.kd-segments')!;
  const controls = [...track.querySelectorAll<HTMLButtonElement>('button')];
  const thumb = document.createElement('span'); thumb.className = 'level-thumb'; thumb.setAttribute('aria-hidden', 'true');
  const line = document.createElement('p'); line.className = 'level-line'; line.setAttribute('aria-live', 'polite');
  // The longest line has its room at once: at large text it takes two lines, and a choice must not move the rest.
  const room = document.createElement('div'); room.className = 'level-room'; room.dataset.longest = LEVELS.map(describe).reduce((a, b) => b.length > a.length ? b : a); room.append(line);
  track.prepend(thumb); pill.append(room);

  let current = LEVELS.indexOf(value), glide: Effect | undefined, note: Effect | undefined;
  // `left`/`width`: the track box, read once on pointerdown. `last`: the latest sample, for the release velocity.
  let drag: { id: number; x: number; stop: number; active: boolean; left: number; width: number; last: { t: number; x: number }; v: number } | null = null;
  const spring = new Spring(current, 620, 34);
  const show = (level: Level) => { pill.dataset.level = String(LEVELS.indexOf(level) + 1); line.textContent = describe(level); };
  const move = (at: number) => {
    const x = Math.max(0, Math.min(LEVELS.length - 1, at)); // the channel ends here
    pill.dataset.under = String(Math.round(x) + 1);
    thumb.style.transform = pixel() ? `translateX(${whole(x * thumb.offsetWidth)}px)` : `translateX(${x * 100}%)`;
    thumb.style.setProperty('--pill-warmth', `${Math.min(100, Math.max(0, x - 1) * 100)}%`);
  };
  const rest = () => { spring.snap(current); delete pill.dataset.under; thumb.style.removeProperty('transform'); thumb.style.removeProperty('--pill-warmth'); };
  const settle = () => {
    glide?.cancel();
    if (pixel() && !reducedMotion()) {
      // Two drawn places on the way, then home. The first is there at once, so the plate never shows at the end first.
      const start = spring.x, way = [.5, .85], place = (i: number) => { spring.snap(start + (current - start) * way[i]); move(spring.x); };
      let age = 0; place(0);
      glide = onFrame(dt => { const beat = Math.floor((age += dt) / POSE); if (!pill.isConnected || beat >= way.length) return false; place(beat); }, rest);
      return;
    }
    spring.to = current;
    glide = onFrame(dt => {
      if (!pill.isConnected) return false;
      move(spring.step(dt));
      if (spring.still) return false;
    }, rest);
  };
  show(value);
  pill.addEventListener('kd-change', event => {
    const next = (event as CustomEvent<{ value: Level }>).detail.value, stop = LEVELS.indexOf(next);
    if (current === stop) { settle(); return; }
    current = stop;
    note?.cancel();
    show(next); onChange(next); settle();
    sound('clink', { volume: .34, pitch: .96 - stop * .05 }); pulse('tick');
    if (reducedMotion() || pixel()) return;
    line.style.opacity = '0';
    note = tween(160, k => {
      line.style.opacity = String(k);
      line.style.transform = `translateY(${5 * (1 - k)}px)`;
    }, { done: () => { line.style.removeProperty('opacity'); line.style.removeProperty('transform'); } });
  });

  track.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    if (controls[0].offsetTop !== controls[controls.length - 1].offsetTop) return;
    const box = track.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, stop: current, active: false, left: box.left, width: box.width || 1, last: { t: event.timeStamp, x: event.clientX }, v: 0 };
  });
  track.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.x) < 6) return;
      track.setPointerCapture(event.pointerId); drag.active = true; glide?.cancel();
    }
    const position = 3 * (event.clientX - drag.left) / drag.width - .5;
    const x = Math.max(0, Math.min(2, position)), stop = Math.round(x);
    // Velocity in stops per second, smoothed; the release spring starts with it.
    const dt = event.timeStamp - drag.last.t;
    if (dt > 0) {
      const sample = Math.max(-6, Math.min(6, (3 * (event.clientX - drag.last.x) / drag.width) / dt * 1000));
      drag.v = drag.v * .3 + .7 * sample;
    }
    drag.last = { t: event.timeStamp, x: event.clientX };
    if (stop !== drag.stop) { drag.stop = stop; sound('tick', { volume: .3, pitch: .95 }); pulse('tick'); }
    // The thumb follows the finger, and each place holds it a little.
    spring.snap(notch(x));
    move(spring.x);
  });
  track.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const { active, stop, last, v } = drag; drag = null;
    // A stale last sample (a pause before release) means no fling.
    // The seed is capped; at an end stop an outward fling mostly dies against the wall.
    if (active) {
      const fresh = event.timeStamp - last.t < 80 ? Math.max(-3, Math.min(3, v)) : 0;
      const outward = (stop === 0 && fresh < 0) || (stop === LEVELS.length - 1 && fresh > 0);
      spring.v = outward ? fresh * .2 : fresh;
      controls[stop].focus(); controls[stop].click();
    }
  });
  for (const type of ['pointercancel', 'lostpointercapture', 'pointerleave']) track.addEventListener(type, event => {
    // Touch transfers implicit capture from the pressed label to the track.
    if (type === 'lostpointercapture' && event.target !== track) return;
    if (drag?.id !== (event as PointerEvent).pointerId || type === 'pointerleave' && drag.active) return;
    drag = null; settle();
  });
  return pill;
}
