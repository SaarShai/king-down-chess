import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { FrameSounds } from '../pixel/frame-sound';
import { lastFilm, live, stopLife } from './giant-life';
import { filmsOf, readFilms } from './giant-films';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each(['late', 'skip-load', 'timeout', 'full', 'skip'])('Earth plays the win once or misses the banner deadline, %s', async mode => {
  const skip = mode === 'skip';
  vi.useFakeTimers();
  const path = '/ui/lands/kings/' + filmsOf('mud').get('win') + '.pack';
  const b = readFileSync('public' + path);
  const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
  const film = readFilms(bytes).get('win')!;
  const grip = film.gather!.map(([i]) => i);
  const heard = vi.spyOn(FrameSounds.prototype, 'king').mockImplementation(() => {});
  const drawn: number[] = [];
  const pen = { clearRect() {}, drawImage(_: unknown, x: number, y: number) { drawn.push(x / 200 + y / 210 * film.across); } };
  const game = { dataset: { moment: 'loss' }, isConnected: true, hasAttribute: () => true, querySelector: () => null } as unknown as HTMLElement;
  const stills = [{ style: {}, toggleAttribute() {} }, { style: {}, toggleAttribute() {} }] as unknown as HTMLImageElement[];
  const canvas = { style: {}, toggleAttribute() {}, isConnected: true, getContext: () => pen } as unknown as HTMLCanvasElement;
  const events = new EventTarget();
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, hidden: false });
  vi.stubGlobal('Image', class { async decode() {} });
  vi.stubGlobal('Element', class { animate() {} });
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
  vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => setTimeout(() => paint(performance.now()), 16));
  vi.stubGlobal('fetch', async (url: string) => {
    await new Promise(resolve => setTimeout(resolve, mode === 'late' || mode === 'skip-load' ? 350 : 120));
    return { ok: url === path, arrayBuffer: async () => bytes };
  });
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  // A different rival lets each scenario start with a cold film cache.
  live(game, 'frost', stills, canvas);
  stopLife(game);
  live(game, 'mud', stills, canvas);
  try {
    if (mode === 'late' || mode === 'skip-load' || mode === 'timeout') {
      delete game.dataset.moment;
      game.dataset.state = 'result';
      await vi.advanceTimersByTimeAsync(84);
      const banner = lastFilm(game);
      if (mode === 'skip-load') events.dispatchEvent(new Event('keydown'));
      await vi.advanceTimersByTimeAsync(3600);
      await banner;
      if (mode === 'timeout') {
        expect(heard).toHaveBeenCalledExactlyOnceWith('win');
        expect(drawn.length).toBeGreaterThan(50);
      } else {
        expect(heard).not.toHaveBeenCalled();
        expect(drawn).toEqual([]);
      }
      return;
    }
    await vi.advanceTimersByTimeAsync(400);
    expect(drawn).toEqual(grip);
    expect(heard).not.toHaveBeenCalled();
    const end = lastFilm(game);
    expect(end).toBeDefined();
    await vi.advanceTimersByTimeAsync(400);
    expect(heard).toHaveBeenCalledWith('win');
    if (skip) events.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(3000);
    await end;
    expect(heard).toHaveBeenCalledTimes(1);
    if (skip) expect(drawn).not.toContain(film.frames.at(-1)![0]);
    else expect(drawn.slice(-grip.length)).toEqual([...grip].reverse());
    expect(canvas.style.opacity).toBe('0');
  } finally { stopLife(game); }
});
