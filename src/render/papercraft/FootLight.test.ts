import { describe, expect, it } from 'vitest';
import { Group, Matrix4 } from 'three';
import { addFootLight, footLight, type GroundedPiece } from './FootLight';
import { TILE_SIZE } from './types';

describe('standee grounding', () => {
  const light = footLight();
  function print(character: string, hop = 0) {
    const root = new Group();
    root.position.set(3, 0.12 + hop, 4);
    light.count = 0;
    addFootLight(light, { root, height: TILE_SIZE, hingeGroup: new Group(), currentBank: { character, kind: 'still' } } as GroundedPiece, 1, 0.12);
    return Array.from({ length: light.count }, (_, i) => {
      const m = new Matrix4();
      light.getMatrixAt(i, m);
      return m.elements;
    });
  }
  it('fits the painted stance on the lifted tile and separates the two feet', () => {
    const [pool, left, right] = print('ogre');
    expect(pool[0]).toBeGreaterThan(print('archer')[0][0]);
    expect(left[12]).toBeLessThan(3);
    expect(right[12]).toBeGreaterThan(3);
    expect(left[13]).toBeCloseTo(0.126);
    expect(right[14]).toBeLessThan(left[14]);
  });
  it('loses both contacts on a leap but leaves the pool on the square', () => {
    const airborne = print('pawn', TILE_SIZE);
    expect(airborne).toHaveLength(1);
    expect(airborne[0][13]).toBeCloseTo(0.126);
  });
  it('joins the archer’s soles to the forward cast shadow', () => {
    const [pool, foot] = print('archer');
    expect(pool[14]).toBeGreaterThan(foot[14]);
    expect(pool[14] - foot[14]).toBeLessThan(foot[10] / 2);
    expect(Math.abs(pool[12] - foot[12])).toBeLessThan(foot[0] / 2);
  });
});
