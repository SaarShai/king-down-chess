import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextIdlers, PixelCast, slowDevice, type CastFigure, type CastTextures } from './PixelCast';
import type { CastPlayer } from '../pixel/cast/clips';
import { loadCast } from '../pixel/cast/load';

vi.mock('../pixel/cast/load', () => {
  const frame = (cell: number) => [cell, 0, 0, 200] as const;
  const sheet = { mirror: false, rest: 0, codes: 2, fx: [], cells: [[0, 0, 1, 1, 0], [0, 0, 1, 1, 0]], clips: { stand: { loop: true, frames: [frame(0), frame(1)] } }, marks: {}, colours: { white: ['#000000', '#ffffff'], black: ['#000000', '#102030'] } };
  return { blocksOf: () => [], castNames: () => ['pawn', 'queen'], loadCast: vi.fn(async (name: string) => name === 'queen' ? undefined : { sheet, width: 1, height: 1, numbers: new Uint8Array([1]) }) };
});

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout })); vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, querySelector: () => null })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
class One implements CastFigure {
  free = true; player?: CastPlayer; art?: CastTextures; meets?: CastTextures;
  root = { position: new Vector3(), visible: true }; square = 0; pieceCode = 1; looks = 1;
  constructor(readonly castName: string) {}
  join(art: CastTextures, player: CastPlayer) { this.art = art; this.player = player; }
  learn(art: CastTextures) { this.meets = art; }
  requestRender() {}
}
const host = (figures: One[]) => ({ figures: new Set(figures), upload: vi.fn(), active: vi.fn(() => true), still: vi.fn(() => false), phone: () => false, breathe: vi.fn(), tick: () => () => {} });

it('gives a figure its sheet, and leaves the one without a sheet as it is', async () => {
  const pawn = new One('pawn'), queen = new One('queen'), odd = new One('clown'), h = host([pawn, queen, odd]), cast = new PixelCast(h);
  for (const f of h.figures) cast.add(f);
  await vi.advanceTimersByTimeAsync(1);
  expect(pawn.player).toBeDefined(); expect(queen.player).toBeUndefined(); expect(odd.player).toBeUndefined();
  expect([...pawn.art!.colours.image.data!.subarray(257 * 4, 258 * 4)]).toEqual([0x10, 0x20, 0x30, 255]); // the black army, number 1
  // The figures come first, then what the pawn needs to meet another one. Each sheet is two textures, and comes one time.
  const late = new One('pawn'); cast.add(late); expect(late.player).toBeDefined(); expect(late.meets).toBeDefined(); expect(h.upload).toHaveBeenCalledTimes(6);
  expect(vi.mocked(loadCast).mock.calls.map(([name]) => name)).toEqual(['pawn', 'queen', 'meet/pawn', 'meet/props']);
  cast.dispose();
});
it('does not bring a sheet to the board in the middle of a move', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); h.active.mockReturnValue(false);
  cast.add(pawn); await vi.advanceTimersByTimeAsync(900); expect(h.upload).not.toHaveBeenCalled();
  h.active.mockReturnValue(true); await vi.advanceTimersByTimeAsync(600); expect(pawn.player).toBeDefined(); cast.dispose();
});
it('asks for nothing and wakes nobody while motion is off, and begins when it comes on', async () => {
  const pawn = new One('pawn'), h = host([pawn]); h.active.mockReturnValue(false); h.still.mockReturnValue(true); vi.mocked(loadCast).mockClear();
  const cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(4000);
  expect(loadCast).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  h.active.mockReturnValue(true); h.still.mockReturnValue(false); window.dispatchEvent(new Event('pointerdown')); await vi.advanceTimersByTimeAsync(3000);
  expect(pawn.player).toBeDefined(); cast.dispose(); expect(vi.getTimerCount()).toBe(0);
});
it('ends a calm loop when motion goes off', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(1); pawn.player!.stand(); expect(pawn.player!.idling).toBe(true);
  h.active.mockReturnValue(false); h.still.mockReturnValue(true); await vi.advanceTimersByTimeAsync(3000);
  expect(pawn.player!.idling).toBe(false); expect(pawn.player!.pose()!.cell).toBe(0); expect(vi.getTimerCount()).toBe(0); cast.dispose();
});
it('does nothing on a hidden page', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); cast.add(pawn); (document as unknown as { hidden: boolean }).hidden = true;
  await vi.advanceTimersByTimeAsync(5000); expect(vi.getTimerCount()).toBe(0);
  (document as unknown as { hidden: boolean }).hidden = false; document.dispatchEvent(new Event('visibilitychange')); expect(vi.getTimerCount()).toBe(1); cast.dispose();
});
it('moves a few figures at a time, rests between them, and stops when nobody is there', async () => {
  const all = Array.from({ length: 12 }, () => new One('pawn')), h = host(all), cast = new PixelCast(h);
  for (const f of all) cast.add(f);
  await vi.advanceTimersByTimeAsync(2900);
  expect(all.filter(f => f.player!.idling)).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(600); expect(h.breathe).toHaveBeenCalled(); expect(all.some(f => f.player!.idling)).toBe(false);
  await vi.advanceTimersByTimeAsync(120_000); h.breathe.mockClear();
  await vi.advanceTimersByTimeAsync(60_000); expect(h.breathe).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  window.dispatchEvent(new Event('pointerdown')); await vi.advanceTimersByTimeAsync(4000); expect(h.breathe).toHaveBeenCalled();
  cast.dispose(); expect(vi.getTimerCount()).toBe(0);
});
it('knows a slow device only from what the browser says for sure', () => {
  expect(slowDevice({ hardwareConcurrency: 4 })).toBe(false); // every iPhone
  expect(slowDevice({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe(true); expect(slowDevice({ deviceMemory: 8, hardwareConcurrency: 4 })).toBe(true); expect(slowDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
});
it('gives every figure its turn', () => {
  for (const n of [1, 2, 5, 16, 24, 32]) { const free = Array.from({ length: n }, (_, i) => i), seen = new Set<number>(); for (let turn = 0; turn < 40; turn++) { const now = nextIdlers(free, turn, 3); expect(new Set(now).size).toBe(now.length); expect(now.length).toBeLessThanOrEqual(3); now.forEach(i => seen.add(i)); } expect(seen.size).toBe(n); }
});
