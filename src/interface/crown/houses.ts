import type { KingName } from '../../rules/engine';
import { layer, type Animate } from './camera';

// Both sheets use the same three columns and two rows.
const cell: Record<KingName, string> = {
  Flame: '0 0', Frost: '50% 0', Mud: '100% 0',
  Shadow: '0 100%', Spirit: '50% 100%', Stratus: '100% 100%',
};

interface Flight { x: number; y: number; angle: number }

/** The foot of the kneeling pose is y = 1. Each path follows the material.
 * Stone bounces, ice splinters, smoke rises and feathers drift back down. */
export function fragment(king: KingName, i: number, t: number): Flight {
  const spread = ((i * 7) % 13) / 12;
  const sign = i % 3 === 0 ? 1 : -1;
  const distance = sign * (.25 + spread * .5), phase = i * 2.4;
  const s = Math.sin(phase + t * 6);
  switch (king) {
    case 'Shadow':
    case 'Stratus':
      return {
        x: .38 + distance * t * (2 - t) + .08 * s,
        y: .31 + spread * .32 - t * (1.4 - spread * .32) + t * t * 1.65,
        angle: 98 * s + i * 23 + sign * t * 144,
      };
    case 'Mud': {
      const bounce = t < .66 ? t / .66 : (t - .66) / .34;
      const height = (.23 + (1 - spread) * .36) * (t < .66 ? 1 : .14);
      return { x: .38 + distance * t * 1.24, y: .975 - height * 4 * bounce * (1 - bounce), angle: i * 39 + sign * t * 410 };
    }
    case 'Frost':
      return {
        x: .34 + distance * (2 - t) * t * 1.25, y: .79 - (1.25 + spread * .86) * t + 2 * t * t,
        angle: i * 57 + sign * t * 221,
      };
    case 'Flame':
      return { x: .29 + distance * t + .04 * s, y: .9 - t * (.64 + spread * .78), angle: -29 + 32 * s };
    case 'Spirit':
      return { x: .5 + distance * t * .82 + .03 * s, y: .52 - t * (.46 + spread * .56), angle: 15 * s };
  }
}

type Beat = [offset: number, opacity: number, transform: string];

/** Effects stay behind the figure and well clear of the falling gold. */
export function houseFall(parent: HTMLElement, king: KingName, plain: boolean, animate: Animate, impact: number) {
  const group = layer(parent, 'house');
  function art(name: 'relic' | 'omen', width: number) {
    const item = layer(group, name);
    item.style.backgroundPosition = cell[king];
    item.style.width = width * 100 + '%';
    return item;
  }
  function plume(x: number, y: number, width: number, start: number, span: number, beats: Beat[], mirror = false) {
    const p = art('omen', width);
    p.style.left = x * 100 + '%';
    p.style.top = y * 100 + '%';
    if (mirror) p.style.scale = '-1 1';
    animate(p, beats.map(([offset, opacity, transform]) => ({ offset, opacity, transform })), impact + start, span);
  }
  if (!plain) switch (king) {
    case 'Shadow':
      plume(.23, .5, .84, -690, 1490, [
        [0, 0, 'translate(25%,12%) scale(.42)'], [.32, .96, 'none'],
        [.61, .82, 'translate(-11%,-5%) rotate(-8deg) scale(1.14)'], [1, 0, 'translate(-25%,-33%) scale(1.18)'],
      ]);
      break;
    case 'Spirit':
      plume(.47, .32, .71, -855, 1210, [
        [0, 0, 'scale(.74) rotate(-22deg)'], [.28, .97, 'scale(.98) rotate(-12deg)'],
        [.64, 1, 'translateY(9%) rotate(10deg)'], [1, 0, 'translateY(-51%) rotate(36deg) scale(1.38)'],
      ]);
      break;
    case 'Stratus':
      for (const side of [-1, 1]) {
        plume(.47 + side * .29, .4, .77, -829, 1330, [
          [0, 0, 'translate(18%,22%) rotate(-16deg) scale(.72)'], [.24, .96, 'rotate(5deg)'],
          [.55, .9, 'translate(-14%,4%) rotate(12deg) scale(1.1)'], [1, 0, 'translate(-32%,-61%) rotate(41deg) scale(1.16)'],
        ], side > 0);
      }
      break;
    case 'Flame':
      plume(.28, .54, 1, -618, 1390, [
        [0, 0, 'translateY(28%) scale(.4)'], [.31, 1, 'rotate(-7deg)'],
        [.55, 1, 'translate(-5%,3%) rotate(-12deg) scale(1.12)'], [1, 0, 'translate(-12%,-29%) scale(.87)'],
      ]);
      break;
    case 'Frost':
      plume(.28, .65, .77, -340, 1180, [
        [0, 0, 'translateY(32%) scale(.25)'], [.24, 1, 'none'],
        [.49, .96, 'translate(-7%,-2%) scale(1.09)'], [1, 0, 'translate(-10%,17%) scale(.67)'],
      ]);
      break;
    case 'Mud':
      plume(.33, .65, .79, -118, 1000, [
        [0, 0, 'translateY(36%) scale(.22)'], [.24, 1, 'none'],
        [.52, .95, 'translate(-6%,-1%) scale(1.16)'], [1, 0, 'translate(-14%,19%) scale(1.25)'],
      ]);
      break;
  }
  // Plain kings shed a few mantle feathers. They have no house magic.
  const heavy = king === 'Mud' || king === 'Frost';
  const count = plain ? 4 : heavy ? 13 : 10;
  const delay = heavy ? king === 'Mud' ? -30 : -155 : -541;
  for (let i = 0; i < count; i++) {
    const size = (.048 + i % 4 * .019) * (plain ? .78 : 1);
    const chip = art('relic', size);
    const path = Array.from({ length: 13 }, (_, j) => {
      const t = j / 12;
      const { x, y, angle } = fragment(king, i, t);
      return {
        opacity: Math.min(1, t * 7, 4 * (1 - t)),
        transform: `translate(${100 * x / size}%, ${100 * y / size}%) rotate(${angle}deg) scale(${1 - .39 * t})`,
      };
    });
    animate(chip, path, impact + delay + i * (heavy ? 11 : 31), (heavy ? 732 : 1130) + i % 3 * 94);
  }
}
