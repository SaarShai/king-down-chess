import { crownFlight } from '../../render/papercraft/PaperKingFall';
import { createArtLoader, frameAt } from '../moments/art';
import { strike, impact, shower } from './beats';
import './fall.css';
import { houseFall } from './houses';
import { posePicture } from './pose';
import { portrait, releasePose, sparks } from './portrait';
import { footing, rimLight, wearHelm } from './helm';
import { uncrown } from './visor';
import { layer, type Animate } from './camera';
import type { KingName } from '../../rules/engine';
export { fallScore } from './score';
export { settle } from './landing';

const loadBow = createArtLoader();
const light: Record<KingName, string> = {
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
  // Earth braces with his hand first. The mantle closes over the last frames of his bow.
  const planted = king === 'Mud' ? 780 : 850;
  // Frost's moving poses continue all the way into a deeper bow than his final painting.
  const speed = king === 'Frost' ? 1.75 : 2.25;
  void sheet.decode().then(() => {
    if (signal.aborted || performance.now() >= start) return;
    figure.append(posePicture(sheet, king, dark, false), posePicture(sheet, king, dark, true));
    figure.dataset.stance = 'upright';
    figure.parentElement!.dataset.painted = '';
    still.remove();
    detailed = true;
  }).catch(() => {});
  const bowStart = start + 430 * pace;
  void loadBow(`bow/${design}/${dark ? 'black' : 'white'}`).then(async ({ bank, image }) => {
    if (signal.aborted || performance.now() > bowStart) return;
    // An HTML image can decode a second time on the first canvas flush. Prepare
    // the bitmap off the rendering path, then copy just one 384 px frame at a time.
    const bitmap = typeof createImageBitmap === 'function'
      ? await fetch(image.src, { cache: 'force-cache', signal }).then(r => r.blob()).then(blob => createImageBitmap(blob)).catch(() => null)
      : null;
    if (signal.aborted || performance.now() > bowStart) { bitmap?.close(); return; }
    const { size, columns, body, pivot } = bank;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) { bitmap?.close(); return; }
    canvas.style.cssText = `position:absolute;left:${50 - 100 * pivot[0] / body}%;top:${100 - 100 * pivot[1] / body}%;width:${100 * size / body}%;max-width:none`;
    const bow = layer(figure, 'bow');
    bow.append(canvas);
    // Install the already decoded image behind the first pose, before the visible cut.
    const helm = wearHelm(bow, sheet, king, dark, bank);
    const draw = (i: number) => {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(bitmap ?? image, i % columns * size, Math.floor(i / columns) * size, size, size, 0, 0, size, size);
      if (detailed) {
        const { x, y } = footing(king, i);
        bow.style.transform = `translate(${100 * x / body}%,${100 * y / body}%)`;
        helm(i);
        rimLight(ctx, king, dark);
      }
      uncrown(canvas, king, dark, i, detailed);
    };
    still.remove();
    figure.parentElement!.dataset.painted = '';
    let frame = -1, id = 0;
    const paint = () => {
      const time = (performance.now() - start) / pace;
      const elapsed = detailed ? Math.max(0, time - 370) * speed : Math.max(0, time / .83);
      if (detailed && time >= planted) { figure.dataset.stance = 'kneeling'; return; }
      if (detailed && time >= 430 && figure.dataset.stance !== 'bow') figure.dataset.stance = 'bow';
      const next = frameAt(bank, elapsed);
      if (frame !== next) {
        draw(next);
        frame = next;
      }
      if (elapsed < bank.ms) id = requestAnimationFrame(paint);
    };
    if (!detailed) { draw(0); frame = 0; }
    const timer = setTimeout(paint, Math.max(0, start - performance.now()));
    signal.addEventListener('abort', () => { clearTimeout(timer); cancelAnimationFrame(id); bitmap?.close(); bow.remove(); }, { once: true });
  }).catch(() => {}); // With no atlas the two poses still cut on the flash.
  const land = setTimeout(() => {
    if (detailed) figure.dataset.stance = 'kneeling';
  }, Math.max(0, start + (planted + 15) * pace - performance.now()));
  signal.addEventListener('abort', () => clearTimeout(land), { once: true });
}

function looseCrown(parent: HTMLElement, head: ReturnType<typeof releasePose>['head'], animate: Animate) {
  const crown = layer(parent, 'diadem');
  const gold = new Image();
  gold.src = '/ui/crown/coronet.webp';
  void gold.decode().then(() => { crown.dataset.ready = ''; }).catch(() => {});
  const keyframes = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const { x, y, angle } = crownFlight(t, head);
    return { transform: `translate(${x * 100}%,${y * 100}%) rotate(${angle}deg) scale(${1 + t * .43})` };
  });
  animate(crown, keyframes, strike, impact - strike);
  const rim = layer(crown, 'rim');
  for (const sign of [-1, 1]) {
    const half = layer(rim, 'half');
    animate(half, [
      { transform: 'none' },
      { transform: 'translateY(43%)', offset: .16 },
      { transform: `translate(${sign * 9}%,13%) rotate(${sign * 28}deg)`, offset: .34 },
      { transform: `translate(${sign * 16}%,-8%) rotate(${sign * 52}deg)`, offset: .49 },
      { transform: `translate(${sign * 31}%,54%) rotate(${sign * 51}deg)`, offset: .78 },
      { transform: `translate(${sign * 32}%,49%) rotate(${sign < 0 ? -69 : 31}deg)` },
    ], impact - 76, 476);
  }
  // The heavier central point drops towards the camera, bounces and catches on its gem.
  const point = layer(rim, 'half');
  point.classList.add('crown-point');
  animate(point, [
    { transform: 'none' },
    { transform: 'translateY(43%)', offset: .12, easing: 'ease-out' },
    { transform: 'translate(-9%,-55%) rotate(-64deg) scale(1.06)', offset: .34, easing: 'ease-in' },
    { transform: 'translate(-5%,128%) rotate(-112deg) scale(1.13)', offset: .62, easing: 'ease-out' },
    { transform: 'translate(-3%,90%) rotate(-93deg) scale(1.15)', offset: .76, easing: 'ease-in' },
    { transform: 'translate(1%,124%) rotate(-84deg) scale(1.15)', offset: .91 },
    { transform: 'translate(2%,120%) rotate(-81deg) scale(1.15)' },
  ], impact - 76, 635);
  animate(layer(crown, 'glint'), [
    { opacity: 0, transform: 'rotate(-28deg) scale(.14)' },
    { opacity: 1, transform: 'rotate(2deg) scale(1)', offset: .23 },
    { opacity: 0, transform: 'rotate(25deg) scale(.3)' },
  ], strike + 42, 283);
}

export function fallScene(root: HTMLElement, king: KingName, dark: boolean, plain: boolean, animate: Animate,
  start: number, pace: number, signal: AbortSignal, after: (ms: number, fn: () => void) => void) {
  // Construct the shot offscreen. The browser can style all its layers in a single pass.
  const scene = layer(null, 'fall');
  scene.style.setProperty('--house', light[king]);
  const horizon = layer(scene, 'horizon');
  const dusk = layer(scene, 'dusk');
  animate(dusk, [{ opacity: 1 }, { opacity: 0 }], 1530, 537, 'ease-in-out');
  const backlight = layer(scene, 'backlight');
  const framing = releasePose(king, dark, innerWidth / innerHeight);
  const { zoom, head, top, centre, seat, frame } = framing;
  // Follow the same patch of slate as the camera turns to leave room for the title.
  horizon.style.transformOrigin = `${100 * seat}% ${100 * framing.floor}%`;
  const pan = 100 * (centre - seat);
  animate(horizon, [
    { transform: `translateX(${pan}vw) scale(${1.04 + pan * .032})`, easing: 'cubic-bezier(.42,0,.25,1)' },
    { transform: 'translateX(0) scale(1.04)', offset: .34 },
    { transform: 'translateX(0) scale(1.08)' },
  ], 1590, 1750);
  animate(backlight, [
    { opacity: 0 }, { opacity: .78, offset: .31 }, { opacity: .94, offset: .63 }, { opacity: 0 },
  ], 1550, 840);
  const focus = layer(scene, 'focus');
  const shaft = layer(focus, 'shaft');
  // Reserve the correct drawing order, then prepare each burst in a separate
  // frame behind the camera move. Their visible timing still starts at the hit.
  const house = layer(focus, 'house'), gilt = layer(focus, 'gilt');
  after(250, () => houseFall(house, king, plain, animate, impact));
  after(375, () => sparks(gilt, top, animate));
  const figure = layer(focus, 'king');
  figure.dataset.house = king;
  kneel(figure, king, dark, start + strike * pace, pace, signal);
  const ground = layer(focus, 'ground');
  animate(ground, [{ opacity: 0 }, { opacity: 1 }], impact - 126, 130);
  looseCrown(focus, head, animate);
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
  after(505, () => shower(spray, animate, impact, 13, true));
  portrait(scene, king, dark, animate, start, pace, framing);
  const stamp = layer(scene, 'signature');
  const type = layer(stamp, 'wordmark');
  animate(type, [{ opacity: 1 }, { opacity: 0 }], 3200, 120);
  animate(scene, [{ opacity: 0 }, { opacity: 1, offset: .012 }, { opacity: 1, offset: .98 }, { opacity: 0 }], 706, 2630);
  const seated = framing.aspect < 1 ? Math.min(1.209, Math.max(zoom, 1.16)) : 1.16;
  animate(focus, [
    { transform: frame(centre, zoom), easing: 'cubic-bezier(.42,0,.25,1)' },
    { transform: frame(seat, seated), offset: .34 },
    { transform: frame(seat, seated + .02), offset: .38 },
    { transform: frame(seat, seated), offset: .45 },
    { transform: frame(seat, seated + .03) },
  ], 1590, 1750);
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
  root.append(scene);
}

/** The jewel on the ground lights the enamel as the title gives way to it.
 * Read the actual tip once after its last bounce so a turned board works too. */
export function returnLight(root: HTMLElement, won: boolean, animate: Animate) {
  const point = root.querySelector('.crown-point')?.getBoundingClientRect();
  if (!point?.width) return;
  const view = root.getBoundingClientRect();
  // The ruby sits to one side of the rotated point. Follow its reflection
  // into the central stone in the upright or broken crown on the plate.
  const direction = root.hasAttribute('data-reverse') ? -1 : 1;
  const x = point.x + point.width * (.5 + .123 * direction) - view.x - view.width / 2;
  const y = point.y + point.height / 2 - view.y - view.height / 2;
  const gem = (root.querySelector('.crown-award')?.getBoundingClientRect().width ?? 0) * (won ? .094 : .114);
  const light = layer(root, 'flare');
  const path = (t: number, sx: number, sy: number, opacity: number, offset: number) => ({
    transform: `translate(${x * (1 - t)}px,${y * (1 - t) - gem * t}px) scale(${sx},${sy})`,
    opacity: opacity * (won ? 1 : .7), offset,
  });
  animate(light, [
    path(0, .05, .05, 0, 0), path(0, .26, .2, .91, .32),
    path(.19, .37, .84, 1, .42), path(1, 1.35, 1.92, 1, .575),
    path(1, 1.25, .21, .77, .72), path(1, .18, .28, .85, .84), path(1, .04, .06, 0, 1),
  ], 3060, 430);
}
