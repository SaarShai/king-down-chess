import { crownFlight } from '../../render/papercraft/PaperKingFall';
import { createArtLoader, frameAt } from '../moments/art';
import { playFrames } from '../moments/frame-player';
import { layer, type Animate } from './camera';
import type { KingName } from '../../rules/engine';

const load = createArtLoader();
const light: Record<KingName, string> = {
  Shadow: '171 121 255', Spirit: '255 232 160', Frost: '100 223 255',
  Flame: '255 100 22', Mud: '217 161 69', Stratus: '128 203 255',
};

/** Reuse the actual painted poses. Redraw the little canvas only when the painter changes cells. */
export function kneel(figure: HTMLElement, king: KingName, dark: boolean, start: number, pace: number, signal: AbortSignal) {
  const still = new Image();
  const design = king.toLowerCase();
  still.alt = ''; still.src = `/ui/pieces/king-${design}-${dark ? 'b' : 'w'}.webp`;
  figure.append(still);
  void load(`bow/${design}/${dark ? 'black' : 'white'}`).then(pack => {
    if (signal.aborted) return;
    const size = figure.offsetHeight;
    const player = playFrames({ layer: figure, motion: 'normal', measure: () => ({
      x: 0, y: 0, width: size, height: size, bodyHeight: size,
    }) }, pack);
    if (!player) return;
    still.remove();
    let frame = -1, id = 0;
    const paint = () => {
      const elapsed = (performance.now() - start) / pace;
      const next = frameAt(pack.bank, elapsed);
      if (frame !== next) { player.draw(elapsed); frame = next; }
      if (elapsed < pack.bank.ms) id = requestAnimationFrame(paint);
    };
    signal.addEventListener('abort', () => { cancelAnimationFrame(id); player.remove(); }, { once: true });
    paint();
  }).catch(() => {}); // Offline: the installed king still stands in the light.
}

export function looseCrown(parent: HTMLElement, animate: Animate) {
  const crown = layer(parent, 'diadem');
  const keyframes = Array.from({ length: 21 }, (_, i) => {
    const { x, y, angle } = crownFlight(i / 20);
    return { transform: `translate(${x * 100}%,${y * 100}%) rotate(${angle}deg) scale(${Math.min(1, .23 + i / 13)})`, opacity: Math.min(1, i / 3) };
  });
  animate(crown, keyframes, 920, 730);
  for (const sign of [-1, 1]) {
    const half = layer(crown, 'half');
    animate(half, [
      { transform: 'none' },
      { transform: `translate(16%,${sign * 18}%) rotate(${sign * 28}deg)`, offset: .36 },
      { transform: `translate(-2%,${sign * 24}%) rotate(${sign * 40}deg)`, offset: .76 },
      { transform: `translate(0,${sign * 26}%) rotate(${sign * 38}deg)` },
    ], 1650, 370);
  }
}

/** Two showers of hot flakes, each with its own origin and direction. All motion is finite. */
export function shower(parent: HTMLElement, animate: Animate, when: number, count: number, lift: boolean) {
  const radius = Math.min(innerWidth, innerHeight);
  for (let i = 0; i < count; i++) {
    const chip = layer(parent, 'flake'), angle = i * 2.39996;
    const length = radius * (.22 + .59 * (i % 9) / 8);
    const x = Math.cos(angle) * length, y = Math.sin(angle) * length * .75;
    const path = (t: number) => `translate(${x * t}px,${y * t + (lift ? -1 : 1) * radius * .32 * t * t}px) rotate(${angle * 57 + t * 270}deg) scale(${.45 + i % 5 * .27})`;
    animate(chip, [
      { transform: path(0), opacity: 0 }, { opacity: 1, offset: .05 },
      { transform: path(.69), opacity: .95, offset: .36 }, { transform: path(1), opacity: 0 },
    ], when + i * 6, 640 + i % 7 * 110);
  }
}

export function fallScene(root: HTMLElement, king: KingName, dark: boolean, animate: Animate, start: number, pace: number, signal: AbortSignal) {
  root.style.setProperty('--house', light[king]);
  const scene = layer(root, 'fall');
  layer(scene, 'horizon');
  layer(scene, 'floor');
  const circle = layer(scene, 'circle');
  const focus = layer(scene, 'focus');
  const shaft = layer(focus, 'shaft');
  const figure = layer(focus, 'king');
  kneel(figure, king, dark, start + 820 * pace, pace, signal);
  looseCrown(focus, animate);
  const spray = layer(focus, 'impact');
  shower(spray, animate, 1570, 19, true);
  animate(scene, [{ opacity: 0 }, { opacity: 1, offset: .046 }, { opacity: 1, offset: .89 }, { opacity: 0 }], 735, 1820);
  animate(focus, [{ transform: 'scale(.4)' }, { transform: 'scale(.97)', offset: .22 }, { transform: 'scale(1.09)' }], 730, 1660, 'cubic-bezier(.22,.56,.25,1)');
  animate(circle, [{ transform: 'scale(.15)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 0 }], 852, 720, 'ease-out');
  animate(shaft, [{ transform: 'scaleX(.05)', opacity: 0 }, { transform: 'scaleX(1.1)', opacity: .89, offset: .42 }, { transform: 'scaleX(.23)', opacity: .24 }], 820, 1090);
}
