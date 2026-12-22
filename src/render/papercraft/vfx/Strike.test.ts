import { describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera } from 'three';
import { captureTiming } from '../PaperCombat';
import { fallSpace, recoilFrame, type Blow } from '../PaperDefeat';
import { sabrePoint } from './Sabre';
import { pressure } from './Strike';
import { StrikeInk } from './StrikeInk';
import { decodeCollapse } from './CollapseSheet';

describe('capture contact', () => {
  it('winds up, holds the striking pose, and relaxes before the next step', () => {
    expect(pressure(-340, 340)).toEqual({ load: 0, hit: 0 });
    expect(pressure(-140, 340).load).toBeGreaterThan(0.9);
    expect(pressure(0, 340).hit).toBeCloseTo(1);
    expect(pressure(25, 340).hit).toBeCloseTo(1);
    expect(pressure(captureTiming('queen', 2).follow, 340)).toEqual({ load: 0, hit: 0 });
    expect(captureTiming('rook', 7).approach).toBeGreaterThan(captureTiming('rook', 2).approach);
  });

  it('keeps the feet planted through recoil and carries the fall away on either orientation', () => {
    for (const z of [-1, 1]) {
      const blow: Blow = { mode: 'cut', x: 0, z, force: 1 };
      const recoil = recoilFrame(blow, 0.1);
      expect(Math.hypot(recoil.x, recoil.y, recoil.z)).toBe(0);
      expect(Math.abs(recoil.rock)).toBeGreaterThan(0.3);
      expect(recoilFrame(blow, 0.6).z * z).toBeGreaterThan(0);
      expect(recoilFrame(blow, 1).sy).toBe(1);
    }
  });

  it('drives opposing and escalating body reactions for a smash, bite and throw', () => {
    const blow: Blow = { mode: 'crush', x: 1, z: 0, force: 1 };
    expect(recoilFrame(blow, 0.16).sy).toBeLessThan(0.7);
    expect(recoilFrame({ ...blow, mode: 'bite' }, 0.8).x).toBeLessThan(0);
    expect(recoilFrame({ ...blow, mode: 'thrown' }, 0.35).y).toBeGreaterThan(0.5);
    expect(recoilFrame({ ...blow, mode: 'bite', force: 1.65 }, 0.12).rock).toBeLessThan(recoilFrame(blow, 0.12).rock);
  });

  it('finds room for the fall without crossing the blade on either side of a flipped board', () => {
    const board = new Uint8Array(64);
    const d4 = 27;
    board[d4+1] = board[d4+9] = 1;
    for (const flipped of [false, true]) {
      const dir = { x: 0, z: flipped ? 1 : -1 };
      const flank = fallSpace(board, d4, flipped, dir);
      expect(flank).toBe(flipped ? 1 : -1);
      const pose = recoilFrame({ ...dir, flank, mode: 'cut', force: 1 }, 0.48);
      expect(pose.x * flank).toBeGreaterThan(1);
      expect(sabrePoint(0.7, dir.x, -dir.z, flank).x * pose.x).toBeLessThan(0);
      expect(Math.hypot(...Object.values(sabrePoint(0, dir.x, -dir.z, flank)))).toBe(0);
      expect(fallSpace(board, 7, flipped, dir)).toBe(flipped ? 1 : -1);
    }
    board[d4-1] = board[d4+7] = 1;
    expect(Math.abs(fallSpace(board, d4, false, { x: 0, z: -1 }))).toBeLessThan(0.3);
  });

  it('reuses both draws, clears the last stroke, and releases the buffers', () => {
    const layer = new Group(), ink = new StrikeInk(layer, new PerspectiveCamera());
    expect(layer.children).toHaveLength(2);
    ink.start();
    ink.air.streak(0, 0, 1, 1, 0.05, 0xffc842, 0.9);
    ink.floor.spot(0, 0, 1, 1, 0xffc842, 0.65);
    ink.finish();
    const meshes = [...layer.children];
    expect(meshes.every(m => m.visible)).toBe(true);
    for (const m of meshes) (m.onAfterRender as () => void)();
    ink.start(); ink.finish();
    expect(meshes.every(m => !m.visible)).toBe(true);
    ink.dispose(); expect(layer.children).toHaveLength(0);
  });

  it('transfers one collapse bitmap, then releases the decoder without closing the cache entry', async () => {
    const bitmap = { close: vi.fn() }, end = vi.fn();
    class FakeWorker {
      onmessage!: (event: unknown) => void;
      postMessage() { this.onmessage({ data: bitmap }); }
      terminate = end;
    }
    vi.stubGlobal('Worker', FakeWorker);
    try {
      expect(await decodeCollapse(new Blob(), {})).toBe(bitmap);
      expect(end).toHaveBeenCalledOnce();
      expect(bitmap.close).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});
