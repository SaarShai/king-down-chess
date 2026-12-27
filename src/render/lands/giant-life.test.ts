import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { lastFilm, live, stopLife } from './giant-life';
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
  const stills = [{ style: {}, toggleAttribute() {} }, { style: {}, toggleAttribute() {} }] as unknown as HTMLImageElement[];
  const canvas = { style: {}, toggleAttribute() {}, offsetWidth: 200, isConnected: true, getContext: () => pen } as unknown as HTMLCanvasElement;
  let change!: () => void;
  vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { change = fn; } observe() {} disconnect() {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, hidden: false });
  vi.stubGlobal('Element', class { animate() {} });
  vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => setTimeout(() => paint(performance.now()), 16));
  // One ending never arrives and the other fails. Neither may suppress the breath.
  const requests: string[] = [];
  let pending: AbortSignal | undefined;
  vi.stubGlobal('fetch', async (path: string, { signal }: { signal: AbortSignal }) => {
    requests.push(path);
    if (path.includes('lose')) { pending = signal; return new Promise<never>(() => {}); }
    if (path.includes('win')) throw new Error('missing ending');
    return { ok: true, arrayBuffer: async () => file };
  });
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  live(game, 'frost', stills, canvas);
  try {
    await vi.advanceTimersByTimeAsync(750);
    expect(requests).toEqual(['/ui/lands/kings/frost/loom.pack']);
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
    game.dataset.state = 'result'; game.dataset.moment = 'win'; change();
    expect(requests.some(path => path.endsWith('frost-lose-30.pack'))).toBe(true);
    expect(requests.some(path => path.includes('frost-win'))).toBe(false);
    expect(lastFilm(game)).toBeUndefined();
    expect(pending?.aborted).toBe(false);
  } finally { stopLife(game); }
  expect(pending?.aborted).toBe(true);
});

test('Earth never mixes the stills, even if the sheet arrives after End turn', async () => {
  vi.useFakeTimers();
  const pen = { clearRect: vi.fn(), drawImage: vi.fn() };
  const game = { dataset: { tray: 'hand' }, isConnected: true, hasAttribute: () => false, querySelector: () => null } as unknown as HTMLElement;
  const stills = [0, 1].map(() => ({ style: {}, naturalWidth: 200 })) as HTMLImageElement[];
  const canvas = { style: {}, isConnected: true, getContext: () => pen } as unknown as HTMLCanvasElement;
  let change!: () => void, sheet!: { complete: boolean; src: string };
  vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { change = fn; } observe() {} disconnect() {} });
  vi.stubGlobal('document', { documentElement: { dataset: {} }, hidden: false });
  vi.stubGlobal('Element', class { animate() {} });
  vi.stubGlobal('Image', class {
    complete = false; naturalWidth = 1600; src = '';
    constructor() { sheet = this; }
    async decode() {}
  });
  vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => setTimeout(() => paint(performance.now()), 16));
  const set = (tray: string) => { game.dataset.tray = tray; change(); };
  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const cells = () => pen.drawImage.mock.calls.map(([, x, y]) => x / 200 + 8 * y / 210);
  live(game, 'mud', stills, canvas);
  try {
    expect(sheet.src).toBe('/ui/lands/kings/mud/turn.webp');
    set('wait');
    await advance(160);
    sheet.complete = true;
    await advance(400);
    expect(stills[1].style.opacity).toBe('1');
    set('hand');
    await advance(500);
    expect(pen.drawImage).not.toHaveBeenCalled();
    set('wait');
    await advance(16);
    expect(cells()).toEqual([0, 1]);
    await advance(496);
    expect(cells()).toEqual(Array.from({ length: 31 }, (_, i) => i));
    await advance(800);
    expect(cells().at(-1)).toBe(54);
    await advance(320);
    const top = cells().at(-1)!;
    expect(top).toBeLessThan(54);
    expect(top).toBeGreaterThan(30);
    expect(pen.drawImage.mock.calls.every(([source]) => source === sheet)).toBe(true);
    expect(pen.drawImage.mock.calls.length).toBe(pen.clearRect.mock.calls.length);
    pen.drawImage.mockClear();
    set('hand');
    await advance(528);
    expect(cells()[0]).toBe(top);
    expect(new Set(cells()).size).toBeGreaterThanOrEqual(24);
    expect(cells().at(-1)).toBe(0);
    expect(stills[0].style.opacity).toBe('1');
    expect(canvas.style.opacity).toBe('0');
    set('wait');
    await advance(240);
    const atTap = cells().at(-1);
    set('hand');
    expect(cells().at(-1)).toBe(atTap);
    await advance(160);
    expect(cells().at(-1)).toBe(0);
    pen.drawImage.mockClear();
    await advance(2000);
    expect(pen.drawImage).not.toHaveBeenCalled();
    set('wait');
    await advance(48);
    document.documentElement.dataset.motion = 'reduce';
    change();
    expect(stills[1].style.opacity).toBe('1');
    expect(canvas.style.opacity).toBe('0');
    set('hand');
    expect(stills[0].style.opacity).toBe('1');
  } finally { stopLife(game); }
});

test('the whole Spirit wake stays on its sound clock, yields to a reply and respects reduced motion', async () => {
  vi.useFakeTimers();
  const bytes = readFileSync('public/ui/lands/kings/spirit/loom.pack');
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
  const film = readFilms(file).get('breath')!;
  const cells: number[] = [];
  const pen = { clearRect() {}, drawImage(_: ImageBitmap, x: number, y: number, w: number, h: number) {
    cells.push(y / h * film.across + x / w);
  } };
  const game = { dataset: { tray: 'hand' }, isConnected: true, hasAttribute: () => false,
    querySelector: (q: string) => q.startsWith('.play-grid') ? {} : null } as unknown as HTMLElement;
  const stills = [{ style: {} }, { style: {} }] as unknown as HTMLImageElement[];
  const canvas = { style: {}, offsetWidth: 200, isConnected: true, getContext: () => pen } as unknown as HTMLCanvasElement;
  let change!: () => void;
  const settings = { motion: 'full' };
  vi.stubGlobal('MutationObserver', class { constructor(fn: () => void) { change = fn; } observe() {} disconnect() {} });
  vi.stubGlobal('document', { documentElement: { dataset: settings }, hidden: false });
  vi.stubGlobal('Element', class { animate() {} });
  vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => setTimeout(() => paint(performance.now()), 16));
  vi.stubGlobal('fetch', async (path: string) => ({ ok: path === '/ui/lands/kings/spirit/loom.pack', arrayBuffer: async () => file }));
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', async () => ({ close }));
  const turn = (tray: string) => { game.dataset.tray = tray; change(); };
  live(game, 'spirit', stills, canvas);
  try {
    await vi.advanceTimersByTimeAsync(750);
    turn('wait');
    await vi.advanceTimersByTimeAsync(400);
    expect(turnOf(game).at(performance.now()).rival).toBe(1);
    expect(cells.at(-1)).toBe(12);
    await vi.advanceTimersByTimeAsync(832);
    expect(cells.at(-1)).toBe(36);
    await vi.advanceTimersByTimeAsync(3472);
    expect(cells).toEqual([...Array.from({ length: 110 }, (_, i) => i), 78, 79]);
    turn('hand');
    await vi.advanceTimersByTimeAsync(384);
    expect(stills[0].style.opacity).toBe('1');
    for (const at of [160, 1750, 2820]) {
      turn('wait');
      await vi.advanceTimersByTimeAsync(at);
      const last = cells.at(-1);
      turn('hand');
      expect(cells.at(-1)).toBe(last);
      await vi.advanceTimersByTimeAsync(384);
      expect(canvas.style.opacity).toBe('0');
      const count = cells.length;
      await vi.advanceTimersByTimeAsync(4400);
      expect(cells).toHaveLength(count);
    }
    settings.motion = 'reduce';
    turn('wait');
    await vi.advanceTimersByTimeAsync(500);
    expect(stills[1].style.opacity).toBe('1');
    expect(canvas.style.opacity).toBe('0');
  } finally { stopLife(game); }
  expect(close).toHaveBeenCalledOnce();
});
