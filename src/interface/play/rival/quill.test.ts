import { expect, it } from 'vitest';
import { pin, stroke } from './quill';

it('follows the marked square into a close-up with one end in the glove only on desk', () => {
  const tip = { x: 860, y: 182 }, before = { x: 438, y: 380 }, after = { x: 408, y: 484 };
  for (const wide of [true, false]) {
    const [a, b, c, d, e, f] = pin(tip, before, after, wide);
    expect(a * before.x + c * before.y + e).toBeCloseTo(after.x);
    expect(b * before.x + d * before.y + f).toBeCloseTo(after.y);
    expect(a * tip.x + c * tip.y + e).toBeCloseTo(wide ? tip.x : tip.x - 30);
    expect(b * tip.x + d * tip.y + f).toBeCloseTo(wide ? tip.y : tip.y + 104);
  }
});

it('touches the capture square and disappears before the king folds his hands', () => {
  const target = { x: 435, y: 376 }, actor = { x: 435, y: 126 };
  const start = { x: 860, y: 182 };
  const shot = stroke(start, target, actor, 78, true, 1034)!;
  expect(shot.width).toBeCloseTo(Math.hypot(425, 194));
  expect(shot.keys[0].opacity).toBe(0);
  expect(shot.keys[8].transform).toContain('translate(435px,376px)');
  expect(shot.keys[8].offset * shot.duration).toBe(181);
  expect(shot.keys[9]).toEqual({ ...shot.keys[8], opacity: 1, offset: .9 });
  expect(shot.keys[9].offset * shot.duration).toBeGreaterThan(600);
  expect(shot.keys.at(-1)?.opacity).toBe(0);
  expect(stroke(start, target, { x: 652, y: 376 }, 78, true, 1034)).toBeUndefined();
  expect(stroke(start, target, target, 78, true, 1034)).toBeUndefined();
});

it('passes beside the moving piece on a phone and omits the quill when their paths coincide', () => {
  const start = { x: 215, y: 94 }, end = { x: 221, y: 303 };
  const shot = stroke(start, end, { x: 221, y: 149 }, 42, false, 195)!;
  expect(shot.width).toBeLessThan(87);
  expect(shot.keys[8].transform).toContain('translate(221px,303px)');
  expect(shot.keys[9].transform).toBe(shot.keys[8].transform);
  const curve = shot.keys.slice(2, 6).map(k => Number(k.transform.match(/translate\(([\d.]+)px/)![1]));
  expect(Math.min(...curve)).toBeLessThan(200);
  expect(Math.max(...curve)).toBeLessThan(215);
  expect(stroke(start, end, { x: 58, y: 147 }, 42, false, 195)).toBeUndefined();
});
