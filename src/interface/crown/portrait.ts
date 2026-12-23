import type { KingName } from '../../rules/engine';
import { layer, type Animate } from './camera';
import { strike } from './beats';

// Height of the helmet above the foot in each upright painting. The bow atlas
// has a different silhouette, especially on Sky, who hovers in those frames.
const helmet: Record<KingName, [number, number]> = {
  Shadow: [950, 948], Spirit: [985, 989], Flame: [969, 979],
  Frost: [972, 978], Mud: [983, 989], Stratus: [1001, 1001],
};

/** Align the first wide shot on the exposed steel, leaving room for the crown at its apex. */
export function releasePose(king: KingName, dark: boolean) {
  const top = 1 - helmet[king][Number(dark)] / 1024;
  const zoom = 1.86;
  return {
    top,
    head: { x: -.09, y: top - .54, angle: 0 },
    lift: .19 - .03 - zoom * (top - .03),
    zoom,
  };
}

/** Hot flecks carry the direction of the hit past either side of the steel.
 * Leave the space in the middle clear for the silhouette of the crown. */
export function sparks(focus: HTMLElement, top: number, animate: Animate) {
  const origin = layer(focus, 'gilt');
  origin.style.top = (top - .03) * 100 + '%';
  const flash = layer(origin, 'spark');
  animate(flash, [
    { opacity: 0, transform: 'scale(.18)' }, { opacity: 1, offset: .28 },
    { opacity: .52, offset: .51 }, { opacity: 0, transform: 'scale(1.4)' },
  ], strike, 410, 'ease-out');
  for (let i = 0; i < 14; i++) {
    const fleck = layer(origin, 'sliver');
    const side = i % 2 ? 1 : -1;
    const length = (side > 0 ? .51 : .28) + .17 * Math.sin(i * 1.73) ** 2;
    const size = .018 + (i * 5 % 7) * .006;
    const slope = Math.sin(i * 3.872) * .35 - .19;
    fleck.style.width = size * 100 + '%';
    const path = Array.from({ length: 7 }, (_, step) => {
      const t = step / 6, x = side * length * t * (2 - t), y = slope * x + .088 * t * t;
      return {
        opacity: Math.min(1, t * 8, (1 - t) * 2),
        transform: `translate(${100 * x / size}%,${1200 * y / size}%) rotate(${Math.atan(slope + side * .32 * t) * 57}deg) scaleX(${1 - .94 * t})`,
      };
    });
    animate(fleck, path, strike + (i % 4) * 7, 394 + i % 5 * 49);
  }
}

/** Cut on the hit. A slow connection keeps the standing pose instead of
 * swapping in the portrait after the weapon has already passed. */
export function portrait(scene: HTMLElement, king: KingName, dark: boolean, animate: Animate, start: number, pace: number) {
  const shot = layer(scene, 'portrait');
  const face = new Image();
  face.alt = '';
  face.decoding = 'async';
  face.src = `/ui/crown/${king.toLowerCase()}-${dark ? 'b' : 'w'}.webp`;
  void face.decode().then(() => {
    if (shot.isConnected && performance.now() - start < 820 * pace) {
      shot.append(face);
      shot.dataset.ready = '';
    }
  }).catch(() => {});
  animate(shot, [
    { opacity: 1, transform: 'scale(1.02)' }, { opacity: 1, transform: 'scale(1.32)', offset: .997 },
    { opacity: 0, transform: 'scale(1.34)' },
  ], 750, 645, 'ease-in');
  const arc = layer(scene, 'arc');
  // Carry the thick edge above the crown before the cut. The arc's height follows
  // its width, while the space above the king depends on the height of the shot.
  const sky = innerWidth >= innerHeight ? 0 : 42 - 62 * Math.min(.6, .82 * innerWidth / innerHeight);
  const exit = (x: number, y: number, angle: number, thin: number) =>
    `translate(${x}%,calc(${sky - 28}dvh - ${y}%)) rotate(${angle}deg) scaleY(${thin})`;
  animate(arc, [
    { transform: 'translate(-82%,28%) rotate(5deg)', opacity: 0 },
    { transform: 'translate(-35%,9%) rotate(-3deg)', offset: .28, opacity: 1 },
    { transform: 'translate(-14%,-11%) rotate(-8deg)', offset: .42, opacity: 1 },
    { transform: exit(3, 25, -16, .72), offset: .55, opacity: 1 },
    { transform: exit(20, 42, -22, .48), offset: .72, opacity: .83 },
    { transform: exit(68, 97, -28, .19), opacity: 0 },
  ], 1110, 506);
  const sword = layer(scene, 'cut');
  animate(sword, [
    { transform: 'translateX(-80%) scaleY(.03)', opacity: 0 },
    { transform: 'translateX(-25%) scaleY(.14)', opacity: 1, offset: .24 },
    { transform: 'translateX(4%) scaleY(1)', opacity: .8, offset: .68 },
    { transform: 'translate(21%,-9%) scaleY(.01)', opacity: 0 },
  ], 1130, 265);
}
