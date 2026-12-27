import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { live, stopLife } from './giant-life';
import { readFilms } from './giant-films';
import { turnOf } from './king-turn';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('the breath and the anvil cross on the same frame and a quick return leaves no late film', async () => {
  vi.useFakeTimers();
  const bytes = readFileSync('public/ui/lands/kings/frost/loom.pack');
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
  const film = readFilms(file).get('breath')!;
  const draw = vi.fn(), pen = { clearRect: vi.fn(), drawImage: draw };
  const frame = (n: number) => {
    const cell = film.frames[n][0], [, , w, h] = film.cell;
    return [cell % film.across * w, Math.floor(cell / film.across) * h];
  };
  const game = { dataset: { tray: 'hand' }, isConnected: true, hasAttribute: () => false,
    querySelector: (name: string) => name.startsWith('.play-grid') ? {} : null } as unknown as HTMLElement;
  const stills = [{ style: {} }, { style: {} }] as HTMLImageElement[];
  const canvas = { style: {}, offsetWidth: 200, isConnected: true, getContext: () => pen } as unknown as HTMLCanvasElement;
  let change!: () => void;
  vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { change = fn; } observe() {} disconnect() {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, hidden: false });
  vi.stubGlobal('Element', class { animate() {} });
  vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => setTimeout(() => paint(performance.now()), 16));
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => file }));
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  live(game, 'frost', stills, canvas);
  try {
    await vi.advanceTimersByTimeAsync(750);
    const light = () => turnOf(game).at(performance.now()).level;
    expect(light()).toBe(1);
    game.dataset.tray = 'wait'; change();
    await vi.advanceTimersByTimeAsync(32);
    expect(light()).toBeLessThan(1);
    expect(canvas.style.opacity).toBe('1');
    expect(draw.mock.calls.at(-1)?.slice(1, 3)).not.toEqual(frame(0));
    await vi.advanceTimersByTimeAsync(352);
    expect(light()).toBe(0);
    expect(draw.mock.calls.at(-1)?.slice(1, 3)).toEqual(frame(42));
    game.dataset.tray = 'hand'; change();
    await vi.advanceTimersByTimeAsync(32);
    expect(light()).toBeGreaterThan(0);
    expect(draw.mock.calls.at(-1)?.slice(1, 3)).not.toEqual(frame(42));
    await vi.advanceTimersByTimeAsync(352);
    expect(light()).toBe(1);
    expect(canvas.style.opacity).toBe('0');
    expect(stills[0].style.opacity).toBe('1');
    draw.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(draw).not.toHaveBeenCalled();
  } finally { stopLife(game); }
});
