/**
 * You win: the crown leaves the beaten rival's head, falls past the board and lands on the plate that says so. Then Rematch
 * jumps once: that is where to go now. The fall of the king on the board is older and stays as it is; this starts after it.
 */
import { onTouch, pixel, poses, settle, still, unit, type Pose } from './play';
import { POSE, TIMES } from './times';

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
  // The two kings of the plate are set after the card: look one frame later. Until then the plate shows no crown.
  card.dataset.uncrowned = '';
  const gone = () => { crown.remove(); delete card.dataset.uncrowned; jump(); };
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const stage = card.querySelector<HTMLElement>('.kd-paper-diorama'), box = stage?.getBoundingClientRect(), plate = card.querySelector('h3')?.getBoundingClientRect();
    if (!card.isConnected || !(box?.width || plate?.width)) { gone(); return; }
    let left: number, top: number;
    if (stage && box?.width) {
      const mark = getComputedStyle(stage, '::before');
      left = box.left + parseFloat(mark.left); top = box.bottom - parseFloat(mark.bottom) - high;
    } else { left = plate!.left + Math.round((plate!.width / 2 - WIDE * u / 2) / u) * u; top = plate!.top - high + 3 * u; }
    put(left, top);
    const path = crownPath(Math.round((head - left) / u), Math.round((from.top - top) / u), TIMES.crown.pixel / POSE, Math.max(0, Math.floor(from.top / u) - 1));
    const forget = onTouch(() => settle(crown));
    const title = card.querySelector('h3'), stays = !!box?.width || !!title && !['none', 'normal'].includes(getComputedStyle(title, '::after').content);
    if (stays && title && !box?.width) poses(title, [{ y: 2 }, { y: 1 }], { channel: 'weight', by: 'translate', delay: (path.length - 4) * POSE, rest: true });
    poses(crown, stays ? path : intoSlot(path), { done: () => { forget(); gone(); } });
  }));
}
