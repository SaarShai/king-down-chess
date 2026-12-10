import { choiceGroup } from '../ui/kit.js';
import { LEVELS } from './new-game';
import type { Level } from './saved';
import { text } from './texts';
import { at, burst, edgeLight, ease, later, onFrame, pulse, reducedMotion, sound, Spring, tween, type Effect } from './fx';

export function levelPill(value: Level, describe: (value: Level) => string, onChange: (value: Level) => void): HTMLElement {
  const pill = choiceGroup('Bot difficulty', LEVELS.map(level => ({ value: level, label: text[level] })), value);
  pill.classList.add('level-pill');
  const track = pill.querySelector<HTMLElement>('.kd-segments')!;
  const controls = [...track.querySelectorAll<HTMLButtonElement>('button')];
  const thumb = document.createElement('span'); thumb.className = 'level-thumb'; thumb.setAttribute('aria-hidden', 'true');
  const line = document.createElement('p'); line.className = 'level-line'; line.setAttribute('aria-live', 'polite');
  track.prepend(thumb); pill.append(line);

  let current = LEVELS.indexOf(value), glide: Effect | undefined, cue: Effect | undefined, sheen: Effect | undefined;
  let note: Effect | undefined, sparks: Effect | undefined, edge: Effect | undefined;
  // `left`/`width`: the track box, read once on pointerdown. `last`: the latest sample, for the release velocity.
  let drag: { id: number; x: number; stop: number; active: boolean; left: number; width: number; last: { t: number; x: number }; v: number } | null = null;
  const spring = new Spring(current, 340, 17);
  const show = (level: Level) => { pill.dataset.level = String(LEVELS.indexOf(level) + 1); line.textContent = describe(level); };
  const move = (x: number, stretch = 0) => {
    thumb.style.transform = `translateX(${x * 100}%) scaleX(${1 + stretch})`;
    thumb.style.setProperty('--pill-warmth', `${Math.min(100, Math.max(0, x - 1) * 100)}%`);
  };
  const clearSheen = () => thumb.style.removeProperty('--pill-sheen');
  const rest = () => { spring.snap(current); thumb.style.removeProperty('transform'); thumb.style.removeProperty('--pill-warmth'); };
  const settle = () => {
    glide?.cancel();
    spring.to = current;
    glide = onFrame(dt => {
      if (!pill.isConnected) return false;
      move(spring.step(dt), Math.min(.045, Math.abs(spring.v) * .004));
      if (spring.still) return false;
    }, rest);
  };
  show(value);
  pill.addEventListener('kd-change', event => {
    const next = (event as CustomEvent<{ value: Level }>).detail.value, stop = LEVELS.indexOf(next);
    if (current === stop) { settle(); return; }
    current = stop;
    cue?.cancel(); sheen?.cancel(); note?.cancel(); edge?.cancel(); sparks?.cancel(); clearSheen();
    show(next); onChange(next); settle();
    sound(stop === 0 ? 'tick' : stop === 1 ? 'clink' : 'fire');
    pulse(stop === 0 ? 'tick' : stop === 1 ? 'light' : 'heavy');
    if (reducedMotion()) return;
    line.style.opacity = '0';
    note = tween(160, k => {
      line.style.opacity = String(k);
      line.style.transform = `translateY(${5 * (1 - k)}px)`;
    }, { done: () => { line.style.removeProperty('opacity'); line.style.removeProperty('transform'); } });
    cue = later(130, () => {
      if (!pill.isConnected || reducedMotion()) return;
      sheen = tween(340, k => thumb.style.setProperty('--pill-sheen', `${-30 + k * 160}%`), { curve: ease.io3, done: clearSheen });
      if (stop === 2) {
        edge = edgeLight(track, { ms: 600, width: 2 });
        sparks = burst('sparks', at(thumb, .5, 0), { ms: 900, count: 10, rise: 70 });
      }
    });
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
    if (stop !== drag.stop) { drag.stop = stop; sound('tick'); pulse('tick'); }
    // The thumb is the finger: 1:1, no magnet toward a stop. Past an end it stretches a little.
    spring.snap(x);
    move(x, reducedMotion() ? 0 : -Math.min(.045, Math.abs(position - x) * .09));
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
