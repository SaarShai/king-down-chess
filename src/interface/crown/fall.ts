import { crownFlight } from '../../render/papercraft/PaperKingFall';
import { createArtLoader, frameAt } from '../moments/art';
import { playFrames } from '../moments/frame-player';
import { posePicture } from './pose';
import { portrait } from './portrait';
import { uncrown, visor } from './visor';
import { layer, type Animate } from './camera';
import type { KingName } from '../../rules/engine';

export const loadBow = createArtLoader();
export const light: Record<KingName, string> = {
  Shadow: '171 121 255', Spirit: '255 232 160', Frost: '100 223 255',
  Flame: '255 100 22', Mud: '217 161 69', Stratus: '128 203 255',
};

/** Hold each detailed pose. The original painted movement carries the body between them. */
function kneel(figure: HTMLElement, king: KingName, dark: boolean, start: number, pace: number, signal: AbortSignal) {
  const still = new Image();
  const design = king.toLowerCase();
  still.alt = ''; still.src = `/ui/pieces/king-${design}-${dark ? 'b' : 'w'}.webp`;
  figure.append(still);
  const sheet = new Image();
  sheet.alt = ''; sheet.decoding = 'async';
  sheet.src = `/ui/crown/bow-${design}-${dark ? 'b' : 'w'}.webp`;
  let detailed = false;
  void sheet.decode().then(() => {
    if (signal.aborted || performance.now() >= start) return;
    figure.append(posePicture(sheet, king, dark, false), posePicture(sheet, king, dark, true));
    figure.dataset.stance = 'upright';
    figure.parentElement!.dataset.painted = '';
    still.remove();
    detailed = true;
  }).catch(() => {});
  void loadBow(`bow/${design}/${dark ? 'black' : 'white'}`).then(pack => {
    if (signal.aborted || performance.now() > start) return;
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
      const time = (performance.now() - start) / pace;
      const elapsed = detailed ? Math.max(0, time - 370) * 2.25 : Math.max(0, time / .83);
      if (detailed && time >= 850) { figure.dataset.stance = 'kneeling'; return; }
      if (detailed && time >= 430 && figure.dataset.stance !== 'bow') figure.dataset.stance = 'bow';
      const next = frameAt(pack.bank, elapsed);
      if (frame !== next) {
        player.draw(elapsed);
        uncrown(canvas, king, dark, next);
        frame = next;
      }
      if (elapsed < pack.bank.ms) id = requestAnimationFrame(paint);
    };
    player.draw(0); uncrown(canvas, king, dark, 0);
    const timer = setTimeout(paint, Math.max(0, start - performance.now()));
    signal.addEventListener('abort', () => { clearTimeout(timer); cancelAnimationFrame(id); player.remove(); }, { once: true });
  }).catch(() => {}); // With no atlas the two poses still cut on the flash.
  const land = setTimeout(() => {
    if (detailed) figure.dataset.stance = 'kneeling';
  }, Math.max(0, start + 865 * pace - performance.now()));
  signal.addEventListener('abort', () => clearTimeout(land), { once: true });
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
      { transform: 'translateY(43%)', offset: .16 },
      { transform: `translate(${sign * 9}%,13%) rotate(${sign * 28}deg)`, offset: .34 },
      { transform: `translate(${sign * 16}%,-8%) rotate(${sign * 52}deg)`, offset: .49 },
      { transform: `translate(${sign * 25}%,53%) rotate(${sign * 51}deg)`, offset: .78 },
      { transform: `translate(${sign * 25}%,49%) rotate(${sign < 0 ? -69 : 31}deg)` },
    ], impact - 76, 476);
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
  const horizon = layer(scene, 'horizon');
  const backlight = layer(scene, 'backlight');
  animate(horizon, [
    { transform: 'scale(1.16)' }, { transform: 'scale(1.04)', offset: .47 },
    { transform: 'scale(1.01)', offset: .6 }, { transform: 'scale(1.08)' },
  ], 970, 2380, 'ease-in-out');
  animate(backlight, [
    { opacity: 0 }, { opacity: .78, offset: .31 }, { opacity: .94, offset: .63 }, { opacity: 0 },
  ], 1550, 840);
  const focus = layer(scene, 'focus');
  const shaft = layer(focus, 'shaft');
  const figure = layer(focus, 'king');
  kneel(figure, king, dark, start + strike * pace, pace, signal);
  looseCrown(focus, king, dark, animate);
  const spray = layer(focus, 'impact');
  const shock = layer(spray, 'shock');
  const roll = layer(scene, 'roll');
  animate(roll, [
    { opacity: 0, transform: 'scale(.4)' }, { opacity: .88, transform: 'scale(1.6)', offset: .24 },
    { opacity: 0, transform: 'scale(2.4)' },
  ], impact - 170, 340);
  animate(horizon, [
    { translate: '0 0' }, { translate: '0 1.3%', offset: .17 },
    { translate: '0 -.45%', offset: .47 }, { translate: '0 0' },
  ], impact - 85, 182);
  animate(spray, [{ opacity: 0 }, { opacity: 1 }], impact - 130, 86);
  shower(spray, animate, impact, 20, true);
  const narrow = innerWidth < innerHeight;
  portrait(scene, king, dark, animate, start, pace);
  const stamp = layer(scene, 'signature');
  const type = layer(stamp, 'wordmark');
  animate(type, [{ opacity: 1 }, { opacity: 0 }], 3200, 120);
  const move = narrow ? 'translate(0,5dvh)' : 'translate(-16vw,-7dvh)';
  animate(scene, [{ opacity: 0 }, { opacity: 1, offset: .012 }, { opacity: 1, offset: .98 }, { opacity: 0 }], 706, 2630);
  animate(focus, [
    { transform: 'scale(1.25)' },
    { transform: 'scale(1.4)', offset: .14, easing: 'ease-out' },
    { transform: 'scale(1.36)', offset: .24, easing: 'cubic-bezier(.4,0,.14,1)' },
    { transform: 'scale(1.06)', offset: .39, easing: 'cubic-bezier(.45,0,.21,1)' },
    { transform: move + ' scale(1.16)', offset: .54 },
    { transform: move + ' scale(1.18)', offset: .575 },
    { transform: move + ' scale(1.16)', offset: .625 },
    { transform: move + ' scale(1.19)' },
  ], 740, 2660);
  animate(stamp, [
    { transform: 'scale(1.66)', opacity: 0 },
    { transform: 'scale(.97)', opacity: 1, offset: .31 },
    { transform: 'scale(1.02)', offset: .52 },
    { transform: 'none' },
  ], impact + 22, 525, 'ease-out');
  animate(shock, [
    { transform: 'scale(.04)', opacity: 0 }, { transform: 'scale(.85)', opacity: 1, offset: .22 },
    { transform: 'scale(1.34)', opacity: .23 },
  ], impact - 28, 670, 'ease-out');
  animate(shaft, [
    { transform: 'scaleX(.05)', opacity: 0 }, { transform: 'scaleX(1.1)', opacity: .89, offset: .33 },
    { transform: 'scaleX(.23)', opacity: .24 },
  ], 820, 1570);
}
