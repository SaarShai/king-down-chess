import { afterEach, expect, it, vi } from 'vitest';
import { printJpeg } from './encode';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const file = (text: string) => new Blob([text], { type: 'image/jpeg' });

function print(outcome: 'jpeg' | 'empty' | 'timeout' | 'blocked') {
  vi.useFakeTimers();
  const jpeg = file('printed'), local = file('page');
  const bitmap = { close: vi.fn() }, terminate = vi.fn();
  const toBlob = vi.fn((reply: (blob: Blob) => void) => reply(local));
  const post = vi.fn();
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal('createImageBitmap', async () => bitmap);
  vi.stubGlobal('OffscreenCanvas', class {});
  vi.stubGlobal('Worker', class {
    constructor() { if (outcome === 'blocked') throw new Error('unavailable'); }
    terminate = terminate;
    onmessage!: (response: { data: Blob | null }) => void;
    postMessage(...args: unknown[]) {
      post(...args);
      if (outcome !== 'timeout') this.onmessage({ data: outcome === 'jpeg' ? jpeg : null });
    }
  });
  const result = printJpeg({ toBlob } as unknown as HTMLCanvasElement);
  return { result, bitmap, terminate, post, toBlob, jpeg, local };
}

it('transfers only the painted pixels, then releases the printer and the bitmap', async () => {
  const { result, jpeg, bitmap, terminate, post, toBlob } = print('jpeg');
  expect(await result).toBe(jpeg);
  expect(post).toHaveBeenCalledExactlyOnceWith(bitmap, [bitmap]);
  expect(toBlob).not.toHaveBeenCalled();
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['blocked', 'empty', 'timeout'] as const)('keeps a local copy if printing fails (%s)', async reason => {
  const { result, local, bitmap, terminate, toBlob } = print(reason);
  await vi.runAllTimersAsync();
  expect(await result).toBe(local);
  expect(toBlob).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'image/jpeg', .92);
  expect(terminate).toHaveBeenCalledTimes(reason === 'blocked' ? 0 : 1);
  expect(bitmap.close).toHaveBeenCalledTimes(reason === 'blocked' ? 0 : 1);
  expect(vi.getTimerCount()).toBe(0);
});

it('prints on the page in the engine of Safari, where a worker can crash the tab', async () => {
  vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
  const { result, local, post, terminate } = print('jpeg');
  expect(await result).toBe(local);
  expect(post).not.toHaveBeenCalled();
  expect(terminate).not.toHaveBeenCalled();
});
