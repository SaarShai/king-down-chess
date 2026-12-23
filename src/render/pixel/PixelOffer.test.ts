import { describe, expect, it, vi } from 'vitest';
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
    expect(offerPose(1, .1).crown).toBe('his'); expect(offerPose(1, 1)).toEqual({ frame: 'offer', crown: 'given' });
  });
  it('draws in whole device pixels, and the king fits a small phone', () => {
    expect(offerBlock(390, 560, 3)).toBe(13); expect(offerBlock(320, 330, 2)).toBe(7); expect(offerBlock(10, 10, 1)).toBe(1);
  });
});

describe('the loader of the offer picture', () => {
  it('answers at once, draws the latest moment when the file arrives, and stays quiet after dispose', async () => {
    const made = { draw: vi.fn(), ready: () => true, dispose: vi.fn() }, mount = vi.fn(() => made);
    vi.doMock('./PixelBoard', () => ({ pixelOfferPortrait: mount }));
    const { pixelOffer } = await import('./offer'), stage = {} as HTMLElement;
    const early = pixelOffer(stage, 'Shadow', 1), dropped = pixelOffer(stage, 'Frost', 0);
    expect(early.ready()).toBe(false); early.draw(.4, 0); early.draw(1, 0); dropped.dispose();
    await vi.waitFor(() => expect(early.ready()).toBe(true));
    expect(mount).toHaveBeenCalledTimes(1); expect(made.draw.mock.calls).toEqual([[1, 0]]);
    early.dispose(); expect(made.dispose).toHaveBeenCalledTimes(1); expect(dropped.ready()).toBe(false);
  });
});
