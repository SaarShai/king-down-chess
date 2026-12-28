import { expect, it } from 'vitest';
import { distant, focusDepth, focusFalloff, lightStone, quietRim } from './focus';

function plate(width = 718, height = 937) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 90; data[i + 1] = 110; data[i + 2] = 130; data[i + 3] = 255;
  }
  return { width, height, data };
}

it('keeps the central four ranks in focus and uses the same camera on the wider painting', () => {
  for (let y = 1; y < 900; y++) {
    expect(focusFalloff(y, 141, 663)).toBeCloseTo(focusFalloff(y + 34, 175, 697), 6);
  }
  for (const [w, h, y0, y1] of [[718, 937, 175, 697], [585, 1266, 318, 788]]) {
    const view = plate(w, h);
    const dots = Array.from({ length: 8 }, (_, r) => 4 * (w * Math.floor(y0 + (r + .5) * (y1 - y0) / 8) + (w >> 1)));
    for (const i of dots) view.data[i] = 255;
    focusDepth(view, 'stone');
    const light = dots.map(i => view.data[i]);
    expect(light.slice(2, 6)).toEqual([255, 255, 255, 255]);
    expect(light[0]).toBeLessThan(light[1]); expect(light[7]).toBeLessThan(light[6]);
    expect(light[0]).toBeLessThan(light[7]);
  }
});

it('keeps a hard silhouette, never borrows from a transparent dot and does not clip bright facets', () => {
  const layer = plate();
  const at = (180 * layer.width + 300) * 4;
  layer.data.fill(0, at, at + 4); layer.data[at] = 243;
  for (const pass of [distant, (p: ReturnType<typeof plate>) => focusDepth(p, 'stone')]) {
    pass(layer);
    expect(layer.data[at + 4]).toBe(90); expect(layer.data[at - 8]).toBe(90);
  }
  const middle = (405 * layer.width + 400) * 4;
  layer.data.fill(255, middle, middle + 4);
  lightStone(layer, 'sky'); quietRim(layer);
  expect(layer.data[middle]).toBeGreaterThan(190);
  expect([...layer.data.slice(at, at + 4)]).toEqual([243, 0, 0, 0]);
  expect(layer.data[middle + 3]).toBe(255);
});

it('samples both sides of a highlight equally and does not soften the moving fire frame', () => {
  const scene = plate(16, 20), at = 16 * 10 + 8;
  scene.data[4 * at] = 255;
  const keep = new Uint8Array(16 * 20); keep[at] = 1;
  distant(scene, keep);
  expect(scene.data[4 * at]).toBe(255);
  for (const step of [1, 2, 16, 32]) expect(scene.data[4 * (at - step)]).toBe(scene.data[4 * (at + step)]);
  const ground = scene.data.slice(); quietRim(scene, keep);
  expect(scene.data[4 * at]).toBeLessThan(255);
  expect(scene.data[4 * at + 4]).toBe(ground[4 * at + 4]);
});

it('retains the ember colour and takes down the bright seams only in the lava land', () => {
  const a = plate(), b = plate(), i = (a.width * 415 + 405) * 4;
  for (const frame of [a, b]) frame.data.set([250, 142, 33, 255], i);
  lightStone(a, 'flame'); lightStone(b, 'earth');
  expect(a.data[i]).toBeLessThan(b.data[i]);
  expect(a.data[i]).toBeGreaterThan(a.data[i + 1]); expect(a.data[i + 1]).toBeGreaterThan(a.data[i + 2]);
  expect(a.data[i - 4]).toBe(b.data[i - 4]);
});
