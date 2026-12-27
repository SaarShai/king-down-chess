import { describe, expect, it } from 'vitest';
import { LIMIT, POSE, TIMES } from './times';

describe('the table of times', () => {
  it('keeps each motion inside the limit of its kind', () => {
    for (const [name, { kind, pixel, paper }] of Object.entries(TIMES)) {
      expect(pixel, name).toBeLessThanOrEqual(LIMIT[kind]);
      expect(paper, name).toBeLessThanOrEqual(LIMIT[kind]);
    }
  });
  it('draws 8 to 12 poses a second in Pixel', () => {
    expect(1000 / POSE).toBeGreaterThanOrEqual(8); expect(1000 / POSE).toBeLessThanOrEqual(12);
  });
});
