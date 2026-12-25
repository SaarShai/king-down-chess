/**
 * You win: the crown leaves the beaten rival's head, falls past the board and lands on the plate that says so. Then Rematch
 * jumps once: that is where to go now. The fall of the king on the board is older and stays as it is; this starts after it.
 */
import { onTouch, pixel, poses, second, settle, still, unit, type Pose } from './play';
import { POSE, STEP, TIMES } from './times';

/** The crown in art pixels, as `.motion-crown` draws it (parts/crown-small). */
const WIDE = 35, HIGH = 21;

/** Whole art pixels above (-) the place of rest, one for each pose: a hop on the spot, the fall, and a bounce. `room` is what the hop has over it. */
export function crownPath(x: number, y: number, count: number, room = 9): Pose[] {
  const hop = [-3, -5, -4].map(up => Math.max(up, -room)), bounce = [-7, -5, -2, 0], fall = Math.max(3, count - hop.length - bounce.length);
  const top = hop.at(-1)!;
  return [...hop.map(up => ({ x, y: y + up })),
    ...Array.from({ length: fall }, (_, i) => { const k = (i + 1) / fall; return { x: Math.round(x * (1 - k)), y: Math.round((y + top) * (1 - k ** 1.5)) }; }),
    ...bounce.map(up => ({ x: 0, y: up }))];
}
/** The same way in half beats: it shines on the head while the buttons land, and only then it jumps. The eye can follow it from the head to the plate. */
export function crownFlight(x: number, y: number, room = 9): Pose[] {
  const hop = [0, 0, 0, 2, -3, -3, -5, -5, -4].map(up => Math.max(up, -room)), top = hop.at(-1)!, FLY = 14;
  return [...hop.map(up => ({ x, y: y + up })),
    ...Array.from({ length: FLY }, (_, i) => { const k = (i + 1) / FLY; return { x: Math.round(x * (1 - k ** .8)) + 0, y: Math.round((y + top) * (1 - k ** 1.7)) + 0 }; }),
    ...[-7, -9, -7, -4, 0, -2, -2, 0].map(up => ({ x: 0, y: up }))];
}
/** A drawn star that flashes once on whole art pixels: here the crown leaves, here it lies now. */
export function glint(left: number, top: number, delay = 0): void {
  const u = unit(), star = document.createElement('i');
  star.className = 'motion-glint'; star.setAttribute('aria-hidden', 'true'); star.style.left = `${left - 10 * u}px`; star.style.top = `${top - 10 * u}px`;
  document.body.append(star);
  const forget = onTouch(() => settle(star));
  poses(star, [{ cut: [7, 7, 7, 7], seen: true }, { seen: true }, { cut: [4, 4, 4, 4], seen: true }], { delay, rest: true, done: () => { forget(); star.remove(); } });
}
/** A phone has no room over the plate: the crown drops behind it, as into a slot. It stood 3 pixels behind the edge. */
export const intoSlot = (path: readonly Pose[]): Pose[] => [...path.map(pose => ({ ...pose, cut: [0, 0, Math.max(0, 3 + pose.y!), 0] as Pose['cut'] })),
  ...[7, 14].map(y => ({ x: 0, y, cut: [0, 0, 3 + y, 0] as Pose['cut'] }))];

export function crownDown(card: HTMLElement, bust: HTMLElement | null, next: HTMLElement | null): void {
  if (!pixel() || still()) return;
  const jump = () => { if (next?.isConnected) poses(next, [{ y: -3 }, { y: 1 }]); };
  const from = bust?.getBoundingClientRect(), u = unit(), high = HIGH * u, head = from && from.left + from.width / 2 - WIDE * u / 2;
  if (!from?.width || head === undefined) { jump(); return; }
  // It stands on the head at once: the bust under it is bare already.
  const crown = document.createElement('i'), put = (left: number, top: number) => { crown.style.left = `${left}px`; crown.style.top = `${top}px`; };
  crown.className = 'motion-crown'; crown.setAttribute('aria-hidden', 'true'); put(head, from.top);
  document.body.append(crown);
  // Two sparks follow it, as they follow a captured piece to the king.
  const now = !second(), sparks = now ? [0, 1, 2].map(() => { const spark = document.createElement('i'); spark.className = 'motion-spark motion-trail'; spark.setAttribute('aria-hidden', 'true'); document.body.append(spark); return spark; }) : [];
  if (now) glint(head + 30 * u, from.top + 6 * u);
  // The two kings of the plate are set after the card: look one frame later. Until then the plate shows no crown.
  card.dataset.uncrowned = '';
  const gone = () => { crown.remove(); for (const spark of sparks) { settle(spark); spark.remove(); } delete card.dataset.uncrowned; jump(); };
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const stage = card.querySelector<HTMLElement>('.kd-paper-diorama'), box = stage?.getBoundingClientRect(), plate = card.querySelector('h3')?.getBoundingClientRect();
    if (!card.isConnected || !(box?.width || plate?.width)) { gone(); return; }
    let left: number, top: number;
    if (stage && box?.width) {
      const mark = getComputedStyle(stage, '::before');
      left = box.left + parseFloat(mark.left); top = box.bottom - parseFloat(mark.bottom) - high;
    } else { left = plate!.left + Math.round((plate!.width / 2 - WIDE * u / 2) / u) * u; top = plate!.top - high + 3 * u; }
    put(left, top);
    const far = [Math.round((head - left) / u), Math.round((from.top - top) / u)] as const, room = Math.max(0, Math.floor(from.top / u) - 1), beat = now ? STEP : POSE;
    const path = now ? crownFlight(...far, room) : crownPath(...far, TIMES.crown.pixel / POSE, room);
    const forget = onTouch(() => settle(crown));
    const title = card.querySelector('h3'), stays = !!box?.width || !!title && !['none', 'normal'].includes(getComputedStyle(title, '::after').content);
    if (stays && title && !box?.width) poses(title, [{ y: 2 }, { y: 1 }], { channel: 'weight', by: 'translate', delay: (path.length - (now ? 8 : 4)) * beat, rest: true });
    sparks.forEach((spark, i) => {
      spark.style.left = `${left + [15, 7, 26][i] * u}px`; spark.style.top = `${top + 8 * u}px`; spark.style.width = spark.style.height = `${(5 - i) * u}px`;
      poses(spark, path.map((_, at) => { const { x = 0, y = 0 } = path[Math.max(0, at - 1 - i)], flies = at > 9 + i && at < path.length - 7 + i; return { x, y: y - 3 * i, cut: flies ? [-1, -1, -1, -1] : [0, 9, 9, 0] }; }), { beat });
    });
    if (now && stays) glint(left + 29 * u, top + 6 * u, (path.length - 4) * beat);
    poses(crown, stays ? path : intoSlot(path), { beat, done: () => { forget(); gone(); } });
  }));
}
