import { expect, it, vi } from 'vitest';
import { PixelGlow } from './PixelGlow';
import type { PixelInk } from './PixelInk';
import { BREAK_MS, flight, QUEEN_MS, QueenFall } from './PixelQueen';

const ink = () => ({ chip: vi.fn(), block: vi.fn() });
const fallen = (ms: number, more: { whole?: boolean; hurry?: boolean } = {}) => { const f = new QueenFall('queen-white-0', 1, false, more.whole); f.ms = ms; if (more.hurry) f.hurry(); return f; };
const drawn = (f: QueenFall) => { const under = ink(), over = ink(); f.floor(under as unknown as PixelInk); f.air(over as unknown as PixelInk); return [under.chip.mock.calls.length, over.chip.mock.calls.length]; };

it('breaks her into pieces, leaves the crown for longer, and ends', () => {
  expect(drawn(fallen(BREAK_MS - 1))).toEqual([0, 0]);
  const [petals, crown] = drawn(fallen(200)); expect(petals).toBeGreaterThan(60); expect(petals).toBeLessThan(500); expect(crown).toBe(10);
  expect(drawn(fallen(1000))).toEqual([0, 10]);
  expect([fallen(QUEEN_MS - 1).over, fallen(QUEEN_MS).over]).toEqual([false, true]);
});
it('leaves her to her own story, and keeps the dark', () => {
  expect(drawn(fallen(300, { whole: true }))).toEqual([0, 0]);
  const glow = new PixelGlow(); fallen(600, { whole: true }).shine(glow, 100, 100, 1);
  expect(glow.uniforms.dusk.value).toBeCloseTo(.72); expect(glow.on(100, 100)).toBeLessThan(glow.on(400, 100));
  glow.start(); expect([glow.lit, glow.on(400, 100)]).toEqual([false, 0]);
});
it('ends soon after a tap, but not in its first moment', () => {
  expect(fallen(60, { hurry: true }).ms).toBe(60); expect(fallen(400, { hurry: true }).ms).toBe(QUEEN_MS - 150); expect(fallen(1390, { hurry: true }).ms).toBe(1390);
});
it('gives the light back without a step when a checkmate or a tap ends it', () => {
  const level = (f: QueenFall) => { const glow = new PixelGlow(); f.shine(glow, 100, 100, 1); return glow.uniforms.dusk.value; };
  for (const ms of [40, 600]) { const f = fallen(ms), before = level(f); f.hurry(true); expect(level(f)).toBeCloseTo(before); f.ms += 75; expect(level(f)).toBeCloseTo(before / 2); f.hurry(true); expect(level(f)).toBeCloseTo(before / 2); }
});
it('shows a king in check in the dark', () => {
  const glow = new PixelGlow(), f = fallen(600), king = { x: 300, y: 100 };
  f.shine(glow, 100, 100, 1, king); const before = glow.on(300, 116); glow.start();
  f.warn(); f.ms = 750; f.shine(glow, 100, 100, 1, king); expect(glow.on(300, 116)).toBeLessThan(before);
});
it('lets a thrown thing bounce once and lie on its own line', () => {
  const p = { x: 0, y: 56, vx: .1, vy: .22, floor: -7 }; expect(flight(p, 0)).toEqual({ x: 0, y: 56 });
  for (let ms = 0; ms < 3000; ms += 20) expect(flight(p, ms).y).toBeGreaterThanOrEqual(-7.001);
  expect(flight(p, 3000)).toEqual(flight(p, 9000));
});
