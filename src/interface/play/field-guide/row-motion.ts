import { stillDemo } from './playback';

export type RowKind = 'card' | 'king' | 'piece' | 'rule';

/** A stop names the first whole item. Leave half a neighbour at each end of the trip.
 * Between the ends share the spare space, so both directions show part of an item. */
export function rowLayout(phone: boolean, kind: RowKind, count: number) {
  const [left, top, width, height] = phone ? [29, 216, 526, 100] : [76, 113, 566, 95];
  const visible = Math.min(count, kind === 'rule' ? 4 : kind === 'card' ? 3 : 5);
  const last = count - visible;
  const pitch = !last ? 2 * Math.floor(width / visible / 2) : kind === 'card' ? phone ? 146 : 156 : phone ? 90 : 96;
  const spare = width - visible * pitch;
  const stops = Array.from({ length: last + 1 }, (_, i) => {
    const preview = pitch / 2 + (phone && kind === 'card' ? 3 : 0);
    const pad = !last ? spare / 2 : i === 0 ? spare - preview : i === last ? preview : spare / 2;
    return i * pitch - pad;
  });
  const nearest = (x: number) => stops.reduce((best, at, i) => Math.abs(x - at) < Math.abs(x - stops[best]) ? i : best, 0);
  const reveal = (i: number, start: number) => Math.max(0, i - visible + 1, Math.min(i, start, last));
  return { left, top, width, height, pitch, stops, nearest, reveal };
}

type Layout = ReturnType<typeof rowLayout>;

/** One coordinate in Guide dots controls the painting and its real buttons.
 * The drag is direct. Only release extrapolates velocity and settles on a stop. */
export function moveRow(box: HTMLElement, layout: Layout, start: number, paint: (x: number) => void) {
  const { stops, pitch, width, nearest, reveal } = layout, low = stops[0], high = stops.at(-1)!;
  let x = stops[start], frame = 0, wheel = 0, wheelStart = start, suppress = false;
  let drag: { id: number; origin: number; scale: number; down: number; last: number; time: number; speed: number } | undefined;
  const scale = () => width / box.getBoundingClientRect().width;
  const place = (at: number) => { x = at; paint(Math.round(x)); };
  const interrupt = () => {
    cancelAnimationFrame(frame); clearTimeout(wheel);
    frame = wheel = 0;
  };
  const settle = (index: number, speed = 0) => {
    interrupt();
    if (!box.isConnected) return;
    const target = stops[index], distance = x - target;
    if (Math.abs(distance) < .5 || stillDemo()) { place(target); return; }
    // Critically damped spring. Limit speed into an end stop to a small overshoot.
    const began = performance.now(), rate = .023;
    const velocity = Math.sign(speed) * Math.min(Math.abs(speed), (Math.abs(distance) + 16) * rate);
    const tick = (now: number) => {
      if (!box.isConnected) return;
      const t = Math.max(0, now - began);
      const gap = (distance + (velocity + rate * distance) * t) * Math.exp(-rate * t);
      if (Math.abs(gap) < .5 || t > 480) { frame = 0; place(target); return; }
      place(target + gap);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  const show = (index: number) => {
    if (drag) return;
    const next = reveal(index, nearest(x));
    if (x !== stops[next]) { interrupt(); place(stops[next]); }
  };
  box.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    // A wheel can reach the end before its quiet period expires. The last item is already tappable.
    suppress = !!frame || !!wheel && Math.abs(x - stops[nearest(x)]) > .5;
    interrupt();
    drag = { id: event.pointerId, origin: x, scale: scale(), down: event.clientX, last: event.clientX, time: event.timeStamp, speed: 0 };
    // Keep taps on their button, even if the pointer leaves the picture while dragging.
    (event.target as Element).setPointerCapture(event.pointerId);
  }, true);
  box.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const delta = drag.down - event.clientX;
    if (!suppress && Math.abs(delta) < 5) return;
    suppress = true;
    const elapsed = event.timeStamp - drag.time;
    if (elapsed > 0) {
      const speed = (drag.last - event.clientX) * drag.scale / elapsed;
      drag.speed = elapsed > 80 ? speed : .35 * drag.speed + .65 * speed;
      drag.time = event.timeStamp; drag.last = event.clientX;
    }
    const at = drag.origin + delta * drag.scale, edge = Math.max(low, Math.min(at, high));
    place(edge + 24 * Math.tanh((at - edge) / 120));
  });
  const release = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    const speed = event.type !== 'pointerup' || event.timeStamp - drag.time > 80 || stillDemo() ? 0 : drag.speed;
    drag = undefined;
    if (suppress) settle(nearest(x + Math.max(-4 * pitch, Math.min(4 * pitch, speed * 145))), speed);
  };
  box.addEventListener('pointerup', release);
  box.addEventListener('pointercancel', release);
  box.addEventListener('lostpointercapture', release);
  box.addEventListener('click', event => {
    if (suppress && event.detail) { event.preventDefault(); event.stopPropagation(); }
    suppress = false;
  }, true);
  box.addEventListener('wheel', event => {
    if (drag || event.ctrlKey || event.metaKey) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    if (!wheel) wheelStart = nearest(x);
    interrupt();
    const units = event.deltaMode === 1 ? pitch / 3 : event.deltaMode === 2 ? width : scale();
    place(Math.max(low, Math.min(high, x + delta * units)));
    wheel = window.setTimeout(() => {
      const closest = nearest(x), travel = x - stops[wheelStart];
      // A single wheel notch can be shorter than half a card on a large monitor.
      const one = closest === wheelStart && Math.abs(travel) >= Math.min(32 * scale(), pitch / 3);
      settle(one ? wheelStart + Math.sign(travel) : closest);
    }, 105);
  }, { passive: false });
  return { show, stop: () => nearest(x) };
}
