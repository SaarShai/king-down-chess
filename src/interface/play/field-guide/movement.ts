import type guide from 'virtual:field-guide';
import { pieceArt } from '../piece-art';
import { stillDemo } from './playback';

type Frame = typeof guide.entries[number]['demos'][number]['frames'][number];

/** Both recorded and practice actions use the same window and piece paths. */
export function demonstrate(board: HTMLElement, before: Frame, after: Pick<Frame, 'lastAction' | 'origin'>, icons: Record<string, { image: string }>, demo = false) {
  const move = after.lastAction;
  if (stillDemo() || before.origin !== after.origin || before.transition !== 'play' || !move) return;
  const cell = (s: string) => board.querySelector<HTMLElement>('[data-square="' + s + '"]');
  const piece = (s: string) => cell(s)?.querySelector('img');
  const center = (s: string) => {
    const rect = cell(s)?.getBoundingClientRect();
    return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };
  const ghost = (s: string) => {
    const tile = cell(s), id = before.cells.find(c => c.square === s)?.icon;
    if (!tile || !id) return;
    const copy = new Image(); copy.alt = ''; copy.src = pieceArt(icons[id].image.slice('/ui/pieces/'.length, -'.webp'.length)); copy.className = 'fg-ghost';
    tile.append(copy);
    return copy;
  };
  const ease = demo ? 'cubic-bezier(.4,.03,.45,1)' : 'cubic-bezier(.28,.75,.21,1)';
  const { from, to, role, captures } = move;
  const run = (el: HTMLElement | undefined | null, path: string[], duration: number, delay = 0) => {
    if (!el) return;
    const base = center(el.parentElement!.dataset.square!), points = path.map(center);
    const temporary = el.matches('.fg-ghost, .fg-shot, .fg-trail');
    if (!base || points.some(p => !p)) { if (temporary) el.remove(); return; }
    const frames = points.map((p, i) => ({
      transform: 'translate(' + (p!.x - base.x) + 'px,' + (p!.y - base.y) + 'px)',
      opacity: i === points.length - 1 && move.selfRemove ? 0 : 1, easing: ease, zIndex: 4,
    }));
    const motion = el.animate(frames, { duration, delay, fill: 'backwards' });
    if (temporary) motion.onfinish = () => el.remove();
  };
  const duration = role === 'chain' ? (demo ? 385 : 310) * captures.length : demo ? 680 : 420;
  function projectile(target: string, cls: string) {
    const start = center(from), end = center(target);
    if (!start || !end) return;
    const shot = document.createElement('i');
    shot.className = cls;
    shot.style.setProperty('--aim', Math.atan2(end.y - start.y, end.x - start.x) + 'rad');
    cell(from)!.append(shot);
    run(shot, [from, target], duration);
  }
  if (move.pushes) {
    for (const push of move.pushes) run(piece(push.to), [push.from, push.to], duration);
  } else if (role === 'shoot') {
    const archer = before.cells.find(c => c.square === from)?.piece?.type === 'A';
    projectile(captures[0], archer ? 'fg-shot fg-arrow' : 'fg-shot');
  } else if (role === 'mark' || role === 'drop' || role === 'restore') {
    const target = role === 'mark' ? board.querySelectorAll('.fg-seal') : [piece(to)];
    for (const mark of target) mark?.animate([{ opacity: 0, transform: 'scale(.65)' }, { transform: 'scale(1.12)', offset: .68 }, { transform: 'scale(1)' }], { duration: demo ? 500 : 340 });
  } else if (role !== 'pass') {
    const path = role === 'chain' ? [from, ...captures] : [from, to];
    run(move.selfRemove ? ghost(from) : piece(to), path, duration);
    if (role === 'swap') run(piece(from), [to, from], duration);
    if (move.pushTo) run(piece(move.pushTo), [move.aim, move.pushTo], duration * .76, duration * .24);
    if ((move.source === 'Burn' || move.source === 'FireStarter') && cell(to)) {
      projectile(to, 'fg-trail');
      const flame = document.createElement('i'); flame.className = 'fg-flame'; cell(to)!.append(flame);
      flame.animate([
        { opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1.1)', offset: .42 },
        { opacity: 0, transform: 'translateY(-27%) scale(.78)' },
      ], { duration: 500, delay: duration - 175, fill: 'backwards' }).onfinish = () => flame.remove();
    }
  }
  captures.forEach((square, i) => {
    const victim = ghost(square);
    if (victim) victim.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.6)' }], {
      duration: 180, delay: (i + 1) * duration / captures.length - 120, fill: 'backwards',
    }).onfinish = () => victim.remove();
  });
}
