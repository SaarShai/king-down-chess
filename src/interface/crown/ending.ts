import type { Checker } from '../../move-text';
import { pulse, reducedMotion, sound } from '../play/fx';
import { followCheck, layer, type Animate } from './camera';
import { fallScene, impact, shower, strike } from './fall';
import { settle, trophy, type Monarchs } from './crest';
import { prepareSwell } from './swell';
import './ending.css';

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
  root.setAttribute('aria-hidden', 'true');
  root.dataset.outcome = won ? 'win' : 'loss';
  const scope = new AbortController(), { signal } = scope, start = performance.now();
  const pace = (fast ? .66 : 1) * (won ? 1 : 1.05);
  void prepareSwell(won, signal).catch(() => {});
  const animations: Animation[] = [], timers: number[] = [];
  const animate: Animate = (node, keys, delay, duration, easing = 'linear') => {
    const a = node.animate(keys, { delay: start + delay * pace - performance.now(), duration: duration * pace, easing, fill: 'both' });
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
  // Prepare one shot at a time so the first tap can paint immediately.
  after(190, () => fallScene(root, king, dark, animate, start, pace, signal));
  after(strike - 150, () => sound('swordWhoosh', { volume: .62 }));
  after(impact, () => { sound('mateImpact'); sound('clink', { pitch: .86 }); pulse('heavy'); });
  after(3370, () => { sound(won ? 'victory' : 'defeat'); pulse(won ? 'success' : 'error'); });
  let award: HTMLElement | undefined;
  after(2530, () => {
    const { prize, jewel, plate } = trophy(root, won, { king, dark, winner });
    award = plate;
    const flare = layer(root, 'flare');
    animate(flare, [
      { transform: 'scale(.07)', opacity: 0 }, { transform: 'scale(1.2)', opacity: won ? .96 : .57, offset: .24 },
      { transform: 'scale(1.6)', opacity: 0 },
    ], 3180, 540);
    animate(prize, [{ opacity: 0 }, { opacity: 1 }], 3360, 150);
    animate(jewel, [
      { transform: won ? 'scale(1.54)' : 'scale(1.13) translateY(-10%)', opacity: 0 },
      { transform: 'scale(.96)', opacity: 1, offset: .46 },
      { transform: 'scale(1.024)', offset: .68 }, { transform: 'none' },
    ], 3390, won ? 460 : 620, 'ease-out');
    if (won) {
      const letters = jewel.querySelector<HTMLElement>('span')!;
      const polish = animate(letters, [
        { filter: 'hue-rotate(158deg) saturate(1.6) brightness(1)' },
        { filter: 'hue-rotate(158deg) saturate(1.6) brightness(1)', offset: .35 },
        { filter: 'hue-rotate(158deg) saturate(0) brightness(1.16)', offset: .57 },
        { filter: 'hue-rotate(0deg) saturate(0) brightness(1.16)', offset: .61 },
        { filter: 'hue-rotate(0deg) saturate(1) brightness(1)' },
      ], 3440, 510);
      polish.onfinish = () => polish.cancel();
    }
    animate(jewel.lastElementChild as HTMLElement, [
      { transform: 'translateX(-90%)', opacity: 0 }, { opacity: .85, offset: .42 },
      { transform: 'translateX(90%)', opacity: 0 },
    ], 3640, 680, 'ease-in-out');
    shower(prize, animate, 3420, 24, won);
  });

  return (land: boolean) => {
    ready = true;
    if (!land || reducedMotion() || document.hidden || !root.isConnected) { clear(); return; }
    after(4380, () => {
      const card = screen.querySelector<HTMLElement>('.play-result[data-crowned]');
      if (!card || !award || reducedMotion()) { clear(); return; }
      screen.dataset.finale = 'land';
      const timer = settle(root, card, award, 360 * pace, clear);
      if (timer != null) timers.push(timer);
    });
  };
}
