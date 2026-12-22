import type { Checker } from '../../move-text';
import { pulse, reducedMotion, sound } from '../play/fx';
import { followCheck, layer, type Animate } from './camera';
import { fallScene, impact, shower, strike } from './fall';
import { settle, trophy, type Monarchs } from './crest';
import { prepareSwell } from './swell';
import cameraStyles from './ending.css?inline';

export { crownResult } from './crest';

interface Mate extends Monarchs {
  screen: HTMLElement;
  board: HTMLElement;
  cells: HTMLElement[];
  square: number;
  threats?: readonly Checker[];
  won: boolean;
  fast: boolean;
  skip(): void;
}

/** The game owns the fall and the result deadline. This layer can leave at any point.
 * Once the card is ready, the last beat plays over it and never delays a game action. */
export function showMate({ screen, board, cells, square, threats = [], king, dark, winner, won, fast, skip }: Mate) {
  const root = layer(screen, 'ending');
  const style = document.createElement('style');
  style.textContent = cameraStyles;
  root.append(style);
  root.setAttribute('aria-hidden', 'true');
  root.dataset.outcome = won ? 'win' : 'loss';
  const scope = new AbortController(), { signal } = scope, start = performance.now();
  const pace = (fast ? .66 : 1) * (won ? 1 : 1.05);
  void prepareSwell(won, signal).catch(() => {});
  const animations: Animation[] = [], timers: number[] = [];
  const animate: Animate = (node, keys, delay, duration, easing = 'linear') => {
    const a = node.animate(keys, { delay: delay * pace, duration: duration * pace, easing, fill: 'both' });
    animations.push(a);
    return a;
  };
  function clear() {
    scope.abort();
    for (const id of timers) clearTimeout(id);
    for (const a of animations) a.cancel();
    root.remove();
    delete screen.dataset.finale;
  }
  let ready = false;
  const dismiss = () => { if (!ready) skip(); clear(); };
  screen.addEventListener('click', e => {
    // A tap on the film never accidentally starts a rematch. Navigation stays available.
    if (!(e.target instanceof Element && (e.target.closest('.play-menu-button, .play-back, dialog') || (root.hasAttribute('data-settling') && e.target.closest('.play-result-actions'))))) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
    dismiss();
  }, { signal, capture: true });
  screen.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
      e.preventDefault(); e.stopImmediatePropagation(); dismiss();
    } else if (e.key === 'Tab') dismiss();
  }, { signal, capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) dismiss(); }, { signal });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { if (e.matches) dismiss(); }, { signal });
  window.addEventListener('resize', dismiss, { signal });
  const after = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, Math.max(0, start + ms * pace - performance.now())));

  screen.dataset.finale = 'play';
  const push = followCheck(root, board, cells, square, threats, animate);
  after(1110, () => push?.cancel());
  fallScene(root, king, dark, animate, start, pace, signal);
  after(strike - 150, () => sound('swordWhoosh', { volume: .62 }));
  after(impact, () => { sound('mateImpact'); sound('clink', { pitch: .86 }); pulse('heavy'); });
  const { prize, jewel, plate } = trophy(root, won, { king, dark, winner });
  const flare = layer(root, 'flare');
  animate(flare, [
    { transform: 'scale(.07)', opacity: 0 }, { transform: 'scale(1.2)', opacity: won ? .96 : .57, offset: .24 },
    { transform: 'scale(1.6)', opacity: 0 },
  ], 3180, 540);
  animate(prize, [{ opacity: 0 }, { opacity: 1 }], 3360, 150);
  after(3370, () => { sound(won ? 'victory' : 'defeat'); pulse(won ? 'success' : 'error'); });
  animate(jewel, [
    { transform: won ? 'scale(1.54)' : 'scale(1.13) translateY(-10%)', opacity: 0 },
    { transform: 'scale(.96)', opacity: 1, offset: .46 },
    { transform: 'scale(1.024)', offset: .68 }, { transform: 'none' },
  ], 3390, won ? 460 : 620, 'ease-out');
  animate(jewel.lastElementChild as HTMLElement, [
    { transform: 'translateX(-90%)', opacity: 0 }, { opacity: .85, offset: .42 },
    { transform: 'translateX(90%)', opacity: 0 },
  ], 3640, 680, 'ease-in-out');
  shower(prize, animate, 3420, 32, won);

  return (land: boolean) => {
    ready = true;
    if (!land || reducedMotion() || document.hidden || !root.isConnected) { clear(); return; }
    after(4380, () => {
      const card = screen.querySelector<HTMLElement>('.play-result[data-crowned]');
      if (!card || reducedMotion()) { clear(); return; }
      screen.dataset.finale = 'land';
      const timer = settle(root, card, plate, 360 * pace, clear);
      if (timer != null) timers.push(timer);
    });
  };
}
