import { describe, expect, it, vi } from 'vitest';
import { Vector3, Vector4 } from 'three';
import { goldenArrow, PixelDust, PixelStrike } from './PixelStrike';
import type { PixelInk } from './PixelInk';
import { cells } from './PixelGrid';

function record() {
  const blocks: { x: number; y: number; w: number; h: number; colour: string }[] = [], anchors: [number, number][] = [], shapes: { kind: string; x: number; y: number; dx: number }[] = [];
  const shape = (kind: string) => (x: number, y: number, dx = 0) => { shapes.push({ kind, x, y, dx }); };
  const ink = {
    at(x: number, y: number) { anchors.push([x, y]); return ink; },
    block(x: number, y: number, w: number, h: number, colour: string) { blocks.push({ x, y, w, h, colour }); },
    dot(x: number, y: number, size: number, colour: string) { const half = Math.floor(size / 2); ink.block(Math.round(x) - half, Math.round(y) - half, size, size, colour); },
    light: shape('light'), burst: shape('burst'), blade: shape('blade'), stamp: (key: string, x: number, y: number) => shape(key)(x, y),
  };
  return { ink: ink as unknown as PixelInk, blocks, anchors, shapes };
}
const fighter = (x: number, y: number, attack?: string, side = 1) => ({ foot: new Vector4(x, y, 2, side), attack, side });

describe('PixelStrike', () => {
  it('draws only whole art pixels', () => {
    const { ink, blocks } = record();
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

  it('shows the spark at the contact, then splinters that go on with the blow', () => {
    const done = vi.fn(), strike = new PixelStrike(fighter(0, 0, 'knight'), fighter(100, 0), 0, done);
    const kinds = (ms: number) => { const { ink, shapes } = record(); strike.update(ms); strike.paint(ink); return shapes; };
    expect(kinds(-10)).toEqual([]);
    expect(kinds(0).map(s => s.kind)).toEqual(['light', 'burst']);
    expect(kinds(120).every(s => s.kind === 'blade' && s.x > 0)).toBe(true);
    expect(kinds(120).length).toBeGreaterThan(3);
    expect(kinds(215)).toEqual([]);
    expect(strike.busy).toBe(true);
    strike.end();
    expect(strike.busy).toBe(false);
    expect(done).toHaveBeenCalledExactlyOnceWith(strike);
  });

  it('adds no star, no light and no splinters to a fall that has the light of the blow in it, and still flies the arrow', () => {
    const blow = new PixelStrike(fighter(0, 0, 'knight'), fighter(100, 0), 0, () => {}); blow.lit = true;
    for (const ms of [0, 40, 120]) { const { ink, shapes, blocks } = record(); blow.update(ms); blow.paint(ink); expect(shapes).toEqual([]); expect(blocks).toEqual([]); }
    const shot = new PixelStrike(fighter(100, 100, 'archer'), fighter(500, 700), 160, () => {}), { ink, blocks } = record(); shot.lit = true; shot.update(-60); shot.paint(ink); expect(blocks.length).toBeGreaterThan(0);
  });

  it('leaves the hit of a drawn effect to its own frames', () => {
    const strike = new PixelStrike(fighter(0, 0, 'queen'), fighter(100, 0), 0, () => {}), { ink, blocks, shapes } = record();
    strike.update(0);
    strike.paint(ink);
    expect(blocks).toEqual([]);
    expect(shapes).toEqual([]);
  });

  it('adds the marks of claws to the second bite of a Beast, and a cross to the third', () => {
    const cuts = (bite: number) => { const strike = new PixelStrike(fighter(0, 0, 'queen'), fighter(100, 0), 0, () => {}, bite), { ink, shapes } = record(); strike.update(80); strike.paint(ink); return shapes; };
    expect([1, 2, 3].map(bite => cuts(bite).length)).toEqual([0, 3, 6]);
    expect(new Set(cuts(3).map(s => Math.sign(s.dx))).size).toBe(2);
  });

  it('draws fewer splinters on a slow device', () => {
    const count = (few: boolean) => { const strike = new PixelStrike(fighter(0, 0, 'knight'), fighter(100, 0), 0, () => {}, 1, few), { ink, shapes } = record(); strike.update(120); strike.paint(ink); return shapes.length; };
    expect(count(true)).toBeLessThan(count(false));
  });

  it('spreads two puffs of dust and then stops', () => {
    const dust = new PixelDust(new Vector3(), () => {}), first = record(), last = record();
    dust.update(0); dust.paint(first.ink);
    dust.update(200); dust.paint(last.ink);
    expect(first.shapes).toHaveLength(2);
    for (const s of [...first.shapes, ...last.shapes]) expect(cells).toHaveProperty(s.kind);
    expect(Math.max(...last.shapes.map(b => b.x))).toBeGreaterThan(Math.max(...first.shapes.map(b => b.x)));
    dust.update(240);
    expect(dust.busy).toBe(false);
  });
});
