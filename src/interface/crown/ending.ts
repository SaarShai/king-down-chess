import type { Checker } from '../../move-text';
import { pulse, reducedMotion, sound } from '../play/fx';
import { followCheck, layer, type Animate } from './camera';
import { bounce, endingPace, impact, shower, strike } from './beats';
import { settle, trophy, type Monarchs } from './crest';
import { salute } from './check';
import { prepareSwell } from './swell';
import './ending.css';

export { crownResult } from './crest';

let seenMate = false;

/** On a board without a film, a tap beside the board ends the short hold too. */
export function skipHold(screen: HTMLElement, show: () => void) {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  screen.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('dialog, .play-menu-button, .play-back')) return;
    event.preventDefault(); event.stopImmediatePropagation(); show();
    // A skipped seal must not stamp again or run its follow-up light.
    const seal = screen.querySelector<HTMLElement>('.play-result-seal');
    if (seal) {
      seal.style.animation = 'none';
      seal.getAnimations().forEach(effect => effect.cancel());
    }
  }, { capture: true, signal: stop.signal });
  return { cancel, finish: show };
}

interface Mate extends Monarchs {
  screen: HTMLElement;
  board: HTMLElement;
  cells: HTMLElement[];
  square: number;
  army: number[];
  threats?: readonly Checker[];
  won: boolean;
  plain: boolean;
  fast: boolean;
  skip(): void;
}

/** The game owns the fall and the result deadline. This layer can leave at any point.
 * Once the card is ready, the last beat plays over it and never delays a game action. */
export function showMate({ screen, board, cells, square, army, threats = [], king, dark, winner, won, plain, fast, skip }: Mate) {
  const root = layer(screen, 'ending');
  root.setAttribute('aria-hidden', 'true');
  root.dataset.outcome = won ? 'win' : 'loss';
  const scope = new AbortController(), { signal } = scope, start = performance.now();
  const pace = endingPace(won, fast, seenMate);
  seenMate = true;
  void prepareSwell(won, signal).catch(() => {});
  const animations: Animation[] = [], timers: number[] = [];
  const animate: Animate = (node, keys, delay, duration, easing = 'linear') => {
    const a = node.animate(keys, { delay: start + delay * pace - performance.now(), duration: duration * pace, easing, fill: 'both' });
    animations.push(a);
    return a;
  };
  function clear() {
    if (signal.aborted) return;
    scope.abort();
    for (const id of timers) clearTimeout(id);
    for (const a of animations) a.cancel();
    root.remove();
    delete screen.dataset.finale;
  }
  let ready = false;
  const dismiss = () => { if (!signal.aborted && !ready) skip(); clear(); };
  screen.addEventListener('click', e => {
    // Only visible controls receive taps. A tap on the film cannot start a rematch.
    const target = e.target instanceof Element ? e.target : null;
    const landing = root.hasAttribute('data-settling');
    const menuVisible = performance.now() - start < 700 * pace || landing;
    if (!(target?.closest('dialog') || (menuVisible && target?.closest('.play-menu-button, .play-back')) || (landing && target?.closest('.play-result-actions')))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (ready) screen.querySelector<HTMLButtonElement>('.play-result-actions button')?.focus({ preventScroll: true });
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
  window.addEventListener('pagehide', dismiss, { signal });
  window.addEventListener('popstate', dismiss, { signal });
  const after = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => {
    if (root.isConnected) fn(); else clear();
  }, Math.max(0, start + ms * pace - performance.now())));

  screen.dataset.finale = 'play';
  // Let the move and its marks paint before measuring the camera path.
  after(20, () => {
    const push = followCheck(root, board, cells, square, threats, animate);
    after(1110, () => push?.cancel());
  });
  // The camera is available offline. Only start the cut if a king can appear on time.
  void import('./fall').then(({ fallScene }) => {
    if (!signal.aborted) after(115, () => fallScene(root, king, dark, plain, animate, start, pace, signal));
  }).catch(dismiss);
  after(670, () => { if (!root.querySelector('.crown-focus[data-painted], .crown-portrait[data-ready]')) dismiss(); });
  after(1150, () => { if (!root.querySelector('.crown-focus[data-painted] .crown-diadem[data-ready]')) dismiss(); });
  after(strike - 150, () => sound('swordWhoosh', { volume: .62 }));
  after(impact, () => { sound('mateImpact'); pulse('heavy'); });
  after(bounce, () => sound('clink', { pitch: .86 }));
  after(3370, () => { sound(won ? 'victory' : 'defeat'); pulse(won ? 'success' : 'error'); });
  let award: HTMLElement | undefined;
  after(2530, () => {
    const { prize, jewel, plate } = trophy(won, { king, dark, winner });
    award = plate;
    const flare = layer(null, 'flare');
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
    if (army.length) salute(root, cells, army, square, animate);
    root.append(prize, flare);
  });

  after(4380, () => {
    // Puzzles supply their own controls and have no result card to land on.
    if (!ready) { dismiss(); return; }
    const card = screen.querySelector<HTMLElement>('.play-result[data-crowned]');
    if (!card || !award || reducedMotion()) { clear(); return; }
    screen.dataset.finale = 'land';
    const timer = settle(root, card, award, 360 * pace, clear, signal);
    if (timer != null) timers.push(timer);
  });
  return (land: boolean) => {
    ready = true;
    if (!land || reducedMotion() || document.hidden || !root.isConnected) clear();
  };
}
