import type { KingName } from '../../rules/engine';
import { layer, type Animate } from './camera';
import { crownFlight } from '../../render/papercraft/PaperKingFall';
import { impact, strike } from './beats';

// Height of the helmet above the foot in each upright painting. The bow atlas
// has a different silhouette, especially on Sky, who hovers in those frames.
const helmet: Record<KingName, [number, number]> = {
  Shadow: [950, 948], Spirit: [985, 989], Flame: [969, 979],
  Frost: [972, 978], Mud: [983, 989], Stratus: [1001, 1001],
};

/** Measure the whole shot in viewport heights. The foot is the pivot.
 * Keep the head and flying crown below the stroke even on square tablets. */
export function releasePose(king: KingName, dark: boolean, aspect = 1.6) {
  const top = 1 - helmet[king][Number(dark)] / 1024;
  const narrow = aspect < 1, base = narrow ? Math.min(.6, .82 * aspect) : .69;
  const floor = narrow ? .738 + .21 * base : .846;
  const height = Math.min((floor - .078) / (1.16 - top), 1.12 * aspect);
  const zoom = height / base;
  const lift = (floor - (narrow ? .5 : .46)) / base + .47 - .97 * zoom;
  const centre = narrow ? .4875 : .43;
  const seat = narrow ? .455 : .32;
  const head = { x: -.09, y: top - .54, angle: 0 };
  const frame = (x: number, scale: number) =>
    `translate(${100 * (x - (narrow ? .4875 : .48))}vw,${100 * (lift + .97 * (zoom - scale))}%) scale(${scale})`;
  return { top, head, lift, zoom, height, floor, centre, seat, frame, aspect };
}

/** The cutting edge in the blade painting sits below its centre. Pin that edge
 * to the highest point of the turning crown, then let it peel up into the sky. */
export function bladePass(shot: ReturnType<typeof releasePose>, ms: number, clearance: number) {
  const t = (ms - strike) / (impact - strike);
  const { x, y, angle } = crownFlight(t, shot.head);
  const turn = angle * Math.PI / 180;
  const tip = .05 * (1 + t * .43);
  return {
    x: shot.centre + shot.height / shot.aspect * (x + tip * Math.sin(turn)),
    y: shot.floor + shot.height * (y - .5 - tip * Math.cos(turn) - clearance),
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
export function portrait(scene: HTMLElement, king: KingName, dark: boolean, animate: Animate, start: number, pace: number, framing: ReturnType<typeof releasePose>) {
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
  const cut = (ms: number, u: number, v: number, clearance: number, angle: number, thin: number, opacity: number) => {
    const { x, y } = bladePass(framing, ms, clearance);
    const transform = `translate(${100 * (x - .5)}vw,${100 * (y - .28)}dvh) rotate(${angle}deg) scaleY(${thin}) translate(${50 - u}%,${50 - v}%)`;
    return { transform, offset: (ms - 1110) / 520, opacity };
  };
  animate(arc, [
    { transform: 'translate(-82%,28%) rotate(5deg)', opacity: 0 },
    { transform: 'translate(-35%,9%) rotate(-3deg)', offset: .28, opacity: 1 },
    cut(1360, 58, 70, -.052, -8, .94, 1),
    cut(1392, 51, 73, .002, -10, .79, 1),
    cut(1444, 40, 75, .026, -13, .68, 1),
    cut(1510, 27, 76, .081, -16, .68, .93),
    cut(1630, -9, 80, .36, -26, .28, 0),
  ], 1110, 520);
  const sword = layer(scene, 'cut');
  animate(sword, [
    { transform: 'translateX(-80%) scaleY(.03)', opacity: 0 },
    { transform: 'translateX(-25%) scaleY(.14)', opacity: 1, offset: .24 },
    { transform: 'translateX(4%) scaleY(1)', opacity: .8, offset: .68 },
    { transform: 'translate(21%,-9%) scaleY(.01)', opacity: 0 },
  ], 1130, 265);
}
