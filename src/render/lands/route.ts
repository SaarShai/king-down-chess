import type { Dot } from './signs';

export type RouteInk = 'edge' | 'shade' | 'own' | 'light';
type Run = (x: number, y: number, w: number, h: number, ink: RouteInk) => void;
type Preview = { gaps: readonly Dot[]; margin: number };

/** A spear point, a narrow shaft and split feathers. Work in dots from the top left,
 * sampling across a strip along the projected line. Long straight runs cost one rectangle.
 * A quiet preview ends before the target and has no feathers. */
export function drawRoute([x, y]: Dot, [endX, endY]: Dot, run: Run, preview?: Preview) {
  const dx = endX - x, dy = endY - y, length = Math.hypot(dx, dy);
  if (length < 5) return;
  const ux = dx / length, uy = dy / length, vertical = Math.abs(dy) > Math.abs(dx);
  const head = Math.min(preview ? 9 : 16, Math.round(length * .46));
  const tail = preview ? 0 : Math.min(11, Math.floor(length * .3));
  const radius = preview ? 1 : 2;
  // Omit a whole dash when it crosses another target. Clipping it at the diamond
  // would leave stray dots. Measure the gaps back from the tip along this shaft.
  const gaps = preview?.gaps
    .filter(([a, b]) => Math.abs((a - endX) * uy - (b - endY) * ux) < preview.margin)
    .map(([a, b]) => (endX - a) * ux + (endY - b) * uy);
  const inkAt = (along: number, across: number): RouteInk | undefined => {
    const side = Math.abs(across), tip = Math.round(length) - along;
    if (along < 0 || tip < 0) return;
    // The two faces meet at the ridge. Keep the light on the upper left on either journey.
    const lit = ux >= uy ? across < 0 : across > 0;
    if (tip < head && tip <= head * .7 + side * .6) {
      const edge = Math.floor(tip * .63);
      if (side > edge) return;
      if (side === edge || tip + 1 > head * .7 + side * .6) return 'edge';
      return !side || lit && side === edge - 1 ? 'light' : lit ? 'own' : 'shade';
    }
    if (along < tail) {
      const edge = Math.min(Math.floor(tail * .55), radius + tail - along);
      if (side > edge || along + side < edge - 1) return;
      if (side === edge || along + side === edge - 1) return 'edge';
      if (side > radius) return lit ? 'own' : 'shade';
    }
    if (side > radius) return;
    if (preview && tip >= head) {
      const phase = (tip - head) % 10;
      if (phase >= 6 || gaps?.some(gap => Math.abs(gap - (tip - phase + 2.5)) < preview.margin + 2.5)) return;
    }
    if (side === radius) return 'edge';
    return !side ? 'own' : lit ? 'light' : 'shade';
  };

  // Sweep the short axis. Adjacent columns (or rows) with the same ink form one run.
  const major = vertical ? dy : dx, minor = vertical ? dx : dy;
  const start = vertical ? y : x, centre = vertical ? x : y;
  const span = Math.ceil(head * .63 * Math.SQRT2) + 2;
  const first = Math.floor(Math.min(start, start + major)) - span, last = Math.ceil(Math.max(start, start + major)) + span;
  const previous = new Map<number, { start: number; end: number; ink: RouteInk }>();
  const finish = (at: number, a: number, b: number, ink: RouteInk) => {
    if (vertical) run(at, a, 1, b - a + 1, ink);
    else run(a, at, b - a + 1, 1, ink);
  };
  for (let i = first; i <= last; i++) {
    const mid = Math.round(centre + (i - start) * minor / major);
    for (let j = mid - span; j <= mid + span; j++) {
      const u = (vertical ? j : i) - x, v = (vertical ? i : j) - y;
      const ink = inkAt(Math.round(u * ux + v * uy), Math.round(v * ux - u * uy));
      if (!ink) continue;
      const old = previous.get(j);
      if (old && old.ink === ink && old.end === i - 1) old.end = i;
      else {
        if (old) finish(j, old.start, old.end, old.ink);
        previous.set(j, { start: i, end: i, ink });
      }
    }
  }
  previous.forEach(({ start, end, ink }, at) => finish(at, start, end, ink));
}
