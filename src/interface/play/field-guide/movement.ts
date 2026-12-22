import type guide from 'virtual:field-guide';
import { reducedMotion } from '../fx';

type Frame = typeof guide.entries[number]['demos'][number]['frames'][number];

/** Both recorded and practice actions use the same window and piece paths. */
export function demonstrate(board: HTMLElement, before: Frame, after: Pick<Frame, 'lastAction' | 'origin'>, icons: Record<string, { image: string }>) {
  const move = after.lastAction;
  if (reducedMotion() || before.origin !== after.origin || before.transition !== 'play' || !move) return;
  const cell = (s: string) => board.querySelector<HTMLElement>('[data-square="' + s + '"]');
  const piece = (s: string) => cell(s)?.querySelector('img');
  const center = (s: string) => {
    const rect = cell(s)?.getBoundingClientRect();
    return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };
  const ghost = (s: string) => {
    const tile = cell(s), id = before.cells.find(c => c.square === s)?.icon;
    if (!tile || !id) return;
    const copy = new Image(); copy.alt = ''; copy.src = icons[id].image; copy.className = 'fg-ghost';
    tile.append(copy);
    return copy;
  };
  const ease = 'cubic-bezier(.28,.75,.21,1)';
  const { from, to, role, captures } = move;
  const run = (el: HTMLElement | undefined | null, path: string[], duration: number, delay = 0) => {
    if (!el) return;
    const base = center(el.parentElement!.dataset.square!), points = path.map(center);
    if (!base || points.some(p => !p)) { if (el.classList.contains('fg-ghost')) el.remove(); return; }
    const frames = points.map((p, i) => ({
      transform: 'translate(' + (p!.x - base.x) + 'px,' + (p!.y - base.y) + 'px)',
      opacity: i === points.length - 1 && move.selfRemove ? 0 : 1, easing: ease, zIndex: 4,
    }));
    const motion = el.animate(frames, { duration, delay, fill: 'backwards' });
    if (el.classList.contains('fg-ghost')) motion.onfinish = () => el.remove();
  };
  const duration = role === 'chain' ? 310 * captures.length : 420;
  if (role === 'shoot') {
    const arrow = document.createElement('i'); arrow.className = 'fg-shot';
    cell(from)?.append(arrow);
    if (arrow.isConnected) {
      run(arrow, [from, ...captures], duration);
      setTimeout(() => arrow.remove(), duration);
    }
  } else if (role === 'mark' || role === 'drop' || role === 'restore') {
    const target = role === 'mark' ? board.querySelectorAll('.fg-seal') : [piece(to)];
    for (const mark of target) mark?.animate([{ opacity: 0, transform: 'scale(.65)' }, { transform: 'scale(1.12)', offset: .68 }, { transform: 'scale(1)' }], { duration: 340 });
  } else if (role !== 'pass') {
    const path = role === 'chain' ? [from, ...captures] : [from, to];
    run(move.selfRemove ? ghost(from) : piece(to), path, duration);
    if (role === 'swap') run(piece(from), [to, from], duration);
    if (move.pushTo) run(piece(move.pushTo), [move.aim, move.pushTo], 320, 95);
  }
  captures.forEach((square, i) => {
    const victim = ghost(square);
    if (victim) victim.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.6)' }], {
      duration: 180, delay: (i + 1) * duration / captures.length - 120, fill: 'backwards',
    }).onfinish = () => victim.remove();
  });
}
