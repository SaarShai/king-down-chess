/**
 * You win: the crown leaves the beaten rival's head, falls past the board and lands on the plate that says so. Then Rematch
 * jumps once: that is where to go now. The fall of the king on the board is older and stays as it is; this starts after it.
 */
import { onTouch, pixel, poses, settle, still, unit, type Pose } from './play';
import { POSE, TIMES } from './times';

/** Whole art pixels above (-) the place of rest, one for each pose: a hop on the spot, the fall, and two small bounces. */
export function crownPath(x: number, y: number, count: number): Pose[] {
  const hop = [-3, -5, -4], bounce = [-7, -9, -5, 0, -2, 0], fall = Math.max(3, count - hop.length - bounce.length);
  const top = hop.at(-1)!;
  return [...hop.map(up => ({ x, y: y + up })),
    ...Array.from({ length: fall }, (_, i) => { const k = (i + 1) / fall; return { x: Math.round(x * (1 - k)), y: Math.round((y + top) * (1 - k * k)) }; }),
    ...bounce.map(up => ({ x: 0, y: up }))];
}

export function crownDown(card: HTMLElement, bust: HTMLElement | null, next: HTMLElement | null): void {
  if (!pixel() || still()) return;
  const jump = () => { if (next?.isConnected) poses(next, [{ y: -3 }, { y: 1 }]); };
  // The two kings of the plate are set after the card: look one frame later. Until then the plate shows no crown.
  card.dataset.uncrowned = '';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const stage = card.querySelector<HTMLElement>('.kd-paper-diorama'), mark = stage && getComputedStyle(stage, '::before'), u = unit();
    const from = bust?.getBoundingClientRect(), box = stage?.getBoundingClientRect();
    const image = mark?.backgroundImage;
    if (!card.isConnected || !from?.width || !box?.width || !mark || !image || image === 'none') { delete card.dataset.uncrowned; jump(); return; }
    const width = parseFloat(mark.width), height = parseFloat(mark.height), left = box.left + parseFloat(mark.left), top = box.bottom - parseFloat(mark.bottom) - height;
    const crown = document.createElement('i');
    crown.className = 'motion-crown'; crown.setAttribute('aria-hidden', 'true');
    Object.assign(crown.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, backgroundImage: image });
    document.body.append(crown);
    const path = crownPath(Math.round((from.left + from.width / 2 - left - width / 2) / u), Math.round((from.top - top) / u), TIMES.crown.pixel / POSE);
    const forget = onTouch(() => settle(crown));
    poses(crown, path, { done: () => { forget(); crown.remove(); delete card.dataset.uncrowned; jump(); } });
  }));
}
