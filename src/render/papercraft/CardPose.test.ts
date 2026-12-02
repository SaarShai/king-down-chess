import { describe, expect, it } from 'vitest';
import { CAMERA_PITCH_DEG, DEFAULT_CARD_LEAN, DEFAULT_LEAN_DEG, DEFAULT_Y_SCALE, cardLeanOf, flatBack, flatForward, yScaleOf } from './CardPose';

const deg = (r: number) => (r * 180) / Math.PI;

describe('the card pose', () => {
  it('stands at 28° and 1.12x by default: about the painted height on screen under the 56° camera', () => {
    expect(DEFAULT_LEAN_DEG).toBe(28);
    expect(DEFAULT_Y_SCALE).toBe(1.12);
    expect(deg(DEFAULT_CARD_LEAN)).toBeCloseTo(28, 12);
    const onScreen = Math.cos(((CAMERA_PITCH_DEG - DEFAULT_LEAN_DEG) * Math.PI) / 180) * DEFAULT_Y_SCALE;
    expect(onScreen).toBeGreaterThan(0.98);
    expect(onScreen).toBeLessThan(1.0);
  });

  it('reads ?lean=<deg>, clamped to 0..56 (56: square on to the camera)', () => {
    expect(deg(cardLeanOf(''))).toBeCloseTo(28, 12);
    expect(deg(cardLeanOf('?lean=22'))).toBeCloseTo(22, 12);
    expect(deg(cardLeanOf('?lean=32.5'))).toBeCloseTo(32.5, 12);
    expect(deg(cardLeanOf('?lean=56'))).toBeCloseTo(CAMERA_PITCH_DEG, 12);
    expect(deg(cardLeanOf('?lean=90'))).toBeCloseTo(56, 12);
    expect(cardLeanOf('?lean=-5')).toBe(0);
    expect(cardLeanOf('?lean=0')).toBe(0);
    for (const bad of ['?lean=', '?lean=abc', '?lean=NaN', '?lean=Infinity']) expect(cardLeanOf(bad)).toBe(DEFAULT_CARD_LEAN);
  });

  it('reads ?yscale=<num>, clamped to 0.8..1.35', () => {
    expect(yScaleOf('')).toBe(1.12);
    expect(yScaleOf('?yscale=1')).toBe(1);
    expect(yScaleOf('?yscale=1.18')).toBeCloseTo(1.18, 12);
    expect(yScaleOf('?yscale=3')).toBe(1.35);
    expect(yScaleOf('?yscale=0.1')).toBe(0.8);
    for (const bad of ['?yscale=', '?yscale=x', '?yscale=-Infinity']) expect(yScaleOf(bad)).toBe(1.12);
  });

  it('lays a card flat from its lean: back to just above -90°, forward to just below +90°', () => {
    for (const d of [0, 22, 28, 32, 56]) {
      const lean = (d * Math.PI) / 180;
      expect(-lean - flatBack(lean)).toBeCloseTo(-Math.PI / 2 + 0.02, 12);
      expect(-lean + flatForward(lean)).toBeCloseTo(Math.PI / 2 - 0.02, 12);
    }
  });
});
