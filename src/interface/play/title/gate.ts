import { door } from '../../motion/door';
import { pixel } from '../../motion/play';

/** Let the sunset travel to the top of the board. The live grid never moves or waits. */
export function openGate(home: HTMLElement, game: HTMLElement, duration: number) {
  window.scrollTo(0, 0);
  const scene = home.querySelector<HTMLElement>('.title-valley');
  const board = game.querySelector('.play-board');
  if (document.hidden || home.hasAttribute('data-skip-gate')) { home.remove(); return; }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) duration = 0;
  const events = new AbortController(), options = { capture: true, signal: events.signal };
  function clear() {
    events.abort();
    clearTimeout(timer);
    home.remove();
  }
  const timer = window.setTimeout(clear, 5600);
  window.addEventListener('pointerdown', clear, options);
  window.addEventListener('keydown', clear, options);
  game.addEventListener('click', clear, options);
  window.addEventListener('resize', clear, options);
  document.addEventListener('visibilitychange', clear, options);
  if (duration && pixel()) { home.inert = true; home.setAttribute('aria-hidden', 'true'); void door(home, home.querySelector('.play-gold'), true).then(clear); return; }
  if (!duration || !scene || !board) { clear(); return; }
  home.inert = true;
  home.setAttribute('aria-hidden', 'true');
  home.setAttribute('data-parting', '');
  const from = scene.getBoundingClientRect(), to = board.getBoundingClientRect();
  const x = to.left + to.width * .72 - (from.left + from.width / 2);
  const y = to.top - (from.top + from.height * .625);
  scene.style.transformOrigin = '50% 62.5%';
  scene.animate([{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) scale(2.1)` }],
    { duration, easing: 'cubic-bezier(.5,.08,.26,1)', fill: 'forwards' });
  const fade = home.animate([{ opacity: 1 }, { opacity: .96, offset: .17 }, { opacity: 0 }],
    { duration, easing: 'ease-in-out', fill: 'forwards' });
  void fade.finished.then(clear, clear);
}
