import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { atlasPoint } from './PixelPoints';
import { attackSide, attacks, breath, cells, fitRanks, height, soles, swingFrame } from './PixelGrid';

it('keeps the tallest figures apart on the foreshortened ranks at one scale', () => {
  const desk = [156,218,282,348,417,488,562,639];
  const phone = [161,234,309,385,464,544,627,712];
  for (const [rows, width, zoom] of [
    [desk, 71, 1], [phone, 81, 1], [desk.map(y => 2*y), 142, 2], [phone.map(y => 1.5*y), 122, 117/66],
  ] as const) {
    const grid = fitRanks(rows, width);
    expect(grid.zoom).toBe(zoom);
    for (let i = 0; i < rows.length; i++) {
      expect(Math.abs(rows[i]-grid.feet[i])).toBeLessThan(width*.12);
      if (i) expect(Math.round(grid.feet[i]) - Math.round(grid.feet[i-1])).toBeGreaterThan(height * grid.zoom);
    }
  }
});

it('keeps the two drawn breathing poses on their staggered four beats', () => {
  expect([0,1,2,3].map(i => breath(i,0))).toEqual([0,0,1,1]);
  expect([0,1,2,3].map(i => breath(i,1))).toEqual([1,0,0,1]);
});

it('keeps sockets in art pixels above the planted pivot through the strike', () => {
  const point = new Vector3();
  for (const name of ['knight','beast']) for (const army of ['white','black']) {
    const { hit, reach, up } = attacks[name];
    const key = name + '-attack-' + army + '-' + hit;
    expect(atlasPoint(key, name, 'tip', point).toArray()).toEqual([reach,up,0]);
    expect(atlasPoint(key, name, 'foot', point).toArray()).toEqual([0,0,0]);
  }
});

it('places separate contacts for the two feet about the original pivot', () => {
  const alpha = new Uint8ClampedArray(40);
  alpha.fill(255,21,24);
  alpha.fill(255,37,40);
  expect(soles(alpha,10,4,4)).toEqual([[-75,0,0],[75,150,0]]);
});

it('uses every drawn frame on both sides of contact and turns inward on the edge', () => {
  for (const key of Object.keys(attacks)) {
    const plan = attacks[key];
    expect(swingFrame(key, 301, 300, false)).toBe(plan.hit - 1);
    expect(swingFrame(key, 0, 295, true)).toBe(plan.hit);
    const frames = new Set<number>();
    for (const landed of [false,true]) for (let t = 0; t <= 300; t++) frames.add(swingFrame(key,t,300,landed));
    expect(frames.size).toBe(plan.ms.length);
    for (const i of frames) for (const army of ['white','black']) expect(cells[`${key}-attack-${army}-${i}`]).toBeDefined();
  }
  expect(attackSide(-1.5,-.5,false)).toBe(1);
  expect(attackSide(.5,-.5,false)).toBe(-1);
  expect(attackSide(-3.5,-3.5,false)).toBe(-1);
  expect(attackSide(3.5,3.5,true)).toBe(1);
});
