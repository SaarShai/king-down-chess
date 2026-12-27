import { expect, it } from 'vitest';
import type { LandName } from './pick';
import { DECAL, FACE_TALL, FACE_WIDE, KINDS, landSquare, dressSquares, landSquares, SQUARES, squaresAsked } from './squares';

const LANDS = Object.keys(SQUARES) as LandName[];
/** How bright the eye sees a colour, 0 to 1 (Oklab). */
const bright = ([r, g, b]: number[]) => .2104542553 * Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b)
  + .793617785 * Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b) - .0040720468 * Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);

it('stays off in every normal match', () => {
  expect(squaresAsked('')).toBeUndefined();
  expect(squaresAsked('?squares=land')).toBeUndefined(); // the squares belong to a land
  expect(squaresAsked('?land=frost')).toBe('land'); // one theme for the whole board
  expect(squaresAsked('?land=frost&squares=stone')).toBeUndefined();
  expect(squaresAsked('?land=frost&squares=land')).toBe('land');
  expect(squaresAsked('?land=frost&squares=home')).toBe('home');
  expect(squaresAsked('?land=frost&squares=halves')).toBe('halves');
  expect(squaresAsked('?land=frost&squares=moon')).toBeUndefined();
});

it('keeps light and dark squares well apart, and the face of each square calm', () => {
  for (const land of LANDS) {
    const { pale, deep } = landSquares(land), tone = (inks: number[], i: number) => bright(inks.slice(i * 3, i * 3 + 3));
    expect(pale.length, land).toBe(27);
    expect(deep.length, land).toBe(27);
    expect(tone(pale, 2) - tone(deep, 2), land).toBeGreaterThan(.2);
    // Worn and lit stone never come near the other kind of square.
    expect(tone(pale, 1) - tone(deep, 3), land).toBeGreaterThan(.12);
    for (const inks of [pale, deep]) expect(tone(inks, 3) - tone(inks, 1), land).toBeLessThan(.12);
  }
});

it('keeps the light squares below the light figures and the dark squares below the dark ones', () => {
  for (const land of LANDS) {
    const { pale, deep } = landSquares(land), tone = (inks: number[], i: number) => bright(inks.slice(i * 3, i * 3 + 3));
    expect(tone(pale, 2), land).toBeLessThan(.72); // a white figure is .97
    expect(tone(deep, 2), land).toBeLessThan(.5); // the light parts of a dark figure are .63
  }
});

it('draws every face from the tones it has, the same each time', () => {
  for (const land of LANDS) {
    const { faces } = landSquares(land);
    expect(faces.length).toBe(FACE_WIDE * (FACE_TALL + DECAL) * KINDS);
    expect(faces.subarray(0, FACE_WIDE * FACE_TALL * KINDS).every(t => t < 4), land).toBe(true);
    expect(faces.subarray(FACE_WIDE * FACE_TALL * KINDS).every(t => t === 255 || t === 7 || t === 8), land).toBe(true);
    expect(Buffer.compare(landSquares(land).faces, faces), land).toBe(0);
  }
});

it('gives the stones back when the land closes', () => {
  dressSquares('frost');
  expect(landSquare.both.landOn.value).toBe(1);
  dressSquares(undefined);
  expect(landSquare.both.landOn.value).toBe(0);
  expect(landSquare.both.landFaces.value).toBeNull();
});
