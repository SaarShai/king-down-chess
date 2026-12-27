import { reducedMotion } from '../fx';

export const stillDemo = () => reducedMotion() || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One timeout per change of position. Leave enough time for the last capture to land and be read. */
export function repeatDemo(board: HTMLElement, frames: number, show: (index: number) => void, stop: () => void) {
  const start = 720, step = 830, end = Math.max(1300, 3000 - start - (frames - 2) * step);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const view = new IntersectionObserver(entries => { if (!entries.at(-1)?.isIntersecting) stop(); });
  view.observe(board);
  document.addEventListener('visibilitychange', stop);
  motion.addEventListener('change', stop);
  let index = 0;
  let timer = setTimeout(next, start);
  function next() {
    if (!board.isConnected || document.hidden || stillDemo()) { stop(); return; }
    index = (index + 1) % frames;
    show(index);
    timer = setTimeout(next, index === 0 ? start : index === frames - 1 ? end : step);
  }
  return () => {
    clearTimeout(timer);
    view.disconnect();
    document.removeEventListener('visibilitychange', stop);
    motion.removeEventListener('change', stop);
  };
}
