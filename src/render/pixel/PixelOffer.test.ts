import { describe, expect, it } from 'vitest';
import { KINGS } from '../../rules/engine';
import atlas from './atlas.json';
import { offerBlock, offerPose } from './PixelOffer';

const frames = atlas.frames as unknown as Record<string, number[]>;

describe('the crown offer in Pixel', () => {
  it('has every frame of the scene for every king, in both armies', () => {
    const names = new Set<string>();
    for (let i = 0; i <= 100; i++) { names.add(offerPose(i / 100, 0).frame); names.add(offerPose(1, i / 100).frame); }
    expect([...names].sort()).toEqual(['greet', 'midway', 'offer', 'stand']);
    for (const king of Object.keys(KINGS)) for (const army of ['white', 'black']) for (const name of names)
      expect(frames[name === 'stand' ? `king-${king.toLowerCase()}-${army}-0` : `king-${king.toLowerCase()}-${name}-${army}`], `${king} ${army} ${name}`).toBeDefined();
  });
  it('lets the crown go only after you accept', () => {
    for (let i = 0; i <= 100; i++) expect(offerPose(i / 100, 0).crown).toBe('his');
    expect(offerPose(1, .1).crown).toBe('his'); expect(offerPose(1, 1)).toEqual({ frame: 'offer', hop: 0, crown: 'given' });
  });
  it('draws in whole device pixels, and the king fits a small phone', () => {
    expect(offerBlock(390, 560, 3)).toBe(13); expect(offerBlock(320, 330, 2)).toBe(7); expect(offerBlock(10, 10, 1)).toBe(1);
  });
});
