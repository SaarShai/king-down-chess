import type { Checker } from '../../move-text';
import { later, pulse, reducedMotion } from '../play/fx';
import { followCheck, layer, type Animate } from './camera';
import { endingPace, impact, shower, title } from './beats';
import { trophy, type Monarchs } from './crest';
import { salute } from './check';
import { prepareSwell } from './swell';
import './ending.css';

export { crownResult, quietResult } from './crest';

let seenMate = false;

/** Give the score, the board and the controls separate frames under the close-up.
 * All three cues use the game clock, so a skip can cancel them together. */
export function behindPortrait(score: () => void, kneel: () => void, show: () => void) {
  return [later(200, score), later(275, kneel), later(360, show)];
}

export function afterLayout(element: HTMLElement, action: () => void) {
  requestAnimationFrame(() => { if (element.isConnected) action(); });
}

/** Loading the optional lesson also applies its styles. Wait until the
 * film has left the page. A press can always start the download sooner. */
export function afterFall(screen: HTMLElement, offer: HTMLElement, load: () => void) {
  const observer = new MutationObserver(() => {
    if (screen.dataset.finale) return;
    observer.disconnect();
    if (offer.isConnected) load();
  });
  observer.observe(screen, { attributes: true, attributeFilter: ['data-finale'] });
}

/** The board already has the staged check. Load the styles and scene code
 * in the idle time before confirmation. Never advance a clock or show a result. */
export function prepareMate(stillMated: () => boolean) {
  const prepare = () => {
    if (document.hidden || reducedMotion() || !stillMated()) return;
    void Promise.all([import('./fall'), import('./court'), import('./preview')]).catch(() => {});
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(prepare, { timeout: 240 });
  else setTimeout(prepare, 64);
}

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
}

/** The game owns the fall and the result deadline. This layer can leave at any point.
 * Once the card is ready, the last beat plays over it and never delays a game action. */
export function showMate(scene: Mate & { skip(): void }) {
  return film(scene, scene.skip);
}

type Review = {
  kneel(): void;
  land(plate: HTMLElement, animate: Animate): void;
  done(reason: 'landed' | 'skipped' | 'unavailable'): void;
};
export function replayMate(scene: Mate, review: Review) {
  const finish = film(scene, undefined, review);
  return () => finish(false);
}

function film({ screen, board, cells, square, army, threats = [], king, dark, winner, won, plain, fast }: Mate, skip?: () => void, review?: Review) {
  const root = layer(null, 'ending');
  root.setAttribute('aria-hidden', 'true');
  root.dataset.outcome = won ? 'win' : 'loss';
  const scope = new AbortController(), { signal } = scope, start = performance.now();
  // An explicit replay gets the full cut at the player's speed. It does
  // not consume the first live ending of a visit to an old game.
  const pace = endingPace(won, fast, !review && seenMate);
  if (!review) seenMate = true;
  void prepareSwell(won, signal).catch(() => {});
  const animations: Animation[] = [], timers: number[] = [];
  const animate: Animate = (node, keys, delay, duration, easing = 'linear') => {
    const a = node.animate(keys, { delay: start + delay * pace - performance.now(), duration: duration * pace, easing, fill: 'both' });
    animations.push(a);
    return a;
  };
  function clear(landed = false, missingArt = false) {
    if (signal.aborted) return;
    screen.removeEventListener('click', tap, { capture: true });
    screen.removeEventListener('keydown', key, { capture: true });
    scope.abort(landed ? 'landed' : 'skipped');
    for (const id of timers) clearTimeout(id);
    for (const a of animations) a.cancel();
    root.remove();
    delete screen.dataset.finale;
    review?.done(missingArt ? 'unavailable' : landed ? 'landed' : 'skipped');
  }
  let ready = false;
  const dismiss = () => { if (!signal.aborted && !ready) skip?.(); clear(); };
  const unavailable = () => review ? clear(false, true) : dismiss();
  function tap(e: MouseEvent) {
    // Only visible controls receive taps. A tap on the film cannot start a rematch. The film lets taps through
    // (pointer-events: none), so the target alone does not prove the Menu is in view: the painted fall scene
    // (fall.ts, 706 to 3336 ms) covers it. Before and after that scene a tap on the Menu (or Back) opens it.
    const target = e.target instanceof Element ? e.target : null;
    const landing = root.hasAttribute('data-settling'), elapsed = performance.now() - start;
    const menuVisible = elapsed < 700 * pace || elapsed >= 3336 * pace || landing;
    if (!(target?.closest('dialog') || (menuVisible && target?.closest('.play-menu-button, .play-back')) || (landing && target?.closest('.play-result-actions')))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (ready) screen.querySelector<HTMLButtonElement>('.play-result-actions button')?.focus({ preventScroll: true });
    }
    dismiss();
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
      e.preventDefault(); e.stopImmediatePropagation(); dismiss();
    } else if (e.key === 'Tab') dismiss();
  }
  if (!review) {
    screen.addEventListener('click', tap, { capture: true, once: true });
    screen.addEventListener('keydown', key, { capture: true });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) dismiss(); }, { signal });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { if (e.matches) dismiss(); }, { signal });
  window.addEventListener('resize', dismiss, { signal });
  window.addEventListener('pagehide', dismiss, { signal });
  window.addEventListener('popstate', dismiss, { signal });
  let mounted = false;
  const mount = () => {
    if (mounted || signal.aborted || !screen.isConnected) return;
    mounted = true;
    const push = followCheck(screen, root, board, cells, square, threats, animate);
    screen.dataset.finale = 'play';
    screen.append(root);
    after(1110, () => push?.cancel());
  };
  const after = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => {
    mount();
    if (root.isConnected) fn(); else clear();
  }, Math.max(0, start + ms * pace - performance.now())));

  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(mount);
  else mount();
  // The camera is available offline. Only start the cut if a king can appear on time.
  let award: HTMLElement | undefined;
  void import('./fall').then(({ fallScene, fallScore, returnLight, settle }) => {
    if (signal.aborted) return;
    after(115, () => fallScene(root, king, dark, plain, animate, start, pace, signal, after));
    after(2980, () => returnLight(root, won, animate));
    fallScore(won, pace, signal, after);
    if (review) {
      // Return to the timeline without landing on, or counting up, the score again.
      after(1040, review.kneel);
      animate(root, [{ opacity: 1 }, { opacity: 0 }], 4100, 380, 'ease-in');
      after(4480, () => clear(true));
      return;
    }
    after(4100, () => {
      // Puzzles supply their own controls and have no result card to land on.
      if (!ready) { dismiss(); return; }
      const card = screen.querySelector<HTMLElement>('.play-result[data-crowned]');
      if (!card || !award || reducedMotion()) { clear(); return; }
      screen.dataset.finale = 'land';
      const timer = settle(root, card, award, 640 * pace, () => clear(true), signal);
      if (timer != null) timers.push(timer);
    });
  }).catch(unavailable);
  after(670, () => { if (!root.querySelector('.crown-focus[data-painted], .crown-portrait[data-ready]')) unavailable(); });
  after(1150, () => { if (!root.querySelector('.crown-focus[data-painted] .crown-diadem[data-ready]')) unavailable(); });
  after(impact, () => pulse('heavy'));
  after(title, () => pulse(won ? 'success' : 'error'));
  after(2530, () => {
    const { prize, jewel, plate } = trophy(won, { king, dark, winner });
    award = plate;
    if (review) review.land(plate, animate);
    animate(prize, [{ opacity: 0 }, { opacity: 1 }], 3240, 105);
    animate(jewel, [
      { transform: won ? 'scale(1.38)' : 'scale(1.13) translateY(-10%)', opacity: 0, easing: 'ease-out' },
      { opacity: 1, offset: .21 },
      { transform: 'scale(.96)', opacity: 1, offset: .45, easing: 'ease-out' },
      { transform: 'scale(1.024)', offset: .66 }, { transform: 'none' },
    ], 3285, won ? 452 : 596);
    if (won) {
      const letters = jewel.querySelector<HTMLElement>('span')!;
      const polish = animate(letters, [
        { filter: 'hue-rotate(158deg) saturate(1.6) brightness(1)' },
        { filter: 'hue-rotate(158deg) saturate(1.6) brightness(1)', offset: .35 },
        { filter: 'hue-rotate(158deg) saturate(0) brightness(1.16)', offset: .57 },
        { filter: 'hue-rotate(0deg) saturate(0) brightness(1.16)', offset: .61 },
        { filter: 'hue-rotate(0deg) saturate(1) brightness(1)' },
      ], 3350, 515);
      polish.onfinish = () => polish.cancel();
    }
    animate(jewel.lastElementChild as HTMLElement, [
      { transform: 'translateX(-90%)', opacity: 0 }, { opacity: .85, offset: .42 },
      { transform: 'translateX(90%)', opacity: 0 },
    ], 3550, 606, 'ease-in-out');
    root.append(prize);
    // Each layer has its own paint before the title. Their animations keep
    // the original clock even on a slow first decode or a shortened replay.
    after(2690, () => shower(prize, animate, 3420, 24, won));
    if (army.length) after(2850, () => salute(root, cells, army, square, animate));
  });

  return (land: boolean) => {
    ready = true;
    if (!land || reducedMotion() || document.hidden || !root.isConnected) clear();
  };
}
