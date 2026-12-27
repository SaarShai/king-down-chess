import { expect, it } from 'vitest';
import { keyPose } from './pose';
import { bladePass, releasePose } from './portrait';
import { impact, strike } from './beats';
import { kneelingCard } from '../../render/papercraft/PaperKneel';
import { crownFlight } from '../../render/papercraft/PaperKingFall';

it('registers the blade and the two crown halves at the same point for both armies', () => {
  const land = .5 + crownFlight(1).x;
  expect(keyPose('Shadow', true, true).x + 1423 / 1024).toBeCloseTo(land);
  expect(keyPose('Frost', false, true).x + 1408 / 1024).toBeCloseTo(land);
});

it('leaves sky below the tilted rim and headroom above the points through the close shot', () => {
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [true, false]) {
      const { head, top, lift, zoom } = releasePose(king, dark);
      for (let ms = 95; ms <= 185; ms += 5) {
        const t = ms / (impact - strike);
        const { y, angle } = crownFlight(t, head);
        const a = angle * Math.PI / 180, size = 1 + t * .43;
        const rim = .5 + y + size * (.045 * Math.cos(a) + .066 * Math.sin(a));
        expect(top - rim).toBeGreaterThan(.018);
        const apex = .5 + y - size * Math.max(.05, .025 * Math.cos(a) + .078 * Math.sin(a));
        // The wide shot uses the largest figure, 69% of the viewport before zoom.
        expect(.46 + .69 * (-.47 + lift + zoom * (apex - .03))).toBeGreaterThan(.025);
      }
    }
  }
});

it('keeps each uncrowned pose inside its own half of the painting', () => {
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [true, false]) {
      const a = keyPose(king, dark, false), b = keyPose(king, dark, true);
      expect(a.split).toBe(b.split);
      expect(a.x + a.split * 1.5).toBeLessThan(1);
      expect(b.x + b.split * 1.5).toBeGreaterThan(0);
      expect(Math.max(a.y, b.y)).toBeLessThan(.08);
    }
  }
});

it('keeps a bare head and plants the figure on the same foot across the cut to the board', () => {
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [true, false]) {
      const pose = keyPose(king, dark, true);
      const card = kneelingCard(king, dark, 126);
      expect(card.pivot[1] / card.canvasSize[1]).toBeCloseTo(1 - pose.y);
      expect(card.canvasSize[0] / 384).toBeCloseTo(1 - pose.split);
      expect(card.registrationHeightPx * card.boardScale!).toBeCloseTo(126);
      expect(card.army).toBe(dark ? 'black' : 'white');
    }
  }
});

it('holds one floor under the boots from release to the knee and peels the blade off the highest point', () => {
  for (const aspect of [320 / 800, 390 / 844, .75, 1, 1.6, 2.34]) {
    for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
      for (const dark of [true, false]) {
        const shot = releasePose(king, dark, aspect);
        const { floor, centre, seat, frame, zoom } = shot;
        const narrow = aspect < 1;
        // Apply the actual transform about the 3% origin used by the focus layer.
        const size = narrow ? Math.min(.6, aspect * .82) : .69;
        for (const [x, scale] of [[centre, zoom], [seat, 1.16], [seat, 1.21]]) {
          const offset = Number(frame(x, scale).split(',')[1].split('%')[0]) / 100;
          expect((narrow ? .5 : .46) + size * (offset + scale * .97 - .47)).toBeCloseTo(floor, 6);
        }
        expect(floor).toBeLessThan(.9);
        expect(centre + shot.height / aspect * .36).toBeLessThan(.94);
        const edge = bladePass(shot, strike + 144, .026);
        expect(edge.y).toBeGreaterThan(.03);
        const t = 144 / (impact - strike);
        const { y, angle } = crownFlight(t, shot.head);
        const point = floor + shot.height * (y - .5 - .05 * (1 + t * .43) * Math.cos(angle * Math.PI / 180));
        expect(point - edge.y).toBeCloseTo(.026 * shot.height, 6);
      }
    }
  }
});
