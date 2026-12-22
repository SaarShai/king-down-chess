import { crownFlight } from '../../render/papercraft/PaperKingFall';
import { createArtLoader, frameAt } from '../moments/art';
import { playFrames } from '../moments/frame-player';
import { portrait } from './portrait';
import { uncrown, visor } from './visor';
import { layer, type Animate } from './camera';
import type { KingName } from '../../rules/engine';

export const loadBow = createArtLoader();
export const light: Record<KingName, string> = {
  Shadow: '171 121 255', Spirit: '255 232 160', Frost: '100 223 255',
  Flame: '255 100 22', Mud: '217 161 69', Stratus: '128 203 255',
};

/** Reuse the actual painted poses. Redraw the little canvas only when the painter changes cells. */
function kneel(figure: HTMLElement, king: KingName, dark: boolean, start: number, pace: number, signal: AbortSignal) {
  const still = new Image();
  const design = king.toLowerCase();
  still.alt = ''; still.src = `/ui/pieces/king-${design}-${dark ? 'b' : 'w'}.webp`;
  figure.append(still);
  void loadBow(`bow/${design}/${dark ? 'black' : 'white'}`).then(pack => {
    if (signal.aborted) return;
    const size = figure.offsetHeight;
    const player = playFrames({ layer: figure, motion: 'normal', measure: () => ({
      x: 0, y: 0, width: size, height: size, bodyHeight: size,
    }) }, pack);
    if (!player) return;
    const canvas = figure.querySelector('canvas')!;
    still.remove();
    figure.parentElement!.dataset.painted = '';
    let frame = -1, id = 0;
    const paint = () => {
      const elapsed = Math.max(0, (performance.now() - start) / pace);
      const next = frameAt(pack.bank, elapsed);
      if (frame !== next) {
        player.draw(elapsed);
        uncrown(canvas, king, dark, next);
        frame = next;
      }
      if (elapsed < pack.bank.ms) id = requestAnimationFrame(paint);
    };
    signal.addEventListener('abort', () => { cancelAnimationFrame(id); player.remove(); }, { once: true });
    paint();
  }).catch(() => {}); // Offline: the installed king still stands in the light.
}

export const strike = 1300, impact = 2250;

function looseCrown(parent: HTMLElement, king: KingName, dark: boolean, animate: Animate) {
  const crown = layer(parent, 'diadem');
  const band = visor(king, dark, 0);
  // Painted poses register to a common foot point, including the hovering Sky king.
  const body = { Flame: 324.5, Shadow: 322, Spirit: 306, Frost: 293, Stratus: 267, Mud: 319.5 }[king];
  const feet = king === 'Frost' || king === 'Stratus' ? 345 : 350;
  const head = { x: (band.x - 192) / body, y: .5 + (band.y - feet) / body - .045, angle: band.angle };
  const keyframes = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const { x, y, angle } = crownFlight(t, head);
    return { transform: `translate(${x * 100}%,${y * 100}%) rotate(${angle}deg) scale(${1 + t * .43})` };
  });
  animate(crown, keyframes, strike, impact - strike);
  for (const sign of [-1, 1]) {
    const half = layer(crown, 'half');
    animate(half, [
      { transform: 'none' },
      { transform: `translate(${sign * 9}%,13%) rotate(${sign * 28}deg)`, offset: .19 },
      { transform: `translate(${sign * 16}%,-8%) rotate(${sign * 52}deg)`, offset: .49 },
      { transform: `translate(${sign * 25}%,53%) rotate(${sign * 51}deg)`, offset: .78 },
      { transform: `translate(${sign * 25}%,49%) rotate(${sign < 0 ? -69 : 31}deg)` },
    ], impact, 400);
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
  kneel(figure, king, dark, start + strike * pace, pace * .83, signal);
  looseCrown(focus, king, dark, animate);
  const spray = layer(focus, 'impact');
  const shock = layer(spray, 'shock');
  shower(spray, animate, impact, 26, true);
  const narrow = innerWidth < innerHeight;
  portrait(scene, king, dark, animate, start, pace);
  const stamp = layer(scene, 'signature');
  const type = layer(stamp, 'wordmark');
  animate(type, [{ opacity: 1 }, { opacity: 0 }], 3200, 120);
  const move = narrow ? 'translate(-2vw,8dvh)' : 'translate(-15vw,1dvh)';
  animate(scene, [{ opacity: 0 }, { opacity: 1, offset: .036 }, { opacity: 1, offset: .95 }, { opacity: 0 }], 740, 2630);
  animate(focus, [
    { transform: 'scale(1.25)' },
    { transform: 'scale(1.4)', offset: .14, easing: 'ease-out' },
    { transform: 'scale(1.45)', offset: .24, easing: 'cubic-bezier(.4,0,.14,1)' },
    { transform: 'scale(1)', offset: .49 },
    { transform: 'scale(1.04)', offset: .54, easing: 'ease-in-out' },
    { transform: move + ' scale(1.08)', offset: .71 },
    { transform: move + ' scale(1.11)' },
  ], 740, 2660);
  animate(stamp, [
    { transform: 'scale(1.66)', opacity: 0 },
    { transform: 'scale(.97)', opacity: 1, offset: .31 },
    { transform: 'scale(1.02)', offset: .52 },
    { transform: 'none' },
  ], impact + 125, 540, 'ease-out');
  animate(shock, [
    { transform: 'scale(.04)', opacity: 0 }, { transform: 'scale(.85)', opacity: 1, offset: .22 },
    { transform: 'scale(1.34)', opacity: .23 },
  ], impact - 28, 670, 'ease-out');
  animate(circle, [{ transform: 'scale(.15)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 0 }], 852, 720, 'ease-out');
  animate(shaft, [
    { transform: 'scaleX(.05)', opacity: 0 }, { transform: 'scaleX(1.1)', opacity: .89, offset: .33 },
    { transform: 'scaleX(.23)', opacity: .24 },
  ], 820, 1570);
}
