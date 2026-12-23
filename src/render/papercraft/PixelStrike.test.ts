import { describe, expect, it, vi } from 'vitest';
import { Vector3, Vector4 } from 'three';
import { goldenArrow, PixelDust, PixelStrike, star } from './PixelStrike';
import type { PixelInk } from './PixelInk';

function record() {
  const blocks: { x: number; y: number; w: number; h: number; colour: string }[] = [], anchors: [number, number][] = [];
  const ink = {
    at(x: number, y: number) { anchors.push([x, y]); return ink; },
    block(x: number, y: number, w: number, h: number, colour: string) { blocks.push({ x, y, w, h, colour }); },
    dot(x: number, y: number, size: number, colour: string) { const half = Math.floor(size / 2); ink.block(Math.round(x) - half, Math.round(y) - half, size, size, colour); },
  };
  return { ink: ink as unknown as PixelInk, blocks, anchors };
}
const fighter = (x: number, y: number, attack?: string, side = 1) => ({ foot: new Vector4(x, y, 2, side), attack, side });

describe('PixelStrike', () => {
  it('draws only whole art pixels', () => {
    const { ink, blocks } = record();
    star(ink, 9, '#fff');
    goldenArrow(ink, .6, .8, 57.3);
    expect(blocks.length).toBeGreaterThan(50);
    for (const { x, y, w, h } of blocks) for (const n of [x, y, w, h]) expect(Number.isInteger(n)).toBe(true);
  });

  it('flies from the bow to the body between the release and the contact', () => {
    const strike = new PixelStrike(fighter(100, 100, 'archer'), fighter(500, 700), 160, () => {});
    const head = (ms: number) => { const { ink, blocks, anchors } = record(); strike.update(ms); strike.paint(ink); return { anchors, tip: blocks.filter(b => b.colour === '#fffdf0' && b.w === 1).at(-1) }; };
    expect(head(-161).tip).toBeUndefined();
    expect(head(-160)).toMatchObject({ anchors: [[192, 190]], tip: { x: 0, y: 0 } });
    // The body is 28 art pixels above a foot at (500, 700), at two device pixels each.
    const { tip } = head(-.001);
    expect(192 + 2 * tip!.x).toBeCloseTo(500, -1);
    expect(190 + 2 * tip!.y).toBeCloseTo(756, -1);
    expect(head(0).tip).toBeUndefined();
  });

  it('shows the star at the contact and stays alive until the pixels settle', () => {
    const done = vi.fn(), strike = new PixelStrike(fighter(0, 0, 'knight'), fighter(100, 0), 0, done);
    const count = (ms: number) => { const { ink, blocks } = record(); strike.update(ms); strike.paint(ink); return blocks.length; };
    expect(count(-10)).toBe(0);
    expect(count(0)).toBeGreaterThan(0);
    expect(count(120)).toBe(0);
    expect(strike.busy).toBe(true);
    strike.end();
    expect(strike.busy).toBe(false);
    expect(done).toHaveBeenCalledExactlyOnceWith(strike);
  });

  it('leaves the hit of a drawn effect to its own frames', () => {
    const strike = new PixelStrike(fighter(0, 0, 'queen'), fighter(100, 0), 0, () => {}), { ink, blocks } = record();
    strike.update(0);
    strike.paint(ink);
    expect(blocks).toEqual([]);
  });

  it('spreads four blocks of dust and then stops', () => {
    const dust = new PixelDust(new Vector3(), () => {}), first = record(), last = record();
    dust.update(0); dust.paint(first.ink);
    dust.update(200); dust.paint(last.ink);
    expect(first.blocks).toHaveLength(4);
    expect(Math.max(...last.blocks.map(b => b.x))).toBeGreaterThan(Math.max(...first.blocks.map(b => b.x)));
    dust.update(230);
    expect(dust.busy).toBe(false);
  });
});
